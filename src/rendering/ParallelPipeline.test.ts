import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AdaptivePipelineController,
  computeAdaptivePipelinePlan,
} from './AdaptiveScheduler';
import { ArrayBufferPool, FrameOrderingGate } from './BufferPool';

test('Parallel pipeline pure logic modules contain zero Three.js or DOM globals', () => {
  for (const filePath of ['src/rendering/BufferPool.ts', 'src/rendering/AdaptiveScheduler.ts']) {
    const content = fs.readFileSync(path.resolve(filePath), 'utf-8');
    assert.equal(
      /from\s+['"]three/.test(content),
      false,
      `Forbidden Three.js import found in ${filePath}`
    );
    assert.equal(
      /\b(window|document)\b/.test(content),
      false,
      `Forbidden DOM reference found in ${filePath}`
    );
  }
});

test('ArrayBufferPool manages bounded allocation, zero-copy recycling, and guards mismatched/detached buffers', () => {
  const pool = new ArrayBufferPool(1024, 3, 1);
  assert.equal(pool.getStats().allocatedCount, 1);
  assert.equal(pool.getStats().freeCount, 1);

  const b1 = pool.tryAcquire();
  const b2 = pool.tryAcquire();
  const b3 = pool.tryAcquire();
  assert.ok(b1 && b2 && b3);
  assert.equal(pool.tryAcquire(), null, 'Exceeding maxCapacity must return null for backpressure');
  assert.equal(pool.getStats().inUseCount, 3);

  // Detached or mismatched buffer must be ignored
  pool.release(new ArrayBuffer(512));
  assert.equal(pool.getStats().freeCount, 0);

  pool.release(b2);
  assert.equal(pool.getStats().freeCount, 1);
  const b2Reused = pool.tryAcquire();
  assert.equal(b2Reused, b2, 'Released buffer should be recycled without reallocation');

  pool.dispose();
  assert.equal(pool.tryAcquire(), null);
});

test('FrameOrderingGate emits out-of-order frames strictly monotonically and rejects duplicates/stale indices', () => {
  const emitted: number[] = [];
  const gate = new FrameOrderingGate<string>((idx, payload) => {
    emitted.push(idx);
    assert.equal(payload, `f-${idx}`);
  });

  // Arrive out of order: 2, 0, 3, 1
  assert.equal(gate.push(2, 'f-2'), 0);
  assert.equal(gate.getPendingCount(), 1);
  assert.equal(gate.push(0, 'f-0'), 1);
  assert.deepEqual(emitted, [0]);
  assert.equal(gate.push(3, 'f-3'), 0);
  assert.equal(gate.push(1, 'f-1'), 3);
  assert.deepEqual(emitted, [0, 1, 2, 3]);
  assert.equal(gate.getNextExpectedIndex(), 4);
  assert.equal(gate.getPendingCount(), 0);

  assert.throws(() => gate.push(2, 'stale'), /duplicate or stale/);
  gate.reset();
  assert.equal(gate.getNextExpectedIndex(), 0);
});

test('computeAdaptivePipelinePlan scales up to 8 workers, parallel GOP, and zero-copy safely by hardware and mode', () => {
  const perf720 = computeAdaptivePipelinePlan({
    mode: 'performance',
    quality: 'standard',
    width: 1280,
    height: 720,
    hardwareConcurrency: 8,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 180,
  });

  assert.equal(perf720.usePboAsync, true);
  assert.equal(perf720.useAnimationWorker, true);
  assert.equal(perf720.useEncoderWorker, true);
  assert.equal(perf720.useParallelGop, true);
  assert.equal(perf720.useZeroCopyVideoFrame, true);
  assert.equal(perf720.renderWorkerCount, 6);
  assert.equal(perf720.pboRingSize, 3);
  assert.equal(perf720.singlePassUnsignedTarget, false);

  const maxThroughput8Core = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'standard',
    width: 1280,
    height: 720,
    hardwareConcurrency: 8,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 240,
  });
  assert.equal(maxThroughput8Core.renderWorkerCount, 8);
  assert.equal(maxThroughput8Core.useParallelGop, true);
  assert.equal(maxThroughput8Core.shadowRefreshInterval, 0);
  assert.equal(maxThroughput8Core.singlePassUnsignedTarget, false);

  // At 4K (~31.6 MB RGBA/frame), scale safely to multiple parallel GOP workers with bounded encoder queue
  const plan4kHigh = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'high',
    width: 3840,
    height: 2160,
    fps: 60,
    hardwareConcurrency: 12,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 240,
  });
  assert.ok(plan4kHigh.pboRingSize >= 2 && plan4kHigh.pboRingSize <= 4);
  assert.ok(plan4kHigh.bufferPoolSize <= 8);
  assert.ok(plan4kHigh.renderWorkerCount >= 2 && plan4kHigh.renderWorkerCount <= 4);
  assert.equal(plan4kHigh.useParallelGop, true);
  assert.ok(plan4kHigh.vramSafeWorkerCap >= 4);
  assert.equal(plan4kHigh.encoderQueueLimit, 2);

  // When user explicitly selects workerThreadsOverride=8 at 4K Ultra 120fps on desktop with headroom, honor override
  const plan4kUltraOverride = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'ultra',
    width: 3840,
    height: 2160,
    fps: 120,
    hardwareConcurrency: 16,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 480,
    workerThreadsOverride: 8,
  });
  assert.equal(plan4kUltraOverride.renderWorkerCount, 8);
  assert.equal(plan4kUltraOverride.useParallelGop, true);
  assert.equal(plan4kUltraOverride.vramSafeWorkerCap, 8);
  assert.equal(plan4kUltraOverride.encoderQueueLimit, 2);
  assert.equal(plan4kUltraOverride.singlePassUnsignedTarget, false);

  // At 1440p Ultra 120fps with override=8, honor multi-worker Parallel GOP up to VRAM safety cap
  const plan1440pUltraOverride = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'ultra',
    width: 2560,
    height: 1440,
    fps: 120,
    hardwareConcurrency: 16,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 360,
    workerThreadsOverride: 8,
  });
  assert.equal(plan1440pUltraOverride.renderWorkerCount, 8);
  assert.equal(plan1440pUltraOverride.useParallelGop, true);
  assert.equal(plan1440pUltraOverride.vramSafeWorkerCap, 8);

  // On Software GL at 4K Ultra with explicit override=8, allocate multiple workers within software-GL VRAM ceiling
  const plan4kSoftwareGl = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'ultra',
    width: 3840,
    height: 2160,
    fps: 60,
    hardwareConcurrency: 8,
    isSoftwareGl: true,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 240,
    workerThreadsOverride: 8,
  });
  assert.ok(plan4kSoftwareGl.renderWorkerCount >= 4);
  assert.equal(plan4kSoftwareGl.useParallelGop, true);

  // In Balanced mode on 4-core Software GL (720p, 45 frames), still use >=2 workers for Parallel GOP
  const planBalancedSw = computeAdaptivePipelinePlan({
    mode: 'balanced',
    quality: 'standard',
    width: 1280,
    height: 720,
    fps: 30,
    hardwareConcurrency: 4,
    isSoftwareGl: true,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 45,
    deviceMemoryGB: 8,
  });
  assert.ok(planBalancedSw.renderWorkerCount >= 2);
  assert.equal(planBalancedSw.useParallelGop, true);

  const previewSw = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'preview',
    width: 854,
    height: 480,
    hardwareConcurrency: 4,
    isSoftwareGl: true,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: false,
    workerThreadsOverride: 2,
  });
  assert.equal(previewSw.processorWorkerCount, 2);
  assert.equal(previewSw.useParallelGop, false);
  assert.equal(previewSw.singlePassUnsignedTarget, true);
});

test('AdaptivePipelineController backs off under heap/encoder pressure and recovers cleanly', () => {
  const plan = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'standard',
    width: 1280,
    height: 720,
    hardwareConcurrency: 4,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
  });

  const ctrl = new AdaptivePipelineController(plan);
  const initialCap = ctrl.getCurrentInFlightCap();
  assert.equal(ctrl.shouldThrottleSubmission(initialCap, 0), true);

  ctrl.recordSample({
    readbackLatencyMs: 12,
    encodeQueueSize: plan.encoderQueueLimit,
    heapUsedRatio: 0.9,
  });
  assert.ok(ctrl.getCurrentInFlightCap() < initialCap);

  for (let i = 0; i < 4; i++) {
    ctrl.recordSample({
      readbackLatencyMs: 3,
      encodeQueueSize: 0,
      heapUsedRatio: 0.45,
    });
  }
  assert.equal(ctrl.getCurrentInFlightCap(), initialCap);
});

test('computeAdaptivePipelinePlan enables multi-worker Parallel GOP on 1440p/mobile while protecting tiny-memory devices', () => {
  // 1440p standard with override=8 disables MSAA (>1080p) and schedules multiple parallel GOP workers
  const plan1440Standard = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'standard',
    width: 2560,
    height: 1440,
    fps: 30,
    hardwareConcurrency: 12,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 180,
    workerThreadsOverride: 8,
  });
  assert.equal(plan1440Standard.renderWorkerCount, 8);
  assert.equal(plan1440Standard.vramSafeWorkerCap, 8);
  assert.equal(plan1440Standard.useParallelGop, true);
  assert.equal(plan1440Standard.recommendedMsaaSamples, 0);
  assert.ok(plan1440Standard.gopFrames >= 6 && plan1440Standard.gopFrames <= 45);

  // Android/mobile at 1080p uses >=2 workers safely and 0 MSAA
  const planMobile1080 = computeAdaptivePipelinePlan({
    mode: 'performance',
    quality: 'high',
    width: 1920,
    height: 1080,
    fps: 30,
    hardwareConcurrency: 8,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 120,
    isMobile: true,
    deviceMemoryGB: 6,
  });
  assert.ok(planMobile1080.renderWorkerCount >= 2);
  assert.equal(planMobile1080.useParallelGop, true);
  assert.equal(planMobile1080.recommendedMsaaSamples, 0);
  assert.equal(planMobile1080.encoderQueueLimit, 2);

  // Android/mobile at 720p (4GB+ RAM) scales up to >=2 parallel GOP workers
  const planMobile720 = computeAdaptivePipelinePlan({
    mode: 'max-throughput',
    quality: 'standard',
    width: 1280,
    height: 720,
    fps: 30,
    hardwareConcurrency: 8,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 120,
    isMobile: true,
    deviceMemoryGB: 4,
  });
  assert.ok(planMobile720.renderWorkerCount >= 2);
  assert.equal(planMobile720.useParallelGop, true);

  // Genuinely tiny-memory (<=2GB) mobile device at 4K auto-mode stays safely on 1 worker
  const planTinyMemMobile4k = computeAdaptivePipelinePlan({
    mode: 'performance',
    quality: 'high',
    width: 3840,
    height: 2160,
    fps: 30,
    hardwareConcurrency: 4,
    isSoftwareGl: false,
    pboAsyncSupported: true,
    workerSupported: true,
    workerWebCodecsSupported: true,
    offscreenWebglSupported: true,
    totalFrames: 120,
    isMobile: true,
    deviceMemoryGB: 2,
  });
  assert.equal(planTinyMemMobile4k.renderWorkerCount, 1);
  assert.equal(planTinyMemMobile4k.useParallelGop, false);
});

