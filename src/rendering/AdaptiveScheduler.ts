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
  workerThreadsOverride?: number | 'auto';
  heapUsedRatio?: number | null;
}

export interface AdaptivePipelinePlan {
  mode: PerformanceMode;
  processorWorkerCount: number;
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

  // Memory safety cap so high resolutions (1440p / 4K) never blow JS heap
  const ramBudgetMB =
    input.mode === 'max-throughput' ? 192 : input.mode === 'performance' ? 144 : 96;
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
      input.mode === 'max-throughput' ? 5 : input.mode === 'performance' ? 4 : 3,
      maxFramesByRam
    )
  );

  // One buffer per in-flight frame + PBO staging + encoder return cushion
  const bufferPoolSize = Math.max(3, Math.min(maxInFlightFrames + 2, maxFramesByRam + 1));

  let processorWorkerCount = 0;
  if (input.workerSupported) {
    if (typeof input.workerThreadsOverride === 'number' && input.workerThreadsOverride > 0) {
      processorWorkerCount = Math.max(1, Math.min(4, Math.floor(input.workerThreadsOverride)));
    } else if (input.mode === 'max-throughput') {
      processorWorkerCount = Math.max(1, Math.min(2, Math.floor(cores / 2)));
    } else {
      processorWorkerCount = 1;
    }
  }

  const encoderQueueLimit =
    input.mode === 'max-throughput' ? 6 : input.mode === 'performance' ? 4 : 3;

  // In preview quality or max-throughput when MSAA is off, prefer UnsignedByte scene RT
  // when appropriate to cut software/mobile framebuffer bandwidth in half.
  const singlePassUnsignedTarget =
    input.quality === 'preview' || (input.mode === 'max-throughput' && input.isSoftwareGl);

  return {
    mode: input.mode,
    processorWorkerCount,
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
