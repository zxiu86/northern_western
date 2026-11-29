/**
 * BufferPool & FrameOrderingGate — Zero-DOM / Zero-Three Pure Memory & Ordering Primitives
 * ---------------------------------------------------------------------------
 * Enables bounded zero-copy Transferable ArrayBuffer ping-pong across GPU readback,
 * Frame Processing Workers, and Video Encoder Workers without per-frame allocations
 * or out-of-order frame emission.
 */

export class ArrayBufferPool {
  private readonly freeList: ArrayBuffer[] = [];
  private allocatedCount = 0;
  private disposed = false;

  constructor(
    public readonly byteLength: number,
    public readonly maxCapacity: number,
    preallocateCount = 0
  ) {
    const safeCap = Math.max(1, Math.floor(maxCapacity));
    const prealloc = Math.max(0, Math.min(safeCap, Math.floor(preallocateCount)));
    for (let i = 0; i < prealloc; i++) {
      this.freeList.push(new ArrayBuffer(byteLength));
      this.allocatedCount += 1;
    }
  }

  public tryAcquire(): ArrayBuffer | null {
    if (this.disposed) return null;
    while (this.freeList.length > 0) {
      const buf = this.freeList.pop()!;
      if (buf.byteLength === this.byteLength) {
        return buf;
      }
    }
    if (this.allocatedCount < this.maxCapacity) {
      this.allocatedCount += 1;
      return new ArrayBuffer(this.byteLength);
    }
    return null;
  }

  public release(buffer: ArrayBuffer | null | undefined): void {
    if (!buffer || this.disposed) return;
    // Reject detached (transferred) or mismatched-size buffers
    if (buffer.byteLength !== this.byteLength) {
      return;
    }
    if (this.freeList.length < this.maxCapacity) {
      this.freeList.push(buffer);
    }
  }

  public getStats(): {
    byteLength: number;
    maxCapacity: number;
    allocatedCount: number;
    freeCount: number;
    inUseCount: number;
    totalPooledMB: number;
  } {
    const freeCount = this.freeList.length;
    const inUseCount = Math.max(0, this.allocatedCount - freeCount);
    return {
      byteLength: this.byteLength,
      maxCapacity: this.maxCapacity,
      allocatedCount: this.allocatedCount,
      freeCount,
      inUseCount,
      totalPooledMB: (this.allocatedCount * this.byteLength) / (1024 * 1024),
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.freeList.length = 0;
    this.allocatedCount = 0;
  }
}

export class FrameOrderingGate<T> {
  private nextIndex = 0;
  private readonly pending = new Map<number, T>();
  private readonly emittedIndices = new Set<number>();

  constructor(private readonly onInOrderFrame: (frameIndex: number, item: T) => void) {}

  public push(frameIndex: number, item: T): number {
    if (frameIndex < this.nextIndex || this.emittedIndices.has(frameIndex) || this.pending.has(frameIndex)) {
      throw new Error(
        `FrameOrderingGate duplicate or stale frameIndex ${frameIndex} (nextExpected=${this.nextIndex}).`
      );
    }

    this.pending.set(frameIndex, item);
    let flushed = 0;

    while (this.pending.has(this.nextIndex)) {
      const ready = this.pending.get(this.nextIndex)!;
      this.pending.delete(this.nextIndex);
      this.emittedIndices.add(this.nextIndex);
      const current = this.nextIndex;
      this.nextIndex += 1;
      flushed += 1;
      this.onInOrderFrame(current, ready);
    }

    return flushed;
  }

  public getNextExpectedIndex(): number {
    return this.nextIndex;
  }

  public getPendingCount(): number {
    return this.pending.size;
  }

  public reset(): void {
    this.nextIndex = 0;
    this.pending.clear();
    this.emittedIndices.clear();
  }
}
