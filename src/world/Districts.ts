import * as THREE from 'three';
import {
  NEIGHBORHOODS,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
} from '../data/worldConfig';
import { TerrainConfig } from '../config/WorldConfigTypes';
import { Core } from '../kernel/Core';

export type DistrictsNatureConfig = Pick<
  TerrainConfig,
  'foliageColor' | 'treeDensity' | 'treeScale'
>;

export interface DistrictsBuildResult {
  group: THREE.Group;
  applyNatureConfig: (config: DistrictsNatureConfig) => void;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
}

function isNearRoadWaterOrInfra(
  x: number,
  z: number,
  minRoadClear: number,
  slotMinClear: number,
  allSlots: Array<{ x: number; z: number }>,
  landmarkCenters: Array<{ x: number; z: number }>
): boolean {
  const rz = getRiverCenterZ(x);
  if (Math.abs(z - rz) < getRiverBankHalfWidth(x) + 15) return true;
  if (Core.geography.isPointInBridgeExclusionZone(x, z, 28)) return true;

  for (const cp of Core.geography.getAllCheckpointSlots()) {
    if (Math.hypot(x - cp.x, z - cp.z) < 22) return true;
  }

  for (const lm of landmarkCenters) {
    if (Math.hypot(x - lm.x, z - lm.z) < 30) return true;
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    if (Math.hypot(x - rb.center.x, z - rb.center.z) < rb.radius + rb.roadWidth + 7) {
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

  for (const slot of allSlots) {
    if (Math.hypot(x - slot.x, z - slot.z) < slotMinClear) return true;
  }
  return false;
}

/**
 * Renders regional skyline landmarks and dense multi-tier instanced groves
 * across open terrain without overlapping roads, river, bridges, checkpoints, or Core placement slots.
 */
export function createDistricts(_maxAnisotropy = 4): DistrictsBuildResult {
  const group = new THREE.Group();
  group.name = 'world-districts';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. Regional Architectural Landmarks (North Citadel Watchtower & South Harbor Lighthouse)
  const limestoneMat = new THREE.MeshStandardMaterial({ color: '#c4c2b8', roughness: 0.86, envMapIntensity: 0.25 });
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
  const roofMat = new THREE.MeshStandardMaterial({ color: '#3b4a58', roughness: 0.72 });
  geos.push(towerGeo, crownGeo);
  mats.push(roofMat);

  const castleTower = new THREE.Mesh(towerGeo, limestoneMat);
  castleTower.position.set(towerX, towerBaseY + 10, towerZ);
  castleTower.castShadow = true;
  castleTower.receiveShadow = true;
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
  lhBase.receiveShadow = true;
  const lhLamp = new THREE.Mesh(lhLampGeo, beaconMat);
  lhLamp.position.set(lhX, lhBaseY + 17.8, lhZ);
  const lhCap = new THREE.Mesh(lhCapGeo, lhCapMat);
  lhCap.position.set(lhX, lhBaseY + 20.1, lhZ);
  group.add(lhBase, lhLamp, lhCap);

  const allSlots = NEIGHBORHOODS.flatMap((n) => Core.geography.getSlotsForNeighborhood(n.id));
  const landmarks = [
    { x: towerX, z: towerZ },
    { x: lhX, z: lhZ },
  ];

  // 4. Multi-Tier Natural Groves across green neighborhoods, parks, riverbanks & outer hills
  const trunkGeo = new THREE.CylinderGeometry(0.36, 0.58, 4.2, 6);
  const lowerCanopyGeo = new THREE.DodecahedronGeometry(2.6, 0);
  const upperCanopyGeo = new THREE.ConeGeometry(2.15, 5.4, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#583f28', roughness: 0.92, envMapIntensity: 0.18 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, envMapIntensity: 0.22 });
  geos.push(trunkGeo, lowerCanopyGeo, upperCanopyGeo);
  mats.push(trunkMat, canopyMat);

  const treeSpots: Array<[number, number]> = [];
  for (let i = 0; i < 1500 && treeSpots.length < 360; i++) {
    const hx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const hz = ((Math.sin(i * 78.233 + 1.7) * 28411.123) % 1 + 1) % 1;
    const tx = (hx * 2 - 1) * (WORLD_DIMENSIONS.playableHalfWidth + 110);
    const tz = (hz * 2 - 1) * (WORLD_DIMENSIONS.playableHalfDepth + 95);

    if (isNearRoadWaterOrInfra(tx, tz, 8.5, 10.5, allSlots, landmarks)) continue;

    treeSpots.push([tx, tz]);
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    if (rb.hasIslandPlaza) {
      treeSpots.push([rb.center.x, rb.center.z]);
    }
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  const lowerCanopies = new THREE.InstancedMesh(lowerCanopyGeo, canopyMat, treeSpots.length);
  const upperCanopies = new THREE.InstancedMesh(upperCanopyGeo, canopyMat, treeSpots.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const baseFoliageColor = new THREE.Color();
  const northTint = new THREE.Color();
  const southTint = new THREE.Color();

  const treeMetadata = treeSpots.map(([tx, tz], i) => {
    const gy = Core.geography.getGroundHeightAt(tx, tz);
    const baseScale = 0.82 + (i % 5) * 0.14;
    const isNorth = tz < getRiverCenterZ(tx);
    return { tx, tz, gy, baseScale, isNorth, yaw: i * 0.9, idx: i };
  });

  let lastScale = -1;
  let lastFoliageHex = '';

  const applyNatureConfig = (cfg: DistrictsNatureConfig) => {
    const visibleCount = Math.max(
      0,
      Math.min(treeMetadata.length, Math.round(treeMetadata.length * cfg.treeDensity))
    );
    trunks.count = visibleCount;
    lowerCanopies.count = visibleCount;
    upperCanopies.count = visibleCount;

    const scaleChanged = Math.abs(cfg.treeScale - lastScale) > 0.0001;
    const colorChanged = cfg.foliageColor !== lastFoliageHex;

    if (scaleChanged) {
      lastScale = cfg.treeScale;
      for (let i = 0; i < treeMetadata.length; i++) {
        const m = treeMetadata[i];
        const scale = m.baseScale * cfg.treeScale;

        dummy.position.set(m.tx, m.gy + 2.0 * scale, m.tz);
        dummy.scale.setScalar(scale);
        dummy.rotation.y = m.yaw;
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(m.tx, m.gy + 5.2 * scale, m.tz);
        dummy.scale.set(scale * 1.1, scale * 0.95, scale * 1.1);
        dummy.updateMatrix();
        lowerCanopies.setMatrixAt(i, dummy.matrix);

        dummy.position.set(m.tx, m.gy + 7.4 * scale, m.tz);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        upperCanopies.setMatrixAt(i, dummy.matrix);
      }
      trunks.instanceMatrix.needsUpdate = true;
      lowerCanopies.instanceMatrix.needsUpdate = true;
      upperCanopies.instanceMatrix.needsUpdate = true;
      trunks.computeBoundingSphere();
      lowerCanopies.computeBoundingSphere();
      upperCanopies.computeBoundingSphere();
    }

    if (colorChanged) {
      lastFoliageHex = cfg.foliageColor;
      baseFoliageColor.set(cfg.foliageColor);
      northTint.copy(baseFoliageColor).offsetHSL(0.015, -0.03, -0.04);
      southTint.copy(baseFoliageColor).offsetHSL(-0.01, 0.02, 0.03);

      for (let i = 0; i < treeMetadata.length; i++) {
        const m = treeMetadata[i];
        col
          .copy(m.isNorth ? northTint : southTint)
          .offsetHSL(((i % 3) - 1) * 0.025, 0, ((i % 5) - 2) * 0.03);
        lowerCanopies.setColorAt(i, col);
        col.offsetHSL(0, 0, 0.04);
        upperCanopies.setColorAt(i, col);
      }
      if (lowerCanopies.instanceColor) lowerCanopies.instanceColor.needsUpdate = true;
      if (upperCanopies.instanceColor) upperCanopies.instanceColor.needsUpdate = true;
    }
  };

  applyNatureConfig({
    foliageColor: '#427141',
    treeDensity: 1.0,
    treeScale: 1.0,
  });

  trunks.castShadow = true;
  lowerCanopies.castShadow = true;
  upperCanopies.castShadow = true;
  group.add(trunks, lowerCanopies, upperCanopies);

  return {
    group,
    applyNatureConfig,
    update: (elapsedSeconds: number, nightFactor: number) => {
      beaconMat.emissiveIntensity = 0.45 + nightFactor * 2.1 + Math.sin(elapsedSeconds * 2.2) * 0.25;
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
