import {
  BRIDGE_ZONES,
  getRiverCenterZ,
  getTerrainGroundHeight,
  offsetAlongBridge,
} from '../../../data/worldConfig';

export const TWIN_POLE_DURATION_SECONDS = 70.0;

export type TwinPoleSceneId =
  | 'aerial-poles'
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
const POLICE_WORLD_Z = -220;
const POLICE_GROUND_Y = getTerrainGroundHeight(POLICE_WORLD_X, POLICE_WORLD_Z);
const POLICE_RISE_DEPTH = 10.5;

const HOUSE_WORLD_X = -84;
const HOUSE_WORLD_Z = -220;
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
  mainUnderCenter: { x: MAIN_BRIDGE.centerX, y: -0.14, z: MAIN_BRIDGE.centerZ },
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
    id: 'bridge-approach',
    startSeconds: 8.0,
    endSeconds: 13.5,
    titleEn: 'Descent to Al-Marbat Central Bridge',
    titleAr: 'النزول إلى جسر المربط الرئيسي',
  },
  {
    id: 'investors-hold',
    startSeconds: 13.5,
    endSeconds: 18.5,
    titleEn: 'Masked Investors & Protection Guards (5s Hold)',
    titleAr: 'لقاء المستثمرين الأربعة وحرس الحماية',
  },
  {
    id: 'investors-reverse',
    startSeconds: 18.5,
    endSeconds: 24.5,
    titleEn: 'Ornate Masks, Gestures, Cigar & Motorcade',
    titleAr: 'الأقنعة المزخرفة والإشارات والسيجارة الكوبية',
  },
  {
    id: 'fly-to-police',
    startSeconds: 24.5,
    endSeconds: 28.0,
    titleEn: 'Flight to North Civic District',
    titleAr: 'الانتقال إلى موقع مركز الشرطة',
  },
  {
    id: 'police-rise-hold',
    startSeconds: 28.0,
    endSeconds: 36.2,
    titleEn: 'Holographic Police Station Rise & Retract',
    titleAr: 'مركز الشرطة الهولوغرامي — صعود ثم اختفاء',
  },
  {
    id: 'house-rise-hold',
    startSeconds: 36.2,
    endSeconds: 44.6,
    titleEn: 'Holographic Low-Poly House Rise & Retract',
    titleAr: 'المنزل الهولوغرامي المجاور — صعود ثم اختفاء',
  },
  {
    id: 'east-checkpoint-car',
    startSeconds: 44.6,
    endSeconds: 52.8,
    titleEn: 'Sedan Approach to East Bridge Checkpoint',
    titleAr: 'توجه السيارة نحو سيطرة الجسر الشرقي',
  },
  {
    id: 'river-under-bridges',
    startSeconds: 52.8,
    endSeconds: TWIN_POLE_DURATION_SECONDS,
    titleEn: 'Camera Detaches Under East, Main & West Bridges',
    titleAr: 'انفصال الكاميرا والمرور تحت الجسور الثلاثة',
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

const INVESTORS_HOLD_POS = bridgeLocalToWorld(1.8, -11.8, 4.15);
const INVESTORS_HOLD_TARGET = bridgeLocalToWorld(0.0, 0.0, 1.35);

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

function evaluateEastCheckpointCar(t: number): TwinPoleCheckpointCarState {
  const visible = t >= 43.8 && t <= 59.5;
  const startDist = 92.0;
  const endDist = 24.0;
  const driveStart = 44.6;
  const driveEnd = 51.6;
  const duration = driveEnd - driveStart;
  const rawU = clamp01((t - driveStart) / duration);
  // Smooth start from roundabout and balanced steady cruise into checkpoint deceleration
  const u = smoothstep(rawU);
  const distPastEnd = lerp(startDist, endDist, u);

  // Instantaneous derivative of smoothstep: 6*u*(1-u)
  const duDt = t >= driveStart && t <= driveEnd ? (6 * rawU * (1 - rawU)) / duration : 0;
  const speedMps = (startDist - endDist) * duDt;

  const roadPt = offsetAlongBridge(EAST_BRIDGE, 'south', distPastEnd, 2.35);
  const roadTopY = getTerrainGroundHeight(roadPt.x, roadPt.z) + 0.21;
  const travelDistance = startDist - distPastEnd;
  const wheelRadius = 0.34;

  return {
    visible,
    paintHex: '#cbd5e1',
    position: { x: roadPt.x, y: roadTopY, z: roadPt.z },
    yaw: EAST_BRIDGE.rotationY + Math.PI, // Facing North directly toward Eastern Bridge checkpoint
    wheelSpinRad: travelDistance / wheelRadius,
    speedMps,
  };
}

function getCheckpointChasePose(t: number): {
  pos: TwinPoleVec3;
  target: TwinPoleVec3;
  fov: number;
} {
  const car = evaluateEastCheckpointCar(t);
  const rightX = EAST_BRIDGE.axisZ;
  const rightZ = -EAST_BRIDGE.axisX;
  const southX = EAST_BRIDGE.axisX;
  const southZ = EAST_BRIDGE.axisZ;

  return {
    pos: {
      x: car.position.x + southX * 8.6 + rightX * 3.1,
      y: car.position.y + 2.65,
      z: car.position.z + southZ * 8.6 + rightZ * 3.1,
    },
    target: {
      x: car.position.x - southX * 10.5,
      y: car.position.y + 1.15,
      z: car.position.z - southZ * 10.5,
    },
    fov: 45,
  };
}

const EAST_CAR_ARRIVE = getCheckpointChasePose(45.8);
const EAST_CAR_DETACH = getCheckpointChasePose(50.8);

const CAMERA_KEYS: readonly CameraKeyframe[] = [
  // 8s stationary sky panorama handled cleanly before 8.0s; descent begins cleanly at 8.0s
  {
    t: 8.0,
    pos: { ...TWIN_POLE_LANDMARKS.openingSkyCenter },
    target: { x: 0, y: 0, z: 0 },
    fov: 55,
  },
  {
    t: 10.6,
    pos: { x: -45, y: 310, z: 185 },
    target: bridgeLocalToWorld(0, 0, 1.2),
    fov: 50,
  },
  {
    t: 12.2,
    pos: bridgeLocalToWorld(-2.4, -22.0, 16.5),
    target: bridgeLocalToWorld(0, 0, 1.3),
    fov: 50,
  },
  {
    t: 13.5,
    pos: { ...INVESTORS_HOLD_POS },
    target: { ...INVESTORS_HOLD_TARGET },
    fov: 50,
  },
  // Stationary 5.0s hold (13.5 -> 18.5) locked inside sampleCameraPose!
  {
    t: 18.5,
    pos: { ...INVESTORS_HOLD_POS },
    target: { ...INVESTORS_HOLD_TARGET },
    fov: 50,
  },
  // Orbit around investors, masks, guards & Cuban cigar
  {
    t: 21.4,
    pos: bridgeLocalToWorld(3.4, -6.2, 2.55),
    target: bridgeLocalToWorld(-0.8, 0.0, 1.25),
    fov: 41,
  },
  {
    t: 23.0,
    pos: bridgeLocalToWorld(4.2, 8.6, 2.95),
    target: bridgeLocalToWorld(-0.4, 0.0, 1.15),
    fov: 44,
  },
  {
    t: 24.5,
    pos: bridgeLocalToWorld(-5.0, 9.8, 3.65),
    target: bridgeLocalToWorld(1.2, 0.0, 1.12),
    fov: 46,
  },
  // Flight to Police Station plot
  {
    t: 26.3,
    pos: { x: -56, y: 42, z: -102 },
    target: { x: POLICE_WORLD_X, y: POLICE_GROUND_Y + 3.2, z: POLICE_WORLD_Z },
    fov: 45,
  },
  {
    t: 28.0,
    pos: { ...POLICE_CAM_POS },
    target: { ...POLICE_CAM_TARGET },
    fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
  },
  // Police hold (28.0 -> 33.6) & House move/hold (33.6 -> 42.0) handled cleanly in sampleCameraPose!
  {
    t: 42.0,
    pos: { ...HOUSE_CAM_POS },
    target: { ...HOUSE_CAM_TARGET },
    fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
  },
  // Flight over city to Eastern Bridge south approach road
  {
    t: 43.8,
    pos: { x: 185, y: 58, z: -45 },
    target: EAST_CAR_ARRIVE.target,
    fov: 47,
  },
  {
    t: 45.8,
    pos: EAST_CAR_ARRIVE.pos,
    target: EAST_CAR_ARRIVE.target,
    fov: EAST_CAR_ARRIVE.fov,
  },
  // Tracked car drive along road (45.8 -> 50.8) handled directly via getCheckpointChasePose!
  {
    t: 50.8,
    pos: EAST_CAR_DETACH.pos,
    target: EAST_CAR_DETACH.target,
    fov: EAST_CAR_DETACH.fov,
  },
  // Detach from car down to river East of Bridge 1 (bridge-east)
  {
    t: 52.8,
    pos: { x: 525, y: 1.65, z: getRiverCenterZ(525) + 14.5 },
    target: TWIN_POLE_LANDMARKS.eastUnderBay,
    fov: 50,
  },
  // Pass 1: UNDER East Bridge (south clear bay at z_local=+12.74, away from central pier)
  {
    t: 55.6,
    pos: { ...TWIN_POLE_LANDMARKS.eastUnderBay },
    target: { x: 420, y: 1.1, z: getRiverCenterZ(420) + 8 },
    fov: 52,
  },
  // Glide downriver East -> Main Central Bridge
  {
    t: 57.6,
    pos: { x: 345, y: 1.55, z: getRiverCenterZ(345) + 4 },
    target: { x: 225, y: 1.4, z: getRiverCenterZ(225) + 2 },
    fov: 50,
  },
  {
    t: 59.4,
    pos: { x: 155, y: 1.05, z: getRiverCenterZ(155) + 2 },
    target: { x: MAIN_BRIDGE.centerX, y: 0.15, z: MAIN_BRIDGE.centerZ },
    fov: 50,
  },
  // Pass 2: UNDER Main Central Bridge (center bay between ±25.52m piers)
  {
    t: 61.5,
    pos: { ...TWIN_POLE_LANDMARKS.mainUnderCenter },
    target: { x: -120, y: 0.45, z: getRiverCenterZ(-120) },
    fov: 52,
  },
  // Glide downriver Main -> West Harbor Steel-Arch Bridge
  {
    t: 63.6,
    pos: { x: -200, y: 1.75, z: getRiverCenterZ(-200) },
    target: { x: -340, y: 1.5, z: getRiverCenterZ(-340) },
    fov: 50,
  },
  {
    t: 65.2,
    pos: { x: -360, y: 1.5, z: getRiverCenterZ(-360) },
    target: { x: WEST_BRIDGE.centerX, y: 1.35, z: WEST_BRIDGE.centerZ },
    fov: 50,
  },
  // Pass 3: UNDER West Bridge
  {
    t: 67.2,
    pos: { ...TWIN_POLE_LANDMARKS.westUnderCenter },
    target: { x: -535, y: 2.1, z: getRiverCenterZ(-535) - 6 },
    fov: 52,
  },
  // Graceful finish gliding out over western river channel looking toward West Bridge & sunset horizon
  {
    t: TWIN_POLE_DURATION_SECONDS,
    pos: { x: -532, y: 2.9, z: getRiverCenterZ(-532) - 8 },
    target: { x: -455, y: 3.4, z: WEST_BRIDGE.centerZ },
    fov: 50,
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

  // 2. Exact 5.0s stationary investors + guards + luxury cars frame (13.5s -> 18.5s)
  if (clamped >= 13.5 && clamped <= 18.5) {
    return {
      position: { ...INVESTORS_HOLD_POS },
      target: { ...INVESTORS_HOLD_TARGET },
      fov: 50,
    };
  }

  // 3. Police Station semi-human stationary frame (28.0s -> 33.6s)
  if (clamped >= 28.0 && clamped <= 33.6) {
    return {
      position: { ...POLICE_CAM_POS },
      target: { ...POLICE_CAM_TARGET },
      fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
    };
  }

  // 4. Smooth glide from Police Station next door to House (33.6s -> 36.2s)
  if (clamped > 33.6 && clamped < 36.2) {
    const u = smootherstep((clamped - 33.6) / (36.2 - 33.6));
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

  // 5. House semi-human stationary frame (36.2s -> 42.0s)
  if (clamped >= 36.2 && clamped <= 42.0) {
    return {
      position: { ...HOUSE_CAM_POS },
      target: { ...HOUSE_CAM_TARGET },
      fov: POLICE_HOUSE_CAMERA_OFFSET.fov,
    };
  }

  // 6. Real-time rear-quarter chase tracking the car approaching Eastern Bridge checkpoint (45.8s -> 50.8s)
  if (clamped >= 45.8 && clamped <= 50.8) {
    const chase = getCheckpointChasePose(clamped);
    return {
      position: chase.pos,
      target: chase.target,
      fov: chase.fov,
    };
  }

  let segIdx = 0;
  for (let i = 0; i < CAMERA_KEYS.length - 1; i++) {
    if (clamped >= CAMERA_KEYS[i].t && clamped <= CAMERA_KEYS[i + 1].t) {
      segIdx = i;
      break;
    }
  }

  const k0 = CAMERA_KEYS[Math.max(0, segIdx - 1)];
  const k1 = CAMERA_KEYS[segIdx];
  const k2 = CAMERA_KEYS[Math.min(CAMERA_KEYS.length - 1, segIdx + 1)];
  const k3 = CAMERA_KEYS[Math.min(CAMERA_KEYS.length - 1, segIdx + 2)];

  const span = Math.max(0.0001, k2.t - k1.t);
  const u = smoothstep((clamped - k1.t) / span);
  const minFloorY = clamped >= 52.0 ? -0.22 : 2.35;

  return {
    position: {
      x: catmullRomScalar(k0.pos.x, k1.pos.x, k2.pos.x, k3.pos.x, u),
      y: Math.max(minFloorY, catmullRomScalar(k0.pos.y, k1.pos.y, k2.pos.y, k3.pos.y, u)),
      z: catmullRomScalar(k0.pos.z, k1.pos.z, k2.pos.z, k3.pos.z, u),
    },
    target: {
      x: catmullRomScalar(k0.target.x, k1.target.x, k2.target.x, k3.target.x, u),
      y: catmullRomScalar(k0.target.y, k1.target.y, k2.target.y, k3.target.y, u),
      z: catmullRomScalar(k0.target.z, k1.target.z, k2.target.z, k3.target.z, u),
    },
    fov: lerp(k1.fov, k2.fov, u),
  };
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

  const investorsVisible = t >= 8.2 && t <= 27.2;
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

  // Holographic Blue Police Station rises 28.0->30.3, holds 30.3->33.6, sinks back & disappears 33.6->35.8
  const policeLife = evaluateHologramLifecycle(t, 28.0, 2.3, 33.6, 2.2, POLICE_RISE_DEPTH);

  // Holographic Blue House (LowPolyHouseElement) rises 36.4->38.6, holds 38.6->42.0, sinks back & disappears 42.0->44.1
  const houseLife = evaluateHologramLifecycle(t, 36.4, 2.2, 42.0, 2.1, HOUSE_RISE_DEPTH);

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
      localAnimSeconds: Math.max(0, t - 28.0),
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
