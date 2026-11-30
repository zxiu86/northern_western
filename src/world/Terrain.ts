import * as THREE from 'three';
import {
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../data/worldConfig';
import { TerrainConfig } from '../config/WorldConfigTypes';
import { Core } from '../kernel/Core';
import { createCanvas2D, getCanvas2DContext } from './canvasUtils';

/**
 * Generates a 100% seamlessly tileable meadow grass texture using periodic
 * trigonometric harmonics + deterministic pixel turf grain (zero edge seams).
 */
function createGrassAlbedoTexture(maxAnisotropy: number): THREE.Texture {
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([216, 216, 212, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const tau = Math.PI * 2;
    for (let y = 0; y < size; y++) {
      const v = (y / size) * tau;
      for (let x = 0; x < size; x++) {
        const u = (x / size) * tau;
        // Periodic multi-scale botanical variation (wraps cleanly across 0..2pi)
        const patch =
          Math.sin(u * 2 + Math.cos(v * 2) * 0.8) * 5 +
          Math.cos(u * 3 - v * 2) * 4 +
          Math.sin(u * 5 + v * 5) * 2.5;
        const hash = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
        const grain = (hash - 0.5) * 14;

        const baseLum = Math.max(175, Math.min(242, Math.round(216 + patch + grain * 0.85)));

        const idx = (y * size + x) * 4;
        img.data[idx] = baseLum;
        img.data[idx + 1] = baseLum;
        img.data[idx + 2] = Math.max(170, baseLum - 4);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 54);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createGroundMicroTexture(maxAnisotropy: number): THREE.Texture {
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  if (ctx) {
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const p = i / 4;
      const n = 112 + Math.floor((((Math.sin(p * 12.9898) * 43758.5453) % 1 + 1) % 1) * 44);
      img.data[i] = n;
      img.data[i + 1] = n;
      img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(120, 100);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export type TerrainAppearanceConfig = Pick<
  TerrainConfig,
  'grassBaseColor' | 'hillTintColor' | 'bankTintColor' | 'terrainRoughness'
>;

export interface TerrainBuildResult {
  group: THREE.Group;
  applyConfig: (config: TerrainAppearanceConfig) => void;
  dispose: () => void;
}

// Zone codes for O(1) in-place recoloring without rebuilding PlaneGeometry
const ZONE_SILT = 0;
const ZONE_BANK_NORTH = 1;
const ZONE_BANK_SOUTH = 2;
const ZONE_HILL = 3;
const ZONE_NORTH = 4;
const ZONE_SOUTH = 5;

export function createTerrain(maxAnisotropy: number): TerrainBuildResult {
  const group = new THREE.Group();
  group.name = 'world-terrain';

  const segX = 116;
  const segZ = 96;
  const geo = new THREE.PlaneGeometry(
    WORLD_DIMENSIONS.terrainWidth,
    WORLD_DIMENSIONS.terrainDepth,
    segX,
    segZ
  );
  geo.rotateX(-Math.PI / 2);

  const halfW = WORLD_DIMENSIONS.terrainWidth * 0.5;
  const halfD = WORLD_DIMENSIONS.terrainDepth * 0.5;
  const pos = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const zoneCodes = new Uint8Array(count);
  const weightA = new Float32Array(count); // bankT / hillT / macroWave
  const weightB = new Float32Array(count); // detailWave

  for (let i = 0; i < count; i++) {
    const rawX = pos.getX(i);
    const rawZ = pos.getZ(i);
    // Smoothly warp grid so vertices concentrate along winding river valley & central towns
    const sx = rawX / halfW;
    const sz = rawZ / halfD;
    const x = halfW * (0.72 * sx + 0.28 * sx * sx * sx);
    const z = halfD * (0.45 * sz + 0.55 * sz * sz * sz);
    pos.setX(i, x);
    pos.setZ(i, z);

    // Keep UVs strictly proportional to world XZ so grass albedo & bump never stretch
    uvAttr.setXY(i, (x + halfW) / WORLD_DIMENSIONS.terrainWidth, 1 - (z + halfD) / WORLD_DIMENSIONS.terrainDepth);

    const y = Core.geography.getGroundHeightAt(x, z);
    pos.setY(i, y);

    const riverZ = getRiverCenterZ(x);
    const dz = z - riverZ;
    const absDz = Math.abs(dz);
    const riverHalfW = getRiverHalfWidth(x);
    const bankHalfW = getRiverBankHalfWidth(x);

    const macroWave = 0.5 + 0.5 * Math.sin(x * 0.009 + Math.cos(z * 0.011) * 1.4);
    const detailWave = 0.5 + 0.5 * Math.cos(x * 0.023 - z * 0.021);
    weightB[i] = detailWave;

    if (absDz < riverHalfW) {
      zoneCodes[i] = ZONE_SILT;
      weightA[i] = 0;
    } else if (absDz < bankHalfW) {
      zoneCodes[i] = dz < 0 ? ZONE_BANK_NORTH : ZONE_BANK_SOUTH;
      weightA[i] = Math.min(1, Math.max(0, (absDz - riverHalfW) / (bankHalfW - riverHalfW)));
    } else if (y > 4.2) {
      zoneCodes[i] = ZONE_HILL;
      weightA[i] = Math.min(1, (y - 4.2) / 14);
    } else {
      zoneCodes[i] = dz < 0 ? ZONE_NORTH : ZONE_SOUTH;
      weightA[i] = macroWave;
    }
  }

  const colorAttr = new THREE.BufferAttribute(colors, 3);
  geo.setAttribute('color', colorAttr);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  const albedoTex = createGrassAlbedoTexture(maxAnisotropy);
  const bumpTex = createGroundMicroTexture(maxAnisotropy);

  const terrainMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: albedoTex,
    vertexColors: true,
    roughness: 0.97,
    metalness: 0.0,
    envMapIntensity: 0.16,
    bumpMap: bumpTex,
    bumpScale: 0.12,
  });

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  // Reusable colors for in-place recoloring
  const c = new THREE.Color();
  const cRiverSilt = new THREE.Color('#2d4b48');
  const cBankMoss = new THREE.Color('#4a6645');
  const cNorthGrass = new THREE.Color('#517a49');
  const cNorthMeadow = new THREE.Color('#648d56');
  const cSouthGrass = new THREE.Color('#56834b');
  const cSouthMeadow = new THREE.Color('#699557');
  const cForestHill = new THREE.Color('#3e633a');
  const cRidgeSlope = new THREE.Color('#4c7146');
  const cGrassBase = new THREE.Color();

  let lastSig = '';

  const applyConfig = (cfg: TerrainAppearanceConfig) => {
    terrainMat.roughness = cfg.terrainRoughness;
    const sig = `${cfg.grassBaseColor}|${cfg.hillTintColor}|${cfg.bankTintColor}`;
    if (sig === lastSig) return;
    lastSig = sig;

    cGrassBase.set(cfg.grassBaseColor);
    cNorthGrass.copy(cGrassBase).offsetHSL(-0.008, 0.0, -0.015);
    cNorthMeadow.copy(cGrassBase).offsetHSL(-0.004, 0.02, 0.055);
    cSouthGrass.copy(cGrassBase).offsetHSL(0.008, 0.01, 0.012);
    cSouthMeadow.copy(cGrassBase).offsetHSL(0.01, 0.03, 0.075);

    cForestHill.set(cfg.hillTintColor);
    cRidgeSlope.copy(cForestHill).lerp(cGrassBase, 0.36);
    cBankMoss.set(cfg.bankTintColor);

    const arr = colorAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const zc = zoneCodes[i];
      const wA = weightA[i];
      const wB = weightB[i];

      if (zc === ZONE_SILT) {
        c.copy(cRiverSilt);
      } else if (zc === ZONE_BANK_NORTH) {
        c.copy(cBankMoss).lerp(cNorthGrass, wA * 0.72);
      } else if (zc === ZONE_BANK_SOUTH) {
        c.copy(cBankMoss).lerp(cSouthGrass, wA * 0.72);
      } else if (zc === ZONE_HILL) {
        c.copy(cRidgeSlope).lerp(cForestHill, wA * 0.78 + wB * 0.18);
      } else if (zc === ZONE_NORTH) {
        c.copy(cNorthGrass).lerp(cNorthMeadow, wA * 0.65 + wB * 0.25);
        c.offsetHSL((wB - 0.5) * 0.02, -0.02, (wA - 0.5) * 0.04);
      } else {
        c.copy(cSouthGrass).lerp(cSouthMeadow, wA * 0.65 + wB * 0.25);
        c.offsetHSL((wA - 0.5) * 0.02, -0.01, (wB - 0.5) * 0.04);
      }

      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    colorAttr.needsUpdate = true;
  };

  // Seed default vertex colors immediately
  applyConfig({
    grassBaseColor: '#547f4a',
    hillTintColor: '#3e633a',
    bankTintColor: '#4a6645',
    terrainRoughness: 0.97,
  });

  // Perimeter instanced mossy granite boulders along outer green foothills
  const rockGeo = new THREE.DodecahedronGeometry(3.4, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.2,
  });
  const rockCount = 96;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2;
    const radiusX = 875 + (i % 5) * 48;
    const radiusZ = 695 + (i % 4) * 42;
    const rx = Math.cos(angle) * radiusX;
    let rz = Math.sin(angle) * radiusZ;

    const riverZ = getRiverCenterZ(rx);
    const minClear = getRiverBankHalfWidth(rx) + 30;
    if (Math.abs(rz - riverZ) < minClear) {
      rz = riverZ + (rz >= riverZ ? minClear : -minClear);
    }

    const ry = Core.geography.getGroundHeightAt(rx, rz);
    dummy.position.set(rx, ry + 0.55, rz);
    dummy.rotation.set(i * 0.31, i * 0.77, 0);
    const s = 0.8 + (i % 4) * 0.42;
    dummy.scale.set(s * 1.55, s * 0.82, s * 1.2);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);

    tint.set(i % 2 === 0 ? '#626d61' : '#526052').offsetHSL(0, 0, ((i % 3) - 1) * 0.04);
    rocks.setColorAt(i, tint);
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  rocks.receiveShadow = true;
  rocks.castShadow = true;
  rocks.matrixAutoUpdate = false;
  rocks.updateMatrix();
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  group.add(rocks);

  return {
    group,
    applyConfig,
    dispose: () => {
      geo.dispose();
      terrainMat.dispose();
      albedoTex.dispose();
      bumpTex.dispose();
      rockGeo.dispose();
      rockMat.dispose();
    },
  };
}
