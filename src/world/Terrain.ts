import * as THREE from 'three';
import { NEIGHBORHOODS, WORLD_DIMENSIONS } from '../data/worldConfig';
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
      const n = 120 + Math.floor(Math.random() * 35);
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
  tex.repeat.set(36, 36);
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

  const size = WORLD_DIMENSIONS.terrainSize;
  const segments = 128;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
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
      if (x >= n.bounds.minX - 1 && x <= n.bounds.maxX + 1 && z >= n.bounds.minZ - 1 && z <= n.bounds.maxZ + 1) {
        y -= 0.14;
        break;
      }
    }
    pos.setY(i, y);

    const absZ = Math.abs(z - WORLD_DIMENSIONS.riverCenterZ);
    if (absZ < WORLD_DIMENSIONS.riverHalfWidth) {
      c.set('#3f5b58'); // Submerged riverbed silt
    } else if (absZ < WORLD_DIMENSIONS.bankWalkwayHalfWidth) {
      c.set('#c4b496'); // Sandy stone bank
    } else if (y > 2.2) {
      c.set(z < 0 ? '#4d6447' : '#857758'); // Outer hills
    } else if (z < 0) {
      c.set('#687f5a'); // North highland grass
    } else {
      c.set('#b4a282'); // South warm coastal earth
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

  // Perimeter instanced hills / trees / rocks outside playable city bounds for natural horizon framing
  const rockGeo = new THREE.DodecahedronGeometry(1.5, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#78716c', roughness: 0.9 });
  const rockCount = 64;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2;
    const radius = 122 + (i % 5) * 14;
    const rx = Math.cos(angle) * radius * 1.1;
    const rz = Math.sin(angle) * radius * 0.92;
    // Avoid blocking the river channel on east/west ends
    const safeZ = Math.abs(rz) < 16 ? (rz >= 0 ? 18 : -18) : rz;
    const ry = Core.geography.getGroundHeightAt(rx, safeZ);

    dummy.position.set(rx, ry + 0.4, safeZ);
    dummy.rotation.set(i * 0.3, i * 0.7, 0);
    const s = 0.8 + (i % 4) * 0.45;
    dummy.scale.set(s * 1.4, s * 0.85, s * 1.1);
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
