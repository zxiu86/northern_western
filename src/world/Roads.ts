import * as THREE from 'three';
import { BRIDGE_ZONES } from '../data/worldConfig';

export interface RoadsBuildResult {
  group: THREE.Group;
  updateNight: (nightFactor: number) => void;
  dispose: () => void;
}

function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#474c54';
    ctx.fillRect(0, 0, 128, 128);
    // Subtle asphalt speckle
    for (let i = 0; i < 650; i++) {
      const v = 58 + Math.floor(Math.random() * 28);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
    // Dashed center line
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(61, 14, 6, 36);
    ctx.fillRect(61, 78, 6, 36);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 22);
  tex.needsUpdate = true;
  return tex;
}

export function createRoads(maxAnisotropy: number): RoadsBuildResult {
  const group = new THREE.Group();
  group.name = 'world-roads';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const roadTex = createRoadTexture();
  roadTex.anisotropy = maxAnisotropy;

  const roadMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: roadTex,
    roughness: 0.85,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: '#a89f91', roughness: 0.88 });
  mats.push(roadMat, sidewalkMat);

  // 1. East-West Boulevards in North & South Cities (Z = -21, -88, +21, +88)
  const ewRoadGeo = new THREE.PlaneGeometry(202, 5.4);
  ewRoadGeo.rotateX(-Math.PI / 2);
  geos.push(ewRoadGeo);

  const ewPositions = [-21, -88, 21, 88];
  for (const z of ewPositions) {
    const road = new THREE.Mesh(ewRoadGeo, roadMat);
    road.rotation.y = Math.PI / 2; // Align texture stripes along X? Plane rotated X-90 has UV along X/Z; rotate Y90 swaps
    // Let's keep clean geometry without texture distortion: use BoxGeometry strips
    road.geometry = new THREE.BoxGeometry(202, 0.06, 5.2);
    geos.push(road.geometry);
    road.rotation.y = 0;
    road.position.set(0, 0.28, z);
    road.receiveShadow = true;
    group.add(road);
  }

  // 2. North-South Avenues extending from the 3 Bridges (X = -46, 0, +46)
  const nsGeo = new THREE.BoxGeometry(5.8, 0.07, 74);
  geos.push(nsGeo);

  for (const bridge of BRIDGE_ZONES) {
    const northAve = new THREE.Mesh(nsGeo, roadMat);
    northAve.position.set(bridge.centerX, 0.3, -55);
    northAve.receiveShadow = true;

    const southAve = new THREE.Mesh(nsGeo, roadMat);
    southAve.position.set(bridge.centerX, 0.3, 55);
    southAve.receiveShadow = true;

    group.add(northAve, southAve);
  }

  // 3. Outer North/South Loop Connectors (X = -100, +100) meeting Z = ±21 and Z = ±88 cleanly
  const outerNsGeo = new THREE.BoxGeometry(4.5, 0.06, 72.2);
  geos.push(outerNsGeo);
  for (const x of [-100, 100]) {
    for (const z of [-54.5, 54.5]) {
      const r = new THREE.Mesh(outerNsGeo, roadMat);
      r.position.set(x, 0.27, z);
      r.receiveShadow = true;
      group.add(r);
    }
  }

  // 4. Instanced Street Lights along boulevards (48 poles + glowing globes)
  const lampPositions: Array<[number, number]> = [];
  for (let x = -88; x <= 88; x += 22) {
    lampPositions.push([x, -18.2], [x, 18.2]);
  }
  for (const bx of [-49.5, -42.5, -3.5, 3.5, 42.5, 49.5]) {
    for (const z of [-68, -42, 42, 68]) {
      lampPositions.push([bx, z]);
    }
  }

  const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 3.4, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#27303f', roughness: 0.4, metalness: 0.7 });
  const bulbGeo = new THREE.SphereGeometry(0.24, 10, 10);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });
  geos.push(poleGeo, bulbGeo);
  mats.push(poleMat, bulbMat);

  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);
  const dummy = new THREE.Object3D();

  lampPositions.forEach(([lx, lz], idx) => {
    dummy.position.set(lx, 1.95, lz);
    dummy.updateMatrix();
    poles.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lx, 3.72, lz);
    dummy.updateMatrix();
    bulbs.setMatrixAt(idx, dummy.matrix);
  });

  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  poles.computeBoundingSphere();
  bulbs.computeBoundingSphere();
  poles.castShadow = true;
  group.add(poles, bulbs);

  return {
    group,
    updateNight: (nightFactor: number) => {
      bulbMat.emissiveIntensity = 0.25 + nightFactor * 2.2;
    },
    dispose: () => {
      roadTex.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
