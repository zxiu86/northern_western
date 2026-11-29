interface WorkerScope {
  onmessage: ((ev: MessageEvent<FrameProcessRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerScope;

export interface FrameProcessRequest {
  type: 'process' | 'dispose';
  frameIndex: number;
  timestampSeconds: number;
  width: number;
  height: number;
  flipY: boolean;
  buffer?: ArrayBuffer;
}

let rowScratch: Uint32Array | null = null;

function flipRgbaBufferInPlace(buffer: ArrayBuffer, width: number, height: number): void {
  const pixels = new Uint32Array(buffer, 0, width * height);
  if (!rowScratch || rowScratch.length !== width) {
    rowScratch = new Uint32Array(width);
  }
  const halfH = height >> 1;
  for (let y = 0; y < halfH; y++) {
    const topOffset = y * width;
    const botOffset = (height - 1 - y) * width;
    rowScratch.set(pixels.subarray(topOffset, topOffset + width));
    pixels.copyWithin(topOffset, botOffset, botOffset + width);
    pixels.set(rowScratch, botOffset);
  }
}

workerSelf.onmessage = (ev: MessageEvent<FrameProcessRequest>) => {
  const msg = ev.data;
  if (msg.type === 'dispose') {
    rowScratch = null;
    return;
  }

  const buffer = msg.buffer;
  if (!buffer) {
    workerSelf.postMessage({
      type: 'error',
      workerName: 'FrameProcessorWorker',
      frameIndex: msg.frameIndex,
      timestampSeconds: msg.timestampSeconds,
      message: 'Missing pixel ArrayBuffer in FrameProcessorWorker.',
    });
    return;
  }

  try {
    const t0 = performance.now();
    if (msg.flipY) {
      flipRgbaBufferInPlace(buffer, msg.width, msg.height);
    }
    const processingMs = performance.now() - t0;

    workerSelf.postMessage(
      {
        type: 'processed',
        frameIndex: msg.frameIndex,
        timestampSeconds: msg.timestampSeconds,
        processingMs,
        buffer,
      },
      [buffer]
    );
  } catch (err) {
    workerSelf.postMessage({
      type: 'error',
      workerName: 'FrameProcessorWorker',
      frameIndex: msg.frameIndex,
      timestampSeconds: msg.timestampSeconds,
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
  }
};
