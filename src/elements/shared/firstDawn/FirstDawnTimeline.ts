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
  { id: '01-silent-dawn', titleEn: 'Overhead Night Battle Opening', titleAr: 'افتتاحية المعركة الليلية من الأعلى', startSec: 0, endSec: 7 },
  { id: '02-two-convoys', titleEn: 'Three M1070 Column & Line-Up', titleAr: 'رتل ثلاث ناقلات M1070 واصطفافها', startSec: 7, endSec: 17 },
  { id: '03-m1070-dismount', titleEn: 'Rear Doors Open, Dismount & Direct Firefight', titleAr: 'فتح أبواب الناقلات ونزول الجنود والاشتباك المباشر', startSec: 17, endSec: 29 },
  { id: '04-battlefield-expands', titleEn: 'Overhead Battle Expansion', titleAr: 'منظور علوي لاتساع ساحة المعركة', startSec: 29, endSec: 34 },
  { id: '05-infantry-engagement', titleEn: 'Tank Duel: Advance, Pause, Fire & Return Shell', titleAr: 'مبارزة الدبابات وتبادل القذائف', startSec: 34, endSec: 45 },
  { id: '06-tracer-fire', titleEn: 'Armored Crossfire & Tracer Storm', titleAr: 'نيران الخطاطات وتصاعد الاشتباك', startSec: 45, endSec: 56 },
  { id: '07-vehicles-in-combat', titleEn: 'Multi-Sector Armor & HIMARS Salvos', titleAr: 'قتال المدرعات وراجمات الصواريخ', startSec: 56, endSec: 65 },
  { id: '08-m109-artillery', titleEn: 'Low-Angle Howitzer Blast', titleAr: 'مدفع الهاوتزر من زاوية سفلية وإطلاق القذيفة', startSec: 65, endSec: 76 },
  { id: '09-bridge-impact', titleEn: 'Target Approach Wait & Detonation', titleAr: 'الانتظار في موقع الهدف ثم الانفجار', startSec: 76, endSec: 88 },
  { id: '10-battle-peak', titleEn: 'Falcon View: Fierce Battle Peak', titleAr: 'منظور الصقر من السماء لذروة المعركة', startSec: 88, endSec: 103 },
  { id: '11-combat-ends', titleEn: 'Combat Gradually Ends', titleAr: 'تراجع الاشتباك وتوقفه', startSec: 103, endSec: 112 },
  { id: '12-burned-humvee', titleEn: 'The Burned Humvee', titleAr: 'الهمفي المحترقة', startSec: 112, endSec: 122 },
  { id: '13-sunrise', titleEn: 'First Dawn Sunrise', titleAr: 'بزوغ الفجر الأول', startSec: 122, endSec: 129 },
  { id: '14-three-checkpoints', titleEn: 'Three Checkpoints Finale', titleAr: 'انتشار التعزيزات إلى الحواجز الثلاثة', startSec: 129, endSec: 140 },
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
  nightStrength: number;
  sunriseProgress: number;
  battleTension: number;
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

// Scene 02-03 Three M1070 Troop Carrier Arrival Column Route
const ROUTE_M1070_ARRIVAL = buildRouteFromWaypoints([
  { x: -460, z: -170 },
  { x: -300, z: -168 },
  { x: -215, z: -165 },
  { x: -165, z: -175 },
]);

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

// Bridge Impact Target (enemy M1070 supply carrier on South bridge approach)
const BRIDGE_TARGET_2D = offsetAlongBridge(CENTER_BRIDGE, 'south', 52, 4.2);
const BRIDGE_TARGET_POS: WorldPosition = {
  x: BRIDGE_TARGET_2D.x,
  y: getTerrainGroundHeight(BRIDGE_TARGET_2D.x, BRIDGE_TARGET_2D.z) + 0.16,
  z: BRIDGE_TARGET_2D.z,
};

// M777 155mm Howitzer Primary Firing Position (clear North-Castle ground overlooking river)
const PALADIN_POS_2D = { x: -305, z: -175 };
const PALADIN_POS: WorldPosition = {
  x: PALADIN_POS_2D.x,
  y: getTerrainGroundHeight(PALADIN_POS_2D.x, PALADIN_POS_2D.z),
  z: PALADIN_POS_2D.z,
};
const PALADIN_YAW = Math.atan2(BRIDGE_TARGET_POS.x - PALADIN_POS.x, BRIDGE_TARGET_POS.z - PALADIN_POS.z);

// Second M777 Support Howitzer Position
const M777_SUPPORT_POS_2D = { x: -326, z: -194 };
const M777_SUPPORT_POS: WorldPosition = {
  x: M777_SUPPORT_POS_2D.x,
  y: getTerrainGroundHeight(M777_SUPPORT_POS_2D.x, M777_SUPPORT_POS_2D.z),
  z: M777_SUPPORT_POS_2D.z,
};
const M777_SUPPORT_YAW = Math.atan2(BRIDGE_TARGET_POS.x + 25 - M777_SUPPORT_POS.x, BRIDGE_TARGET_POS.z + 18 - M777_SUPPORT_POS.z);

// Burned Humvee Aftermath Position
const BURNED_HUMVEE_2D = { x: -118, z: -135 };
const BURNED_HUMVEE_POS: WorldPosition = {
  x: BURNED_HUMVEE_2D.x,
  y: getTerrainGroundHeight(BURNED_HUMVEE_2D.x, BURNED_HUMVEE_2D.z),
  z: BURNED_HUMVEE_2D.z,
};

// HIMARS Positions (North-East & South-East)
const HIMARS_2D = { x: 285, z: -225 };
const HIMARS_POS: WorldPosition = {
  x: HIMARS_2D.x,
  y: getTerrainGroundHeight(HIMARS_2D.x, HIMARS_2D.z),
  z: HIMARS_2D.z,
};
const HIMARS_YAW = Math.atan2(210 - HIMARS_2D.x, 220 - HIMARS_2D.z);

const SOUTH_HIMARS_2D = { x: 265, z: 245 };
const SOUTH_HIMARS_POS: WorldPosition = {
  x: SOUTH_HIMARS_2D.x,
  y: getTerrainGroundHeight(SOUTH_HIMARS_2D.x, SOUTH_HIMARS_2D.z),
  z: SOUTH_HIMARS_2D.z,
};
const SOUTH_HIMARS_YAW = Math.atan2(-160 - SOUTH_HIMARS_2D.x, -180 - SOUTH_HIMARS_2D.z);

// ---------------------------------------------------------------------------
// Expanded Combat Maneuver Paths (12 Armored Units Across North & South)
// ---------------------------------------------------------------------------

const COMBAT_PATHS: Record<string, PolylinePath> = {
  'combat-north-abrams': buildPolylinePath([
    { x: -222, z: -168 },
    { x: -182, z: -138 },
    { x: -142, z: -126 },
    { x: -96, z: -128 },
  ]),
  'combat-north-abrams-2': buildPolylinePath([
    { x: -375, z: -162 },
    { x: -335, z: -142 },
    { x: -295, z: -132 },
    { x: -255, z: -134 },
  ]),
  'combat-north-abrams-3': buildPolylinePath([
    { x: 75, z: -158 },
    { x: 42, z: -138 },
    { x: 12, z: -128 },
    { x: -24, z: -128 },
  ]),
  'combat-north-dragoon': buildPolylinePath([
    { x: -275, z: -180 },
    { x: -242, z: -160 },
    { x: -206, z: -146 },
    { x: -168, z: -148 },
  ]),
  'combat-north-dragoon-2': buildPolylinePath([
    { x: -455, z: -188 },
    { x: -415, z: -168 },
    { x: -375, z: -154 },
    { x: -335, z: -152 },
  ]),
  'combat-east-dragoon': buildPolylinePath([
    { x: 220, z: -192 },
    { x: 178, z: -165 },
    { x: 136, z: -152 },
    { x: 100, z: -148 },
  ]),
  'combat-south-abrams': buildPolylinePath([
    { x: -165, z: 224 },
    { x: -138, z: 192 },
    { x: -105, z: 174 },
    { x: -68, z: 168 },
  ]),
  'combat-south-abrams-2': buildPolylinePath([
    { x: -320, z: 212 },
    { x: -280, z: 186 },
    { x: -240, z: 172 },
    { x: -202, z: 168 },
  ]),
  'combat-south-abrams-3': buildPolylinePath([
    { x: 88, z: 224 },
    { x: 62, z: 192 },
    { x: 32, z: 174 },
    { x: 0, z: 168 },
  ]),
  'combat-south-dragoon': buildPolylinePath([
    { x: 242, z: 214 },
    { x: 198, z: 202 },
    { x: 152, z: 186 },
    { x: 112, z: 176 },
  ]),
  'combat-south-dragoon-2': buildPolylinePath([
    { x: -85, z: 232 },
    { x: -52, z: 208 },
    { x: -18, z: 198 },
    { x: 16, z: 194 },
  ]),
  'combat-south-west-dragoon': buildPolylinePath([
    { x: -425, z: 220 },
    { x: -385, z: 198 },
    { x: -345, z: 184 },
    { x: -305, z: 180 },
  ]),
};

const NORTH_ABRAMS_POS: WorldPosition = {
  x: -175,
  y: getTerrainGroundHeight(-175, -135),
  z: -135,
};
const SOUTH_ABRAMS_POS: WorldPosition = {
  x: -135,
  y: getTerrainGroundHeight(-135, 195),
  z: 195,
};

function getCombatUnitProgress(unitId: string, t: number): number {
  if (unitId === 'combat-north-abrams') {
    // Rolls forward (33.5 -> 37.2s), PAUSES cleanly for tank duel shot at 38.4s, then resumes maneuver!
    return smoothstep(33.5, 37.2, t) * 0.28 + smoothstep(39.3, 98.5, t) * 0.72;
  }
  if (unitId === 'combat-south-abrams') {
    // Rolls forward (34.0 -> 40.5s), PAUSES cleanly for return cannon shot at 41.5s, then resumes maneuver!
    return smoothstep(34.0, 40.5, t) * 0.30 + smoothstep(42.4, 99.0, t) * 0.70;
  }
  const offset = (hash01(unitId.length * 7.3) - 0.5) * 2.5;
  return EASINGS.easeInOutSine(smoothstep(30.0 + offset, 99.0, t));
}

function getCombatUnitKinematics(unitId: string, t: number) {
  const path = COMBAT_PATHS[unitId] ?? COMBAT_PATHS['combat-east-dragoon'];
  const u = getCombatUnitProgress(unitId, t);
  return samplePolylineAtProgress(path, u);
}

// ---------------------------------------------------------------------------
// Three M1070 Transporters (Column -> Spaced Line-up Formation)
// ---------------------------------------------------------------------------

const M1070_STOP_SAMPLE = sampleRoadRouteAtDistance(
  ROUTE_M1070_ARRIVAL,
  ROUTE_M1070_ARRIVAL.totalLength,
  2.0
);

const M1070_FORMATION_SLOTS = [
  { fwd: 9.0, right: -1.5, yawBias: 0.42 },   // Truck 0 (front-right lead)
  { fwd: -4.0, right: -12.5, yawBias: 0.42 }, // Truck 1 (center-left spaced ~17m away)
  { fwd: -17.0, right: -23.5, yawBias: 0.42 }, // Truck 2 (rear-left spaced ~17m away)
];

function evaluateM1070PoseAt(index: number, t: number): {
  position: WorldPosition;
  yaw: number;
  steerAngle: number;
  dist: number;
  speedMps: number;
  rampOpen: number;
  pitch: number;
} {
  // Drive in single-file column along road (t = 7.0 -> 13.5s), then fan smoothly into spaced formation (13.5 -> 16.8s)
  const travelU = EASINGS.easeInOutSine(smoothstep(7.0, 14.8, t));
  const spreadU = EASINGS.easeInOutCubic(smoothstep(13.2, 16.8, t));

  const trailGap = index * 16.5;
  const maxColDist = Math.max(40, ROUTE_M1070_ARRIVAL.totalLength - trailGap);
  const startDist = Math.max(0, maxColDist - 165);
  const colDist = lerp(startDist, maxColDist, travelU);
  const colSample = sampleRoadRouteAtDistance(ROUTE_M1070_ARRIVAL, colDist, 2.0);

  const mBase = M1070_STOP_SAMPLE.position;
  const mYaw = M1070_STOP_SAMPLE.yaw;
  const fwdX = Math.sin(mYaw);
  const fwdZ = Math.cos(mYaw);
  const rightX = Math.cos(mYaw);
  const rightZ = -Math.sin(mYaw);

  const slot = M1070_FORMATION_SLOTS[index];
  const destX = mBase.x + fwdX * slot.fwd + rightX * slot.right;
  const destZ = mBase.z + fwdZ * slot.fwd + rightZ * slot.right;
  const destYaw = mYaw + slot.yawBias;

  const px = lerp(colSample.position.x, destX, spreadU);
  const pz = lerp(colSample.position.z, destZ, spreadU);
  const py = getTerrainGroundHeight(px, pz);
  const yaw = lerpAngle(colSample.yaw, destYaw, spreadU);

  const speedFactor = t < 16.85 ? 1 : 0;
  let speedMps = 0;
  if (speedFactor > 0 && t > 7.0) {
    const dt = 0.05;
    const tPrev = Math.max(7.0, t - dt);
    const tuP = EASINGS.easeInOutSine(smoothstep(7.0, 14.8, tPrev));
    const suP = EASINGS.easeInOutCubic(smoothstep(13.2, 16.8, tPrev));
    const cdP = lerp(startDist, maxColDist, tuP);
    const csP = sampleRoadRouteAtDistance(ROUTE_M1070_ARRIVAL, cdP, 2.0);
    const pxP = lerp(csP.position.x, destX, suP);
    const pzP = lerp(csP.position.z, destZ, suP);
    speedMps = Math.hypot(px - pxP, pz - pzP) / dt;
  }

  const dist = colDist + spreadU * 14.0;
  const steerAngle = lerp(colSample.steerAngle, slot.yawBias * 0.45 * (1 - spreadU), spreadU) * (t < 16.85 ? 1 : 0);

  // Rear doors/ramps open smoothly AFTER all 3 trucks stop (17.0s -> 18.6s), hold open while soldiers exit, then close (24.5s -> 26.5s)
  const rampDown = EASINGS.easeInOutCubic(smoothstep(17.0, 18.6, t));
  const rampUp = EASINGS.easeInOutCubic(smoothstep(24.5, 26.5, t));
  const rampOpen = Math.max(0, rampDown - rampUp);

  const brakeWindow = smoothstep(15.6, 16.4, t) * (1 - smoothstep(16.4, 17.0, t));
  const pitch = -brakeWindow * 0.028;

  return {
    position: { x: px, y: py, z: pz },
    yaw,
    steerAngle,
    dist,
    speedMps,
    rampOpen,
    pitch,
  };
}

function getSceneAtTime(t: number): SceneWindowSpec {
  for (let i = 0; i < FIRST_DAWN_SCENES.length; i++) {
    if (t < FIRST_DAWN_SCENES[i].endSec) return FIRST_DAWN_SCENES[i];
  }
  return FIRST_DAWN_SCENES[FIRST_DAWN_SCENES.length - 1];
}

// ---------------------------------------------------------------------------
// Artillery Ballistic Trajectory (Scene 08 Low Angle -> Scene 09 Wait & Boom)
// ---------------------------------------------------------------------------

const PALADIN_FIRE_TIME = 74.5;
const SHELL_FLIGHT_DURATION = 6.0; // impacts at t = 80.5s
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
  const elev = 0.64;
  const start = getPaladinMuzzleWorldPos(elev);
  const end = {
    x: BRIDGE_TARGET_POS.x,
    y: BRIDGE_TARGET_POS.y + 1.1,
    z: BRIDGE_TARGET_POS.z,
  };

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
// Infantry Blueprints & Evaluator (12 Dismount + 10 North + 10 South = 32 Soldiers)
// ---------------------------------------------------------------------------

interface InfantryBlueprint {
  id: string;
  faction: 'north' | 'south';
  type: 'dismount' | 'sector-north' | 'sector-south';
  index: number;
  truckIndex: number;
  localSlot: number;
  deploySpot: { x: number; z: number };
  fallbackAimYaw: number;
}

function buildInfantryBlueprints(): InfantryBlueprint[] {
  const list: InfantryBlueprint[] = [];

  // 12 Dismount Soldiers (4 inside each of the 3 spaced M1070 trucks)
  for (let truckIdx = 0; truckIdx < 3; truckIdx++) {
    const truckPose = evaluateM1070PoseAt(truckIdx, 18.0);
    const mPos = truckPose.position;
    const mYaw = truckPose.yaw;
    const fwdX = Math.sin(mYaw);
    const fwdZ = Math.cos(mYaw);
    const rightX = Math.cos(mYaw);
    const rightZ = -Math.sin(mYaw);

    for (let s = 0; s < 4; s++) {
      const idx = truckIdx * 4 + s;
      // Lead soldier (idx === 0) moves cleanly forward-right to visible tactical firing cover
      const sideSign = s % 2 === 0 ? 1 : -1;
      const forwardOffset = s === 0 ? 5.2 : 2.5 - Math.floor(s / 2) * 3.8;
      const lateralOffset = s === 0 ? 4.8 : sideSign * (3.6 + Math.floor(s / 2) * 1.8);
      const dx = mPos.x + fwdX * forwardOffset + rightX * lateralOffset;
      const dz = mPos.z + fwdZ * forwardOffset + rightZ * lateralOffset;
      list.push({
        id: `dismount-soldier-${idx}`,
        faction: 'north',
        type: 'dismount',
        index: idx,
        truckIndex: truckIdx,
        localSlot: s,
        deploySpot: { x: dx, z: dz },
        fallbackAimYaw: Math.atan2(SOUTH_ABRAMS_POS.x - dx, SOUTH_ABRAMS_POS.z - dz),
      });
    }
  }

  // 10 North Combat Sector Soldiers
  const northOffsets = [
    [-190, -124],
    [-182, -128],
    [-168, -122],
    [-228, -142],
    [-214, -146],
    [-156, -128],
    [-312, -140],
    [-296, -138],
    [22, -134],
    [36, -138],
  ];
  for (let i = 0; i < northOffsets.length; i++) {
    const [sx, sz] = northOffsets[i];
    list.push({
      id: `north-combat-soldier-${i}`,
      faction: 'north',
      type: 'sector-north',
      index: i,
      truckIndex: 0,
      localSlot: i,
      deploySpot: { x: sx, z: sz },
      fallbackAimYaw: Math.atan2(SOUTH_ABRAMS_POS.x - sx, SOUTH_ABRAMS_POS.z - sz),
    });
  }

  // 10 South Combat Sector Soldiers (Opposite bank enemy infantry returning fire early & throughout war)
  const southOffsets = [
    [-152, 166],
    [-136, 172],
    [-122, 168],
    [-265, 174],
    [-245, 178],
    [24, 174],
    [42, 178],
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
      truckIndex: 0,
      localSlot: i,
      deploySpot: { x: sx, z: sz },
      fallbackAimYaw: Math.atan2(NORTH_ABRAMS_POS.x - sx, NORTH_ABRAMS_POS.z - sz),
    });
  }

  return list;
}

const INFANTRY_BLUEPRINTS = buildInfantryBlueprints();

function evaluateSingleDismountSoldier(bp: InfantryBlueprint, t: number): InfantryPoseState {
  const exitStart = 18.4 + bp.localSlot * 0.48 + bp.truckIndex * 0.2;
  const insideFade = smoothstep(16.6, 17.5, t);
  const dismountFadeOut = 1 - smoothstep(46.0, 51.0, t);
  const opacity = insideFade * dismountFadeOut;

  const truckPose = evaluateM1070PoseAt(bp.truckIndex, Math.max(17.0, t));
  const mPos = truckPose.position;
  const mYaw = truckPose.yaw;
  const backX = -Math.sin(mYaw);
  const backZ = -Math.cos(mYaw);
  const rightX = Math.cos(mYaw);
  const rightZ = -Math.sin(mYaw);

  if (opacity <= 0.01 || t < 16.6) {
    return {
      id: bp.id,
      faction: bp.faction,
      visible: false,
      opacity: 0,
      position: { x: bp.deploySpot.x, y: getTerrainGroundHeight(bp.deploySpot.x, bp.deploySpot.z), z: bp.deploySpot.z },
      yaw: mYaw + Math.PI,
      stance: 'inside',
      stridePhase: 0,
      aimPitch: -0.45,
      kneelAmount: 0,
      muzzleFlash: 0,
    };
  }

  const sideSlot = bp.localSlot % 2 === 0 ? -0.48 : 0.48;
  const insideLocalFwd = -1.2 - Math.floor(bp.localSlot / 2) * 0.55;
  const insidePos: WorldPosition = {
    x: mPos.x + rightX * sideSlot - backX * insideLocalFwd,
    y: mPos.y + 1.32,
    z: mPos.z + rightZ * sideSlot - backZ * insideLocalFwd,
  };
  const rampEndX = mPos.x + rightX * sideSlot + backX * 5.75;
  const rampEndZ = mPos.z + rightZ * sideSlot + backZ * 5.75;
  const rampEndPos: WorldPosition = {
    x: rampEndX,
    y: getTerrainGroundHeight(rampEndX, rampEndZ),
    z: rampEndZ,
  };
  const deployY = getTerrainGroundHeight(bp.deploySpot.x, bp.deploySpot.z);
  const finalPos: WorldPosition = { x: bp.deploySpot.x, y: deployY, z: bp.deploySpot.z };

  let pos = insidePos;
  let yaw = mYaw + Math.PI;
  let stance: InfantryStance = 'inside';
  let stridePhase = 0;
  let kneelAmount = 0;
  let aimPitch = -0.45;
  let muzzleFlash = 0;

  if (t >= exitStart) {
    const dtExit = t - exitStart;
    if (dtExit < 1.45) {
      // Stepping out of open rear canopy down the tailgate ramp
      const u = EASINGS.easeInOutSine(clamp01(dtExit / 1.45));
      pos = {
        x: lerp(insidePos.x, rampEndPos.x, u),
        y: lerp(insidePos.y, rampEndPos.y, u),
        z: lerp(insidePos.z, rampEndPos.z, u),
      };
      stance = 'dismounting';
      stridePhase = dtExit * 10.5;
      yaw = mYaw + Math.PI;
      aimPitch = -0.45;
    } else if (dtExit < 3.6) {
      // Jogging smoothly to tactical cover position
      const u = EASINGS.easeOutCubic(clamp01((dtExit - 1.45) / 2.15));
      const px = lerp(rampEndPos.x, finalPos.x, u);
      const pz = lerp(rampEndPos.z, finalPos.z, u);
      pos = { x: px, y: getTerrainGroundHeight(px, pz), z: pz };
      stance = 'moving';
      stridePhase = dtExit * 11.2;
      const moveYaw = Math.atan2(finalPos.x - rampEndPos.x, finalPos.z - rampEndPos.z);
      yaw = u > 0.78 ? lerpAngle(moveYaw, bp.fallbackAimYaw, smoothstep(0.78, 1.0, u)) : moveYaw;
      aimPitch = lerp(-0.45, -0.15, smoothstep(0.65, 1.0, u));
    } else if (dtExit < 4.35) {
      // Smoothly raising rifle to shoulder aim!
      pos = finalPos;
      yaw = bp.fallbackAimYaw;
      const raiseU = EASINGS.easeOutCubic(clamp01((dtExit - 3.6) / 0.75));
      stance = 'aiming';
      aimPitch = lerp(-0.15, 0.10, raiseU);
      kneelAmount = bp.localSlot % 2 === 1 ? raiseU * 0.55 : 0;
    } else {
      // Actively firing across river!
      pos = finalPos;
      yaw = bp.fallbackAimYaw;
      stance = 'firing';
      aimPitch = 0.10;
      kneelAmount = bp.localSlot % 2 === 1 ? 0.55 : 0;
      const beat = ((t * 2.6 + bp.index * 0.73) % 1 + 1) % 1;
      muzzleFlash = beat < 0.22 ? 1 - beat / 0.22 : 0;
    }
  }

  return {
    id: bp.id,
    faction: bp.faction,
    visible: true,
    opacity,
    position: pos,
    yaw,
    stance,
    stridePhase,
    aimPitch,
    kneelAmount,
    muzzleFlash,
  };
}

function evaluateInfantry(t: number): InfantryPoseState[] {
  const results: InfantryPoseState[] = [];
  const combatFadeOut = 1 - smoothstep(103.5, 108.5, t);

  for (const bp of INFANTRY_BLUEPRINTS) {
    if (bp.type === 'dismount') {
      results.push(evaluateSingleDismountSoldier(bp, t));
      continue;
    }

    // Opposite bank enemy soldiers appear cleanly from t = 22s so they immediately return fire in Scene 03!
    const appearBase = bp.faction === 'south' && bp.index < 3 ? 21.5 : 28.0 + bp.index * 0.4;
    const appear = smoothstep(appearBase, appearBase + 2.0, t) * combatFadeOut;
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
        aimPitch: -0.35,
        kneelAmount: 0,
        muzzleFlash: 0,
      });
      continue;
    }

    const phase = bp.index * 1.7 + (bp.faction === 'south' ? 3.1 : 0);
    const localCycle = ((t * 0.18 + phase) % 1 + 1) % 1;
    const isImmediateReturnFire = bp.faction === 'south' && t >= 24.5 && t <= 30.5;
    const isCombatActive = (t >= 29.0 && t <= 101.0) || isImmediateReturnFire;

    const shiftFrac = Math.sin(t * 0.42 + phase) * 0.5 + 0.5;
    const shiftX = Math.cos(bp.fallbackAimYaw) * (shiftFrac - 0.5) * 4.2;
    const shiftZ = -Math.sin(bp.fallbackAimYaw) * (shiftFrac - 0.5) * 4.2;
    const wx = bp.deploySpot.x + (!isImmediateReturnFire && isCombatActive && localCycle < 0.22 ? shiftX : 0);
    const wz = bp.deploySpot.z + (!isImmediateReturnFire && isCombatActive && localCycle < 0.22 ? shiftZ : 0);
    const wy = getTerrainGroundHeight(wx, wz);

    let stance: InfantryStance = 'standing';
    let kneelAmount = 0;
    let stridePhase = 0;
    let muzzleFlash = 0;
    let aimPitch = -0.25;

    if (isImmediateReturnFire) {
      const raiseU = smoothstep(24.5, 25.4, t);
      stance = t >= 25.3 ? 'firing' : 'aiming';
      aimPitch = lerp(-0.35, 0.10, raiseU);
      kneelAmount = bp.index % 2 === 1 ? 0.5 : 0;
      if (stance === 'firing') {
        const beat = ((t * 2.8 + phase) % 1 + 1) % 1;
        muzzleFlash = beat < 0.24 ? 1 - beat / 0.24 : 0;
      }
    } else if (!isCombatActive) {
      stance = 'standing';
      aimPitch = -0.3;
    } else if (localCycle < 0.22) {
      stance = 'moving';
      stridePhase = t * 9.5 + phase;
      aimPitch = -0.32;
    } else if (localCycle < 0.46) {
      stance = 'kneeling';
      kneelAmount = smoothstep(0.22, 0.28, localCycle) * (1 - smoothstep(0.41, 0.46, localCycle));
      aimPitch = 0.04;
    } else if (localCycle < 0.84) {
      stance = 'firing';
      kneelAmount = bp.index % 2 === 0 ? 0.6 : 0;
      aimPitch = 0.10;
      const fireBeat = ((t * 2.4 + phase) % 1 + 1) % 1;
      muzzleFlash = fireBeat < 0.18 ? 1 - fireBeat / 0.18 : 0;
    } else {
      stance = 'aiming';
      aimPitch = 0.08;
    }

    results.push({
      id: bp.id,
      faction: bp.faction,
      visible: true,
      opacity: appear,
      position: { x: wx, y: wy, z: wz },
      yaw: bp.fallbackAimYaw + Math.sin(t * 0.6 + phase) * 0.12,
      stance,
      stridePhase,
      aimPitch,
      kneelAmount,
      muzzleFlash,
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Camera Choreography Keyframes (Smooth, Story-Driven, Continuous Tracking)
// ---------------------------------------------------------------------------

interface CameraKeyframe {
  t: number;
  pos: WorldPosition;
  target: WorldPosition;
  fov: number;
  cut?: boolean;
}

function buildCameraKeyframes(): CameraKeyframe[] {
  const m1070Lead = evaluateM1070PoseAt(0, 17.5).position;
  const m1070Rear = evaluateM1070PoseAt(2, 17.5).position;
  const lineCenterX = (m1070Lead.x + m1070Rear.x) * 0.5;
  const lineCenterZ = (m1070Lead.z + m1070Rear.z) * 0.5;

  const pYaw = PALADIN_YAW;
  const pRightX = Math.cos(pYaw);
  const pRightZ = -Math.sin(pYaw);
  const pFwdX = Math.sin(pYaw);
  const pFwdZ = Math.cos(pYaw);

  const southSoldierTarget = INFANTRY_BLUEPRINTS.find((b) => b.id === 'south-combat-soldier-0')!.deploySpot;

  return [
    // Scene 01 (0 - 7s): Overhead night battle world opening looking down at river & approaching armor
    {
      t: 0,
      pos: { x: -240, y: 112, z: 165 },
      target: { x: -45, y: 4, z: getRiverCenterZ(-45) },
      fov: 46,
    },
    {
      t: 7,
      pos: { x: -390, y: 58, z: -65 },
      target: { x: -335, y: 3, z: -165 },
      fov: 44,
    },

    // Scene 02 (7 - 17s): Three M1070 trucks driving in column then pulling into spaced line-up
    {
      t: 7.01,
      pos: { x: -375, y: 13.5, z: -135 },
      target: { x: -345, y: 3.2, z: -168 },
      fov: 42,
      cut: true,
    },
    {
      t: 12.8,
      pos: { x: -265, y: 14.5, z: -132 },
      target: { x: -252, y: 3.0, z: -168 },
      fov: 42,
    },
    // Rear three-quarter framing all 3 M1070s lining up spaced apart
    {
      t: 17.0,
      pos: { x: lineCenterX - 24, y: 7.4, z: lineCenterZ - 16 },
      target: { x: lineCenterX + 2, y: 2.0, z: lineCenterZ + 2 },
      fov: 42,
    },

    // Scene 03 (17 - 29s): Doors open -> realistic dismount -> continuous soldier tracking -> South return fire
    {
      t: 19.6,
      pos: { x: m1070Lead.x - 10.5, y: m1070Lead.y + 3.4, z: m1070Lead.z - 8.5 },
      target: { x: m1070Lead.x - 3.2, y: m1070Lead.y + 1.5, z: m1070Lead.z - 2.5 },
      fov: 38,
    },
    // Keyframes at 24.8s serve as base blend for live soldier tracking
    {
      t: 24.8,
      pos: { x: m1070Lead.x + 2.5, y: m1070Lead.y + 2.3, z: m1070Lead.z + 2.0 },
      target: { x: SOUTH_ABRAMS_POS.x, y: 3.0, z: SOUTH_ABRAMS_POS.z },
      fov: 38,
    },
    // Opposite South bank return fire
    {
      t: 24.82,
      pos: { x: southSoldierTarget.x + 6.5, y: 3.2, z: southSoldierTarget.z - 7.5 },
      target: { x: southSoldierTarget.x + 3.5, y: 1.5, z: southSoldierTarget.z + 1.5 },
      fov: 37,
      cut: true,
    },
    {
      t: 29.0,
      pos: { x: southSoldierTarget.x - 12, y: 8.5, z: southSoldierTarget.z - 22 },
      target: { x: southSoldierTarget.x + 8, y: 2.2, z: southSoldierTarget.z + 4 },
      fov: 42,
    },

    // Scene 04 (29 - 34s): Overhead battle expansion overview ("يصور المعركة من الأعلى")
    {
      t: 29.02,
      pos: { x: -115, y: 74, z: -18 },
      target: { x: -90, y: 4, z: 12 },
      fov: 46,
      cut: true,
    },
    {
      t: 34.0,
      pos: { x: -145, y: 52, z: -55 },
      target: { x: -175, y: 3, z: -110 },
      fov: 44,
    },

    // Scene 05 (34 - 45s): Tank Duel! (Live Abrams tracking 34..39.2s -> South Enemy Abrams 39.2..45s)
    {
      t: 34.02,
      pos: { x: -232, y: 5.2, z: -135 },
      target: { x: -206, y: 2.2, z: -158 },
      fov: 38,
      cut: true,
    },
    {
      t: 39.2,
      pos: { x: -175, y: 5.4, z: -112 },
      target: { x: -195, y: 2.4, z: -148 },
      fov: 39,
    },
    {
      t: 39.22,
      pos: { x: -102, y: 5.6, z: 162 },
      target: { x: -140, y: 2.4, z: 196 },
      fov: 39,
      cut: true,
    },
    {
      t: 45.0,
      pos: { x: -112, y: 8.0, z: 145 },
      target: { x: -132, y: 2.6, z: 185 },
      fov: 41,
    },

    // Scene 06 (45 - 56s): Multi-front armored crossfire & tracers
    {
      t: 45.02,
      pos: { x: -295, y: 17, z: -195 },
      target: { x: -145, y: 3, z: -15 },
      fov: 44,
      cut: true,
    },
    {
      t: 56.0,
      pos: { x: -75, y: 18, z: -182 },
      target: { x: -165, y: 3, z: 5 },
      fov: 44,
    },

    // Scene 07 (56 - 65s): Multi-sector Dragoon/Abrams + HIMARS salvos
    {
      t: 56.02,
      pos: { x: 254, y: 9.2, z: -192 },
      target: { x: HIMARS_POS.x, y: HIMARS_POS.y + 3.4, z: HIMARS_POS.z },
      fov: 41,
      cut: true,
    },
    {
      t: 65.0,
      pos: { x: 185, y: 26, z: -145 },
      target: { x: 45, y: 4, z: -25 },
      fov: 44,
    },

    // Scene 08 (65 - 76s): Camera climbs HIGH overhead (65..69.5s) -> swoops DOWN to LOW UNDER-LOOKING angle at M777 Howitzer -> BOOOM at 74.5s!
    {
      t: 69.2,
      pos: { x: -175, y: 78, z: -38 },
      target: { x: -125, y: 4, z: -30 },
      fov: 46,
    },
    // Low ground-hugging upward shot looking UP beneath M777 barrel against starry night sky
    {
      t: 71.2,
      pos: {
        x: PALADIN_POS.x + pRightX * 5.2 + pFwdX * 2.2,
        y: PALADIN_POS.y + 1.05,
        z: PALADIN_POS.z + pRightZ * 5.2 + pFwdZ * 2.2,
      },
      target: {
        x: PALADIN_POS.x + pFwdX * 1.6,
        y: PALADIN_POS.y + 3.8,
        z: PALADIN_POS.z + pFwdZ * 1.6,
      },
      fov: 41,
    },
    {
      t: 75.6,
      pos: {
        x: PALADIN_POS.x + pRightX * 5.6 + pFwdX * 2.6,
        y: PALADIN_POS.y + 1.0,
        z: PALADIN_POS.z + pRightZ * 5.6 + pFwdZ * 2.6,
      },
      target: {
        x: PALADIN_POS.x + pFwdX * 2.2,
        y: PALADIN_POS.y + 4.2,
        z: PALADIN_POS.z + pFwdZ * 2.2,
      },
      fov: 42,
    },

    // Scene 09 (76 - 88s): Races ahead to impact target -> WAITS tense seconds (77..80.5s) -> DETONATION at 80.5s!
    {
      t: 76.2,
      pos: { x: BRIDGE_TARGET_POS.x + 26, y: 10.5, z: BRIDGE_TARGET_POS.z + 28 },
      target: { x: BRIDGE_TARGET_POS.x, y: BRIDGE_TARGET_POS.y + 2.5, z: BRIDGE_TARGET_POS.z },
      fov: 40,
      cut: true,
    },
    {
      t: 80.5,
      pos: { x: BRIDGE_TARGET_POS.x + 25, y: 10.0, z: BRIDGE_TARGET_POS.z + 27 },
      target: { x: BRIDGE_TARGET_POS.x, y: BRIDGE_TARGET_POS.y + 2.6, z: BRIDGE_TARGET_POS.z },
      fov: 40,
    },
    {
      t: 88.0,
      pos: { x: BRIDGE_TARGET_POS.x + 42, y: 24, z: BRIDGE_TARGET_POS.z + 42 },
      target: { x: BRIDGE_TARGET_POS.x - 5, y: BRIDGE_TARGET_POS.y + 5.5, z: BRIDGE_TARGET_POS.z - 15 },
      fov: 43,
    },

    // Scene 10 (88 - 103s): Falcon View from High in the Sky ("منظور الصقر من السماء") watching fierce battle rage
    {
      t: 88.02,
      pos: { x: -135, y: 92, z: -130 },
      target: { x: -35, y: 4, z: 12 },
      fov: 47,
      cut: true,
    },
    {
      t: 95.5,
      pos: { x: -20, y: 108, z: -115 },
      target: { x: -15, y: 4, z: 18 },
      fov: 48,
    },
    {
      t: 103.0,
      pos: { x: 95, y: 114, z: -98 },
      target: { x: -10, y: 4, z: 10 },
      fov: 47,
    },

    // Scene 11 (103 - 112s): Combat gradually fades under moonlight
    {
      t: 112.0,
      pos: { x: -155, y: 30, z: -65 },
      target: { x: BURNED_HUMVEE_POS.x, y: BURNED_HUMVEE_POS.y + 2.2, z: BURNED_HUMVEE_POS.z },
      fov: 40,
    },

    // Scene 12 (112 - 122s): Burned Humvee aftermath close tracking
    {
      t: 112.02,
      pos: { x: BURNED_HUMVEE_POS.x + 9.2, y: BURNED_HUMVEE_POS.y + 2.3, z: BURNED_HUMVEE_POS.z + 6.5 },
      target: { x: BURNED_HUMVEE_POS.x, y: BURNED_HUMVEE_POS.y + 1.15, z: BURNED_HUMVEE_POS.z },
      fov: 35,
      cut: true,
    },
    {
      t: 122.0,
      pos: { x: BURNED_HUMVEE_POS.x - 7.8, y: BURNED_HUMVEE_POS.y + 2.6, z: BURNED_HUMVEE_POS.z + 8.4 },
      target: { x: BURNED_HUMVEE_POS.x, y: BURNED_HUMVEE_POS.y + 1.25, z: BURNED_HUMVEE_POS.z },
      fov: 36,
    },

    // Scene 13 (122 - 129s): First Dawn sunrise warms the eastern horizon
    {
      t: 129.0,
      pos: { x: -145, y: 42, z: -95 },
      target: { x: 140, y: 12, z: -30 },
      fov: 44,
    },

    // Scene 14 (129 - 140s): Three Checkpoints Reinforcement Finale
    {
      t: 129.02,
      pos: { x: -185, y: 24, z: -135 },
      target: { x: -160, y: 3.2, z: -165 },
      fov: 42,
      cut: true,
    },
    {
      t: 135.0,
      pos: { x: -85, y: 78, z: -235 },
      target: { x: 20, y: 6, z: -45 },
      fov: 45,
    },
    {
      t: 140.0,
      pos: { x: -140, y: 112, z: -265 },
      target: { x: 45, y: 10, z: -20 },
      fov: 46,
    },
  ];
}

const CAMERA_KEYFRAMES = buildCameraKeyframes();

function evaluateCamera(
  t: number,
  impactShakeStrength: number,
  leadSoldier: InfantryPoseState | undefined
): CameraPose {
  let k0 = CAMERA_KEYFRAMES[0];
  let k1 = CAMERA_KEYFRAMES[CAMERA_KEYFRAMES.length - 1];

  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i++) {
    if (t >= CAMERA_KEYFRAMES[i].t && t <= CAMERA_KEYFRAMES[i + 1].t) {
      k0 = CAMERA_KEYFRAMES[i];
      k1 = CAMERA_KEYFRAMES[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, k1.t - k0.t);
  const alpha = k1.cut && span < 0.05 ? (t >= k1.t ? 1 : 0) : EASINGS.easeInOutCubic(clamp01((t - k0.t) / span));

  let pos: WorldPosition = {
    x: lerp(k0.pos.x, k1.pos.x, alpha),
    y: lerp(k0.pos.y, k1.pos.y, alpha),
    z: lerp(k0.pos.z, k1.pos.z, alpha),
  };

  let target: WorldPosition = {
    x: lerp(k0.target.x, k1.target.x, alpha),
    y: lerp(k0.target.y, k1.target.y, alpha),
    z: lerp(k0.target.z, k1.target.z, alpha),
  };

  let fov = lerp(k0.fov, k1.fov, alpha);

  // Continuous unbroken tracking of dismounting lead soldier (19.6s -> 24.8s): NO pause while he runs, raises rifle & shoots!
  if (t >= 19.6 && t <= 24.8 && leadSoldier && leadSoldier.visible) {
    const blend = smoothstep(19.6, 20.5, t);
    const yaw = leadSoldier.yaw;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    // Sweeps continuously from rear-right shoulder around toward side-front so raising rifle & muzzle flash fill frame
    const orbitU = clamp01((t - 19.6) / 5.2);
    const backDist = lerp(3.4, 2.4, orbitU);
    const sideDist = lerp(1.9, 2.3, orbitU);
    const trackPos: WorldPosition = {
      x: leadSoldier.position.x - fwdX * backDist + rightX * sideDist,
      y: leadSoldier.position.y + lerp(2.1, 1.55, orbitU),
      z: leadSoldier.position.z - fwdZ * backDist + rightZ * sideDist,
    };
    const trackTarget: WorldPosition = {
      x: leadSoldier.position.x + fwdX * lerp(1.5, 4.5, orbitU),
      y: leadSoldier.position.y + 1.25,
      z: leadSoldier.position.z + fwdZ * lerp(1.5, 4.5, orbitU),
    };
    pos = {
      x: lerp(pos.x, trackPos.x, blend),
      y: lerp(pos.y, trackPos.y, blend),
      z: lerp(pos.z, trackPos.z, blend),
    };
    target = {
      x: lerp(target.x, trackTarget.x, blend),
      y: lerp(target.y, trackTarget.y, blend),
      z: lerp(target.z, trackTarget.z, blend),
    };
    fov = lerp(fov, 37, blend);
  }

  // Live tank-duel tracking: North Abrams driving -> pausing -> firing BOOOM (34.02 -> 39.2s)
  if (t >= 34.02 && t <= 39.2) {
    const tk = getCombatUnitKinematics('combat-north-abrams', t);
    const yaw = tk.yaw;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const duelU = clamp01((t - 34.02) / 5.18);
    pos = {
      x: tk.position.x + rightX * lerp(11.5, 9.5, duelU) + fwdX * lerp(5.5, 8.0, duelU),
      y: tk.position.y + lerp(3.6, 2.9, duelU),
      z: tk.position.z + rightZ * lerp(11.5, 9.5, duelU) + fwdZ * lerp(5.5, 8.0, duelU),
    };
    target = {
      x: tk.position.x + fwdX * 1.5,
      y: tk.position.y + 2.0,
      z: tk.position.z + fwdZ * 1.5,
    };
    fov = 38;
  }

  // Live enemy tank tracking: South Abrams halting & firing counter-shell (39.22 -> 45.0s)
  if (t >= 39.22 && t <= 45.0) {
    const tk = getCombatUnitKinematics('combat-south-abrams', t);
    const yaw = tk.yaw;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const duelU = clamp01((t - 39.22) / 5.78);
    pos = {
      x: tk.position.x - rightX * lerp(12.0, 10.5, duelU) + fwdX * lerp(6.0, 8.5, duelU),
      y: tk.position.y + lerp(3.8, 3.2, duelU),
      z: tk.position.z - rightZ * lerp(12.0, 10.5, duelU) + fwdZ * lerp(6.0, 8.5, duelU),
    };
    target = {
      x: tk.position.x + fwdX * 1.6,
      y: tk.position.y + 2.0,
      z: tk.position.z + fwdZ * 1.6,
    };
    fov = 39;
  }

  // Subtle physical trauma shake during blasts (Abrams cannon, Paladin muzzle, Bridge impact)
  if (impactShakeStrength > 0.001) {
    const sx = (Math.sin(t * 53.7) * 0.6 + Math.cos(t * 89.3) * 0.4) * impactShakeStrength;
    const sy = (Math.cos(t * 61.1) * 0.7 + Math.sin(t * 97.9) * 0.3) * impactShakeStrength * 0.8;
    pos.x += sx;
    pos.y += sy;
    target.x += sx * 0.35;
    target.y += sy * 0.35;
  }

  // Safe ground clearance allowing genuine low-angle shots on land while staying well above river water
  const groundY = getTerrainGroundHeight(pos.x, pos.z);
  const overWater = groundY < WORLD_DIMENSIONS.waterSurfaceY + 0.2;
  const safeMinY = overWater ? WORLD_DIMENSIONS.waterSurfaceY + 2.5 : groundY + 0.85;
  if (pos.y < safeMinY) pos.y = safeMinY;

  return { position: pos, target, fov };
}

// ---------------------------------------------------------------------------
// Tracer Pool Generation (Direct Dismount Fire, Tank Duel Shells & Night Battle Crossfire)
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
  const leadSoldierSpot = INFANTRY_BLUEPRINTS.find((b) => b.id === 'dismount-soldier-0')!.deploySpot;
  const southSoldierSpot = INFANTRY_BLUEPRINTS.find((b) => b.id === 'south-combat-soldier-0')!.deploySpot;
  const jitter = (s: number, amp: number) => (hash01(s) - 0.5) * amp;

  // 1. Immediate dismount rifle tracers (22.6s -> 25.0s) fired right from lead soldier toward South
  for (let i = 0; i < 12; i++) {
    specs.push({
      startTime: 22.6 + i * 0.19,
      duration: 0.48,
      from: {
        x: leadSoldierSpot.x + jitter(i * 1.7, 1.5),
        y: getTerrainGroundHeight(leadSoldierSpot.x, leadSoldierSpot.z) + 1.45,
        z: leadSoldierSpot.z + jitter(i * 2.3, 1.5),
      },
      to: {
        x: southSoldierSpot.x + jitter(i * 3.1, 16),
        y: 2.8 + hash01(i * 4.1) * 3.5,
        z: southSoldierSpot.z + jitter(i * 5.3, 12),
      },
      colorType: 'red',
    });
  }

  // 2. Immediate South return-fire tracers (25.2s -> 29.2s)
  for (let i = 0; i < 16; i++) {
    specs.push({
      startTime: 25.2 + i * 0.24,
      duration: 0.55,
      from: {
        x: southSoldierSpot.x + jitter(i * 2.9 + 5, 14),
        y: getTerrainGroundHeight(southSoldierSpot.x, southSoldierSpot.z) + 1.45,
        z: southSoldierSpot.z + jitter(i * 3.7 + 7, 10),
      },
      to: {
        x: leadSoldierSpot.x + jitter(i * 4.3, 22),
        y: 2.8 + hash01(i * 6.1) * 4.5,
        z: leadSoldierSpot.z + jitter(i * 7.1, 16),
      },
      colorType: 'orange',
    });
  }

  // 3. Tank Duel 120mm luminous shell streaks (North Abrams fires at 38.4s -> South Abrams returns shell at 41.5s)
  const nTankAtShot = getCombatUnitKinematics('combat-north-abrams', 38.4).position;
  const sTankAtShot = getCombatUnitKinematics('combat-south-abrams', 38.4).position;
  specs.push({
    startTime: 38.4,
    duration: 0.78,
    from: { x: nTankAtShot.x, y: nTankAtShot.y + 2.3, z: nTankAtShot.z },
    to: { x: sTankAtShot.x + 6, y: sTankAtShot.y + 2.1, z: sTankAtShot.z - 4 },
    colorType: 'orange',
  });
  const sTankReturn = getCombatUnitKinematics('combat-south-abrams', 41.5).position;
  const nTankTarget = getCombatUnitKinematics('combat-north-abrams', 41.5).position;
  specs.push({
    startTime: 41.5,
    duration: 0.80,
    from: { x: sTankReturn.x, y: sTankReturn.y + 2.3, z: sTankReturn.z },
    to: { x: nTankTarget.x - 14, y: nTankTarget.y + 1.8, z: nTankTarget.z + 8 },
    colorType: 'red',
  });

  // 4. Multi-sector continuous battle tracer streams across West, Center & East fronts (29.5s -> 102.5s)
  const northOrigins: WorldPosition[] = [
    { x: -188, y: 3.1, z: -135 },
    { x: -295, y: 3.3, z: -138 },
    { x: -242, y: 3.4, z: -155 },
    { x: 25, y: 3.2, z: -132 },
    { x: 185, y: 3.2, z: -155 },
  ];
  const southOrigins: WorldPosition[] = [
    { x: -135, y: 3.3, z: 188 },
    { x: -255, y: 3.2, z: 175 },
    { x: 24, y: 3.1, z: 174 },
    { x: 195, y: 3.4, z: 202 },
    { x: -345, y: 3.2, z: 184 },
  ];

  for (let i = 0; i < 160; i++) {
    const u = i / 159;
    const baseTime = 29.5 + u * 72.5;
    const isNorth = i % 2 === 0;
    const oList = isNorth ? northOrigins : southOrigins;
    const dList = isNorth ? southOrigins : northOrigins;
    const o = oList[Math.floor(hash01(i * 3.1 + 1) * oList.length)];
    const d = dList[Math.floor(hash01(i * 5.7 + 2) * dList.length)];

    specs.push({
      startTime: baseTime + jitter(i * 1.3, 0.25),
      duration: 0.62 + hash01(i * 7.9) * 0.42,
      from: {
        x: o.x + jitter(i * 2.1, 14),
        y: o.y + hash01(i * 2.9) * 1.1,
        z: o.z + jitter(i * 3.7, 10),
      },
      to: {
        x: d.x + jitter(i * 4.3, 26),
        y: d.y + 1.8 + hash01(i * 5.1) * 7.5,
        z: d.z + jitter(i * 6.1, 18),
      },
      colorType: isNorth ? 'red' : 'orange',
    });
  }

  const addWindowBurst = (startWin: number, endWin: number, count: number, seedOffset: number) => {
    for (let i = 0; i < count; i++) {
      const k = i + seedOffset;
      const isNorth = i % 2 === 0;
      const o = (isNorth ? northOrigins : southOrigins)[i % northOrigins.length];
      const d = (isNorth ? southOrigins : northOrigins)[(i + 2) % southOrigins.length];
      specs.push({
        startTime: lerp(startWin, endWin, i / Math.max(1, count - 1)) + jitter(k * 2.7, 0.12),
        duration: 0.72 + hash01(k * 4.1) * 0.42,
        from: {
          x: o.x + jitter(k * 1.9, 12),
          y: o.y + 0.4 + hash01(k * 3.3) * 1.1,
          z: o.z + jitter(k * 5.3, 9),
        },
        to: {
          x: d.x + jitter(k * 6.7, 20),
          y: d.y + 1.2 + hash01(k * 7.1) * 4.6,
          z: d.z + jitter(k * 8.3, 15),
        },
        colorType: isNorth ? 'red' : 'orange',
      });
    }
  };

  addWindowBurst(45.5, 64.5, 130, 200);
  addWindowBurst(88.0, 102.5, 175, 450);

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
// Vehicle Choreography (3x M1070 Column -> 16 Combat Units -> Burned Humvee -> Finale)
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
  const eased = EASINGS.easeInOutSine(u);
  const dist = eased * totalDist;
  const du = 0.01;
  const u2 = clamp01((elapsed + du) / Math.max(0.1, travelDuration));
  const dist2 = EASINGS.easeInOutSine(u2) * totalDist;
  return { dist, speedMps: (dist2 - dist) / du };
}

function evaluateVehicles(t: number): VehiclePoseState[] {
  const out: VehiclePoseState[] = [];
  const combatFadeOut = 1 - smoothstep(103.5, 109.5, t);

  // 1-3: Three M1070 Heavy Transporters (Column t=7..13.5 -> Spaced Line-Up t=13.5..17 -> Open Doors & Dismount t=17..26.5)
  const m1070Opacity = smoothstep(6.2, 7.6, t) * (1 - smoothstep(32.0, 36.0, t));
  for (let i = 0; i < 3; i++) {
    const id = i === 0 ? 'm1070-troop-carrier' : `m1070-troop-carrier-${i}`;
    const v = makeVehicleBase(id, 'm1070', 'north');
    if (m1070Opacity > 0.01) {
      const mp = evaluateM1070PoseAt(i, t);
      v.visible = true;
      v.opacity = m1070Opacity;
      v.position = mp.position;
      v.yaw = mp.yaw;
      v.steerAngle = mp.steerAngle;
      v.wheelRollRad = mp.dist / 0.72;
      v.rampAngleRad = mp.rampOpen * 2.15;
      v.speedMps = mp.speedMps;
      v.pitch = mp.pitch;
    }
    out.push(v);
  }

  // 4-15: 12 Active Maneuvering Armored Combat Vehicles (6x Abrams, 6x Dragoon)
  const combatAppear = smoothstep(26.5, 29.5, t) * combatFadeOut;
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
    const a = getCombatUnitKinematics(unitId, Math.max(26, t - 0.05));
    const b = getCombatUnitKinematics(unitId, t);
    return Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z) / 0.05;
  };

  interface CombatArmorSpec {
    id: string;
    kind: 'abrams' | 'dragoon';
    faction: 'north' | 'south';
    targetId: string;
    shots: number[];
    phaseOffset: number;
  }

  const armorSpecs: CombatArmorSpec[] = [
    { id: 'combat-north-abrams', kind: 'abrams', faction: 'north', targetId: 'combat-south-abrams', shots: [38.4, 52.4, 62.2, 90.4, 96.8], phaseOffset: 0.0 },
    { id: 'combat-north-abrams-2', kind: 'abrams', faction: 'north', targetId: 'combat-south-abrams-2', shots: [47.2, 58.6, 89.5, 95.4, 100.6], phaseOffset: 1.1 },
    { id: 'combat-north-abrams-3', kind: 'abrams', faction: 'north', targetId: 'combat-south-abrams-3', shots: [49.8, 60.4, 91.6, 97.4], phaseOffset: 2.2 },
    { id: 'combat-north-dragoon', kind: 'dragoon', faction: 'north', targetId: 'combat-south-abrams', shots: [46.5, 55.2, 64.1, 92.8, 98.5], phaseOffset: 0.5 },
    { id: 'combat-north-dragoon-2', kind: 'dragoon', faction: 'north', targetId: 'combat-south-west-dragoon', shots: [48.2, 57.5, 90.1, 96.0], phaseOffset: 1.7 },
    { id: 'combat-east-dragoon', kind: 'dragoon', faction: 'north', targetId: 'combat-south-dragoon', shots: [51.0, 61.2, 93.4, 99.2], phaseOffset: 2.9 },
    { id: 'combat-south-abrams', kind: 'abrams', faction: 'south', targetId: 'combat-north-abrams', shots: [41.5, 53.6, 63.4, 91.2, 97.2], phaseOffset: 0.8 },
    { id: 'combat-south-abrams-2', kind: 'abrams', faction: 'south', targetId: 'combat-north-abrams-2', shots: [48.8, 59.8, 90.6, 96.4], phaseOffset: 1.9 },
    { id: 'combat-south-abrams-3', kind: 'abrams', faction: 'south', targetId: 'combat-north-abrams-3', shots: [50.4, 61.8, 92.4, 98.8], phaseOffset: 2.5 },
    { id: 'combat-south-dragoon', kind: 'dragoon', faction: 'south', targetId: 'combat-east-dragoon', shots: [25.6, 47.8, 59.4, 91.5, 97.8], phaseOffset: 1.3 },
    { id: 'combat-south-dragoon-2', kind: 'dragoon', faction: 'south', targetId: 'combat-north-abrams', shots: [49.2, 58.0, 92.0, 98.0], phaseOffset: 2.1 },
    { id: 'combat-south-west-dragoon', kind: 'dragoon', faction: 'south', targetId: 'combat-north-dragoon-2', shots: [51.5, 62.6, 93.8, 99.6], phaseOffset: 3.2 },
  ];

  for (const spec of armorSpecs) {
    const v = makeVehicleBase(spec.id, spec.kind, spec.faction);
    if (combatAppear > 0.01) {
      const k = getCombatUnitKinematics(spec.id, t);
      const tgt = getCombatUnitKinematics(spec.targetId, t);
      const aimWorld = Math.atan2(tgt.position.x - k.position.x, tgt.position.z - k.position.z);
      const { recoil, flash } = maxFirePulse(spec.shots);
      const settleFactor = 1 - smoothstep(98.5, 103.0, t);
      const isAbrams = spec.kind === 'abrams';
      v.visible = true;
      v.opacity = combatAppear;
      v.position = k.position;
      v.yaw = k.yaw;
      v.steerAngle = k.steerAngle;
      v.turretYaw = (aimWorld - k.yaw + Math.sin(t * 0.25 + spec.phaseOffset) * 0.07) * settleFactor;
      v.barrelElev = 0.07 * settleFactor;
      v.barrelRecoil = recoil * (isAbrams ? 1.0 : 0.55);
      v.muzzleFlash = flash;
      v.pitch = isAbrams ? -recoil * 0.035 : 0;
      v.wheelRollRad = k.dist / (isAbrams ? 0.42 : 0.56);
      v.speedMps = computeSpeed(spec.id);
      v.shotTimestamps = spec.shots;
    }
    out.push(v);
  }

  // 16: North M142 HIMARS MLRS (Scene 07 & Scene 10 rocket launches)
  const himars = makeVehicleBase('combat-north-himars', 'himars', 'north');
  const himarsOpacity = smoothstep(32.0, 36.0, t) * combatFadeOut;
  if (himarsOpacity > 0.01) {
    const podRaise = EASINGS.easeInOutCubic(smoothstep(56.2, 58.2, t)) * (1 - smoothstep(99.5, 104.5, t));
    const rocket1 = t >= 58.5 ? 1 : 0;
    const rocket2 = t >= 61.5 ? 1 : 0;
    const rocket3 = t >= 91.2 ? 1 : 0;
    const rocket4 = t >= 93.4 ? 1 : 0;
    himars.visible = true;
    himars.opacity = himarsOpacity;
    himars.position = HIMARS_POS;
    himars.yaw = HIMARS_YAW;
    himars.barrelElev = podRaise * 0.62;
    himars.rocketLaunchedCount = rocket1 + rocket2 + rocket3 + rocket4;
    const f1 = t >= 58.5 && t < 59.0 ? 1 - (t - 58.5) / 0.5 : 0;
    const f2 = t >= 61.5 && t < 62.0 ? 1 - (t - 61.5) / 0.5 : 0;
    const f3 = t >= 91.2 && t < 91.7 ? 1 - (t - 91.2) / 0.5 : 0;
    const f4 = t >= 93.4 && t < 93.9 ? 1 - (t - 93.4) / 0.5 : 0;
    himars.muzzleFlash = Math.max(f1, f2, f3, f4);
  }
  out.push(himars);

  // 17: South Enemy M142 HIMARS MLRS
  const southHimars = makeVehicleBase('combat-south-himars', 'himars', 'south');
  if (himarsOpacity > 0.01) {
    const podRaise = EASINGS.easeInOutCubic(smoothstep(57.0, 59.2, t)) * (1 - smoothstep(99.5, 104.5, t));
    const r1 = t >= 60.2 ? 1 : 0;
    const r2 = t >= 92.2 ? 1 : 0;
    const r3 = t >= 94.8 ? 1 : 0;
    southHimars.visible = true;
    southHimars.opacity = himarsOpacity;
    southHimars.position = SOUTH_HIMARS_POS;
    southHimars.yaw = SOUTH_HIMARS_YAW;
    southHimars.barrelElev = podRaise * 0.60;
    southHimars.rocketLaunchedCount = r1 + r2 + r3;
    const f1 = t >= 60.2 && t < 60.7 ? 1 - (t - 60.2) / 0.5 : 0;
    const f2 = t >= 92.2 && t < 92.7 ? 1 - (t - 92.2) / 0.5 : 0;
    const f3 = t >= 94.8 && t < 95.3 ? 1 - (t - 94.8) / 0.5 : 0;
    southHimars.muzzleFlash = Math.max(f1, f2, f3);
  }
  out.push(southHimars);

  // 18: Hero M777 155mm Howitzer Battery (combat-m109-paladin slot, Scene 08 low-angle shot at 74.5s + Battle Peak shots)
  const paladin = makeVehicleBase('combat-m109-paladin', 'paladin', 'north');
  const paladinOpacity = smoothstep(32.0, 36.0, t) * combatFadeOut;
  const paladinShots = [PALADIN_FIRE_TIME, 91.8, 96.4];
  if (paladinOpacity > 0.01) {
    const elevPrep = EASINGS.easeInOutCubic(smoothstep(69.5, 73.2, t));
    const lowerAfter = smoothstep(99.5, 104.5, t);
    const barrelElev = lerp(0.28, 0.64, elevPrep) * (1 - lowerAfter * 0.55);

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

  // 19: Second Support M777 155mm Howitzer
  const m777Support = makeVehicleBase('combat-m777-support', 'paladin', 'north');
  const supportShots = [62.5, 90.2, 94.8];
  if (paladinOpacity > 0.01) {
    const { recoil, flash } = maxFirePulse(supportShots);
    m777Support.visible = true;
    m777Support.opacity = paladinOpacity;
    m777Support.position = M777_SUPPORT_POS;
    m777Support.yaw = M777_SUPPORT_YAW;
    m777Support.barrelElev = 0.54;
    m777Support.barrelRecoil = recoil * 1.4;
    m777Support.muzzleFlash = flash;
    m777Support.shotTimestamps = supportShots;
  }
  out.push(m777Support);

  // 20: Bridge-Approach Target Tactical Truck (intact 60..80.5s -> charred wreckage after detonation)
  const targetTruck = makeVehicleBase('bridge-target-truck', 'target-truck', 'south');
  const targetFade = smoothstep(60.0, 63.0, t) * combatFadeOut;
  if (targetFade > 0.01) {
    targetTruck.visible = true;
    targetTruck.opacity = targetFade;
    targetTruck.position = BRIDGE_TARGET_POS;
    targetTruck.yaw = CENTER_BRIDGE.rotationY + 0.35;
    if (t >= SHELL_IMPACT_TIME) {
      const impactShake = t - SHELL_IMPACT_TIME < 0.6 ? Math.sin((t - SHELL_IMPACT_TIME) * 28) * 0.08 : 0;
      targetTruck.roll = 0.18 + impactShake;
      targetTruck.pitch = -0.11;
      targetTruck.turretYaw = 1;
    }
  }
  out.push(targetTruck);

  // 21: Burned & Destroyed Military Humvee Aftermath
  const burnedHumvee = makeVehicleBase('aftermath-burned-humvee', 'humvee-burned', 'neutral');
  const humveeOpacity = smoothstep(106.0, 111.0, t);
  if (humveeOpacity > 0.01) {
    burnedHumvee.visible = true;
    burnedHumvee.opacity = humveeOpacity;
    burnedHumvee.position = BURNED_HUMVEE_POS;
    burnedHumvee.yaw = -0.72;
    burnedHumvee.roll = -0.095;
    burnedHumvee.pitch = 0.03;
  }
  out.push(burnedHumvee);

  // 22-26: Scene 14 Finale Three Checkpoints Reinforcement Convoy
  const finaleFade = smoothstep(125.0, 127.0, t);
  const finaleSpecs: Array<{
    id: string;
    kind: VehicleKind;
    route: SampledRoadRoute;
    depart: number;
    dur: number;
    laneOffset: number;
  }> = [
    { id: 'finale-center-dragoon-1', kind: 'dragoon', route: ROUTE_FINALE_CENTER_AND_WEST, depart: 125.5, dur: 14.0, laneOffset: 2.0 },
    { id: 'finale-center-abrams-2', kind: 'abrams', route: ROUTE_FINALE_CENTER_AND_WEST, depart: 127.0, dur: 13.5, laneOffset: 2.0 },
    { id: 'finale-west-dragoon-3', kind: 'dragoon', route: ROUTE_FINALE_WEST_BRANCH, depart: 126.2, dur: 13.8, laneOffset: 2.0 },
    { id: 'finale-east-m1070-4', kind: 'm1070', route: ROUTE_FINALE_EAST_BRANCH, depart: 125.8, dur: 14.2, laneOffset: 2.0 },
    { id: 'finale-east-dragoon-5', kind: 'dragoon', route: ROUTE_FINALE_EAST_BRANCH, depart: 127.5, dur: 13.5, laneOffset: 2.0 },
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
// Atmospheric & First-Dawn Lighting State
// ---------------------------------------------------------------------------

function evaluateAtmosphere(t: number): AtmosphereState {
  const sunriseProgress = EASINGS.easeInOutSine(smoothstep(122.0, 138.0, t));
  const nightStrength = lerp(1.0, 0.55, sunriseProgress);
  const battlePeak = smoothstep(28.0, 56.0, t) * (1 - smoothstep(100.0, 112.0, t));

  const sunAzimuthDeg = lerp(74, 98, sunriseProgress);
  const sunElevationDeg = lerp(14, 22, sunriseProgress);
  const sunColorHex = lerpHexColor('#7ba6eb', '#ffaa4f', sunriseProgress);
  const sunIntensity = lerp(0.35, 1.55, sunriseProgress);

  const hemiSkyHex = lerpHexColor('#1c335c', '#c88b52', sunriseProgress);
  const hemiGroundHex = lerpHexColor('#0d1410', '#2b251c', sunriseProgress);
  const hemiIntensity = lerp(0.32, 0.78, sunriseProgress);

  const horizonGlowOpacity = lerp(0.04, 0.72, sunriseProgress) * (1 - 0.15 * battlePeak);
  const horizonGlowColorHex = lerpHexColor('#1f3b68', '#ff9d3b', sunriseProgress);

  const burnedHumveePresent = smoothstep(106.0, 111.0, t);
  const emberFlicker = 0.7 + 0.3 * Math.sin(t * 6.4) * Math.cos(t * 11.2);
  const burnedHumveeEmberStrength = burnedHumveePresent * emberFlicker * lerp(1.0, 0.65, sunriseProgress);
  const burnedHumveeSmokeStrength = burnedHumveePresent * lerp(1.0, 0.65, sunriseProgress);

  const m109Post = t - PALADIN_FIRE_TIME;
  const m109SmokePlumeStrength = m109Post >= 0 && m109Post < 10 ? 1 - smoothstep(2.0, 10.0, m109Post) : 0;

  const impactPost = t - SHELL_IMPACT_TIME;
  const bridgeWreckSmokeStrength =
    impactPost >= 0.4 && t < 110
      ? smoothstep(0.4, 2.2, impactPost) * (1 - smoothstep(99.0, 109.5, t))
      : 0;

  const himarsLaunchGlow =
    (t >= 58.4 && t < 61.5 ? 1 - (t - 58.4) / 3.1 : 0) +
    (t >= 91.1 && t < 94.5 ? 1 - (t - 91.1) / 3.4 : 0);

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
    paladinPost >= 0 && paladinPost < 0.65 ? Math.pow(1 - paladinPost / 0.65, 2) * 0.44 : 0;

  const impactPost = t - SHELL_IMPACT_TIME;
  const impactShake =
    impactPost >= 0 && impactPost < 0.85 ? Math.pow(1 - impactPost / 0.85, 2) * 0.58 : 0;

  const tankShotPost = t - 38.4;
  const tankShake =
    tankShotPost >= 0 && tankShotPost < 0.45 ? Math.pow(1 - tankShotPost / 0.45, 2) * 0.30 : 0;

  const vehicles = evaluateVehicles(t);
  const infantry = evaluateInfantry(t);
  const leadSoldier = infantry.find((s) => s.id === 'dismount-soldier-0');
  const camera = evaluateCamera(t, Math.max(paladinShake, impactShake, tankShake), leadSoldier);
  const tracers = evaluateTracers(t);
  const artilleryShell = evaluateArtilleryShell(t);
  const bridgeExplosion = evaluateExplosion(t, SHELL_IMPACT_TIME, BRIDGE_TARGET_POS, 1.22);

  // Secondary tactical explosions: Enemy tank shell impact (42.3s) + 4 intense Falcon View battle blasts (89..100s)
  const secondaryImpacts: ExplosionState[] = [
    evaluateExplosion(t, 42.3, { x: -130, y: getTerrainGroundHeight(-130, -142), z: -142 }, 0.78),
    evaluateExplosion(t, 90.4, { x: -198, y: getTerrainGroundHeight(-198, -128), z: -128 }, 0.92),
    evaluateExplosion(t, 93.2, { x: -152, y: getTerrainGroundHeight(-152, 162), z: 162 }, 0.96),
    evaluateExplosion(t, 96.1, { x: 45, y: getTerrainGroundHeight(45, 168), z: 168 }, 0.90),
    evaluateExplosion(t, 98.8, { x: 112, y: getTerrainGroundHeight(112, -142), z: -142 }, 0.88),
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
