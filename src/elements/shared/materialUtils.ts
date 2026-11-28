import * as THREE from 'three';

const SHARED_FLAG = '__twinBankSharedResource';

/**
 * Marks a Three.js geometry, material, or texture as shared across elements
 * so individual element disposal never frees resources still used elsewhere.
 */
export function markSharedResource<T extends object>(resource: T): T {
  (resource as Record<string, unknown>)[SHARED_FLAG] = true;
  return resource;
}

export function isSharedResource(resource: unknown): boolean {
  return Boolean(resource && typeof resource === 'object' && (resource as Record<string, unknown>)[SHARED_FLAG]);
}

/**
 * Tracks Geometries, Materials, Textures, timers, listeners, and custom cleanup
 * callbacks owned by a single Element instance so `dispose()` cleanly releases
 * every owned resource without touching shared world assets.
 */
export class ElementResourceTracker {
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();
  private readonly cleanups = new Set<() => void>();
  private disposed = false;

  public isDisposed(): boolean {
    return this.disposed;
  }

  public trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.add(geo);
    return geo;
  }

  public trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.add(mat);
    return mat;
  }

  public trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.add(tex);
    return tex;
  }

  public trackCleanup(fn: () => void): () => void {
    this.cleanups.add(fn);
    return fn;
  }

  public trackInterval(timerId: ReturnType<typeof setInterval>): ReturnType<typeof setInterval> {
    this.cleanups.add(() => clearInterval(timerId));
    return timerId;
  }

  public trackTimeout(timerId: ReturnType<typeof setTimeout>): ReturnType<typeof setTimeout> {
    this.cleanups.add(() => clearTimeout(timerId));
    return timerId;
  }

  public trackListener(
    target: EventTarget,
    event: string,
    handler: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void {
    target.addEventListener(event, handler, options);
    this.cleanups.add(() => target.removeEventListener(event, handler, options));
  }

  public disposeAll(): void {
    this.disposed = true;

    for (const cleanup of this.cleanups) {
      try {
        cleanup();
      } catch {
        // Continue releasing remaining resources
      }
    }
    this.cleanups.clear();

    for (const geo of this.geometries) {
      if (!isSharedResource(geo)) {
        geo.dispose();
      }
    }
    for (const mat of this.materials) {
      if (!isSharedResource(mat)) {
        mat.dispose();
      }
    }
    for (const tex of this.textures) {
      if (!isSharedResource(tex)) {
        tex.dispose();
      }
    }
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
  }
}

/**
 * Fallback ownership-aware disposal for simple elements that build a THREE.Object3D
 * without explicitly registering every mesh with ElementResourceTracker.
 */
export function disposeObject3DResources(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !isSharedResource(mesh.geometry)) {
      mesh.geometry.dispose();
    }
    const matOrList = mesh.material;
    const materials = Array.isArray(matOrList) ? matOrList : matOrList ? [matOrList] : [];
    for (const mat of materials) {
      if (!mat || isSharedResource(mat)) continue;
      for (const value of Object.values(mat)) {
        if (value instanceof THREE.Texture && !isSharedResource(value)) {
          value.dispose();
        }
      }
      mat.dispose();
    }
  });
  root.clear();
}

function createFallbackDataTexture(r = 128, g = 128, b = 128): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1);
  tex.needsUpdate = true;
  return tex;
}

export function createSignTexture(
  title: string,
  subtitle: string,
  bgColor = '#2c1e16',
  textColor = '#f8e6c8',
  accentColor = '#d97706'
): THREE.Texture {
  if (typeof document === 'undefined') {
    return createFallbackDataTexture(44, 30, 22);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

    ctx.fillStyle = textColor;
    ctx.font = 'bold 48px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.slice(0, 18), canvas.width / 2, subtitle ? 64 : 80);

    if (subtitle) {
      ctx.fillStyle = accentColor;
      ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(subtitle.slice(0, 26), canvas.width / 2, 114);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createStripedAwningTexture(
  primaryColor = '#9a3412',
  secondaryColor = '#fef3c7'
): THREE.Texture {
  if (typeof document === 'undefined') {
    return createFallbackDataTexture(154, 52, 18);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const stripeCount = 8;
    const stripeW = canvas.width / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      ctx.fillStyle = i % 2 === 0 ? primaryColor : secondaryColor;
      ctx.fillRect(i * stripeW, 0, stripeW, canvas.height);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, canvas.height - 14, canvas.width, 14);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function createPlasterBumpTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    return createFallbackDataTexture(140, 140, 140);
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 115 + Math.floor(Math.random() * 45);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

export function enableCastReceiveShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
}
