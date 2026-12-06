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
  fps = 30,
  isSoftwareGl = false
): number {
  const frameMB = Math.max(1, (width * height * 4) / (1024 * 1024));
  const pixelCount = Math.max(1, width) * Math.max(1, height);
  const msaaSamples =
    isSoftwareGl || pixelCount >= 3_500_000
      ? 0
      : quality === 'ultra' || quality === 'high'
        ? 4
        : quality === 'standard'
          ? 2
          : 0;
  const framebufferMB =
    msaaSamples > 0 ? frameMB * (1.2 + msaaSamples * 1.1) : frameMB * 1.5;
  const shadowSize =
    isSoftwareGl || quality === 'preview'
      ? 0
      : quality === 'ultra'
        ? 4096
        : quality === 'high'
          ? 2048
          : 1024;
  // WebGL depth shadow textures use ~2 bytes/px rather than full RGBA8
  const shadowMB = (shadowSize * shadowSize * 2) / (1024 * 1024);
  const encoderDpbMultiplier = fps >= 100 ? 3.5 : fps >= 50 ? 2.5 : 2.0;
  const worldAndEncoderMB = 60 + frameMB * encoderDpbMultiplier;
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
  const memGB = input.deviceMemoryGB;
  const lowMem = memGB != null && memGB <= 4;
  const tinyMem = memGB != null && memGB <= 2;

  const requestedOverride =
    typeof input.workerThreadsOverride === 'number' && input.workerThreadsOverride > 0
      ? Math.max(1, Math.min(8, Math.floor(input.workerThreadsOverride)))
      : 0;
  const hasExplicitOverride = requestedOverride > 0;

  const estimatedWorkerMemoryMB = estimateWorkerMemoryMB(
    input.width,
    input.height,
    input.quality,
    fps,
    input.isSoftwareGl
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

  // Scale parallel render+encode workers within safe GPU VRAM + system RAM headroom.
  const canParallelGop = Boolean(
    input.workerSupported &&
      input.workerWebCodecsSupported &&
      input.offscreenWebglSupported &&
      totalFrames >= 12
  );

  // Only force single-worker on genuinely tiny-memory (<=2GB) devices at high resolutions
  // when the user hasn't explicitly chosen a worker count.
  const forceSingleWorker =
    !hasExplicitOverride &&
    ((tinyMem && pixelCount >= 3_500_000) || (isMobile && tinyMem && pixelCount >= 2_000_000));

  const gpuWorkerBudgetMB = forceSingleWorker
    ? estimatedWorkerMemoryMB
    : input.isSoftwareGl
      ? lowMem
        ? 640
        : input.mode === 'max-throughput'
          ? 1400
          : input.mode === 'performance'
            ? 1200
            : 900
      : isMobile
        ? memGB != null && memGB >= 8
          ? 850
          : lowMem
            ? 420
            : 600
        : input.mode === 'max-throughput'
          ? 1800
          : input.mode === 'performance'
            ? 1400
            : 950;

  // Hard safety ceiling prevents browser tab/GPU process OOM while allowing real multi-worker throughput
  const hardVramCeilingMB = forceSingleWorker
    ? estimatedWorkerMemoryMB
    : input.isSoftwareGl
      ? lowMem
        ? 768
        : 1600
      : isMobile
        ? memGB != null && memGB >= 8
          ? 1024
          : 640
        : 2048;

  // Resolution-aware auto cap (1440p/4K stay bounded to <=4 auto workers; Software GL avoids 4+ context CPU contention on <=6 cores)
  const resolutionAutoCap =
    pixelCount >= 7_500_000
      ? isMobile || input.isSoftwareGl
        ? 2
        : 4
      : pixelCount >= 3_500_000
        ? isMobile
          ? 2
          : input.isSoftwareGl
            ? cores >= 8
              ? 3
              : 2
            : 4
        : input.isSoftwareGl
          ? cores >= 8
            ? 4
            : 2
          : 8;

  const autoMaxByVram = forceSingleWorker
    ? 1
    : Math.max(
        1,
        Math.min(
          8,
          resolutionAutoCap,
          Math.floor(gpuWorkerBudgetMB / Math.max(60, estimatedWorkerMemoryMB))
        )
      );
  const vramSafeWorkerCap = forceSingleWorker
    ? 1
    : Math.max(
        1,
        Math.min(8, Math.floor(hardVramCeilingMB / Math.max(60, estimatedWorkerMemoryMB)))
      );

  let renderWorkerCount = 1;
  if (canParallelGop && !forceSingleWorker) {
    let targetWorkers: number;
    if (hasExplicitOverride) {
      targetWorkers = Math.min(vramSafeWorkerCap, requestedOverride);
    } else if (isMobile) {
      if (input.mode === 'max-throughput') {
        targetWorkers = Math.min(4, cores, autoMaxByVram);
      } else if (input.mode === 'performance') {
        targetWorkers = Math.min(3, Math.max(cores >= 2 ? 2 : 1, Math.floor(cores / 2)), autoMaxByVram);
      } else {
        targetWorkers = Math.min(2, cores, autoMaxByVram);
      }
    } else if (input.mode === 'max-throughput') {
      targetWorkers = Math.min(8, cores, autoMaxByVram);
    } else if (input.mode === 'performance') {
      targetWorkers = Math.min(
        8,
        cores >= 6 ? cores - 2 : Math.max(cores >= 2 ? 2 : 1, cores),
        autoMaxByVram
      );
    } else {
      targetWorkers = Math.min(4, Math.max(cores >= 2 ? 2 : 1, Math.floor(cores / 2)), autoMaxByVram);
    }

    const minFramesPerWorker = hasExplicitOverride ? 4 : 6;
    const maxUsefulByFrames = Math.max(1, Math.floor(totalFrames / minFramesPerWorker));
    const maxByMemory =
      input.heapUsedRatio != null && input.heapUsedRatio > 0.78
        ? Math.min(2, vramSafeWorkerCap)
        : vramSafeWorkerCap;
    renderWorkerCount = Math.max(1, Math.min(targetWorkers, maxUsefulByFrames, maxByMemory));
  }

  const useParallelGop = canParallelGop && !forceSingleWorker && renderWorkerCount >= 2;
  const targetGops = Math.max(renderWorkerCount * 2, renderWorkerCount);
  const gopFrames = useParallelGop
    ? Math.max(6, Math.min(45, Math.ceil(totalFrames / Math.max(1, targetGops))))
    : Math.max(12, Math.min(36, Math.round(fps * 1.25)));

  let processorWorkerCount = 0;
  if (input.workerSupported && !useParallelGop) {
    if (hasExplicitOverride) {
      processorWorkerCount = Math.max(1, Math.min(vramSafeWorkerCap, requestedOverride));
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
