import * as THREE from 'three';
import {
  WORLD_DIMENSIONS,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../data/worldConfig';

export interface RiverBuildResult {
  group: THREE.Group;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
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
  // 4 vertices per cross section: inner-bottom -> inner-top -> outer-top -> outer-bottom
  const positions: number[] = [];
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
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createRiver(): RiverBuildResult {
  const group = new THREE.Group();
  group.name = 'world-river';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. Winding curved river surface spanning full extended terrain width
  const halfSpanX = WORLD_DIMENSIONS.terrainWidth / 2;
  const waterGeo = buildCurvedWaterGeometry(-halfSpanX, halfSpanX, 150, 8);
  geos.push(waterGeo);

  const timeUniform = { value: 0 };
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: '#186a82',
    roughness: 0.14,
    metalness: 0.1,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.88,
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
         transformed.y += sin(transformed.x * 0.08 + uTime * 1.4) * 0.09 + cos(transformed.z * 0.18 + uTime * 1.8) * 0.06;`
      );
  };
  mats.push(waterMat);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WORLD_DIMENSIONS.waterSurfaceY;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 2. Curved North & South Stone Waterfront Embankments + Esplanade Curbs
  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#7d7569',
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const walkwayMat = new THREE.MeshStandardMaterial({
    color: '#c4b59e',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  mats.push(stoneMat, walkwayMat);

  const playableHalfX = WORLD_DIMENSIONS.playableHalfWidth + 60;
  for (const side of [-1, 1] as const) {
    const wallGeo = buildEmbankmentStripGeometry(-playableHalfX, playableHalfX, 120, side, 0.2, 2.4, -1.8, 0.95);
    const walkGeo = buildEmbankmentStripGeometry(-playableHalfX, playableHalfX, 120, side, 2.2, 8.2, 0.2, 1.05);
    geos.push(wallGeo, walkGeo);

    const wall = new THREE.Mesh(wallGeo, stoneMat);
    wall.receiveShadow = true;
    wall.castShadow = true;

    const promenade = new THREE.Mesh(walkGeo, walkwayMat);
    promenade.receiveShadow = true;
    group.add(wall, promenade);
  }

  // 3. Harbor Pier & Moored Boats on South Port quay (X = -615, clear of West Bridge at X = -460)
  const pierX = -615;
  const pierWaterZ = getRiverCenterZ(pierX) + getRiverHalfWidth(pierX) - 1.5;

  const woodMat = new THREE.MeshStandardMaterial({ color: '#6e472b', roughness: 0.72 });
  const hullMat = new THREE.MeshStandardMaterial({ color: '#8c3b2b', roughness: 0.65 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#f5efe6', roughness: 0.8 });
  mats.push(woodMat, hullMat, sailMat);

  const pierGeo = new THREE.BoxGeometry(14, 0.3, 7);
  const pilingGeo = new THREE.CylinderGeometry(0.24, 0.28, 2.8, 8);
  geos.push(pierGeo, pilingGeo);

  const pier = new THREE.Mesh(pierGeo, woodMat);
  pier.position.set(pierX, 0.55, pierWaterZ + 2.2);
  pier.castShadow = true;
  pier.receiveShadow = true;
  group.add(pier);

  for (const px of [pierX - 5.5, pierX, pierX + 5.5]) {
    for (const pz of [pierWaterZ - 0.5, pierWaterZ + 4.5]) {
      const piling = new THREE.Mesh(pilingGeo, woodMat);
      piling.position.set(px, -0.45, pz);
      group.add(piling);
    }
  }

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

  return {
    group,
    update: (elapsedSeconds: number, nightFactor: number) => {
      timeUniform.value = elapsedSeconds;
      waterMat.color.setRGB(
        0.095 * (1 - nightFactor * 0.45),
        0.415 * (1 - nightFactor * 0.35),
        0.51 * (1 - nightFactor * 0.15)
      );
      for (const b of boats) {
        b.group.position.y = b.baseY + Math.sin(elapsedSeconds * 1.5 + b.phase) * 0.09;
        b.group.rotation.z = Math.sin(elapsedSeconds * 1.1 + b.phase) * 0.04;
      }
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
