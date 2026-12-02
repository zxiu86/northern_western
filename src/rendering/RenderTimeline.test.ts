import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ElementSummary } from '../api/APIContract';
import {
  buildAnimationCatalog,
  calculateTargetBitrate,
  calculateTotalFrames,
  computeElementShowcaseCamera,
  computeProgressMetrics,
  createEnvironmentForTime,
  getFrameDurationMicroseconds,
  getFramePtsMicroseconds,
  getFrameTimestampSeconds,
  resolveRenderDimensions,
  sanitizeFilename,
} from './RenderTimeline';

test('Pure offline rendering logic modules contain zero Three.js or DOM globals', () => {
  for (const filePath of [
    'src/rendering/RenderTypes.ts',
    'src/rendering/RenderTimeline.ts',
    'src/rendering/RenderQueueManager.ts',
  ]) {
    const content = fs.readFileSync(path.resolve(filePath), 'utf-8');
    assert.equal(
      /from\s+['"]three/.test(content),
      false,
      `Forbidden Three.js import found in ${filePath}`
    );
  }
});

test('Fixed-time offline timestamps and microsecond PTS are exact regardless of frame speed', () => {
  assert.equal(calculateTotalFrames(2, 60), 120);
  assert.equal(calculateTotalFrames(2.5, 24), 60);

  assert.equal(getFrameTimestampSeconds(0, 60, 0), 0);
  assert.ok(Math.abs(getFrameTimestampSeconds(1, 60, 0) - 1 / 60) < 1e-12);
  assert.ok(Math.abs(getFrameTimestampSeconds(30, 60, 5) - 5.5) < 1e-12);

  assert.equal(getFramePtsMicroseconds(0, 60), 0);
  assert.equal(getFramePtsMicroseconds(1, 60), 16667);
  assert.equal(getFramePtsMicroseconds(60, 60), 1_000_000);
  assert.equal(getFrameDurationMicroseconds(30), 33333);
});

test('Resolution presets, aspect ratios, and custom dimensions always produce even clamped integers', () => {
  assert.deepEqual(resolveRenderDimensions('480p', '16:9', 0, 0), { width: 854, height: 480 });
  assert.deepEqual(resolveRenderDimensions('720p', '16:9', 0, 0), { width: 1280, height: 720 });
  assert.deepEqual(resolveRenderDimensions('1080p', '16:9', 0, 0), { width: 1920, height: 1080 });
  assert.deepEqual(resolveRenderDimensions('1440p', '16:9', 0, 0), { width: 2560, height: 1440 });
  assert.deepEqual(resolveRenderDimensions('2160p', '16:9', 0, 0), { width: 3840, height: 2160 });

  assert.deepEqual(resolveRenderDimensions('1080p', '1:1', 0, 0), { width: 1080, height: 1080 });
  assert.deepEqual(resolveRenderDimensions('720p', '4:3', 0, 0), { width: 960, height: 720 });
  assert.deepEqual(resolveRenderDimensions('1080p', '9:16', 0, 0), { width: 1080, height: 1920 });
  assert.deepEqual(resolveRenderDimensions('720p', '9:16', 0, 0), { width: 720, height: 1280 });
  assert.deepEqual(resolveRenderDimensions('1080p', '4:5', 0, 0), { width: 1080, height: 1350 });
  assert.deepEqual(resolveRenderDimensions('custom', 'custom', 1279, 721), { width: 1278, height: 720 });

  // Respects hardware max texture/renderbuffer bounds
  const capped = resolveRenderDimensions('2160p', '16:9', 0, 0, 2048);
  assert.ok(capped.width <= 2048 && capped.height <= 2048);
  assert.equal(capped.width % 2, 0);
  assert.equal(capped.height % 2, 0);

  const cappedPortrait = resolveRenderDimensions('2160p', '9:16', 0, 0, 2048);
  assert.ok(cappedPortrait.width <= 2048 && cappedPortrait.height <= 2048);
  assert.ok(cappedPortrait.height > cappedPortrait.width);
  assert.equal(cappedPortrait.width % 2, 0);
  assert.equal(cappedPortrait.height % 2, 0);
});

test('Bitrate scaling, progress metrics, filename sanitization, lighting override, and showcase camera are deterministic', () => {
  const bPreview = calculateTargetBitrate(1280, 720, 30, 'preview');
  const bStandard = calculateTargetBitrate(1280, 720, 30, 'standard');
  const bUltra = calculateTargetBitrate(1280, 720, 30, 'ultra');
  assert.ok(bPreview < bStandard && bStandard < bUltra);

  const prog = computeProgressMetrics(30, 60, 2000);
  assert.equal(prog.percentage, 50);
  assert.equal(prog.elapsedSeconds, 2);
  assert.equal(prog.renderSpeedFps, 15);
  assert.equal(prog.estimatedRemainingSeconds, 2);

  assert.equal(sanitizeFilename('  My Export Clip!!.mp4 ', 'webm'), 'My-Export-Clip.webm');

  assert.deepEqual(createEnvironmentForTime('daylight', 0.9), { isNight: false, nightFactor: 0 });
  assert.deepEqual(createEnvironmentForTime('night', 0.1), { isNight: true, nightFactor: 1 });
  assert.deepEqual(createEnvironmentForTime('live', 0.75), { isNight: true, nightFactor: 0.75 });

  const placement = {
    slotId: 'south-cafes-slot-01',
    region: 'south' as const,
    neighborhood: 'south-cafes' as const,
    position: { x: 100, y: 2, z: 200 },
    rotationY: 0.4,
    footprint: { width: 10, depth: 10 },
  };
  const cam0 = computeElementShowcaseCamera(placement, 0, 8, 9);
  const cam0Again = computeElementShowcaseCamera(placement, 0, 8, 9);
  const camMid = computeElementShowcaseCamera(placement, 4, 8, 9);
  assert.deepEqual(cam0, cam0Again);
  assert.notDeepEqual(cam0.position, camMid.position);
});

test('buildAnimationCatalog prioritizes active camera director and filters inactive/static elements', () => {
  const fakeElements: ElementSummary[] = [
    {
      id: 'static-house-01',
      type: 'house',
      name: 'Static House',
      variant: 'classic',
      region: 'north',
      neighborhood: 'north-quiet',
      stage: 'ACTIVE',
      active: true,
      placement: {
        slotId: 's1',
        region: 'north',
        neighborhood: 'north-quiet',
        position: { x: 0, y: 0, z: 0 },
        rotationY: 0,
        footprint: { width: 5, depth: 5 },
      },
      settings: {},
      metadata: {},
      animation: { hasAnimation: false },
      interaction: {},
      meshCount: 1,
      triangleEstimate: 12,
      createdAt: '',
    },
    {
      id: 'cafe-01',
      type: 'cafe',
      name: 'Harbor Cafe',
      variant: 'default',
      region: 'south',
      neighborhood: 'south-cafes',
      stage: 'ACTIVE',
      active: true,
      placement: {
        slotId: 's2',
        region: 'south',
        neighborhood: 'south-cafes',
        position: { x: 10, y: 0, z: 10 },
        rotationY: 0,
        footprint: { width: 8, depth: 8 },
      },
      settings: {},
      metadata: {},
      animation: { hasAnimation: true, durationSeconds: 8 },
      interaction: {},
      meshCount: 2,
      triangleEstimate: 24,
      createdAt: '',
    },
    {
      id: 'cinematic-camera-01',
      type: 'cinematic-camera',
      name: 'Cinematic World Tour',
      variant: 'world-tour',
      region: 'north',
      neighborhood: 'north-castle',
      stage: 'ACTIVE',
      active: true,
      placement: {
        slotId: 's3',
        region: 'north',
        neighborhood: 'north-castle',
        position: { x: 20, y: 0, z: 20 },
        rotationY: 0,
        footprint: { width: 3, depth: 3 },
      },
      settings: {},
      metadata: {},
      animation: { hasAnimation: true, durationSeconds: 68 },
      interaction: { isCameraDirector: true },
      meshCount: 3,
      triangleEstimate: 36,
      createdAt: '',
    },
  ];

  const catalog = buildAnimationCatalog(fakeElements);
  assert.equal(catalog.length, 2);
  assert.equal(catalog[0].id, 'cinematic-camera-01');
  assert.equal(catalog[0].defaultDurationSeconds, 68);
  assert.equal(catalog[1].id, 'cafe-01');
  assert.equal(catalog[1].defaultDurationSeconds, 8);

  const extraCatalog = buildAnimationCatalog([
    ...fakeElements,
    {
      ...fakeElements[2],
      id: 'night-battle-01',
      type: 'night-battle-cinematic',
      name: 'Night Battle',
      animation: { hasAnimation: true, durationSeconds: 90 },
      interaction: { isCameraDirector: true },
    },
    {
      ...fakeElements[1],
      id: 'zero-dur-01',
      name: 'Zero Duration Prop',
      animation: { hasAnimation: true, durationSeconds: 0 },
    },
  ]);
  assert.equal(extraCatalog.find((c) => c.id === 'night-battle-01')?.defaultDurationSeconds, 90);
  assert.equal(extraCatalog.find((c) => c.id === 'zero-dur-01')?.defaultDurationSeconds, 8);
});
