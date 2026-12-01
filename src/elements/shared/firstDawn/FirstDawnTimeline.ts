import { CameraPose, WorldPosition } from '../../../api/APIContract';
import {
  BRIDGE_ZONES,
  WORLD_DIMENSIONS,
  getRiverCenterZ,
  getTerrainGroundHeight,
  offsetAlongBridge,
} from '../../../data/worldConfig';
import { RoadNetwork, RoadPoint } from '../../../world/RoadNetwork';
import { clamp01, EASINGS, lerp } from '../AnimationCore';

export const FIRST_DAWN_DURATION_SECONDS = 140;

export type FirstDawnSceneId =
  | '01-silent-dawn'
  | '02-two-convoys'
  | '03-m1070-dismount'
  | '04-battlefield-expands'
  | '05-infantry-engagement'
  | '06-tracer-fire'
  | '07-vehicles-in-combat'
  | '08-m109-artillery'
  | '09-bridge-impact'
  | '10-battle-peak'
  | '11-combat-ends'
  | '12-burned-humvee'
  | '13-sunrise'
  | '14-three-checkpoints';

export interface SceneWindowSpec {
  id: FirstDawnSceneId;
  titleEn: string;
  titleAr: string;
  startSec: number;
  endSec: number;
}

export const FIRST_DAWN_SCENES: readonly SceneWindowSpec[] = [
  { id: '01-silent-dawn', titleEn: 'Silent Dawn', titleAr: 'فجر صامت', startSec: 0, endSec: 9 },
  { id: '02-two-convoys', titleEn: 'Two Convoys', titleAr: 'رتلان عسكريان', startSec: 9, endSec: 21 },
  { id: '03-m1070-dismount', titleEn: 'M1070 Troop Arrival & Dismount', titleAr: 'وصول M1070 ونزول المشاة', startSec: 21, endSec: 36 },
  { id: '04-battlefield-expands', titleEn: 'Battlefield Expands', titleAr: 'اتساع ساحة المعركة', startSec: 36, endSec: 45 },
  { id: '05-infantry-engagement', titleEn: 'Infantry Engagement', titleAr: 'اشتباك المشاة', startSec: 45, endSec: 54 },
  { id: '06-tracer-fire', titleEn: 'Tracer Fire', titleAr: 'نيران الخطاطات', startSec: 54, endSec: 61 },
  { id: '07-vehicles-in-combat', titleEn: 'Vehicles in Combat', titleAr: 'قتال الآليات المدرعة', startSec: 61, endSec: 69 },
  { id: '08-m109-artillery', titleEn: 'M109 Paladin Artillery', titleAr: 'قصف مدفعية بالادين M109', startSec: 69, endSec: 79 },
  { id: '09-bridge-impact', titleEn: 'Bridge Approach Impact', titleAr: 'إصابة محيط الجسر والانفجار', startSec: 79, endSec: 88 },
  { id: '10-battle-peak', titleEn: 'Battle Peak', titleAr: 'ذروة المعركة', startSec: 88, endSec: 99 },
  { id: '11-combat-ends', titleEn: 'Combat Gradually Ends', titleAr: 'تراجع الاشتباك وتوقفه', startSec: 99, endSec: 110 },
  { id: '12-burned-humvee', titleEn: 'The Burned Humvee', titleAr: 'الهمفي المحترقة', startSec: 110, endSec: 120 },
  { id: '13-sunrise', titleEn: 'Sunrise', titleAr: 'شروق الشمس', startSec: 120, endSec: 127 },
  { id: '14-three-checkpoints', titleEn: 'Three Checkpoints Finale', titleAr: 'انتشار التعزيزات إلى الحواجز الثلاثة', startSec: 127, endSec: 140 },
];

export type VehicleKind = 'm1070' | 'abrams' | 'dragoon' | 'paladin' | 'himars' | 'humvee-burned' | 'target-truck';

export interface VehiclePoseState {
  id: string;
  kind: VehicleKind;
  faction: 'north' | 'south' | 'neutral';
  visible: boolean;
  opacity: number;
  position: WorldPosition;
  yaw: number;
  pitch: number;
  roll: number;
  wheelRollRad: number;
  steerAngle: number;
  turretYaw: number;
  barrelElev: number;
  barrelRecoil: number;
  rampAngleRad: number;
  muzzleFlash: number;
  rocketLaunchedCount: number;
  speedMps: number;
  shotTimestamps: number[];
}

export type InfantryStance = 'inside' | 'dismounting' | 'moving' | 'standing' | 'kneeling' | 'aiming' | 'firing';

export interface InfantryPoseState {
  id: string;
  faction: 'north' | 'south';
  visible: boolean;
  opacity: number;
  position: WorldPosition;
  yaw: number;
  stance: InfantryStance;
  stridePhase: number;
  aimPitch: number;
  kneelAmount: number;
  muzzleFlash: number;
}

export interface TracerState {
  active: boolean;
  start: WorldPosition;
  end: WorldPosition;
  progress: number;
  intensity: number;
  colorType: 'red' | 'orange';
}

export interface ArtilleryShellState {
  active: boolean;
  position: WorldPosition;
  velocityDir: WorldPosition;
  trailProgress: number;
}

export interface ExplosionState {
  active: boolean;
  center: WorldPosition;
  age: number;
  flashStrength: number;
  fireballScale: number;
  fireballOpacity: number;
  shockwaveScale: number;
  shockwaveOpacity: number;
  smokeIntensity: number;
  debrisProgress: number;
}

export interface AtmosphereState {
  nightStrength: number;   // 1 = full tactical night battle, eases gently to 0.45 at first dawn
  sunriseProgress: number; // 0 = full night battle, 1 = pre-dawn horizon break
  battleTension: number;   // 0 = calm, 1 = peak battle
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  sunColorHex: string;
  sunIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  horizonGlowOpacity: number;
  horizonGlowColorHex: string;
  burnedHumveeEmberStrength: number;
  burnedHumveeSmokeStrength: number;
  m109SmokePlumeStrength: number;
  bridgeWreckSmokeStrength: number;
  himarsLaunchGlow: number;
}

export interface FirstDawnFrameState {
  timeSeconds: number;
  normalizedProgress: number;
  scene: SceneWindowSpec;
  camera: CameraPose;
  vehicles: VehiclePoseState[];
  infantry: InfantryPoseState[];
  tracers: TracerState[];
  artilleryShell: ArtilleryShellState;
  bridgeExplosion: ExplosionState;
  secondaryImpacts: ExplosionState[];
  atmosphere: AtmosphereState;
}

// ---------------------------------------------------------------------------
// Deterministic Seeded Math Utilities
// ---------------------------------------------------------------------------

export function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return u * u * (3 - 2 * u);
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(hexA);
  const [br, bg, bb] = hexToRgb(hexB);
  const u = clamp01(t);
  const r = Math.round(lerp(ar, br, u));
  const g = Math.round(lerp(ag, bg, u));
  const b = Math.round(lerp(ab, bb, u));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

// ---------------------------------------------------------------------------
// Road-Network Path Builder (Strictly using RoadNetwork API)
// ---------------------------------------------------------------------------

export interface SampledRoadRoute {
  points: RoadPoint[];
  cumDist: number[];
  totalLength: number;
}

function buildRouteFromWaypoints(waypoints: Array<{ x: number; z: number }>): SampledRoadRoute {
  const fullPoints: RoadPoint[] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const startPt = RoadNetwork.getNearestPoint(waypoints[i].x, waypoints[i].z);
    const endPt = RoadNetwork.getNearestPoint(waypoints[i + 1].x, waypoints[i + 1].z);
    const seg = RoadNetwork.findShortestPointPath(startPt.id, endPt.id);
    for (let k = 0; k < seg.length; k++) {
      if (fullPoints.length > 0 && fullPoints[fullPoints.length - 1].id === seg[k].id) {
        continue;
      }
      fullPoints.push(seg[k]);
    }
  }

  const cumDist: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < fullPoints.length; i++) {
    const a = fullPoints[i - 1];
    const b = fullPoints[i];
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumDist.push(totalLength);
  }

  return { points: fullPoints, cumDist, totalLength };
}

export function sampleRoadRouteAtDistance(
  route: SampledRoadRoute,
  distanceMeters: number,
  laneRightOffset = 0
): { position: WorldPosition; yaw: number; steerAngle: number; clampedDist: number } {
  if (route.points.length === 0) {
    return {
      position: { x: 0, y: WORLD_DIMENSIONS.baseBankY, z: 0 },
      yaw: 0,
      steerAngle: 0,
      clampedDist: 0,
    };
  }
  if (route.points.length === 1) {
    const p = route.points[0];
    return {
      position: { x: p.x, y: p.y, z: p.z },
      yaw: 0,
      steerAngle: 0,
      clampedDist: 0,
    };
  }

  const d = Math.max(0, Math.min(route.totalLength, distanceMeters));
  let idx = 0;
  while (idx < route.cumDist.length - 2 && route.cumDist[idx + 1] < d) {
    idx++;
  }

  const d0 = route.cumDist[idx];
  const d1 = route.cumDist[idx + 1];
  const segLen = Math.max(0.001, d1 - d0);
  const alpha = clamp01((d - d0) / segLen);

  const pA = route.points[idx];
  const pB = route.points[idx + 1];

  // Smooth yaw across adjacent segments so cornering turns smoothly without snaps
  const yawCurr = Math.atan2(pB.x - pA.x, pB.z - pA.z);
  const prevA = route.points[Math.max(0, idx - 1)];
  const yawPrev = idx > 0 ? Math.atan2(pA.x - prevA.x, pA.z - prevA.z) : yawCurr;
  const nextB = route.points[Math.min(route.points.length - 1, idx + 2)];
  const yawNext = idx + 2 < route.points.length ? Math.atan2(nextB.x - pB.x, nextB.z - pB.z) : yawCurr;

  const yawEntry = lerpAngle(yawPrev, yawCurr, 0.5);
  const yawExit = lerpAngle(yawCurr, yawNext, 0.5);
  const yaw = lerpAngle(yawEntry, yawExit, EASINGS.smoothstep(alpha));

  let steerDiff = ((yawExit - yawEntry + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (steerDiff < -Math.PI) steerDiff += Math.PI * 2;
  const steerAngle = Math.max(-0.42, Math.min(0.42, steerDiff * 0.65));

  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  const cx = lerp(pA.x, pB.x, alpha) + rightX * laneRightOffset;
  const cz = lerp(pA.z, pB.z, alpha) + rightZ * laneRightOffset;
  const cy = lerp(pA.y, pB.y, alpha);

  return {
    position: { x: cx, y: cy, z: cz },
    yaw,
    steerAngle,
    clampedDist: d,
  };
}

interface PolylinePath {
  waypoints: Array<{ x: number; z: number }>;
  cumDist: number[];
  totalLength: number;
}

function buildPolylinePath(waypoints: Array<{ x: number; z: number }>): PolylinePath {
  const cumDist: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < waypoints.length; i++) {
    totalLength += Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].z - waypoints[i - 1].z);
    cumDist.push(totalLength);
  }
  return { waypoints, cumDist, totalLength };
}

function samplePolylineAtProgress(
  path: PolylinePath,
  progress01: number
): { position: WorldPosition; yaw: number; steerAngle: number; dist: number } {
  const u = clamp01(progress01);
  const d = u * path.totalLength;
  let idx = 0;
  while (idx < path.cumDist.length - 2 && path.cumDist[idx + 1] < d) {
    idx++;
  }
  const d0 = path.cumDist[idx];
  const d1 = path.cumDist[idx + 1];
  const segLen = Math.max(0.001, d1 - d0);
  const alpha = clamp01((d - d0) / segLen);
  const pA = path.waypoints[idx];
  const pB = path.waypoints[idx + 1];
  const yawCurr = Math.atan2(pB.x - pA.x, pB.z - pA.z);
  const prevA = path.waypoints[Math.max(0, idx - 1)];
  const yawPrev = idx > 0 ? Math.atan2(pA.x - prevA.x, pA.z - prevA.z) : yawCurr;
  const nextB = path.waypoints[Math.min(path.waypoints.length - 1, idx + 2)];
  const yawNext = idx + 2 < path.waypoints.length ? Math.atan2(nextB.x - pB.x, nextB.z - pB.z) : yawCurr;

  const yawEntry = lerpAngle(yawPrev, yawCurr, 0.5);
  const yawExit = lerpAngle(yawCurr, yawNext, 0.5);
  const yaw = lerpAngle(yawEntry, yawExit, EASINGS.smoothstep(alpha));

  let steerDiff = ((yawExit - yawEntry + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (steerDiff < -Math.PI) steerDiff += Math.PI * 2;
  const steerAngle = Math.max(-0.4, Math.min(0.4, steerDiff * 0.65));

  const x = lerp(pA.x, pB.x, alpha);
  const z = lerp(pA.z, pB.z, alpha);
  return {
    position: { x, y: getTerrainGroundHeight(x, z), z },
    yaw,
    steerAngle,
    dist: d,
  };
}

// ---------------------------------------------------------------------------
// Precomputed Road Routes & World Anchor Coordinates
// ---------------------------------------------------------------------------

const WEST_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-west')!;
const CENTER_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;
const EAST_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-east')!;

// Scene 02 North Approach Convoy: NW Highland -> North-Castle Collector
const ROUTE_NORTH_CONVOY = buildRouteFromWaypoints([
  { x: -680, z: -295 },
  { x: -515, z: -295 },
  { x: -330, z: -260 },
  { x: -230, z: -275 },
  { x: -165, z: -285 },
]);

// Scene 02 South Approach Convoy: East Corniche -> South-Central Plaza Approach
const ROUTE_SOUTH_CONVOY = buildRouteFromWaypoints([
  { x: 640, z: 215 },
  { x: 480, z: 205 },
  { x: 245, z: 190 },
  { x: 45, z: 175 },
]);

// Scene 03 M1070 Troop Carrier Route: arrives from NW collector into North-Castle staging shoulder
const ROUTE_M1070_ARRIVAL = buildRouteFromWaypoints([
  { x: -460, z: -170 },
  { x: -300, z: -168 },
  { x: -215, z: -165 },
  { x: -165, z: -175 },
]);

// Scene 14 Finale Reinforcement Convoy Routes (leaving North-Castle base area toward the 3 Checkpoints)
// Branch 1: Base -> Main Central Checkpoint & West Checkpoint
const CHECKPOINT_NORTH_WEST_DEST = offsetAlongBridge(WEST_BRIDGE, 'north', 28, 0);
const CHECKPOINT_NORTH_CENTER_DEST = offsetAlongBridge(CENTER_BRIDGE, 'north', 26, 0);
const CHECKPOINT_NORTH_EAST_DEST = offsetAlongBridge(EAST_BRIDGE, 'north', 28, 0);

export const ROUTE_FINALE_CENTER_AND_WEST = buildRouteFromWaypoints([
  { x: -230, z: -275 },
  { x: -215, z: -165 },
  { x: CHECKPOINT_NORTH_CENTER_DEST.x, z: CHECKPOINT_NORTH_CENTER_DEST.z },
]);

export const ROUTE_FINALE_WEST_BRANCH = buildRouteFromWaypoints([
  { x: -230, z: -275 },
  { x: -215, z: -165 },
  { x: -350, z: -165 },
  { x: CHECKPOINT_NORTH_WEST_DEST.x, z: CHECKPOINT_NORTH_WEST_DEST.z },
]);

export const ROUTE_FINALE_EAST_BRANCH = buildRouteFromWaypoints([
  { x: -165, z: -285 },
  { x: 25, z: -300 },
  { x: 185, z: -285 },
  { x: 255, z: -155 },
  { x: 450, z: -175 },
  { x: CHECKPOINT_NORTH_EAST_DEST.x, z: CHECKPOINT_NORTH_EAST_DEST.z },
]);

// Bridge Impact Target (temporary supply truck positioned on the South approach apron beside bridge-center)
const BRIDGE_TARGET_2D = offsetAlongBridge(CENTER_BRIDGE, 'south', 52, 4.2);
const BRIDGE_TARGET_POS: WorldPosition = {
  x: BRIDGE_TARGET_2D.x,
  y: getTerrainGroundHeight(BRIDGE_TARGET_2D.x, BRIDGE_TARGET_2D.z) + 0.16,
  z: BRIDGE_TARGET_2D.z,
};

// M109 Paladin Firing Position (clear North-Castle road-shoulder firing position overlooking river, zero tree collision)
const PALADIN_POS_2D = { x: -305, z: -175 };
const PALADIN_POS: WorldPosition = {
  x: PALADIN_POS_2D.x,
  y: getTerrainGroundHeight(PALADIN_POS_2D.x, PALADIN_POS_2D.z),
  z: PALADIN_POS_2D.z,
};
const PALADIN_YAW = Math.atan2(BRIDGE_TARGET_POS.x - PALADIN_POS.x, BRIDGE_TARGET_POS.z - PALADIN_POS.z);

// Burned Humvee Aftermath Position (quiet riverside road shoulder in North-Castle)
const BURNED_HUMVEE_2D = { x: -118, z: -135 };
const BURNED_HUMVEE_POS: WorldPosition = {
  x: BURNED_HUMVEE_2D.x,
  y: getTerrainGroundHeight(BURNED_HUMVEE_2D.x, BURNED_HUMVEE_2D.z),
  z: BURNED_HUMVEE_2D.z,
};

// M142 HIMARS Position (North-Market open ridge firing over river toward South-East)
const HIMARS_2D = { x: 285, z: -225 };
const HIMARS_POS: WorldPosition = {
  x: HIMARS_2D.x,
  y: getTerrainGroundHeight(HIMARS_2D.x, HIMARS_2D.z),
  z: HIMARS_2D.z,
};
const HIMARS_YAW = Math.atan2(210 - HIMARS_2D.x, 220 - HIMARS_2D.z);

// Combat Sector Maneuver Paths (North & South multi-sector maneuvering battle)
const NORTH_ABRAMS_PATH = buildPolylinePath([
  { x: -222, z: -172 },
  { x: -182, z: -140 },
  { x: -142, z: -128 },
  { x: -96, z: -130 },
]);
const NORTH_DRAGOON_PATH = buildPolylinePath([
  { x: -292, z: -175 },
  { x: -244, z: -156 },
  { x: -206, z: -142 },
  { x: -162, z: -146 },
]);
const SOUTH_ABRAMS_PATH = buildPolylinePath([
  { x: -162, z: 222 },
  { x: -136, z: 190 },
  { x: -102, z: 174 },
  { x: -64, z: 168 },
]);
const SOUTH_DRAGOON_PATH = buildPolylinePath([
  { x: 242, z: 214 },
  { x: 196, z: 202 },
  { x: 144, z: 186 },
  { x: 94, z: 176 },
]);
const EAST_DRAGOON_PATH = buildPolylinePath([
  { x: 220, z: -192 },
  { x: 178, z: -165 },
  { x: 136, z: -152 },
  { x: 96, z: -148 },
]);

const NORTH_ABRAMS_POS: WorldPosition = {
  x: -175,
  y: getTerrainGroundHeight(-175, -135),
  z: -135,
};
const NORTH_DRAGOON_POS: WorldPosition = {
  x: -245,
  y: getTerrainGroundHeight(-245, -155),
  z: -155,
};
const SOUTH_ABRAMS_POS: WorldPosition = {
  x: -135,
  y: getTerrainGroundHeight(-135, 195),
  z: 195,
};
const SOUTH_DRAGOON_POS: WorldPosition = {
  x: 195,
  y: getTerrainGroundHeight(195, 205),
  z: 205,
};

function getCombatUnitKinematics(unitId: string, t: number) {
  if (unitId === 'combat-north-abrams') {
    const u = EASINGS.easeInOutSine(smoothstep(35.5, 97.5, t));
    return samplePolylineAtProgress(NORTH_ABRAMS_PATH, u);
  }
  if (unitId === 'combat-north-dragoon') {
    const u = EASINGS.easeInOutSine(smoothstep(36.5, 98.0, t));
    return samplePolylineAtProgress(NORTH_DRAGOON_PATH, u);
  }
  if (unitId === 'combat-south-abrams') {
    const u = EASINGS.easeInOutSine(smoothstep(37.5, 98.5, t));
    return samplePolylineAtProgress(SOUTH_ABRAMS_PATH, u);
  }
  if (unitId === 'combat-south-dragoon') {
    const u = EASINGS.easeInOutSine(smoothstep(38.0, 99.0, t));
    return samplePolylineAtProgress(SOUTH_DRAGOON_PATH, u);
  }
  const u = EASINGS.easeInOutSine(smoothstep(38.5, 97.5, t));
  return samplePolylineAtProgress(EAST_DRAGOON_PATH, u);
}

// M1070 Stops at end of ROUTE_M1070_ARRIVAL
const M1070_STOP_SAMPLE = sampleRoadRouteAtDistance(
  ROUTE_M1070_ARRIVAL,
  ROUTE_M1070_ARRIVAL.totalLength,
  2.2
);

function getSceneAtTime(t: number): SceneWindowSpec {
  for (let i = 0; i < FIRST_DAWN_SCENES.length; i++) {
    if (t < FIRST_DAWN_SCENES[i].endSec) return FIRST_DAWN_SCENES[i];
  }
  return FIRST_DAWN_SCENES[FIRST_DAWN_SCENES.length - 1];
}

// ---------------------------------------------------------------------------
// Camera Choreography Keyframes (Smoothly eased with deliberate framing)
// ---------------------------------------------------------------------------

interface CameraKeyframe {
  t: number;
  pos: WorldPosition;
  target: WorldPosition;
  fov: number;
  cut?: boolean; // Optional clean editorial cut between distant locations
}

function buildCameraKeyframes(): CameraKeyframe[] {
  const m1070Pos = M1070_STOP_SAMPLE.position;
  const m1070Yaw = M1070_STOP_SAMPLE.yaw;
  const backX = -Math.sin(m1070Yaw);
  const backZ = -Math.cos(m1070Yaw);
  const rightX = Math.cos(m1070Yaw);
  const rightZ = -Math.sin(m1070Yaw);

  const pYaw = PALADIN_YAW;
  const pRightX = Math.cos(pYaw);
  const pRightZ = -Math.sin(pYaw);
  const pFwdX = Math.sin(pYaw);
  const pFwdZ = Math.cos(pYaw);

  return [
    // Scene 01: Silent Dawn (0 - 9s) - wide establishing sweep across calm river & Twin-Bank world
    {
      t: 0,
      pos: { x: -340, y: 125, z: 270 },
      target: { x: -10, y: 4, z: getRiverCenterZ(-10) },
      fov: 46,
    },
    {
      t: 9,
      pos: { x: -460, y: 84, z: 115 },
      target: { x: -240, y: 3, z: -120 },
      fov: 44,
    },

    // Scene 02: Two Convoys (9 - 21s) - North convoy tracking then South convoy tracking
    {
      t: 9.01,
      pos: { x: -555, y: 22, z: -240 },
      target: { x: -455, y: 3.5, z: -282 },
      fov: 41,
      cut: true,
    },
    {
      t: 14.5,
      pos: { x: -310, y: 18, z: -225 },
      target: { x: -335, y: 3.2, z: -265 },
      fov: 40,
    },
    {
      t: 14.51,
      pos: { x: 430, y: 24, z: 248 },
      target: { x: 350, y: 3.5, z: 198 },
      fov: 41,
      cut: true,
    },
    {
      t: 21,
      pos: { x: 185, y: 22, z: 242 },
      target: { x: 205, y: 3.5, z: 188 },
      fov: 41,
    },

    // Scene 03: M1070 Troop Arrival & Dismount (21 - 36s)
    {
      t: 21.01,
      pos: { x: -325, y: 12, z: -130 },
      target: { x: -345, y: 3.5, z: -168 },
      fov: 40,
      cut: true,
    },
    {
      t: 28.0,
      pos: {
        x: m1070Pos.x + backX * 15 + rightX * 11,
        y: m1070Pos.y + 4.8,
        z: m1070Pos.z + backZ * 15 + rightZ * 11,
      },
      target: { x: m1070Pos.x, y: m1070Pos.y + 2.2, z: m1070Pos.z },
      fov: 38,
    },
    // Side-rear close tracking as ramp lowers & soldiers step out
    {
      t: 31.5,
      pos: {
        x: m1070Pos.x + backX * 11.5 + rightX * 6.5,
        y: m1070Pos.y + 2.8,
        z: m1070Pos.z + backZ * 11.5 + rightZ * 6.5,
      },
      target: {
        x: m1070Pos.x + backX * 5.2,
        y: m1070Pos.y + 1.4,
        z: m1070Pos.z + backZ * 5.2,
      },
      fov: 37,
    },
    // Widen as squad fans out
    {
      t: 36,
      pos: {
        x: m1070Pos.x + backX * 18 + rightX * 16,
        y: m1070Pos.y + 11,
        z: m1070Pos.z + backZ * 18 + rightZ * 16,
      },
      target: { x: m1070Pos.x + backX * 4, y: m1070Pos.y + 1.5, z: m1070Pos.z + backZ * 4 },
      fov: 42,
    },

    // Scene 04: Battlefield Expands (36 - 45s) - broad aerial reveal of North & South fronts
    {
      t: 39.5,
      pos: { x: -95, y: 58, z: -25 },
      target: { x: -40, y: 4, z: 30 },
      fov: 45,
    },
    {
      t: 45,
      pos: { x: 115, y: 62, z: 65 },
      target: { x: -20, y: 4, z: -40 },
      fov: 45,
    },

    // Scene 05: Infantry Engagement (45 - 54s) - eye-level tactical pass beside North & South infantry
    {
      t: 45.01,
      pos: { x: -162, y: 4.8, z: -110 },
      target: { x: -195, y: 2.8, z: -135 },
      fov: 38,
      cut: true,
    },
    {
      t: 49.5,
      pos: { x: -215, y: 5.5, z: -116 },
      target: { x: -175, y: 2.5, z: -155 },
      fov: 38,
    },
    {
      t: 49.51,
      pos: { x: -105, y: 5.2, z: 162 },
      target: { x: -145, y: 2.8, z: 185 },
      fov: 39,
      cut: true,
    },
    {
      t: 54,
      pos: { x: -170, y: 7.5, z: 150 },
      target: { x: -120, y: 2.8, z: 180 },
      fov: 41,
    },

    // Scene 06: Tracer Fire (54 - 61s) - low crossfire level showing North forces, river corridor & bright tracer arcs
    {
      t: 54.01,
      pos: { x: -222, y: 16.5, z: -182 },
      target: { x: -162, y: 2.8, z: -32 },
      fov: 44,
      cut: true,
    },
    {
      t: 61,
      pos: { x: -124, y: 17.5, z: -176 },
      target: { x: -168, y: 2.8, z: -22 },
      fov: 43,
    },

    // Scene 07: Vehicles in Combat (61 - 69s) - Abrams, Stryker Dragoon, HIMARS in active motion
    {
      t: 61.01,
      pos: { x: -138, y: 6.4, z: -112 },
      target: { x: -165, y: 2.8, z: -136 },
      fov: 39,
      cut: true,
    },
    {
      t: 65,
      pos: { x: -195, y: 6.8, z: -124 },
      target: { x: -226, y: 2.8, z: -149 },
      fov: 39,
    },
    {
      t: 65.01,
      pos: { x: 266, y: 7.5, z: -206 },
      target: { x: HIMARS_POS.x, y: HIMARS_POS.y + 3.2, z: HIMARS_POS.z },
      fov: 40,
      cut: true,
    },
    {
      t: 69,
      pos: { x: 256, y: 12.0, z: -195 },
      target: { x: HIMARS_POS.x - 10, y: HIMARS_POS.y + 6.5, z: HIMARS_POS.z + 25 },
      fov: 43,
    },

    // Scene 08: M109 Paladin Artillery Cinematic (69 - 79s)
    // Unobstructed low three-quarter side shot -> firing -> shell launch follow!
    {
      t: 69.01,
      pos: {
        x: PALADIN_POS.x + pRightX * 12.0 - pFwdX * 3.8,
        y: PALADIN_POS.y + 3.4,
        z: PALADIN_POS.z + pRightZ * 12.0 - pFwdZ * 3.8,
      },
      target: {
        x: PALADIN_POS.x + pFwdX * 1.8,
        y: PALADIN_POS.y + 2.8,
        z: PALADIN_POS.z + pFwdZ * 1.8,
      },
      fov: 38,
      cut: true,
    },
    {
      t: 73.2,
      pos: {
        x: PALADIN_POS.x + pRightX * 13.0 - pFwdX * 2.0,
        y: PALADIN_POS.y + 4.1,
        z: PALADIN_POS.z + pRightZ * 13.0 - pFwdZ * 2.0,
      },
      target: {
        x: PALADIN_POS.x + pFwdX * 4.2,
        y: PALADIN_POS.y + 3.6,
        z: PALADIN_POS.z + pFwdZ * 4.2,
      },
      fov: 40,
    },
    // Mid-flight shell track over the river toward the bridge approach
    {
      t: 76.2,
      pos: { x: -120, y: 42, z: -25 },
      target: { x: -80, y: 34, z: -22 },
      fov: 43,
    },
    // Approaching South Main Bridge target
    {
      t: 79,
      pos: { x: BRIDGE_TARGET_POS.x + 28, y: 14, z: BRIDGE_TARGET_POS.z + 32 },
      target: { x: BRIDGE_TARGET_POS.x, y: BRIDGE_TARGET_POS.y + 2.4, z: BRIDGE_TARGET_POS.z },
      fov: 40,
    },

    // Scene 09: Bridge Impact & Explosion (79 - 88s)
    {
      t: 82.0,
      pos: { x: BRIDGE_TARGET_POS.x + 32, y: 15, z: BRIDGE_TARGET_POS.z + 36 },
      target: { x: BRIDGE_TARGET_POS.x, y: BRIDGE_TARGET_POS.y + 5.0, z: BRIDGE_TARGET_POS.z },
      fov: 42,
    },
    {
      t: 88.0,
      pos: { x: BRIDGE_TARGET_POS.x + 48, y: 26, z: BRIDGE_TARGET_POS.z + 48 },
      target: { x: BRIDGE_TARGET_POS.x - 10, y: BRIDGE_TARGET_POS.y + 6.0, z: BRIDGE_TARGET_POS.z - 25 },
      fov: 44,
    },

    // Scene 10: Battle Peak (88 - 99s) - dynamic tracking around moving armor, tracers, and blasts
    {
      t: 93.5,
      pos: { x: -82, y: 19, z: -72 },
      target: { x: -118, y: 3.6, z: -132 },
      fov: 43,
    },
    {
      t: 99,
      pos: { x: -132, y: 21, z: 75 },
      target: { x: -84, y: 3.8, z: 170 },
      fov: 43,
    },

    // Scene 11: Combat Gradually Ends (99 - 110s) - slowing high river drift as smoke lingers
    {
      t: 110,
      pos: { x: -165, y: 28, z: -60 },
      target: { x: BURNED_HUMVEE_POS.x, y: BURNED_HUMVEE_POS.y + 2.2, z: BURNED_HUMVEE_POS.z },
      fov: 40,
    },

    // Scene 12: The Burned Humvee (110 - 120s) - quiet, slow, close/medium tracking pass
    {
      t: 110.01,
      pos: { x: BURNED_HUMVEE_POS.x + 9.2, y: BURNED_HUMVEE_POS.y + 2.3, z: BURNED_HUMVEE_POS.z + 6.5 },
      target: { x: BURNED_HUMVEE_POS.x, y: BURNED_HUMVEE_POS.y + 1.15, z: BURNED_HUMVEE_POS.z },
      fov: 35,
      cut: true,
    },
    {
      t: 120,
      pos: { x: BURNED_HUMVEE_POS.x - 7.8, y: BURNED_HUMVEE_POS.y + 2.6, z: BURNED_HUMVEE_POS.z + 8.4 },
      target: { x: BURNED_HUMVEE_POS.x, y: BURNED_HUMVEE_POS.y + 1.25, z: BURNED_HUMVEE_POS.z },
      fov: 36,
    },

    // Scene 13: Sunrise (120 - 127s) - rising gracefully to reveal warm golden morning light over river
    {
      t: 127,
      pos: { x: -145, y: 42, z: -95 },
      target: { x: 140, y: 12, z: -30 },
      fov: 44,
    },

    // Scene 14: Three Checkpoints Convoy Finale (127 - 140s)
    {
      t: 127.01,
      pos: { x: -185, y: 24, z: -135 },
      target: { x: -160, y: 3.2, z: -165 },
      fov: 42,
      cut: true,
    },
    {
      t: 135,
      pos: { x: -85, y: 78, z: -235 },
      target: { x: 20, y: 6, z: -45 },
      fov: 45,
    },
    {
      t: 140,
      pos: { x: -140, y: 112, z: -265 },
      target: { x: 45, y: 10, z: -20 },
      fov: 46,
    },
  ];
}

const CAMERA_KEYFRAMES = buildCameraKeyframes();

function evaluateCamera(t: number, impactShakeStrength: number): CameraPose {
  let k0 = CAMERA_KEYFRAMES[0];
  let k1 = CAMERA_KEYFRAMES[CAMERA_KEYFRAMES.length - 1];

  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i++) {
    if (t >= CAMERA_KEYFRAMES[i].t && t <= CAMERA_KEYFRAMES[i + 1].t) {
      k0 = CAMERA_KEYFRAMES[i];
      k1 = CAMERA_KEYFRAMES[i + 1];
      break;
    }
  }

  // If k1 is a hard cut keyframe separated by 0.01s from k0, snap cleanly across cut boundary
  const span = Math.max(0.0001, k1.t - k0.t);
  const alpha = k1.cut && span < 0.05 ? (t >= k1.t ? 1 : 0) : EASINGS.easeInOutCubic(clamp01((t - k0.t) / span));

  const pos: WorldPosition = {
    x: lerp(k0.pos.x, k1.pos.x, alpha),
    y: lerp(k0.pos.y, k1.pos.y, alpha),
    z: lerp(k0.pos.z, k1.pos.z, alpha),
  };

  let target: WorldPosition = {
    x: lerp(k0.target.x, k1.target.x, alpha),
    y: lerp(k0.target.y, k1.target.y, alpha),
    z: lerp(k0.target.z, k1.target.z, alpha),
  };

  const fov = lerp(k0.fov, k1.fov, alpha);

  if (t >= 73.2 && t <= 79.0) {
    const shell = evaluateArtilleryShell(t);
    if (shell.active) {
      const trackBlend = Math.sin(clamp01((t - 73.2) / 5.8) * Math.PI);
      target = {
        x: lerp(target.x, shell.position.x, trackBlend * 0.85),
        y: lerp(target.y, shell.position.y, trackBlend * 0.85),
        z: lerp(target.z, shell.position.z, trackBlend * 0.85),
      };
    }
  }

  // Subtle physical trauma shake only during Paladin muzzle blast and Bridge target detonation
  if (impactShakeStrength > 0.001) {
    const sx = (Math.sin(t * 53.7) * 0.6 + Math.cos(t * 89.3) * 0.4) * impactShakeStrength;
    const sy = (Math.cos(t * 61.1) * 0.7 + Math.sin(t * 97.9) * 0.3) * impactShakeStrength * 0.8;
    pos.x += sx;
    pos.y += sy;
    target.x += sx * 0.35;
    target.y += sy * 0.35;
  }

  // Ground clearance floor so camera never dips below terrain or river
  const groundY = getTerrainGroundHeight(pos.x, pos.z);
  const safeMinY = Math.max(groundY + 1.8, WORLD_DIMENSIONS.waterSurfaceY + 3.0);
  if (pos.y < safeMinY) pos.y = safeMinY;

  return { position: pos, target, fov };
}

// ---------------------------------------------------------------------------
// Artillery Ballistic Trajectory (Scene 08 -> 09)
// ---------------------------------------------------------------------------

const PALADIN_FIRE_TIME = 72.5;
const SHELL_FLIGHT_DURATION = 6.5; // impacts at t = 79.0s
const SHELL_IMPACT_TIME = PALADIN_FIRE_TIME + SHELL_FLIGHT_DURATION;
const SHELL_APEX_HEIGHT = 76;

function getPaladinMuzzleWorldPos(barrelElevRad: number): WorldPosition {
  const pivotY = PALADIN_POS.y + 2.35;
  const pivotFwd = 0.25;
  const barrelLen = 5.4;
  const forwardReach = pivotFwd + Math.cos(barrelElevRad) * barrelLen;
  const muzzleY = pivotY + Math.sin(barrelElevRad) * barrelLen;
  return {
    x: PALADIN_POS.x + Math.sin(PALADIN_YAW) * forwardReach,
    y: muzzleY,
    z: PALADIN_POS.z + Math.cos(PALADIN_YAW) * forwardReach,
  };
}

function evaluateArtilleryShell(t: number): ArtilleryShellState {
  if (t < PALADIN_FIRE_TIME || t > SHELL_IMPACT_TIME) {
    return {
      active: false,
      position: { ...PALADIN_POS },
      velocityDir: { x: 0, y: 1, z: 0 },
      trailProgress: 0,
    };
  }

  const u = clamp01((t - PALADIN_FIRE_TIME) / SHELL_FLIGHT_DURATION);
  const elev = 0.62;
  const start = getPaladinMuzzleWorldPos(elev);
  const end = {
    x: BRIDGE_TARGET_POS.x,
    y: BRIDGE_TARGET_POS.y + 1.1,
    z: BRIDGE_TARGET_POS.z,
  };

  // Parabolic arc with exact boundary alignment
  const arcOffset = 4 * SHELL_APEX_HEIGHT * u * (1 - u);
  const px = lerp(start.x, end.x, u);
  const pz = lerp(start.z, end.z, u);
  const py = lerp(start.y, end.y, u) + arcOffset;

  const du = 0.005;
  const uNext = Math.min(1, u + du);
  const arcNext = 4 * SHELL_APEX_HEIGHT * uNext * (1 - uNext);
  const nx = lerp(start.x, end.x, uNext);
  const nz = lerp(start.z, end.z, uNext);
  const ny = lerp(start.y, end.y, uNext) + arcNext;
  const len = Math.max(1e-4, Math.hypot(nx - px, ny - py, nz - pz));

  return {
    active: true,
    position: { x: px, y: py, z: pz },
    velocityDir: {
      x: (nx - px) / len,
      y: (ny - py) / len,
      z: (nz - pz) / len,
    },
    trailProgress: u,
  };
}

function evaluateExplosion(t: number, triggerTime: number, center: WorldPosition, scaleMultiplier = 1): ExplosionState {
  const age = t - triggerTime;
  if (age < 0 || age > 18) {
    return {
      active: false,
      center,
      age: 0,
      flashStrength: 0,
      fireballScale: 0,
      fireballOpacity: 0,
      shockwaveScale: 0,
      shockwaveOpacity: 0,
      smokeIntensity: 0,
      debrisProgress: 0,
    };
  }

  const flashStrength = age < 0.45 ? Math.pow(1 - age / 0.45, 1.5) : 0;
  const fireballGrow = EASINGS.easeOutCubic(clamp01(age / 1.4));
  const fireballFade = age < 3.4 ? Math.pow(1 - clamp01((age - 0.5) / 2.9), 1.4) : 0;
  const shockU = clamp01(age / 1.1);
  const smokeBuild = smoothstep(0.1, 1.8, age);
  const smokeFade = 1 - smoothstep(7.5, 17.5, age);

  return {
    active: true,
    center,
    age,
    flashStrength,
    fireballScale: (1.2 + fireballGrow * 7.5) * scaleMultiplier,
    fireballOpacity: fireballFade * 0.95,
    shockwaveScale: (1.0 + EASINGS.easeOutCubic(shockU) * 18.0) * scaleMultiplier,
    shockwaveOpacity: (1 - shockU) * 0.72,
    smokeIntensity: smokeBuild * smokeFade,
    debrisProgress: clamp01(age / 2.6),
  };
}

// ---------------------------------------------------------------------------
// Tracer Pool Generation (Scenes 04 - 11, deterministic)
// ---------------------------------------------------------------------------

interface TracerScheduleSpec {
  startTime: number;
  duration: number;
  from: WorldPosition;
  to: WorldPosition;
  colorType: 'red' | 'orange';
}

function buildTracerSchedule(): TracerScheduleSpec[] {
  const specs: TracerScheduleSpec[] = [];
  // Staggered tracer exchanges across North <-> South river corridors and flanks (t = 40s to 98.0s)
  const northOrigins: WorldPosition[] = [
    { x: -188, y: 3.1, z: -135 },
    { x: -242, y: 3.4, z: -155 },
    { x: -164, y: 3.0, z: -128 },
    { x: 185, y: 3.2, z: -155 },
  ];
  const southOrigins: WorldPosition[] = [
    { x: -135, y: 3.3, z: 188 },
    { x: -158, y: 3.0, z: 175 },
    { x: 195, y: 3.4, z: 202 },
    { x: 162, y: 3.0, z: 184 },
  ];

  const jitter = (s: number, amp: number) => (hash01(s) - 0.5) * amp;

  // Base continuous engagement stream (t = 41.0 -> 97.5s)
  for (let i = 0; i < 120; i++) {
    const u = i / 119;
    const baseTime = 41.0 + u * 56.2;
    const isNorth = i % 2 === 0;
    const oList = isNorth ? northOrigins : southOrigins;
    const dList = isNorth ? southOrigins : northOrigins;
    const o = oList[Math.floor(hash01(i * 3.1 + 1) * oList.length)];
    const d = dList[Math.floor(hash01(i * 5.7 + 2) * dList.length)];

    specs.push({
      startTime: baseTime + jitter(i * 1.3, 0.25),
      duration: 0.62 + hash01(i * 7.9) * 0.42,
      from: {
        x: o.x + jitter(i * 2.1, 12),
        y: o.y + hash01(i * 2.9) * 1.1,
        z: o.z + jitter(i * 3.7, 9),
      },
      to: {
        x: d.x + jitter(i * 4.3, 24),
        y: d.y + 1.8 + hash01(i * 5.1) * 7.5,
        z: d.z + jitter(i * 6.1, 18),
      },
      colorType: isNorth ? 'red' : 'orange',
    });
  }

  // Intense focused crossfire bursts during Scene 06 (54..61s) and Scene 10 (88..97.5s)
  const addWindowBurst = (startWin: number, endWin: number, count: number, seedOffset: number) => {
    for (let i = 0; i < count; i++) {
      const k = i + seedOffset;
      const isNorth = i % 2 === 0;
      const o = (isNorth ? northOrigins : southOrigins)[i % (isNorth ? 3 : 2)];
      const d = (isNorth ? southOrigins : northOrigins)[(i + 1) % (isNorth ? 2 : 3)];
      specs.push({
        startTime: lerp(startWin, endWin, i / Math.max(1, count - 1)) + jitter(k * 2.7, 0.12),
        duration: 0.72 + hash01(k * 4.1) * 0.42,
        from: {
          x: o.x + jitter(k * 1.9, 10),
          y: o.y + 0.4 + hash01(k * 3.3) * 1.1,
          z: o.z + jitter(k * 5.3, 8),
        },
        to: {
          x: d.x + jitter(k * 6.7, 18),
          y: d.y + 1.2 + hash01(k * 7.1) * 4.6,
          z: d.z + jitter(k * 8.3, 14),
        },
        colorType: isNorth ? 'red' : 'orange',
      });
    }
  };

  addWindowBurst(54.0, 60.6, 110, 200);
  addWindowBurst(88.2, 97.2, 110, 400);

  return specs;
}

const TRACER_SCHEDULE = buildTracerSchedule();
export const TRACER_POOL_SIZE = 28;

function evaluateTracers(t: number): TracerState[] {
  const activeList: TracerState[] = [];
  for (let i = 0; i < TRACER_SCHEDULE.length && activeList.length < TRACER_POOL_SIZE; i++) {
    const spec = TRACER_SCHEDULE[i];
    if (t >= spec.startTime && t <= spec.startTime + spec.duration) {
      const p = clamp01((t - spec.startTime) / spec.duration);
      const fadeOut = 1 - smoothstep(0.75, 1.0, p);
      activeList.push({
        active: true,
        start: spec.from,
        end: spec.to,
        progress: p,
        intensity: fadeOut,
        colorType: spec.colorType,
      });
    }
  }
  while (activeList.length < TRACER_POOL_SIZE) {
    activeList.push({
      active: false,
      start: { x: 0, y: 0, z: 0 },
      end: { x: 0, y: 0, z: 1 },
      progress: 0,
      intensity: 0,
      colorType: 'red',
    });
  }
  return activeList;
}

// ---------------------------------------------------------------------------
// Vehicle Choreography (Convoys, M1070, Combat Vehicles, M109, Humvee, Finale)
// ---------------------------------------------------------------------------

function makeVehicleBase(
  id: string,
  kind: VehicleKind,
  faction: 'north' | 'south' | 'neutral'
): VehiclePoseState {
  return {
    id,
    kind,
    faction,
    visible: false,
    opacity: 1,
    position: { x: 0, y: WORLD_DIMENSIONS.baseBankY, z: 0 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    wheelRollRad: 0,
    steerAngle: 0,
    turretYaw: 0,
    barrelElev: 0,
    barrelRecoil: 0,
    rampAngleRad: 0,
    muzzleFlash: 0,
    rocketLaunchedCount: 0,
    speedMps: 0,
    shotTimestamps: [],
  };
}

function evaluateConvoyProgress(
  t: number,
  departTime: number,
  travelDuration: number,
  totalDist: number
): { dist: number; speedMps: number } {
  if (t <= departTime) return { dist: 0, speedMps: 0 };
  const elapsed = t - departTime;
  const u = clamp01(elapsed / Math.max(0.1, travelDuration));
  // Smooth acceleration -> cruise -> smooth deceleration
  const eased = EASINGS.easeInOutSine(u);
  const dist = eased * totalDist;
  const du = 0.01;
  const u2 = clamp01((elapsed + du) / Math.max(0.1, travelDuration));
  const dist2 = EASINGS.easeInOutSine(u2) * totalDist;
  return { dist, speedMps: (dist2 - dist) / du };
}

function evaluateVehicles(t: number): VehiclePoseState[] {
  const out: VehiclePoseState[] = [];
  const combatFadeOut = 1 - smoothstep(103.5, 108.5, t);

  // 1-3: North Convoy Approach (Scene 02, t = 8..22, fades cleanly as tactical deployment takes over)
  const northConvoyFade = smoothstep(8.0, 9.5, t) * (1 - smoothstep(23.5, 25.5, t));
  const northKinds: VehicleKind[] = ['dragoon', 'abrams', 'dragoon'];
  for (let i = 0; i < 3; i++) {
    const v = makeVehicleBase(`north-convoy-${i}`, northKinds[i], 'north');
    if (northConvoyFade > 0.01) {
      const { dist, speedMps } = evaluateConvoyProgress(
        t,
        8.2 + i * 1.4,
        12.5,
        Math.max(40, ROUTE_NORTH_CONVOY.totalLength - 22 * i)
      );
      const s = sampleRoadRouteAtDistance(ROUTE_NORTH_CONVOY, dist, 2.1);
      v.visible = true;
      v.opacity = northConvoyFade;
      v.position = s.position;
      v.yaw = s.yaw;
      v.steerAngle = s.steerAngle;
      v.wheelRollRad = dist / 0.58;
      v.speedMps = speedMps;
    }
    out.push(v);
  }

  // 4-6: South Convoy Approach (Scene 02, t = 13..26)
  const southConvoyFade = smoothstep(13.0, 14.5, t) * (1 - smoothstep(24.0, 26.5, t));
  const southKinds: VehicleKind[] = ['abrams', 'dragoon', 'dragoon'];
  for (let i = 0; i < 3; i++) {
    const v = makeVehicleBase(`south-convoy-${i}`, southKinds[i], 'south');
    if (southConvoyFade > 0.01) {
      const { dist, speedMps } = evaluateConvoyProgress(
        t,
        13.5 + i * 1.35,
        11.0,
        Math.max(40, ROUTE_SOUTH_CONVOY.totalLength - 22 * i)
      );
      const s = sampleRoadRouteAtDistance(ROUTE_SOUTH_CONVOY, dist, 2.2);
      v.visible = true;
      v.opacity = southConvoyFade;
      v.position = s.position;
      v.yaw = s.yaw;
      v.steerAngle = s.steerAngle;
      v.wheelRollRad = dist / 0.58;
      v.speedMps = speedMps;
    }
    out.push(v);
  }

  // 7: M1070 Heavy Transport Truck (Scene 03 Arrival & Dismount, t = 20..44)
  const m1070 = makeVehicleBase('m1070-troop-carrier', 'm1070', 'north');
  const m1070Opacity = smoothstep(20.0, 21.5, t) * (1 - smoothstep(42.0, 46.0, t));
  if (m1070Opacity > 0.01) {
    // Arrives 20.5s -> stops cleanly at 28.2s
    const moveU = clamp01((t - 20.5) / 7.7);
    const easedMove = EASINGS.easeOutCubic(moveU);
    const dist = easedMove * ROUTE_M1070_ARRIVAL.totalLength;
    const sample = sampleRoadRouteAtDistance(ROUTE_M1070_ARRIVAL, dist, 2.2);
    const prevMoveU = clamp01((t - 0.05 - 20.5) / 7.7);
    const speedMps = ((easedMove - EASINGS.easeOutCubic(prevMoveU)) * ROUTE_M1070_ARRIVAL.totalLength) / 0.05;

    // Rear ramp lowers after truck stops (28.3s -> 30.2s) and closes gently (37.2s -> 39.2s)
    const rampDown = EASINGS.easeInOutCubic(smoothstep(28.3, 30.2, t));
    const rampUp = EASINGS.easeInOutCubic(smoothstep(37.2, 39.2, t));
    const rampOpen = Math.max(0, rampDown - rampUp);

    m1070.visible = true;
    m1070.opacity = m1070Opacity;
    m1070.position = sample.position;
    m1070.yaw = sample.yaw;
    m1070.steerAngle = sample.steerAngle;
    m1070.wheelRollRad = dist / 0.72;
    m1070.rampAngleRad = rampOpen * 2.15;
    m1070.speedMps = speedMps;
    // Slight braking suspension pitch right before full stop
    m1070.pitch = moveU > 0.72 && moveU < 0.99 ? -Math.sin(((moveU - 0.72) / 0.27) * Math.PI) * 0.028 : 0;
  }
  out.push(m1070);

  // 8-12: Active Maneuvering Combat Sector Vehicles (Abrams N/S, Dragoon N/S/E) active t = 35..108.5
  const combatAppear = smoothstep(35.0, 38.0, t) * combatFadeOut;
  const firePulse = (fireT: number) => {
    const dt = t - fireT;
    if (dt < 0 || dt > 1.2) return { recoil: 0, flash: 0 };
    return {
      recoil: dt < 0.12 ? (dt / 0.12) * 0.42 : Math.max(0, 1 - (dt - 0.12) / 0.75) * 0.42,
      flash: dt < 0.18 ? 1 - dt / 0.18 : 0,
    };
  };
  const maxFirePulse = (shots: number[]) => {
    let recoil = 0;
    let flash = 0;
    for (let i = 0; i < shots.length; i++) {
      const fp = firePulse(shots[i]);
      if (fp.recoil > recoil) recoil = fp.recoil;
      if (fp.flash > flash) flash = fp.flash;
    }
    return { recoil, flash };
  };
  const computeSpeed = (unitId: string) => {
    const a = getCombatUnitKinematics(unitId, Math.max(35, t - 0.05));
    const b = getCombatUnitKinematics(unitId, t);
    return Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z) / 0.05;
  };

  // North M1A2 Abrams (actively driving across North riverbank road & firing 120mm salvos)
  const northAbrams = makeVehicleBase('combat-north-abrams', 'abrams', 'north');
  const northAbramsShots = [56.5, 62.2, 90.4, 95.8];
  if (combatAppear > 0.01) {
    const k = getCombatUnitKinematics('combat-north-abrams', t);
    const sTarget = getCombatUnitKinematics('combat-south-abrams', t);
    const aimWorld = Math.atan2(sTarget.position.x - k.position.x, sTarget.position.z - k.position.z);
    const { recoil, flash } = maxFirePulse(northAbramsShots);
    const settleFactor = 1 - smoothstep(97.5, 102.0, t);
    northAbrams.visible = true;
    northAbrams.opacity = combatAppear;
    northAbrams.position = k.position;
    northAbrams.yaw = k.yaw;
    northAbrams.steerAngle = k.steerAngle;
    northAbrams.turretYaw = (aimWorld - k.yaw + Math.sin(t * 0.25) * 0.08) * settleFactor;
    northAbrams.barrelElev = 0.07 * settleFactor;
    northAbrams.barrelRecoil = recoil;
    northAbrams.muzzleFlash = flash;
    northAbrams.pitch = -recoil * 0.035;
    northAbrams.wheelRollRad = k.dist / 0.42;
    northAbrams.speedMps = computeSpeed('combat-north-abrams');
    northAbrams.shotTimestamps = northAbramsShots;
  }
  out.push(northAbrams);

  // North M1296 Stryker Dragoon (rolling 8x8 & firing 30mm bursts)
  const northDragoon = makeVehicleBase('combat-north-dragoon', 'dragoon', 'north');
  const northDragoonShots = [58.2, 64.1, 92.8, 96.5];
  if (combatAppear > 0.01) {
    const k = getCombatUnitKinematics('combat-north-dragoon', t);
    const sTarget = getCombatUnitKinematics('combat-south-abrams', t);
    const aimWorld = Math.atan2(sTarget.position.x - k.position.x, sTarget.position.z - k.position.z);
    const { recoil, flash } = maxFirePulse(northDragoonShots);
    const settleFactor = 1 - smoothstep(97.5, 102.0, t);
    northDragoon.visible = true;
    northDragoon.opacity = combatAppear;
    northDragoon.position = k.position;
    northDragoon.yaw = k.yaw;
    northDragoon.steerAngle = k.steerAngle;
    northDragoon.turretYaw = (aimWorld - k.yaw + Math.cos(t * 0.35) * 0.1) * settleFactor;
    northDragoon.barrelElev = 0.06 * settleFactor;
    northDragoon.barrelRecoil = recoil * 0.55;
    northDragoon.muzzleFlash = flash;
    northDragoon.wheelRollRad = k.dist / 0.56;
    northDragoon.speedMps = computeSpeed('combat-north-dragoon');
    northDragoon.shotTimestamps = northDragoonShots;
  }
  out.push(northDragoon);

  // South M1A2 Abrams (counter-advancing along South bank & firing 120mm cannon)
  const southAbrams = makeVehicleBase('combat-south-abrams', 'abrams', 'south');
  const southAbramsShots = [57.6, 63.4, 91.2, 94.2];
  if (combatAppear > 0.01) {
    const k = getCombatUnitKinematics('combat-south-abrams', t);
    const nTarget = getCombatUnitKinematics('combat-north-abrams', t);
    const aimWorld = Math.atan2(nTarget.position.x - k.position.x, nTarget.position.z - k.position.z);
    const { recoil, flash } = maxFirePulse(southAbramsShots);
    const settleFactor = 1 - smoothstep(97.5, 102.0, t);
    southAbrams.visible = true;
    southAbrams.opacity = combatAppear;
    southAbrams.position = k.position;
    southAbrams.yaw = k.yaw;
    southAbrams.steerAngle = k.steerAngle;
    southAbrams.turretYaw = (aimWorld - k.yaw + Math.sin(t * 0.28 + 1.2) * 0.09) * settleFactor;
    southAbrams.barrelElev = 0.07 * settleFactor;
    southAbrams.barrelRecoil = recoil;
    southAbrams.muzzleFlash = flash;
    southAbrams.pitch = -recoil * 0.035;
    southAbrams.wheelRollRad = k.dist / 0.42;
    southAbrams.speedMps = computeSpeed('combat-south-abrams');
    southAbrams.shotTimestamps = southAbramsShots;
  }
  out.push(southAbrams);

  // South M1296 Stryker Dragoon (maneuvering along South Corniche & firing 30mm bursts)
  const southDragoon = makeVehicleBase('combat-south-dragoon', 'dragoon', 'south');
  const southDragoonShots = [59.4, 65.5, 91.5, 95.0];
  if (combatAppear > 0.01) {
    const k = getCombatUnitKinematics('combat-south-dragoon', t);
    const nTarget = getCombatUnitKinematics('combat-east-dragoon', t);
    const aimWorld = Math.atan2(nTarget.position.x - k.position.x, nTarget.position.z - k.position.z);
    const { recoil, flash } = maxFirePulse(southDragoonShots);
    const settleFactor = 1 - smoothstep(97.5, 102.0, t);
    southDragoon.visible = true;
    southDragoon.opacity = combatAppear;
    southDragoon.position = k.position;
    southDragoon.yaw = k.yaw;
    southDragoon.steerAngle = k.steerAngle;
    southDragoon.turretYaw = (aimWorld - k.yaw + Math.sin(t * 0.36 + 2.4) * 0.1) * settleFactor;
    southDragoon.barrelElev = 0.07 * settleFactor;
    southDragoon.barrelRecoil = recoil * 0.55;
    southDragoon.muzzleFlash = flash;
    southDragoon.wheelRollRad = k.dist / 0.56;
    southDragoon.speedMps = computeSpeed('combat-south-dragoon');
    southDragoon.shotTimestamps = southDragoonShots;
  }
  out.push(southDragoon);

  // East Flank M1296 Stryker Dragoon (widening war across East bridge sector)
  const eastDragoon = makeVehicleBase('combat-east-dragoon', 'dragoon', 'north');
  const eastDragoonShots = [57.0, 66.2, 93.4];
  if (combatAppear > 0.01) {
    const k = getCombatUnitKinematics('combat-east-dragoon', t);
    const sTarget = getCombatUnitKinematics('combat-south-dragoon', t);
    const aimWorld = Math.atan2(sTarget.position.x - k.position.x, sTarget.position.z - k.position.z);
    const { recoil, flash } = maxFirePulse(eastDragoonShots);
    const settleFactor = 1 - smoothstep(97.5, 102.0, t);
    eastDragoon.visible = true;
    eastDragoon.opacity = combatAppear;
    eastDragoon.position = k.position;
    eastDragoon.yaw = k.yaw;
    eastDragoon.steerAngle = k.steerAngle;
    eastDragoon.turretYaw = (aimWorld - k.yaw) * settleFactor;
    eastDragoon.barrelElev = 0.06 * settleFactor;
    eastDragoon.barrelRecoil = recoil * 0.55;
    eastDragoon.muzzleFlash = flash;
    eastDragoon.wheelRollRad = k.dist / 0.56;
    eastDragoon.speedMps = computeSpeed('combat-east-dragoon');
    eastDragoon.shotTimestamps = eastDragoonShots;
  }
  out.push(eastDragoon);

  // 13: M142 HIMARS MLRS (Scene 07 & Scene 10 rocket launches, t = 38..108.5)
  const himars = makeVehicleBase('combat-north-himars', 'himars', 'north');
  const himarsOpacity = smoothstep(38.0, 41.0, t) * combatFadeOut;
  if (himarsOpacity > 0.01) {
    const podRaise = EASINGS.easeInOutCubic(smoothstep(64.5, 67.2, t)) * (1 - smoothstep(98.5, 103.5, t));
    const rocket1 = t >= 67.3 ? 1 : 0;
    const rocket2 = t >= 91.2 ? 1 : 0;
    const rocket3 = t >= 92.6 ? 1 : 0;
    himars.visible = true;
    himars.opacity = himarsOpacity;
    himars.position = HIMARS_POS;
    himars.yaw = HIMARS_YAW;
    himars.turretYaw = 0;
    himars.barrelElev = podRaise * 0.62;
    himars.rocketLaunchedCount = rocket1 + rocket2 + rocket3;
    const flash1 = t >= 67.3 && t < 67.8 ? 1 - (t - 67.3) / 0.5 : 0;
    const flash2 = t >= 91.2 && t < 91.7 ? 1 - (t - 91.2) / 0.5 : 0;
    const flash3 = t >= 92.6 && t < 93.1 ? 1 - (t - 92.6) / 0.5 : 0;
    himars.muzzleFlash = Math.max(flash1, flash2, flash3);
  }
  out.push(himars);

  // 14: M777 155mm Howitzer Battery (combat-m109-paladin slot -> real M777HowitzerElement, Scene 08 & 10)
  const paladin = makeVehicleBase('combat-m109-paladin', 'paladin', 'north');
  const paladinOpacity = smoothstep(38.0, 41.0, t) * combatFadeOut;
  const paladinShots = [PALADIN_FIRE_TIME, 91.8, 95.2];
  if (paladinOpacity > 0.01) {
    const elevPrep = EASINGS.easeInOutCubic(smoothstep(69.5, 71.8, t));
    const lowerAfter = smoothstep(98.5, 103.5, t);
    const barrelElev = lerp(0.28, 0.62, elevPrep) * (1 - lowerAfter * 0.55);

    const { recoil, flash } = maxFirePulse(paladinShots);
    const postFire = t - PALADIN_FIRE_TIME;
    const pitch =
      postFire >= 0 && postFire < 1.8
        ? -Math.sin(clamp01(postFire / 0.75) * Math.PI) * 0.055 * (1 - postFire / 1.8)
        : 0;
    paladin.visible = true;
    paladin.opacity = paladinOpacity;
    paladin.position = PALADIN_POS;
    paladin.yaw = PALADIN_YAW;
    paladin.barrelElev = barrelElev;
    paladin.barrelRecoil = recoil * 1.4;
    paladin.pitch = pitch;
    paladin.muzzleFlash = flash;
    paladin.shotTimestamps = paladinShots;
  }
  out.push(paladin);

  // 14: Bridge-Approach Target Tactical Truck (intact 60..79s -> destroyed/charred 79..108.5s)
  const targetTruck = makeVehicleBase('bridge-target-truck', 'target-truck', 'south');
  const targetFade = smoothstep(60.0, 62.0, t) * combatFadeOut;
  if (targetFade > 0.01) {
    targetTruck.visible = true;
    targetTruck.opacity = targetFade;
    targetTruck.position = BRIDGE_TARGET_POS;
    targetTruck.yaw = CENTER_BRIDGE.rotationY + 0.35;
    if (t >= SHELL_IMPACT_TIME) {
      const impactShake = t - SHELL_IMPACT_TIME < 0.6 ? Math.sin((t - SHELL_IMPACT_TIME) * 28) * 0.08 : 0;
      targetTruck.roll = 0.18 + impactShake;
      targetTruck.pitch = -0.11;
      targetTruck.turretYaw = 1; // flag rendered charred state after impact
    }
  }
  out.push(targetTruck);

  // 15: Burned & Destroyed Military Humvee (Scene 12 aftermath + Sunrise + Finale, t = 104..140)
  const burnedHumvee = makeVehicleBase('aftermath-burned-humvee', 'humvee-burned', 'neutral');
  const humveeOpacity = smoothstep(104.0, 108.5, t);
  if (humveeOpacity > 0.01) {
    burnedHumvee.visible = true;
    burnedHumvee.opacity = humveeOpacity;
    burnedHumvee.position = BURNED_HUMVEE_POS;
    burnedHumvee.yaw = -0.72;
    burnedHumvee.roll = -0.095;
    burnedHumvee.pitch = 0.03;
  }
  out.push(burnedHumvee);

  // 16-20: Scene 14 Finale Three Checkpoints Reinforcement Convoy (t = 123..140)
  const finaleFade = smoothstep(123.0, 125.0, t);
  const finaleSpecs: Array<{
    id: string;
    kind: VehicleKind;
    route: SampledRoadRoute;
    depart: number;
    dur: number;
    laneOffset: number;
  }> = [
    {
      id: 'finale-center-dragoon-1',
      kind: 'dragoon',
      route: ROUTE_FINALE_CENTER_AND_WEST,
      depart: 123.5,
      dur: 15.5,
      laneOffset: 2.0,
    },
    {
      id: 'finale-center-abrams-2',
      kind: 'abrams',
      route: ROUTE_FINALE_CENTER_AND_WEST,
      depart: 125.0,
      dur: 15.0,
      laneOffset: 2.0,
    },
    {
      id: 'finale-west-dragoon-3',
      kind: 'dragoon',
      route: ROUTE_FINALE_WEST_BRANCH,
      depart: 124.2,
      dur: 15.5,
      laneOffset: 2.0,
    },
    {
      id: 'finale-east-m1070-4',
      kind: 'm1070',
      route: ROUTE_FINALE_EAST_BRANCH,
      depart: 123.8,
      dur: 16.0,
      laneOffset: 2.0,
    },
    {
      id: 'finale-east-dragoon-5',
      kind: 'dragoon',
      route: ROUTE_FINALE_EAST_BRANCH,
      depart: 125.5,
      dur: 15.0,
      laneOffset: 2.0,
    },
  ];

  for (let i = 0; i < finaleSpecs.length; i++) {
    const fs = finaleSpecs[i];
    const v = makeVehicleBase(fs.id, fs.kind, 'north');
    if (finaleFade > 0.01) {
      const stopGap = i === 1 || i === 4 ? 22 : 8;
      const targetDist = Math.max(20, fs.route.totalLength - stopGap);
      const { dist, speedMps } = evaluateConvoyProgress(t, fs.depart, fs.dur, targetDist);
      const s = sampleRoadRouteAtDistance(fs.route, dist, fs.laneOffset);
      v.visible = true;
      v.opacity = finaleFade;
      v.position = s.position;
      v.yaw = s.yaw;
      v.steerAngle = s.steerAngle;
      v.wheelRollRad = dist / 0.58;
      v.speedMps = speedMps;
    }
    out.push(v);
  }

  return out;
}

// ---------------------------------------------------------------------------
// Infantry Choreography (M1070 Dismount + North & South Tactical Combat)
// ---------------------------------------------------------------------------

interface InfantryBlueprint {
  id: string;
  faction: 'north' | 'south';
  type: 'dismount' | 'sector-north' | 'sector-south';
  index: number;
  deploySpot: { x: number; z: number };
  fallbackAimYaw: number;
}

function buildInfantryBlueprints(): InfantryBlueprint[] {
  const list: InfantryBlueprint[] = [];
  const mPos = M1070_STOP_SAMPLE.position;
  const mYaw = M1070_STOP_SAMPLE.yaw;
  const backX = -Math.sin(mYaw);
  const backZ = -Math.cos(mYaw);
  const rightX = Math.cos(mYaw);
  const rightZ = -Math.sin(mYaw);

  // 8 Dismount Soldiers exiting M1070 rear cargo bay and fanning into North-Castle tactical line
  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const rank = Math.floor(i / 2);
    const lateral = side * (3.2 + rank * 2.4);
    const forward = -5.8 - rank * 2.2;
    list.push({
      id: `dismount-soldier-${i}`,
      faction: 'north',
      type: 'dismount',
      index: i,
      deploySpot: {
        x: mPos.x + rightX * lateral + backX * (-forward),
        z: mPos.z + rightZ * lateral + backZ * (-forward),
      },
      fallbackAimYaw: Math.atan2(SOUTH_ABRAMS_POS.x - mPos.x, SOUTH_ABRAMS_POS.z - mPos.z),
    });
  }

  // 6 North Combat Sector Soldiers (around North Abrams & Riverbank Ridge)
  const northOffsets = [
    [-190, -124],
    [-182, -128],
    [-168, -122],
    [-228, -142],
    [-214, -146],
    [-156, -128],
  ];
  for (let i = 0; i < northOffsets.length; i++) {
    const [sx, sz] = northOffsets[i];
    list.push({
      id: `north-combat-soldier-${i}`,
      faction: 'north',
      type: 'sector-north',
      index: i,
      deploySpot: { x: sx, z: sz },
      fallbackAimYaw: Math.atan2(SOUTH_ABRAMS_POS.x - sx, SOUTH_ABRAMS_POS.z - sz),
    });
  }

  // 6 South Combat Sector Soldiers (South Corniche / Palms)
  const southOffsets = [
    [-148, 178],
    [-132, 172],
    [-118, 180],
    [168, 188],
    [182, 182],
    [210, 192],
  ];
  for (let i = 0; i < southOffsets.length; i++) {
    const [sx, sz] = southOffsets[i];
    list.push({
      id: `south-combat-soldier-${i}`,
      faction: 'south',
      type: 'sector-south',
      index: i,
      deploySpot: { x: sx, z: sz },
      fallbackAimYaw: Math.atan2(NORTH_ABRAMS_POS.x - sx, NORTH_ABRAMS_POS.z - sz),
    });
  }

  return list;
}

const INFANTRY_BLUEPRINTS = buildInfantryBlueprints();

function evaluateInfantry(t: number): InfantryPoseState[] {
  const results: InfantryPoseState[] = [];
  const combatFadeOut = 1 - smoothstep(103.5, 108.5, t);
  const mPos = M1070_STOP_SAMPLE.position;
  const mYaw = M1070_STOP_SAMPLE.yaw;
  const backX = -Math.sin(mYaw);
  const backZ = -Math.cos(mYaw);
  const rightX = Math.cos(mYaw);
  const rightZ = -Math.sin(mYaw);

  for (const bp of INFANTRY_BLUEPRINTS) {
    if (bp.type === 'dismount') {
      // Staggered dismount starts at t = 30.2s after ramp is fully lowered!
      const exitStart = 30.2 + bp.index * 0.65;
      const insideFade = smoothstep(28.0, 29.5, t);
      const dismountFadeOut = 1 - smoothstep(47.0, 51.0, t);
      const opacity = insideFade * dismountFadeOut;

      if (opacity <= 0.01 || t < 28.0) {
        results.push({
          id: bp.id,
          faction: bp.faction,
          visible: false,
          opacity: 0,
          position: { x: bp.deploySpot.x, y: getTerrainGroundHeight(bp.deploySpot.x, bp.deploySpot.z), z: bp.deploySpot.z },
          yaw: mYaw + Math.PI,
          stance: 'inside',
          stridePhase: 0,
          aimPitch: 0,
          kneelAmount: 0,
          muzzleFlash: 0,
        });
        continue;
      }

      const sideSlot = (bp.index % 2 === 0 ? -0.45 : 0.45);
      const insideLocalZ = -1.4 - (bp.index % 4) * 0.35; // inside truck cargo bed
      const insidePos: WorldPosition = {
        x: mPos.x + rightX * sideSlot - backX * insideLocalZ,
        y: mPos.y + 1.32, // truck cargo floor height
        z: mPos.z + rightZ * sideSlot - backZ * insideLocalZ,
      };
      const rampEndPos: WorldPosition = {
        x: mPos.x + rightX * sideSlot + backX * 5.65,
        y: getTerrainGroundHeight(mPos.x + rightX * sideSlot + backX * 5.65, mPos.z + rightZ * sideSlot + backZ * 5.65),
        z: mPos.z + rightZ * sideSlot + backZ * 5.65,
      };
      const deployY = getTerrainGroundHeight(bp.deploySpot.x, bp.deploySpot.z);
      const finalPos: WorldPosition = { x: bp.deploySpot.x, y: deployY, z: bp.deploySpot.z };

      let pos = insidePos;
      let yaw = mYaw + Math.PI;
      let stance: InfantryStance = 'inside';
      let stridePhase = 0;
      let kneelAmount = 0;

      if (t >= exitStart) {
        const dtExit = t - exitStart;
        if (dtExit < 1.65) {
          // Stage A: Stepping out of bay & descending the lowered rear ramp cleanly onto terrain
          const u = EASINGS.easeInOutSine(clamp01(dtExit / 1.65));
          pos = {
            x: lerp(insidePos.x, rampEndPos.x, u),
            y: lerp(insidePos.y, rampEndPos.y, u),
            z: lerp(insidePos.z, rampEndPos.z, u),
          };
          stance = 'dismounting';
          stridePhase = dtExit * 9.5;
          yaw = mYaw + Math.PI;
        } else if (dtExit < 4.4) {
          // Stage B: Dispersing outward across ground to tactical cover position
          const u = EASINGS.easeOutCubic(clamp01((dtExit - 1.65) / 2.75));
          pos = {
            x: lerp(rampEndPos.x, finalPos.x, u),
            y: getTerrainGroundHeight(lerp(rampEndPos.x, finalPos.x, u), lerp(rampEndPos.z, finalPos.z, u)),
            z: lerp(rampEndPos.z, finalPos.z, u),
          };
          stance = 'moving';
          stridePhase = dtExit * 10.5;
          yaw = Math.atan2(finalPos.x - rampEndPos.x, finalPos.z - rampEndPos.z);
        } else {
          // Stage C: Holding tactical posture (alternating kneeling/aiming/standing)
          pos = finalPos;
          yaw = bp.fallbackAimYaw;
          const isKneeler = bp.index % 2 === 1;
          stance = isKneeler ? 'kneeling' : 'aiming';
          kneelAmount = isKneeler ? smoothstep(4.4, 5.1, dtExit) : 0;
        }
      }

      results.push({
        id: bp.id,
        faction: bp.faction,
        visible: true,
        opacity,
        position: pos,
        yaw,
        stance,
        stridePhase,
        aimPitch: stance === 'aiming' || stance === 'kneeling' ? 0.06 : 0,
        kneelAmount,
        muzzleFlash: 0,
      });
      continue;
    }

    // Combat sector infantry (North & South, active t = 37..108.5)
    const appear = smoothstep(37.0 + bp.index * 0.5, 40.0 + bp.index * 0.5, t) * combatFadeOut;
    if (appear <= 0.01) {
      results.push({
        id: bp.id,
        faction: bp.faction,
        visible: false,
        opacity: 0,
        position: { x: bp.deploySpot.x, y: getTerrainGroundHeight(bp.deploySpot.x, bp.deploySpot.z), z: bp.deploySpot.z },
        yaw: bp.fallbackAimYaw,
        stance: 'standing',
        stridePhase: 0,
        aimPitch: 0,
        kneelAmount: 0,
        muzzleFlash: 0,
      });
      continue;
    }

    // Deterministic multi-state tactical cycle per soldier (moving, kneeling, aiming, firing, standing)
    const phase = bp.index * 1.7 + (bp.faction === 'south' ? 3.1 : 0);
    const localCycle = ((t * 0.16 + phase) % 1 + 1) % 1;
    const isCombatActive = t >= 42.0 && t <= 98.5;

    // Micro-repositioning along cover line so infantry feel alive without wandering off terrain
    const shiftFrac = Math.sin(t * 0.42 + phase) * 0.5 + 0.5;
    const shiftX = Math.cos(bp.fallbackAimYaw) * (shiftFrac - 0.5) * 4.5;
    const shiftZ = -Math.sin(bp.fallbackAimYaw) * (shiftFrac - 0.5) * 4.5;
    const wx = bp.deploySpot.x + (isCombatActive && localCycle < 0.22 ? shiftX : 0);
    const wz = bp.deploySpot.z + (isCombatActive && localCycle < 0.22 ? shiftZ : 0);
    const wy = getTerrainGroundHeight(wx, wz);

    let stance: InfantryStance = 'standing';
    let kneelAmount = 0;
    let stridePhase = 0;
    let muzzleFlash = 0;

    if (!isCombatActive) {
      stance = 'standing';
    } else if (localCycle < 0.22) {
      stance = 'moving';
      stridePhase = t * 9.2 + phase;
    } else if (localCycle < 0.52) {
      stance = 'kneeling';
      kneelAmount = smoothstep(0.22, 0.28, localCycle) * (1 - smoothstep(0.47, 0.52, localCycle));
    } else if (localCycle < 0.84) {
      stance = 'firing';
      kneelAmount = bp.index % 2 === 0 ? 0.65 : 0;
      const fireBeat = ((t * 2.1 + phase) % 1 + 1) % 1;
      muzzleFlash = fireBeat < 0.14 ? 1 - fireBeat / 0.14 : 0;
    } else {
      stance = 'aiming';
    }

    results.push({
      id: bp.id,
      faction: bp.faction,
      visible: true,
      opacity: appear,
      position: { x: wx, y: wy, z: wz },
      yaw: bp.fallbackAimYaw + Math.sin(t * 0.6 + phase) * 0.14,
      stance,
      stridePhase,
      aimPitch: stance === 'firing' ? 0.08 : 0.03,
      kneelAmount,
      muzzleFlash,
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Atmospheric & Sunrise Lighting State (Scene 13 Real Environmental Shift)
// ---------------------------------------------------------------------------

function evaluateAtmosphere(t: number): AtmosphereState {
  // Full nocturnal combat across Scenes 01-12 (0..120s), easing gently into first-dawn twilight (120..140s)
  const sunriseProgress = EASINGS.easeInOutSine(smoothstep(120.0, 138.0, t));
  const nightStrength = lerp(1.0, 0.55, sunriseProgress);
  const battlePeak = smoothstep(40.0, 62.0, t) * (1 - smoothstep(97.0, 110.0, t));

  // Moon / first-dawn rim direction
  const sunAzimuthDeg = lerp(74, 98, sunriseProgress);
  const sunElevationDeg = lerp(14, 22, sunriseProgress);
  const sunColorHex = lerpHexColor('#7ba6eb', '#ffaa4f', sunriseProgress);
  const sunIntensity = lerp(0.35, 1.55, sunriseProgress);

  const hemiSkyHex = lerpHexColor('#1c335c', '#c88b52', sunriseProgress);
  const hemiGroundHex = lerpHexColor('#0d1410', '#2b251c', sunriseProgress);
  const hemiIntensity = lerp(0.32, 0.78, sunriseProgress);

  const horizonGlowOpacity = lerp(0.04, 0.72, sunriseProgress) * (1 - 0.15 * battlePeak);
  const horizonGlowColorHex = lerpHexColor('#1f3b68', '#ff9d3b', sunriseProgress);

  const burnedHumveePresent = smoothstep(105.0, 110.0, t);
  const emberFlicker = 0.7 + 0.3 * Math.sin(t * 6.4) * Math.cos(t * 11.2);
  const burnedHumveeEmberStrength = burnedHumveePresent * emberFlicker * lerp(1.0, 0.65, sunriseProgress);
  const burnedHumveeSmokeStrength = burnedHumveePresent * lerp(1.0, 0.65, sunriseProgress);

  const m109Post = t - PALADIN_FIRE_TIME;
  const m109SmokePlumeStrength = m109Post >= 0 && m109Post < 10 ? (1 - smoothstep(2.0, 10.0, m109Post)) : 0;

  const impactPost = t - SHELL_IMPACT_TIME;
  const bridgeWreckSmokeStrength =
    impactPost >= 0.4 && t < 110
      ? smoothstep(0.4, 2.2, impactPost) * (1 - smoothstep(97.0, 108.5, t))
      : 0;

  const himarsLaunchGlow =
    (t >= 67.2 && t < 69.5 ? 1 - (t - 67.2) / 2.3 : 0) +
    (t >= 91.1 && t < 93.8 ? 1 - (t - 91.1) / 2.7 : 0);

  return {
    nightStrength,
    sunriseProgress,
    battleTension: battlePeak,
    sunAzimuthDeg,
    sunElevationDeg,
    sunColorHex,
    sunIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    horizonGlowOpacity,
    horizonGlowColorHex,
    burnedHumveeEmberStrength,
    burnedHumveeSmokeStrength,
    m109SmokePlumeStrength,
    bridgeWreckSmokeStrength,
    himarsLaunchGlow: Math.min(1, himarsLaunchGlow),
  };
}

// ---------------------------------------------------------------------------
// Public Master Deterministic Evaluator
// ---------------------------------------------------------------------------

export function evaluateFirstDawnTimeline(timeSeconds: number): FirstDawnFrameState {
  const t = Math.max(0, Math.min(FIRST_DAWN_DURATION_SECONDS, timeSeconds));
  const scene = getSceneAtTime(t);

  const paladinPost = t - PALADIN_FIRE_TIME;
  const paladinShake =
    paladinPost >= 0 && paladinPost < 0.65 ? Math.pow(1 - paladinPost / 0.65, 2) * 0.42 : 0;

  const impactPost = t - SHELL_IMPACT_TIME;
  const impactShake =
    impactPost >= 0 && impactPost < 0.85 ? Math.pow(1 - impactPost / 0.85, 2) * 0.55 : 0;

  const camera = evaluateCamera(t, Math.max(paladinShake, impactShake));
  const vehicles = evaluateVehicles(t);
  const infantry = evaluateInfantry(t);
  const tracers = evaluateTracers(t);
  const artilleryShell = evaluateArtilleryShell(t);
  const bridgeExplosion = evaluateExplosion(t, SHELL_IMPACT_TIME, BRIDGE_TARGET_POS, 1.15);

  // Secondary tactical explosions during Battle Peak (Scene 10) visible in active North & South combat zones
  const secondaryImpacts: ExplosionState[] = [
    evaluateExplosion(t, 91.8, { x: -198, y: getTerrainGroundHeight(-198, -128), z: -128 }, 0.85),
    evaluateExplosion(t, 95.4, { x: -152, y: getTerrainGroundHeight(-152, 162), z: 162 }, 0.92),
  ];

  const atmosphere = evaluateAtmosphere(t);

  return {
    timeSeconds: t,
    normalizedProgress: clamp01(t / FIRST_DAWN_DURATION_SECONDS),
    scene,
    camera,
    vehicles,
    infantry,
    tracers,
    artilleryShell,
    bridgeExplosion,
    secondaryImpacts,
    atmosphere,
  };
}

export function getFirstDawnKeyLocations() {
  return {
    paladinPos: PALADIN_POS,
    paladinYaw: PALADIN_YAW,
    bridgeTargetPos: BRIDGE_TARGET_POS,
    burnedHumveePos: BURNED_HUMVEE_POS,
    himarsPos: HIMARS_POS,
    m1070StopSample: M1070_STOP_SAMPLE,
    northAbramsPos: NORTH_ABRAMS_POS,
    southAbramsPos: SOUTH_ABRAMS_POS,
  };
}
