import {
  BRIDGE_ZONES,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  RoadPolylineDef,
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
} from '../data/worldConfig';

export interface RoadLampPlacement {
  x: number;
  y: number;
  z: number;
  /** Y-axis rotation so local +X arm points inward toward roadway center. */
  rotY: number;
  tier: 'arterial' | 'secondary';
}

export interface ExcludeCircle {
  x: number;
  z: number;
  radius: number;
}

export interface ComputeRoadLampsOptions {
  polylines?: RoadPolylineDef[];
  spacingMeters?: number;
  minLampSpacing?: number;
  excludeCircles?: ExcludeCircle[];
  getGroundHeight?: (x: number, z: number) => number;
  maxCount?: number;
}

function distToPolyline(x: number, z: number, road: RoadPolylineDef): number {
  let minDist = Infinity;
  for (let i = 0; i < road.points.length - 1; i++) {
    const a = road.points[i];
    const b = road.points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t =
      lenSq === 0
        ? 0
        : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
    const d = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/**
 * Pure deterministic placement planner for instanced roadside streetlamps.
 * Places lamps outside arterial & secondary road curbs while avoiding river,
 * bridge zones, roundabouts, cross-street asphalt, and checkpoint zones.
 */
export function computeRoadLampPlacements(
  options: ComputeRoadLampsOptions = {}
): RoadLampPlacement[] {
  const polylines = options.polylines ?? ROAD_POLYLINES;
  const spacingMeters = options.spacingMeters ?? 54;
  const minLampSpacing = options.minLampSpacing ?? 26;
  const excludeCircles = options.excludeCircles ?? [];
  const getGroundHeight = options.getGroundHeight ?? (() => 1.4);
  const maxCount = options.maxCount ?? 180;

  const placements: RoadLampPlacement[] = [];
  let globalSideToggle = 0;

  for (const road of polylines) {
    if (road.tier !== 'arterial' && road.tier !== 'secondary') continue;
    if (road.points.length < 2) continue;

    const curbPad = road.tier === 'arterial' ? 1.4 : 1.15;
    const lateralDist = road.width * 0.5 + curbPad;

    let distSinceLast = spacingMeters * 0.5;

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLen = Math.hypot(segDx, segDz);
      if (segLen < 1) continue;

      const tx = segDx / segLen;
      const tz = segDz / segLen;
      const nx = -tz;
      const nz = tx;

      let cursor = 0;
      while (cursor < segLen) {
        const needed = spacingMeters - distSinceLast;
        if (cursor + needed > segLen) {
          distSinceLast += segLen - cursor;
          break;
        }
        cursor += needed;
        distSinceLast = 0;

        if (placements.length >= maxCount) return placements;

        const side = (globalSideToggle++ % 2 === 0 ? 1 : -1) as 1 | -1;
        const px = a.x + tx * cursor + nx * side * lateralDist;
        const pz = a.z + tz * cursor + nz * side * lateralDist;

        // 1. Stay inside playable world bounds
        if (
          Math.abs(px) > WORLD_DIMENSIONS.playableHalfWidth - 10 ||
          Math.abs(pz) > WORLD_DIMENSIONS.playableHalfDepth - 10
        ) {
          continue;
        }

        // 2. Keep clear of river channel & esplanade
        const rz = getRiverCenterZ(px);
        if (Math.abs(pz - rz) < getRiverBankHalfWidth(px) + 6) {
          continue;
        }

        // 3. Keep clear of protected bridge exclusion zones
        let insideBridge = false;
        for (const bz of BRIDGE_ZONES) {
          const bnd = bz.exclusionBounds;
          if (
            px >= bnd.minX - 6 &&
            px <= bnd.maxX + 6 &&
            pz >= bnd.minZ - 6 &&
            pz <= bnd.maxZ + 6
          ) {
            insideBridge = true;
            break;
          }
        }
        if (insideBridge) continue;

        // 4. Keep clear of roundabouts
        let insideRoundabout = false;
        for (const rb of ROAD_ROUNDABOUTS) {
          if (Math.hypot(px - rb.center.x, pz - rb.center.z) < rb.radius + rb.roadWidth * 0.5 + 5) {
            insideRoundabout = true;
            break;
          }
        }
        if (insideRoundabout) continue;

        // 5. Never stand on asphalt of any other intersecting road
        let onOtherRoad = false;
        for (const other of polylines) {
          if (other.id === road.id) continue;
          if (distToPolyline(px, pz, other) < other.width * 0.5 + 1.8) {
            onOtherRoad = true;
            break;
          }
        }
        if (onOtherRoad) continue;

        // 6. Respect caller exclusion zones (checkpoints, etc.)
        let excluded = false;
        for (const ex of excludeCircles) {
          if (Math.hypot(px - ex.x, pz - ex.z) < ex.radius) {
            excluded = true;
            break;
          }
        }
        if (excluded) continue;

        // 7. Enforce spacing against previously placed streetlamps
        let tooClose = false;
        for (const prev of placements) {
          if (Math.hypot(px - prev.x, pz - prev.z) < minLampSpacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Arm (+X local) should face inward toward road centerline: (-side * nx, -side * nz)
        const inX = -side * nx;
        const inZ = -side * nz;
        const rotY = Math.atan2(-inZ, inX);

        placements.push({
          x: Number(px.toFixed(2)),
          y: Number(getGroundHeight(px, pz).toFixed(3)),
          z: Number(pz.toFixed(2)),
          rotY: Number(rotY.toFixed(4)),
          tier: road.tier,
        });
      }
    }
  }

  return placements;
}
