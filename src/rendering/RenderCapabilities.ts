import * as THREE from 'three';
import { FPS_OPTIONS } from './RenderTimeline';
import {
  CodecCapabilityResult,
  PerformanceMode,
  RenderSystemCapabilities,
  VideoFormat,
} from './RenderTypes';

interface CodecCandidate {
  codecString: string;
  muxerCodec: string;
  mimeType: string;
  label: string;
}

const WEBM_QUALITY_CANDIDATES: CodecCandidate[] = [
  {
    codecString: 'vp09.00.41.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 (High Profile)',
  },
  {
    codecString: 'vp09.00.10.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9',
  },
  {
    codecString: 'vp8',
    muxerCodec: 'V_VP8',
    mimeType: 'video/webm;codecs=vp8',
    label: 'VP8',
  },
];

const WEBM_SPEED_CANDIDATES: CodecCandidate[] = [
  {
    codecString: 'vp09.00.10.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 (Fast Profile)',
  },
  {
    codecString: 'vp8',
    muxerCodec: 'V_VP8',
    mimeType: 'video/webm;codecs=vp8',
    label: 'VP8',
  },
  {
    codecString: 'vp09.00.41.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 (High Profile)',
  },
];

const WEBM_MAX_SPEED_CANDIDATES: CodecCandidate[] = [
  {
    codecString: 'vp8',
    muxerCodec: 'V_VP8',
    mimeType: 'video/webm;codecs=vp8',
    label: 'VP8 (Max Speed)',
  },
  {
    codecString: 'vp09.00.10.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 (Fast Profile)',
  },
];

const MP4_CANDIDATES: CodecCandidate[] = [
  {
    codecString: 'avc1.640034',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.640034',
    label: 'H.264 High L5.2',
  },
  {
    codecString: 'avc1.640033',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.640033',
    label: 'H.264 High L5.1',
  },
  {
    codecString: 'avc1.640028',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.640028',
    label: 'H.264 High L4.0',
  },
  {
    codecString: 'avc1.420028',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.420028',
    label: 'H.264 Baseline L4.0',
  },
  {
    codecString: 'avc1.42001f',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.42001f',
    label: 'H.264 Baseline L3.1',
  },
];

let cachedOffscreenWebgl2: boolean | null = null;

function probeOffscreenWebgl2Support(): boolean {
  if (cachedOffscreenWebgl2 !== null) return cachedOffscreenWebgl2;
  if (typeof OffscreenCanvas === 'undefined') {
    cachedOffscreenWebgl2 = false;
    return false;
  }
  try {
    const c = new OffscreenCanvas(1, 1);
    const gl = c.getContext('webgl2');
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      cachedOffscreenWebgl2 = true;
      return true;
    }
  } catch {
    // Ignore probe errors
  }
  cachedOffscreenWebgl2 = false;
  return false;
}

export function detectSystemCapabilities(
  renderer?: THREE.WebGLRenderer,
  isSoftwareGl = false
): RenderSystemCapabilities {
  const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;
  const webCodecsSupported = typeof VideoEncoder !== 'undefined';
  const videoFrameSupported = typeof VideoFrame !== 'undefined';
  const workerSupported = typeof Worker !== 'undefined';
  const offscreenCanvasSupported = typeof OffscreenCanvas !== 'undefined';
  const offscreenWebgl2Supported = probeOffscreenWebgl2Support();
  const sharedArrayBufferSupported = Boolean(
    typeof window !== 'undefined' &&
      window.crossOriginIsolated &&
      typeof SharedArrayBuffer !== 'undefined'
  );
  const hardwareConcurrency =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 2;

  let maxTextureSize = 4096;
  let maxRenderbufferSize = 4096;
  let maxSamples = 4;
  let pboAsyncSupported = false;

  if (renderer) {
    maxTextureSize = renderer.capabilities.maxTextureSize || 4096;
    maxSamples = renderer.capabilities.maxSamples ?? 4;
    const gl = renderer.getContext();
    if (gl) {
      maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096);
      if (
        typeof WebGL2RenderingContext !== 'undefined' &&
        gl instanceof WebGL2RenderingContext &&
        typeof gl.fenceSync === 'function' &&
        typeof gl.getBufferSubData === 'function' &&
        typeof gl.PIXEL_PACK_BUFFER === 'number'
      ) {
        pboAsyncSupported = true;
      }
    }
  }

  return {
    secureContext,
    webCodecsSupported,
    videoFrameSupported,
    workerSupported,
    workerWebCodecsSupported: workerSupported && webCodecsSupported && videoFrameSupported,
    offscreenCanvasSupported,
    offscreenWebgl2Supported,
    pboAsyncSupported,
    sharedArrayBufferSupported,
    hardwareConcurrency,
    maxTextureSize,
    maxRenderbufferSize,
    maxSamples,
    isSoftwareGl,
    supportedFps: [...FPS_OPTIONS],
  };
}

export async function probeCodecSupport(
  format: VideoFormat,
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  performanceMode: PerformanceMode = 'performance'
): Promise<CodecCapabilityResult> {
  const preferRealtime = performanceMode === 'performance' || performanceMode === 'max-throughput';
  const latencyMode: LatencyMode = preferRealtime ? 'realtime' : 'quality';
  const candidates =
    format === 'mp4'
      ? MP4_CANDIDATES
      : performanceMode === 'max-throughput'
        ? WEBM_MAX_SPEED_CANDIDATES
        : performanceMode === 'performance'
          ? WEBM_SPEED_CANDIDATES
          : WEBM_QUALITY_CANDIDATES;

  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    for (const candidate of candidates) {
      const configsToTry: Array<{
        accel: HardwareAcceleration;
        latency: LatencyMode;
      }> = [
        { accel: 'prefer-hardware', latency: latencyMode },
        { accel: 'no-preference', latency: latencyMode },
        { accel: 'no-preference', latency: 'quality' },
      ];

      for (const attempt of configsToTry) {
        try {
          const config: VideoEncoderConfig = {
            codec: candidate.codecString,
            width,
            height,
            bitrate,
            framerate: fps,
            hardwareAcceleration: attempt.accel,
            latencyMode: attempt.latency,
            ...(format === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
          };
          const support = await VideoEncoder.isConfigSupported(config);
          if (support.supported) {
            return {
              format,
              supported: true,
              mimeType: candidate.mimeType,
              codecString: candidate.codecString,
              muxerCodec: candidate.muxerCodec,
              backend: 'webcodecs',
              hardwareAcceleration: attempt.accel,
              latencyMode: attempt.latency,
              note: `WebCodecs · ${candidate.label} (${attempt.latency})`,
            };
          }
        } catch {
          // Continue trying fallback codec profiles
        }
      }
    }
  }

  // Fallback check via MediaRecorder (still strictly driven by OfflineWorldRenderer frames)
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    const mrMimes =
      format === 'mp4'
        ? ['video/mp4;codecs=avc1', 'video/mp4']
        : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const mime of mrMimes) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) {
          return {
            format,
            supported: true,
            mimeType: mime,
            codecString: mime,
            muxerCodec: format === 'mp4' ? 'avc' : 'V_VP8',
            backend: 'mediarecorder',
            note: `MediaRecorder offscreen fallback · ${mime}`,
          };
        }
      } catch {
        // Ignore invalid MIME query
      }
    }
  }

  return {
    format,
    supported: false,
    mimeType: format === 'mp4' ? 'video/mp4' : 'video/webm',
    codecString: '',
    muxerCodec: '',
    backend: 'none',
    note: `${format.toUpperCase()} encoding is unavailable at ${width}×${height} @ ${fps} FPS in this browser.`,
  };
}

