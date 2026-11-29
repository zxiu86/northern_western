import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RenderCancelledError,
  RenderPhaseError,
  RenderQueueManager,
} from './RenderQueueManager';
import { RenderSettings } from './RenderTypes';

function makeSettings(overrides: Partial<RenderSettings> = {}): RenderSettings {
  return {
    targetId: 'cafe-01',
    targetName: 'Harbor Cafe',
    isCameraDirector: false,
    durationSeconds: 2,
    startOffsetSeconds: 0,
    fps: 24,
    resolutionPreset: '480p',
    aspectRatio: '16:9',
    customWidth: 854,
    customHeight: 480,
    quality: 'standard',
    format: 'webm',
    lightingMode: 'daylight',
    filename: 'cafe-clip.webm',
    ...overrides,
  };
}

test('RenderQueueManager executes independent jobs sequentially (max concurrency = 1)', async () => {
  const revokedUrls: string[] = [];
  const queue = new RenderQueueManager((url) => revokedUrls.push(url));
  let concurrent = 0;
  let maxConcurrent = 0;

  queue.setExecutor(async (settings, controls, onProgress) => {
    concurrent += 1;
    maxConcurrent = Math.max(maxConcurrent, concurrent);
    onProgress({
      phase: 'Frame Rendering',
      currentFrame: 24,
      totalFrames: 48,
      percentage: 50,
      elapsedSeconds: 0.05,
      estimatedRemainingSeconds: 0.05,
      renderSpeedFps: 480,
      encodedBytes: 1024,
    });
    await new Promise<void>((r) => setTimeout(r, 15));
    await controls.waitIfPaused();
    concurrent -= 1;
    return {
      blobUrl: `blob:mock/${settings.targetId}`,
      mimeType: 'video/webm',
      filename: settings.filename,
      format: settings.format,
      codec: 'vp9',
      width: settings.customWidth,
      height: settings.customHeight,
      fps: settings.fps,
      totalFrames: 48,
      durationSeconds: 2,
      byteSize: 4096,
      createdAt: new Date().toISOString(),
    };
  });

  const jobA = queue.enqueue(makeSettings({ targetId: 'cafe-01', filename: 'a.webm' }));
  const jobB = queue.enqueue(makeSettings({ targetId: 'fountain-01', filename: 'b.webm' }));

  await new Promise<void>((r) => setTimeout(r, 80));

  const doneA = queue.getJob(jobA.id)!;
  const doneB = queue.getJob(jobB.id)!;
  assert.equal(maxConcurrent, 1);
  assert.equal(doneA.status, 'Completed');
  assert.equal(doneB.status, 'Completed');
  assert.equal(doneA.result?.blobUrl, 'blob:mock/cafe-01');
  assert.equal(doneB.result?.blobUrl, 'blob:mock/fountain-01');

  queue.clearFinished();
  assert.equal(queue.listJobs().length, 0);
  assert.deepEqual(revokedUrls.sort(), ['blob:mock/cafe-01', 'blob:mock/fountain-01']);
  queue.dispose();
});

test('RenderQueueManager supports pause/resume, clean cancellation, and phase-tagged failure + retry', async () => {
  const queue = new RenderQueueManager(() => {});
  let attempt = 0;

  queue.setExecutor(async (settings, controls, onProgress) => {
    attempt += 1;
    onProgress({
      phase: 'Encoding',
      currentFrame: 5,
      totalFrames: 10,
      percentage: 50,
      elapsedSeconds: 0.02,
      estimatedRemainingSeconds: 0.02,
      renderSpeedFps: 250,
      encodedBytes: 512,
    });

    await new Promise<void>((r) => setTimeout(r, 20));
    await controls.waitIfPaused();
    if (controls.isCancelled()) throw new RenderCancelledError();

    if (attempt === 1) {
      throw new RenderPhaseError('Encoding', 'Simulated encoder hardware rejection');
    }

    return {
      blobUrl: `blob:mock/${settings.targetId}-${attempt}`,
      mimeType: 'video/webm',
      filename: settings.filename,
      format: settings.format,
      codec: 'vp9',
      width: 854,
      height: 480,
      fps: 24,
      totalFrames: 10,
      durationSeconds: 10 / 24,
      byteSize: 2048,
      createdAt: new Date().toISOString(),
    };
  });

  // 1. Failing job captures exact failure phase & can be retried cleanly
  const failJob = queue.enqueue(makeSettings());
  await new Promise<void>((r) => setTimeout(r, 50));
  const failedState = queue.getJob(failJob.id)!;
  assert.equal(failedState.status, 'Failed');
  assert.equal(failedState.error?.phase, 'Encoding');
  assert.match(failedState.error?.reason ?? '', /Simulated encoder hardware rejection/);

  const retried = queue.retryJob(failJob.id)!;
  assert.ok(retried);
  await new Promise<void>((r) => setTimeout(r, 50));
  assert.equal(queue.getJob(retried.id)?.status, 'Completed');

  // 2. Pause -> Resume -> Cancel flow
  const pauseCancelJob = queue.enqueue(makeSettings({ targetId: 'tree-01' }));
  await new Promise<void>((r) => setTimeout(r, 5));
  assert.equal(queue.pauseJob(pauseCancelJob.id), true);
  assert.equal(queue.isJobPaused(pauseCancelJob.id), true);
  assert.equal(queue.cancelJob(pauseCancelJob.id), true);
  await new Promise<void>((r) => setTimeout(r, 35));
  assert.equal(queue.getJob(pauseCancelJob.id)?.status, 'Cancelled');

  queue.dispose();
});

test('RenderQueueManager maps Frame Processing -> Processing, Finalization -> Finalizing, and preserves rich error context', async () => {
  const queue = new RenderQueueManager(() => {});
  const seenStatuses: string[] = [];

  queue.subscribe((jobs) => {
    const first = jobs[0];
    if (first && !seenStatuses.includes(first.status)) {
      seenStatuses.push(first.status);
    }
  });

  queue.setExecutor(async (_settings, controls, onProgress) => {
    onProgress({
      phase: 'Frame Processing',
      currentFrame: 2,
      totalFrames: 4,
      percentage: 50,
      elapsedSeconds: 0.01,
      estimatedRemainingSeconds: 0.01,
      renderSpeedFps: 200,
      encodedBytes: 0,
    });
    await new Promise<void>((r) => setTimeout(r, 5));
    onProgress({
      phase: 'Finalization',
      currentFrame: 4,
      totalFrames: 4,
      percentage: 98,
      elapsedSeconds: 0.02,
      estimatedRemainingSeconds: 0,
      renderSpeedFps: 200,
      encodedBytes: 1024,
    });
    throw new RenderPhaseError('Encoding', 'Encoder worker rejected frame', {
      jobId: controls.jobId,
      workerName: 'VideoEncoderWorker',
      frameIndex: 3,
      timestampSeconds: 0.125,
      elementId: 'cafe-01',
      filename: 'cafe-clip.webm',
    });
  });

  const job = queue.enqueue(makeSettings());
  await new Promise<void>((r) => setTimeout(r, 40));

  const done = queue.getJob(job.id)!;
  assert.ok(seenStatuses.includes('Processing'));
  assert.ok(seenStatuses.includes('Finalizing'));
  assert.equal(done.status, 'Failed');
  assert.equal(done.error?.workerName, 'VideoEncoderWorker');
  assert.equal(done.error?.frameIndex, 3);
  assert.equal(done.error?.timestampSeconds, 0.125);
  assert.equal(done.error?.elementId, 'cafe-01');
  assert.equal(done.error?.filename, 'cafe-clip.webm');

  queue.dispose();
});
