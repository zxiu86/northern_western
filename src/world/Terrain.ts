import * as THREE from 'three';
import {
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../data/worldConfig';
import { WORLD_PALETTE } from '../config/WorldPalette';
import { TerrainConfig } from '../config/WorldConfigTypes';
import { Core } from '../kernel/Core';

let cachedGrassAlbedoData: Uint8Array | null = null;
let cachedGroundMicroData: Uint8Array | null = null;

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function getGrassAlbedoData(): Uint8Array {
  if (cachedGrassAlbedoData) return cachedGrassAlbedoData;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const tau = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * tau;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * tau;
      const patch =
        Math.sin(u * 2 + Math.cos(v * 2) * 0.8) * 4 +
        Math.cos(u * 3 - v * 2) * 3.5 +
        Math.sin(u * 5 + v * 5) * 2.0;
      const hash = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      const grain = (hash - 0.5) * 12;
      const baseLum = Math.max(182, Math.min(240, Math.round(218 + patch + grain * 0.8)));

      const idx = (y * size + x) * 4;
      data[idx] = baseLum;
      data[idx + 1] = baseLum;
      data[idx + 2] = Math.max(176, baseLum - 3);
      data[idx + 3] = 255;
    }
  }
  cachedGrassAlbedoData = data;
  return data;
}

function getGroundMicroData(): Uint8Array {
  if (cachedGroundMicroData) return cachedGroundMicroData;
  const size = 256;
  const totalPixels = size * size;
  const data = new Uint8Array(totalPixels * 4);
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const n = 114 + Math.floor((((Math.sin(p * 12.9898) * 43758.5453) % 1 + 1) % 1) * 40);
    data[i] = n;
    data[i + 1] = n;
    data[i + 2] = n;
    data[i + 3] = 255;
  }
  cachedGroundMicroData = data;
  return data;
}

function createGrassAlbedoTexture(maxAnisotropy: number): THREE.Texture {
  const tex = new THREE.DataTexture(getGrassAlbedoData(), 256, 256, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 54);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createGroundMicroTexture(maxAnisotropy: number): THREE.Texture {
  const tex = new THREE.DataTexture(getGroundMicroData(), 256, 256, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(120, 100);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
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

  // Continuous blend weights per vertex — prevents harsh circular/stepped lighting or tint bands
  const siltMix = new Float32Array(count);
  const bankMix = new Float32Array(count);
  const hillMix = new Float32Array(count);
  const macroWaveAttr = new Float32Array(count);
  const detailWaveAttr = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const rawX = pos.getX(i);
    const rawZ = pos.getZ(i);
    const sx = rawX / halfW;
    const sz = rawZ / halfD;
    // Gentle even vertex distribution across South city, winding river, and North highway
    const x = halfW * (0.86 * sx + 0.14 * sx * sx * sx);
    const z = halfD * (0.82 * sz + 0.18 * sz * sz * sz);
    pos.setX(i, x);
    pos.setZ(i, z);

    uvAttr.setXY(
      i,
      (x + halfW) / WORLD_DIMENSIONS.terrainWidth,
      1 - (z + halfD) / WORLD_DIMENSIONS.terrainDepth
    );

    const y = Core.geography.getGroundHeightAt(x, z);
    pos.setY(i, y);

    const riverZ = getRiverCenterZ(x);
    const absDz = Math.abs(z - riverZ);
    const riverHalfW = getRiverHalfWidth(x);
    const bankHalfW = getRiverBankHalfWidth(x);

    macroWaveAttr[i] = 0.5 + 0.5 * Math.sin(x * 0.0085 + Math.cos(z * 0.0095) * 1.3);
    detailWaveAttr[i] = 0.5 + 0.5 * Math.cos(x * 0.021 - z * 0.019);

    // Smooth underwater silt -> embankment moss -> open sunlit meadow -> subtle outer elevation
    siltMix[i] = 1 - smoothstep01(riverHalfW - 2.5, riverHalfW + 1.5, absDz);
    bankMix[i] =
      smoothstep01(riverHalfW - 1.0, riverHalfW + 3.0, absDz) *
      (1 - smoothstep01(bankHalfW - 2.0, bankHalfW + 16.0, absDz));
    hillMix[i] = smoothstep01(3.0, 11.0, y);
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
    roughness: WORLD_PALETTE.terrain.defaultRoughness,
    metalness: 0.0,
    envMapIntensity: 0.22,
    bumpMap: bumpTex,
    bumpScale: 0.1,
  });

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.matrixAutoUpdate = false;
  terrainMesh.updateMatrix();
  group.add(terrainMesh);

  const c = new THREE.Color();
  const cRiverSilt = new THREE.Color(WORLD_PALETTE.terrain.riverSilt);
  const cBankMoss = new THREE.Color(WORLD_PALETTE.terrain.bankMoss);
  const cGrassRich = new THREE.Color();
  const cGrassHighlight = new THREE.Color();
  const cForestHill = new THREE.Color();
  const cGrassBase = new THREE.Color();

  let lastSig = '';

  const applyConfig = (cfg: TerrainAppearanceConfig) => {
    terrainMat.roughness = cfg.terrainRoughness;
    const sig = `${cfg.grassBaseColor}|${cfg.hillTintColor}|${cfg.bankTintColor}`;
    if (sig === lastSig) return;
    lastSig = sig;

    cGrassBase.set(cfg.grassBaseColor);
    cGrassRich.copy(cGrassBase).offsetHSL(0.004, 0.01, -0.012);
    cGrassHighlight.copy(cGrassBase).offsetHSL(0.008, 0.015, 0.045);
    cForestHill.set(cfg.hillTintColor);
    cBankMoss.set(cfg.bankTintColor);

    const arr = colorAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const m = macroWaveAttr[i];
      const d = detailWaveAttr[i];
      const sm = siltMix[i];
      const bm = bankMix[i];
      const hm = hillMix[i];

      // Even, continuous meadow tone across North and South banks
      c.copy(cGrassRich).lerp(cGrassHighlight, m * 0.58 + d * 0.24);
      c.offsetHSL((m - 0.5) * 0.014, -0.01, (d - 0.5) * 0.025);

      if (hm > 0.001) {
        c.lerp(cForestHill, hm * 0.72);
      }
      if (bm > 0.001) {
        c.lerp(cBankMoss, bm * 0.68);
      }
      if (sm > 0.001) {
        c.lerp(cRiverSilt, sm);
      }

      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    colorAttr.needsUpdate = true;
  };

  applyConfig({
    grassBaseColor: WORLD_PALETTE.terrain.meadowBase,
    hillTintColor: WORLD_PALETTE.terrain.highlandMeadow,
    bankTintColor: WORLD_PALETTE.terrain.bankMoss,
    terrainRoughness: WORLD_PALETTE.terrain.defaultRoughness,
  });

  // Perimeter instanced mossy granite boulders (kept strictly clear of North International Highway)
  const rockGeo = new THREE.DodecahedronGeometry(3.2, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.22,
  });
  const rockCount = 72;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2;
    const radiusX = 910 + (i % 5) * 44;
    const radiusZ = 755 + (i % 4) * 38;
    let rx = Math.cos(angle) * radiusX;
    let rz = Math.sin(angle) * radiusZ;

    // Keep North International Highway corridor (x ≈ 20, z < 0) completely clear
    if (rz < 0 && Math.abs(rx - 20) < 52) {
      rx += rx >= 20 ? 60 : -60;
    }

    const riverZ = getRiverCenterZ(rx);
    const minClear = getRiverBankHalfWidth(rx) + 32;
    if (Math.abs(rz - riverZ) < minClear) {
      rz = riverZ + (rz >= riverZ ? minClear : -minClear);
    }

    const ry = Core.geography.getGroundHeightAt(rx, rz);
    dummy.position.set(rx, ry + 0.5, rz);
    dummy.rotation.set(i * 0.31, i * 0.77, 0);
    const s = 0.78 + (i % 4) * 0.38;
    dummy.scale.set(s * 1.5, s * 0.8, s * 1.2);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);

    tint
      .set(
        i % 2 === 0
          ? WORLD_PALETTE.terrain.coastalRockLight
          : WORLD_PALETTE.terrain.coastalRockDark
      )
      .offsetHSL(0, 0, ((i % 3) - 1) * 0.035);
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
