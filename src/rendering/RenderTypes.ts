export type ResolutionPreset = '480p' | '720p' | '1080p' | '1440p' | '2160p' | 'custom';

export type AspectRatioPreset = '16:9' | '9:16' | '4:5' | '1:1' | '21:9' | '4:3' | 'custom';

export type RenderFpsOption = 24 | 25 | 30 | 48 | 50 | 60 | 120;

export type RenderQualityPreset = 'preview' | 'standard' | 'high' | 'ultra';

export type VideoFormat = 'webm' | 'mp4';

export type LightingMode = 'live' | 'daylight' | 'night';

export type PerformanceMode = 'balanced' | 'performance' | 'max-throughput';

export type RenderPhase =
  | 'Preparation'
  | 'Animation Evaluation'
  | 'Frame Rendering'
  | 'Frame Processing'
  | 'Encoding'
  | 'Finalization';

export type RenderJobStatus =
  | 'Queued'
  | 'Preparing'
  | 'Rendering'
  | 'Processing'
  | 'Encoding'
  | 'Finalizing'
  | 'Completed'
  | 'Cancelled'
  | 'Failed';

export interface QualityProfileSpec {
  id: RenderQualityPreset;
  label: string;
  description: string;
  msaaSamples: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  anisotropy: number;
  bitrateMultiplier: number;
}

export interface AnimationCatalogEntry {
  id: string;
  elementId: string;
  kind?: 'element' | 'group';
  groupId?: string;
  name: string;
  type: string;
  region: string;
  neighborhood: string;
  isCameraDirector: boolean;
  defaultDurationSeconds: number;
  label: string;
}

export interface RenderSettings {
  targetId: string;
  targetName: string;
  targetKind?: 'element' | 'group';
  targetGroupId?: string;
  isCameraDirector: boolean;
  durationSeconds: number;
  startOffsetSeconds: number;
  fps: RenderFpsOption;
  resolutionPreset: ResolutionPreset;
  aspectRatio: AspectRatioPreset;
  customWidth: number;
  customHeight: number;
  quality: RenderQualityPreset;
  format: VideoFormat;
  lightingMode: LightingMode;
  filename: string;
  performanceMode?: PerformanceMode;
  workerThreads?: number | 'auto';
  shadowsOverride?: 'profile' | 'on' | 'off';
  antialiasOverride?: 'profile' | 'on' | 'off';
  /** Active HTML/CSS/JS Montage overlay ID to composite directly into exported frames (null/undefined = none). */
  montageId?: string | null;
  montageName?: string;
}

export interface RenderJobProgress {
  phase: RenderPhase;
  currentFrame: number;
  totalFrames: number;
  percentage: number;
  elapsedSeconds: number;
  estimatedRemainingSeconds: number;
  renderSpeedFps: number;
  encodedBytes: number;
  renderedFrame?: number;
  processedFrame?: number;
  encodedFrame?: number;
  encodingSpeedFps?: number;
  activeWorkers?: number;
  pipelineDepth?: number;
  inFlightFrames?: number;
  performanceMode?: PerformanceMode;
  readbackMode?: 'parallel-gop' | 'zero-copy-videoframe' | 'pbo-async' | 'sync-fallback';
  checkpointSavedFrames?: number;
  wakeLockActive?: boolean;
  recoveredFromReset?: boolean;
}

export interface RenderJobTelemetry {
  prepMs: number;
  evalMs: number;
  renderMs: number;
  readbackMs: number;
  processingMs: number;
  encodeMs: number;
  finalizeMs: number;
  totalMs: number;
  avgFrameMs: number;
  effectiveFps: number;
  peakHeapMB: number | null;
  readbackMode: 'parallel-gop' | 'zero-copy-videoframe' | 'pbo-async' | 'sync-fallback';
  encoderMode:
    | 'parallel-workers-webcodecs'
    | 'worker-webcodecs'
    | 'main-webcodecs'
    | 'mediarecorder';
  workerCount: number;
  pipelineDepth: number;
  performanceMode: PerformanceMode;
  singlePass: boolean;
}

export interface RenderJobResult {
  blobUrl: string;
  mimeType: string;
  filename: string;
  format: VideoFormat;
  codec: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationSeconds: number;
  byteSize: number;
  createdAt: string;
  telemetry?: RenderJobTelemetry;
}

export interface RenderJobError {
  phase: RenderPhase;
  reason: string;
  jobId?: string;
  workerName?: string;
  frameIndex?: number;
  timestampSeconds?: number;
  elementId?: string;
  filename?: string;
  stack?: string;
}

export interface RenderJob {
  id: string;
  settings: RenderSettings;
  status: RenderJobStatus;
  progress: RenderJobProgress;
  result?: RenderJobResult;
  error?: RenderJobError;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  resumedFromFrame?: number;
  savedGopCount?: number;
}

export interface CodecCapabilityResult {
  format: VideoFormat;
  supported: boolean;
  mimeType: string;
  codecString: string;
  muxerCodec: string;
  backend: 'webcodecs' | 'mediarecorder' | 'none';
  hardwareAcceleration?: HardwareAcceleration;
  latencyMode?: LatencyMode;
  note?: string;
}

export interface RenderSystemCapabilities {
  secureContext: boolean;
  webCodecsSupported: boolean;
  videoFrameSupported: boolean;
  workerSupported: boolean;
  workerWebCodecsSupported: boolean;
  offscreenCanvasSupported: boolean;
  offscreenWebgl2Supported: boolean;
  pboAsyncSupported: boolean;
  sharedArrayBufferSupported: boolean;
  hardwareConcurrency: number;
  maxTextureSize: number;
  maxRenderbufferSize: number;
  maxSamples: number;
  isSoftwareGl: boolean;
  isMobile?: boolean;
  deviceMemoryGB?: number | null;
  supportedFps: RenderFpsOption[];
}
