import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
import { getFrameDurationMicroseconds, getFramePtsMicroseconds } from '../RenderTimeline';
import { CodecCapabilityResult } from '../RenderTypes';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<VideoEncoderWorkerRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerScope;

export type VideoEncoderWorkerRequest =
  | {
      type: 'init';
      capability: CodecCapabilityResult;
      width: number;
      height: number;
      fps: number;
      bitrate: number;
    }
  | {
      type: 'encode';
      frameIndex: number;
      timestampSeconds: number;
      buffer: ArrayBuffer;
    }
  | {
      type: 'encodeVideoFrame';
      frameIndex: number;
      timestampSeconds: number;
      frame: VideoFrame;
    }
  | { type: 'finalize' }
  | { type: 'abort' };

let encoder: VideoEncoder | null = null;
let muxer: Mp4Muxer<Mp4ArrayBufferTarget> | WebmMuxer<WebmArrayBufferTarget> | null = null;
let target: Mp4ArrayBufferTarget | WebmArrayBufferTarget | null = null;
let activeCapability: CodecCapabilityResult | null = null;
let width = 0;
let height = 0;
let fps = 30;
let keyframeInterval = 60;
let encodedBytes = 0;
let encodedCount = 0;
let aborted = false;
let fatalError: Error | null = null;

function cleanupSession(): void {
  try {
    if (encoder && encoder.state !== 'closed') {
      encoder.close();
    }
  } catch {
    // Ignore already closed errors
  }
  encoder = null;
  muxer = null;
  target = null;
}

workerSelf.onmessage = async (ev: MessageEvent<VideoEncoderWorkerRequest>) => {
  const msg = ev.data;

  if (msg.type === 'abort') {
    aborted = true;
    cleanupSession();
    workerSelf.postMessage({ type: 'aborted' });
    return;
  }

  if (msg.type === 'init') {
    aborted = false;
    fatalError = null;
    encodedBytes = 0;
    encodedCount = 0;
    activeCapability = msg.capability;
    width = msg.width;
    height = msg.height;
    fps = msg.fps;
    keyframeInterval = Math.max(1, Math.round(fps * 2));

    try {
      if (msg.capability.format === 'mp4') {
        const mp4Target = new Mp4ArrayBufferTarget();
        target = mp4Target;
        muxer = new Mp4Muxer({
          target: mp4Target,
          video: {
            codec: 'avc',
            width,
            height,
            frameRate: fps,
          },
          fastStart: 'in-memory',
          firstTimestampBehavior: 'strict',
        });
      } else {
        const webmTarget = new WebmArrayBufferTarget();
        target = webmTarget;
        const webmCodec =
          msg.capability.muxerCodec === 'V_VP8'
            ? 'V_VP8'
            : msg.capability.muxerCodec === 'V_AV1'
              ? 'V_AV1'
              : 'V_VP9';
        muxer = new WebmMuxer({
          target: webmTarget,
          video: {
            codec: webmCodec,
            width,
            height,
            frameRate: fps,
          },
          firstTimestampBehavior: 'strict',
        });
      }

      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (aborted || !muxer) return;
          encodedBytes += chunk.byteLength;
          if (activeCapability?.format === 'mp4') {
            (muxer as Mp4Muxer<Mp4ArrayBufferTarget>).addVideoChunk(chunk, meta);
          } else {
            (muxer as WebmMuxer<WebmArrayBufferTarget>).addVideoChunk(chunk, meta);
          }
        },
        error: (err) => {
          fatalError = err instanceof Error ? err : new Error(String(err));
        },
      });

      const encoderConfig: VideoEncoderConfig = {
        codec: msg.capability.codecString,
        width,
        height,
        bitrate: msg.bitrate,
        framerate: fps,
        hardwareAcceleration: msg.capability.hardwareAcceleration ?? 'prefer-hardware',
        latencyMode: msg.capability.latencyMode ?? 'realtime',
        ...(msg.capability.format === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
      };
      try {
        encoder.configure(encoderConfig);
      } catch (cfgErr) {
        if (encoderConfig.hardwareAcceleration !== 'no-preference') {
          encoder.configure({ ...encoderConfig, hardwareAcceleration: 'no-preference' });
        } else {
          throw cfgErr;
        }
      }

      workerSelf.postMessage({ type: 'ready' });
    } catch (err) {
      cleanupSession();
      workerSelf.postMessage({
        type: 'error',
        phase: 'Preparation',
        workerName: 'VideoEncoderWorker',
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
    return;
  }

  if (msg.type === 'encode') {
    if (aborted) {
      workerSelf.postMessage({
        type: 'recycle',
        frameIndex: msg.frameIndex,
        buffer: msg.buffer,
        encodedBytes,
        encodedCount,
        encodeQueueSize: 0,
        encodeMs: 0,
      }, [msg.buffer]);
      return;
    }

    if (fatalError || !encoder || encoder.state === 'closed') {
      workerSelf.postMessage({
        type: 'error',
        phase: 'Encoding',
        workerName: 'VideoEncoderWorker',
        frameIndex: msg.frameIndex,
        timestampSeconds: msg.timestampSeconds,
        message: fatalError ? fatalError.message : 'VideoEncoder closed unexpectedly.',
        stack: fatalError?.stack,
      });
      return;
    }

    const t0 = performance.now();
    const ptsUs = getFramePtsMicroseconds(msg.frameIndex, fps);
    const durationUs = getFrameDurationMicroseconds(fps);
    const rgbaView = new Uint8Array(msg.buffer, 0, width * height * 4);

    let frame: VideoFrame | null = null;
    try {
      frame = new VideoFrame(rgbaView, {
        format: 'RGBA',
        codedWidth: width,
        codedHeight: height,
        timestamp: ptsUs,
        duration: durationUs,
        colorSpace: {
          primaries: 'bt709',
          transfer: 'iec61966-2-1',
          matrix: 'rgb',
          fullRange: true,
        },
      });
      const keyFrame = msg.frameIndex === 0 || msg.frameIndex % keyframeInterval === 0;
      encoder.encode(frame, { keyFrame });
      encodedCount += 1;
    } catch (err) {
      workerSelf.postMessage({
        type: 'error',
        phase: 'Encoding',
        workerName: 'VideoEncoderWorker',
        frameIndex: msg.frameIndex,
        timestampSeconds: msg.timestampSeconds,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      return;
    } finally {
      frame?.close();
    }

    const encodeMs = performance.now() - t0;
    // Immediately transfer the ArrayBuffer back to main BufferPool for zero-allocation reuse
    workerSelf.postMessage(
      {
        type: 'recycle',
        frameIndex: msg.frameIndex,
        buffer: msg.buffer,
        encodedBytes,
        encodedCount,
        encodeQueueSize: encoder.encodeQueueSize,
        encodeMs,
      },
      [msg.buffer]
    );
    return;
  }

  if (msg.type === 'encodeVideoFrame') {
    if (aborted) {
      msg.frame.close();
      return;
    }
    if (fatalError || !encoder || encoder.state === 'closed') {
      msg.frame.close();
      workerSelf.postMessage({
        type: 'error',
        phase: 'Encoding',
        workerName: 'VideoEncoderWorker',
        frameIndex: msg.frameIndex,
        timestampSeconds: msg.timestampSeconds,
        message: fatalError ? fatalError.message : 'VideoEncoder closed unexpectedly.',
        stack: fatalError?.stack,
      });
      return;
    }
    const t0 = performance.now();
    try {
      const keyFrame = msg.frameIndex === 0 || msg.frameIndex % keyframeInterval === 0;
      encoder.encode(msg.frame, { keyFrame });
      encodedCount += 1;
    } catch (err) {
      workerSelf.postMessage({
        type: 'error',
        phase: 'Encoding',
        workerName: 'VideoEncoderWorker',
        frameIndex: msg.frameIndex,
        timestampSeconds: msg.timestampSeconds,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      return;
    } finally {
      msg.frame.close();
    }
    const encodeMs = performance.now() - t0;
    workerSelf.postMessage({
      type: 'frameAck',
      frameIndex: msg.frameIndex,
      encodedBytes,
      encodedCount,
      encodeQueueSize: encoder.encodeQueueSize,
      encodeMs,
    });
    return;
  }

  if (msg.type === 'finalize') {
    if (aborted) return;
    if (fatalError) {
      cleanupSession();
      workerSelf.postMessage({
        type: 'error',
        phase: 'Finalization',
        workerName: 'VideoEncoderWorker',
        message: fatalError.message,
        stack: fatalError.stack,
      });
      return;
    }

    try {
      const t0 = performance.now();
      if (encoder && encoder.state === 'configured') {
        await encoder.flush();
      }
      if (fatalError) throw fatalError;
      if (encoder && encoder.state !== 'closed') {
        encoder.close();
      }
      if (!muxer || !target) {
        throw new Error('Muxer not initialized before finalize.');
      }
      muxer.finalize();
      const outBuffer = target.buffer;
      const byteSize = outBuffer.byteLength;
      const finalizeMs = performance.now() - t0;
      encoder = null;
      muxer = null;
      target = null;

      workerSelf.postMessage(
        {
          type: 'finalized',
          buffer: outBuffer,
          byteSize,
          finalizeMs,
        },
        [outBuffer]
      );
    } catch (err) {
      cleanupSession();
      workerSelf.postMessage({
        type: 'error',
        phase: 'Finalization',
        workerName: 'VideoEncoderWorker',
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
  }
};
