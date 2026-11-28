import * as THREE from 'three';
import {
  NEIGHBORHOODS,
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../data/worldConfig';
import { Core } from '../kernel/Core';

function createGroundMicroTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = 122 + Math.floor(Math.random() * 34);
      img.data[i] = n;
      img.data[i + 1] = n;
      img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(140, 120);
  tex.needsUpdate = true;
  return tex;
}

export interface TerrainBuildResult {
  group: THREE.Group;
  dispose: () => void;
}

export function createTerrain(maxAnisotropy: number): TerrainBuildResult {
  const group = new THREE.Group();
  group.name = 'world-terrain';

  const geo = new THREE.PlaneGeometry(
    WORLD_DIMENSIONS.terrainWidth,
    WORLD_DIMENSIONS.terrainDepth,
    160,
    140
  );
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = Core.geography.getGroundHeightAt(x, z);

    // Depress terrain slightly underneath neighborhood pads so pads never Z-fight
    for (const n of NEIGHBORHOODS) {
      if (
        x >= n.bounds.minX - 2 &&
        x <= n.bounds.maxX + 2 &&
        z >= n.bounds.minZ - 2 &&
        z <= n.bounds.maxZ + 2
      ) {
        y -= 0.14;
        break;
      }
    }
    pos.setY(i, y);

    const riverZ = getRiverCenterZ(x);
    const dz = z - riverZ;
    const absDz = Math.abs(dz);
    const riverHalfW = getRiverHalfWidth(x);
    const bankHalfW = getRiverBankHalfWidth(x);

    if (absDz < riverHalfW) {
      c.set('#355250'); // Submerged riverbed silt
    } else if (absDz < bankHalfW) {
      c.set('#c4b496'); // Sandy stone embankment
    } else if (y > 4.2) {
      c.set(dz < 0 ? '#4a6244' : '#7f7154'); // Outer hills
    } else if (dz < 0) {
      c.set('#667d58'); // North highland grass
    } else {
      c.set('#ad9d7f'); // South warm coastal earth
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const bumpTex = createGroundMicroTexture();
  bumpTex.anisotropy = maxAnisotropy;

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    bumpMap: bumpTex,
    bumpScale: 0.08,
  });

  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Perimeter instanced geological rocks along outer hills outside the 2 km² playable basin
  const rockGeo = new THREE.DodecahedronGeometry(3.5, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#78716c', roughness: 0.9 });
  const rockCount = 96;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2;
    const radiusX = 870 + (i % 5) * 48;
    const radiusZ = 690 + (i % 4) * 42;
    const rx = Math.cos(angle) * radiusX;
    let rz = Math.sin(angle) * radiusZ;

    // Keep clear of the winding river corridor on East & West horizons
    const riverZ = getRiverCenterZ(rx);
    const minClear = getRiverBankHalfWidth(rx) + 28;
    if (Math.abs(rz - riverZ) < minClear) {
      rz = riverZ + (rz >= riverZ ? minClear : -minClear);
    }

    const ry = Core.geography.getGroundHeightAt(rx, rz);
    dummy.position.set(rx, ry + 0.6, rz);
    dummy.rotation.set(i * 0.31, i * 0.77, 0);
    const s = 0.8 + (i % 4) * 0.45;
    dummy.scale.set(s * 1.6, s * 0.85, s * 1.2);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);

    tint.set(i % 2 === 0 ? '#78716c' : '#8c8379').offsetHSL(0, 0, ((i % 3) - 1) * 0.04);
    rocks.setColorAt(i, tint);
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  rocks.receiveShadow = true;
  group.add(rocks);

  return {
    group,
    dispose: () => {
      geo.dispose();
      terrainMat.dispose();
      bumpTex.dispose();
      rockGeo.dispose();
      rockMat.dispose();
    },
  };
}
