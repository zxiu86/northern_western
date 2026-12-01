import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCheckpointGopRanges,
  computeRemainingGopPlan,
  normalizeCompletedGops,
} from './RenderCheckpointPlanner';

test('RenderCheckpointPlanner contains zero Three.js or DOM dependencies', () => {
  const content = fs.readFileSync(path.resolve('src/rendering/RenderCheckpointPlanner.ts'), 'utf-8');
  assert.equal(/from\s+['"]three/.test(content), false);
  assert.equal(/\b(window|document)\b/.test(content), false);
});

test('buildCheckpointGopRanges partitions total frames cleanly into exact contiguous intervals', () => {
  const ranges = buildCheckpointGopRanges(100, 30);
  assert.deepEqual(ranges, [
    { startFrame: 0, endFrame: 30 },
    { startFrame: 30, endFrame: 60 },
    { startFrame: 60, endFrame: 90 },
    { startFrame: 90, endFrame: 100 },
  ]);
});

test('computeRemainingGopPlan resumes accurately after partial or out-of-order GOP completion', () => {
  const all = buildCheckpointGopRanges(90, 30); // [0..30], [30..60], [60..90]
  const plan = computeRemainingGopPlan(all, [
    { startFrame: 0, endFrame: 30, encodedBytes: 50000 },
    { startFrame: 60, endFrame: 90, encodedBytes: 42000 },
  ]);

  assert.equal(plan.savedFrames, 60);
  assert.equal(plan.savedBytes, 92000);
  assert.equal(plan.initialMuxStartFrame, 30);
  assert.deepEqual(plan.remainingRanges, [{ startFrame: 30, endFrame: 60 }]);
  assert.equal(plan.completedMap.size, 2);
});

test('normalizeCompletedGops deduplicates and sorts ranges monotonically', () => {
  const norm = normalizeCompletedGops([
    { startFrame: 60, endFrame: 90, encodedBytes: 1200 },
    { startFrame: 0, endFrame: 30, encodedBytes: 1000 },
    { startFrame: 0, endFrame: 30, encodedBytes: 1500 },
    { startFrame: 10, endFrame: 10, encodedBytes: 500 }, // invalid zero-length
  ]);
  assert.deepEqual(norm, [
    { startFrame: 0, endFrame: 30, encodedBytes: 1500 },
    { startFrame: 60, endFrame: 90, encodedBytes: 1200 },
  ]);
});
