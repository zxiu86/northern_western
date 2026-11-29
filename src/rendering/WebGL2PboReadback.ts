import { ArrayBufferPool } from './BufferPool';

export interface PboCompletedFrame {
  frameIndex: number;
  timestampSeconds: number;
  buffer: ArrayBuffer;
  readbackLatencyMs: number;
}

interface PendingPboSlot {
  pbo: WebGLBuffer;
  sync: WebGLSync | null;
  frameIndex: number;
  timestampSeconds: number;
  submittedAtMs: number;
}

const yieldChannel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const yieldQueue: Array<() => void> = [];
if (yieldChannel) {
  yieldChannel.port1.onmessage = () => {
    const fn = yieldQueue.shift();
    fn?.();
  };
}

function yieldTick(): Promise<void> {
  if (yieldChannel) {
    return new Promise<void>((resolve) => {
      yieldQueue.push(resolve);
      yieldChannel.port2.postMessage(undefined);
    });
  }
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * WebGL2 Async PBO Readback Ring
 * ---------------------------------------------------------------------------
 * Eliminates synchronous `gl.readPixels` GPU pipeline stalls by issuing async
 * `PIXEL_PACK_BUFFER` readbacks paired with `gl.fenceSync` across a ring of `K`
 * PBOs. While GPU renders and DMAs Frame N, Frame N-1..N-(K-1) completes and is
 * copied into a pooled Transferable ArrayBuffer with `getBufferSubData`.
 */
export class WebGL2PboReadbackRing {
  private readonly slots: PendingPboSlot[] = [];
  private readonly byteLength: number;
  private cursor = 0;
  private disposed = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly width: number,
    private readonly height: number,
    ringSize: number,
    private readonly bufferPool: ArrayBufferPool
  ) {
    this.byteLength = width * height * 4;
    const count = Math.max(1, ringSize);
    for (let i = 0; i < count; i++) {
      const pbo = gl.createBuffer();
      if (!pbo) {
        throw new Error('Failed to allocate WebGL2 PIXEL_PACK_BUFFER.');
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, this.byteLength, gl.DYNAMIC_READ);
      this.slots.push({
        pbo,
        sync: null,
        frameIndex: -1,
        timestampSeconds: 0,
        submittedAtMs: 0,
      });
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  public getRingSize(): number {
    return this.slots.length;
  }

  public getPendingCount(): number {
    let count = 0;
    for (const s of this.slots) {
      if (s.sync !== null) count += 1;
    }
    return count;
  }

  private async acquireBufferSafe(isCancelled: () => boolean): Promise<ArrayBuffer> {
    let buf = this.bufferPool.tryAcquire();
    while (!buf) {
      if (isCancelled() || this.disposed) {
        throw new Error('Cancelled while waiting for BufferPool.');
      }
      await yieldTick();
      buf = this.bufferPool.tryAcquire();
    }
    return buf;
  }

  private async waitAndReadSlot(
    slot: PendingPboSlot,
    isCancelled: () => boolean
  ): Promise<PboCompletedFrame> {
    const sync = slot.sync!;
    while (!this.disposed) {
      if (isCancelled()) {
        this.gl.deleteSync(sync);
        slot.sync = null;
        throw new Error('Cancelled during PBO fence wait.');
      }
      const status = this.gl.getSyncParameter(sync, this.gl.SYNC_STATUS);
      if (status !== this.gl.UNSIGNALED) {
        break;
      }
      await yieldTick();
    }

    this.gl.deleteSync(sync);
    slot.sync = null;

    const outBuffer = await this.acquireBufferSafe(isCancelled);
    const outView = new Uint8Array(outBuffer, 0, this.byteLength);

    this.gl.bindBuffer(this.gl.PIXEL_PACK_BUFFER, slot.pbo);
    this.gl.getBufferSubData(this.gl.PIXEL_PACK_BUFFER, 0, outView);
    this.gl.bindBuffer(this.gl.PIXEL_PACK_BUFFER, null);

    const readbackLatencyMs = performance.now() - slot.submittedAtMs;
    const result: PboCompletedFrame = {
      frameIndex: slot.frameIndex,
      timestampSeconds: slot.timestampSeconds,
      buffer: outBuffer,
      readbackLatencyMs,
    };
    slot.frameIndex = -1;
    return result;
  }

  /**
   * Issues a non-blocking async readback on the currently bound framebuffer (or
   * default framebuffer) into the next ring PBO. If that ring slot still holds an
   * earlier frame, cooperatively waits for its fence and returns the completed
   * earlier frame first so callers receive frames in strict submission order.
   */
  public async enqueueReadback(
    frameIndex: number,
    timestampSeconds: number,
    isCancelled: () => boolean,
    beforeReadPixels?: () => void
  ): Promise<PboCompletedFrame | null> {
    if (this.disposed) return null;

    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;

    let completedEarlier: PboCompletedFrame | null = null;
    if (slot.sync !== null) {
      completedEarlier = await this.waitAndReadSlot(slot, isCancelled);
    }

    if (isCancelled() || this.disposed) {
      if (completedEarlier) {
        this.bufferPool.release(completedEarlier.buffer);
      }
      return null;
    }

    beforeReadPixels?.();
    this.gl.bindBuffer(this.gl.PIXEL_PACK_BUFFER, slot.pbo);
    this.gl.pixelStorei(this.gl.PACK_ALIGNMENT, 4);
    this.gl.readPixels(0, 0, this.width, this.height, this.gl.RGBA, this.gl.UNSIGNED_BYTE, 0);
    this.gl.bindBuffer(this.gl.PIXEL_PACK_BUFFER, null);

    slot.frameIndex = frameIndex;
    slot.timestampSeconds = timestampSeconds;
    slot.submittedAtMs = performance.now();
    slot.sync = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.gl.flush();

    return completedEarlier;
  }

  /**
   * Drains all remaining pending PBO slots in exact frame order after the last
   * frame has been rendered.
   */
  public async drainAll(isCancelled: () => boolean): Promise<PboCompletedFrame[]> {
    const out: PboCompletedFrame[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const idx = (this.cursor + i) % this.slots.length;
      const slot = this.slots[idx];
      if (slot.sync !== null) {
        const frame = await this.waitAndReadSlot(slot, isCancelled);
        out.push(frame);
      }
    }
    out.sort((a, b) => a.frameIndex - b.frameIndex);
    return out;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.gl.bindBuffer(this.gl.PIXEL_PACK_BUFFER, null);
    for (const slot of this.slots) {
      if (slot.sync) {
        try {
          this.gl.deleteSync(slot.sync);
        } catch {
          // Ignore GL sync cleanup error
        }
        slot.sync = null;
      }
      try {
        this.gl.deleteBuffer(slot.pbo);
      } catch {
        // Ignore GL buffer cleanup error
      }
    }
    this.slots.length = 0;
  }
}
