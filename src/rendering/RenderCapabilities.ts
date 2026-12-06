import * as THREE from 'three';
import { detectDeviceHardwareProfile } from '../world/DeviceProfile';
import { FPS_OPTIONS } from './RenderTimeline';
import {
  CodecCapabilityResult,
  PerformanceMode,
  RenderQualityPreset,
  RenderSystemCapabilities,
  VideoFormat,
} from './RenderTypes';

interface CodecCandidate {
  codecString: string;
  muxerCodec: string;
  mimeType: string;
  label: string;
}

const WEBM_HIGH_RES_QUALITY_CANDIDATES: CodecCandidate[] = [
  {
    codecString: 'vp09.00.51.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L5.1 (4K/1440p)',
  },
  {
    codecString: 'vp09.00.50.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L5.0 (4K/1440p)',
  },
  {
    codecString: 'vp09.00.41.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L4.1',
  },
  {
    codecString: 'vp8',
    muxerCodec: 'V_VP8',
    mimeType: 'video/webm;codecs=vp8',
    label: 'VP8',
  },
];

const WEBM_QUALITY_CANDIDATES: CodecCandidate[] = [
  {
    codecString: 'vp09.00.41.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 (High Profile)',
  },
  {
    codecString: 'vp09.00.31.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L3.1',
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
    codecString: 'vp8',
    muxerCodec: 'V_VP8',
    mimeType: 'video/webm;codecs=vp8',
    label: 'VP8 (Fast Hardware/Low-RAM)',
  },
  {
    codecString: 'vp09.00.41.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L4.1',
  },
  {
    codecString: 'vp09.00.31.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L3.1',
  },
  {
    codecString: 'vp09.00.10.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 (Fast Profile)',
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
    codecString: 'vp09.00.41.08',
    muxerCodec: 'V_VP9',
    mimeType: 'video/webm;codecs=vp9',
    label: 'VP9 L4.1',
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
    codecString: 'avc1.64003e',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.64003e',
    label: 'H.264 High L6.2',
  },
  {
    codecString: 'avc1.64003d',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.64003d',
    label: 'H.264 High L6.1',
  },
  {
    codecString: 'avc1.64003c',
    muxerCodec: 'avc',
    mimeType: 'video/mp4;codecs=avc1.64003c',
    label: 'H.264 High L6.0',
  },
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
  let rendererStr = '';

  if (renderer) {
    maxTextureSize = renderer.capabilities.maxTextureSize || 4096;
    maxSamples = renderer.capabilities.maxSamples ?? 4;
    const gl = renderer.getContext();
    if (gl) {
      maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096);
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        }
      } catch {
        // Ignore extension probe error
      }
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

  const deviceProfile = detectDeviceHardwareProfile(isSoftwareGl, rendererStr);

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
    isMobile: deviceProfile.isMobile,
    deviceMemoryGB: deviceProfile.deviceMemoryGB,
    supportedFps: [...FPS_OPTIONS],
  };
}

export async function probeCodecSupport(
  format: VideoFormat,
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  performanceMode: PerformanceMode = 'performance',
  quality: RenderQualityPreset = 'standard'
): Promise<CodecCapabilityResult> {
  const isHighFidelity = quality === 'high' || quality === 'ultra';
  const pixelCount = Math.max(1, width) * Math.max(1, height);
  const isHighRes = pixelCount >= 2_000_000; // 1080p+
  const preferRealtime =
    performanceMode === 'max-throughput' ||
    (performanceMode === 'performance' && quality !== 'ultra') ||
    !isHighFidelity;
  const latencyMode: LatencyMode = preferRealtime ? 'realtime' : 'quality';

  let candidates: CodecCandidate[];
  if (format === 'mp4') {
    candidates = MP4_CANDIDATES;
  } else if (isHighRes && isHighFidelity && performanceMode !== 'max-throughput') {
    candidates = WEBM_HIGH_RES_QUALITY_CANDIDATES;
  } else if (isHighRes || performanceMode === 'max-throughput') {
    // At 1080p/1440p/4K standard/preview or max-throughput, VP8 / L4.1 avoids software VP9 L1.0 timeouts
    candidates =
      performanceMode === 'max-throughput' && quality === 'preview'
        ? WEBM_MAX_SPEED_CANDIDATES
        : WEBM_SPEED_CANDIDATES;
  } else if (isHighFidelity) {
    candidates = WEBM_QUALITY_CANDIDATES;
  } else if (performanceMode === 'performance') {
    candidates = WEBM_SPEED_CANDIDATES;
  } else {
    candidates = WEBM_QUALITY_CANDIDATES;
  }

  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    const configsToTry: Array<{
      accel: HardwareAcceleration;
      latency: LatencyMode;
    }> = [
      { accel: 'prefer-hardware', latency: latencyMode },
      ...(latencyMode === 'quality'
        ? [{ accel: 'prefer-hardware' as const, latency: 'realtime' as const }]
        : []),
      { accel: 'no-preference', latency: latencyMode },
      ...(latencyMode === 'quality'
        ? [{ accel: 'no-preference' as const, latency: 'realtime' as const }]
        : [{ accel: 'no-preference' as const, latency: 'quality' as const }]),
    ];

    // Evaluate all candidates with prefer-hardware FIRST across the entire list
    // before falling back to software ('no-preference') on any candidate.
    const checks: Array<{
      candidate: CodecCandidate;
      attempt: { accel: HardwareAcceleration; latency: LatencyMode };
      promise: Promise<boolean>;
    }> = [];

    for (const attempt of configsToTry) {
      for (const candidate of candidates) {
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
        const promise = VideoEncoder.isConfigSupported(config)
          .then((s) => Boolean(s.supported))
          .catch(() => false);
        checks.push({ candidate, attempt, promise });
      }
    }

    const results = await Promise.all(checks.map((c) => c.promise));
    for (let i = 0; i < results.length; i++) {
      if (results[i]) {
        const { candidate, attempt } = checks[i];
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

