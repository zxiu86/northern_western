import * as THREE from 'three';
import { WORLD_DIMENSIONS } from '../data/worldConfig';

export interface RiverBuildResult {
  group: THREE.Group;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
}

export function createRiver(): RiverBuildResult {
  const group = new THREE.Group();
  group.name = 'world-river';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. Water surface with animated wave shimmer via onBeforeCompile
  const waterGeo = new THREE.PlaneGeometry(WORLD_DIMENSIONS.terrainSize, WORLD_DIMENSIONS.riverHalfWidth * 2 + 1.2, 64, 10);
  waterGeo.rotateX(-Math.PI / 2);
  geos.push(waterGeo);

  const timeUniform = { value: 0 };
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: '#1b6d85',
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
         transformed.y += sin(transformed.x * 0.18 + uTime * 1.4) * 0.08 + cos(transformed.z * 0.45 + uTime * 1.9) * 0.05;`
      );
  };
  mats.push(waterMat);

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = -0.32;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 2. North & South Stone Waterfront Embankment Walls + Promenade Curbs
  const wallGeo = new THREE.BoxGeometry(WORLD_DIMENSIONS.playableHalfWidth * 2 + 40, 1.35, 1.2);
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#7a746a', roughness: 0.88, metalness: 0.04 });
  const walkwayGeo = new THREE.BoxGeometry(WORLD_DIMENSIONS.playableHalfWidth * 2 + 40, 0.12, 3.6);
  const walkwayMat = new THREE.MeshStandardMaterial({ color: '#b8aa96', roughness: 0.82 });
  geos.push(wallGeo, walkwayGeo);
  mats.push(stoneMat, walkwayMat);

  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo, stoneMat);
    wall.position.set(0, -0.35, side * (WORLD_DIMENSIONS.riverHalfWidth + 0.5));
    wall.receiveShadow = true;
    wall.castShadow = true;

    const promenade = new THREE.Mesh(walkwayGeo, walkwayMat);
    promenade.position.set(0, 0.21, side * (WORLD_DIMENSIONS.riverHalfWidth + 2.3));
    promenade.receiveShadow = true;
    group.add(wall, promenade);
  }

  // 3. Harbor Pier & Moored Wooden Skiffs near South Port (X = -72, Z = +11)
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6e472b', roughness: 0.72 });
  const hullMat = new THREE.MeshStandardMaterial({ color: '#8c3b2b', roughness: 0.65 });
  const sailMat = new THREE.MeshStandardMaterial({ color: '#f5efe6', roughness: 0.8 });
  mats.push(woodMat, hullMat, sailMat);

  const pierGeo = new THREE.BoxGeometry(8.5, 0.2, 4.2);
  const pilingGeo = new THREE.CylinderGeometry(0.18, 0.2, 1.8, 8);
  geos.push(pierGeo, pilingGeo);

  const pier = new THREE.Mesh(pierGeo, woodMat);
  pier.position.set(-72, 0.32, 10.2);
  pier.castShadow = true;
  pier.receiveShadow = true;
  group.add(pier);

  for (const px of [-75.5, -72, -68.5]) {
    for (const pz of [8.6, 11.8]) {
      const piling = new THREE.Mesh(pilingGeo, woodMat);
      piling.position.set(px, -0.25, pz);
      group.add(piling);
    }
  }

  // Two moored boats gently bobbing
  const boats: Array<{ group: THREE.Group; baseX: number; baseZ: number; phase: number }> = [];
  const hullGeo = new THREE.BoxGeometry(2.8, 0.55, 1.15);
  const mastGeo = new THREE.CylinderGeometry(0.04, 0.05, 2.2, 6);
  const cabinGeo = new THREE.BoxGeometry(1.1, 0.48, 0.8);
  geos.push(hullGeo, mastGeo, cabinGeo);

  const boatCoords = [
    { x: -78, z: 6.2, phase: 0 },
    { x: -65, z: 5.8, phase: 1.8 },
  ];
  for (const bc of boatCoords) {
    const bGroup = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.castShadow = true;
    const cabin = new THREE.Mesh(cabinGeo, sailMat);
    cabin.position.set(-0.3, 0.4, 0);
    const mast = new THREE.Mesh(mastGeo, woodMat);
    mast.position.set(0.55, 1.1, 0);
    bGroup.add(hull, cabin, mast);
    bGroup.position.set(bc.x, -0.18, bc.z);
    group.add(bGroup);
    boats.push({ group: bGroup, baseX: bc.x, baseZ: bc.z, phase: bc.phase });
  }

  return {
    group,
    update: (elapsedSeconds: number, nightFactor: number) => {
      timeUniform.value = elapsedSeconds;
      // Blend water tone smoothly between daytime cerulean and night indigo-teal
      waterMat.color.setRGB(
        0.106 * (1 - nightFactor * 0.45),
        0.427 * (1 - nightFactor * 0.35),
        0.522 * (1 - nightFactor * 0.15)
      );
      for (const b of boats) {
        b.group.position.y = -0.18 + Math.sin(elapsedSeconds * 1.6 + b.phase) * 0.07;
        b.group.rotation.z = Math.sin(elapsedSeconds * 1.2 + b.phase) * 0.04;
      }
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
