import { PerformanceMode, RenderQualityPreset } from './RenderTypes';

export interface AdaptiveHardwareInput {
  mode: PerformanceMode;
  quality: RenderQualityPreset;
  width: number;
  height: number;
  fps?: number;
  hardwareConcurrency: number;
  isSoftwareGl: boolean;
  pboAsyncSupported: boolean;
  workerSupported: boolean;
  workerWebCodecsSupported: boolean;
  offscreenWebglSupported?: boolean;
  totalFrames?: number;
  workerThreadsOverride?: number | 'auto';
  heapUsedRatio?: number | null;
  isMobile?: boolean;
  deviceMemoryGB?: number | null;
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
  recommendedMsaaSamples: number;
  estimatedFrameBytes: number;
  estimatedWorkerMemoryMB: number;
  vramSafeWorkerCap: number;
}

export interface PipelineRuntimeSample {
  readbackLatencyMs: number;
  encodeQueueSize: number;
  heapUsedRatio?: number | null;
}

export function estimateWorkerMemoryMB(
  width: number,
  height: number,
  quality: RenderQualityPreset,
  fps = 30
): number {
  const frameMB = Math.max(1, (width * height * 4) / (1024 * 1024));
  const pixelCount = Math.max(1, width) * Math.max(1, height);
  const msaaSamples =
    pixelCount >= 3_500_000
      ? 0
      : quality === 'ultra' || quality === 'high'
        ? 4
        : quality === 'standard'
          ? 2
          : 0;
  const framebufferMB = frameMB * (1 + Math.max(1, msaaSamples) * 1.4);
  const shadowSize =
    quality === 'ultra' ? 4096 : quality === 'high' ? 2048 : quality === 'standard' ? 1024 : 0;
  const shadowMB = (shadowSize * shadowSize * 4) / (1024 * 1024);
  const encoderDpbMultiplier = fps >= 100 ? 4.5 : fps >= 50 ? 3.5 : 2.5;
  const worldAndEncoderMB = 85 + frameMB * encoderDpbMultiplier;
  return Math.round(framebufferMB + shadowMB + worldAndEncoderMB);
}

export function computeAdaptivePipelinePlan(input: AdaptiveHardwareInput): AdaptivePipelinePlan {
  const cores = Math.max(1, Math.min(16, Math.floor(input.hardwareConcurrency || 2)));
  const fps = Math.max(1, Math.floor(input.fps ?? 30));
  const frameBytes = Math.max(1, input.width * input.height * 4);
  const frameMB = frameBytes / (1024 * 1024);
  const totalFrames = Math.max(1, Math.floor(input.totalFrames ?? 120));
  const pixelCount = Math.max(1, input.width) * Math.max(1, input.height);
  const isMobile = Boolean(input.isMobile);
  const lowMem = input.deviceMemoryGB != null && input.deviceMemoryGB <= 4;

  const estimatedWorkerMemoryMB = estimateWorkerMemoryMB(
    input.width,
    input.height,
    input.quality,
    fps
  );

  // Memory safety cap so high resolutions (1440p / 4K) & Android never blow JS heap
  const ramBudgetMB = isMobile || lowMem
    ? 96
    : input.mode === 'max-throughput'
      ? 256
      : input.mode === 'performance'
        ? 192
        : 128;
  const maxFramesByRam = Math.max(2, Math.floor(ramBudgetMB / Math.max(0.5, frameMB)));

  let desiredRing =
    isMobile ? 2 : input.mode === 'max-throughput' ? 4 : input.mode === 'performance' ? 3 : 2;
  if (input.heapUsedRatio != null && input.heapUsedRatio > 0.78) {
    desiredRing = 2;
  }

  const pboRingSize = input.pboAsyncSupported
    ? Math.max(2, Math.min(desiredRing, maxFramesByRam))
    : 1;

  const maxInFlightFrames = Math.max(
    2,
    Math.min(
      isMobile ? 3 : input.mode === 'max-throughput' ? 6 : input.mode === 'performance' ? 4 : 3,
      maxFramesByRam
    )
  );

  // One buffer per in-flight frame + PBO staging + encoder return cushion
  const bufferPoolSize = Math.max(3, Math.min(maxInFlightFrames + 2, maxFramesByRam + 1));

  // Scale parallel render+encode workers strictly within safe GPU VRAM + system RAM headroom.
  // Each worker holds a full WebGL2 context, offscreen framebuffer, shadow map, world scene, and VideoEncoder.
  const canParallelGop = Boolean(
    input.workerSupported &&
      input.workerWebCodecsSupported &&
      input.offscreenWebglSupported &&
      totalFrames >= 24
  );

  // Strict OOM protection:
  // - 1440p+ (>=3.5M px, including 1440p and 2160p): ALWAYS cap to 1 render+encode worker to avoid GPU/RAM crash.
  // - Android / Mobile at >=720p (>=900K px) or low-RAM devices (<=4GB): ALWAYS cap to 1 worker.
  // - Software WebGL >1080p: ALWAYS cap to 1 worker.
  const forceSingleWorker =
    pixelCount >= 3_500_000 ||
    (isMobile && pixelCount >= 900_000) ||
    (lowMem && pixelCount >= 900_000) ||
    (input.isSoftwareGl && frameMB >= 10);

  const gpuWorkerBudgetMB = forceSingleWorker
    ? estimatedWorkerMemoryMB
    : input.isSoftwareGl
      ? 420
      : input.mode === 'max-throughput'
        ? 1100
        : input.mode === 'performance'
          ? 950
          : 700;

  // Hard safety ceiling prevents browser tab/GPU process OOM even if user overrides to 8 workers
  const hardVramCeilingMB = forceSingleWorker
    ? estimatedWorkerMemoryMB
    : input.isSoftwareGl
      ? 480
      : 1200;

  const autoMaxByVram = forceSingleWorker
    ? 1
    : Math.max(1, Math.min(8, Math.floor(gpuWorkerBudgetMB / Math.max(60, estimatedWorkerMemoryMB))));
  const vramSafeWorkerCap = forceSingleWorker
    ? 1
    : Math.max(1, Math.min(8, Math.floor(hardVramCeilingMB / Math.max(60, estimatedWorkerMemoryMB))));

  let renderWorkerCount = 1;
  if (canParallelGop && !forceSingleWorker) {
    let targetWorkers: number;
    if (typeof input.workerThreadsOverride === 'number' && input.workerThreadsOverride > 0) {
      targetWorkers = Math.min(vramSafeWorkerCap, Math.floor(input.workerThreadsOverride));
    } else if (input.isSoftwareGl) {
      targetWorkers = cores >= 4 && input.mode !== 'balanced' ? 2 : 1;
    } else if (isMobile) {
      targetWorkers = Math.min(2, cores, autoMaxByVram);
    } else if (input.mode === 'max-throughput') {
      targetWorkers = Math.min(8, cores, autoMaxByVram);
    } else if (input.mode === 'performance') {
      targetWorkers = Math.min(
        8,
        Math.max(1, cores >= 6 ? cores - 2 : cores - 1),
        autoMaxByVram
      );
    } else {
      targetWorkers = Math.min(4, Math.max(1, Math.floor(cores / 2)), autoMaxByVram);
    }
    const minFramesPerWorker = input.isSoftwareGl ? 12 : 10;
    const maxUsefulByFrames = Math.max(1, Math.floor(totalFrames / minFramesPerWorker));
    const maxByMemory =
      input.heapUsedRatio != null && input.heapUsedRatio > 0.72
        ? Math.min(2, vramSafeWorkerCap)
        : vramSafeWorkerCap;
    renderWorkerCount = Math.max(1, Math.min(targetWorkers, maxUsefulByFrames, maxByMemory));
  }

  const useParallelGop = canParallelGop && !forceSingleWorker && renderWorkerCount >= 2;
  const targetGops = Math.max(renderWorkerCount * 2, renderWorkerCount);
  const gopFrames = useParallelGop
    ? Math.max(10, Math.min(45, Math.ceil(totalFrames / Math.max(1, targetGops))))
    : Math.max(12, Math.min(36, Math.round(fps * 1.25)));

  let processorWorkerCount = 0;
  if (input.workerSupported && !useParallelGop) {
    if (typeof input.workerThreadsOverride === 'number' && input.workerThreadsOverride > 0) {
      processorWorkerCount = Math.max(1, Math.min(vramSafeWorkerCap, Math.floor(input.workerThreadsOverride)));
    } else if (!isMobile && input.mode === 'max-throughput') {
      processorWorkerCount = Math.max(1, Math.min(4, Math.floor(cores / 2), vramSafeWorkerCap));
    } else {
      processorWorkerCount = 1;
    }
  }

  // Scale VideoEncoder in-flight queue inversely with frame pixel area to prevent GPU surface exhaustion at 1080p/1440p/4K
  const encoderQueueLimit =
    isMobile && frameMB >= 6
      ? 2
      : frameMB >= 24
        ? 2
        : frameMB >= 12
          ? 2
          : frameMB >= 6
            ? fps >= 100
              ? 3
              : 4
            : input.mode === 'max-throughput'
              ? 6
              : input.mode === 'performance'
                ? 5
                : 4;

  // Single-pass UnsignedByte target only for draft preview (preserves linear HDR highlight rolloff before ACES in quality modes)
  const singlePassUnsignedTarget = input.quality === 'preview';

  // Disable MSAA above 1080p (>= 3.5M px) or on 1080p+ mobile to avoid WebGL2 renderbuffer OOM crashes
  const recommendedMsaaSamples =
    input.isSoftwareGl || pixelCount >= 3_500_000 || (isMobile && pixelCount >= 2_000_000)
      ? 0
      : input.quality === 'ultra' || input.quality === 'high'
        ? isMobile
          ? 2
          : 4
        : input.quality === 'standard'
          ? 2
          : 0;

  // Shadow map caching: 0 = bake once per worker (static world/tour shadows), >0 = periodic refresh
  const shadowRefreshInterval =
    input.mode === 'max-throughput' || input.quality === 'preview'
      ? 0
      : isMobile || input.mode === 'performance'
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
    recommendedMsaaSamples,
    estimatedFrameBytes: frameBytes,
    estimatedWorkerMemoryMB,
    vramSafeWorkerCap,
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
