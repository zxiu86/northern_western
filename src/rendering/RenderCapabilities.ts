import * as THREE from 'three';
import { FPS_OPTIONS } from './RenderTimeline';
import {
  CodecCapabilityResult,
  RenderSystemCapabilities,
  VideoFormat,
} from './RenderTypes';

interface CodecCandidate {
  codecString: string;
  muxerCodec: string;
  mimeType: string;
  label: string;
}

const WEBM_CANDIDATES: CodecCandidate[] = [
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

export function detectSystemCapabilities(
  renderer?: THREE.WebGLRenderer,
  isSoftwareGl = false
): RenderSystemCapabilities {
  const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false;
  const webCodecsSupported = typeof VideoEncoder !== 'undefined';
  const videoFrameSupported = typeof VideoFrame !== 'undefined';
  const workerSupported = typeof Worker !== 'undefined';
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
  bitrate: number
): Promise<CodecCapabilityResult> {
  const candidates = format === 'mp4' ? MP4_CANDIDATES : WEBM_CANDIDATES;

  if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
    for (const candidate of candidates) {
      try {
        const config: VideoEncoderConfig = {
          codec: candidate.codecString,
          width,
          height,
          bitrate,
          framerate: fps,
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
            note: `WebCodecs · ${candidate.label}`,
          };
        }
      } catch {
        // Continue trying fallback codec profiles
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
