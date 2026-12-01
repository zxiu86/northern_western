import * as THREE from 'three';
import {
  CameraPose,
  ElementAnimationStatus,
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';
import {
  FIRST_DAWN_DURATION_SECONDS,
  FIRST_DAWN_SCENES,
  FirstDawnFrameState,
  evaluateFirstDawnTimeline,
} from '../shared/firstDawn/FirstDawnTimeline';
import {
  InfantryRig,
  VehicleRig,
  applyInfantryPose,
  applyVehiclePose,
  buildInfantryRig,
  buildVehicleRig,
  createSharedAssetResources,
} from '../shared/firstDawn/FirstDawnAssets';
import { FirstDawnVFXSystem } from '../shared/firstDawn/FirstDawnVFX';

type PlaybackMode = 'idle' | 'playing' | 'paused' | 'completed';

/**
 * FirstDawnElement — "FIRST DAWN — معركة الفجر الأول" (Complete 140s Cinematic Film)
 * -----------------------------------------------------------------------------------
 * Self-contained Three.js cinematic plugin auto-discovered from `src/elements/`.
 * Supports:
 * - Live playback (`Play / Pause Film`, `Restart Film`, `Stop & Clean Up`, `seek:<sec>`)
 *   coordinating cleanly with `ctx.camera` and yielding immediately on manual orbit/focus.
 * - Deterministic fixed-timestep offline rendering via `evaluateAt(timeSeconds, env)`
 *   for 30 / 60 / 120 FPS video export.
 * - Zero Core / Kernel / WorldAPI / Geography modifications.
 */
export function createFirstDawnElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  const worldStageGroup = new THREE.Group();
  worldStageGroup.name = `${manifest.id}-world-stage`;
  worldStageGroup.visible = false;

  const vehicleRigs = new Map<string, VehicleRig>();
  const infantryRigs = new Map<string, InfantryRig>();
  let vfxSystem: FirstDawnVFXSystem | null = null;
  let directorBeaconMat: THREE.MeshStandardMaterial | null = null;

  let elementCtx: ElementContext | null = null;
  let mode: PlaybackMode = 'idle';
  let cinematicTime = 0;
  let hasOwnedCamera = false;
  let lastAppliedTime = -1;
  let lastNightFactor = -1;
  let meshCount = 0;

  const tmpStageVec = new THREE.Vector3();
  const toStageLocal = (wx: number, wy: number, wz: number, out: THREE.Vector3): void => {
    out.set(wx, wy, wz);
  };

  const syncStageInverseTransform = (ctx: ElementContext): void => {
    const { x: px, y: py, z: pz } = ctx.placement.position;
    const rotY = ctx.placement.rotationY;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    // Cancel Core's root placement (translate + rotationY) so children inside
    // worldStageGroup operate directly in exact World Coordinates.
    worldStageGroup.rotation.y = -rotY;
    worldStageGroup.position.set(-px * c + pz * s, -py, -px * s - pz * c);
  };

  const handleUserInterrupt = (): void => {
    hasOwnedCamera = false;
    if (mode === 'playing') {
      mode = 'paused';
      elementCtx?.setAnimationActive?.(false);
    }
  };

  const ensureCameraControl = (): boolean => {
    if (!elementCtx?.camera) return false;
    if (elementCtx.camera.isOwner(manifest.id)) {
      hasOwnedCamera = true;
      return true;
    }
    const acquired = elementCtx.camera.acquire(manifest.id, handleUserInterrupt);
    hasOwnedCamera = acquired;
    return acquired;
  };

  const releaseCameraControl = (): void => {
    if (hasOwnedCamera || elementCtx?.camera?.isOwner(manifest.id)) {
      elementCtx?.camera?.release(manifest.id);
    }
    hasOwnedCamera = false;
  };

  const applyFrameState = (
    state: FirstDawnFrameState,
    applyCamera: boolean,
    deltaSeconds: number,
    isSeeking: boolean
  ): void => {
    const evalCtx = {
      timeSeconds: state.timeSeconds,
      deltaSeconds,
      isSeeking,
      nightFactor: state.atmosphere.nightStrength,
    };

    for (let i = 0; i < state.vehicles.length; i++) {
      const vs = state.vehicles[i];
      const rig = vehicleRigs.get(vs.id);
      if (rig) {
        applyVehiclePose(rig, vs, state.atmosphere.burnedHumveeEmberStrength, evalCtx);
      }
    }

    for (let i = 0; i < state.infantry.length; i++) {
      const inf = state.infantry[i];
      const rig = infantryRigs.get(inf.id);
      if (rig) {
        applyInfantryPose(rig, inf);
      }
    }

    vfxSystem?.evaluate(state, toStageLocal);

    root.userData.firstDawnState = {
      timeSeconds: Number(state.timeSeconds.toFixed(3)),
      sceneId: state.scene.id,
      sceneTitle: state.scene.titleEn,
      mode,
    };

    if (applyCamera && elementCtx?.camera) {
      if (!elementCtx.camera.isOwner(manifest.id)) {
        elementCtx.camera.acquire(manifest.id, handleUserInterrupt);
      }
      hasOwnedCamera = elementCtx.camera.isOwner(manifest.id);
      if (hasOwnedCamera) {
        const pose: CameraPose = {
          position: { ...state.camera.position },
          target: { ...state.camera.target },
          fov: state.camera.fov,
        };
        elementCtx.camera.setPose(manifest.id, pose);
      }
    }
  };

  const startPlayback = (restartFromZero: boolean): void => {
    if (tracker.isDisposed()) return;
    if (restartFromZero || mode === 'idle' || mode === 'completed') {
      cinematicTime = 0;
    }
    mode = 'playing';
    worldStageGroup.visible = true;
    lastAppliedTime = -1;
    elementCtx?.setAnimationActive?.(true);
    ensureCameraControl();
    const state = evaluateFirstDawnTimeline(cinematicTime);
    applyFrameState(state, hasOwnedCamera, 0.033, true);
    lastAppliedTime = cinematicTime;
  };

  const pausePlayback = (): void => {
    if (mode === 'idle') return;
    mode = 'paused';
    releaseCameraControl();
    elementCtx?.setAnimationActive?.(false);
  };

  const stopAndCleanUp = (): void => {
    mode = 'idle';
    cinematicTime = 0;
    lastAppliedTime = -1;
    worldStageGroup.visible = false;
    vfxSystem?.restoreSceneLighting();
    releaseCameraControl();
    elementCtx?.setAnimationActive?.(false);
    root.userData.firstDawnState = {
      timeSeconds: 0,
      sceneId: FIRST_DAWN_SCENES[0].id,
      sceneTitle: FIRST_DAWN_SCENES[0].titleEn,
      mode: 'idle',
    };
  };

  const seekToTime = (seconds: number): void => {
    if (tracker.isDisposed()) return;
    const clamped = Math.max(0, Math.min(FIRST_DAWN_DURATION_SECONDS, seconds));
    cinematicTime = clamped;
    mode = 'paused';
    worldStageGroup.visible = true;
    elementCtx?.setAnimationActive?.(false);
    ensureCameraControl();
    const state = evaluateFirstDawnTimeline(clamped);
    applyFrameState(state, hasOwnedCamera, 0.033, true);
    lastAppliedTime = clamped;
  };

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      elementCtx = ctx;
      syncStageInverseTransform(ctx);

      // Subtle grounded tactical command marker pad at assigned North-Castle slot
      const padMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78, metalness: 0.28 })
      );
      directorBeaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#f59e0b',
          emissive: '#d97706',
          emissiveIntensity: 0.35,
          roughness: 0.35,
          metalness: 0.4,
        })
      );

      const markerGroup = new THREE.Group();
      const basePad = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.1, 1.25, 0.14, 8)),
        padMat
      );
      basePad.position.y = 0.07;

      const beaconRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.RingGeometry(0.62, 0.84, 16)),
        directorBeaconMat
      );
      beaconRing.rotation.x = -Math.PI / 2;
      beaconRing.position.y = 0.15;

      const post = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.12, 0.18, 0.9, 8)),
        padMat
      );
      post.position.y = 0.55;

      const slateHead = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.2)),
        directorBeaconMat
      );
      slateHead.position.y = 1.12;

      markerGroup.add(basePad, beaconRing, post, slateHead);
      enableCastReceiveShadows(markerGroup);
      root.add(markerGroup);

      // Build complete reusable cinematic cast & VFX inside worldStageGroup once
      const shared = createSharedAssetResources(tracker);
      const initialFrame = evaluateFirstDawnTimeline(0);

      for (let i = 0; i < initialFrame.vehicles.length; i++) {
        const vs = initialFrame.vehicles[i];
        if (!vehicleRigs.has(vs.id)) {
          const rig = buildVehicleRig(vs.id, vs.kind, vs.faction, shared, tracker, ctx);
          vehicleRigs.set(vs.id, rig);
          worldStageGroup.add(rig.root);
        }
      }

      for (let i = 0; i < initialFrame.infantry.length; i++) {
        const inf = initialFrame.infantry[i];
        if (!infantryRigs.has(inf.id)) {
          const rig = buildInfantryRig(inf.id, inf.faction, shared, tracker);
          infantryRigs.set(inf.id, rig);
          worldStageGroup.add(rig.root);
        }
      }

      vfxSystem = new FirstDawnVFXSystem(tracker, worldStageGroup);
      worldStageGroup.add(vfxSystem.group);

      worldStageGroup.visible = false;
      root.add(worldStageGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      void tmpStageVec;
      return root;
    },

    mount(ctx: ElementContext): void {
      elementCtx = ctx;
      syncStageInverseTransform(ctx);
      mode = 'idle';
      cinematicTime = 0;
      lastAppliedTime = -1;
      worldStageGroup.visible = false;
      ctx.setAnimationActive?.(false);
    },

    update(deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;

      if (directorBeaconMat) {
        const activeBoost = mode === 'playing' ? 0.95 : mode === 'paused' ? 0.6 : 0.28;
        const pulse = 0.75 + 0.25 * Math.sin(elapsedSeconds * 2.6);
        directorBeaconMat.emissiveIntensity = activeBoost * pulse + env.nightFactor * 0.45;
      }

      if (mode === 'idle') {
        if (worldStageGroup.visible) {
          worldStageGroup.visible = false;
        }
        return;
      }

      if (mode === 'playing') {
        const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
        const speed = elementCtx.animation.speed ?? 1;
        const stepDt = dt * speed;
        cinematicTime += stepDt;

        if (cinematicTime >= FIRST_DAWN_DURATION_SECONDS) {
          cinematicTime = FIRST_DAWN_DURATION_SECONDS;
          mode = 'completed';
          const endFrame = evaluateFirstDawnTimeline(cinematicTime);
          applyFrameState(endFrame, hasOwnedCamera, stepDt, false);
          lastAppliedTime = cinematicTime;
          lastNightFactor = env.nightFactor;
          releaseCameraControl();
          elementCtx.setAnimationActive?.(false);
          return;
        }

        const frame = evaluateFirstDawnTimeline(cinematicTime);
        applyFrameState(frame, hasOwnedCamera, stepDt, false);
        lastAppliedTime = cinematicTime;
        lastNightFactor = env.nightFactor;
        return;
      }

      // Paused or Completed: keep stage visible at frozen timestamp without forcing camera
      worldStageGroup.visible = true;
      if (lastAppliedTime !== cinematicTime || Math.abs(lastNightFactor - env.nightFactor) > 0.01) {
        const frame = evaluateFirstDawnTimeline(cinematicTime);
        applyFrameState(frame, false, 0, true);
        lastAppliedTime = cinematicTime;
        lastNightFactor = env.nightFactor;
      }
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;
      const clamped = Math.max(0, Math.min(FIRST_DAWN_DURATION_SECONDS, timeSeconds));
      const dtSinceLast = clamped - lastAppliedTime;
      const monotonicStep = lastAppliedTime >= 0 && dtSinceLast >= 0 && dtSinceLast <= 0.12;
      cinematicTime = clamped;
      worldStageGroup.visible = true;

      const frame = evaluateFirstDawnTimeline(clamped);
      applyFrameState(frame, false, monotonicStep ? dtSinceLast : 0.033, !monotonicStep);
      lastAppliedTime = clamped;
      lastNightFactor = env.nightFactor;

      if (elementCtx.camera) {
        if (!elementCtx.camera.isOwner(manifest.id)) {
          elementCtx.camera.acquire(manifest.id);
        }
        elementCtx.camera.setPose(manifest.id, {
          position: { ...frame.camera.position },
          target: { ...frame.camera.target },
          fov: frame.camera.fov,
        });
      }
    },

    onInteract(action: string): void {
      if (tracker.isDisposed()) return;
      if (action === 'play' || action === 'resume') {
        startPlayback(false);
      } else if (action === 'pause') {
        pausePlayback();
      } else if (action === 'toggle') {
        if (mode === 'playing' && hasOwnedCamera) {
          pausePlayback();
        } else {
          startPlayback(false);
        }
      } else if (action === 'restart') {
        startPlayback(true);
      } else if (action === 'stop' || action === 'reset') {
        stopAndCleanUp();
      } else if (action.startsWith('seek:')) {
        const parsed = Number(action.slice(5));
        if (Number.isFinite(parsed)) {
          seekToTime(parsed);
        }
      }
    },

    getAnimationState(): ElementAnimationStatus {
      return {
        hasAnimation: true,
        playing: mode === 'playing',
        policy: 'always-active',
        importance: 'critical',
        boundingRadius: 850,
      };
    },

    onDisable(): void {
      stopAndCleanUp();
    },

    dispose(): void {
      stopAndCleanUp();
      vehicleRigs.forEach((rig) => {
        rig.dispose();
      });
      vehicleRigs.clear();
      infantryRigs.clear();
      vfxSystem = null;
      directorBeaconMat = null;
      elementCtx = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 22 };
    },
  };
}

const firstDawnDefinition: ElementModuleDefinition = {
  id: 'first-dawn-01',
  type: 'first-dawn-cinematic',
  name: 'FIRST DAWN — معركة الفجر الأول',
  label: 'FIRST DAWN Film (140s)',
  description:
    'Complete 14-scene directed military cinematic film across North & South City: silent dawn, convoy approaches, M1070 troop ramp dismount, combat expansion, infantry & tracer fire, Abrams/Dragoon/HIMARS engagements, M109 Paladin 155mm artillery arc & bridge-approach explosion, ceasefire fade-out, burned Humvee aftermath, golden sunrise, and final 3-checkpoint reinforcements.',
  region: 'north',
  neighborhood: 'north-castle',
  defaultVariant: 'full-film',
  variants: ['full-film'],
  defaultFootprint: { width: 3.0, depth: 3.0 },
  defaultColor: '#334155',
  defaultAccentColor: '#f59e0b',
  animation: {
    riseOnMount: false,
    ambientMotion: false,
    speed: 1,
    hasAnimation: true,
    visibilityPolicy: 'always-active',
    importance: 'critical',
    boundingRadius: 850,
    durationSeconds: FIRST_DAWN_DURATION_SECONDS,
  },
  interaction: {
    selectable: true,
    focusZoomDistance: 18,
    isCameraDirector: true,
    actions: [
      { id: 'toggle', label: 'Play / Pause Film' },
      { id: 'restart', label: 'Restart Film' },
      { id: 'stop', label: 'Stop & Clean Up' },
    ],
  },
  create: createFirstDawnElement,
};

export default firstDawnDefinition;
