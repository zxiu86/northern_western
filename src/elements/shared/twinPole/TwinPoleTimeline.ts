import {
  BRIDGE_ZONES,
  getRiverCenterZ,
  getTerrainGroundHeight,
  offsetAlongBridge,
} from '../../../data/worldConfig';

export const TWIN_POLE_DURATION_SECONDS = 96.0;

export type TwinPoleSceneId =
  | 'aerial-poles'
  | 'north-pole-sweep'
  | 'south-pole-sweep'
  | 'between-poles-aerial'
  | 'bridge-approach'
  | 'investors-hold'
  | 'investors-reverse'
  | 'fly-to-police'
  | 'police-rise-hold'
  | 'house-rise-hold'
  | 'east-checkpoint-car'
  | 'river-under-bridges';

export interface TwinPoleSceneBeat {
  id: TwinPoleSceneId;
  startSeconds: number;
  endSeconds: number;
  titleEn: string;
  titleAr: string;
}

export interface TwinPoleVec3 {
  x: number;
  y: number;
  z: number;
}

export interface TwinPoleArmGesture {
  shoulderPitch: number;
  shoulderYaw: number;
  shoulderRoll: number;
  elbowPitch: number;
  wristPitch: number;
  handMode: 'open' | 'point' | 'rest';
}

export interface TwinPoleInvestorState {
  id: string;
  pole: 'north' | 'south';
  suitStyle: 'charcoal-pinstripe' | 'midnight-navy' | 'obsidian-gold' | 'camel-cashmere';
  maskPatternSeed: number;
  hasBriefcase: boolean;
  hasCigar: boolean;
  position: TwinPoleVec3;
  yaw: number;
  headYaw: number;
  headPitch: number;
  cigarRaise: number; // 0 = lowered at side, 1 = cigar at mouth
  cigarEmberGlow: number;
  smokeCyclePhase: number;
  smokeActive: boolean;
  subtleBreathPhase: number;
  leftGesture: TwinPoleArmGesture;
  rightGesture: TwinPoleArmGesture;
}

export interface TwinPoleGuardState {
  id: string;
  pole: 'north' | 'south';
  variant: 'patrol-ready' | 'watch-post';
  position: TwinPoleVec3;
  yaw: number;
  headYaw: number;
  breathPhase: number;
}

export interface TwinPoleCarState {
  id: string;
  pole: 'north' | 'south';
  paintHex: string;
  position: TwinPoleVec3;
  yaw: number;
}

export interface TwinPoleCheckpointCarState {
  visible: boolean;
  paintHex: string;
  position: TwinPoleVec3;
  yaw: number;
  wheelSpinRad: number;
  speedMps: number;
}

export interface TwinPoleBuildingState {
  visible: boolean;
  position: TwinPoleVec3;
  yaw: number;
  riseProgress: number; // 0 = completely underground, 1 = flush on ground
  offsetY: number;
  localAnimSeconds: number;
  beaconActive: boolean;
  hologramOpacity: number;
  hologramPulse: number;
}

export interface TwinPoleSmokePuffState {
  visible: boolean;
  offsetFromCigar: TwinPoleVec3;
  scale: number;
  opacity: number;
}

export interface TwinPoleFrameState {
  timeSeconds: number;
  scene: TwinPoleSceneBeat;
  camera: {
    position: TwinPoleVec3;
    target: TwinPoleVec3;
    fov: number;
  };
  investorsVisible: boolean;
  investors: TwinPoleInvestorState[];
  guards: TwinPoleGuardState[];
  cars: TwinPoleCarState[];
  smokePuffs: TwinPoleSmokePuffState[];
  policeStation: TwinPoleBuildingState;
  house: TwinPoleBuildingState;
  checkpointCar: TwinPoleCheckpointCarState;
}

const MAIN_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;
const EAST_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-east')!;
const WEST_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-west')!;
const BRIDGE_DECK_TOP_Y = MAIN_BRIDGE.deckElevation + 0.24; // 1.4 + 0.24 = 1.64m

export function bridgeLocalToWorld(
  along: number,
  lateral: number,
  heightAboveDeck = 0
): TwinPoleVec3 {
  return {
    x: MAIN_BRIDGE.centerX + along * MAIN_BRIDGE.axisX + lateral * MAIN_BRIDGE.axisZ,
    y: BRIDGE_DECK_TOP_Y + heightAboveDeck,
    z: MAIN_BRIDGE.centerZ + along * MAIN_BRIDGE.axisZ - lateral * MAIN_BRIDGE.axisX,
  };
}

function eastBridgeLocalToWorld(
  along: number,
  lateral: number,
  y: number
): TwinPoleVec3 {
  return {
    x: EAST_BRIDGE.centerX + along * EAST_BRIDGE.axisX + lateral * EAST_BRIDGE.axisZ,
    y,
    z: EAST_BRIDGE.centerZ + along * EAST_BRIDGE.axisZ - lateral * EAST_BRIDGE.axisX,
  };
}

const POLICE_WORLD_X = -105;
const POLICE_WORLD_Z = -177;
const POLICE_GROUND_Y = getTerrainGroundHeight(POLICE_WORLD_X, POLICE_WORLD_Z);
const POLICE_RISE_DEPTH = 10.5;

const HOUSE_WORLD_X = -84;
const HOUSE_WORLD_Z = -177;
const HOUSE_GROUND_Y = getTerrainGroundHeight(HOUSE_WORLD_X, HOUSE_WORLD_Z);
const HOUSE_RISE_DEPTH = 7.5;

// Semi-human elevated overlook angle: ~22.1m horizontal front-left, +5.2m height (not too low, not aerial)
export const POLICE_HOUSE_CAMERA_OFFSET = {
  dx: -13.5,
  dy: 5.2,
  dz: 17.5,
  targetOffsetY: 2.35,
  fov: 45,
} as const;

export const TWIN_POLE_LANDMARKS = {
  bridgeCenter: { x: MAIN_BRIDGE.centerX, y: BRIDGE_DECK_TOP_Y, z: MAIN_BRIDGE.centerZ },
  bridgeRotationY: MAIN_BRIDGE.rotationY,
  eastBridgeCenter: { x: EAST_BRIDGE.centerX, y: EAST_BRIDGE.deckElevation, z: EAST_BRIDGE.centerZ },
  westBridgeCenter: { x: WEST_BRIDGE.centerX, y: WEST_BRIDGE.deckElevation, z: WEST_BRIDGE.centerZ },
  policeStation: { x: POLICE_WORLD_X, y: POLICE_GROUND_Y, z: POLICE_WORLD_Z, yaw: 0 },
  house: { x: HOUSE_WORLD_X, y: HOUSE_GROUND_Y, z: HOUSE_WORLD_Z, yaw: 0 },
  openingSkyCenter: { x: 0, y: 1560, z: 0.5 },
  // Safe clear bays beneath all 3 bridges (East passes at z_local=+12.74 away from center pier at 0)
  eastUnderBay: eastBridgeLocalToWorld(EAST_BRIDGE.deckLength * 0.13, 0, 0.48),
  mainUnderCenter: { x: MAIN_BRIDGE.centerX, y: -0.24, z: MAIN_BRIDGE.centerZ },
  westUnderCenter: { x: WEST_BRIDGE.centerX, y: 0.95, z: WEST_BRIDGE.centerZ },
} as const;

export const TWIN_POLE_SCENES: readonly TwinPoleSceneBeat[] = [
  {
    id: 'aerial-poles',
    startSeconds: 0,
    endSeconds: 8.0,
    titleEn: 'Stationary Centered World Opening (8s)',
    titleAr: 'افتتاحية مدينة القطبين — نظرة علوية ثابتة',
  },
  {
    id: 'north-pole-sweep',
    startSeconds: 8.0,
    endSeconds: 11.0,
    titleEn: 'Northern Pole Overflight (3s)',
    titleAr: 'القطب الشمالي شمال النهر',
  },
  {
    id: 'south-pole-sweep',
    startSeconds: 11.0,
    endSeconds: 14.0,
    titleEn: 'Southern Pole Overflight (3s)',
    titleAr: 'القطب الجنوبي جنوب النهر',
  },
  {
    id: 'between-poles-aerial',
    startSeconds: 14.0,
    endSeconds: 20.0,
    titleEn: 'Mid-Air Twin-Pole Corridor Glide (6s)',
    titleAr: 'حركة جوية بين القطبين دون النزول للأرض',
  },
  {
    id: 'bridge-approach',
    startSeconds: 20.0,
    endSeconds: 25.0,
    titleEn: 'Descent to Al-Marbat Central Bridge',
    titleAr: 'النزول إلى جسر المربط الرئيسي',
  },
  {
    id: 'investors-hold',
    startSeconds: 25.0,
    endSeconds: 31.0,
    titleEn: 'Masked Investors & Protection Guards (6s Hold)',
    titleAr: 'لقاء المستثمرين الأربعة وحرس الحماية',
  },
  {
    id: 'investors-reverse',
    startSeconds: 31.0,
    endSeconds: 46.2,
    titleEn: 'Ornate Masks, Tailored Suits, Cigar & Guards Showcase',
    titleAr: 'استعراض المستثمرين والأقنعة المزخرفة والسيجارة الكوبية',
  },
  {
    id: 'fly-to-police',
    startSeconds: 46.2,
    endSeconds: 48.4,
    titleEn: 'Flight to North Civic District',
    titleAr: 'الانتقال إلى موقع مركز الشرطة',
  },
  {
    id: 'police-rise-hold',
    startSeconds: 48.4,
    endSeconds: 55.4,
    titleEn: 'Holographic Police Station Rise & Retract',
    titleAr: 'مركز الشرطة الهولوغرامي — صعود ثم اختفاء',
  },
  {
    id: 'house-rise-hold',
    startSeconds: 55.4,
    endSeconds: 62.2,
    titleEn: 'Holographic Low-Poly House Rise & Retract',
    titleAr: 'المنزل الهولوغرامي المجاور — صعود ثم اختفاء',
  },
  {
    id: 'east-checkpoint-car',
    startSeconds: 62.2,
    endSeconds: 79.6,
    titleEn: 'Sedan Spawns on Their Street & Cruises to East Bridge',
    titleAr: 'انطلاق السيارة من نفس الشارع نحو الجسر الشرقي',
  },
  {
    id: 'river-under-bridges',
    startSeconds: 79.6,
    endSeconds: TWIN_POLE_DURATION_SECONDS,
    titleEn: 'Continuous Glide Under East, Main & West Bridges',
    titleAr: 'انفصال الكاميرا والمرور المستمر تحت الجسور الثلاثة',
  },
] as const;

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function smootherstep(v: number): number {
  const t = clamp01(v);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function easeOutCubic(v: number): number {
  const t = clamp01(v);
  return 1 - Math.pow(1 - t, 3);
}

function easeInCubic(v: number): number {
  const t = clamp01(v);
  return t * t * t;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function catmullRomScalar(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

interface CameraKeyframe {
  t: number;
  pos: TwinPoleVec3;
  target: TwinPoleVec3;
  fov: number;
}

// Unobstructed inside-bridge hero angle (between lampposts at ±6.45m and far clear of diagonal cables)
const INVESTORS_HOLD_POS = bridgeLocalToWorld(4.8, -5.2, 2.65);
const INVESTORS_HOLD_TARGET = bridgeLocalToWorld(-1.2, 0.1, 1.25);
const INVESTORS_HOLD_FOV = 48;

const POLICE_CAM_POS: TwinPoleVec3 = {
  x: POLICE_WORLD_X + POLICE_HOUSE_CAMERA_OFFSET.dx,
  y: POLICE_GROUND_Y + POLICE_HOUSE_CAMERA_OFFSET.dy,
  z: POLICE_WORLD_Z + POLICE_HOUSE_CAMERA_OFFSET.dz,
};
const POLICE_CAM_TARGET: TwinPoleVec3 = {
  x: POLICE_WORLD_X,
  y: POLICE_GROUND_Y + POLICE_HOUSE_CAMERA_OFFSET.targetOffsetY,
  z: POLICE_WORLD_Z,
};

const HOUSE_CAM_POS: TwinPoleVec3 = {
  x: HOUSE_WORLD_X + POLICE_HOUSE_CAMERA_OFFSET.dx,
  y: HOUSE_GROUND_Y + POLICE_HOUSE_CAMERA_OFFSET.dy,
  z: HOUSE_WORLD_Z + POLICE_HOUSE_CAMERA_OFFSET.dz,
};
const HOUSE_CAM_TARGET: TwinPoleVec3 = {
  x: HOUSE_WORLD_X,
  y: HOUSE_GROUND_Y + POLICE_HOUSE_CAMERA_OFFSET.targetOffsetY,
  z: HOUSE_WORLD_Z,
};

// Arc-length parameterized 2D Catmull-Rom road spline from the street directly in front of
// Police Station & House (`north-west-collector` at x=-84) to Eastern Bridge North Checkpoint.
interface ArcSample2D {
  s: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
}

const CAR_ROAD_CONTROL_POINTS: readonly { x: number; z: number }[] = [
  // Starts on north-west-collector right-hand lane directly in front of House (-84, -177)
  { x: -84.0, z: -156.4 },
  { x: -24.0, z: -153.4 },
  { x: 24.0, z: -151.1 },
  // Counterclockwise south arc around north-citadel-roundabout
  { x: 31.6, z: -144.6 },
  { x: 42.2, z: -128.9 },
  { x: 58.7, z: -123.6 },
  { x: 75.2, z: -128.9 },
  { x: 85.8, z: -144.6 },
  // Straight East along north-east-collector (right-hand eastbound lane)
  { x: 105.0, z: -150.3 },
  { x: 180.0, z: -151.7 },
  { x: 255.0, z: -152.8 },
  { x: 345.0, z: -138.3 },
  { x: 422.0, z: -125.9 },
  // Smooth curve around north-east-hub onto north-east-bridge-throat
  { x: 433.2, z: -114.5 },
  { x: 443.5, z: -105.1 },
  offsetAlongBridge(EAST_BRIDGE, 'north', 78, -2.2),
  offsetAlongBridge(EAST_BRIDGE, 'north', 52, -2.2),
  offsetAlongBridge(EAST_BRIDGE, 'north', 27, -2.2),
];

function buildRoadArcTable(): { samples: ArcSample2D[]; totalLength: number } {
  const pts = CAR_ROAD_CONTROL_POINTS;
  const n = pts.length;
  const raw: Array<{ x: number; z: number }> = [];
  const subSteps = 16;

  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const startK = i === 0 ? 0 : 1;
    for (let k = startK; k <= subSteps; k++) {
      const u = k / subSteps;
      raw.push({
        x: catmullRomScalar(p0.x, p1.x, p2.x, p3.x, u),
        z: catmullRomScalar(p0.z, p1.z, p2.z, p3.z, u),
      });
    }
  }

  const samples: ArcSample2D[] = [];
  let accum = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) {
      accum += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z);
    }
    const prev = raw[Math.max(0, i - 1)];
    const next = raw[Math.min(raw.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    samples.push({
      s: accum,
      x: raw[i].x,
      z: raw[i].z,
      tx: dx / len,
      tz: dz / len,
    });
  }
  return { samples, totalLength: accum };
}

const ROAD_ARC = buildRoadArcTable();

function sampleRoadByDistance(distMeters: number): ArcSample2D {
  const samples = ROAD_ARC.samples;
  const d = Math.max(0, Math.min(ROAD_ARC.totalLength, distMeters));
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s <= d) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1e-6, b.s - a.s);
  const f = clamp01((d - a.s) / span);
  const tx = lerp(a.tx, b.tx, f);
  const tz = lerp(a.tz, b.tz, f);
  const tLen = Math.hypot(tx, tz) || 1;
  return {
    s: d,
    x: lerp(a.x, b.x, f),
    z: lerp(a.z, b.z, f),
    tx: tx / tLen,
    tz: tz / tLen,
  };
}

// Smooth S-curve travel profile over [CAR_DRIVE_START, CAR_DRIVE_END] giving balanced cruise speed
// (~35 m/s on wide collector roads) with gentle departure in front of House and clean checkpoint stop.
const CAR_SPAWN_TIME = 60.6;
const CAR_DRIVE_START = 62.0;
const CAR_DRIVE_END = 79.6;
const CAR_HIDE_TIME = 82.0;

function evaluateCarDistanceProfile(t: number): { dist: number; speedMps: number } {
  const dur = CAR_DRIVE_END - CAR_DRIVE_START;
  if (t <= CAR_DRIVE_START) return { dist: 0, speedMps: 0 };
  if (t >= CAR_DRIVE_END) return { dist: ROAD_ARC.totalLength, speedMps: 0 };

  // Smooth C1 ramp-up (first 16%), constant balanced cruise (middle 68%), gentle stop (final 16%)
  const r = 0.16;
  const u = (t - CAR_DRIVE_START) / dur;
  const norm = 1 - r;
  let sNorm = 0;
  let dsDu = 0;

  if (u < r) {
    const a = u / r;
    sNorm = (0.5 * r * a * a) / norm;
    dsDu = a / norm;
  } else if (u <= 1 - r) {
    sNorm = (0.5 * r + (u - r)) / norm;
    dsDu = 1 / norm;
  } else {
    const b = (1 - u) / r;
    sNorm = 1 - (0.5 * r * b * b) / norm;
    dsDu = b / norm;
  }

  return {
    dist: ROAD_ARC.totalLength * sNorm,
    speedMps: (ROAD_ARC.totalLength * dsDu) / dur,
  };
}

function evaluateEastCheckpointCar(t: number): TwinPoleCheckpointCarState {
  const visible = t >= CAR_SPAWN_TIME && t <= CAR_HIDE_TIME;
  const { dist, speedMps } = evaluateCarDistanceProfile(t);
  const pt = sampleRoadByDistance(dist);

  // Sample smoothed forward direction averaged slightly ahead so chassis yaw rotates smoothly into turns
  const ptAhead = sampleRoadByDistance(dist + 4.5);
  const ptBehind = sampleRoadByDistance(dist - 2.5);
  const fdx = ptAhead.x - ptBehind.x;
  const fdz = ptAhead.z - ptBehind.z;
  const yaw = Math.atan2(fdx, fdz);
  const roadTopY = getTerrainGroundHeight(pt.x, pt.z) + 0.22;
  const wheelRadius = 0.34;

  return {
    visible,
    paintHex: '#cbd5e1',
    position: { x: pt.x, y: roadTopY, z: pt.z },
    yaw,
    wheelSpinRad: dist / wheelRadius,
    speedMps,
  };
}

function getCheckpointChasePose(t: number): {
  pos: TwinPoleVec3;
  target: TwinPoleVec3;
  fov: number;
} {
  const car = evaluateEastCheckpointCar(t);
  const { dist } = evaluateCarDistanceProfile(t);
  // Look-smoothed tangent for buttery chase camera orbit through roundabouts
  const ptAhead = sampleRoadByDistance(dist + 12.0);
  const ptBehind = sampleRoadByDistance(dist - 9.0);
  const ldx = ptAhead.x - ptBehind.x;
  const ldz = ptAhead.z - ptBehind.z;
  const lLen = Math.hypot(ldx, ldz) || 1;
  const fx = ldx / lLen;
  const fz = ldz / lLen;
  // Right vector in XZ plane
  const rx = -fz;
  const rz = fx;

  return {
    pos: {
      x: car.position.x - fx * 9.8 + rx * 2.1,
      y: car.position.y + 3.05,
      z: car.position.z - fz * 9.8 + rz * 2.1,
    },
    target: {
      x: car.position.x + fx * 11.5,
      y: car.position.y + 1.25,
      z: car.position.z + fz * 11.5,
    },
    fov: 45,
  };
}

// Continuous single-spline river & under-bridge finale (62.6s -> 80.0s) with ZERO stops!
const RIVER_RUN_START = CAR_DRIVE_END; // 62.6s
const RIVER_RUN_END = TWIN_POLE_DURATION_SECONDS; // 80.0s
const CHASE_END_POSE = getCheckpointChasePose(RIVER_RUN_START);

interface RiverArcSample {
  s: number;
  pos: TwinPoleVec3;
}

const RIVER_SPLINE_KNOTS: readonly TwinPoleVec3[] = [
  // 0: Starts seamlessly right at the stopped car chase camera at East Bridge North Checkpoint
  { ...CHASE_END_POSE.pos },
  // 1: Sweeps cleanly East off checkpoint over east bank above terrain toward river curve
  { x: 506.0, y: 8.6, z: -22.0 },
  // 2: Smooth dive down onto eastern river approach
  { x: 530.0, y: 1.95, z: getRiverCenterZ(530) + 12.0 },
  // 3: Clear bay UNDER Bridge 1 (bridge-east)
  { ...TWIN_POLE_LANDMARKS.eastUnderBay },
  // 4-6: Continuous upriver->downriver S-curve between East & Main Central Bridge
  { x: 385.0, y: 1.45, z: getRiverCenterZ(385) + 5.5 },
  { x: 255.0, y: 1.4, z: getRiverCenterZ(255) + 3.0 },
  { x: 135.0, y: 0.95, z: getRiverCenterZ(135) + 1.5 },
  // 7: Clear central bay UNDER Bridge 2 (bridge-center)
  { ...TWIN_POLE_LANDMARKS.mainUnderCenter },
  // 8-9: Continuous glide downriver between Main Central & West Bridges
  { x: -125.0, y: 1.4, z: getRiverCenterZ(-125) },
  { x: -295.0, y: 1.55, z: getRiverCenterZ(-295) },
  // 10: Clear bay UNDER Bridge 3 (bridge-west)
  { ...TWIN_POLE_LANDMARKS.westUnderCenter },
  // 11: Smooth continuous glide out past West Bridge over western river channel (no final stop)
  { x: -560.0, y: 2.35, z: getRiverCenterZ(-560) - 5.0 },
];

function buildRiverArcTable(): { samples: RiverArcSample[]; totalLength: number } {
  const pts = RIVER_SPLINE_KNOTS;
  const n = pts.length;
  const raw: TwinPoleVec3[] = [];
  const subSteps = 24;

  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const startK = i === 0 ? 0 : 1;
    for (let k = startK; k <= subSteps; k++) {
      const u = k / subSteps;
      const x = catmullRomScalar(p0.x, p1.x, p2.x, p3.x, u);
      const rawY = catmullRomScalar(p0.y, p1.y, p2.y, p3.y, u);
      const z = catmullRomScalar(p0.z, p1.z, p2.z, p3.z, u);
      // Enforce safe clearance above water (-0.55m) everywhere, plus terrain clearance when still north of river bank
      const inRiverSpan = i >= 2;
      const minFloorY = inRiverSpan ? -0.24 : Math.max(-0.24, getTerrainGroundHeight(x, z) + 2.2);
      raw.push({ x, y: Math.max(minFloorY, rawY), z });
    }
  }

  const samples: RiverArcSample[] = [];
  let accum = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) {
      accum += Math.hypot(
        raw[i].x - raw[i - 1].x,
        raw[i].y - raw[i - 1].y,
        raw[i].z - raw[i - 1].z
      );
    }
    samples.push({ s: accum, pos: raw[i] });
  }
  return { samples, totalLength: accum };
}

const RIVER_ARC = buildRiverArcTable();

function sampleRiverPositionByArc(distMeters: number): TwinPoleVec3 {
  const samples = RIVER_ARC.samples;
  const d = Math.max(0, Math.min(RIVER_ARC.totalLength, distMeters));
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s <= d) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = Math.max(1e-6, b.s - a.s);
  const f = clamp01((d - a.s) / span);
  return {
    x: lerp(a.pos.x, b.pos.x, f),
    y: lerp(a.pos.y, b.pos.y, f),
    z: lerp(a.pos.z, b.pos.z, f),
  };
}

function sampleRiverUnderBridgesPose(t: number): {
  position: TwinPoleVec3;
  target: TwinPoleVec3;
  fov: number;
} {
  const dur = RIVER_RUN_END - RIVER_RUN_START;
  const rawU = clamp01((t - RIVER_RUN_START) / dur);

  // Brief quadratic ease-in ONLY over the first 6% (1.0s leaving parked car), then 100% constant
  // non-stop velocity all the way under East Bridge, Main Bridge, West Bridge, and out!
  const r = 0.06;
  const norm = 1 - 0.5 * r;
  const sNorm =
    rawU < r ? (0.5 * r * (rawU / r) * (rawU / r)) / norm : (0.5 * r + (rawU - r)) / norm;

  const dist = RIVER_ARC.totalLength * sNorm;
  const position = sampleRiverPositionByArc(dist);

  // Forward look-ahead target smoothly glides down the river centerline; at u=0 blends cleanly from car chase target
  const aheadDist = Math.min(RIVER_ARC.totalLength, dist + 55.0);
  const splineLook = sampleRiverPositionByArc(aheadDist);
  // Subtle river-level horizon lift for crisp bridge arch framing
  const naturalTarget: TwinPoleVec3 = {
    x: splineLook.x - 16.0 * rawU,
    y: Math.max(0.45, splineLook.y + 0.55),
    z: splineLook.z,
  };

  const targetBlend = smootherstep(clamp01((t - RIVER_RUN_START) / 1.8));
  const target: TwinPoleVec3 = {
    x: lerp(CHASE_END_POSE.target.x, naturalTarget.x, targetBlend),
    y: lerp(CHASE_END_POSE.target.y, naturalTarget.y, targetBlend),
    z: lerp(CHASE_END_POSE.target.z, naturalTarget.z, targetBlend),
  };

  const fov = lerp(CHASE_END_POSE.fov, 51, smootherstep(clamp01(rawU / 0.2)));
  return { position, target, fov };
}

// Time-normalized cubic Hermite spline sampler (zero overshoot on uneven keyframe spans, C1 continuous)
function sampleTimedHermiteSpline(
  keys: readonly CameraKeyframe[],
  t: number,
  minFloorY: number
): { position: TwinPoleVec3; target: TwinPoleVec3; fov: number } {
  const n = keys.length;
  if (t <= keys[0].t) {
    return { position: { ...keys[0].pos }, target: { ...keys[0].target }, fov: keys[0].fov };
  }
  if (t >= keys[n - 1].t) {
    return {
      position: { ...keys[n - 1].pos },
      target: { ...keys[n - 1].target },
      fov: keys[n - 1].fov,
    };
  }

  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    if (t >= keys[i].t && t <= keys[i + 1].t) {
      idx = i;
      break;
    }
  }

  const k1 = keys[idx];
  const k2 = keys[idx + 1];
  const dt = Math.max(1e-4, k2.t - k1.t);
  const u = clamp01((t - k1.t) / dt);

  const hermite = (v0: number, m0: number, v1: number, m1: number): number => {
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    return h00 * v0 + h10 * m0 * dt + h01 * v1 + h11 * m1 * dt;
  };

  // Clamped monotonic-safe velocity slope per node (zero at endpoint holds i === 0 or i === n - 1)
  const slopeAt = (i: number, read: (k: CameraKeyframe) => number): number => {
    if (i <= 0 || i >= n - 1) return 0;
    const sPrev = (read(keys[i]) - read(keys[i - 1])) / Math.max(1e-4, keys[i].t - keys[i - 1].t);
    const sNext = (read(keys[i + 1]) - read(keys[i])) / Math.max(1e-4, keys[i + 1].t - keys[i].t);
    if (sPrev * sNext <= 0) return 0;
    return (2 * sPrev * sNext) / (sPrev + sNext);
  };

  const interpChannel = (read: (k: CameraKeyframe) => number): number =>
    hermite(read(k1), slopeAt(idx, read), read(k2), slopeAt(idx + 1, read));

  return {
    position: {
      x: interpChannel((k) => k.pos.x),
      y: Math.max(minFloorY, interpChannel((k) => k.pos.y)),
      z: interpChannel((k) => k.pos.z),
    },
    target: {
      x: interpChannel((k) => k.target.x),
      y: interpChannel((k) => k.target.y),
      z: interpChannel((k) => k.target.z),
    },
    fov: lerp(k1.fov, k2.fov, smoothstep(u)),
  };
}

// Aerial Opening Tour (8.0s -> 25.0s):
//   8.0->11.0 (3s) North Pole -> 11.0->14.0 (3s) South Pole -> 14.0->20.0 (6s) Mid-Air Between Poles -> 20.0->25.0 Descent to Main Bridge
const AERIAL_TOUR_KEYS: readonly CameraKeyframe[] = [
  {
    t: 8.0,
    pos: { ...TWIN_POLE_LANDMARKS.openingSkyCenter },
    target: { x: 0, y: 0, z: 0 },
    fov: 55,
  },
  {
    t: 9.4,
    pos: { x: -10, y: 540, z: -135 },
    target: { x: 4, y: 0, z: -70 },
    fov: 54,
  },
  {
    t: 11.0,
    pos: { x: -20, y: 210, z: -265 },
    target: { x: 10, y: 0, z: -135 },
    fov: 54,
  },
  {
    t: 12.5,
    pos: { x: 4, y: 195, z: 0 },
    target: { x: 0, y: 0, z: 10 },
    fov: 54,
  },
  {
    t: 14.0,
    pos: { x: 25, y: 200, z: 265 },
    target: { x: -10, y: 0, z: 135 },
    fov: 54,
  },
  {
    t: 15.6,
    pos: { x: 185, y: 122, z: 85 },
    target: { x: 45, y: 2, z: 4 },
    fov: 52,
  },
  {
    t: 17.8,
    pos: { x: 105, y: 105, z: -46 },
    target: { x: -20, y: 2, z: 2 },
    fov: 52,
  },
  {
    t: 20.0,
    pos: { x: -145, y: 112, z: 62 },
    target: { x: 20, y: 2, z: 6 },
    fov: 52,
  },
  {
    t: 22.6,
    pos: { x: -46, y: 40, z: 42 },
    target: { x: 12, y: 2.0, z: 12 },
    fov: 49,
  },
  {
    t: 25.0,
    pos: { ...INVESTORS_HOLD_POS },
    target: { ...INVESTORS_HOLD_TARGET },
    fov: INVESTORS_HOLD_FOV,
  },
];

// Extended Unobstructed Investors Showcase & Flight to North Civic District (31.0s -> 48.4s)
const INVESTORS_SHOWCASE_KEYS: readonly CameraKeyframe[] = [
  {
    t: 31.0,
    pos: { ...INVESTORS_HOLD_POS },
    target: { ...INVESTORS_HOLD_TARGET },
    fov: INVESTORS_HOLD_FOV,
  },
  {
    t: 35.2,
    pos: bridgeLocalToWorld(1.8, -4.6, 2.05),
    target: bridgeLocalToWorld(-2.4, -0.35, 1.42),
    fov: 40,
  },
  {
    t: 39.5,
    pos: bridgeLocalToWorld(-4.6, -4.4, 2.15),
    target: bridgeLocalToWorld(2.2, 0.2, 1.38),
    fov: 41,
  },
  {
    t: 43.2,
    pos: bridgeLocalToWorld(-5.4, 4.9, 2.55),
    target: bridgeLocalToWorld(0.4, -0.1, 1.28),
    fov: 46,
  },
  {
    t: 46.2,
    pos: bridgeLocalToWorld(-7.8, 5.2, 3.65),
    target: bridgeLocalToWorld(0.0, 0.0, 1.2),
    fov: 47,
  },
  {
    t: 47.3,
    pos: { x: -58, y: 28, z: -88 },
    target: { x: POLICE_WORLD_X, y: POLICE_GROUND_Y + 2.8, z: POLICE_WORLD_Z },
    fov: 45,
  },
  {
    t: 48.4,
    pos: { ...POLICE_CAM_POS },
    target: { ...POLICE_CAM_TARGET },
    fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
  },
];

function sampleCameraPose(t: number): { position: TwinPoleVec3; target: TwinPoleVec3; fov: number } {
  const clamped = Math.max(0, Math.min(TWIN_POLE_DURATION_SECONDS, t));

  // 1. Exact 8.0s stationary opening directly above world center (x=0, z=0)
  if (clamped <= 8.0) {
    return {
      position: { ...TWIN_POLE_LANDMARKS.openingSkyCenter },
      target: { x: 0, y: 0, z: 0 },
      fov: 55,
    };
  }

  // 2. 3s North + 3s South + 6s Mid-Air Between Poles + Descent to Main Bridge (8.0s -> 25.0s)
  if (clamped < 25.0) {
    const floorY = clamped <= 20.05 ? 92.0 : 3.2;
    return sampleTimedHermiteSpline(AERIAL_TOUR_KEYS, clamped, floorY);
  }

  // 3. Exact 6.0s stationary unobstructed hero frame of 4 investors + guards + luxury cars (25.0s -> 31.0s)
  if (clamped >= 25.0 && clamped <= 31.0) {
    return {
      position: { ...INVESTORS_HOLD_POS },
      target: { ...INVESTORS_HOLD_TARGET },
      fov: INVESTORS_HOLD_FOV,
    };
  }

  // 4. Extended Investors cinematic showcase + flight to North Civic District (31.0s -> 48.4s)
  if (clamped < 48.4) {
    return sampleTimedHermiteSpline(INVESTORS_SHOWCASE_KEYS, clamped, 3.2);
  }

  // 5. Police Station semi-human stationary frame (48.4s -> 53.4s)
  if (clamped >= 48.4 && clamped <= 53.4) {
    return {
      position: { ...POLICE_CAM_POS },
      target: { ...POLICE_CAM_TARGET },
      fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
    };
  }

  // 6. Smooth glide from Police Station next door to House (53.4s -> 55.4s)
  if (clamped > 53.4 && clamped < 55.4) {
    const u = smootherstep((clamped - 53.4) / (55.4 - 53.4));
    return {
      position: {
        x: lerp(POLICE_CAM_POS.x, HOUSE_CAM_POS.x, u),
        y: lerp(POLICE_CAM_POS.y, HOUSE_CAM_POS.y, u),
        z: lerp(POLICE_CAM_POS.z, HOUSE_CAM_POS.z, u),
      },
      target: {
        x: lerp(POLICE_CAM_TARGET.x, HOUSE_CAM_TARGET.x, u),
        y: lerp(POLICE_CAM_TARGET.y, HOUSE_CAM_TARGET.y, u),
        z: lerp(POLICE_CAM_TARGET.z, HOUSE_CAM_TARGET.z, u),
      },
      fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
    };
  }

  // 7. House semi-human stationary frame (55.4s -> 60.4s)
  if (clamped >= 55.4 && clamped <= 60.4) {
    return {
      position: { ...HOUSE_CAM_POS },
      target: { ...HOUSE_CAM_TARGET },
      fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
    };
  }

  // 8. Seamless swing right behind the newly spawned sedan on their street (60.4s -> 62.6s)
  if (clamped > 60.4 && clamped < 62.6) {
    const u = smootherstep((clamped - 60.4) / (62.6 - 60.4));
    const chase = getCheckpointChasePose(clamped);
    return {
      position: {
        x: lerp(HOUSE_CAM_POS.x, chase.pos.x, u),
        y: lerp(HOUSE_CAM_POS.y, chase.pos.y, u),
        z: lerp(HOUSE_CAM_POS.z, chase.pos.z, u),
      },
      target: {
        x: lerp(HOUSE_CAM_TARGET.x, chase.target.x, u),
        y: lerp(HOUSE_CAM_TARGET.y, chase.target.y, u),
        z: lerp(HOUSE_CAM_TARGET.z, chase.target.z, u),
      },
      fov: lerp(POLICE_HOUSE_CAMERA_OFFSET.fov, chase.fov, u),
    };
  }

  // 9. Real-time smooth chase behind sedan along North streets to Eastern Bridge checkpoint (62.6s -> 79.6s)
  if (clamped >= 62.6 && clamped < RIVER_RUN_START) {
    const chase = getCheckpointChasePose(clamped);
    return {
      position: chase.pos,
      target: chase.target,
      fov: chase.fov,
    };
  }

  // 10. Continuous zero-stop glide detaching down to river & passing under all 3 bridges (79.6s -> 96.0s)
  return sampleRiverUnderBridgesPose(clamped);
}

function evaluateCigarMotion(t: number): {
  raise: number;
  emberGlow: number;
  smokePhase: number;
  smokeActive: boolean;
} {
  const cycleSec = 5.4;
  const local = (((t - 12.2) % cycleSec) + cycleSec) % cycleSec;
  const p = local / cycleSec;

  let raise = 0;
  let emberGlow = 0.35;
  if (p < 0.25) {
    raise = smootherstep(p / 0.25);
    emberGlow = lerp(0.35, 0.75, raise);
  } else if (p < 0.46) {
    raise = 1;
    const puffU = (p - 0.25) / 0.21;
    emberGlow = 0.75 + 0.85 * Math.sin(puffU * Math.PI);
  } else if (p < 0.74) {
    raise = 1 - smootherstep((p - 0.46) / 0.28);
    emberGlow = lerp(0.7, 0.35, 1 - raise);
  } else {
    raise = 0;
    emberGlow = 0.35;
  }

  const smokeActive = p >= 0.34 && p <= 0.94;
  const smokePhase = smokeActive ? clamp01((p - 0.34) / 0.6) : 0;

  return { raise, emberGlow, smokePhase, smokeActive };
}

function makeConversationalGesture(
  t: number,
  phaseOffset: number,
  sideSign: 1 | -1,
  alwaysPoint = false
): TwinPoleArmGesture {
  const wave = Math.sin(t * 2.2 + phaseOffset);
  const wave2 = Math.cos(t * 1.45 + phaseOffset * 0.7);
  const lift = 0.5 + 0.5 * wave; // 0..1 expressive rise
  const pointActive = alwaysPoint || lift > 0.32;

  return {
    shoulderPitch: lerp(-0.28, -1.18, lift) + 0.08 * wave2,
    shoulderYaw: sideSign * (0.14 + 0.16 * wave2),
    shoulderRoll: sideSign * (0.16 + 0.12 * lift),
    elbowPitch: lerp(-0.55, -0.32, lift) + 0.12 * Math.sin(t * 3.1 + phaseOffset),
    wristPitch: 0.15 * Math.sin(t * 3.6 + phaseOffset),
    handMode: pointActive ? 'point' : 'open',
  };
}

function findSceneBeat(t: number): TwinPoleSceneBeat {
  for (let i = 0; i < TWIN_POLE_SCENES.length; i++) {
    const s = TWIN_POLE_SCENES[i];
    if (t >= s.startSeconds && t < s.endSeconds) {
      return s;
    }
  }
  return TWIN_POLE_SCENES[TWIN_POLE_SCENES.length - 1];
}

function evaluateHologramLifecycle(
  t: number,
  riseStart: number,
  riseDur: number,
  retractStart: number,
  retractDur: number,
  depth: number
): {
  visible: boolean;
  riseProgress: number;
  offsetY: number;
  hologramOpacity: number;
  hologramPulse: number;
} {
  const riseEnd = riseStart + riseDur;
  const retractEnd = retractStart + retractDur;

  if (t < riseStart - 0.15 || t >= retractEnd) {
    return {
      visible: false,
      riseProgress: 0,
      offsetY: -depth,
      hologramOpacity: 0,
      hologramPulse: 0,
    };
  }

  let riseProgress = 1;
  if (t < riseEnd) {
    riseProgress = easeOutCubic(clamp01((t - riseStart) / riseDur));
  } else if (t > retractStart) {
    riseProgress = 1 - easeInCubic(clamp01((t - retractStart) / retractDur));
  }

  const offsetY = riseProgress >= 0.999 ? 0 : -depth * (1 - riseProgress);
  const pulse = 0.5 + 0.5 * Math.sin((t - riseStart) * 5.2);
  const hologramOpacity = clamp01(riseProgress * 1.15) * (0.44 + 0.08 * pulse);

  return {
    visible: riseProgress > 0.005 || (t >= riseStart - 0.15 && t <= riseStart + 0.15),
    riseProgress,
    offsetY,
    hologramOpacity,
    hologramPulse: pulse,
  };
}

export function evaluateTwinPoleTimeline(timeSeconds: number): TwinPoleFrameState {
  const t = Math.max(
    0,
    Math.min(TWIN_POLE_DURATION_SECONDS, Number.isFinite(timeSeconds) ? timeSeconds : 0)
  );
  const scene = findSceneBeat(t);
  const camera = sampleCameraPose(t);

  const investorsVisible = t >= 20.5 && t <= 48.2;
  const cigar = evaluateCigarMotion(t);

  const northYaw = MAIN_BRIDGE.rotationY; // facing South (+along)
  const southYaw = MAIN_BRIDGE.rotationY + Math.PI; // facing North (-along)

  const briefcaseHoldGesture = (sideSign: 1 | -1): TwinPoleArmGesture => ({
    shoulderPitch: -0.05,
    shoulderYaw: 0,
    shoulderRoll: sideSign * 0.14,
    elbowPitch: -0.08,
    wristPitch: 0,
    handMode: 'rest',
  });

  // Exact 5.0m spacing across the bridge center: North at along = -2.5m, South at along = +2.5m
  const investors: TwinPoleInvestorState[] = [
    {
      id: 'north-investor-cigar',
      pole: 'north',
      suitStyle: 'charcoal-pinstripe',
      maskPatternSeed: 101,
      hasBriefcase: false,
      hasCigar: true,
      position: bridgeLocalToWorld(-2.5, -1.45, 0),
      yaw: northYaw,
      headYaw: 0.09 * Math.sin(t * 0.7),
      headPitch: 0.03 * cigar.raise,
      cigarRaise: cigar.raise,
      cigarEmberGlow: cigar.emberGlow,
      smokeCyclePhase: cigar.smokePhase,
      smokeActive: cigar.smokeActive,
      subtleBreathPhase: t * 1.4,
      leftGesture: makeConversationalGesture(t, 0.2, 1, true),
      rightGesture: {
        shoulderPitch: lerp(-0.18, -1.08, cigar.raise),
        shoulderYaw: lerp(0, -0.22, cigar.raise),
        shoulderRoll: lerp(-0.1, 0.24, cigar.raise),
        elbowPitch: lerp(-0.24, -1.62, cigar.raise),
        wristPitch: 0,
        handMode: 'open',
      },
    },
    {
      id: 'north-investor-briefcase',
      pole: 'north',
      suitStyle: 'midnight-navy',
      maskPatternSeed: 207,
      hasBriefcase: true,
      hasCigar: false,
      position: bridgeLocalToWorld(-2.5, 1.45, 0),
      yaw: northYaw,
      headYaw: -0.09 * Math.sin(t * 0.65 + 1.1),
      headPitch: -0.02 * Math.sin(t * 0.5),
      cigarRaise: 0,
      cigarEmberGlow: 0,
      smokeCyclePhase: 0,
      smokeActive: false,
      subtleBreathPhase: t * 1.3 + 0.9,
      leftGesture: makeConversationalGesture(t, 1.7, 1, true),
      rightGesture: briefcaseHoldGesture(-1),
    },
    {
      id: 'south-investor-briefcase',
      pole: 'south',
      suitStyle: 'obsidian-gold',
      maskPatternSeed: 313,
      hasBriefcase: true,
      hasCigar: false,
      position: bridgeLocalToWorld(2.5, -1.45, 0),
      yaw: southYaw,
      headYaw: -0.08 * Math.sin(t * 0.62 + 0.4),
      headPitch: 0.02 * Math.cos(t * 0.6),
      cigarRaise: 0,
      cigarEmberGlow: 0,
      smokeCyclePhase: 0,
      smokeActive: false,
      subtleBreathPhase: t * 1.35 + 2.1,
      leftGesture: makeConversationalGesture(t, 2.9, 1, true),
      rightGesture: briefcaseHoldGesture(-1),
    },
    {
      id: 'south-investor-partner',
      pole: 'south',
      suitStyle: 'camel-cashmere',
      maskPatternSeed: 419,
      hasBriefcase: false,
      hasCigar: false,
      position: bridgeLocalToWorld(2.5, 1.45, 0),
      yaw: southYaw,
      headYaw: 0.09 * Math.sin(t * 0.68 + 2.0),
      headPitch: -0.02 * Math.sin(t * 0.52),
      cigarRaise: 0,
      cigarEmberGlow: 0,
      smokeCyclePhase: 0,
      smokeActive: false,
      subtleBreathPhase: t * 1.28 + 3.0,
      leftGesture: makeConversationalGesture(t, 4.1, 1, true),
      rightGesture: makeConversationalGesture(t, 0.9, -1, false),
    },
  ];

  // 4 Armed Protection Guard Soldiers standing behind the investors (2 North, 2 South)
  const guards: TwinPoleGuardState[] = [
    {
      id: 'north-guard-left',
      pole: 'north',
      variant: 'patrol-ready',
      position: bridgeLocalToWorld(-4.85, -1.85, 0),
      yaw: northYaw,
      headYaw: 0.14 * Math.sin(t * 0.55 + 0.2),
      breathPhase: t * 1.3,
    },
    {
      id: 'north-guard-right',
      pole: 'north',
      variant: 'watch-post',
      position: bridgeLocalToWorld(-4.85, 1.85, 0),
      yaw: northYaw,
      headYaw: -0.14 * Math.sin(t * 0.52 + 1.4),
      breathPhase: t * 1.25 + 1.0,
    },
    {
      id: 'south-guard-left',
      pole: 'south',
      variant: 'watch-post',
      position: bridgeLocalToWorld(4.85, -1.85, 0),
      yaw: southYaw,
      headYaw: -0.14 * Math.sin(t * 0.58 + 2.1),
      breathPhase: t * 1.35 + 2.0,
    },
    {
      id: 'south-guard-right',
      pole: 'south',
      variant: 'patrol-ready',
      position: bridgeLocalToWorld(4.85, 1.85, 0),
      yaw: southYaw,
      headYaw: 0.14 * Math.sin(t * 0.54 + 3.0),
      breathPhase: t * 1.3 + 3.1,
    },
  ];

  // 4 luxury cars parked on bridge behind investors & protection guards
  const cars: TwinPoleCarState[] = [
    {
      id: 'north-luxury-sedan-1',
      pole: 'north',
      paintHex: '#111827',
      position: bridgeLocalToWorld(-8.2, -3.15, 0),
      yaw: northYaw,
    },
    {
      id: 'north-luxury-sedan-2',
      pole: 'north',
      paintHex: '#7f1d1d',
      position: bridgeLocalToWorld(-12.6, 3.25, 0),
      yaw: northYaw,
    },
    {
      id: 'south-luxury-sedan-1',
      pole: 'south',
      paintHex: '#1e293b',
      position: bridgeLocalToWorld(8.2, 3.15, 0),
      yaw: southYaw,
    },
    {
      id: 'south-luxury-sedan-2',
      pole: 'south',
      paintHex: '#d6d3d1',
      position: bridgeLocalToWorld(12.6, -3.25, 0),
      yaw: southYaw,
    },
  ];

  const smokePuffs: TwinPoleSmokePuffState[] = [0, 1, 2, 3, 4].map((idx) => {
    if (!investorsVisible || !cigar.smokeActive) {
      return {
        visible: false,
        offsetFromCigar: { x: 0, y: 0, z: 0 },
        scale: 0.01,
        opacity: 0,
      };
    }
    const localAge = clamp01((cigar.smokePhase - idx * 0.12) / 0.72);
    if (localAge <= 0 || localAge >= 1) {
      return {
        visible: false,
        offsetFromCigar: { x: 0, y: 0, z: 0 },
        scale: 0.01,
        opacity: 0,
      };
    }
    const swirl = Math.sin(localAge * Math.PI * 2 + idx * 1.3);
    const fadeIn = smoothstep(localAge / 0.2);
    const fadeOut = 1 - smoothstep((localAge - 0.35) / 0.65);
    return {
      visible: true,
      offsetFromCigar: {
        x: 0.08 * swirl + idx * 0.016,
        y: 0.04 + localAge * 0.85,
        z: 0.09 + localAge * 0.22 + 0.05 * Math.cos(localAge * 4 + idx),
      },
      scale: 0.055 + localAge * 0.19,
      opacity: 0.76 * fadeIn * fadeOut,
    };
  });

  // Holographic Blue Police Station rises 48.4->50.6, holds 50.6->53.3, sinks back & disappears 53.3->55.2
  const policeLife = evaluateHologramLifecycle(t, 48.4, 2.2, 53.3, 1.9, POLICE_RISE_DEPTH);

  // Holographic Blue House (LowPolyHouseElement) rises 55.4->57.5, holds 57.5->60.2, sinks back & disappears 60.2->62.0
  const houseLife = evaluateHologramLifecycle(t, 55.4, 2.1, 60.2, 1.8, HOUSE_RISE_DEPTH);

  const checkpointCar = evaluateEastCheckpointCar(t);

  return {
    timeSeconds: t,
    scene,
    camera,
    investorsVisible,
    investors,
    guards,
    cars,
    smokePuffs,
    policeStation: {
      visible: policeLife.visible,
      position: { x: POLICE_WORLD_X, y: POLICE_GROUND_Y, z: POLICE_WORLD_Z },
      yaw: 0,
      riseProgress: policeLife.riseProgress,
      offsetY: policeLife.offsetY,
      localAnimSeconds: Math.max(0, t - 48.4),
      beaconActive: policeLife.riseProgress > 0.7,
      hologramOpacity: policeLife.hologramOpacity,
      hologramPulse: policeLife.hologramPulse,
    },
    house: {
      visible: houseLife.visible,
      position: { x: HOUSE_WORLD_X, y: HOUSE_GROUND_Y, z: HOUSE_WORLD_Z },
      yaw: 0,
      riseProgress: houseLife.riseProgress,
      offsetY: houseLife.offsetY,
      localAnimSeconds: houseLife.riseProgress * 1.6,
      beaconActive: false,
      hologramOpacity: houseLife.hologramOpacity,
      hologramPulse: houseLife.hologramPulse,
    },
    checkpointCar,
  };
}
