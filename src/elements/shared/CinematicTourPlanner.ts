import { ElementSummary, WorldPosition } from '../../api/APIContract';
import {
  BRIDGE_ZONES,
  NEIGHBORHOODS,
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
  { id: 'woodlands', label: 'Northwest Woodlands', normalizedEnd: 0.24, fov: 45, speedMultiplier: 0.95 },
  { id: 'river-follow', label: 'Winding River Corridor', normalizedEnd: 0.37, fov: 44, speedMultiplier: 0.92 },
  { id: 'main-bridge', label: 'Grand Main Bridge Orbit', normalizedEnd: 0.52, fov: 42, speedMultiplier: 0.78 },
  { id: 'urban-districts', label: 'Districts & Landmarks', normalizedEnd: 0.67, fov: 41, speedMultiplier: 0.82 },
  { id: 'secondary-bridges', label: 'East & West Crossings', normalizedEnd: 0.8, fov: 44, speedMultiplier: 1.0 },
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

function pickDistrictLandmark(
  elements: ElementSummary[],
  neighborhoodId: string,
  preferredTypes: string[]
): WorldPosition | null {
  const inDistrict = elements.filter(
    (e) =>
      e.active &&
      e.neighborhood === neighborhoodId &&
      !e.interaction?.isCameraDirector &&
      e.type !== 'main-central-bridge' &&
      e.type !== 'west-secondary-bridge' &&
      e.type !== 'east-secondary-bridge'
  );
  if (inDistrict.length === 0) return null;

  for (const t of preferredTypes) {
    const hit = inDistrict.find((e) => e.type === t);
    if (hit) return { ...hit.placement.position };
  }
  return { ...inDistrict[0].placement.position };
}

function buildObstacleList(elements: ElementSummary[]): ElementObstacle[] {
  const obstacles: ElementObstacle[] = [];
  for (const el of elements) {
    if (!el.active || el.interaction?.isCameraDirector) continue;
    const isMainBridge = el.type === 'main-central-bridge';
    const isBridge =
      isMainBridge || el.type === 'west-secondary-bridge' || el.type === 'east-secondary-bridge';
    if (isBridge) {
      // Main bridge pylons rise ~28m above bank
      const mainSpec = BRIDGE_ZONES.find((b) => b.id === 'bridge-center');
      if (isMainBridge && mainSpec) {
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

    const r = Math.max(4.5, Math.hypot(el.placement.footprint.width, el.placement.footprint.depth) * 0.65);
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
    const westBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-west')!;
    const mainBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;
    const eastBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-east')!;

    const northQuiet = NEIGHBORHOODS.find((n) => n.id === 'north-quiet')!;
    const northMarket = NEIGHBORHOODS.find((n) => n.id === 'north-market')!;
    const southCafes = NEIGHBORHOODS.find((n) => n.id === 'south-cafes')!;
    const southPalms = NEIGHBORHOODS.find((n) => n.id === 'south-palms')!;

    const marketSpot = pickDistrictLandmark(elements, 'north-market', ['cafe', 'shop']) ?? {
      x: 175,
      y: northMarket.elevation,
      z: -210,
    };
    const cafesSpot = pickDistrictLandmark(elements, 'south-cafes', ['cafe', 'lantern-fountain']) ?? {
      x: 520,
      y: southCafes.elevation,
      z: 270,
    };
    const palmsSpot = pickDistrictLandmark(elements, 'south-palms', [
      'courtyard-fountain',
      'lantern-pavilion',
      'tree',
    ]) ?? {
      x: -165,
      y: southPalms.elevation,
      z: 245,
    };

    const corniche = ROAD_POLYLINES.find((r) => r.id === 'south-corniche-boulevard');
    const cPt1 = corniche?.points[2] ?? { x: -460, z: 165 };
    const cPt2 = corniche?.points[4] ?? { x: 25, z: 175 };
    const cPt3 = corniche?.points[6] ?? { x: 475, z: 205 };

    const rzWest = getRiverCenterZ(-390);
    const rzMid = getRiverCenterZ(-165);
    const rzMain = mainBridge.centerZ;
    const rzEast = eastBridge.centerZ;
    const rzWestBridge = westBridge.centerZ;

    return [
      // Stage 1: Wide Aerial Opening Reveal
      {
        stageId: 'opening-aerial',
        position: { x: -240, y: 205, z: 420 },
        target: { x: 0, y: 6, z: 25 },
        fov: 47,
        speedMultiplier: 1.05,
      },
      {
        stageId: 'opening-aerial',
        position: { x: -410, y: 128, z: 215 },
        target: { x: -290, y: 5, z: -90 },
        fov: 46,
        speedMultiplier: 1.0,
      },

      // Stage 2: Northwest Green Woodlands & Quiet Gardens
      {
        stageId: 'woodlands',
        position: { x: -515, y: 62, z: -155 },
        target: { x: -575, y: northQuiet.elevation + 3, z: -315 },
        fov: 45,
        speedMultiplier: 0.95,
      },
      {
        stageId: 'woodlands',
        position: { x: -620, y: 46, z: -330 },
        target: { x: -495, y: northQuiet.elevation + 2, z: -210 },
        fov: 45,
        speedMultiplier: 0.92,
      },

      // Stage 3: Winding River Low Follow-Cam
      {
        stageId: 'river-follow',
        position: { x: -390, y: 19, z: rzWest + 14 },
        target: { x: -230, y: 2.5, z: getRiverCenterZ(-230) },
        fov: 44,
        speedMultiplier: 0.92,
      },
      {
        stageId: 'river-follow',
        position: { x: -165, y: 16, z: rzMid + 10 },
        target: { x: mainBridge.centerX, y: 9, z: rzMain },
        fov: 43,
        speedMultiplier: 0.88,
      },

      // Stage 4: Grand Main Central Bridge Hero Orbit (stays outside 28m pylons)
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
        position: { x: mainBridge.centerX + 74, y: 38, z: rzMain - 58 },
        target: { x: mainBridge.centerX, y: 9, z: rzMain },
        fov: 42,
        speedMultiplier: 0.8,
      },

      // Stage 5: Urban Districts & Real Active Landmarks
      {
        stageId: 'urban-districts',
        position: { x: marketSpot.x - 28, y: 26, z: marketSpot.z + 44 },
        target: { x: marketSpot.x, y: marketSpot.y + 2.5, z: marketSpot.z },
        fov: 41,
        speedMultiplier: 0.82,
      },
      {
        stageId: 'urban-districts',
        position: { x: cafesSpot.x - 42, y: 28, z: cafesSpot.z + 46 },
        target: { x: cafesSpot.x, y: cafesSpot.y + 2.2, z: cafesSpot.z },
        fov: 41,
        speedMultiplier: 0.82,
      },

      // Stage 6: Contrasting Secondary Bridges (East high diagonal -> West harbor arch)
      {
        stageId: 'secondary-bridges',
        position: { x: eastBridge.centerX + 72, y: 48, z: rzEast - 62 },
        target: { x: eastBridge.centerX, y: 3, z: rzEast },
        fov: 44,
        speedMultiplier: 0.98,
      },
      {
        stageId: 'secondary-bridges',
        position: { x: palmsSpot.x + 36, y: 25, z: palmsSpot.z + 48 },
        target: { x: palmsSpot.x, y: palmsSpot.y + 2, z: palmsSpot.z },
        fov: 42,
        speedMultiplier: 0.88,
      },
      {
        stageId: 'secondary-bridges',
        position: { x: westBridge.centerX + 58, y: 22, z: rzWestBridge + 64 },
        target: { x: westBridge.centerX, y: 6, z: rzWestBridge },
        fov: 43,
        speedMultiplier: 0.9,
      },

      // Stage 7: Street-Level Clear Boulevard Pass (along Corniche arterial)
      {
        stageId: 'boulevard-pass',
        position: { x: cPt1.x + 65, y: 12.5, z: cPt1.z + 18 },
        target: { x: cPt2.x, y: 3.8, z: cPt2.z - 25 },
        fov: 43,
        speedMultiplier: 0.9,
      },
      {
        stageId: 'boulevard-pass',
        position: { x: cPt2.x + 110, y: 13.5, z: cPt2.z + 24 },
        target: { x: cPt3.x, y: 4.5, z: cPt3.z - 10 },
        fov: 44,
        speedMultiplier: 0.95,
      },

      // Stage 8: Elevated Finale Pull-Back
      {
        stageId: 'finale-pullback',
        position: { x: 245, y: 120, z: 390 },
        target: { x: 15, y: 6, z: 10 },
        fov: 46,
        speedMultiplier: 0.96,
      },
      {
        stageId: 'finale-pullback',
        position: { x: 20, y: 245, z: 540 },
        target: { x: 0, y: 4, z: 0 },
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

    // Resample evenly by arc length into `totalSamples` entries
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

      // Interpolate metadata smoothly across waypoint span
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
