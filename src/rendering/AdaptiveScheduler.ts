import { PerformanceMode, RenderQualityPreset } from './RenderTypes';

export interface AdaptiveHardwareInput {
  mode: PerformanceMode;
  quality: RenderQualityPreset;
  width: number;
  height: number;
  hardwareConcurrency: number;
  isSoftwareGl: boolean;
  pboAsyncSupported: boolean;
  workerSupported: boolean;
  workerWebCodecsSupported: boolean;
  offscreenWebglSupported?: boolean;
  totalFrames?: number;
  workerThreadsOverride?: number | 'auto';
  heapUsedRatio?: number | null;
}

export interface AdaptivePipelinePlan {
  mode: PerformanceMode;
  processorWorkerCount: number;
  renderWorkerCount: number;
  gopFrames: number;
  shadowRefreshInterval: number;
  useParallelGop: boolean;
  useZeroCopyVideoFrame: boolean;
  useAnimationWorker: boolean;
  useEncoderWorker: boolean;
  usePboAsync: boolean;
  pboRingSize: number;
  maxInFlightFrames: number;
  bufferPoolSize: number;
  encoderQueueLimit: number;
  singlePassUnsignedTarget: boolean;
  estimatedFrameBytes: number;
}

export interface PipelineRuntimeSample {
  readbackLatencyMs: number;
  encodeQueueSize: number;
  heapUsedRatio?: number | null;
}

export function computeAdaptivePipelinePlan(input: AdaptiveHardwareInput): AdaptivePipelinePlan {
  const cores = Math.max(1, Math.min(16, Math.floor(input.hardwareConcurrency || 2)));
  const frameBytes = Math.max(1, input.width * input.height * 4);
  const frameMB = frameBytes / (1024 * 1024);
  const totalFrames = Math.max(1, Math.floor(input.totalFrames ?? 120));

  // Memory safety cap so high resolutions (1440p / 4K) never blow JS heap
  const ramBudgetMB =
    input.mode === 'max-throughput' ? 256 : input.mode === 'performance' ? 192 : 128;
  const maxFramesByRam = Math.max(2, Math.floor(ramBudgetMB / Math.max(0.5, frameMB)));

  let desiredRing =
    input.mode === 'max-throughput' ? 4 : input.mode === 'performance' ? 3 : 2;
  if (input.heapUsedRatio != null && input.heapUsedRatio > 0.78) {
    desiredRing = 2;
  }

  const pboRingSize = input.pboAsyncSupported
    ? Math.max(2, Math.min(desiredRing, maxFramesByRam))
    : 1;

  const maxInFlightFrames = Math.max(
    2,
    Math.min(
      input.mode === 'max-throughput' ? 6 : input.mode === 'performance' ? 4 : 3,
      maxFramesByRam
    )
  );

  // One buffer per in-flight frame + PBO staging + encoder return cushion
  const bufferPoolSize = Math.max(3, Math.min(maxInFlightFrames + 2, maxFramesByRam + 1));

  // Scale parallel render+encode workers on hardware GPUs across 4-16 CPU cores;
  // On Software GL, cap automatic parallelism at 2 workers so CPU-bound VideoEncoder scales without excessive SwiftShader contention.
  const canParallelGop = Boolean(
    input.workerSupported &&
      input.workerWebCodecsSupported &&
      input.offscreenWebglSupported &&
      totalFrames >= 24
  );

  let renderWorkerCount = 1;
  if (canParallelGop) {
    let targetWorkers: number;
    if (typeof input.workerThreadsOverride === 'number' && input.workerThreadsOverride > 0) {
      targetWorkers = Math.min(8, Math.floor(input.workerThreadsOverride));
    } else if (input.isSoftwareGl) {
      targetWorkers = cores >= 4 && input.mode !== 'balanced' ? 2 : 1;
    } else if (input.mode === 'max-throughput') {
      targetWorkers = Math.min(8, cores);
    } else if (input.mode === 'performance') {
      targetWorkers = Math.min(8, Math.max(2, cores >= 6 ? cores - 2 : cores - 1));
    } else {
      targetWorkers = Math.min(4, Math.max(1, Math.floor(cores / 2)));
    }
    const minFramesPerWorker = input.isSoftwareGl ? 12 : 10;
    const maxUsefulByFrames = Math.max(1, Math.floor(totalFrames / minFramesPerWorker));
    const maxByMemory = input.heapUsedRatio != null && input.heapUsedRatio > 0.72 ? 2 : 8;
    renderWorkerCount = Math.max(1, Math.min(targetWorkers, maxUsefulByFrames, maxByMemory));
  }

  const useParallelGop = canParallelGop && renderWorkerCount >= 2;
  const targetGops = Math.max(renderWorkerCount * 2, renderWorkerCount);
  const gopFrames = Math.max(10, Math.min(45, Math.ceil(totalFrames / Math.max(1, targetGops))));

  let processorWorkerCount = 0;
  if (input.workerSupported && !useParallelGop) {
    if (typeof input.workerThreadsOverride === 'number' && input.workerThreadsOverride > 0) {
      processorWorkerCount = Math.max(1, Math.min(8, Math.floor(input.workerThreadsOverride)));
    } else if (input.mode === 'max-throughput') {
      processorWorkerCount = Math.max(1, Math.min(4, Math.floor(cores / 2)));
    } else {
      processorWorkerCount = 1;
    }
  }

  const encoderQueueLimit =
    input.mode === 'max-throughput' ? 8 : input.mode === 'performance' ? 6 : 4;

  // Single-pass UnsignedByte target / direct canvas capture avoids expensive HalfFloat + 2nd blit
  const singlePassUnsignedTarget =
    input.quality === 'preview' ||
    input.mode === 'max-throughput' ||
    (input.mode === 'performance' && input.isSoftwareGl);

  // Shadow map caching: 0 = bake once per worker (static world/tour shadows), >0 = periodic refresh
  const shadowRefreshInterval =
    input.mode === 'max-throughput' || input.quality === 'preview'
      ? 0
      : input.mode === 'performance'
        ? 6
        : 3;

  return {
    mode: input.mode,
    processorWorkerCount,
    renderWorkerCount,
    gopFrames,
    shadowRefreshInterval,
    useParallelGop,
    useZeroCopyVideoFrame: input.workerWebCodecsSupported && Boolean(input.offscreenWebglSupported),
    useAnimationWorker: input.workerSupported,
    useEncoderWorker: input.workerSupported && input.workerWebCodecsSupported,
    usePboAsync: input.pboAsyncSupported,
    pboRingSize,
    maxInFlightFrames,
    bufferPoolSize,
    encoderQueueLimit,
    singlePassUnsignedTarget,
    estimatedFrameBytes: frameBytes,
  };
}

export class AdaptivePipelineController {
  private dynamicInFlightCap: number;
  private emaReadbackMs = 0;
  private sampleCount = 0;

  constructor(private readonly plan: AdaptivePipelinePlan) {
    this.dynamicInFlightCap = plan.maxInFlightFrames;
  }

  public getCurrentInFlightCap(): number {
    return this.dynamicInFlightCap;
  }

  public getAverageReadbackMs(): number {
    return this.emaReadbackMs;
  }

  public shouldThrottleSubmission(currentInFlight: number, encoderQueueSize: number): boolean {
    if (currentInFlight >= this.dynamicInFlightCap) return true;
    if (encoderQueueSize >= this.plan.encoderQueueLimit) return true;
    return false;
  }

  public recordSample(sample: PipelineRuntimeSample): void {
    this.sampleCount += 1;
    const alpha = this.sampleCount === 1 ? 1 : 0.25;
    this.emaReadbackMs = this.emaReadbackMs * (1 - alpha) + Math.max(0, sample.readbackLatencyMs) * alpha;

    // Back off gently if heap pressure or encoder queue spikes
    if (
      (sample.heapUsedRatio != null && sample.heapUsedRatio > 0.84) ||
      sample.encodeQueueSize >= this.plan.encoderQueueLimit
    ) {
      this.dynamicInFlightCap = Math.max(2, this.dynamicInFlightCap - 1);
    } else if (
      sample.encodeQueueSize <= 1 &&
      (sample.heapUsedRatio == null || sample.heapUsedRatio < 0.7) &&
      this.dynamicInFlightCap < this.plan.maxInFlightFrames
    ) {
      this.dynamicInFlightCap += 1;
    }
  }
}
