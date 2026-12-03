import { ElementSummary, WorldPosition } from '../../api/APIContract';
import {
  BRIDGE_ZONES,
  MAIN_BRIDGE,
  NORTH_HIGHWAY_END,
  NORTH_HIGHWAY_START,
  ROAD_POLYLINES,
  WORLD_DIMENSIONS,
  getRiverCenterZ,
  getTerrainGroundHeight,
} from '../../data/worldConfig';
import { clamp01, dampScalar, lerp } from './AnimationCore';

export interface TourStageSpec {
  id: string;
  label: string;
  normalizedEnd: number;
  fov: number;
  speedMultiplier: number;
}

export interface TourWaypoint {
  stageId: string;
  position: WorldPosition;
  target: WorldPosition;
  fov: number;
  speedMultiplier: number;
}

export interface SampledTourSample {
  position: WorldPosition;
  target: WorldPosition;
  fov: number;
  speedMultiplier: number;
  stageId: string;
  stageLabel: string;
}

export interface ElementObstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
  topY: number;
}

export const TOUR_STAGES: TourStageSpec[] = [
  { id: 'opening-aerial', label: 'Aerial City Reveal', normalizedEnd: 0.12, fov: 47, speedMultiplier: 1.05 },
  { id: 'north-highway', label: 'North Reserve & Highway', normalizedEnd: 0.24, fov: 45, speedMultiplier: 0.96 },
  { id: 'river-follow', label: 'Winding River Corridor', normalizedEnd: 0.37, fov: 44, speedMultiplier: 0.92 },
  { id: 'main-bridge', label: 'Grand Main Bridge Orbit', normalizedEnd: 0.52, fov: 42, speedMultiplier: 0.78 },
  { id: 'south-city-landmarks', label: 'South River City Core', normalizedEnd: 0.67, fov: 41, speedMultiplier: 0.84 },
  { id: 'south-crescent', label: 'Outer Southern Crescent', normalizedEnd: 0.8, fov: 44, speedMultiplier: 0.96 },
  { id: 'boulevard-pass', label: 'South Corniche Boulevard', normalizedEnd: 0.91, fov: 43, speedMultiplier: 0.9 },
  { id: 'finale-pullback', label: 'Twin-Bank Horizon Finale', normalizedEnd: 1.0, fov: 47, speedMultiplier: 0.95 },
];

/**
 * Centripetal Catmull-Rom evaluation on 4 control points (alpha = 0.5)
 * preventing cusps and self-intersections on uneven segment lengths.
 */
function catmullRomCentripetalScalar(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t0: number,
  t1: number,
  t2: number,
  t3: number,
  t: number
): number {
  const a1 = ((t1 - t) / (t1 - t0)) * p0 + ((t - t0) / (t1 - t0)) * p1;
  const a2 = ((t2 - t) / (t2 - t1)) * p1 + ((t - t1) / (t2 - t1)) * p2;
  const a3 = ((t3 - t) / (t3 - t2)) * p2 + ((t - t2) / (t3 - t2)) * p3;

  const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
  const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;

  return ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
}

function evalClosedCatmullRomVec3(
  points: WorldPosition[],
  u: number,
  out: WorldPosition
): void {
  const n = points.length;
  const wrapped = ((u % 1) + 1) % 1;
  const scaled = wrapped * n;
  const seg = Math.floor(scaled) % n;
  const localT = scaled - Math.floor(scaled);

  const p0 = points[(seg - 1 + n) % n];
  const p1 = points[seg];
  const p2 = points[(seg + 1) % n];
  const p3 = points[(seg + 2) % n];

  const dist = (a: WorldPosition, b: WorldPosition): number => {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    return Math.max(Math.sqrt(Math.max(d, 0.05)), 0.15);
  };

  const t0 = 0;
  const t1 = t0 + dist(p0, p1);
  const t2 = t1 + dist(p1, p2);
  const t3 = t2 + dist(p2, p3);
  const t = lerp(t1, t2, localT);

  out.x = catmullRomCentripetalScalar(p0.x, p1.x, p2.x, p3.x, t0, t1, t2, t3, t);
  out.y = catmullRomCentripetalScalar(p0.y, p1.y, p2.y, p3.y, t0, t1, t2, t3, t);
  out.z = catmullRomCentripetalScalar(p0.z, p1.z, p2.z, p3.z, t0, t1, t2, t3, t);
}

function pickSouthLandmark(
  elements: ElementSummary[],
  preferredTypes: string[],
  preferQuadrant?: 'west' | 'center' | 'east'
): WorldPosition | null {
  const southUrban = elements.filter(
    (e) =>
      e.active &&
      e.region === 'south' &&
      !e.interaction?.isCameraDirector &&
      e.type !== 'main-central-bridge'
  );
  if (southUrban.length === 0) return null;

  const scoped =
    preferQuadrant === 'west'
      ? southUrban.filter((e) => e.placement.position.x < -120)
      : preferQuadrant === 'east'
        ? southUrban.filter((e) => e.placement.position.x > 120)
        : preferQuadrant === 'center'
          ? southUrban.filter((e) => Math.abs(e.placement.position.x) <= 180)
          : southUrban;

  const pool = scoped.length > 0 ? scoped : southUrban;
  for (const t of preferredTypes) {
    const hit = pool.find((e) => e.type === t);
    if (hit) return { ...hit.placement.position };
  }
  return { ...pool[0].placement.position };
}

function buildObstacleList(elements: ElementSummary[]): ElementObstacle[] {
  const obstacles: ElementObstacle[] = [];
  for (const el of elements) {
    if (!el.active || el.interaction?.isCameraDirector) continue;
    const isMainBridge = el.type === 'main-central-bridge';
    if (isMainBridge) {
      const mainSpec = BRIDGE_ZONES.find((b) => b.id === 'bridge-center');
      if (mainSpec) {
        for (const sign of [-1, 1]) {
          const offset = mainSpec.deckLength * 0.22 * sign;
          obstacles.push({
            x: mainSpec.centerX + mainSpec.axisX * offset,
            y: mainSpec.deckElevation,
            z: mainSpec.centerZ + mainSpec.axisZ * offset,
            radius: 16,
            topY: mainSpec.deckElevation + 30,
          });
        }
      }
      continue;
    }

    const r = Math.max(
      4.5,
      Math.hypot(el.placement.footprint.width, el.placement.footprint.depth) * 0.65
    );
    obstacles.push({
      x: el.placement.position.x,
      y: el.placement.position.y,
      z: el.placement.position.z,
      radius: r,
      topY: el.placement.position.y + 8.5,
    });
  }
  return obstacles;
}

export function applyCollisionAvoidance(
  pos: WorldPosition,
  obstacles: ElementObstacle[]
): WorldPosition {
  const maxHalfX = WORLD_DIMENSIONS.playableHalfWidth - 15;
  const maxHalfZ = WORLD_DIMENSIONS.playableHalfDepth - 15;

  const x = Math.max(-maxHalfX, Math.min(maxHalfX, pos.x));
  const z = Math.max(-maxHalfZ, Math.min(maxHalfZ, pos.z));
  const terrainY = getTerrainGroundHeight(x, z);
  const waterFloor = WORLD_DIMENSIONS.waterSurfaceY + 7.0;
  let safeY = Math.max(pos.y, terrainY + 5.8, waterFloor);

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const dist = Math.hypot(x - obs.x, z - obs.z);
    if (dist < obs.radius + 4) {
      const blend = 1 - clamp01(dist / (obs.radius + 4));
      const desiredClearY = obs.topY + 4.5;
      if (safeY < desiredClearY) {
        safeY = Math.max(safeY, lerp(safeY, desiredClearY, blend));
      }
    }
  }

  return { x, y: safeY, z };
}

export class CinematicTourSpline {
  private readonly samples: SampledTourSample[] = [];
  private readonly totalSamples = 360;
  private readonly obstacles: ElementObstacle[];
  private readonly scratchSample: SampledTourSample = {
    position: { x: 0, y: 120, z: 240 },
    target: { x: 0, y: 2, z: 0 },
    fov: 46,
    speedMultiplier: 1,
    stageId: 'opening-aerial',
    stageLabel: 'Aerial City Reveal',
  };

  constructor(activeElements: ElementSummary[]) {
    this.obstacles = buildObstacleList(activeElements);
    const waypoints = this.buildWaypoints(activeElements);
    this.bakeArcLengthLUT(waypoints);
  }

  public getSampleCount(): number {
    return this.samples.length;
  }

  public getStageForNormalizedProgress(u: number): TourStageSpec {
    const wrapped = ((u % 1) + 1) % 1;
    for (let i = 0; i < TOUR_STAGES.length; i++) {
      if (wrapped <= TOUR_STAGES[i].normalizedEnd) {
        return TOUR_STAGES[i];
      }
    }
    return TOUR_STAGES[TOUR_STAGES.length - 1];
  }

  public sampleAt(u: number): SampledTourSample {
    const wrapped = ((u % 1) + 1) % 1;
    const fIdx = wrapped * this.samples.length;
    const i0 = Math.floor(fIdx) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    const alpha = fIdx - Math.floor(fIdx);

    const a = this.samples[i0];
    const b = this.samples[i1];

    this.scratchSample.position.x = lerp(a.position.x, b.position.x, alpha);
    this.scratchSample.position.y = lerp(a.position.y, b.position.y, alpha);
    this.scratchSample.position.z = lerp(a.position.z, b.position.z, alpha);

    this.scratchSample.target.x = lerp(a.target.x, b.target.x, alpha);
    this.scratchSample.target.y = lerp(a.target.y, b.target.y, alpha);
    this.scratchSample.target.z = lerp(a.target.z, b.target.z, alpha);

    this.scratchSample.fov = lerp(a.fov, b.fov, alpha);
    this.scratchSample.speedMultiplier = lerp(a.speedMultiplier, b.speedMultiplier, alpha);
    this.scratchSample.stageId = alpha < 0.5 ? a.stageId : b.stageId;
    this.scratchSample.stageLabel = alpha < 0.5 ? a.stageLabel : b.stageLabel;

    return this.scratchSample;
  }

  public sampleAtTime(timeSeconds: number, durationSeconds = 68): SampledTourSample {
    const safeDur = Math.max(0.1, durationSeconds);
    const u = ((timeSeconds / safeDur) % 1 + 1) % 1;
    return this.sampleAt(u);
  }

  private buildWaypoints(elements: ElementSummary[]): TourWaypoint[] {
    const mainBridge = MAIN_BRIDGE;
    const rzWest = getRiverCenterZ(-410);
    const rzMid = getRiverCenterZ(-165);
    const rzMain = mainBridge.centerZ;

    const westHubSpot = pickSouthLandmark(elements, ['house', 'modern-villa', 'cafe'], 'west') ?? {
      x: -440,
      y: getTerrainGroundHeight(-440, 235),
      z: 235,
    };
    const centralCivicSpot = pickSouthLandmark(
      elements,
      ['cafe', 'shop', 'modern-villa', 'house'],
      'center'
    ) ?? {
      x: 24,
      y: getTerrainGroundHeight(24, 385),
      z: 385,
    };
    const eastGardenSpot = pickSouthLandmark(elements, ['house', 'cafe', 'tree'], 'east') ?? {
      x: 475,
      y: getTerrainGroundHeight(475, 265),
      z: 265,
    };

    const corniche = ROAD_POLYLINES.find((r) => r.id === 'south-corniche-boulevard');
    const cPtWest = corniche?.points[2] ?? { x: -475, z: 92 };
    const cPtMid = corniche?.points[Math.floor((corniche?.points.length ?? 6) / 2)] ?? {
      x: -20,
      z: 175,
    };
    const cPtEast = corniche?.points[Math.max(0, (corniche?.points.length ?? 8) - 3)] ?? {
      x: 505,
      z: 138,
    };

    const hwMidX = lerp(NORTH_HIGHWAY_START.x, NORTH_HIGHWAY_END.x, 0.42);
    const hwMidZ = lerp(NORTH_HIGHWAY_START.z, NORTH_HIGHWAY_END.z, 0.42);

    return [
      // Stage 1: Wide Aerial Opening Reveal over South City, Bridge & North Expressway
      {
        stageId: 'opening-aerial',
        position: { x: -230, y: 205, z: 430 },
        target: { x: 10, y: 6, z: 45 },
        fov: 47,
        speedMultiplier: 1.05,
      },
      {
        stageId: 'opening-aerial',
        position: { x: -340, y: 140, z: 120 },
        target: { x: hwMidX, y: 4, z: hwMidZ },
        fov: 46,
        speedMultiplier: 1.0,
      },

      // Stage 2: Open Green North Reserve & Long Straight International Highway
      {
        stageId: 'north-highway',
        position: { x: hwMidX - 110, y: 78, z: hwMidZ + 60 },
        target: { x: NORTH_HIGHWAY_END.x * 0.72, y: 2, z: NORTH_HIGHWAY_END.z * 0.72 },
        fov: 45,
        speedMultiplier: 0.96,
      },
      {
        stageId: 'north-highway',
        position: { x: hwMidX + 85, y: 54, z: -220 },
        target: { x: NORTH_HIGHWAY_START.x, y: 4, z: NORTH_HIGHWAY_START.z - 60 },
        fov: 44,
        speedMultiplier: 0.94,
      },

      // Stage 3: Winding River Low Follow-Cam
      {
        stageId: 'river-follow',
        position: { x: -410, y: 20, z: rzWest + 14 },
        target: { x: -210, y: 2.5, z: getRiverCenterZ(-210) },
        fov: 44,
        speedMultiplier: 0.92,
      },
      {
        stageId: 'river-follow',
        position: { x: -165, y: 17, z: rzMid + 10 },
        target: { x: mainBridge.centerX, y: 9, z: rzMain },
        fov: 43,
        speedMultiplier: 0.88,
      },

      // Stage 4: Grand Main Central Bridge & South Border Checkpoint Hero Orbit
      {
        stageId: 'main-bridge',
        position: { x: mainBridge.centerX - 66, y: 34, z: rzMain + 56 },
        target: { x: mainBridge.centerX, y: 10, z: rzMain },
        fov: 42,
        speedMultiplier: 0.78,
      },
      {
        stageId: 'main-bridge',
        position: { x: mainBridge.centerX - 54, y: 44, z: rzMain - 48 },
        target: { x: mainBridge.centerX, y: 12, z: rzMain },
        fov: 42,
        speedMultiplier: 0.76,
      },
      {
        stageId: 'main-bridge',
        position: { x: mainBridge.centerX + 74, y: 38, z: rzMain + 52 },
        target: { x: mainBridge.southEnd.x, y: 6, z: mainBridge.southEnd.z + 18 },
        fov: 42,
        speedMultiplier: 0.8,
      },

      // Stage 5: South River City Civic Core & Waterfront Blocks
      {
        stageId: 'south-city-landmarks',
        position: { x: centralCivicSpot.x + 58, y: 34, z: centralCivicSpot.z + 55 },
        target: { x: centralCivicSpot.x, y: centralCivicSpot.y + 3, z: centralCivicSpot.z },
        fov: 41,
        speedMultiplier: 0.84,
      },
      {
        stageId: 'south-city-landmarks',
        position: { x: eastGardenSpot.x - 42, y: 30, z: eastGardenSpot.z + 58 },
        target: { x: eastGardenSpot.x, y: eastGardenSpot.y + 2.5, z: eastGardenSpot.z },
        fov: 41,
        speedMultiplier: 0.84,
      },

      // Stage 6: Outer Southern Crescent Sweep & West Harbor Hub
      {
        stageId: 'south-crescent',
        position: { x: 260, y: 44, z: 545 },
        target: { x: 16, y: 3, z: 465 },
        fov: 44,
        speedMultiplier: 0.96,
      },
      {
        stageId: 'south-crescent',
        position: { x: westHubSpot.x - 40, y: 34, z: westHubSpot.z + 95 },
        target: { x: westHubSpot.x, y: westHubSpot.y + 2.5, z: westHubSpot.z },
        fov: 43,
        speedMultiplier: 0.9,
      },

      // Stage 7: Smooth Pass Along Redesigned South Corniche Boulevard
      {
        stageId: 'boulevard-pass',
        position: { x: cPtWest.x + 85, y: 18, z: cPtWest.z + 45 },
        target: { x: cPtMid.x, y: 4.0, z: cPtMid.z + 20 },
        fov: 43,
        speedMultiplier: 0.9,
      },
      {
        stageId: 'boulevard-pass',
        position: { x: cPtMid.x + 95, y: 20, z: cPtMid.z + 40 },
        target: { x: cPtEast.x, y: 4.5, z: cPtEast.z + 15 },
        fov: 44,
        speedMultiplier: 0.95,
      },

      // Stage 8: Elevated Twin-Bank Horizon Finale
      {
        stageId: 'finale-pullback',
        position: { x: 245, y: 128, z: 410 },
        target: { x: 15, y: 6, z: 25 },
        fov: 46,
        speedMultiplier: 0.96,
      },
      {
        stageId: 'finale-pullback',
        position: { x: 20, y: 245, z: 545 },
        target: { x: 0, y: 4, z: 10 },
        fov: 47,
        speedMultiplier: 1.0,
      },
    ];
  }

  private bakeArcLengthLUT(waypoints: TourWaypoint[]): void {
    const rawPositions = waypoints.map((w) => w.position);
    const rawTargets = waypoints.map((w) => w.target);

    const fineCount = 600;
    const finePos: WorldPosition[] = [];
    const fineTarget: WorldPosition[] = [];
    const cumLengths: number[] = [0];
    let totalLen = 0;

    for (let i = 0; i < fineCount; i++) {
      const u = i / fineCount;
      const p: WorldPosition = { x: 0, y: 0, z: 0 };
      const t: WorldPosition = { x: 0, y: 0, z: 0 };
      evalClosedCatmullRomVec3(rawPositions, u, p);
      evalClosedCatmullRomVec3(rawTargets, u, t);
      const safeP = applyCollisionAvoidance(p, this.obstacles);
      finePos.push(safeP);
      fineTarget.push(t);

      if (i > 0) {
        const prev = finePos[i - 1];
        totalLen += Math.hypot(safeP.x - prev.x, safeP.y - prev.y, safeP.z - prev.z);
        cumLengths.push(totalLen);
      }
    }
    const closingSeg = Math.hypot(
      finePos[0].x - finePos[fineCount - 1].x,
      finePos[0].y - finePos[fineCount - 1].y,
      finePos[0].z - finePos[fineCount - 1].z
    );
    totalLen += closingSeg;

    const wpCount = waypoints.length;
    let fineCursor = 0;
    for (let i = 0; i < this.totalSamples; i++) {
      const u = i / this.totalSamples;
      const targetDist = u * totalLen;

      while (fineCursor < fineCount - 1 && cumLengths[fineCursor + 1] < targetDist) {
        fineCursor += 1;
      }

      const d0 = cumLengths[fineCursor];
      const d1 = fineCursor < fineCount - 1 ? cumLengths[fineCursor + 1] : totalLen;
      const segLen = Math.max(0.0001, d1 - d0);
      const localAlpha = clamp01((targetDist - d0) / segLen);

      const pA = finePos[fineCursor];
      const pB = finePos[(fineCursor + 1) % fineCount];
      const tA = fineTarget[fineCursor];
      const tB = fineTarget[(fineCursor + 1) % fineCount];

      const wpPos = ((fineCursor + localAlpha) / fineCount) * wpCount;
      const wi0 = Math.floor(wpPos) % wpCount;
      const wi1 = (wi0 + 1) % wpCount;
      const wAlpha = wpPos - Math.floor(wpPos);
      const stage = this.getStageForNormalizedProgress(u);

      this.samples.push({
        position: {
          x: lerp(pA.x, pB.x, localAlpha),
          y: lerp(pA.y, pB.y, localAlpha),
          z: lerp(pA.z, pB.z, localAlpha),
        },
        target: {
          x: lerp(tA.x, tB.x, localAlpha),
          y: lerp(tA.y, tB.y, localAlpha),
          z: lerp(tA.z, tB.z, localAlpha),
        },
        fov: lerp(waypoints[wi0].fov, waypoints[wi1].fov, wAlpha),
        speedMultiplier: lerp(waypoints[wi0].speedMultiplier, waypoints[wi1].speedMultiplier, wAlpha),
        stageId: stage.id,
        stageLabel: stage.label,
      });
    }
  }
}

export function dampCameraPose(
  current: { position: WorldPosition; target: WorldPosition; fov: number },
  desired: { position: WorldPosition; target: WorldPosition; fov: number },
  lambda: number,
  dt: number
): void {
  current.position.x = dampScalar(current.position.x, desired.position.x, lambda, dt);
  current.position.y = dampScalar(current.position.y, desired.position.y, lambda, dt);
  current.position.z = dampScalar(current.position.z, desired.position.z, lambda, dt);

  current.target.x = dampScalar(current.target.x, desired.target.x, lambda, dt);
  current.target.y = dampScalar(current.target.y, desired.target.y, lambda, dt);
  current.target.z = dampScalar(current.target.z, desired.target.z, lambda, dt);

  current.fov = dampScalar(current.fov, desired.fov, lambda, dt);
}
