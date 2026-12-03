import { bundleMontageToSelfContainedHtml } from './MontageBundle';
import { buildInstrumentedMontageHtml } from './MontageClockBridge';
import { MontageDescriptor } from './MontageTypes';

const ANIMATED_STYLE_PROPS = [
  'opacity',
  'transform',
  'width',
  'height',
  'top',
  'right',
  'bottom',
  'left',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'backgroundColor',
  'color',
  'borderColor',
  'boxShadow',
  'filter',
  'clipPath',
  'visibility',
  'display',
] as const;

interface IframeMontageWindow extends Window {
  __montageSync?: (timeSeconds: number, durationSeconds: number, playing: boolean) => void;
}

/**
 * Deterministic offscreen HTML/CSS/JS frame rasterizer for single-pass Offline Export.
 * Executes the self-contained montage inside an exact `width x height` hidden iframe
 * driven by our virtual clock bridge, bakes live CSS/Web Animations & <canvas> states,
 * serializes valid XHTML into a taint-free SVG <foreignObject>, and paints to a reusable canvas.
 */
export class MontageRasterizer {
  private hostEl: HTMLDivElement | null = null;
  private iframeEl: HTMLIFrameElement | null = null;
  private outputCanvas: HTMLCanvasElement;
  private outputCtx: CanvasRenderingContext2D;
  private disposed = false;

  private constructor(
    public readonly width: number,
    public readonly height: number,
    public readonly montage: MontageDescriptor,
    hostEl: HTMLDivElement,
    iframeEl: HTMLIFrameElement
  ) {
    this.hostEl = hostEl;
    this.iframeEl = iframeEl;
    this.outputCanvas = document.createElement('canvas');
    this.outputCanvas.width = width;
    this.outputCanvas.height = height;
    const ctx = this.outputCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D context for montage offline rasterizer.');
    }
    this.outputCtx = ctx;
  }

  public static async create(
    montage: MontageDescriptor,
    width: number,
    height: number
  ): Promise<MontageRasterizer> {
    const bundledHtml = await bundleMontageToSelfContainedHtml(montage);
    const instrumentedHtml = buildInstrumentedMontageHtml(bundledHtml);

    const hostEl = document.createElement('div');
    hostEl.setAttribute('aria-hidden', 'true');
    hostEl.style.cssText = [
      'position: fixed',
      'left: -16000px',
      'top: 0px',
      `width: ${width}px`,
      `height: ${height}px`,
      'overflow: hidden',
      'pointer-events: none',
      'opacity: 1',
      'background: transparent',
    ].join(';');

    const iframeEl = document.createElement('iframe');
    iframeEl.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframeEl.setAttribute('title', `Offline Montage Rasterizer: ${montage.name}`);
    iframeEl.style.cssText = `width: ${width}px; height: ${height}px; border: 0; display: block; background: transparent;`;

    hostEl.appendChild(iframeEl);
    document.body.appendChild(hostEl);

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error(`Timed out loading montage "${montage.name}" for export.`));
        }, 12000);
        iframeEl.addEventListener(
          'load',
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
        iframeEl.srcdoc = instrumentedHtml;
      });

      const doc = iframeEl.contentDocument;
      if (doc && 'fonts' in doc) {
        await Promise.race([
          doc.fonts.ready.catch(() => {}),
          new Promise<void>((r) => window.setTimeout(r, 1200)),
        ]);
      }

      return new MontageRasterizer(width, height, montage, hostEl, iframeEl);
    } catch (err) {
      hostEl.remove();
      throw err;
    }
  }

  public async renderFrameToCanvas(
    timeSeconds: number,
    durationSeconds: number
  ): Promise<HTMLCanvasElement> {
    this.outputCtx.clearRect(0, 0, this.width, this.height);
    if (this.disposed || !this.iframeEl) {
      return this.outputCanvas;
    }

    const win = this.iframeEl.contentWindow as IframeMontageWindow | null;
    const doc = this.iframeEl.contentDocument;
    if (!win || !doc || !doc.documentElement) {
      return this.outputCanvas;
    }

    try {
      win.__montageSync?.(timeSeconds, durationSeconds, false);
    } catch {
      // Guard user montage frame exception cleanly
    }

    // Snapshot & freeze animated styles into inline XHTML for deterministic SVG <foreignObject> draw
    const svgMarkup = this.buildSnapshotSvg(doc, win);
    if (!svgMarkup) {
      return this.outputCanvas;
    }

    try {
      const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
      const img = new Image();
      img.width = this.width;
      img.height = this.height;
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          img.onload = null;
          img.onerror = null;
          reject(new Error('SVG foreignObject rasterization timeout'));
        }, 2500);
        img.onload = () => {
          window.clearTimeout(timer);
          resolve();
        };
        img.onerror = (ev) => {
          window.clearTimeout(timer);
          reject(ev);
        };
        img.src = dataUrl;
      });
      this.outputCtx.drawImage(img, 0, 0, this.width, this.height);
    } catch {
      // Fallback safely to blank transparent frame on transient SVG decode failure
    }

    return this.outputCanvas;
  }

  private buildSnapshotSvg(doc: Document, win: Window): string | null {
    const liveRoot = doc.documentElement;
    if (!liveRoot) return null;

    const liveElements = Array.from(liveRoot.querySelectorAll('*'));
    const cloneRoot = liveRoot.cloneNode(true) as HTMLElement;
    const cloneElements = Array.from(cloneRoot.querySelectorAll('*'));

    // Bake live Web Animations / CSS @keyframes computed values directly into cloned elements
    const count = Math.min(liveElements.length, cloneElements.length);
    for (let i = count - 1; i >= 0; i--) {
      const liveEl = liveElements[i];
      const cloneEl = cloneElements[i];

      if (liveEl instanceof HTMLCanvasElement && cloneEl instanceof HTMLElement) {
        try {
          const pngUrl = liveEl.toDataURL('image/png');
          const img = doc.createElement('img');
          img.src = pngUrl;
          img.style.cssText = cloneEl.style.cssText;
          if (!img.style.width) img.style.width = `${liveEl.clientWidth || liveEl.width}px`;
          if (!img.style.height) img.style.height = `${liveEl.clientHeight || liveEl.height}px`;
          img.style.display = win.getComputedStyle(liveEl).display || 'block';
          cloneEl.replaceWith(img);
          continue;
        } catch {
          // Ignore unreadable canvas
        }
      }

      if (cloneEl instanceof HTMLElement && typeof liveEl.getAnimations === 'function') {
        const anims = liveEl.getAnimations();
        if (anims.length > 0) {
          const cs = win.getComputedStyle(liveEl) as unknown as Record<string, string>;
          const cloneStyle = cloneEl.style as unknown as Record<string, string>;
          for (const prop of ANIMATED_STYLE_PROPS) {
            const val = cs[prop];
            if (val !== undefined && val !== '') {
              cloneStyle[prop] = val;
            }
          }
        }
      }
    }

    // Strip scripts, base, and audio tags from static frame snapshot
    const toRemove = cloneRoot.querySelectorAll('script, base, audio');
    toRemove.forEach((node) => node.remove());

    // Add freeze stylesheet so SVG <foreignObject> never restarts animations at t=0
    const head = cloneRoot.querySelector('head') ?? cloneRoot;
    const freezeStyle = doc.createElement('style');
    freezeStyle.textContent =
      'html, body { background: transparent !important; } *, *::before, *::after { animation: none !important; transition: none !important; }';
    head.appendChild(freezeStyle);

    // Ensure root XHTML namespace for XMLSerializer -> <foreignObject>
    if (!cloneRoot.getAttribute('xmlns')) {
      cloneRoot.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    }

    const serializedHtml = new XMLSerializer().serializeToString(cloneRoot);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><foreignObject x="0" y="0" width="100%" height="100%">${serializedHtml}</foreignObject></svg>`;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.iframeEl?.remove();
    this.hostEl?.remove();
    this.iframeEl = null;
    this.hostEl = null;
  }
}
