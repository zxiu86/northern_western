import test from 'node:test';
import assert from 'node:assert/strict';
import '../../kernel/Core';
import {
  CameraPose,
  ElementCameraBridge,
  ElementContext,
  ElementManifest,
} from '../../api/APIContract';
import { WorldAPI } from '../../api/WorldAPI';
import { BRIDGE_ZONES, getTerrainGroundHeight, WORLD_DIMENSIONS } from '../../data/worldConfig';
import { CinematicTourSpline, TOUR_STAGES } from '../shared/CinematicTourPlanner';
import cinematicCameraDefinition, { createCinematicCameraElement } from './CinematicCameraElement';

test('CinematicTourSpline covers all 8 stages smoothly with safe terrain, water, and pylon clearance', () => {
  const elements = WorldAPI.listElements();
  const spline = new CinematicTourSpline(elements);

  assert.equal(TOUR_STAGES.length, 8);
  assert.ok(spline.getSampleCount() >= 300);

  const visitedStages = new Set<string>();
  const mainBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;

  let prevPos: { x: number; y: number; z: number } | null = null;
  let maxStepJump = 0;

  for (let i = 0; i <= 360; i++) {
    const u = i / 360;
    const sample = spline.sampleAt(u);
    visitedStages.add(sample.stageId);

    // Every sample finite & inside playable bounds
    assert.ok(Number.isFinite(sample.position.x));
    assert.ok(Number.isFinite(sample.position.y));
    assert.ok(Number.isFinite(sample.position.z));
    assert.ok(Number.isFinite(sample.target.x));
    assert.ok(Number.isFinite(sample.fov) && sample.fov >= 30 && sample.fov <= 70);

    // Above terrain and above river water surface
    const groundY = getTerrainGroundHeight(sample.position.x, sample.position.z);
    assert.ok(
      sample.position.y >= groundY + 5.5,
      `Sample u=${u.toFixed(3)} too close to terrain (${sample.position.y.toFixed(2)} < ${(groundY + 5.5).toFixed(2)})`
    );
    assert.ok(
      sample.position.y >= WORLD_DIMENSIONS.waterSurfaceY + 6.5,
      `Sample u=${u.toFixed(3)} dipped near water (${sample.position.y.toFixed(2)})`
    );

    // Stay clear of main bridge 28m pylons
    for (const sign of [-1, 1]) {
      const offset = mainBridge.deckLength * 0.22 * sign;
      const px = mainBridge.centerX + mainBridge.axisX * offset;
      const pz = mainBridge.centerZ + mainBridge.axisZ * offset;
      const dist = Math.hypot(sample.position.x - px, sample.position.z - pz);
      if (sample.position.y < mainBridge.deckElevation + 32) {
        assert.ok(dist >= 14, `Camera clipped near main bridge pylon (dist=${dist.toFixed(1)}m)`);
      }
    }

    if (prevPos) {
      const step = Math.hypot(
        sample.position.x - prevPos.x,
        sample.position.y - prevPos.y,
        sample.position.z - prevPos.z
      );
      if (step > maxStepJump) maxStepJump = step;
    }
    prevPos = { ...sample.position };
  }

  // Must visit all 8 stages cleanly and wrap seam seamlessly without teleport jump
  assert.equal(visitedStages.size, 8);
  assert.ok(maxStepJump < 28, `Unexpected spline step jump (${maxStepJump.toFixed(2)}m)`);
});

test('CinematicCameraElement drives camera smoothly, yields immediately on user interrupt, and cleans up on disable/dispose', () => {
  let owner: string | null = null;
  let interruptCb: (() => void) | undefined;
  let lastPose: CameraPose = {
    position: { x: 0, y: 390, z: 580 },
    target: { x: 0, y: 0, z: 10 },
    fov: 46,
  };
  let setPoseCalls = 0;
  let releaseCalls = 0;
  const activeFlags: boolean[] = [];

  const mockBridge: ElementCameraBridge = {
    acquire(elementId, onUserInterrupt) {
      owner = elementId;
      interruptCb = onUserInterrupt;
      return true;
    },
    release(elementId) {
      if (owner === elementId) {
        owner = null;
        interruptCb = undefined;
        releaseCalls += 1;
      }
    },
    setPose(elementId, pose) {
      if (owner !== elementId) return false;
      lastPose = {
        position: { ...pose.position },
        target: { ...pose.target },
        fov: pose.fov,
      };
      setPoseCalls += 1;
      return true;
    },
    getPose() {
      return lastPose;
    },
    isOwner(elementId) {
      return owner === elementId;
    },
  };

  const manifest: ElementManifest = {
    id: cinematicCameraDefinition.id ?? 'cinematic-camera-01',
    type: cinematicCameraDefinition.type ?? 'cinematic-camera',
    name: cinematicCameraDefinition.name ?? 'Cinematic World Tour',
    region: cinematicCameraDefinition.region ?? 'north',
    neighborhood: cinematicCameraDefinition.neighborhood ?? 'north-castle',
    animation: cinematicCameraDefinition.animation,
    interaction: cinematicCameraDefinition.interaction,
    implementation: createCinematicCameraElement,
  };

  const ctx: ElementContext = {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    variant: 'world-tour',
    placement: {
      slotId: 'north-castle-slot-01',
      region: 'north',
      neighborhood: 'north-castle',
      position: { x: 0, y: 4, z: -200 },
      rotationY: 0,
      footprint: { width: 2.8, depth: 2.8 },
    },
    settings: { color: '#334155', accentColor: '#f59e0b' },
    metadata: {},
    animation: { ...cinematicCameraDefinition.animation! },
    getGroundHeight: (x, z) => getTerrainGroundHeight(x, z),
    camera: mockBridge,
    setAnimationActive(playing) {
      activeFlags.push(playing);
    },
    reportError: () => {},
  };

  const instance = createCinematicCameraElement(manifest);
  instance.build(ctx);
  instance.mount?.(ctx);

  assert.equal(instance.getAnimationState?.().playing, true);
  assert.equal(instance.getAnimationState?.().policy, 'always-active');

  // Tick several frames: camera must smoothly move from initial pose without jumping
  for (let i = 0; i < 40; i++) {
    instance.update?.(0.05, i * 0.05, { isNight: false, nightFactor: 0, cameraDistance: 100 });
  }
  assert.equal(owner, manifest.id);
  assert.equal(setPoseCalls, 40);
  assert.notDeepEqual(lastPose.position, { x: 0, y: 390, z: 580 });

  // User interrupt must immediately pause tour & notify kernel
  interruptCb?.();
  assert.equal(instance.getAnimationState?.().playing, false);
  const callsAfterInterrupt = setPoseCalls;
  instance.update?.(0.05, 2.5, { isNight: false, nightFactor: 0, cameraDistance: 100 });
  assert.equal(setPoseCalls, callsAfterInterrupt);

  // Resume via onInteract('toggle') and verify camera moves again cleanly
  instance.onInteract?.('toggle');
  assert.equal(instance.getAnimationState?.().playing, true);
  instance.update?.(0.05, 3.0, { isNight: false, nightFactor: 0, cameraDistance: 100 });
  assert.ok(setPoseCalls > callsAfterInterrupt);

  // Disable / dispose releases camera cleanly
  instance.onDisable?.();
  assert.equal(owner, null);
  assert.ok(releaseCalls >= 1);
  instance.dispose();
  assert.ok(activeFlags.includes(true) && activeFlags.includes(false));
});

test('CinematicCameraElement.evaluateAt outputs exact deterministic poses for offline fixed timestamps', () => {
  let lastPose: CameraPose | null = null;
  const mockBridge: ElementCameraBridge = {
    acquire: () => true,
    release: () => {},
    setPose: (_id, pose) => {
      lastPose = {
        position: { ...pose.position },
        target: { ...pose.target },
        fov: pose.fov,
      };
      return true;
    },
    getPose: () => lastPose,
    isOwner: () => true,
  };

  const manifest: ElementManifest = {
    id: 'cinematic-camera-offline-test',
    type: 'cinematic-camera',
    name: 'Offline Test Camera',
    region: 'north',
    neighborhood: 'north-castle',
    animation: cinematicCameraDefinition.animation,
    interaction: cinematicCameraDefinition.interaction,
    implementation: createCinematicCameraElement,
  };

  const ctx: ElementContext = {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    variant: 'world-tour',
    placement: {
      slotId: 'north-castle-slot-01',
      region: 'north',
      neighborhood: 'north-castle',
      position: { x: 0, y: 4, z: -200 },
      rotationY: 0,
      footprint: { width: 2.8, depth: 2.8 },
    },
    settings: {},
    metadata: {},
    animation: { ...cinematicCameraDefinition.animation! },
    getGroundHeight: (x, z) => getTerrainGroundHeight(x, z),
    camera: mockBridge,
    setAnimationActive: () => {},
    reportError: () => {},
  };

  const inst = createCinematicCameraElement(manifest);
  inst.build(ctx);
  inst.mount?.(ctx);

  inst.evaluateAt?.(0, { isNight: false, nightFactor: 0 });
  const poseAt0 = { ...lastPose! };

  inst.evaluateAt?.(17, { isNight: false, nightFactor: 0 });
  const poseAt17 = { ...lastPose! };
  assert.notDeepEqual(poseAt0.position, poseAt17.position);

  inst.evaluateAt?.(0, { isNight: false, nightFactor: 0 });
  assert.deepEqual(lastPose, poseAt0);
  inst.dispose();
});
