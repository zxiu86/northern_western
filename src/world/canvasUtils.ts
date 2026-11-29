export type Canvas2DSurface = HTMLCanvasElement | OffscreenCanvas;

export function createCanvas2D(width: number, height: number): Canvas2DSurface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

export function getCanvas2DContext(
  canvas: Canvas2DSurface | null
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (!canvas) return null;
  return canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
}
