import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
import { getFrameDurationMicroseconds, getFramePtsMicroseconds } from './RenderTimeline';
import { CodecCapabilityResult } from './RenderTypes';

export interface OfflineVideoEncoderSession {
  readonly capability: CodecCapabilityResult;
  encodeFrame: (rgbaBuffer: Uint8Array, frameIndex: number) => Promise<void>;
  finalize: () => Promise<{ blob: Blob; byteSize: number }>;
  abort: () => void;
  getEncodedBytes: () => number;
}

class WebCodecsMuxerEncoder implements OfflineVideoEncoderSession {
  public readonly capability: CodecCapabilityResult;

  private readonly width: number;
  private readonly height: number;
  private readonly fps: number;
  private readonly keyframeInterval: number;

  private readonly encoder: VideoEncoder;
  private readonly muxer:
    | Mp4Muxer<Mp4ArrayBufferTarget>
    | WebmMuxer<WebmArrayBufferTarget>;
  private readonly target: Mp4ArrayBufferTarget | WebmArrayBufferTarget;

  private encodedBytes = 0;
  private fatalError: Error | null = null;
  private aborted = false;
  private finalized = false;

  constructor(options: {
    capability: CodecCapabilityResult;
    width: number;
    height: number;
    fps: number;
    bitrate: number;
  }) {
    this.capability = options.capability;
    this.width = options.width;
    this.height = options.height;
    this.fps = options.fps;
    this.keyframeInterval = Math.max(1, Math.round(options.fps * 2));

    if (options.capability.format === 'mp4') {
      const mp4Target = new Mp4ArrayBufferTarget();
      this.target = mp4Target;
      this.muxer = new Mp4Muxer({
        target: mp4Target,
        video: {
          codec: 'avc',
          width: options.width,
          height: options.height,
          frameRate: options.fps,
        },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'strict',
      });
    } else {
      const webmTarget = new WebmArrayBufferTarget();
      this.target = webmTarget;
      const webmCodec =
        options.capability.muxerCodec === 'V_VP8'
          ? 'V_VP8'
          : options.capability.muxerCodec === 'V_AV1'
            ? 'V_AV1'
            : 'V_VP9';
      this.muxer = new WebmMuxer({
        target: webmTarget,
        video: {
          codec: webmCodec,
          width: options.width,
          height: options.height,
          frameRate: options.fps,
        },
        firstTimestampBehavior: 'strict',
      });
    }

    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (this.aborted) return;
        this.encodedBytes += chunk.byteLength;
        if (options.capability.format === 'mp4') {
          (this.muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addVideoChunk(chunk, meta);
        } else {
          (this.muxer as WebmMuxer<WebmArrayBufferTarget>).addVideoChunk(chunk, meta);
        }
      },
      error: (err) => {
        this.fatalError = err instanceof Error ? err : new Error(String(err));
      },
    });

    const encoderConfig: VideoEncoderConfig = {
      codec: options.capability.codecString,
      width: options.width,
      height: options.height,
      bitrate: options.bitrate,
      framerate: options.fps,
      hardwareAcceleration: options.capability.hardwareAcceleration ?? 'prefer-hardware',
      latencyMode: options.capability.latencyMode ?? 'realtime',
      ...(options.capability.format === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
    };
    try {
      this.encoder.configure(encoderConfig);
    } catch (cfgErr) {
      if (encoderConfig.hardwareAcceleration !== 'no-preference') {
        this.encoder.configure({ ...encoderConfig, hardwareAcceleration: 'no-preference' });
      } else {
        throw cfgErr;
      }
    }
  }

  public getEncodedBytes(): number {
    return this.encodedBytes;
  }

  public async encodeFrame(rgbaBuffer: Uint8Array, frameIndex: number): Promise<void> {
    if (this.aborted) return;
    if (this.fatalError) throw this.fatalError;
    if (this.encoder.state === 'closed') {
      throw new Error('VideoEncoder closed unexpectedly.');
    }

    // Backpressure: prevent unbounded GPU/RAM VideoFrame queue growth at high resolutions
    while (this.encoder.encodeQueueSize >= 4 && !this.aborted && !this.fatalError) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 4);
      });
    }

    if (this.aborted) return;
    if (this.fatalError) throw this.fatalError;

    const timestampUs = getFramePtsMicroseconds(frameIndex, this.fps);
    const durationUs = getFrameDurationMicroseconds(this.fps);

    const frame = new VideoFrame(rgbaBuffer, {
      format: 'RGBA',
      codedWidth: this.width,
      codedHeight: this.height,
      timestamp: timestampUs,
      duration: durationUs,
      colorSpace: {
        primaries: 'bt709',
        transfer: 'iec61966-2-1',
        matrix: 'rgb',
        fullRange: true,
      },
    });

    try {
      const keyFrame = frameIndex === 0 || frameIndex % this.keyframeInterval === 0;
      this.encoder.encode(frame, { keyFrame });
    } finally {
      frame.close();
    }
  }

  public async finalize(): Promise<{ blob: Blob; byteSize: number }> {
    if (this.finalized) {
      throw new Error('Video encoder session already finalized.');
    }
    this.finalized = true;

    if (this.fatalError) throw this.fatalError;
    if (this.encoder.state === 'configured') {
      await this.encoder.flush();
    }
    if (this.fatalError) throw this.fatalError;

    if (this.encoder.state !== 'closed') {
      this.encoder.close();
    }

    this.muxer.finalize();
    const buffer = this.target.buffer;
    const blob = new Blob([buffer], { type: this.capability.mimeType });
    return {
      blob,
      byteSize: blob.size,
    };
  }

  public abort(): void {
    this.aborted = true;
    try {
      if (this.encoder.state !== 'closed') {
        this.encoder.close();
      }
    } catch {
      // Ignore already-closed encoder errors during cleanup
    }
  }
}

class MediaRecorderFallbackEncoder implements OfflineVideoEncoderSession {
  public readonly capability: CodecCapabilityResult;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private readonly recorder: MediaRecorder;
  private readonly track: MediaStreamTrack & { requestFrame?: () => void };
  private readonly chunks: Blob[] = [];
  private readonly stopPromise: Promise<void>;
  private encodedBytes = 0;
  private aborted = false;

  constructor(options: {
    capability: CodecCapabilityResult;
    width: number;
    height: number;
    bitrate: number;
  }) {
    this.capability = options.capability;
    this.canvas = document.createElement('canvas');
    this.canvas.width = options.width;
    this.canvas.height = options.height;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D staging canvas for MediaRecorder fallback.');
    }
    this.ctx = ctx;
    this.imageData = ctx.createImageData(options.width, options.height);

    const stream = this.canvas.captureStream(0);
    const tracks = stream.getVideoTracks();
    this.track = tracks[0] as MediaStreamTrack & { requestFrame?: () => void };

    this.recorder = new MediaRecorder(stream, {
      mimeType: options.capability.mimeType,
      videoBitsPerSecond: options.bitrate,
    });

    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
        this.encodedBytes += ev.data.size;
      }
    };

    this.stopPromise = new Promise<void>((resolve, reject) => {
      this.recorder.onstop = () => resolve();
      this.recorder.onerror = (e) => reject(new Error(`MediaRecorder error: ${String(e)}`));
    });

    this.recorder.start();
  }

  public getEncodedBytes(): number {
    return this.encodedBytes;
  }

  public async encodeFrame(rgbaBuffer: Uint8Array, _frameIndex: number): Promise<void> {
    if (this.aborted) return;
    this.imageData.data.set(rgbaBuffer);
    this.ctx.putImageData(this.imageData, 0, 0);
    this.track.requestFrame?.();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 16);
    });
  }

  public async finalize(): Promise<{ blob: Blob; byteSize: number }> {
    if (this.recorder.state !== 'inactive') {
      this.recorder.stop();
    }
    await this.stopPromise;
    this.track.stop();
    const blob = new Blob(this.chunks, { type: this.capability.mimeType });
    return {
      blob,
      byteSize: blob.size,
    };
  }

  public abort(): void {
    this.aborted = true;
    try {
      if (this.recorder.state !== 'inactive') {
        this.recorder.stop();
      }
    } catch {
      // Ignore cleanup errors
    }
    try {
      this.track.stop();
    } catch {
      // Ignore cleanup errors
    }
  }
}

export function createOfflineVideoEncoder(options: {
  capability: CodecCapabilityResult;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
}): OfflineVideoEncoderSession {
  if (!options.capability.supported || options.capability.backend === 'none') {
    throw new Error(
      options.capability.note ||
        `Selected format "${options.capability.format}" is not supported in this browser.`
    );
  }

  if (options.capability.backend === 'webcodecs') {
    return new WebCodecsMuxerEncoder(options);
  }

  return new MediaRecorderFallbackEncoder(options);
}
