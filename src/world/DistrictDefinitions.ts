import type { DistrictId } from '../api/APIContract';
import {
  Point2D,
  ROAD_POLYLINES,
  getRiverBankHalfWidth,
  getRiverCenterZ,
} from '../data/worldConfig';

export type { DistrictId };

export interface DistrictDefinition {
  id: DistrictId;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  category: 'waterfront' | 'urban' | 'wing' | 'south-end-roadless';
  hasRoads: boolean;
  accentHex: string;
  polygon: Point2D[];
  center: Point2D;
  cameraPosition: { x: number; y: number; z: number };
  cameraFocus: { x: number; y: number; z: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

function distSq(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

function getRoadPoints(roadId: string): Point2D[] {
  const road = ROAD_POLYLINES.find((r) => r.id === roadId);
  if (!road) {
    throw new Error(`DistrictDefinitions: missing road polyline "${roadId}"`);
  }
  return road.points;
}

function nearestVertexIndex(pts: Point2D[], target: Point2D): number {
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = distSq(pts[i], target);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Slices a road polyline between the vertices closest to `startTarget` and `endTarget`.
 * Preserves the exact curvature of `ROAD_POLYLINES`.
 */
function sliceRoadBetween(
  roadId: string,
  startTarget: Point2D,
  endTarget: Point2D
): Point2D[] {
  const pts = getRoadPoints(roadId);
  const i0 = nearestVertexIndex(pts, startTarget);
  const i1 = nearestVertexIndex(pts, endTarget);
  if (i0 <= i1) {
    return pts.slice(i0, i1 + 1);
  }
  return pts.slice(i1, i0 + 1).reverse();
}

function dedupePolygon(raw: Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (const pt of raw) {
    const rounded = { x: Number(pt.x.toFixed(1)), z: Number(pt.z.toFixed(1)) };
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(prev.x - rounded.x, prev.z - rounded.z) > 0.35) {
      out.push(rounded);
    }
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) <= 0.35) {
      out.pop();
    }
  }
  return out;
}

function computePolygonCenter(poly: Point2D[]): Point2D {
  if (poly.length === 0) return { x: 0, z: 300 };
  let sumX = 0;
  let sumZ = 0;
  for (const p of poly) {
    sumX += p.x;
    sumZ += p.z;
  }
  return {
    x: Number((sumX / poly.length).toFixed(1)),
    z: Number((sumZ / poly.length).toFixed(1)),
  };
}

function computeBounds(poly: Point2D[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

// Exact shared junction anchors pulled straight from ROAD_POLYLINES
const CORNICHE = getRoadPoints('south-corniche-boulevard');
const OUTER_CRESCENT = getRoadPoints('south-outer-crescent');
const WEST_PARK = getRoadPoints('south-west-park-collector');
const CIVIC_SPINE = getRoadPoints('south-civic-spine');
const EAST_TERRACE = getRoadPoints('south-east-terrace-collector');

const J_CORN_W = CORNICHE[0];
const J_CORN_E = CORNICHE[CORNICHE.length - 1];
const J_CORN_CW = WEST_PARK[0];
const J_GATEWAY = CIVIC_SPINE[0];
const J_CORN_CE = EAST_TERRACE[0];

const J_OUTER_W = { x: -695, z: 315 };
const J_OUTER_SCW = WEST_PARK[WEST_PARK.length - 1];
const J_OUTER_C = CIVIC_SPINE[CIVIC_SPINE.length - 1];
const J_OUTER_SCE = EAST_TERRACE[EAST_TERRACE.length - 1];
const J_OUTER_E = { x: 705, z: 318 };

function sampleRiverSouthBank(xStart: number, xEnd: number, steps = 22): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = xStart + (xEnd - xStart) * u;
    const z = getRiverCenterZ(x) + getRiverBankHalfWidth(x) + 1.5;
    pts.push({ x, z });
  }
  return pts;
}

/**
 * Computes the Z coordinate along `south-outer-crescent` southern lower arc at a given X.
 * Used for partitioning the 3 Southern-End roadless districts strictly past the outer crescent road.
 */
export function getSouthOuterCrescentZAtX(x: number): number {
  const lowerArc = sliceRoadBetween('south-outer-crescent', J_OUTER_W, J_OUTER_E);
  if (x <= lowerArc[0].x) return lowerArc[0].z;
  if (x >= lowerArc[lowerArc.length - 1].x) return lowerArc[lowerArc.length - 1].z;

  for (let i = 0; i < lowerArc.length - 1; i++) {
    const a = lowerArc[i];
    const b = lowerArc[i + 1];
    if (x >= a.x && x <= b.x) {
      const span = Math.max(1e-5, b.x - a.x);
      const u = (x - a.x) / span;
      return a.z + (b.z - a.z) * u;
    }
  }
  return 565;
}

function sampleOuterCrescentSpan(xFrom: number, xTo: number, steps = 10): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = xFrom + (xTo - xFrom) * (i / steps);
    pts.push({ x, z: getSouthOuterCrescentZAtX(x) });
  }
  return pts;
}

function makeDistrict(
  spec: Omit<DistrictDefinition, 'center' | 'bounds' | 'cameraPosition' | 'cameraFocus'> & {
    centerOverride?: Point2D;
    camOffset?: { dx: number; dy: number; dz: number };
  }
): DistrictDefinition {
  const center = spec.centerOverride ?? computePolygonCenter(spec.polygon);
  const bounds = computeBounds(spec.polygon);
  const offset = spec.camOffset ?? { dx: 0, dy: 165, dz: 195 };
  return {
    id: spec.id,
    nameAr: spec.nameAr,
    nameEn: spec.nameEn,
    descriptionAr: spec.descriptionAr,
    category: spec.category,
    hasRoads: spec.hasRoads,
    accentHex: spec.accentHex,
    polygon: spec.polygon,
    center,
    bounds,
    cameraFocus: { x: center.x, y: 3, z: center.z },
    cameraPosition: {
      x: center.x + offset.dx,
      y: offset.dy,
      z: center.z + offset.dz,
    },
  };
}

const SOUTH_END_MAX_Z = 755;

export const SOUTH_DISTRICTS: readonly DistrictDefinition[] = [
  // 1. حي النهر — Riverfront District bounded between South River Bank and Corniche Boulevard
  makeDistrict({
    id: 'river-district',
    nameAr: 'حي النهر',
    nameEn: 'River District',
    descriptionAr: 'الحي المواجه للنهر والممتد شمال شارع الكورنيش',
    category: 'waterfront',
    hasRoads: true,
    accentHex: '#0ea5e9',
    polygon: dedupePolygon([
      ...sampleRiverSouthBank(J_CORN_W.x, J_CORN_E.x, 24),
      ...sliceRoadBetween('south-corniche-boulevard', J_CORN_E, J_CORN_W),
    ]),
    centerOverride: { x: -45, z: 98 },
    camOffset: { dx: -20, dy: 115, dz: 165 },
  }),

  // 2. الجناح الأيسر — Left Wing bounded by Corniche, West Park Collector, and Outer Crescent West
  makeDistrict({
    id: 'left-wing-district',
    nameAr: 'الجناح الأيسر',
    nameEn: 'Left Wing District',
    descriptionAr: 'الحي الغربي المحصور بين الكورنيش والشارع الغربي والطوق الخارجي',
    category: 'wing',
    hasRoads: true,
    accentHex: '#8b5cf6',
    polygon: dedupePolygon([
      ...sliceRoadBetween('south-corniche-boulevard', J_CORN_W, J_CORN_CW),
      ...sliceRoadBetween('south-west-park-collector', J_CORN_CW, J_OUTER_SCW),
      ...sliceRoadBetween('south-outer-crescent', J_OUTER_SCW, J_CORN_W),
    ]),
    centerOverride: { x: -460, z: 295 },
    camOffset: { dx: -30, dy: 165, dz: 215 },
  }),

  // 3. حي الوسط الغربي — West Central bounded by Corniche, Civic Spine, Outer Crescent, and West Park Collector
  makeDistrict({
    id: 'west-central-district',
    nameAr: 'حي الوسط الغربي',
    nameEn: 'West Central District',
    descriptionAr: 'القطاع الأوسط الغربي المحصور بين المحور المركزي ومجمع الحديقة الغربي',
    category: 'urban',
    hasRoads: true,
    accentHex: '#f59e0b',
    polygon: dedupePolygon([
      ...sliceRoadBetween('south-corniche-boulevard', J_CORN_CW, J_GATEWAY),
      ...sliceRoadBetween('south-civic-spine', J_GATEWAY, J_OUTER_C),
      ...sliceRoadBetween('south-outer-crescent', J_OUTER_C, J_OUTER_SCW),
      ...sliceRoadBetween('south-west-park-collector', J_OUTER_SCW, J_CORN_CW),
    ]),
    centerOverride: { x: -115, z: 345 },
    camOffset: { dx: -15, dy: 160, dz: 205 },
  }),

  // 4. حي الوسط الشرقي — East Central bounded by Corniche, East Terrace Collector, Outer Crescent, and Civic Spine
  makeDistrict({
    id: 'east-central-district',
    nameAr: 'حي الوسط الشرقي',
    nameEn: 'East Central District',
    descriptionAr: 'القطاع الأوسط الشرقي المحصور بين المحور المركزي وطريق الشرفة الشرقي',
    category: 'urban',
    hasRoads: true,
    accentHex: '#10b981',
    polygon: dedupePolygon([
      ...sliceRoadBetween('south-corniche-boulevard', J_GATEWAY, J_CORN_CE),
      ...sliceRoadBetween('south-east-terrace-collector', J_CORN_CE, J_OUTER_SCE),
      ...sliceRoadBetween('south-outer-crescent', J_OUTER_SCE, J_OUTER_C),
      ...sliceRoadBetween('south-civic-spine', J_OUTER_C, J_GATEWAY),
    ]),
    centerOverride: { x: 140, z: 355 },
    camOffset: { dx: 15, dy: 160, dz: 205 },
  }),

  // 5. الجناح الأيمن — Right Wing bounded by Corniche East, Outer Crescent East, and East Terrace Collector
  makeDistrict({
    id: 'right-wing-district',
    nameAr: 'الجناح الأيمن',
    nameEn: 'Right Wing District',
    descriptionAr: 'الحي الشرقي المحصور بين الكورنيش والشارع الشرقي والطوق الخارجي',
    category: 'wing',
    hasRoads: true,
    accentHex: '#ec4899',
    polygon: dedupePolygon([
      ...sliceRoadBetween('south-corniche-boulevard', J_CORN_CE, J_CORN_E),
      ...sliceRoadBetween('south-outer-crescent', J_CORN_E, J_OUTER_SCE),
      ...sliceRoadBetween('south-east-terrace-collector', J_OUTER_SCE, J_CORN_CE),
    ]),
    centerOverride: { x: 485, z: 305 },
    camOffset: { dx: 30, dy: 165, dz: 215 },
  }),

  // 6. النهاية الجنوبية الغربية — Roadless Southern-End West (past Outer Crescent)
  makeDistrict({
    id: 'south-end-west',
    nameAr: 'النهاية الجنوبية الغربية',
    nameEn: 'South End West (Open Edge)',
    descriptionAr: 'نهاية المنطقة الجنوبية الغربية خارج آخر شارع دائري (دون شوارع)',
    category: 'south-end-roadless',
    hasRoads: false,
    accentHex: '#6366f1',
    polygon: dedupePolygon([
      ...sampleOuterCrescentSpan(-700, -175, 10),
      { x: -175, z: SOUTH_END_MAX_Z },
      { x: -700, z: SOUTH_END_MAX_Z },
    ]),
    centerOverride: { x: -435, z: 625 },
    camOffset: { dx: -20, dy: 160, dz: 190 },
  }),

  // 7. النهاية الجنوبية الوسطى — Roadless Southern-End Center (past Outer Crescent)
  makeDistrict({
    id: 'south-end-center',
    nameAr: 'النهاية الجنوبية الوسطى',
    nameEn: 'South End Center (Open Edge)',
    descriptionAr: 'نهاية المنطقة الجنوبية الوسطى بعد الطوق الجنوبي الأخير (دون شوارع)',
    category: 'south-end-roadless',
    hasRoads: false,
    accentHex: '#14b8a6',
    polygon: dedupePolygon([
      ...sampleOuterCrescentSpan(-175, 185, 8),
      { x: 185, z: SOUTH_END_MAX_Z },
      { x: -175, z: SOUTH_END_MAX_Z },
    ]),
    centerOverride: { x: 5, z: 655 },
    camOffset: { dx: 0, dy: 160, dz: 190 },
  }),

  // 8. النهاية الجنوبية الشرقية — Roadless Southern-End East (past Outer Crescent)
  makeDistrict({
    id: 'south-end-east',
    nameAr: 'النهاية الجنوبية الشرقية',
    nameEn: 'South End East (Open Edge)',
    descriptionAr: 'نهاية المنطقة الجنوبية الشرقية خارج آخر شارع دائري (دون شوارع)',
    category: 'south-end-roadless',
    hasRoads: false,
    accentHex: '#f97316',
    polygon: dedupePolygon([
      ...sampleOuterCrescentSpan(185, 700, 10),
      { x: 700, z: SOUTH_END_MAX_Z },
      { x: 185, z: SOUTH_END_MAX_Z },
    ]),
    centerOverride: { x: 445, z: 625 },
    camOffset: { dx: 20, dy: 160, dz: 190 },
  }),
];

export const DISTRICT_BY_ID: Readonly<Record<DistrictId, DistrictDefinition>> =
  SOUTH_DISTRICTS.reduce((acc, d) => {
    acc[d.id] = d;
    return acc;
  }, {} as Record<DistrictId, DistrictDefinition>);

export function pointInPolygon(x: number, z: number, polygon: readonly Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const zi = polygon[i].z;
    const xj = polygon[j].x;
    const zj = polygon[j].z;
    const intersect =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi === 0 ? 1e-9 : zj - zi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToPolygonDistance(x: number, z: number, polygon: readonly Point2D[]): number {
  if (pointInPolygon(x, z, polygon)) return 0;
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq)) : 0;
    const d = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
    if (d < best) best = d;
  }
  return best;
}

/**
 * Strict district lookup with ZERO fallback outside the 8 defined polygons.
 * Returns `null` if `(x, z)` lies outside all 8 recognized South districts
 * (e.g. North Reserve, river channel, unzoned outer flanks, or beyond Z=755).
 */
export function findStrictDistrictAtPoint(x: number, z: number): DistrictDefinition | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (x < -700 || x > 700 || z > SOUTH_END_MAX_Z) return null;
  if (z <= getRiverCenterZ(x) + getRiverBankHalfWidth(x) + 1.0) return null;

  // Check exact polygon enclosure across all 8 South districts
  for (const district of SOUTH_DISTRICTS) {
    if (pointInPolygon(x, z, district.polygon)) {
      return district;
    }
  }

  // Handle boundary-adjacent southern-end roadless edge right past south-outer-crescent
  const outerZ = getSouthOuterCrescentZAtX(x);
  if (z > outerZ + 1.0 && z <= SOUTH_END_MAX_Z && x >= -700 && x <= 700) {
    if (x < -175) return DISTRICT_BY_ID['south-end-west'];
    if (x <= 185) return DISTRICT_BY_ID['south-end-center'];
    return DISTRICT_BY_ID['south-end-east'];
  }

  return null;
}

/**
 * Checks whether a footprint's center and all 4 bounding corners sit strictly inside
 * a single recognized South district (optionally constrained to `requiredDistrictId`).
 */
export function isFootprintStrictlyInDistrict(
  x: number,
  z: number,
  footprint: { width: number; depth: number },
  requiredDistrictId?: DistrictId
): DistrictDefinition | null {
  const hw = Math.max(0.25, footprint.width * 0.5);
  const hd = Math.max(0.25, footprint.depth * 0.5);
  const probes: Array<[number, number]> = [
    [x, z],
    [x - hw, z - hd],
    [x + hw, z - hd],
    [x - hw, z + hd],
    [x + hw, z + hd],
  ];

  let matched: DistrictDefinition | null = null;
  for (const [px, pz] of probes) {
    const hit = findStrictDistrictAtPoint(px, pz);
    if (!hit) return null;
    if (requiredDistrictId && hit.id !== requiredDistrictId) return null;
    if (!matched) {
      matched = hit;
    } else if (matched.id !== hit.id) {
      return null;
    }
  }
  return matched;
}

/**
 * Resolves which of the 8 road-bounded South districts contains `(x, z)`.
 * Falls back cleanly to nearest South district if on a street centerline or riverbank edge.
 */
export function getDistrictAtPoint(x: number, z: number): DistrictDefinition {
  const strict = findStrictDistrictAtPoint(x, z);
  if (strict) return strict;

  // On road centerline boundary or slightly past riverbank edge: select closest district polygon
  let best = SOUTH_DISTRICTS[0];
  let bestDist = Infinity;
  for (const district of SOUTH_DISTRICTS) {
    const d = pointToPolygonDistance(x, z, district.polygon);
    if (d < bestDist) {
      bestDist = d;
      best = district;
    }
  }
  return best;
}

// Sanity check unused OUTER_CRESCENT export helper safety
export const _OUTER_CRESCENT_ANCHOR_COUNT = OUTER_CRESCENT.length;
