import * as THREE from 'three';
import {
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getTerrainGroundHeight,
} from '../data/worldConfig';
import { TerrainConfig } from '../config/WorldConfigTypes';
import { WORLD_PALETTE } from '../config/WorldPalette';
import { Core } from '../kernel/Core';
import { SOUTH_DISTRICTS } from './DistrictDefinitions';

export type DistrictsNatureConfig = Pick<
  TerrainConfig,
  'foliageColor' | 'treeDensity' | 'treeScale'
>;

export interface DistrictsBuildResult {
  group: THREE.Group;
  applyNatureConfig: (config: DistrictsNatureConfig) => void;
  setShowDistrictBoundaries: (visible: boolean) => void;
  getShowDistrictBoundaries: () => boolean;
  update: (elapsedSeconds: number, nightFactor: number) => void;
  dispose: () => void;
}

function isNearRoadWaterOrInfra(
  x: number,
  z: number,
  minRoadClear: number,
  slotMinClear: number,
  allSlots: Array<{ x: number; z: number }>
): boolean {
  const rz = getRiverCenterZ(x);
  // Keep North bank strictly empty green meadow + International Highway (zero trees/foliage north of river)
  if (z < rz + getRiverBankHalfWidth(x) + 15) return true;
  if (Core.geography.isPointInBridgeExclusionZone(x, z, 28)) return true;

  for (const cp of Core.geography.getAllCheckpointSlots()) {
    if (Math.hypot(x - cp.x, z - cp.z) < 22) return true;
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
 * Renders multi-tier instanced groves across South River City parkland & riverfront
 * while keeping the North bank completely open green terrain and avoiding roads/lots.
 */
export function createDistricts(
  _maxAnisotropy = 4,
  options?: { castTreeShadows?: boolean }
): DistrictsBuildResult {
  const castTreeShadows = options?.castTreeShadows ?? true;
  const group = new THREE.Group();
  group.name = 'world-districts';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const allSlots = Core.geography.getAllBuildableSlots();

  const trunkGeo = new THREE.CylinderGeometry(0.36, 0.58, 4.2, 6);
  const lowerCanopyGeo = new THREE.DodecahedronGeometry(2.6, 0);
  const upperCanopyGeo = new THREE.ConeGeometry(2.15, 5.4, 7);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: WORLD_PALETTE.foliage.barkDark,
    roughness: 0.92,
    envMapIntensity: 0.2,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.85,
    envMapIntensity: 0.24,
  });
  geos.push(trunkGeo, lowerCanopyGeo, upperCanopyGeo);
  mats.push(trunkMat, canopyMat);

  const treeSpots: Array<[number, number]> = [];
  for (let i = 0; i < 1600 && treeSpots.length < 220; i++) {
    const hx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const hz = ((Math.sin(i * 78.233 + 1.7) * 28411.123) % 1 + 1) % 1;
    const tx = (hx * 2 - 1) * (WORLD_DIMENSIONS.playableHalfWidth + 80);
    // Sample strictly across all 8 South districts including Southern-End roadless edges (z = 45..745)
    const tz = 45 + hz * 700;

    if (isNearRoadWaterOrInfra(tx, tz, 8.5, 10.5, allSlots)) continue;

    treeSpots.push([tx, tz]);
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    if (rb.hasIslandPlaza && rb.region === 'south') {
      treeSpots.push([rb.center.x, rb.center.z]);
    }
  }

  interface QuadrantChunk {
    spots: Array<{ tx: number; tz: number; gy: number; baseScale: number; yaw: number; idx: number }>;
    trunks: THREE.InstancedMesh;
    lowerCanopies: THREE.InstancedMesh;
    upperCanopies: THREE.InstancedMesh;
  }

  const quadrantBins: Array<QuadrantChunk['spots']> = [[], [], [], []];
  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, tz] = treeSpots[i];
    const gy = Core.geography.getGroundHeightAt(tx, tz);
    const baseScale = 0.82 + (i % 5) * 0.14;
    const q = (tx >= 0 ? 1 : 0) | (tz >= 320 ? 2 : 0);
    quadrantBins[q].push({ tx, tz, gy, baseScale, yaw: i * 0.9, idx: i });
  }

  const chunks: QuadrantChunk[] = [];
  for (const bin of quadrantBins) {
    if (bin.length === 0) continue;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, bin.length);
    const lowerCanopies = new THREE.InstancedMesh(lowerCanopyGeo, canopyMat, bin.length);
    const upperCanopies = new THREE.InstancedMesh(upperCanopyGeo, canopyMat, bin.length);
    trunks.castShadow = castTreeShadows;
    lowerCanopies.castShadow = castTreeShadows;
    upperCanopies.castShadow = castTreeShadows;
    trunks.matrixAutoUpdate = false;
    lowerCanopies.matrixAutoUpdate = false;
    upperCanopies.matrixAutoUpdate = false;
    trunks.updateMatrix();
    lowerCanopies.updateMatrix();
    upperCanopies.updateMatrix();
    group.add(trunks, lowerCanopies, upperCanopies);
    chunks.push({ spots: bin, trunks, lowerCanopies, upperCanopies });
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const baseFoliageColor = new THREE.Color();
  const southTint = new THREE.Color();

  let lastScale = -1;
  let lastFoliageHex = '';

  const applyNatureConfig = (cfg: DistrictsNatureConfig) => {
    const density = Math.max(0, Math.min(1, cfg.treeDensity));
    const scaleChanged = Math.abs(cfg.treeScale - lastScale) > 0.0001;
    const colorChanged = cfg.foliageColor !== lastFoliageHex;

    if (colorChanged) {
      lastFoliageHex = cfg.foliageColor;
      baseFoliageColor.set(cfg.foliageColor);
      southTint.copy(baseFoliageColor).offsetHSL(-0.008, 0.015, 0.025);
    }
    if (scaleChanged) {
      lastScale = cfg.treeScale;
    }

    for (const chunk of chunks) {
      const visibleCount = Math.max(
        0,
        Math.min(chunk.spots.length, Math.round(chunk.spots.length * density))
      );
      chunk.trunks.count = visibleCount;
      chunk.lowerCanopies.count = visibleCount;
      chunk.upperCanopies.count = visibleCount;
      chunk.trunks.visible = visibleCount > 0;
      chunk.lowerCanopies.visible = visibleCount > 0;
      chunk.upperCanopies.visible = visibleCount > 0;

      if (scaleChanged) {
        for (let i = 0; i < chunk.spots.length; i++) {
          const m = chunk.spots[i];
          const scale = m.baseScale * cfg.treeScale;

          dummy.position.set(m.tx, m.gy + 2.0 * scale, m.tz);
          dummy.scale.setScalar(scale);
          dummy.rotation.y = m.yaw;
          dummy.updateMatrix();
          chunk.trunks.setMatrixAt(i, dummy.matrix);

          dummy.position.set(m.tx, m.gy + 5.2 * scale, m.tz);
          dummy.scale.set(scale * 1.1, scale * 0.95, scale * 1.1);
          dummy.updateMatrix();
          chunk.lowerCanopies.setMatrixAt(i, dummy.matrix);

          dummy.position.set(m.tx, m.gy + 7.4 * scale, m.tz);
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          chunk.upperCanopies.setMatrixAt(i, dummy.matrix);
        }
        chunk.trunks.instanceMatrix.needsUpdate = true;
        chunk.lowerCanopies.instanceMatrix.needsUpdate = true;
        chunk.upperCanopies.instanceMatrix.needsUpdate = true;
        chunk.trunks.computeBoundingSphere();
        chunk.lowerCanopies.computeBoundingSphere();
        chunk.upperCanopies.computeBoundingSphere();
      }

      if (colorChanged) {
        for (let i = 0; i < chunk.spots.length; i++) {
          const m = chunk.spots[i];
          col
            .copy(southTint)
            .offsetHSL(((m.idx % 3) - 1) * 0.02, 0, ((m.idx % 5) - 2) * 0.025);
          chunk.lowerCanopies.setColorAt(i, col);
          col.offsetHSL(0, 0, 0.035);
          chunk.upperCanopies.setColorAt(i, col);
        }
        if (chunk.lowerCanopies.instanceColor) chunk.lowerCanopies.instanceColor.needsUpdate = true;
        if (chunk.upperCanopies.instanceColor) chunk.upperCanopies.instanceColor.needsUpdate = true;
      }
    }
  };

  applyNatureConfig({
    foliageColor: WORLD_PALETTE.foliage.baseFoliage,
    treeDensity: 1.0,
    treeScale: 1.0,
  });

  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
    obj.updateMatrix();
  });

  // -------------------------------------------------------------------------
  // 8 Road-Bounded District Boundaries + Floating Labels Overlay
  // -------------------------------------------------------------------------
  const boundariesOverlay = new THREE.Group();
  boundariesOverlay.name = 'south-districts-overlay';
  const overlayTexs: THREE.Texture[] = [];

  function createDistrictLabelSprite(
    nameAr: string,
    nameEn: string,
    accentHex: string,
    hasRoads: boolean
  ): THREE.Sprite {
    const tex =
      typeof document === 'undefined'
        ? new THREE.DataTexture(new Uint8Array([15, 23, 42, 220]), 1, 1, THREE.RGBAFormat)
        : (() => {
            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 176;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, canvas.width, canvas.height);

              // Rounded glass card background
              const pad = 12;
              const w = canvas.width - pad * 2;
              const h = canvas.height - pad * 2;
              const r = 24;
              ctx.fillStyle = 'rgba(11, 18, 32, 0.84)';
              ctx.strokeStyle = accentHex;
              ctx.lineWidth = 4;
              ctx.beginPath();
              ctx.moveTo(pad + r, pad);
              ctx.lineTo(pad + w - r, pad);
              ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
              ctx.lineTo(pad + w, pad + h - r);
              ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h);
              ctx.lineTo(pad + r, pad + h);
              ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r);
              ctx.lineTo(pad, pad + r);
              ctx.quadraticCurveTo(pad, pad, pad + r, pad);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();

              // Accent dot
              ctx.fillStyle = accentHex;
              ctx.beginPath();
              ctx.arc(canvas.width - 42, 62, 10, 0, Math.PI * 2);
              ctx.fill();

              // Arabic title
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillStyle = '#f8fafc';
              ctx.font = 'bold 42px "Cairo", "Segoe UI", Tahoma, sans-serif';
              ctx.fillText(nameAr, canvas.width * 0.5, 62);

              // English & roadless badge
              ctx.fillStyle = hasRoads ? '#cbd5e1' : '#fcd34d';
              ctx.font = '600 22px "Inter", "Segoe UI", sans-serif';
              const sub = hasRoads ? nameEn : `${nameEn} • دون شوارع`;
              ctx.fillText(sub, canvas.width * 0.5, 118);
            }
            const t = new THREE.CanvasTexture(canvas);
            t.colorSpace = THREE.SRGBColorSpace;
            t.needsUpdate = true;
            return t;
          })();
    overlayTexs.push(tex);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    mats.push(mat);
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(46, 15.8, 1);
    return sprite;
  }

  for (const district of SOUTH_DISTRICTS) {
    if (district.polygon.length < 3) continue;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= district.polygon.length; i++) {
      const p = district.polygon[i % district.polygon.length];
      pts.push(new THREE.Vector3(p.x, getTerrainGroundHeight(p.x, p.z) + 0.6, p.z));
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color: district.accentHex,
      transparent: true,
      opacity: 0.78,
    });
    geos.push(lineGeo);
    mats.push(lineMat);

    const loop = new THREE.Line(lineGeo, lineMat);
    loop.name = `district-border-${district.id}`;
    loop.renderOrder = 3;
    boundariesOverlay.add(loop);

    const label = createDistrictLabelSprite(
      district.nameAr,
      district.nameEn,
      district.accentHex,
      district.hasRoads
    );
    label.name = `district-label-${district.id}`;
    const labelGround = getTerrainGroundHeight(district.center.x, district.center.z);
    label.position.set(district.center.x, labelGround + 22, district.center.z);
    label.renderOrder = 5;
    boundariesOverlay.add(label);
  }

  boundariesOverlay.visible = true;
  group.add(boundariesOverlay);

  const setShowDistrictBoundaries = (visible: boolean) => {
    boundariesOverlay.visible = Boolean(visible);
  };
  const getShowDistrictBoundaries = () => boundariesOverlay.visible;

  return {
    group,
    applyNatureConfig,
    setShowDistrictBoundaries,
    getShowDistrictBoundaries,
    update: (_elapsedSeconds: number, _nightFactor: number) => {},
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      overlayTexs.forEach((t) => t.dispose());
    },
  };
}
