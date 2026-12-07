import * as THREE from 'three';
import {
  ElementAnimationStatus,
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { ElementResourceTracker, countObjectMeshAndTriangleStats } from '../shared/materialUtils';
import {
  CITY_BUILDINGS,
  CITY_URBAN_PROPS,
  HERO_HOUSE_1_SPEC,
  RIVER_CITY_AUDIO_DURATION_SECONDS,
  RIVER_CITY_AUDIO_URL,
  RIVER_CITY_FILM_DURATION_SECONDS,
  RIVER_CITY_FILM_SCENES,
  RiverCityFilmFrameState,
  TRAFFIC_VEHICLE_SPECS,
  WATERFRONT_HOUSES,
  evaluateRiverCityFilmTimeline,
} from '../shared/riverCityFilm/RiverCityFilmTimeline';
import type { HouseGroupLayoutConfig } from '../../world/HouseGateSolver';
import {
  BridgeWarningRig,
  FilmVehicleRig,
  HeroHouseRig,
  InstancedCityRig,
  NeighborHouseRig,
  RiverCitySharedResources,
  SupplyTruckRig,
  ThreatAtmosphereRig,
  buildBridgeWarningRig,
  buildHeroHouseRig,
  buildInstancedCityBatches,
  buildSupplyTruckRig,
  buildThreatAtmosphereRig,
  buildTrafficVehicleRig,
  buildWaterfrontNeighborHouseRig,
  createRiverCitySharedResources,
} from '../shared/riverCityFilm/RiverCityFilmAssets';

type PlaybackMode = 'idle' | 'playing' | 'paused' | 'completed';

/**
 * RiverCityFilmElement — "قصة مدينة النهر — River City Narrative Film" (90s)
 * ---------------------------------------------------------------------------
 * 90-second 3D cinematic film without HUD montage:
 *  - Act I–II (0.00–21.00s): Detailed realistic South metropolis, sunset skyscrapers, mid-rises, villas & live traffic.
 *  - Act III  (21.00–34.50s): Extended outer-to-inner city vanish (21.8->30.0s) + clear empty-city reveal leaving ONLY Hero House #1.
 *  - Act IV–VI (34.50–55.50s): Unbroken, continuous camera swoop toward Hero House #1 -> Crest #1 -> RTL door calligraphy ("اسمك هنا").
 *  - Act VII  (55.50–68.50s): Smooth pullback as 9 neighboring waterfront villas emerge in a harmonious 2x5 riverside crescent.
 *  - Act VIII–X (68.50–90.00s): Grand Bridge warning & halted food supply convoy + Day-2 sculptural choice dioramas.
 */
export function createRiverCityFilmElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  const worldStageGroup = new THREE.Group();
  worldStageGroup.name = `${manifest.id}-world-stage`;
  worldStageGroup.visible = false;

  let shared: RiverCitySharedResources | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let instancedCityRig: InstancedCityRig | null = null;
  const trafficRigs: FilmVehicleRig[] = [];
  let heroHouseRig: HeroHouseRig | null = null;
  const neighborRigs: NeighborHouseRig[] = [];
  let neighborAccentLights: THREE.PointLight[] = [];
  let threatRig: ThreatAtmosphereRig | null = null;
  let bridgeWarningRig: BridgeWarningRig | null = null;
  const supplyTruckRigs: SupplyTruckRig[] = [];

  let elementCtx: ElementContext | null = null;
  let mode: PlaybackMode = 'idle';
  let cinematicTime = 0;
  let hasOwnedCamera = false;
  let lastAppliedTime = -1;
  let lastAppliedAspect = -1;
  let lastNightFactor = -1;
  let meshCount = 0;
  let triangleEstimate = 0;
  let narrationAudio: HTMLAudioElement | null = null;
  let activeHouseGroupLayout: HouseGroupLayoutConfig | null = null;

  const readLayoutFromContext = (ctx: ElementContext | null): HouseGroupLayoutConfig | null => {
    const candidate = ctx?.settings?.houseGroupLayout as HouseGroupLayoutConfig | undefined;
    if (candidate && Array.isArray(candidate.houses) && candidate.houses.length === 10) {
      return candidate;
    }
    return null;
  };

  const ensureNarrationAudio = (): HTMLAudioElement | null => {
    if (narrationAudio) return narrationAudio;
    if (typeof Audio === 'undefined') return null;
    const audio = new Audio(RIVER_CITY_AUDIO_URL);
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
    const maxAudioSec =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : RIVER_CITY_AUDIO_DURATION_SECONDS;
    if (timeSec >= maxAudioSec) {
      if (!audio.paused) audio.pause();
      return;
    }
    audio.playbackRate = Math.max(0.25, Math.min(4, speed));
    if (Math.abs((audio.currentTime || 0) - timeSec) > 0.3 || audio.paused) {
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
      syncAudioToPlayState(false, cinematicTime);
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

  const getViewportAspect = (env?: EnvironmentUpdateState): number => {
    if (typeof env?.viewportAspect === 'number' && Number.isFinite(env.viewportAspect)) {
      return env.viewportAspect;
    }
    return elementCtx?.camera?.getPose()?.aspect ?? 16 / 9;
  };

  const applyFrameState = (
    state: RiverCityFilmFrameState,
    env: EnvironmentUpdateState,
    applyCamera: boolean
  ): void => {
    const nightBoost = (env.nightFactor ?? 0) * 0.45;

    // 1. Batched Instanced South Metropolis & Urban Streetscape + Sunset Window Glow
    if (instancedCityRig) {
      instancedCityRig.update(state.buildingStates, state.timeSeconds, state.cityPresence);
    }

    if (shared) {
      const winEmissive = 0.52 + state.threatAtmosphere.intensity * 0.48 + nightBoost;
      for (let i = 0; i < shared.windowMats.length; i++) {
        shared.windowMats[i].emissiveIntensity = winEmissive;
      }
      shared.lampGlowMat.emissiveIntensity = 1.5 + state.threatAtmosphere.intensity * 0.4 + nightBoost * 0.85;
      shared.wallWashMat.opacity = Math.min(0.95, 0.58 + state.heroHouse.interiorGlow * 0.25 + nightBoost * 0.4);
    }

    // 2. Bidirectional Traffic
    for (let i = 0; i < trafficRigs.length; i++) {
      const rig = trafficRigs[i];
      const vState = state.vehicles[i];
      if (!vState || !vState.visible) {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;
      rig.root.position.set(vState.position.x, vState.position.y, vState.position.z);
      rig.root.rotation.y = vState.yaw;
      const scaleS = 0.72 + 0.28 * vState.opacity;
      rig.root.scale.setScalar(scaleS);
      for (let w = 0; w < rig.wheels.length; w++) {
        rig.wheels[w].rotation.x = vState.wheelSpinRad;
      }
    }

    // 3. Threat Atmosphere
    if (threatRig) {
      const ti = state.threatAtmosphere.intensity;
      threatRig.group.visible = ti > 0.01;
      if (threatRig.group.visible) {
        threatRig.domeMat.opacity = ti * 0.48;
        threatRig.monolithMat.opacity = ti * 0.92;
        threatRig.monolithMat.emissiveIntensity = 0.22 + ti * 0.55;
      }
    }

    // 4. Hero House #1 + RTL Calligraphy Nameplate (dynamically reflects relocated position & front-gate yaw)
    if (heroHouseRig) {
      const hh = state.heroHouse;
      heroHouseRig.root.visible = hh.visible;
      heroHouseRig.root.position.set(hh.position.x, hh.position.y, hh.position.z);
      heroHouseRig.root.rotation.y = hh.yaw;
      heroHouseRig.windowGlowMat.emissiveIntensity =
        0.24 + hh.interiorGlow * 1.15 + nightBoost;
      heroHouseRig.porchLanternMat.emissiveIntensity =
        0.85 + hh.interiorGlow * 1.15 + nightBoost;
      heroHouseRig.porchLight.intensity = 1.1 + hh.interiorGlow * 1.7 + nightBoost * 0.6;
      heroHouseRig.courtyardLight.intensity = 0.6 + hh.interiorGlow * 1.15 + nightBoost * 0.5;

      const ringMat = heroHouseRig.highlightRing.material as THREE.MeshBasicMaterial;
      ringMat.opacity = hh.highlightPulse * 0.85;
      heroHouseRig.highlightRing.visible = hh.highlightPulse > 0.02;

      // RTL Door Nameplate Calligraphy ("اسمك هنا")
      heroHouseRig.doorPlaqueGroup.visible = state.doorWriting.visible;
      if (state.doorWriting.visible) {
        const p = state.doorWriting.progress;
        heroHouseRig.calligraphyUniforms.uProgress.value = p;
        heroHouseRig.calligraphyUniforms.uGlow.value = state.doorWriting.glow;
        const activeWriting = p > 0.02 && p < 0.985;
        heroHouseRig.quillSpark.visible = activeWriting;
        if (activeWriting) {
          // Glides Right -> Left (u=1..0 => local X +0.76 -> -0.76)
          heroHouseRig.quillSpark.position.x = (0.5 - p) * 1.52;
        }
      }
    }

    // 5. Neighboring 9 Waterfront Houses (Total 10 nearest the river or relocated district)
    let neighborPresence = 0;
    for (let i = 0; i < neighborRigs.length; i++) {
      const rig = neighborRigs[i];
      const nState = state.waterfrontHouses[i];
      if (!nState || !nState.visible) {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;
      rig.root.position.set(nState.position.x, nState.position.y, nState.position.z);
      rig.root.rotation.y = nState.yaw;
      rig.windowGlowMat.emissiveIntensity = 0.36 + nState.interiorGlow * 0.82 + nightBoost;
      rig.porchLightMat.emissiveIntensity = 0.85 + nState.interiorGlow * 0.9 + nightBoost;
      neighborPresence = Math.max(neighborPresence, nState.riseProgress);
    }
    if (neighborAccentLights.length >= 2) {
      const cx = activeHouseGroupLayout?.anchorCenter.x ?? -128;
      const cz = activeHouseGroupLayout?.anchorCenter.z ?? 84;
      const gy = state.heroHouse.position.y;
      neighborAccentLights[0].position.set(cx - 30, gy + 8.5, cz - 6);
      neighborAccentLights[1].position.set(cx + 35, gy + 8.5, cz + 10);
    }
    for (let i = 0; i < neighborAccentLights.length; i++) {
      neighborAccentLights[i].intensity = neighborPresence * (1.25 + nightBoost * 0.7);
    }

    // 6. Bridge Warning & Blocked Food Supply Convoy
    if (bridgeWarningRig) {
      const bw = state.bridgeWarning;
      bridgeWarningRig.group.visible = bw.active;
      if (bw.active) {
        bridgeWarningRig.group.position.set(
          bw.barrierCenter.x,
          bw.barrierCenter.y,
          bw.barrierCenter.z
        );
        bridgeWarningRig.group.rotation.y = bw.barrierYaw;
        // Pivots from open vertical (+1.35 rad) down to horizontal (0 rad)
        bridgeWarningRig.armGroup.rotation.z = (1 - bw.barrierDrop) * 1.35;
        bridgeWarningRig.beaconMat.emissiveIntensity = 0.4 + bw.cutoffPulse * 1.8;
        bridgeWarningRig.chevronMat.opacity = 0.35 + bw.cutoffPulse * 0.55;
      }
    }

    for (let i = 0; i < supplyTruckRigs.length; i++) {
      const rig = supplyTruckRigs[i];
      const tState = state.supplyTrucks[i];
      if (!tState || !tState.visible) {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;
      rig.root.position.set(tState.position.x, tState.position.y, tState.position.z);
      rig.root.rotation.y = tState.yaw;
      rig.hazardMat.emissiveIntensity = 0.25 + tState.hazardBlink * 1.9;
      for (let w = 0; w < rig.wheels.length; w++) {
        rig.wheels[w].rotation.x = tState.wheelSpinRad;
      }
    }

    root.userData.riverCityFilmState = {
      timeSeconds: Number(state.timeSeconds.toFixed(3)),
      sceneId: state.scene.id,
      sceneTitleAr: state.scene.titleAr,
      cityPresence: Number(state.cityPresence.toFixed(3)),
      trafficFade: Number(state.trafficFade.toFixed(3)),
      doorWriteProgress: Number(state.doorWriting.progress.toFixed(3)),
      waterfrontHousesVisibleCount:
        1 + state.waterfrontHouses.filter((h) => h.visible).length,
      bridgeWarningActive: state.bridgeWarning.active,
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
    const aspect = getViewportAspect(defaultEnv);
    const state = evaluateRiverCityFilmTimeline(cinematicTime, aspect, activeHouseGroupLayout);
    applyFrameState(state, defaultEnv, hasOwnedCamera);
    lastAppliedTime = cinematicTime;
    lastAppliedAspect = aspect;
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
    lastAppliedAspect = -1;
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
    root.userData.riverCityFilmState = {
      timeSeconds: 0,
      sceneId: RIVER_CITY_FILM_SCENES[0].id,
      sceneTitleAr: RIVER_CITY_FILM_SCENES[0].titleAr,
      cityPresence: 0,
      trafficFade: 0,
      doorWriteProgress: 0,
      waterfrontHousesVisibleCount: 0,
      bridgeWarningActive: false,
      mode: 'idle',
    };
  };

  const seekToTime = (seconds: number): void => {
    if (tracker.isDisposed()) return;
    const clamped = Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, seconds));
    cinematicTime = clamped;
    mode = 'paused';
    syncAudioToPlayState(false, clamped);
    if (narrationAudio) {
      const maxAudioSec =
        Number.isFinite(narrationAudio.duration) && narrationAudio.duration > 0
          ? narrationAudio.duration
          : RIVER_CITY_AUDIO_DURATION_SECONDS;
      try {
        narrationAudio.currentTime = Math.min(clamped, maxAudioSec);
      } catch {
        // Ignore before metadata loads
      }
    }
    worldStageGroup.visible = true;
    elementCtx?.setAnimationActive?.(false);
    ensureCameraControl();
    const aspect = getViewportAspect(defaultEnv);
    const state = evaluateRiverCityFilmTimeline(clamped, aspect, activeHouseGroupLayout);
    applyFrameState(state, defaultEnv, hasOwnedCamera);
    lastAppliedTime = clamped;
    lastAppliedAspect = aspect;
  };

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      elementCtx = ctx;
      activeHouseGroupLayout = readLayoutFromContext(ctx);
      syncStageInverseTransform(ctx);

      const plinthMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.7, metalness: 0.35 })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#f59e0b',
          emissive: '#d97706',
          emissiveIntensity: 0.55,
          roughness: 0.28,
          metalness: 0.45,
        })
      );

      // Subtle architectural filmmaker pedestal marker in world slot
      const markerGroup = new THREE.Group();
      const pad = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.0, 1.15, 0.14, 8)),
        plinthMat
      );
      pad.position.y = 0.07;
      const ring = new THREE.Mesh(
        tracker.trackGeo(new THREE.RingGeometry(0.55, 0.78, 16)),
        beaconMat
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.15;
      const col = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 0.88, 8)),
        plinthMat
      );
      col.position.y = 0.54;
      const emblem = new THREE.Mesh(
        tracker.trackGeo(new THREE.OctahedronGeometry(0.24, 0)),
        beaconMat
      );
      emblem.position.y = 1.15;
      markerGroup.add(pad, ring, col, emblem);
      root.add(markerGroup);

      shared = createRiverCitySharedResources(tracker);

      // Build Batched Instanced South Metropolis City Architecture & Sunset Streetscape
      instancedCityRig = buildInstancedCityBatches(
        CITY_BUILDINGS,
        CITY_URBAN_PROPS,
        shared,
        tracker
      );
      worldStageGroup.add(instancedCityRig.group);

      // Build Bidirectional Traffic Fleet
      for (const vSpec of TRAFFIC_VEHICLE_SPECS) {
        const rig = buildTrafficVehicleRig(
          vSpec.archetype,
          vSpec.colorIndex,
          shared,
          tracker
        );
        trafficRigs.push(rig);
        worldStageGroup.add(rig.root);
      }

      // Threat Atmosphere Dome & Distant Unknown Kingdom Horizon Monoliths
      threatRig = buildThreatAtmosphereRig(tracker);
      worldStageGroup.add(threatRig.group);

      // Hero House #1 + Badge #1 + RTL Calligraphy Door Nameplate
      heroHouseRig = buildHeroHouseRig(HERO_HOUSE_1_SPEC, shared, tracker);
      worldStageGroup.add(heroHouseRig.root);

      // Neighboring 9 Waterfront Houses (Total 10 nearest the river)
      for (let i = 1; i < WATERFRONT_HOUSES.length; i++) {
        const nRig = buildWaterfrontNeighborHouseRig(WATERFRONT_HOUSES[i], shared, tracker);
        neighborRigs.push(nRig);
        worldStageGroup.add(nRig.root);
      }

      // Two warm calibrated neighborhood accent PointLights (keeping total active PointLights <= 4)
      const westHoodLight = new THREE.PointLight(0xffc978, 0, 56, 1.5);
      westHoodLight.position.set(-158, 9.5, 78);
      const eastHoodLight = new THREE.PointLight(0xffc978, 0, 52, 1.5);
      eastHoodLight.position.set(-88, 9.5, 95);
      neighborAccentLights = [westHoodLight, eastHoodLight];
      worldStageGroup.add(westHoodLight, eastHoodLight);

      // Bridge Warning Barrier & Supply Convoy Trucks
      bridgeWarningRig = buildBridgeWarningRig(tracker);
      worldStageGroup.add(bridgeWarningRig.group);

      for (let i = 0; i < 2; i++) {
        const truckRig = buildSupplyTruckRig(shared, tracker);
        truckRig.root.visible = false;
        supplyTruckRigs.push(truckRig);
        worldStageGroup.add(truckRig.root);
      }

      worldStageGroup.visible = false;
      root.add(worldStageGroup);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    mount(ctx: ElementContext): void {
      elementCtx = ctx;
      activeHouseGroupLayout = readLayoutFromContext(ctx);
      syncStageInverseTransform(ctx);
      mode = 'idle';
      cinematicTime = 0;
      lastAppliedTime = -1;
      lastAppliedAspect = -1;
      worldStageGroup.visible = false;
      ctx.setAnimationActive?.(false);
    },

    update(deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;

      if (beaconMat) {
        const boost = mode === 'playing' ? 1.0 : mode === 'paused' ? 0.65 : 0.35;
        beaconMat.emissiveIntensity =
          boost * (0.75 + 0.25 * Math.sin(elapsedSeconds * 2.4)) + env.nightFactor * 0.4;
      }

      if (mode === 'idle') {
        if (worldStageGroup.visible) {
          worldStageGroup.visible = false;
        }
        return;
      }

      const aspect = getViewportAspect(env);

      if (mode === 'playing') {
        const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
        const speed = elementCtx.animation.speed ?? 1;
        cinematicTime += dt * speed;

        if (cinematicTime >= RIVER_CITY_FILM_DURATION_SECONDS) {
          cinematicTime = RIVER_CITY_FILM_DURATION_SECONDS;
          mode = 'completed';
          syncAudioToPlayState(false, cinematicTime);
          const endFrame = evaluateRiverCityFilmTimeline(
            cinematicTime,
            aspect,
            activeHouseGroupLayout
          );
          applyFrameState(endFrame, env, hasOwnedCamera);
          lastAppliedTime = cinematicTime;
          lastAppliedAspect = aspect;
          lastNightFactor = env.nightFactor;
          releaseCameraControl();
          elementCtx.setAnimationActive?.(false);
          return;
        }

        syncAudioToPlayState(true, cinematicTime, speed);
        const frame = evaluateRiverCityFilmTimeline(
          cinematicTime,
          aspect,
          activeHouseGroupLayout
        );
        applyFrameState(frame, env, hasOwnedCamera);
        lastAppliedTime = cinematicTime;
        lastAppliedAspect = aspect;
        lastNightFactor = env.nightFactor;
        return;
      }

      worldStageGroup.visible = true;
      if (
        lastAppliedTime !== cinematicTime ||
        Math.abs(lastAppliedAspect - aspect) > 0.01 ||
        Math.abs(lastNightFactor - env.nightFactor) > 0.01
      ) {
        const frame = evaluateRiverCityFilmTimeline(
          cinematicTime,
          aspect,
          activeHouseGroupLayout
        );
        applyFrameState(frame, env, false);
        lastAppliedTime = cinematicTime;
        lastAppliedAspect = aspect;
        lastNightFactor = env.nightFactor;
      }
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !elementCtx) return;
      activeHouseGroupLayout = readLayoutFromContext(elementCtx);
      const clamped = Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, timeSeconds));
      cinematicTime = clamped;
      worldStageGroup.visible = true;

      if (mode === 'playing') {
        syncAudioToPlayState(true, clamped, elementCtx.animation.speed ?? 1);
      }

      const aspect = getViewportAspect(env);
      const frame = evaluateRiverCityFilmTimeline(clamped, aspect, activeHouseGroupLayout);
      applyFrameState(frame, env, true);
      lastAppliedTime = clamped;
      lastAppliedAspect = aspect;
      lastNightFactor = env.nightFactor;
    },

    onInteract(action: string): void {
      if (tracker.isDisposed()) return;
      if (action === 'settings-updated') {
        activeHouseGroupLayout = readLayoutFromContext(elementCtx);
        lastAppliedTime = -1;
        if (mode !== 'idle' && elementCtx) {
          const aspect = getViewportAspect(defaultEnv);
          const frame = evaluateRiverCityFilmTimeline(
            cinematicTime,
            aspect,
            activeHouseGroupLayout
          );
          applyFrameState(frame, defaultEnv, hasOwnedCamera);
          lastAppliedTime = cinematicTime;
          lastAppliedAspect = aspect;
        }
        return;
      }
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
        durationSeconds: RIVER_CITY_FILM_DURATION_SECONDS,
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
      instancedCityRig = null;
      trafficRigs.length = 0;
      neighborRigs.length = 0;
      neighborAccentLights = [];
      supplyTruckRigs.length = 0;
      heroHouseRig = null;
      threatRig = null;
      bridgeWarningRig = null;
      beaconMat = null;
      shared = null;
      elementCtx = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const riverCityFilmDefinition: ElementModuleDefinition = {
  id: 'river-city-film-01',
  type: 'river-city-film',
  name: 'River City Survival Film — قصة مدينة النهر (90s)',
  label: 'فيلم مدينة النهر السينمائي (90ث)',
  description:
    '90-second 3D cinematic story: modern South skyline and bidirectional street traffic, extended city vanish & empty-city reveal leaving Hero House #1, continuous fluid camera swoop to Hero House #1 and RTL door nameplate calligraphy ("اسمك هنا"), smooth pullback as 9 arranged riverfront villas emerge with realistic architectural lighting, Grand Bridge warning with halted food supply trucks, and a 5-second straight backward vista pullback over the city and river.',
  region: 'south',
  defaultVariant: 'narrative-montage',
  variants: ['narrative-montage'],
  defaultFootprint: { width: 2.6, depth: 2.6 },
  defaultColor: '#1e293b',
  defaultAccentColor: '#f59e0b',
  animation: {
    riseOnMount: false,
    ambientMotion: false,
    speed: 1,
    hasAnimation: true,
    visibilityPolicy: 'always-active',
    importance: 'critical',
    boundingRadius: 950,
    durationSeconds: RIVER_CITY_FILM_DURATION_SECONDS,
  },
  interaction: {
    selectable: true,
    focusZoomDistance: 16,
    isCameraDirector: true,
    actions: [
      { id: 'toggle', label: 'تشغيل / إيقاف الفيلم' },
      { id: 'restart', label: 'إعادة الفيلم من البداية' },
      { id: 'stop', label: 'إيقاف وإخفاء' },
    ],
  },
  metadata: {
    isAnimationProp: true,
    tags: ['film-animation'],
  },
  create: createRiverCityFilmElement,
};

export default riverCityFilmDefinition;
