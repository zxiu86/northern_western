import * as THREE from 'three';
import {
  BRIDGE_ZONES,
  Point2D,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  RoadPolylineDef,
  RoadTier,
} from '../data/worldConfig';
import { WORLD_PALETTE } from '../config/WorldPalette';
import { Core } from '../kernel/Core';
import {
  RoadNetwork,
  RoadPoint,
  findShortestPointPath,
  getNearestPoint,
  getRoadPoints,
} from './RoadNetwork';
import { createCanvas2D, getCanvas2DContext } from './canvasUtils';
import { mergeStaticMeshesByMaterial } from '../elements/shared/materialUtils';

export { RoadNetwork, findShortestPointPath, getNearestPoint, getRoadPoints };
export type { RoadPoint };

export interface RoadsBuildResult {
  group: THREE.Group;
  applyAppearance: (asphaltShade: number, islandGrassColor?: string) => void;
  setShowProtectedZones: (visible: boolean) => void;
  updateNight: (nightFactor: number) => void;
  dispose: () => void;
}

const cachedRoadAsphaltData = new Map<RoadTier, Uint8Array>();

function getRoadAsphaltData(tier: RoadTier): Uint8Array {
  const cached = cachedRoadAsphaltData.get(tier);
  if (cached) return cached;

  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (ctx) {
    const baseHex =
      tier === 'highway'
        ? WORLD_PALETTE.roads.highwayAsphalt
        : tier === 'arterial'
          ? WORLD_PALETTE.roads.arterialAsphalt
          : tier === 'secondary'
            ? WORLD_PALETTE.roads.collectorAsphalt
            : WORLD_PALETTE.roads.localAsphalt;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    const grainBase =
      tier === 'highway' ? 36 : tier === 'arterial' ? 42 : tier === 'secondary' ? 52 : 62;
    for (let i = 0; i < 1800; i++) {
      const px = ((Math.sin(i * 19.31) * 43758.5) % 1 + 1) % 1 * 256;
      const py = ((Math.sin(i * 47.17) * 21893.7) % 1 + 1) % 1 * 256;
      const v = grainBase + (i % 22);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(px, py, 2, 2);
    }

    if (tier === 'highway') {
      // International Highway: wide outer emergency shoulders + solid edge stripes + 2 lanes each way + central median
      ctx.fillStyle = '#39404b';
      ctx.fillRect(0, 0, 24, 256);
      ctx.fillRect(232, 0, 24, 256);

      ctx.fillStyle = WORLD_PALETTE.roads.edgeLine;
      ctx.fillRect(24, 0, 4, 256);
      ctx.fillRect(228, 0, 4, 256);

      // Divided center double yellow/median strip
      ctx.fillStyle = WORLD_PALETTE.roads.centerAmber;
      ctx.fillRect(114, 0, 4, 256);
      ctx.fillRect(138, 0, 4, 256);
      ctx.fillStyle = '#57606a';
      ctx.fillRect(118, 0, 20, 256);

      // Lane dashes in both carriageways
      ctx.fillStyle = WORLD_PALETTE.roads.laneDash;
      for (let y = 10; y < 256; y += 64) {
        ctx.fillRect(70, y, 3, 34);
        ctx.fillRect(183, y, 3, 34);
      }
    } else {
      ctx.fillStyle = tier === 'local' ? 'rgba(220, 227, 234, 0.55)' : WORLD_PALETTE.roads.edgeLine;
      ctx.fillRect(9, 0, tier === 'local' ? 3 : 4, 256);
      ctx.fillRect(243, 0, tier === 'local' ? 3 : 4, 256);

      if (tier === 'arterial') {
        ctx.fillStyle = WORLD_PALETTE.roads.centerAmber;
        ctx.fillRect(123, 0, 3, 256);
        ctx.fillRect(130, 0, 3, 256);
        ctx.fillStyle = WORLD_PALETTE.roads.laneDash;
        for (let y = 12; y < 256; y += 64) {
          ctx.fillRect(68, y, 3, 34);
          ctx.fillRect(185, y, 3, 34);
        }
      } else if (tier === 'secondary') {
        ctx.fillStyle = WORLD_PALETTE.roads.laneDash;
        for (let y = 14; y < 256; y += 64) {
          ctx.fillRect(126, y, 4, 34);
        }
      }
    }

    const img = ctx.getImageData(0, 0, 256, 256);
    const out = new Uint8Array(img.data.buffer.slice(0));
    cachedRoadAsphaltData.set(tier, out);
    return out;
  }

  const fallback = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < fallback.length; i += 4) {
    fallback[i] = 52;
    fallback[i + 1] = 58;
    fallback[i + 2] = 68;
    fallback[i + 3] = 255;
  }
  cachedRoadAsphaltData.set(tier, fallback);
  return fallback;
}

function createRoadAsphaltTexture(tier: RoadTier, maxAnisotropy: number): THREE.Texture {
  const tex = new THREE.DataTexture(getRoadAsphaltData(tier), 256, 256, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function findRoundaboutCenterMatch(pt: Point2D) {
  for (const rb of ROAD_ROUNDABOUTS) {
    if (Math.hypot(pt.x - rb.center.x, pt.z - rb.center.z) < 1.0) {
      return rb;
    }
  }
  return undefined;
}

function trimToRim(
  hubPt: Point2D,
  otherPt: Point2D,
  rb: (typeof ROAD_ROUNDABOUTS)[number]
): Point2D {
  const dx = otherPt.x - hubPt.x;
  const dz = otherPt.z - hubPt.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: rb.center.x + (dx / len) * rb.radius,
    z: rb.center.z + (dz / len) * rb.radius,
  };
}

function splitRoadPointsAtRoundabouts(points: Point2D[]): Point2D[][] {
  if (points.length < 2) return [];
  const chains: Point2D[][] = [];
  let current: Point2D[] = [];

  for (let k = 0; k < points.length; k++) {
    const pt = points[k];
    const rb = findRoundaboutCenterMatch(pt);
    if (!rb) {
      current.push({ x: pt.x, z: pt.z });
      continue;
    }

    if (k === 0) {
      current.push(trimToRim(pt, points[1], rb));
    } else if (k === points.length - 1) {
      current.push(trimToRim(pt, points[k - 1], rb));
      if (current.length >= 2) chains.push(current);
      current = [];
    } else {
      current.push(trimToRim(pt, points[k - 1], rb));
      if (current.length >= 2) chains.push(current);
      current = [trimToRim(pt, points[k + 1], rb)];
    }
  }

  if (current.length >= 2) {
    chains.push(current);
  }
  return chains;
}

function subdivideSegmentAdaptive(
  a: Point2D,
  b: Point2D,
  out: Point2D[],
  depth = 0
): void {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const midX = (a.x + b.x) * 0.5;
  const midZ = (a.z + b.z) * 0.5;
  const ya = Core.geography.getGroundHeightAt(a.x, a.z);
  const yb = Core.geography.getGroundHeightAt(b.x, b.z);
  const ym = Core.geography.getGroundHeightAt(midX, midZ);
  const sag = Math.abs(ym - (ya + yb) * 0.5);

  if (depth < 4 && (len > 22 || (len > 8 && sag > 0.035))) {
    const mid = { x: midX, z: midZ };
    subdivideSegmentAdaptive(a, mid, out, depth + 1);
    subdivideSegmentAdaptive(mid, b, out, depth + 1);
    return;
  }
  out.push(a);
}

function sampleSpanPolyline(points: Point2D[]): Point2D[] {
  if (points.length < 2) return points;
  const out: Point2D[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    subdivideSegmentAdaptive(points[i], points[i + 1], out, 0);
  }
  out.push(points[points.length - 1]);
  return out;
}

function buildRoadRibbonGeometry(
  points: Point2D[],
  def: RoadPolylineDef,
  yOffset: number
): { roadGeo: THREE.BufferGeometry; curbGeo: THREE.BufferGeometry; sampled: Point2D[] } {
  const sampled = sampleSpanPolyline(points);
  const halfW = def.width / 2;
  const curbW =
    halfW +
    (def.tier === 'highway'
      ? 1.4
      : def.tier === 'arterial'
        ? 1.0
        : def.tier === 'secondary'
          ? 0.85
          : 0.65);

  const roadPos: number[] = [];
  const roadUv: number[] = [];
  const roadIdx: number[] = [];

  const curbPos: number[] = [];
  const curbIdx: number[] = [];

  let accumDist = 0;

  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i];
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(sampled.length - 1, i + 1)];
    if (i > 0) {
      accumDist += Math.hypot(p.x - prev.x, p.z - prev.z);
    }

    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    const y = Core.geography.getGroundHeightAt(p.x, p.z) + yOffset;

    roadPos.push(
      p.x - nx * halfW, y, p.z - nz * halfW,
      p.x + nx * halfW, y, p.z + nz * halfW
    );
    roadUv.push(0, accumDist * 0.08, 1, accumDist * 0.08);

    curbPos.push(
      p.x - nx * curbW, y - 0.04, p.z - nz * curbW,
      p.x + nx * curbW, y - 0.04, p.z + nz * curbW
    );
  }

  for (let i = 0; i < sampled.length - 1; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    roadIdx.push(a, b, c, b, d, c);
    curbIdx.push(a, b, c, b, d, c);
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
  curbGeo.setIndex(curbIdx);
  curbGeo.computeVertexNormals();

  return { roadGeo, curbGeo, sampled };
}

interface JunctionNodeSpec {
  x: number;
  z: number;
  maxHalfW: number;
  maxCurbPad: number;
  topTier: RoadTier;
  armCount: number;
  roadCount: number;
}

const TIER_PRIORITY: Record<RoadTier, number> = {
  highway: 4,
  arterial: 3,
  secondary: 2,
  local: 1,
};

function collectRoadJunctions(): JunctionNodeSpec[] {
  const buckets = new Map<
    string,
    {
      x: number;
      z: number;
      maxHalfW: number;
      maxCurbPad: number;
      topTier: RoadTier;
      armCount: number;
      roads: Set<string>;
    }
  >();

  for (const def of ROAD_POLYLINES) {
    const halfW = def.width * 0.5;
    const curbPad =
      def.tier === 'highway'
        ? 1.4
        : def.tier === 'arterial'
          ? 1.0
          : def.tier === 'secondary'
            ? 0.85
            : 0.65;

    def.points.forEach((pt, idx) => {
      for (const rb of ROAD_ROUNDABOUTS) {
        if (Math.hypot(pt.x - rb.center.x, pt.z - rb.center.z) <= rb.radius + 2) {
          return;
        }
      }

      const key = `${Math.round(pt.x * 2) / 2},${Math.round(pt.z * 2) / 2}`;
      const isInterior = idx > 0 && idx < def.points.length - 1;
      const arms = isInterior ? 2 : 1;

      const cur = buckets.get(key);
      if (!cur) {
        buckets.set(key, {
          x: pt.x,
          z: pt.z,
          maxHalfW: halfW,
          maxCurbPad: curbPad,
          topTier: def.tier,
          armCount: arms,
          roads: new Set([def.id]),
        });
      } else {
        cur.armCount += arms;
        cur.roads.add(def.id);
        cur.maxHalfW = Math.max(cur.maxHalfW, halfW);
        cur.maxCurbPad = Math.max(cur.maxCurbPad, curbPad);
        if (TIER_PRIORITY[def.tier] > TIER_PRIORITY[cur.topTier]) {
          cur.topTier = def.tier;
        }
      }
    });
  }

  return Array.from(buckets.values())
    .filter((j) => j.armCount >= 2 && j.roads.size >= 2)
    .map((j) => ({
      x: j.x,
      z: j.z,
      maxHalfW: j.maxHalfW,
      maxCurbPad: j.maxCurbPad,
      topTier: j.topTier,
      armCount: j.armCount,
      roadCount: j.roads.size,
    }));
}

export function createRoads(maxAnisotropy: number): RoadsBuildResult {
  const group = new THREE.Group();
  group.name = 'world-roads';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const highwayTex = createRoadAsphaltTexture('highway', maxAnisotropy);
  const arterialTex = createRoadAsphaltTexture('arterial', maxAnisotropy);
  const secondaryTex = createRoadAsphaltTexture('secondary', maxAnisotropy);
  const localTex = createRoadAsphaltTexture('local', maxAnisotropy);

  const highwayMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: highwayTex,
    roughness: 0.82,
    metalness: 0.03,
    envMapIntensity: 0.24,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -3.2,
    polygonOffsetUnits: -3.2,
  });
  const arterialMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: arterialTex,
    roughness: 0.84,
    metalness: 0.03,
    envMapIntensity: 0.22,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: secondaryTex,
    roughness: 0.86,
    metalness: 0.03,
    envMapIntensity: 0.22,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const localMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: localTex,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.2,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const roundaboutSurfaceMat = new THREE.MeshStandardMaterial({
    color: WORLD_PALETTE.roads.roundaboutAsphalt,
    roughness: 0.85,
    metalness: 0.03,
    envMapIntensity: 0.22,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const baseJunctionColors = {
    highway: new THREE.Color(WORLD_PALETTE.roads.highwayAsphalt),
    arterial: new THREE.Color(WORLD_PALETTE.roads.arterialAsphalt),
    secondary: new THREE.Color(WORLD_PALETTE.roads.collectorAsphalt),
    local: new THREE.Color(WORLD_PALETTE.roads.localAsphalt),
  };
  const junctionArterialMat = new THREE.MeshStandardMaterial({
    color: baseJunctionColors.arterial.clone(),
    roughness: 0.84,
    metalness: 0.03,
    envMapIntensity: 0.22,
    polygonOffset: true,
    polygonOffsetFactor: -2.2,
    polygonOffsetUnits: -2.2,
  });
  const junctionSecondaryMat = new THREE.MeshStandardMaterial({
    color: baseJunctionColors.secondary.clone(),
    roughness: 0.86,
    metalness: 0.03,
    envMapIntensity: 0.22,
    polygonOffset: true,
    polygonOffsetFactor: -1.4,
    polygonOffsetUnits: -1.4,
  });
  const junctionLocalMat = new THREE.MeshStandardMaterial({
    color: baseJunctionColors.local.clone(),
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -0.6,
    polygonOffsetUnits: -0.6,
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: WORLD_PALETTE.roads.curbConcrete,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.18,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 0,
  });
  const islandMat = new THREE.MeshStandardMaterial({
    color: WORLD_PALETTE.roads.islandGrass,
    roughness: 0.94,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const islandRimMat = new THREE.MeshStandardMaterial({
    color: WORLD_PALETTE.roads.curbConcrete,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const medianBarrierMat = new THREE.MeshStandardMaterial({
    color: WORLD_PALETTE.roads.medianBarrier,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.24,
  });

  mats.push(
    highwayMat,
    arterialMat,
    secondaryMat,
    localMat,
    roundaboutSurfaceMat,
    junctionArterialMat,
    junctionSecondaryMat,
    junctionLocalMat,
    curbMat,
    islandMat,
    islandRimMat,
    medianBarrierMat
  );

  // 1. Hierarchical Road Ribbons + North International Expressway Median Jersey Barrier
  for (const def of ROAD_POLYLINES) {
    const tierOffset =
      def.tier === 'highway'
        ? 0.26
        : def.tier === 'arterial'
          ? 0.24
          : def.tier === 'secondary'
            ? 0.21
            : 0.17;
    const roadMat =
      def.tier === 'highway'
        ? highwayMat
        : def.tier === 'arterial'
          ? arterialMat
          : def.tier === 'secondary'
            ? secondaryMat
            : localMat;
    for (const spanPts of splitRoadPointsAtRoundabouts(def.points)) {
      const { roadGeo, curbGeo } = buildRoadRibbonGeometry(spanPts, def, tierOffset);
      geos.push(roadGeo, curbGeo);

      const curbMesh = new THREE.Mesh(curbGeo, curbMat);
      curbMesh.receiveShadow = true;
      const roadMesh = new THREE.Mesh(roadGeo, roadMat);
      roadMesh.receiveShadow = true;
      group.add(curbMesh, roadMesh);
    }

    if (def.tier === 'highway' && def.points.length >= 2) {
      const start = def.points[0];
      const end = def.points[def.points.length - 1];
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const hwLen = Math.hypot(dx, dz);
      const barrierGeo = new THREE.BoxGeometry(0.9, 0.72, Math.max(10, hwLen - 14));
      geos.push(barrierGeo);
      const barrier = new THREE.Mesh(barrierGeo, medianBarrierMat);
      barrier.position.set(
        (start.x + end.x) * 0.5,
        Core.geography.getGroundHeightAt((start.x + end.x) * 0.5, (start.z + end.z) * 0.5) + 0.55,
        (start.z + end.z) * 0.5
      );
      barrier.rotation.y = Math.atan2(dx, dz);
      barrier.castShadow = true;
      barrier.receiveShadow = true;
      group.add(barrier);
    }
  }

  // 2. Unified Asphalt Intersections & Corner Curb Fillets (tucked cleanly under higher-tier centerlines)
  for (const j of collectRoadJunctions()) {
    const gy = Core.geography.getGroundHeightAt(j.x, j.z);
    const yOff = j.topTier === 'arterial' || j.topTier === 'highway' ? 0.233 : j.topTier === 'secondary' ? 0.203 : 0.163;
    const jMat =
      j.topTier === 'arterial' || j.topTier === 'highway'
        ? junctionArterialMat
        : j.topTier === 'secondary'
          ? junctionSecondaryMat
          : junctionLocalMat;

    const curbDiscGeo = new THREE.CircleGeometry(j.maxHalfW + j.maxCurbPad, 16);
    curbDiscGeo.rotateX(-Math.PI / 2);
    geos.push(curbDiscGeo);
    const curbDisc = new THREE.Mesh(curbDiscGeo, curbMat);
    curbDisc.position.set(j.x, gy + yOff - 0.045, j.z);
    curbDisc.receiveShadow = true;
    group.add(curbDisc);

    const capRadius = j.maxHalfW * 0.96;
    const asphaltDiscGeo = new THREE.CircleGeometry(capRadius, 16);
    asphaltDiscGeo.rotateX(-Math.PI / 2);
    geos.push(asphaltDiscGeo);
    const asphaltDisc = new THREE.Mesh(asphaltDiscGeo, jMat);
    asphaltDisc.position.set(j.x, gy + yOff, j.z);
    asphaltDisc.receiveShadow = true;
    group.add(asphaltDisc);
  }

  // 3. Roundabout Junctions + Landscaped Center Islands
  for (const rb of ROAD_ROUNDABOUTS) {
    const cy = Core.geography.getGroundHeightAt(rb.center.x, rb.center.z) + 0.27;
    const innerR = Math.max(4, rb.radius - rb.roadWidth * 0.52);
    const outerR = rb.radius + rb.roadWidth * 0.52;

    const ringGeo = new THREE.RingGeometry(innerR, outerR, 28);
    ringGeo.rotateX(-Math.PI / 2);
    geos.push(ringGeo);
    const ringMesh = new THREE.Mesh(ringGeo, roundaboutSurfaceMat);
    ringMesh.position.set(rb.center.x, cy, rb.center.z);
    ringMesh.receiveShadow = true;
    group.add(ringMesh);

    const curbRingGeo = new THREE.RingGeometry(innerR - 0.85, outerR + 0.85, 28);
    curbRingGeo.rotateX(-Math.PI / 2);
    geos.push(curbRingGeo);
    const curbRing = new THREE.Mesh(curbRingGeo, curbMat);
    curbRing.position.set(rb.center.x, cy - 0.04, rb.center.z);
    curbRing.receiveShadow = true;
    group.add(curbRing);

    if (rb.hasIslandPlaza) {
      const islandRimGeo = new THREE.CylinderGeometry(innerR + 0.25, innerR + 0.45, 0.34, 24);
      const islandGeo = new THREE.CylinderGeometry(innerR - 0.45, innerR - 0.25, 0.54, 24);
      geos.push(islandRimGeo, islandGeo);

      const islandRim = new THREE.Mesh(islandRimGeo, islandRimMat);
      islandRim.position.set(rb.center.x, cy + 0.14, rb.center.z);
      islandRim.receiveShadow = true;

      const island = new THREE.Mesh(islandGeo, islandMat);
      island.position.set(rb.center.x, cy + 0.28, rb.center.z);
      island.receiveShadow = true;
      group.add(islandRim, island);
    }
  }

  mergeStaticMeshesByMaterial(group);

  // 4. Optional Protected Bridge Exclusion Zone Wireframe Overlays (Settings toggle)
  const zoneGroup = new THREE.Group();
  zoneGroup.name = 'bridge-exclusion-overlays';
  zoneGroup.visible = false;
  const zoneMat = new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const zoneBorderMat = new THREE.LineBasicMaterial({ color: '#f87171' });
  mats.push(zoneMat, zoneBorderMat);

  for (const b of BRIDGE_ZONES) {
    const planeGeo = new THREE.PlaneGeometry(b.deckWidth + 8, b.deckLength + 8);
    planeGeo.rotateX(-Math.PI / 2);
    const boxGeo = new THREE.BoxGeometry(b.deckWidth + 8, 12, b.deckLength + 8);
    const boxEdges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    geos.push(planeGeo, boxEdges);

    const mesh = new THREE.Mesh(planeGeo, zoneMat);
    mesh.position.set(b.centerX, b.deckElevation + 0.5, b.centerZ);
    mesh.rotation.y = b.rotationY;

    const wire = new THREE.LineSegments(boxEdges, zoneBorderMat);
    wire.position.y = 6;
    mesh.add(wire);
    zoneGroup.add(mesh);
  }
  group.add(zoneGroup);

  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
    obj.updateMatrix();
  });

  const baseRoundaboutColor = new THREE.Color(WORLD_PALETTE.roads.roundaboutAsphalt);

  return {
    group,
    applyAppearance: (asphaltShade: number, islandGrassColor?: string) => {
      const shade = Math.max(0.5, Math.min(1.5, asphaltShade));
      highwayMat.color.setRGB(shade, shade, shade);
      arterialMat.color.setRGB(shade, shade, shade);
      secondaryMat.color.setRGB(shade, shade, shade);
      localMat.color.setRGB(shade, shade, shade);
      roundaboutSurfaceMat.color.copy(baseRoundaboutColor).multiplyScalar(shade);
      junctionArterialMat.color.copy(baseJunctionColors.arterial).multiplyScalar(shade);
      junctionSecondaryMat.color.copy(baseJunctionColors.secondary).multiplyScalar(shade);
      junctionLocalMat.color.copy(baseJunctionColors.local).multiplyScalar(shade);
      if (islandGrassColor) {
        islandMat.color.set(islandGrassColor);
      }
    },
    setShowProtectedZones: (visible: boolean) => {
      zoneGroup.visible = visible;
    },
    updateNight: (_nightFactor: number) => {
      // Streetlights removed across all roads & bridges
    },
    dispose: () => {
      highwayTex.dispose();
      arterialTex.dispose();
      secondaryTex.dispose();
      localTex.dispose();
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
