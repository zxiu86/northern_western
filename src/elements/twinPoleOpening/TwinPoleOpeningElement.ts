import * as THREE from 'three';
import {
  ElementAnimationStatus,
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';
import {
  TWIN_POLE_DURATION_SECONDS,
  TWIN_POLE_SCENES,
  TwinPoleFrameState,
  evaluateTwinPoleTimeline,
} from '../shared/twinPole/TwinPoleTimeline';
import {
  AdjacentHouseRig,
  BridgeGuardRig,
  LuxuryCarRig,
  LuxuryInvestorRig,
  PoliceStationRig,
  SmokePlumeRig,
  TwinPoleSharedResources,
  applyAdjacentHousePose,
  applyBridgeGuardPose,
  applyCheckpointCarPose,
  applyLuxuryInvestorPose,
  applyPoliceStationPose,
  applySmokePlumePose,
  buildAdjacentHouseRig,
  buildBridgeGuardRig,
  buildLuxuryCarRig,
  buildLuxuryInvestorRig,
  buildPoliceStationRig,
  buildSmokePlumeRig,
  createTwinPoleSharedResources,
} from '../shared/twinPole/TwinPoleAssets';

type PlaybackMode = 'idle' | 'playing' | 'paused' | 'completed';

const _smokeBasePos = new THREE.Vector3(-0.02, 1.66, 0.17);
const TWIN_POLE_AUDIO_URL =
  '/assets/aistudio/ElevenLabs_2026-12-01T22_53_00_Ali_Al-Bazzaz_-_Iraqi__Narration___Commercials_pvc_s51_sim75_v4_7fc29623.mp3';

/**
 * TwinPoleOpeningElement — "مدينة القطبين — Twin-Pole City Launch" (96s)
 * ---------------------------------------------------------------------------
 * Synchronized with the Iraqi Arabic narration track (62.43s speech + river outro):
 *  1. 0–8s: Stationary centered overhead opening (x=0, z=0) showing both poles.
 *  2. 8–11s (3s): Sweep over Northern Pole, then 11–14s (3s) sweep back over Southern Pole,
 *     then 14–20s (6s) elevated mid-air glide between both poles without descending to ground.
 *  3. 20–25s descent onto Al-Marbat Bridge, followed by extended Investors & Guards showcase
 *     (25–46.2s) with unobstructed inside-bridge cinematic angles, 4 masked investors (5m apart),
 *     gesturing hands, 2 briefcases, Cuban cigar smoke, 4 guards, and 4 luxury sedans.
 *  4. 48.4–55.4s: Blue holographic Police Station rising and retracting underground.
 *  5. 55.4–62.2s: Adjacent holographic LowPolyHouseElement rising and retracting underground.
 *  6. 60.6–79.6s: Executive sedan spawns on their exact street, camera swings behind it
 *     to Eastern Bridge checkpoint, then detaches and glides continuously (79.6–96s) UNDER
 *     the East, Main Central, and West Bridges with zero pauses.
 */
export function createTwinPoleOpeningElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  const worldStageGroup = new THREE.Group();
  worldStageGroup.name = `${manifest.id}-world-stage`;
  worldStageGroup.visible = false;

  const investorsGroup = new THREE.Group();
  investorsGroup.name = `${manifest.id}-investors-stage`;
  worldStageGroup.add(investorsGroup);

  const investorRigs = new Map<string, LuxuryInvestorRig>();
  const guardRigs = new Map<string, BridgeGuardRig>();
  const carRigs: LuxuryCarRig[] = [];
  let smokeRig: SmokePlumeRig | null = null;
  let policeRig: PoliceStationRig | null = null;
  let houseRig: AdjacentHouseRig | null = null;
  let checkpointCarRig: LuxuryCarRig | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let shared: TwinPoleSharedResources | null = null;

  let elementCtx: ElementContext | null = null;
  let mode: PlaybackMode = 'idle';
  let cinematicTime = 0;
  let hasOwnedCamera = false;
  let lastAppliedTime = -1;
  let lastNightFactor = -1;
  let meshCount = 0;
  let narrationAudio: HTMLAudioElement | null = null;

  const ensureNarrationAudio = (): HTMLAudioElement | null => {
    if (narrationAudio) return narrationAudio;
    if (typeof Audio === 'undefined') return null;
    const audio = new Audio(TWIN_POLE_AUDIO_URL);
    audio.preload = 'auto';
    narrationAudio = audio;
    return narrationAudio;
  };

  const syncAudioToPlayState = (playing: boolean, timeSec: number, speed = 1): void => {
    if (!playing) {
      if (narrationAudio && !narrationAudio.paused) {
        narrationAudio.pause();
      }
      return;
    }
    const audio = ensureNarrationAudio();
    if (!audio) return;
    const maxAudioSec = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 62.43;
    if (timeSec >= maxAudioSec) {
      if (!audio.paused) audio.pause();
      return;
    }
    audio.playbackRate = Math.max(0.25, Math.min(4, speed));
    if (Math.abs((audio.currentTime || 0) - timeSec) > 0.35 || audio.paused) {
      try {
        audio.currentTime = Math.max(0, Math.min(maxAudioSec - 0.02, timeSec));
      } catch {
        // Ignore before metadata loads
      }
    }
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  };

  const syncStageInverseTransform = (ctx: ElementContext): void => {
    const { x: px, y: py, z: pz } = ctx.placement.position;
    const rotY = ctx.placement.rotationY;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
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
    state: TwinPoleFrameState,
    env: EnvironmentUpdateState,
    applyCamera: boolean
  ): void => {
    investorsGroup.visible = state.investorsVisible;

    if (state.investorsVisible) {
      for (let i = 0; i < state.investors.length; i++) {
        const inv = state.investors[i];
        const rig = investorRigs.get(inv.id);
        if (rig) {
          applyLuxuryInvestorPose(rig, inv);
        }
      }
      for (let i = 0; i < state.guards.length; i++) {
        const g = state.guards[i];
        const rig = guardRigs.get(g.id);
        if (rig) {
          applyBridgeGuardPose(rig, g, env);
        }
      }
      if (smokeRig) {
        applySmokePlumePose(smokeRig, _smokeBasePos, state.smokePuffs);
      }
    }

    if (policeRig) {
      applyPoliceStationPose(policeRig, state.policeStation, env);
    }
    if (houseRig) {
      applyAdjacentHousePose(houseRig, state.house, env);
    }
    if (checkpointCarRig) {
      applyCheckpointCarPose(checkpointCarRig, state.checkpointCar);
    }

    root.userData.twinPoleState = {
      timeSeconds: Number(state.timeSeconds.toFixed(3)),
      sceneId: state.scene.id,
      sceneTitle: state.scene.titleEn,
      sceneTitleAr: state.scene.titleAr,
      investorsVisible: state.investorsVisible,
      policeRise: Number(state.policeStation.riseProgress.toFixed(3)),
      policeVisible: state.policeStation.visible,
      houseRise: Number(state.house.riseProgress.toFixed(3)),
      houseVisible: state.house.visible,
      checkpointCarVisible: state.checkpointCar.visible,
      mode,
    };

    if (applyCamera && elementCtx?.camera) {
      elementCtx.camera.setPose(manifest.id, {
        position: { ...state.camera.position },
        target: { ...state.camera.target },
        fov: state.camera.fov,
      });
    }
  };

  const defaultEnv: EnvironmentUpdateState = { nightFactor: 0, isNight: false };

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
    syncAudioToPlayState(true, cinematicTime, elementCtx?.animation.speed ?? 1);
    const state = evaluateTwinPoleTimeline(cinematicTime);
    applyFrameState(state, defaultEnv, hasOwnedCamera);
    lastAppliedTime = cinematicTime;
  };

  const pausePlayback = (): void => {
    if (mode === 'idle') return;
    mode = 'paused';
    syncAudioToPlayState(false, cinematicTime);
    releaseCameraControl();
    elementCtx?.setAnimationActive?.(false);
  };

  const stopAndCleanUp = (): void => {
    mode = 'idle';
    cinematicTime = 0;
    lastAppliedTime = -1;
    syncAudioToPlayState(false, 0);
    if (narrationAudio) {
      try {
        narrationAudio.currentTime = 0;
      } catch {
        // Ignore
      }
    }
    worldStageGroup.visible = false;
    releaseCameraControl();
    elementCtx?.setAnimationActive?.(false);
    root.userData.twinPoleState = {
      timeSeconds: 0,
      sceneId: TWIN_POLE_SCENES[0].id,
      sceneTitle: TWIN_POLE_SCENES[0].titleEn,
      sceneTitleAr: TWIN_POLE_SCENES[0].titleAr,
      investorsVisible: false,
      policeRise: 0,
      policeVisible: false,
      houseRise: 0,
      houseVisible: false,
      checkpointCarVisible: false,
      mode: 'idle',
    };
  };

  const seekToTime = (seconds: number): void => {
    if (tracker.isDisposed()) return;
    const clamped = Math.max(0, Math.min(TWIN_POLE_DURATION_SECONDS, seconds));
    cinematicTime = clamped;
    mode = 'paused';
    syncAudioToPlayState(false, clamped);
    if (narrationAudio) {
      const maxAudioSec =
        Number.isFinite(narrationAudio.duration) && narrationAudio.duration > 0
          ? narrationAudio.duration
          : 62.43;
      try {
        narrationAudio.currentTime = Math.min(clamped, maxAudioSec);
      } catch {
        // Ignore before metadata loads
      }
    }
    worldStageGroup.visible = true;
    elementCtx?.setAnimationActive?.(false);
    ensureCameraControl();
    const state = evaluateTwinPoleTimeline(clamped);
    applyFrameState(state, defaultEnv, hasOwnedCamera);
    lastAppliedTime = clamped;
  };

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      elementCtx = ctx;
      syncStageInverseTransform(ctx);

      const plinthMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.72, metalness: 0.35 })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.45,
          roughness: 0.28,
          metalness: 0.45,
        })
      );

      // Subtle architectural launch pedestal in north-castle slot
      const markerGroup = new THREE.Group();
      const pad = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.05, 1.2, 0.14, 8)),
        plinthMat
      );
      pad.position.y = 0.07;
      const ring = new THREE.Mesh(
        tracker.trackGeo(new THREE.RingGeometry(0.58, 0.80, 16)),
        beaconMat
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.15;
      const column = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.92, 8)),
        plinthMat
      );
      column.position.y = 0.56;
      const emblem = new THREE.Mesh(
        tracker.trackGeo(new THREE.OctahedronGeometry(0.24, 0)),
        beaconMat
      );
      emblem.position.y = 1.18;
      markerGroup.add(pad, ring, column, emblem);
      enableCastReceiveShadows(markerGroup);
      root.add(markerGroup);

      shared = createTwinPoleSharedResources(tracker);
      const initial = evaluateTwinPoleTimeline(0);

      // 4 masked luxury investors on Main Central Bridge
      for (const inv of initial.investors) {
        const rig = buildLuxuryInvestorRig(inv, shared, tracker);
        investorRigs.set(inv.id, rig);
        investorsGroup.add(rig.root);

        if (inv.hasCigar) {
          smokeRig = buildSmokePlumeRig(tracker);
          rig.root.add(smokeRig.group);
        }
      }

      // 4 protection guard soldiers standing behind the investors
      for (const g of initial.guards) {
        const guardRig = buildBridgeGuardRig(g, ctx);
        guardRigs.set(g.id, guardRig);
        investorsGroup.add(guardRig.root);
      }

      // 4 luxury cars parked behind investors & guards on Main Bridge
      for (const car of initial.cars) {
        const carRig = buildLuxuryCarRig(car, shared, tracker);
        carRigs.push(carRig);
        investorsGroup.add(carRig.root);
      }

      // Blue Holographic Police Station + Adjacent LowPolyHouse (`element/house/LowPolyHouseElement.js`)
      policeRig = buildPoliceStationRig(shared, tracker);
      worldStageGroup.add(policeRig.root);

      houseRig = buildAdjacentHouseRig(ctx, tracker);
      worldStageGroup.add(houseRig.wrapper);

      // Moving sedan driving toward Eastern Bridge south checkpoint
      checkpointCarRig = buildLuxuryCarRig(
        {
          id: 'east-checkpoint-sedan',
          paintHex: initial.checkpointCar.paintHex,
          position: initial.checkpointCar.position,
          yaw: initial.checkpointCar.yaw,
        },
        shared,
        tracker
      );
      checkpointCarRig.root.visible = false;
      worldStageGroup.add(checkpointCarRig.root);

      worldStageGroup.visible = false;
      root.add(worldStageGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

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

      if (beaconMat) {
        const boost = mode === 'playing' ? 1.0 : mode === 'paused' ? 0.65 : 0.32;
        beaconMat.emissiveIntensity =
          boost * (0.75 + 0.25 * Math.sin(elapsedSeconds * 2.4)) + env.nightFactor * 0.4;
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
        cinematicTime += dt * speed;

        if (cinematicTime >= TWIN_POLE_DURATION_SECONDS) {
          cinematicTime = TWIN_POLE_DURATION_SECONDS;
          mode = 'completed';
          syncAudioToPlayState(false, cinematicTime);
          const endFrame = evaluateTwinPoleTimeline(cinematicTime);
          applyFrameState(endFrame, env, hasOwnedCamera);
          lastAppliedTime = cinematicTime;
          lastNightFactor = env.nightFactor;
          releaseCameraControl();
          elementCtx.setAnimationActive?.(false);
          return;
        }

        syncAudioToPlayState(true, cinematicTime, speed);
        const frame = evaluateTwinPoleTimeline(cinematicTime);
        applyFrameState(frame, env, hasOwnedCamera);
        lastAppliedTime = cinematicTime;
        lastNightFactor = env.nightFactor;
        return;
      }

      worldStageGroup.visible = true;
      if (lastAppliedTime !== cinematicTime || Math.abs(lastNightFactor - env.nightFactor) > 0.01) {
        const frame = evaluateTwinPoleTimeline(cinematicTime);
        applyFrameState(frame, env, false);
        lastAppliedTime = cinematicTime;
        lastNightFactor = env.nightFactor;
      }
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;
      const clamped = Math.max(0, Math.min(TWIN_POLE_DURATION_SECONDS, timeSeconds));
      cinematicTime = clamped;
      worldStageGroup.visible = true;

      const frame = evaluateTwinPoleTimeline(clamped);
      applyFrameState(frame, env, true);
      lastAppliedTime = clamped;
      lastNightFactor = env.nightFactor;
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
        boundingRadius: 950,
        currentTimeSeconds: cinematicTime,
        durationSeconds: TWIN_POLE_DURATION_SECONDS,
      };
    },

    onDisable(): void {
      stopAndCleanUp();
    },

    dispose(): void {
      stopAndCleanUp();
      if (narrationAudio) {
        narrationAudio.pause();
        narrationAudio.removeAttribute('src');
        narrationAudio.load();
        narrationAudio = null;
      }
      houseRig?.instance.dispose();
      houseRig = null;
      for (const g of guardRigs.values()) {
        g.instance.dispose();
      }
      guardRigs.clear();
      policeRig = null;
      smokeRig = null;
      checkpointCarRig = null;
      investorRigs.clear();
      carRigs.length = 0;
      beaconMat = null;
      shared = null;
      elementCtx = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 24 };
    },
  };
}

const twinPoleOpeningDefinition: ElementModuleDefinition = {
  id: 'twin-pole-opening-01',
  type: 'twin-pole-opening',
  name: 'Twin-Pole Opening — افتتاح مدينة القطبين',
  label: 'Twin-Pole City Launch Film (96s)',
  description:
    'Synchronized with narration: 8s centered world opening, 3s North Pole & 3s South Pole overflights, 6s mid-air glide between poles, extended unobstructed Investors showcase on Al-Marbat Bridge, blue holographic Police Station & LowPolyHouse, same-street sedan chase to East Bridge, and zero-stop under-bridge finale.',
  region: 'north',
  neighborhood: 'north-castle',
  defaultVariant: 'launch-film',
  variants: ['launch-film'],
  defaultFootprint: { width: 2.8, depth: 2.8 },
  defaultColor: '#1e293b',
  defaultAccentColor: '#38bdf8',
  animation: {
    riseOnMount: false,
    ambientMotion: false,
    speed: 1,
    hasAnimation: true,
    visibilityPolicy: 'always-active',
    importance: 'critical',
    boundingRadius: 950,
    durationSeconds: TWIN_POLE_DURATION_SECONDS,
  },
  interaction: {
    selectable: true,
    focusZoomDistance: 16,
    isCameraDirector: true,
    actions: [
      { id: 'toggle', label: 'Play / Pause Opening' },
      { id: 'restart', label: 'Restart Film' },
      { id: 'stop', label: 'Stop & Clean Up' },
    ],
  },
  create: createTwinPoleOpeningElement,
};

export default twinPoleOpeningDefinition;
