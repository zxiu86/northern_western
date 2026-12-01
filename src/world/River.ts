import * as THREE from 'three';
import {
  WORLD_DIMENSIONS,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../data/worldConfig';

import { AtmosphereConfig } from '../config/WorldConfigTypes';
import { createCanvas2D, getCanvas2DContext } from './canvasUtils';

export type RiverAppearanceConfig = Pick<
  AtmosphereConfig,
  'waterColor' | 'waterOpacity' | 'waterRoughness'
>;

export interface RiverBuildResult {
  group: THREE.Group;
  applyConfig: (config: RiverAppearanceConfig) => void;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
}

let cachedWaterRippleData: Uint8Array | null = null;
let cachedStoneEsplanadeData: Uint8Array | null = null;

function getWaterRippleData(): Uint8Array {
  if (cachedWaterRippleData) return cachedWaterRippleData;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const wave =
        Math.sin(u * 4 + Math.cos(v * 3) * 1.5) * 0.35 +
        Math.cos(v * 6 - Math.sin(u * 2) * 1.2) * 0.3 +
        Math.sin((u + v) * 8) * 0.15;
      const val = Math.max(0, Math.min(255, Math.round(128 + wave * 64)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  cachedWaterRippleData = data;
  return data;
}

function createWaterRippleTexture(): THREE.Texture {
  const tex = new THREE.DataTexture(getWaterRippleData(), 256, 256, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 4);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function getStoneEsplanadeData(): Uint8Array {
  if (cachedStoneEsplanadeData) return cachedStoneEsplanadeData;
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (ctx) {
    ctx.fillStyle = '#7b837a';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(54, 62, 56, 0.35)';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    for (let x = 0; x < size; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    for (let i = 0; i < 900; i++) {
      const px = ((Math.sin(i * 19.7) * 43758.5) % 1 + 1) % 1 * size;
      const py = ((Math.sin(i * 53.1) * 19823.3) % 1 + 1) % 1 * size;
      const v = 104 + (i % 34);
      ctx.fillStyle = `rgb(${v},${v + 5},${v + 2})`;
      ctx.fillRect(px, py, 2, 2);
    }
    const img = ctx.getImageData(0, 0, size, size);
    cachedStoneEsplanadeData = new Uint8Array(img.data.buffer.slice(0));
    return cachedStoneEsplanadeData;
  }
  const fallback = new Uint8Array(size * size * 4);
  for (let i = 0; i < fallback.length; i += 4) {
    fallback[i] = 123;
    fallback[i + 1] = 131;
    fallback[i + 2] = 122;
    fallback[i + 3] = 255;
  }
  cachedStoneEsplanadeData = fallback;
  return fallback;
}

function createStoneEsplanadeTexture(maxAnisotropy: number): THREE.Texture {
  const tex = new THREE.DataTexture(getStoneEsplanadeData(), 256, 256, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(90, 2);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildCurvedWaterGeometry(
  minX: number,
  maxX: number,
  lengthSegs: number,
  crossSegs: number
): THREE.BufferGeometry {
  const cols = lengthSegs + 1;
  const rows = crossSegs + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const u = i / lengthSegs;
    const x = minX + u * (maxX - minX);
    const cz = getRiverCenterZ(x);
    const hw = getRiverHalfWidth(x) + 2.5;

    for (let j = 0; j <= crossSegs; j++) {
      const v = j / crossSegs;
      const z = cz + (v * 2 - 1) * hw;
      const idx = i * rows + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = 0;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = u * 24;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < crossSegs; j++) {
      const a = i * rows + j;
      const b = (i + 1) * rows + j;
      const c = (i + 1) * rows + (j + 1);
      const d = i * rows + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildEmbankmentStripGeometry(
  minX: number,
  maxX: number,
  lengthSegs: number,
  side: -1 | 1,
  innerOffset: number,
  outerOffset: number,
  bottomY: number,
  topY: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const u = i / lengthSegs;
    const x = minX + u * (maxX - minX);
    const cz = getRiverCenterZ(x);
    const hw = getRiverHalfWidth(x);
    const zInner = cz + side * (hw + innerOffset);
    const zOuter = cz + side * (hw + outerOffset);

    positions.push(
      x, bottomY, zInner,
      x, topY, zInner,
      x, topY, zOuter,
      x, bottomY, zOuter
    );
    uvs.push(u, 0, u, 0.35, u, 0.85, u, 1);
  }

  for (let i = 0; i < lengthSegs; i++) {
    const base = i * 4;
    const next = (i + 1) * 4;
    for (let f = 0; f < 3; f++) {
      const a = base + f;
      const b = base + f + 1;
      const c = next + f;
      const d = next + f + 1;
      if (side === 1) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createRiver(
  maxAnisotropy = 4,
  options?: { lightweightWater?: boolean }
): RiverBuildResult {
  const group = new THREE.Group();
  group.name = 'world-river';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  // 1. Winding curved river surface with natural ripple normal variation & subdued outdoor sky reflection
  const halfSpanX = WORLD_DIMENSIONS.terrainWidth / 2;
  const waterGeo = buildCurvedWaterGeometry(-halfSpanX, halfSpanX, 96, 4);
  geos.push(waterGeo);

  const rippleTex = createWaterRippleTexture();
  rippleTex.anisotropy = maxAnisotropy;
  texs.push(rippleTex);

  const timeUniform = { value: 0 };
  const waterMat = options?.lightweightWater
    ? new THREE.MeshStandardMaterial({
        color: '#175b6f',
        roughness: 0.4,
        metalness: 0.04,
        envMapIntensity: 0.32,
        bumpMap: rippleTex,
        bumpScale: 0.08,
        transparent: true,
        opacity: 0.91,
      })
    : new THREE.MeshPhysicalMaterial({
        color: '#175b6f',
        roughness: 0.4,
        metalness: 0.04,
        clearcoat: 0.08,
        clearcoatRoughness: 0.55,
        envMapIntensity: 0.32,
        bumpMap: rippleTex,
        bumpScale: 0.08,
        transparent: true,
        opacity: 0.91,
      });

  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(transformed.x * 0.07 + uTime * 1.25) * 0.065 + cos(transformed.z * 0.16 + uTime * 1.55) * 0.045;`
      );
  };
  mats.push(waterMat);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WORLD_DIMENSIONS.waterSurfaceY;
  waterMesh.receiveShadow = true;
  waterMesh.matrixAutoUpdate = false;
  waterMesh.updateMatrix();
  group.add(waterMesh);

  // 2. Curved North & South Wet Mossy Stone Retaining Walls + Grey-Green Stone Esplanade Curbs
  const esplanadeTex = createStoneEsplanadeTexture(maxAnisotropy);
  texs.push(esplanadeTex);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#576158',
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.25,
    side: THREE.DoubleSide,
  });
  const walkwayMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: esplanadeTex,
    roughness: 0.86,
    metalness: 0.02,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  mats.push(stoneMat, walkwayMat);

  const playableHalfX = WORLD_DIMENSIONS.playableHalfWidth + 60;
  for (const side of [-1, 1] as const) {
    const wallGeo = buildEmbankmentStripGeometry(-playableHalfX, playableHalfX, 76, side, 0.2, 2.4, -1.8, 0.98);
    const walkGeo = buildEmbankmentStripGeometry(-playableHalfX, playableHalfX, 76, side, 2.2, 7.6, 0.2, 1.06);
    geos.push(wallGeo, walkGeo);

    const wall = new THREE.Mesh(wallGeo, stoneMat);
    wall.receiveShadow = true;
    wall.castShadow = false;
    wall.matrixAutoUpdate = false;
    wall.updateMatrix();

    const promenade = new THREE.Mesh(walkGeo, walkwayMat);
    promenade.receiveShadow = true;
    promenade.matrixAutoUpdate = false;
    promenade.updateMatrix();
    group.add(wall, promenade);
  }

  // 3. Harbor Pier & Moored Boats on South Port quay (X = -615, clear of West Bridge at X = -460)
  const pierX = -615;
  const pierWaterZ = getRiverCenterZ(pierX) + getRiverHalfWidth(pierX) - 1.5;

  const woodMat = new THREE.MeshStandardMaterial({ color: '#614128', roughness: 0.78 });
  const hullMat = new THREE.MeshStandardMaterial({ color: '#7f3528', roughness: 0.68 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#ece7dd', roughness: 0.8 });
  mats.push(woodMat, hullMat, sailMat);

  const pierGeo = new THREE.BoxGeometry(14, 0.3, 7);
  const pilingGeo = new THREE.CylinderGeometry(0.24, 0.28, 2.8, 7);
  geos.push(pierGeo, pilingGeo);

  const pier = new THREE.Mesh(pierGeo, woodMat);
  pier.position.set(pierX, 0.55, pierWaterZ + 2.2);
  pier.castShadow = true;
  pier.receiveShadow = true;
  pier.matrixAutoUpdate = false;
  pier.updateMatrix();
  group.add(pier);

  const pilingInst = new THREE.InstancedMesh(pilingGeo, woodMat, 6);
  const pilingDummy = new THREE.Object3D();
  let pIdx = 0;
  for (const px of [pierX - 5.5, pierX, pierX + 5.5]) {
    for (const pz of [pierWaterZ - 0.5, pierWaterZ + 4.5]) {
      pilingDummy.position.set(px, -0.45, pz);
      pilingDummy.updateMatrix();
      pilingInst.setMatrixAt(pIdx++, pilingDummy.matrix);
    }
  }
  pilingInst.instanceMatrix.needsUpdate = true;
  pilingInst.computeBoundingSphere();
  pilingInst.matrixAutoUpdate = false;
  pilingInst.updateMatrix();
  group.add(pilingInst);

  const boats: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  const hullGeo = new THREE.BoxGeometry(4.6, 0.85, 1.8);
  const mastGeo = new THREE.CylinderGeometry(0.06, 0.08, 3.6, 6);
  const cabinGeo = new THREE.BoxGeometry(1.7, 0.75, 1.3);
  geos.push(hullGeo, mastGeo, cabinGeo);

  const boatOffsets = [
    { x: pierX - 11, z: pierWaterZ - 5.5, phase: 0 },
    { x: pierX + 12, z: pierWaterZ - 6.2, phase: 1.9 },
    { x: -165, z: getRiverCenterZ(-165) + getRiverHalfWidth(-165) - 9.5, phase: 3.1 },
  ];

  for (const bc of boatOffsets) {
    const bGroup = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.castShadow = true;
    const cabin = new THREE.Mesh(cabinGeo, sailMat);
    cabin.position.set(-0.5, 0.65, 0);
    const mast = new THREE.Mesh(mastGeo, woodMat);
    mast.position.set(0.9, 1.8, 0);
    bGroup.add(hull, cabin, mast);
    const baseY = WORLD_DIMENSIONS.waterSurfaceY + 0.12;
    bGroup.position.set(bc.x, baseY, bc.z);
    group.add(bGroup);
    boats.push({ group: bGroup, baseY, phase: bc.phase });
  }

  const baseWaterColor = new THREE.Color('#175b6f');
  let lastNightFactor = -1;
  let waterColorDirty = true;

  const applyConfig = (cfg: RiverAppearanceConfig) => {
    baseWaterColor.set(cfg.waterColor);
    waterMat.opacity = cfg.waterOpacity;
    waterMat.roughness = cfg.waterRoughness;
    waterColorDirty = true;
  };

  return {
    group,
    applyConfig,
    update: (elapsedSeconds: number, nightFactor: number) => {
      timeUniform.value = elapsedSeconds;
      rippleTex.offset.x = (elapsedSeconds * 0.025) % 1;
      if (waterColorDirty || Math.abs(nightFactor - lastNightFactor) > 0.0005) {
        lastNightFactor = nightFactor;
        waterColorDirty = false;
        waterMat.color.setRGB(
          baseWaterColor.r * (1 - nightFactor * 0.45),
          baseWaterColor.g * (1 - nightFactor * 0.35),
          baseWaterColor.b * (1 - nightFactor * 0.18)
        );
      }
      for (const b of boats) {
        b.group.position.y = b.baseY + Math.sin(elapsedSeconds * 1.5 + b.phase) * 0.09;
        b.group.rotation.z = Math.sin(elapsedSeconds * 1.1 + b.phase) * 0.04;
      }
    },
    dispose: () => {
      texs.forEach((t) => t.dispose());
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
