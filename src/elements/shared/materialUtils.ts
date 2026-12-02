import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createCanvas2D, getCanvas2DContext } from '../../world/canvasUtils';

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

function createFallbackDataTexture(
  r = 128,
  g = 128,
  b = 128,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace
): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1);
  tex.colorSpace = colorSpace;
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
  const canvas = createCanvas2D(512, 160);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    return createFallbackDataTexture(44, 30, 22, THREE.SRGBColorSpace);
  }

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

  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a 1024x256 HiDPI nameplate texture calibrated with mipmaps,
 * LinearFilter magnification, dark backing + thick outline so resident
 * usernames remain sharp and legible from long distances without blur or fog haze.
 */
export function createUsernamePlateTexture(
  labelText: string,
  accentColor = '#38bdf8',
  textColor = '#ffffff'
): THREE.Texture {
  const safeText = String(labelText || '').trim().slice(0, 26);
  const canvas = createCanvas2D(1024, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx || !safeText) {
    return createFallbackDataTexture(15, 23, 42, THREE.SRGBColorSpace);
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const padX = 16;
  const padY = 16;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const radius = 44;

  // High-contrast obsidian slate backing
  ctx.fillStyle = 'rgba(7, 11, 22, 0.94)';
  ctx.beginPath();
  ctx.roundRect(padX, padY, w, h, radius);
  ctx.fill();

  // Crisp outer accent border + subtle inner rim
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(padX + 10, padY + 10, w - 20, h - 20, radius - 8);
  ctx.stroke();

  // Fit font size dynamically so both short and long names stay sharp & unclipped
  let fontSize = 104;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  while (fontSize > 48) {
    ctx.font = `800 ${fontSize}px "Cairo", "Inter", system-ui, -apple-system, sans-serif`;
    if (ctx.measureText(safeText).width <= w - 96) break;
    fontSize -= 6;
  }

  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
  ctx.lineWidth = 10;
  ctx.strokeText(safeText, canvas.width / 2, canvas.height / 2 + 2);

  ctx.fillStyle = textColor;
  ctx.fillText(safeText, canvas.width / 2, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 16;
  texture.needsUpdate = true;
  return texture;
}

export function createStripedAwningTexture(
  primaryColor = '#9a3412',
  secondaryColor = '#fef3c7'
): THREE.Texture {
  const canvas = createCanvas2D(256, 128);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    return createFallbackDataTexture(154, 52, 18, THREE.SRGBColorSpace);
  }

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

  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

let cachedPlasterBumpData: Uint8Array | null = null;

function getPlasterBumpPixelData(): Uint8Array {
  if (cachedPlasterBumpData) return cachedPlasterBumpData;
  const size = 128;
  const totalPixels = size * size;
  const data = new Uint8Array(totalPixels * 4);
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const hash = Math.sin(p * 12.9898 + 78.233) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const v = 115 + Math.floor(frac * 45);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  cachedPlasterBumpData = data;
  return data;
}

export function createPlasterBumpTexture(): THREE.Texture {
  const tex = new THREE.DataTexture(getPlasterBumpPixelData(), 128, 128, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let cachedSoftShadowData: Uint8Array | null = null;

function getSoftShadowPixelData(): Uint8Array {
  if (cachedSoftShadowData) return cachedSoftShadowData;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x + 0.5 - half, y + 0.5 - half) / half;
      let alpha = 0;
      if (dist <= 1) {
        alpha = dist < 0.55 ? 0.48 - (dist / 0.55) * 0.28 : 0.2 * (1 - (dist - 0.55) / 0.45);
      }
      const i = (y * size + x) * 4;
      data[i] = 10;
      data[i + 1] = 15;
      data[i + 2] = 28;
      data[i + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }
  }
  cachedSoftShadowData = data;
  return data;
}

export function createSoftShadowTexture(): THREE.Texture {
  const tex = new THREE.DataTexture(getSoftShadowPixelData(), 128, 128, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const ELEMENT_TEXTURE_KEYS = [
  'map',
  'emissiveMap',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'alphaMap',
] as const;

export function applyElementTextureAnisotropy(root: THREE.Object3D, anisotropy: number): void {
  const clamped = Math.max(1, Math.floor(anisotropy));
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    const matOrList = mesh.material;
    const materials = Array.isArray(matOrList) ? matOrList : matOrList ? [matOrList] : [];
    for (const mat of materials) {
      if (!mat) continue;
      const matRecord = mat as unknown as Record<string, unknown>;
      for (const key of ELEMENT_TEXTURE_KEYS) {
        const tex = matRecord[key];
        if (tex instanceof THREE.Texture && tex.anisotropy < clamped) {
          tex.anisotropy = clamped;
          tex.needsUpdate = true;
        }
      }
    }
  });
}

const _shadowSize = new THREE.Vector3();

export function enableCastReceiveShadows(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const stdMat = mat as THREE.MeshStandardMaterial | undefined;
    const isTransparentGlass = Boolean(stdMat && stdMat.transparent && (stdMat.opacity ?? 1) < 0.85);

    obj.receiveShadow = !isTransparentGlass;
    if (isTransparentGlass) {
      obj.castShadow = false;
      return;
    }

    const geo = obj.geometry;
    if (geo) {
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (geo.boundingBox) {
        geo.boundingBox.getSize(_shadowSize);
        const sx = Math.abs(_shadowSize.x * obj.scale.x);
        const sy = Math.abs(_shadowSize.y * obj.scale.y);
        const sz = Math.abs(_shadowSize.z * obj.scale.z);
        const maxDim = Math.max(sx, sy, sz);

        if (maxDim < 0.22) {
          obj.castShadow = false;
          return;
        }
        if (stdMat && (stdMat.emissiveIntensity ?? 0) >= 0.35 && maxDim < 0.72) {
          obj.castShadow = false;
          return;
        }
        // Flat ground pads / lawns / driveways flush on ground don't cast visible shadows
        const bottomLocalY = obj.position.y + geo.boundingBox.min.y * Math.abs(obj.scale.y);
        if (sy <= 0.28 && Math.max(sx, sz) >= 1.4 && bottomLocalY <= 0.25) {
          obj.castShadow = false;
          return;
        }
      }
    }

    obj.castShadow = true;
  });
}

export interface MergeStaticMeshesOptions {
  tracker?: ElementResourceTracker;
  skipObjects?: ReadonlySet<THREE.Object3D>;
}

const _rootWorldInv = new THREE.Matrix4();
const _relMatrix = new THREE.Matrix4();

function flipGeometryTriangles(geo: THREE.BufferGeometry): void {
  const index = geo.index;
  if (index) {
    const arr = index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    index.needsUpdate = true;
  } else {
    const pos = geo.getAttribute('position');
    if (pos) {
      const count = pos.count;
      for (const attrName of Object.keys(geo.attributes)) {
        const attr = geo.getAttribute(attrName);
        if (!attr) continue;
        const itemSize = attr.itemSize;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < count; i += 3) {
          const i1 = (i + 1) * itemSize;
          const i2 = (i + 2) * itemSize;
          for (let k = 0; k < itemSize; k++) {
            const tmp = arr[i1 + k];
            arr[i1 + k] = arr[i2 + k];
            arr[i2 + k] = tmp;
          }
        }
        attr.needsUpdate = true;
      }
    }
  }
}

/**
 * Merges static leaf Meshes under `root` grouped by material + shadow state + renderOrder,
 * drastically reducing WebGL draw calls without altering appearance or animations.
 * Safe in Web Workers (uses pure BufferGeometryUtils with zero DOM dependencies).
 */
export function mergeStaticMeshesByMaterial(
  root: THREE.Object3D,
  options?: MergeStaticMeshesOptions
): number {
  const skipObjects = options?.skipObjects;
  const tracker = options?.tracker;

  root.updateMatrixWorld(true);
  _rootWorldInv.copy(root.matrixWorld).invert();

  const staticMeshes: THREE.Mesh[] = [];
  const collect = (node: THREE.Object3D) => {
    if (node !== root && skipObjects?.has(node)) return;
    if (
      node instanceof THREE.Mesh &&
      !(node instanceof THREE.InstancedMesh) &&
      node.visible &&
      node.geometry &&
      !Array.isArray(node.material)
    ) {
      staticMeshes.push(node);
    }
    const children = node.children;
    for (let i = 0; i < children.length; i++) {
      collect(children[i]);
    }
  };
  collect(root);

  const batches = new Map<string, { material: THREE.Material; meshes: THREE.Mesh[] }>();
  for (let i = 0; i < staticMeshes.length; i++) {
    const mesh = staticMeshes[i];
    const mat = mesh.material as THREE.Material;
    const key = `${mat.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}|${mesh.renderOrder}`;
    let batch = batches.get(key);
    if (!batch) {
      batch = { material: mat, meshes: [] };
      batches.set(key, batch);
    }
    batch.meshes.push(mesh);
  }

  const supersededGeos = new Set<THREE.BufferGeometry>();
  let mergedBatchCount = 0;

  for (const batch of batches.values()) {
    if (batch.meshes.length < 2) continue;

    let hasIndexed = false;
    let hasNonIndexed = false;
    let someHasUv = false;
    let allHaveColor = true;

    for (const mesh of batch.meshes) {
      const geo = mesh.geometry;
      if (geo.index) hasIndexed = true;
      else hasNonIndexed = true;
      if (geo.getAttribute('uv')) someHasUv = true;
      if (!geo.getAttribute('color')) allHaveColor = false;
    }

    const convertToNonIndexed = hasIndexed && hasNonIndexed;
    const preparedGeos: THREE.BufferGeometry[] = [];
    let batchValid = true;

    for (const mesh of batch.meshes) {
      const srcGeo = mesh.geometry;
      let clone = convertToNonIndexed && srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();

      _relMatrix.multiplyMatrices(_rootWorldInv, mesh.matrixWorld);
      clone.applyMatrix4(_relMatrix);
      if (_relMatrix.determinant() < 0) {
        flipGeometryTriangles(clone);
      }

      if (!clone.getAttribute('normal')) {
        clone.computeVertexNormals();
      }

      const posAttr = clone.getAttribute('position');
      if (!posAttr || posAttr.count === 0) {
        clone.dispose();
        batchValid = false;
        break;
      }

      if (someHasUv && !clone.getAttribute('uv')) {
        clone.setAttribute(
          'uv',
          new THREE.Float32BufferAttribute(new Float32Array(posAttr.count * 2), 2)
        );
      }

      for (const attrName of Object.keys(clone.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (attrName === 'uv' && someHasUv) continue;
        if (attrName === 'color' && allHaveColor) continue;
        clone.deleteAttribute(attrName);
      }

      preparedGeos.push(clone);
    }

    if (!batchValid || preparedGeos.length < 2) {
      for (const g of preparedGeos) g.dispose();
      continue;
    }

    const mergedGeo = mergeGeometries(preparedGeos, false);
    for (const g of preparedGeos) g.dispose();

    if (!mergedGeo) continue;

    mergedGeo.computeBoundingBox();
    mergedGeo.computeBoundingSphere();

    const sample = batch.meshes[0];
    const mergedMesh = new THREE.Mesh(mergedGeo, batch.material);
    mergedMesh.castShadow = sample.castShadow;
    mergedMesh.receiveShadow = sample.receiveShadow;
    mergedMesh.renderOrder = sample.renderOrder;
    mergedMesh.matrixAutoUpdate = false;
    mergedMesh.updateMatrix();
    if (sample.userData?.elementId) {
      mergedMesh.userData.elementId = sample.userData.elementId;
    }
    tracker?.trackGeo(mergedGeo);

    for (const mesh of batch.meshes) {
      supersededGeos.add(mesh.geometry);
      mesh.parent?.remove(mesh);
    }

    root.add(mergedMesh);
    mergedBatchCount += 1;
  }

  if (supersededGeos.size > 0) {
    const stillUsed = new Set<THREE.BufferGeometry>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        stillUsed.add(obj.geometry);
      }
    });
    for (const geo of supersededGeos) {
      if (!isSharedResource(geo) && !stillUsed.has(geo)) {
        geo.dispose();
      }
    }
  }

  return mergedBatchCount;
}

export function countObjectMeshAndTriangleStats(root: THREE.Object3D): {
  meshCount: number;
  triangleEstimate: number;
} {
  let meshCount = 0;
  let triangleEstimate = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
      const geo = obj.geometry;
      if (geo) {
        const count = obj instanceof THREE.InstancedMesh ? obj.count : 1;
        const triPerMesh = geo.index
          ? Math.floor(geo.index.count / 3)
          : Math.floor((geo.getAttribute('position')?.count ?? 0) / 3);
        triangleEstimate += triPerMesh * count;
      }
    }
  });
  return { meshCount, triangleEstimate };
}
