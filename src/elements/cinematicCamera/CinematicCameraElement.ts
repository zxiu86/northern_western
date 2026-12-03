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
import { WorldAPI } from '../../api/WorldAPI';
import { ElementAnimationController, clamp01, EASINGS, lerp } from '../shared/AnimationCore';
import { CinematicTourSpline, dampCameraPose } from '../shared/CinematicTourPlanner';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';

const TOUR_DURATION_SECONDS = 68;
const INTRO_BLEND_SECONDS = 1.65;

/**
 * CinematicCameraElement — Independent Director Drone & World Tour Plugin
 * ---------------------------------------------------------------------------
 * Auto-discovered from `src/elements/`, delivered via WorldAPI, managed by Core.
 * Can be paused, resumed, restarted, disabled, or removed without touching
 * Core, WorldAPI, Assist, or WorldScene.
 */
export function createCinematicCameraElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let elementCtx: ElementContext | null = null;
  let dronePivot: THREE.Group | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let lensMat: THREE.MeshStandardMaterial | null = null;
  const rotorMeshes: THREE.Mesh[] = [];
  let meshCount = 0;

  let spline: CinematicTourSpline | null = null;
  let tourPlaying = true;
  let tourTime = 0;
  let introBlendElapsed = 0;
  let blendStartPose: CameraPose | null = null;
  let hasOwnedCamera = false;
  let localDroneClock = 0;

  const currentPose = {
    position: { x: -240, y: 205, z: 420 },
    target: { x: 0, y: 6, z: 25 },
    fov: 46,
  };

  const animController = new ElementAnimationController();

  const shouldAutoStart = (): boolean => {
    if (typeof window !== 'undefined' && window.location?.search) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tour') === '0' || params.get('autostart') === '0') {
        return false;
      }
    }
    return manifest.animation?.ambientMotion !== false;
  };

  const handleUserInterrupt = (): void => {
    hasOwnedCamera = false;
    tourPlaying = false;
    animController.pause('tour-progress');
    elementCtx?.setAnimationActive?.(false);
  };

  const ensureCameraControl = (): boolean => {
    if (!elementCtx?.camera) return false;
    if (elementCtx.camera.isOwner(manifest.id)) {
      hasOwnedCamera = true;
      return true;
    }

    const current = elementCtx.camera.getPose();
    const acquired = elementCtx.camera.acquire(manifest.id, handleUserInterrupt);
    if (acquired) {
      hasOwnedCamera = true;
      if (current) {
        blendStartPose = {
          position: { ...current.position },
          target: { ...current.target },
          fov: current.fov ?? 46,
        };
        currentPose.position = { ...current.position };
        currentPose.target = { ...current.target };
        currentPose.fov = current.fov ?? 46;
      } else {
        blendStartPose = null;
      }
      introBlendElapsed = 0;
    }
    return acquired;
  };

  const safeListElements = () => {
    try {
      return WorldAPI.listElements();
    } catch {
      return [];
    }
  };

  const startTour = (restartFromBeginning = false): void => {
    if (tracker.isDisposed()) return;
    if (!spline) {
      spline = new CinematicTourSpline(safeListElements());
    }
    if (restartFromBeginning) {
      tourTime = 0;
      animController.seek('tour-progress', 0);
    }
    tourPlaying = true;
    animController.play('tour-progress');
    elementCtx?.setAnimationActive?.(true);
    ensureCameraControl();
  };

  const pauseTour = (): void => {
    tourPlaying = false;
    animController.pause('tour-progress');
    elementCtx?.setAnimationActive?.(false);
    if (hasOwnedCamera) {
      elementCtx?.camera?.release(manifest.id);
      hasOwnedCamera = false;
    }
  };

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      elementCtx = ctx;
      const primaryHex = ctx.settings.color || '#334155';
      const accentHex = ctx.settings.accentColor || '#f59e0b';

      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.88, metalness: 0.08 })
      );
      const hullMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.42, metalness: 0.55 })
      );
      const trimMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.72 })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde68a',
          emissive: accentHex,
          emissiveIntensity: 0.8,
          roughness: 0.2,
        })
      );
      lensMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#7dd3fc',
          emissive: '#0284c7',
          emissiveIntensity: 0.55,
          roughness: 0.12,
          metalness: 0.3,
        })
      );
      const rotorMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#cbd5e1',
          roughness: 0.25,
          metalness: 0.4,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        })
      );

      const station = new THREE.Group();

      // 1. Octagonal concrete pad + telemetry tripod mast (grounded at y = 0)
      const padBase = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.15, 1.28, 0.16, 8)),
        stoneMat
      );
      padBase.position.y = 0.08;

      const padRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.RingGeometry(0.75, 0.92, 16)),
        beaconMat
      );
      padRing.rotation.x = -Math.PI / 2;
      padRing.position.y = 0.17;

      const pedestal = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 0.72, 8)),
        trimMat
      );
      pedestal.position.y = 0.52;

      station.add(padBase, padRing, pedestal);

      // 2. Composite hovering Cinema Gimbal Drone (hull, camera pod, lens, 4 arms & rotors)
      dronePivot = new THREE.Group();
      dronePivot.position.y = 1.95;

      const hull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.72, 0.24, 0.82)), hullMat);
      const dome = new THREE.Mesh(
        tracker.trackGeo(new THREE.SphereGeometry(0.24, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6)),
        beaconMat
      );
      dome.position.y = 0.12;

      const gimbal = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 0.2, 10)), trimMat);
      gimbal.rotation.x = Math.PI / 2;
      gimbal.position.set(0, -0.14, 0.28);

      const lens = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10)), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, -0.14, 0.38);

      dronePivot.add(hull, dome, gimbal, lens);

      const armGeo = tracker.trackGeo(new THREE.BoxGeometry(0.68, 0.06, 0.08));
      const rotorGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.015, 12));
      const armAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
      for (const angle of armAngles) {
        const arm = new THREE.Mesh(armGeo, trimMat);
        arm.rotation.y = angle;
        arm.position.set(Math.cos(angle) * 0.45, 0.04, -Math.sin(angle) * 0.45);

        const rotor = new THREE.Mesh(rotorGeo, rotorMat);
        rotor.position.set(Math.cos(angle) * 0.74, 0.1, -Math.sin(angle) * 0.74);
        rotorMeshes.push(rotor);
        dronePivot.add(arm, rotor);
      }

      station.add(dronePivot);
      enableCastReceiveShadows(station);
      root.add(station);

      meshCount = 0;
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    mount(ctx: ElementContext): void {
      elementCtx = ctx;
      spline = new CinematicTourSpline(safeListElements());
      tourPlaying = shouldAutoStart();
      tourTime = 0;

      animController.addTrack({
        name: 'tour-progress',
        duration: TOUR_DURATION_SECONDS,
        loop: 'loop',
        easing: 'linear',
        autoPlay: tourPlaying,
        speed: ctx.animation.speed ?? 1,
        from: 0,
        to: 1,
      });

      ctx.setAnimationActive?.(tourPlaying);
    },

    update(deltaSeconds: number, _elapsedSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;

      const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
      localDroneClock += dt;

      if (beaconMat) {
        const pulse = 0.55 + 0.45 * Math.sin(localDroneClock * 3.4);
        beaconMat.emissiveIntensity = (tourPlaying ? 0.65 : 0.25) + pulse * (0.6 + env.nightFactor * 1.3);
      }

      if (dronePivot) {
        const targetHoverY = tourPlaying ? 2.25 + Math.sin(localDroneClock * 2.1) * 0.16 : 1.02;
        dronePivot.position.y += (targetHoverY - dronePivot.position.y) * Math.min(1, dt * 6);
        dronePivot.rotation.y += dt * (tourPlaying ? 0.65 : 0.08);
        for (const r of rotorMeshes) {
          r.rotation.y += dt * (tourPlaying ? 18 : 1.5);
        }
      }

      if (!tourPlaying) {
        return;
      }

      // Lazy-acquire camera bridge once WorldScene attaches SceneMountAdapter
      if (!hasOwnedCamera && !ensureCameraControl()) {
        return;
      }

      if (!spline) {
        spline = new CinematicTourSpline(safeListElements());
      }

      animController.update(dt);
      const trackState = animController.getTrackState('tour-progress');
      const rawU = trackState ? trackState.progress : ((tourTime / TOUR_DURATION_SECONDS) % 1);
      const speedMod = spline.sampleAt(rawU).speedMultiplier;
      tourTime = (tourTime + dt * speedMod * (elementCtx.animation.speed ?? 1)) % TOUR_DURATION_SECONDS;

      const normalizedU = tourTime / TOUR_DURATION_SECONDS;
      const desired = spline.sampleAt(normalizedU);

      if (blendStartPose && introBlendElapsed < INTRO_BLEND_SECONDS) {
        introBlendElapsed += dt;
        const alpha = EASINGS.easeInOutCubic(clamp01(introBlendElapsed / INTRO_BLEND_SECONDS));
        currentPose.position.x = lerp(blendStartPose.position.x, desired.position.x, alpha);
        currentPose.position.y = lerp(blendStartPose.position.y, desired.position.y, alpha);
        currentPose.position.z = lerp(blendStartPose.position.z, desired.position.z, alpha);

        currentPose.target.x = lerp(blendStartPose.target.x, desired.target.x, alpha);
        currentPose.target.y = lerp(blendStartPose.target.y, desired.target.y, alpha);
        currentPose.target.z = lerp(blendStartPose.target.z, desired.target.z, alpha);

        currentPose.fov = lerp(blendStartPose.fov ?? 46, desired.fov, alpha);

        if (introBlendElapsed >= INTRO_BLEND_SECONDS) {
          blendStartPose = null;
        }
      } else {
        // Frame-rate-independent smooth cinematic damping
        dampCameraPose(currentPose, desired, 4.6, dt);
      }

      elementCtx.camera?.setPose(manifest.id, currentPose);
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;
      const t = Math.max(0, timeSeconds);
      tourTime = t % TOUR_DURATION_SECONDS;
      localDroneClock = t;

      if (beaconMat) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 3.4);
        beaconMat.emissiveIntensity = 0.65 + pulse * (0.6 + env.nightFactor * 1.3);
      }

      if (dronePivot) {
        dronePivot.position.y = 2.25 + Math.sin(t * 2.1) * 0.16;
        dronePivot.rotation.y = t * 0.65;
        for (const r of rotorMeshes) {
          r.rotation.y = t * 18;
        }
      }

      if (!spline) {
        spline = new CinematicTourSpline(safeListElements());
      }

      const speed = elementCtx.animation.speed ?? 1;
      const sample = spline.sampleAtTime(t * speed, TOUR_DURATION_SECONDS);
      currentPose.position.x = sample.position.x;
      currentPose.position.y = sample.position.y;
      currentPose.position.z = sample.position.z;
      currentPose.target.x = sample.target.x;
      currentPose.target.y = sample.target.y;
      currentPose.target.z = sample.target.z;
      currentPose.fov = sample.fov;

      if (elementCtx.camera) {
        if (!elementCtx.camera.isOwner(manifest.id)) {
          elementCtx.camera.acquire(manifest.id);
        }
        elementCtx.camera.setPose(manifest.id, currentPose);
      }
    },

    onInteract(action: string): void {
      if (tracker.isDisposed()) return;
      if (action === 'play' || action === 'resume') {
        startTour(false);
      } else if (action === 'pause' || action === 'stop') {
        pauseTour();
      } else if (action === 'toggle') {
        if (tourPlaying && hasOwnedCamera) {
          pauseTour();
        } else {
          startTour(false);
        }
      } else if (action === 'restart') {
        startTour(true);
      }
    },

    getAnimationState(): ElementAnimationStatus {
      return {
        hasAnimation: true,
        playing: tourPlaying,
        policy: 'always-active',
        importance: 'critical',
        boundingRadius: 3,
        currentTimeSeconds: tourTime,
        durationSeconds: TOUR_DURATION_SECONDS,
      };
    },

    onDisable(): void {
      pauseTour();
    },

    dispose(): void {
      pauseTour();
      animController.clear();
      spline = null;
      dronePivot = null;
      beaconMat = null;
      lensMat = null;
      rotorMeshes.length = 0;
      elementCtx = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 24 };
    },
  };
}

const cinematicCameraDefinition: ElementModuleDefinition = {
  id: 'cinematic-camera-01',
  type: 'cinematic-camera',
  name: 'Cinematic World Tour',
  label: 'Cinematic Camera Director',
  description:
    'Autonomous 8-stage cinematic world tour flying over North/South neighborhoods, winding river, 3 bridges, and live elements while yielding gracefully to manual user input.',
  region: 'north',
  neighborhood: 'north-castle',
  autoSpawn: false,
  defaultVariant: 'world-tour',
  variants: ['world-tour'],
  defaultFootprint: { width: 2.8, depth: 2.8 },
  defaultColor: '#334155',
  defaultAccentColor: '#f59e0b',
  animation: {
    riseOnMount: false,
    ambientMotion: true,
    speed: 1,
    hasAnimation: true,
    visibilityPolicy: 'always-active',
    importance: 'critical',
    boundingRadius: 3,
    durationSeconds: TOUR_DURATION_SECONDS,
  },
  interaction: {
    selectable: true,
    focusZoomDistance: 14,
    isCameraDirector: true,
    actions: [
      { id: 'toggle', label: 'Play / Pause Tour' },
      { id: 'restart', label: 'Restart Tour' },
    ],
  },
  create: createCinematicCameraElement,
};

export default cinematicCameraDefinition;
