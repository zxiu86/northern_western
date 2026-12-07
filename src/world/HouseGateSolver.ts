import type { RegionId } from '../api/APIContract';
import {
  BRIDGE_ZONES,
  CHECKPOINT_SLOTS,
  Point2D,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getTerrainGroundHeight,
} from '../data/worldConfig';
import {
  DISTRICT_BY_ID,
  DistrictDefinition,
  DistrictId,
  findStrictDistrictAtPoint,
  getDistrictAtPoint,
  isFootprintStrictlyInDistrict,
} from './DistrictDefinitions';

/**
 * Explicit local front-gate axis contract shared across Hero House #1,
 * Waterfront Neighbor Houses, LowPolyHouseElement, and ModernVillaElement.
 * In local coordinates, every house's front door / portal faces local +Z = (0, 0, 1).
 * With Three.js Y-rotation `yaw`, world front normal is `(Math.sin(yaw), 0, Math.cos(yaw))`.
 */
export const FRONT_GATE_LOCAL_AXIS = { x: 0, y: 0, z: 1 } as const;

export interface FrontGateOrientationResult {
  yaw: number;
  frontNormal: { x: number; y: number; z: number };
  nearestRoadId: string;
  streetPoint: Point2D;
  distanceMeters: number;
  district: DistrictDefinition;
}

export interface RelocatedHousePlacement {
  id: string;
  index: number;
  archetype: 0 | 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  wallHex: string;
  accentHex: string;
  roofHex: string;
  emergeAtSeconds: number;
  nearestRoadId: string;
  streetPoint: Point2D;
  frontNormal: { x: number; y: number; z: number };
  districtId: DistrictId;
}

export interface HouseGroupLayoutConfig {
  version: 1;
  mode: 'default' | 'relocated';
  anchorCenter: Point2D;
  districtId: DistrictId;
  districtNameAr: string;
  districtNameEn: string;
  validPlacement: boolean;
  houses: RelocatedHousePlacement[];
}

export interface EmergenceCameraFraming {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
  frontNormal: { x: number; y: number; z: number };
  centroid: { x: number; y: number; z: number };
}

export interface HouseTemplateEntry {
  id: string;
  index: number;
  archetype: 0 | 1 | 2 | 3;
  x: number;
  z: number;
  scale: number;
  wallHex: string;
  accentHex: string;
  roofHex: string;
  emergeAtSeconds: number;
}

/**
 * Canonical 10-house neighborhood formation (Hero House #1 + 9 neighbors),
 * stored in pure world coordinates centered on Hero House #1's waterfront cluster.
 */
export const BASE_WATERFRONT_HOUSE_TEMPLATE: readonly HouseTemplateEntry[] = [
  {
    id: 'waterfront-house-1',
    index: 1,
    archetype: 0,
    x: -102,
    z: 76,
    scale: 1.04,
    wallHex: '#eee6da',
    accentHex: '#b45309',
    roofHex: '#85422f',
    emergeAtSeconds: 0.0,
  },
  {
    id: 'waterfront-house-2',
    index: 2,
    archetype: 1,
    x: -130,
    z: 70,
    scale: 0.98,
    wallHex: '#f1eae0',
    accentHex: '#6b5344',
    roofHex: '#7d4431',
    emergeAtSeconds: 56.0,
  },
  {
    id: 'waterfront-house-3',
    index: 3,
    archetype: 2,
    x: -74,
    z: 82,
    scale: 0.98,
    wallHex: '#e7dccb',
    accentHex: '#4b5563',
    roofHex: '#64748b',
    emergeAtSeconds: 56.85,
  },
  {
    id: 'waterfront-house-4',
    index: 4,
    archetype: 3,
    x: -158,
    z: 66,
    scale: 0.97,
    wallHex: '#e4ded3',
    accentHex: '#785a40',
    roofHex: '#8d4833',
    emergeAtSeconds: 57.7,
  },
  {
    id: 'waterfront-house-5',
    index: 5,
    archetype: 0,
    x: -186,
    z: 62,
    scale: 0.97,
    wallHex: '#ede6d9',
    accentHex: '#475569',
    roofHex: '#687788',
    emergeAtSeconds: 58.55,
  },
  {
    id: 'waterfront-house-6',
    index: 6,
    archetype: 3,
    x: -102,
    z: 102,
    scale: 0.96,
    wallHex: '#e8e2d5',
    accentHex: '#5b4e42',
    roofHex: '#745946',
    emergeAtSeconds: 59.4,
  },
  {
    id: 'waterfront-house-7',
    index: 7,
    archetype: 0,
    x: -130,
    z: 96,
    scale: 0.96,
    wallHex: '#f0ece4',
    accentHex: '#475569',
    roofHex: '#64748b',
    emergeAtSeconds: 60.25,
  },
  {
    id: 'waterfront-house-8',
    index: 8,
    archetype: 1,
    x: -74,
    z: 108,
    scale: 0.96,
    wallHex: '#e3d5c0',
    accentHex: '#7c5338',
    roofHex: '#8a4632',
    emergeAtSeconds: 61.1,
  },
  {
    id: 'waterfront-house-9',
    index: 9,
    archetype: 2,
    x: -158,
    z: 92,
    scale: 0.95,
    wallHex: '#e5e8df',
    accentHex: '#475569',
    roofHex: '#5c6b7d',
    emergeAtSeconds: 61.95,
  },
  {
    id: 'waterfront-house-10',
    index: 10,
    archetype: 1,
    x: -186,
    z: 88,
    scale: 0.95,
    wallHex: '#ece3d5',
    accentHex: '#6c584c',
    roofHex: '#7a4534',
    emergeAtSeconds: 62.8,
  },
];

export const DEFAULT_CLUSTER_CENTER: Point2D = (() => {
  let sx = 0;
  let sz = 0;
  for (const h of BASE_WATERFRONT_HOUSE_TEMPLATE) {
    sx += h.x;
    sz += h.z;
  }
  return {
    x: Number((sx / BASE_WATERFRONT_HOUSE_TEMPLATE.length).toFixed(2)),
    z: Number((sz / BASE_WATERFRONT_HOUSE_TEMPLATE.length).toFixed(2)),
  };
})();

function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; dist: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t =
    lenSq > 1e-8
      ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq))
      : 0;
  const x = ax + t * dx;
  const z = az + t * dz;
  return { x, z, dist: Math.hypot(px - x, pz - z) };
}

/**
 * Finds the nearest street segment in `ROAD_POLYLINES` and returns the exact Y-rotation
 * so the house's local front-gate axis (`+Z`) points directly at the closest street.
 */
export function solveFrontGateOrientation(
  x: number,
  z: number,
  preferredRegion?: RegionId
): FrontGateOrientationResult {
  const region: RegionId =
    preferredRegion ?? (z >= getRiverCenterZ(x) ? 'south' : 'north');
  const candidates = ROAD_POLYLINES.filter((r) => r.region === region);
  const roads = candidates.length > 0 ? candidates : ROAD_POLYLINES;

  let bestRoadId = roads[0].id;
  let bestPoint: Point2D = roads[0].points[0];
  let bestDist = Infinity;

  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const hit = closestPointOnSegment(x, z, a.x, a.z, b.x, b.z);
      if (hit.dist < bestDist) {
        bestDist = hit.dist;
        bestRoadId = road.id;
        bestPoint = { x: Number(hit.x.toFixed(2)), z: Number(hit.z.toFixed(2)) };
      }
    }
  }

  const dx = bestPoint.x - x;
  const dz = bestPoint.z - z;
  const yaw = Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : 0;
  const roundedYaw = Number(yaw.toFixed(5));

  return {
    yaw: roundedYaw,
    frontNormal: {
      x: Number(Math.sin(roundedYaw).toFixed(5)),
      y: 0,
      z: Number(Math.cos(roundedYaw).toFixed(5)),
    },
    nearestRoadId: bestRoadId,
    streetPoint: bestPoint,
    distanceMeters: Number(bestDist.toFixed(2)),
    district: getDistrictAtPoint(x, z),
  };
}

export function isHousePlotClearSouth(
  x: number,
  z: number,
  clearanceRadius = 4.5
): boolean {
  if (x < -740 || x > 740 || z < 44 || z > 756) return false;
  const riverZ = getRiverCenterZ(x);
  if (z - riverZ <= getRiverBankHalfWidth(x) + clearanceRadius + 1.5) return false;

  for (const bridge of BRIDGE_ZONES) {
    const dx = x - bridge.centerX;
    const dz = z - bridge.centerZ;
    const along = Math.abs(dx * bridge.axisX + dz * bridge.axisZ);
    const across = Math.abs(dx * bridge.axisZ - dz * bridge.axisX);
    if (
      along <= bridge.deckLength * 0.5 + 8 + clearanceRadius &&
      across <= bridge.deckWidth * 0.5 + 6 + clearanceRadius
    ) {
      return false;
    }
  }

  for (const cp of CHECKPOINT_SLOTS) {
    if (Math.hypot(x - cp.x, z - cp.z) < 14 + clearanceRadius) return false;
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    if (
      Math.hypot(x - rb.center.x, z - rb.center.z) <
      rb.radius + rb.roadWidth * 0.5 + clearanceRadius
    ) {
      return false;
    }
  }

  for (const road of ROAD_POLYLINES) {
    if (road.region !== 'south') continue;
    const minDist = road.width * 0.5 + clearanceRadius;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (closestPointOnSegment(x, z, a.x, a.z, b.x, b.z).dist < minDist) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Finds the nearest clear position to `(x, z)` so no individual house in a dragged
 * 10-house cluster lands on asphalt, bridge deck, roundabout, or inside the river channel.
 */
function resolveClearHousePlot(
  targetX: number,
  targetZ: number,
  siblings: Array<{ x: number; z: number }>,
  minSiblingDist = 20.5
): { x: number; z: number; clear: boolean } {
  const clampedX = Math.max(-720, Math.min(720, targetX));
  const clampedZ = Math.max(58, Math.min(748, targetZ));

  const fitsSiblings = (cx: number, cz: number) =>
    siblings.every((s) => Math.hypot(cx - s.x, cz - s.z) >= minSiblingDist);

  if (isHousePlotClearSouth(clampedX, clampedZ, 8.2) && fitsSiblings(clampedX, clampedZ)) {
    return { x: Number(clampedX.toFixed(2)), z: Number(clampedZ.toFixed(2)), clear: true };
  }

  // Spiral search locally outward up to 38m so the house courtyard snaps cleanly beside a street curb
  for (let r = 3.5; r <= 38; r += 3.2) {
    const steps = 16;
    for (let k = 0; k < steps; k++) {
      const ang = (k / steps) * Math.PI * 2;
      const cx = Math.max(-720, Math.min(720, clampedX + Math.cos(ang) * r));
      const cz = Math.max(58, Math.min(748, clampedZ + Math.sin(ang) * r));
      if (isHousePlotClearSouth(cx, cz, 8.2) && fitsSiblings(cx, cz)) {
        return { x: Number(cx.toFixed(2)), z: Number(cz.toFixed(2)), clear: true };
      }
    }
  }

  return {
    x: Number(clampedX.toFixed(2)),
    z: Number(clampedZ.toFixed(2)),
    clear: false,
  };
}

export function getDefaultHouseGroupLayout(): HouseGroupLayoutConfig {
  const houses: RelocatedHousePlacement[] = BASE_WATERFRONT_HOUSE_TEMPLATE.map((tpl) => {
    const gate = solveFrontGateOrientation(tpl.x, tpl.z, 'south');
    return {
      ...tpl,
      y: getTerrainGroundHeight(tpl.x, tpl.z),
      yaw: gate.yaw,
      nearestRoadId: gate.nearestRoadId,
      streetPoint: gate.streetPoint,
      frontNormal: gate.frontNormal,
      districtId: gate.district.id,
    };
  });

  const riverDist = DISTRICT_BY_ID['river-district'];
  return {
    version: 1,
    mode: 'default',
    anchorCenter: { ...DEFAULT_CLUSTER_CENTER },
    districtId: riverDist.id,
    districtNameAr: riverDist.nameAr,
    districtNameEn: riverDist.nameEn,
    validPlacement: true,
    houses,
  };
}

/**
 * Visually moves the entire 10-house neighborhood formation to `(targetCenterX, targetCenterZ)`,
 * keeps each house grounded & street-clear, and re-solves every house's front gate toward its closest street.
 */
export function relocateHouseCluster(
  targetCenterX: number,
  targetCenterZ: number,
  options?: { snapClearOfRoads?: boolean }
): HouseGroupLayoutConfig {
  const snapClear = options?.snapClearOfRoads ?? true;
  const clampedCenterX = Math.max(-650, Math.min(650, targetCenterX));
  const clampedCenterZ = Math.max(76, Math.min(728, targetCenterZ));

  const dx = clampedCenterX - DEFAULT_CLUSTER_CENTER.x;
  const dz = clampedCenterZ - DEFAULT_CLUSTER_CENTER.z;

  const placedSiblings: Array<{ x: number; z: number }> = [];
  let allClear = true;

  const houses: RelocatedHousePlacement[] = BASE_WATERFRONT_HOUSE_TEMPLATE.map((tpl) => {
    const rawX = tpl.x + dx;
    const rawZ = tpl.z + dz;
    const resolved = snapClear
      ? resolveClearHousePlot(rawX, rawZ, placedSiblings)
      : {
          x: Number(Math.max(-700, Math.min(700, rawX)).toFixed(2)),
          z: Number(Math.max(58, Math.min(748, rawZ)).toFixed(2)),
          clear:
            isHousePlotClearSouth(rawX, rawZ, 4.0) &&
            findStrictDistrictAtPoint(rawX, rawZ) !== null,
        };
    if (!resolved.clear || findStrictDistrictAtPoint(resolved.x, resolved.z) === null) {
      allClear = false;
    }
    placedSiblings.push({ x: resolved.x, z: resolved.z });

    const gate = solveFrontGateOrientation(resolved.x, resolved.z, 'south');
    return {
      ...tpl,
      x: resolved.x,
      y: getTerrainGroundHeight(resolved.x, resolved.z),
      z: resolved.z,
      yaw: gate.yaw,
      nearestRoadId: gate.nearestRoadId,
      streetPoint: gate.streetPoint,
      frontNormal: gate.frontNormal,
      districtId: gate.district.id,
    };
  });

  // Recompute actual centroid after local curb snapping
  let sumX = 0;
  let sumZ = 0;
  for (const h of houses) {
    sumX += h.x;
    sumZ += h.z;
  }
  const actualCenter = {
    x: Number((sumX / houses.length).toFixed(2)),
    z: Number((sumZ / houses.length).toFixed(2)),
  };
  const strictDistrict = findStrictDistrictAtPoint(actualCenter.x, actualCenter.z);
  const district = strictDistrict ?? getDistrictAtPoint(actualCenter.x, actualCenter.z);

  return {
    version: 1,
    mode: 'relocated',
    anchorCenter: actualCenter,
    districtId: district.id,
    districtNameAr: district.nameAr,
    districtNameEn: district.nameEn,
    validPlacement: allClear && strictDistrict !== null,
    houses,
  };
}

/**
 * Computes the Act VII house-emergence camera position, look-at target, and FOV directly from
 * the 10 houses' front-gate world normals (`+Z` rotated by each house's street-facing `yaw`),
 * guaranteeing ALL 10 houses stand inside the camera frustum with their front gates facing the lens.
 */
export function computeFrontGateEmergenceCamera(
  houses: ReadonlyArray<{ x: number; y?: number; z: number; yaw: number }>,
  viewportAspect = 16 / 9
): EmergenceCameraFraming {
  if (houses.length === 0) {
    return {
      position: { x: -130, y: 62, z: 215 },
      target: { x: -130, y: 5, z: 85 },
      fov: 48,
      frontNormal: { x: 0, y: 0, z: 1 },
      centroid: { x: -130, y: 1.5, z: 85 },
    };
  }

  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let normX = 0;
  let normZ = 0;

  for (const h of houses) {
    sumX += h.x;
    sumY += typeof h.y === 'number' ? h.y : getTerrainGroundHeight(h.x, h.z);
    sumZ += h.z;
    normX += Math.sin(h.yaw);
    normZ += Math.cos(h.yaw);
  }

  const count = houses.length;
  const cx = sumX / count;
  const cy = sumY / count;
  const cz = sumZ / count;

  const nLen = Math.hypot(normX, normZ) || 1;
  const fx = normX / nLen;
  const fz = normZ / nLen;
  // Camera right vector orthogonal to front-gate normal in XZ plane
  const rx = fz;
  const rz = -fx;

  // Project every house onto camera right & front axes so all 10 houses fit inside horizontal & vertical FOV
  let maxRightSpan = 18;
  let maxDepthBehind = 12;
  let maxFrontOffset = 12;
  for (const h of houses) {
    const dx = h.x - cx;
    const dz = h.z - cz;
    const projRight = Math.abs(dx * rx + dz * rz) + 8.5;
    const projFront = dx * fx + dz * fz;
    if (projRight > maxRightSpan) maxRightSpan = projRight;
    if (-projFront + 8.5 > maxDepthBehind) maxDepthBehind = -projFront + 8.5;
    if (projFront + 8.5 > maxFrontOffset) maxFrontOffset = projFront + 8.5;
  }

  const aspect =
    Number.isFinite(viewportAspect) && viewportAspect > 0.2 ? viewportAspect : 16 / 9;
  const fovDeg = aspect < 1 ? 54 : 48;
  const vFovRad = (fovDeg * Math.PI) / 180;
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

  // Margin factor 1.24 guarantees clean breathing room around the outermost front/back houses
  const reqHorizDist = (maxRightSpan * 1.24) / Math.max(0.28, Math.tan(hFovRad / 2));
  const reqDepthDist = maxFrontOffset + Math.max(76, maxDepthBehind * 2.1);
  const standOffDist = Math.max(106, reqHorizDist, reqDepthDist);

  // Subtle ~10% lateral framing bias keeps perspective rich without losing frontal gate alignment
  const camX = cx + fx * standOffDist + rx * (standOffDist * 0.08);
  const camZ = cz + fz * standOffDist + rz * (standOffDist * 0.08);
  const groundAtCam = getTerrainGroundHeight(camX, camZ);
  const camY = Math.max(groundAtCam + 18, cy + Math.max(46, standOffDist * 0.42));

  return {
    position: {
      x: Number(camX.toFixed(2)),
      y: Number(camY.toFixed(2)),
      z: Number(camZ.toFixed(2)),
    },
    target: {
      x: Number(cx.toFixed(2)),
      y: Number((cy + 3.8).toFixed(2)),
      z: Number(cz.toFixed(2)),
    },
    fov: fovDeg,
    frontNormal: {
      x: Number(fx.toFixed(5)),
      y: 0,
      z: Number(fz.toFixed(5)),
    },
    centroid: {
      x: Number(cx.toFixed(2)),
      y: Number(cy.toFixed(2)),
      z: Number(cz.toFixed(2)),
    },
  };
}

/**
 * Translates an array of placed resident elements by `(deltaX, deltaZ)`, resolves terrain ground Y,
 * and updates each house's front-gate yaw toward the closest street.
 */
export function relocateResidentGroupPlacements<
  T extends { x: number; z: number; region?: RegionId }
>(items: readonly T[], deltaX: number, deltaZ: number) {
  return items.map((item) => {
    const nx = Number(Math.max(-700, Math.min(700, item.x + deltaX)).toFixed(2));
    const nz = Number(Math.max(58, Math.min(748, item.z + deltaZ)).toFixed(2));
    const ny = getTerrainGroundHeight(nx, nz);
    const gate = solveFrontGateOrientation(nx, nz, item.region ?? 'south');
    return {
      x: nx,
      y: ny,
      z: nz,
      rotationY: gate.yaw,
      nearestRoadId: gate.nearestRoadId,
      districtId: gate.district.id,
      districtNameAr: gate.district.nameAr,
    };
  });
}

export interface DynamicGroupMemberInput {
  elementId: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  region?: RegionId;
}

export interface DynamicGroupMoveMemberResult {
  elementId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  nearestRoadId: string;
  streetPoint: Point2D;
  frontNormal: { x: number; y: number; z: number };
  districtId: DistrictId | null;
  slotId: string;
  clear: boolean;
}

export interface DynamicGroupMoveLayout {
  kind: 'resident-group';
  groupId: string;
  groupName: string;
  houseCount: number;
  anchorCenter: Point2D;
  districtId: DistrictId | null;
  districtNameAr: string;
  districtNameEn: string;
  validPlacement: boolean;
  rejectionReason?: string;
  members: DynamicGroupMoveMemberResult[];
}

function overlapsObstacleBoxes(
  x: number,
  z: number,
  width: number,
  depth: number,
  boxes: ReadonlyArray<{ x: number; z: number; width: number; depth: number }>,
  edgeMargin = 2.0
): boolean {
  const hw = width * 0.5 + edgeMargin;
  const hd = depth * 0.5 + edgeMargin;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const bhw = b.width * 0.5 + edgeMargin;
    const bhd = b.depth * 0.5 + edgeMargin;
    if (Math.abs(x - b.x) < hw + bhw - 0.01 && Math.abs(z - b.z) < hd + bhd - 0.01) {
      return true;
    }
  }
  return false;
}

function resolveDynamicMemberPlot(
  targetX: number,
  targetZ: number,
  width: number,
  depth: number,
  placedSiblings: ReadonlyArray<{ x: number; z: number; width: number; depth: number }>,
  externalObstacles: ReadonlyArray<{ x: number; z: number; width: number; depth: number }>,
  snapClear: boolean
): { x: number; z: number; district: DistrictDefinition | null; clear: boolean } {
  const halfMax = Math.max(width, depth) * 0.5;
  const roadRadius = Math.max(6, halfMax);
  const fp = { width, depth };

  const isSpotValid = (cx: number, cz: number): DistrictDefinition | null => {
    const dist = isFootprintStrictlyInDistrict(cx, cz, fp);
    if (!dist) return null;
    if (!isHousePlotClearSouth(cx, cz, roadRadius)) return null;
    if (overlapsObstacleBoxes(cx, cz, width, depth, placedSiblings, 1.4)) return null;
    if (overlapsObstacleBoxes(cx, cz, width, depth, externalObstacles, 1.4)) return null;
    return dist;
  };

  const rx = Number(targetX.toFixed(2));
  const rz = Number(targetZ.toFixed(2));
  const direct = isSpotValid(rx, rz);
  if (direct) {
    return { x: rx, z: rz, district: direct, clear: true };
  }

  if (snapClear) {
    for (let r = 4.0; r <= 44; r += 4.0) {
      const steps = 16;
      for (let k = 0; k < steps; k++) {
        const ang = (k / steps) * Math.PI * 2;
        const cx = Number((rx + Math.cos(ang) * r).toFixed(2));
        const cz = Number((rz + Math.sin(ang) * r).toFixed(2));
        const hit = isSpotValid(cx, cz);
        if (hit) {
          return { x: cx, z: cz, district: hit, clear: true };
        }
      }
    }
  }

  return {
    x: rx,
    z: rz,
    district: isFootprintStrictlyInDistrict(rx, rz, fp),
    clear: false,
  };
}

/**
 * Translates an entire built house group of ANY size (`1..N` houses) cleanly across
 * recognized South River City districts, preserving road/obstacle clearance, strictly
 * rejecting non-district regions, and re-orienting every house's front gate (+Z)
 * toward its nearest street.
 */
export function relocateDynamicHouseGroup(
  groupId: string,
  groupName: string,
  members: ReadonlyArray<DynamicGroupMemberInput>,
  targetCenterX: number,
  targetCenterZ: number,
  options?: {
    snapClearOfRoads?: boolean;
    externalObstacles?: ReadonlyArray<{ x: number; z: number; width: number; depth: number }>;
  }
): DynamicGroupMoveLayout {
  if (members.length === 0) {
    const hit = findStrictDistrictAtPoint(targetCenterX, targetCenterZ);
    return {
      kind: 'resident-group',
      groupId,
      groupName,
      houseCount: 0,
      anchorCenter: { x: Number(targetCenterX.toFixed(2)), z: Number(targetCenterZ.toFixed(2)) },
      districtId: hit?.id ?? null,
      districtNameAr: hit?.nameAr ?? 'خارج الأحياء المعتمدة',
      districtNameEn: hit?.nameEn ?? 'Outside Recognized Districts',
      validPlacement: false,
      rejectionReason: 'لا توجد منازل في هذه المجموعة لنقلها.',
      members: [],
    };
  }

  let origSumX = 0;
  let origSumZ = 0;
  for (const m of members) {
    origSumX += m.x;
    origSumZ += m.z;
  }
  const origCx = origSumX / members.length;
  const origCz = origSumZ / members.length;
  const dx = targetCenterX - origCx;
  const dz = targetCenterZ - origCz;

  const snapClear = options?.snapClearOfRoads ?? true;
  const externalObstacles = options?.externalObstacles ?? [];
  const placedSiblings: Array<{ x: number; z: number; width: number; depth: number }> = [];

  let allClear = true;
  const movedMembers: DynamicGroupMoveMemberResult[] = [];

  for (const m of members) {
    const resolved = resolveDynamicMemberPlot(
      m.x + dx,
      m.z + dz,
      m.width,
      m.depth,
      placedSiblings,
      externalObstacles,
      snapClear
    );
    if (!resolved.clear || !resolved.district) {
      allClear = false;
    }
    placedSiblings.push({
      x: resolved.x,
      z: resolved.z,
      width: m.width,
      depth: m.depth,
    });

    const gate = solveFrontGateOrientation(resolved.x, resolved.z, 'south');
    movedMembers.push({
      elementId: m.elementId,
      x: resolved.x,
      y: getTerrainGroundHeight(resolved.x, resolved.z),
      z: resolved.z,
      yaw: gate.yaw,
      width: m.width,
      depth: m.depth,
      nearestRoadId: gate.nearestRoadId,
      streetPoint: gate.streetPoint,
      frontNormal: gate.frontNormal,
      districtId: resolved.district?.id ?? null,
      slotId: `cluster-south-${Math.round(resolved.x * 10)}_${Math.round(resolved.z * 10)}`,
      clear: resolved.clear && resolved.district !== null,
    });
  }

  let sumX = 0;
  let sumZ = 0;
  for (const m of movedMembers) {
    sumX += m.x;
    sumZ += m.z;
  }
  const actualCenter: Point2D = {
    x: Number((sumX / movedMembers.length).toFixed(2)),
    z: Number((sumZ / movedMembers.length).toFixed(2)),
  };

  const centerDistrict = findStrictDistrictAtPoint(actualCenter.x, actualCenter.z);
  const firstMemberDistrictId = movedMembers.find((m) => m.districtId !== null)?.districtId ?? null;
  const resolvedDistrict =
    centerDistrict ?? (firstMemberDistrictId ? DISTRICT_BY_ID[firstMemberDistrictId] : null);

  const validPlacement = allClear && centerDistrict !== null;
  let rejectionReason: string | undefined;
  if (!centerDistrict) {
    rejectionReason = 'مرفوض: الموقع خارج نطاق الأحياء الثمانية المعتمدة.';
  } else if (!allClear) {
    rejectionReason =
      'تحذير: بعض المنازل تقع خارج حدود الحي أو تتعارض مع شارع/جسر/مبنى آخر.';
  }

  return {
    kind: 'resident-group',
    groupId,
    groupName,
    houseCount: movedMembers.length,
    anchorCenter: actualCenter,
    districtId: resolvedDistrict?.id ?? null,
    districtNameAr: resolvedDistrict?.nameAr ?? 'خارج الأحياء المعتمدة',
    districtNameEn: resolvedDistrict?.nameEn ?? 'Outside Recognized Districts',
    validPlacement,
    rejectionReason,
    members: movedMembers,
  };
}
