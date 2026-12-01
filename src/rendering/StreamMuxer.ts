import { Muxer as Mp4Muxer, StreamTarget as Mp4StreamTarget } from 'mp4-muxer';
import { Muxer as WebmMuxer, StreamTarget as WebmStreamTarget } from 'webm-muxer';
import { CodecCapabilityResult } from './RenderTypes';

export const DEFAULT_MUXER_PAGE_BYTES = 2 * 1024 * 1024; // 2 MiB fixed pages prevent ArrayBuffer doubling OOM

/**
 * Random-access paged byte sink for MP4/WebM StreamTarget.
 * Container muxers write media chunks sequentially and patch header boxes (moov/mdat/SeekHead/Cues)
 * at non-monotonic offsets during finalize(). Using fixed-size pages eliminates multi-hundred-MB
 * contiguous ArrayBuffer reallocations on Android and high-resolution (1080p/1440p/4K) desktop exports.
 */
export class PagedByteSink {
  private readonly pages: Array<Uint8Array | undefined> = [];
  private totalLength = 0;

  constructor(public readonly pageSize = DEFAULT_MUXER_PAGE_BYTES) {
    if (!Number.isFinite(pageSize) || pageSize < 16) {
      throw new Error(`Invalid PagedByteSink pageSize: ${pageSize}`);
    }
  }

  public getByteLength(): number {
    return this.totalLength;
  }

  public getPageCount(): number {
    return this.pages.length;
  }

  public write(data: Uint8Array, position: number): void {
    if (!data || data.byteLength === 0) return;
    if (!Number.isFinite(position) || position < 0) {
      throw new Error(`Invalid PagedByteSink write position: ${position}`);
    }

    let srcOffset = 0;
    let remaining = data.byteLength;
    let writePos = position;

    while (remaining > 0) {
      const pageIdx = Math.floor(writePos / this.pageSize);
      const offsetInPage = writePos - pageIdx * this.pageSize;
      const writable = Math.min(remaining, this.pageSize - offsetInPage);

      let page = this.pages[pageIdx];
      if (!page) {
        page = new Uint8Array(this.pageSize);
        this.pages[pageIdx] = page;
      }

      page.set(data.subarray(srcOffset, srcOffset + writable), offsetInPage);

      srcOffset += writable;
      writePos += writable;
      remaining -= writable;
    }

    if (writePos > this.totalLength) {
      this.totalLength = writePos;
    }
  }

  public toBlobParts(): Uint8Array[] {
    if (this.totalLength === 0) return [];
    const parts: Uint8Array[] = [];
    const lastPageIdx = Math.floor((this.totalLength - 1) / this.pageSize);

    for (let i = 0; i <= lastPageIdx; i++) {
      const page = this.pages[i];
      const validLength =
        i === lastPageIdx ? this.totalLength - lastPageIdx * this.pageSize : this.pageSize;
      if (page) {
        parts.push(
          validLength === this.pageSize ? page : page.subarray(0, validLength)
        );
      } else {
        parts.push(new Uint8Array(validLength));
      }
    }
    return parts;
  }

  public toBlob(mimeType: string): Blob {
    return new Blob(this.toBlobParts() as BlobPart[], { type: mimeType });
  }

  public clear(): void {
    this.pages.length = 0;
    this.totalLength = 0;
  }
}

export interface StreamingMuxerOptions {
  capability: CodecCapabilityResult;
  width: number;
  height: number;
  fps: number;
  expectedVideoChunks?: number;
  pageSize?: number;
}

export class StreamingVideoMuxer {
  public readonly sink: PagedByteSink;
  private readonly format: 'mp4' | 'webm';
  private readonly mp4Muxer: Mp4Muxer<Mp4StreamTarget> | null = null;
  private readonly webmMuxer: WebmMuxer<WebmStreamTarget> | null = null;
  private chunkBytesAdded = 0;

  constructor(options: StreamingMuxerOptions) {
    this.sink = new PagedByteSink(options.pageSize ?? DEFAULT_MUXER_PAGE_BYTES);
    this.format = options.capability.format;

    if (options.capability.format === 'mp4') {
      const target = new Mp4StreamTarget({
        chunked: false,
        onData: (data, position) => {
          this.sink.write(data, position);
        },
      });
      // Reserve moov header upfront when frame count is known so chunks stream to pages
      // without double-buffering inside mp4-muxer; otherwise use fragmented MP4.
      const fastStart =
        typeof options.expectedVideoChunks === 'number' && options.expectedVideoChunks > 0
          ? { expectedVideoChunks: Math.ceil(options.expectedVideoChunks) + 32 }
          : ('fragmented' as const);

      this.mp4Muxer = new Mp4Muxer({
        target,
        video: {
          codec: 'avc',
          width: options.width,
          height: options.height,
          frameRate: options.fps,
        },
        fastStart,
        firstTimestampBehavior: 'strict',
      });
    } else {
      const target = new WebmStreamTarget({
        chunked: false,
        onData: (data, position) => {
          this.sink.write(data, position);
        },
      });
      const webmCodec =
        options.capability.muxerCodec === 'V_VP8'
          ? 'V_VP8'
          : options.capability.muxerCodec === 'V_AV1'
            ? 'V_AV1'
            : 'V_VP9';

      this.webmMuxer = new WebmMuxer({
        target,
        video: {
          codec: webmCodec,
          width: options.width,
          height: options.height,
          frameRate: options.fps,
        },
        firstTimestampBehavior: 'strict',
      });
    }
  }

  public addVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void {
    this.chunkBytesAdded += chunk.byteLength;
    if (this.mp4Muxer) {
      this.mp4Muxer.addVideoChunk(chunk, meta);
    } else if (this.webmMuxer) {
      this.webmMuxer.addVideoChunk(chunk, meta);
    }
  }

  public addVideoChunkRaw(
    data: Uint8Array,
    type: 'key' | 'delta',
    timestamp: number,
    duration: number,
    meta?: EncodedVideoChunkMetadata
  ): void {
    this.chunkBytesAdded += data.byteLength;
    if (this.mp4Muxer) {
      this.mp4Muxer.addVideoChunkRaw(data, type, timestamp, duration, meta);
    } else if (this.webmMuxer) {
      this.webmMuxer.addVideoChunkRaw(data, type, timestamp, meta);
    }
  }

  public getWrittenBytes(): number {
    return Math.max(this.chunkBytesAdded, this.sink.getByteLength());
  }

  public finalize(mimeType: string): { blob: Blob; byteSize: number } {
    if (this.mp4Muxer) {
      this.mp4Muxer.finalize();
    } else if (this.webmMuxer) {
      this.webmMuxer.finalize();
    }
    const blob = this.sink.toBlob(mimeType);
    const byteSize = blob.size;
    return { blob, byteSize };
  }

  public dispose(): void {
    this.sink.clear();
  }
}
