import * as THREE from 'three';
import {
  NEIGHBORHOODS,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
} from '../data/worldConfig';
import { Core } from '../kernel/Core';

export interface DistrictsBuildResult {
  group: THREE.Group;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
}

function isNearRoadWaterOrCheckpoint(x: number, z: number, minRoadClear = 12): boolean {
  const rz = getRiverCenterZ(x);
  if (Math.abs(z - rz) < getRiverBankHalfWidth(x) + 18) return true;
  if (Core.geography.isPointInBridgeExclusionZone(x, z, 28)) return true;

  for (const cp of Core.geography.getAllCheckpointSlots()) {
    if (Math.hypot(x - cp.x, z - cp.z) < 20) return true;
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    if (Math.hypot(x - rb.center.x, z - rb.center.z) < rb.radius + rb.roadWidth + 8) {
      return true;
    }
  }

  for (const road of ROAD_POLYLINES) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      const d = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
      if (d < road.width * 0.5 + minRoadClear) return true;
    }
  }
  return false;
}

function isInsideNeighborhood(x: number, z: number, pad = 10): boolean {
  for (const n of NEIGHBORHOODS) {
    if (
      x >= n.bounds.minX - pad &&
      x <= n.bounds.maxX + pad &&
      z >= n.bounds.minZ - pad &&
      z <= n.bounds.maxZ + pad
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Renders urban district pads, skyline landmarks, background urban city blocks,
 * and instanced ambient groves across the 2 km² world without overlapping
 * roads, river, bridges, checkpoints, or Core buildable slots.
 */
export function createDistricts(): DistrictsBuildResult {
  const group = new THREE.Group();
  group.name = 'world-districts';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. Urban District Ground Pads + Perimeter Curbs
  for (const n of NEIGHBORHOODS) {
    const w = n.bounds.maxX - n.bounds.minX;
    const d = n.bounds.maxZ - n.bounds.minZ;
    const cx = (n.bounds.minX + n.bounds.maxX) / 2;
    const cz = (n.bounds.minZ + n.bounds.maxZ) / 2;

    const padGeo = new THREE.BoxGeometry(w, 0.24, d);
    const padMat = new THREE.MeshStandardMaterial({
      color: n.groundColor,
      roughness: 0.92,
      metalness: 0.02,
    });
    geos.push(padGeo);
    mats.push(padMat);

    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(cx, n.elevation - 0.11, cz);
    pad.receiveShadow = true;
    group.add(pad);

    const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.3, 0.28, d + 0.3));
    const edgeMat = new THREE.LineBasicMaterial({
      color: n.accentColor,
      transparent: true,
      opacity: 0.45,
    });
    geos.push(edgeGeo);
    mats.push(edgeMat);

    const border = new THREE.LineSegments(edgeGeo, edgeMat);
    border.position.set(cx, n.elevation + 0.04, cz);
    group.add(border);
  }

  // 2. Regional Architectural Landmarks (North Citadel Watchtower & South Harbor Lighthouse)
  const limestoneMat = new THREE.MeshStandardMaterial({ color: '#b8ae9c', roughness: 0.88 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });
  mats.push(limestoneMat, beaconMat);

  const towerX = -175;
  const towerZ = -455;
  const towerBaseY = Core.geography.getGroundHeightAt(towerX, towerZ);
  const towerGeo = new THREE.CylinderGeometry(4.2, 5.2, 20, 10);
  const crownGeo = new THREE.ConeGeometry(5.2, 5.5, 10);
  const roofMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 });
  geos.push(towerGeo, crownGeo);
  mats.push(roofMat);

  const castleTower = new THREE.Mesh(towerGeo, limestoneMat);
  castleTower.position.set(towerX, towerBaseY + 10, towerZ);
  castleTower.castShadow = true;
  const castleRoof = new THREE.Mesh(crownGeo, roofMat);
  castleRoof.position.set(towerX, towerBaseY + 22.6, towerZ);
  castleRoof.castShadow = true;
  group.add(castleTower, castleRoof);

  const lhX = -665;
  const lhZ = getRiverCenterZ(lhX) + getRiverBankHalfWidth(lhX) + 12;
  const lhBaseY = Core.geography.getGroundHeightAt(lhX, lhZ);
  const lhGeo = new THREE.CylinderGeometry(2.0, 3.0, 17, 12);
  const lhCapGeo = new THREE.ConeGeometry(2.6, 3.0, 12);
  const lhLampGeo = new THREE.SphereGeometry(1.25, 12, 12);
  const lhCapMat = new THREE.MeshStandardMaterial({ color: '#991b1b', roughness: 0.6 });
  geos.push(lhGeo, lhCapGeo, lhLampGeo);
  mats.push(lhCapMat);

  const lhBase = new THREE.Mesh(lhGeo, limestoneMat);
  lhBase.position.set(lhX, lhBaseY + 8.5, lhZ);
  lhBase.castShadow = true;
  const lhLamp = new THREE.Mesh(lhLampGeo, beaconMat);
  lhLamp.position.set(lhX, lhBaseY + 17.8, lhZ);
  const lhCap = new THREE.Mesh(lhCapGeo, lhCapMat);
  lhCap.position.set(lhX, lhBaseY + 20.1, lhZ);
  group.add(lhBase, lhLamp, lhCap);

  // 3. Instanced Urban City Fabric (low/mid-rise buildings framing roads & quarters)
  const bldgSpots: Array<{ x: number; z: number; w: number; h: number; d: number; yaw: number; north: boolean }> = [];
  for (let i = 0; i < 650 && bldgSpots.length < 150; i++) {
    const hx = ((Math.sin(i * 41.321 + 0.5) * 32917.43) % 1 + 1) % 1;
    const hz = ((Math.sin(i * 93.713 + 2.3) * 19483.71) % 1 + 1) % 1;
    const bx = (hx * 2 - 1) * (WORLD_DIMENSIONS.playableHalfWidth - 65);
    const bz = (hz * 2 - 1) * (WORLD_DIMENSIONS.playableHalfDepth - 55);

    if (isInsideNeighborhood(bx, bz, 14) || isNearRoadWaterOrCheckpoint(bx, bz, 15)) {
      continue;
    }

    // Avoid overlapping already placed context buildings
    let overlap = false;
    for (const prev of bldgSpots) {
      if (Math.hypot(bx - prev.x, bz - prev.z) < 26) {
        overlap = true;
        break;
      }
    }
    if (overlap) continue;

    const north = bz < getRiverCenterZ(bx);
    bldgSpots.push({
      x: bx,
      z: bz,
      w: 9 + (i % 4) * 2.8,
      h: north ? 6.5 + (i % 5) * 2.2 : 5.5 + (i % 4) * 2.1,
      d: 8.5 + ((i * 3) % 4) * 2.4,
      yaw: ((i % 7) - 3) * 0.14,
      north,
    });
  }

  if (bldgSpots.length > 0) {
    const bldgBodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const bldgRoofGeo = new THREE.BoxGeometry(1.06, 0.22, 1.06);
    const bldgMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84, metalness: 0.04 });
    const bldgRoofMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0.08 });
    geos.push(bldgBodyGeo, bldgRoofGeo);
    mats.push(bldgMat, bldgRoofMat);

    const bodies = new THREE.InstancedMesh(bldgBodyGeo, bldgMat, bldgSpots.length);
    const roofs = new THREE.InstancedMesh(bldgRoofGeo, bldgRoofMat, bldgSpots.length);
    const dummy = new THREE.Object3D();
    const wallTint = new THREE.Color();
    const roofTint = new THREE.Color();

    bldgSpots.forEach((b, idx) => {
      const gy = Core.geography.getGroundHeightAt(b.x, b.z);
      dummy.position.set(b.x, gy + b.h * 0.5, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bodies.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(b.x, gy + b.h + 0.35, b.z);
      dummy.scale.set(b.w, 1.4, b.d);
      dummy.updateMatrix();
      roofs.setMatrixAt(idx, dummy.matrix);

      wallTint.set(
        b.north
          ? idx % 2 === 0
            ? '#c9beab'
            : '#b5aa97'
          : idx % 2 === 0
            ? '#dfd0b8'
            : '#d2b89c'
      );
      roofTint.set(b.north ? '#4f5d6b' : '#9a4834');
      bodies.setColorAt(idx, wallTint);
      roofs.setColorAt(idx, roofTint);
    });

    bodies.instanceMatrix.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
    bodies.computeBoundingSphere();
    roofs.computeBoundingSphere();
    bodies.castShadow = true;
    bodies.receiveShadow = true;
    roofs.castShadow = true;
    group.add(bodies, roofs);
  }

  // 4. Instanced Urban & Perimeter Groves (260 trees safely outside roads, river, bridges & neighborhoods)
  const trunkGeo = new THREE.CylinderGeometry(0.42, 0.65, 4.6, 6);
  const canopyGeo = new THREE.ConeGeometry(2.7, 8.6, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.9 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#44724a', roughness: 0.8 });
  geos.push(trunkGeo, canopyGeo);
  mats.push(trunkMat, canopyMat);

  const treeSpots: Array<[number, number]> = [];
  for (let i = 0; i < 600 && treeSpots.length < 260; i++) {
    const hx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const hz = ((Math.sin(i * 78.233 + 1.7) * 28411.123) % 1 + 1) % 1;
    const tx = (hx * 2 - 1) * (WORLD_DIMENSIONS.playableHalfWidth + 90);
    const tz = (hz * 2 - 1) * (WORLD_DIMENSIONS.playableHalfDepth + 80);

    if (isInsideNeighborhood(tx, tz, 8) || isNearRoadWaterOrCheckpoint(tx, tz, 9)) continue;
    treeSpots.push([tx, tz]);
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    if (rb.hasIslandPlaza) {
      treeSpots.push([rb.center.x, rb.center.z]);
    }
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeSpots.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  treeSpots.forEach(([tx, tz], i) => {
    const gy = Core.geography.getGroundHeightAt(tx, tz);
    const scale = 0.85 + (i % 5) * 0.14;

    dummy.position.set(tx, gy + 2.2 * scale, tz);
    dummy.scale.setScalar(scale);
    dummy.rotation.y = i * 0.9;
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, gy + 7.2 * scale, tz);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);

    const rz = getRiverCenterZ(tx);
    col.set(tz < rz ? '#3e6945' : '#568b50').offsetHSL(((i % 3) - 1) * 0.02, 0, ((i % 5) - 2) * 0.03);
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
