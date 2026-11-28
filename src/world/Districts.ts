import * as THREE from 'three';
import { NEIGHBORHOODS } from '../data/worldConfig';
import { Core } from '../kernel/Core';

export interface DistrictsBuildResult {
  group: THREE.Group;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
}

/**
 * Renders architectural district pads, neighborhood perimeter cues, and
 * instanced ambient trees outside Core placement slots so the world feels
 * rich and cohesive without blocking buildable slots.
 */
export function createDistricts(): DistrictsBuildResult {
  const group = new THREE.Group();
  group.name = 'world-districts';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. Subtle District Ground Pads + Hairline Stone Border Frames
  for (const n of NEIGHBORHOODS) {
    const w = n.bounds.maxX - n.bounds.minX;
    const d = n.bounds.maxZ - n.bounds.minZ;
    const cx = (n.bounds.minX + n.bounds.maxX) / 2;
    const cz = (n.bounds.minZ + n.bounds.maxZ) / 2;

    const padGeo = new THREE.BoxGeometry(w, 0.14, d);
    const padMat = new THREE.MeshStandardMaterial({
      color: n.groundColor,
      roughness: 0.92,
      metalness: 0.02,
    });
    geos.push(padGeo);
    mats.push(padMat);

    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(cx, n.elevation - 0.07, cz);
    pad.receiveShadow = true;
    group.add(pad);

    // Subtle colored district border trim
    const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.1, 0.18, d + 0.1));
    const edgeMat = new THREE.LineBasicMaterial({
      color: n.accentColor,
      transparent: true,
      opacity: 0.45,
    });
    geos.push(edgeGeo);
    mats.push(edgeMat);

    const border = new THREE.LineSegments(edgeGeo, edgeMat);
    border.position.set(cx, n.elevation + 0.02, cz);
    group.add(border);
  }

  // 2. Landmark Architectural Accents (Castle Bastion Gate in North, Harbor Lighthouse Beacon in South Port)
  const limestoneMat = new THREE.MeshStandardMaterial({ color: '#b8ae9c', roughness: 0.88 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });
  mats.push(limestoneMat, beaconMat);

  // North Castle Watchtower on northwest ridge outside buildable slots (x=-23, z=-91)
  const towerGeo = new THREE.CylinderGeometry(2.1, 2.4, 9.5, 10);
  const crownGeo = new THREE.ConeGeometry(2.4, 2.6, 10);
  geos.push(towerGeo, crownGeo);
  const castleTower = new THREE.Mesh(towerGeo, limestoneMat);
  castleTower.position.set(-23, 5.1, -92);
  castleTower.castShadow = true;
  const castleRoof = new THREE.Mesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 }));
  mats.push(castleRoof.material as THREE.Material);
  castleRoof.position.set(-23, 11.1, -92);
  castleRoof.castShadow = true;
  group.add(castleTower, castleRoof);

  // South Port Harbor Lighthouse on far-west jetty (x=-98, z=17)
  const lhGeo = new THREE.CylinderGeometry(1.1, 1.55, 8.2, 12);
  const lhCapGeo = new THREE.ConeGeometry(1.35, 1.4, 12);
  const lhLampGeo = new THREE.SphereGeometry(0.65, 12, 12);
  geos.push(lhGeo, lhCapGeo, lhLampGeo);
  const lhBase = new THREE.Mesh(lhGeo, limestoneMat);
  lhBase.position.set(-98, 4.1, 17);
  lhBase.castShadow = true;
  const lhLamp = new THREE.Mesh(lhLampGeo, beaconMat);
  lhLamp.position.set(-98, 8.6, 17);
  const lhCap = new THREE.Mesh(lhCapGeo, new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.6 }));
  mats.push(lhCap.material as THREE.Material);
  lhCap.position.set(-98, 9.7, 17);
  group.add(lhBase, lhLamp, lhCap);

  // 3. Instanced Background Trees along outer avenues & perimeter hills (never overlapping slots!)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.8, 6);
  const canopyGeo = new THREE.ConeGeometry(0.85, 2.8, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.9 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#44724a', roughness: 0.8 });
  geos.push(trunkGeo, canopyGeo);
  mats.push(trunkMat, canopyMat);

  const treeSpots: Array<[number, number]> = [];
  // Outer border groves
  for (let x = -104; x <= 104; x += 13) {
    treeSpots.push([x, -94], [x, 94]);
  }
  for (let z = -80; z <= -26; z += 14) {
    treeSpots.push([-104, z], [104, z]);
  }
  for (let z = 26; z <= 80; z += 14) {
    treeSpots.push([-104, z], [104, z]);
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeSpots.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  treeSpots.forEach(([tx, tz], i) => {
    const gy = Core.geography.getGroundHeightAt(tx, tz);
    const scale = 0.85 + (i % 4) * 0.12;

    dummy.position.set(tx, gy + 0.9 * scale, tz);
    dummy.scale.setScalar(scale);
    dummy.rotation.y = i * 0.8;
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, gy + 2.6 * scale, tz);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);

    col.set(tz < 0 ? '#3f6a46' : '#558b52').offsetHSL(((i % 3) - 1) * 0.02, 0, ((i % 5) - 2) * 0.03);
    canopies.setColorAt(i, col);
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  trunks.castShadow = true;
  canopies.castShadow = true;
  group.add(trunks, canopies);

  return {
    group,
    update: (elapsedSeconds: number, nightFactor: number) => {
      beaconMat.emissiveIntensity = 0.45 + nightFactor * 2.1 + Math.sin(elapsedSeconds * 2.2) * 0.25;
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
