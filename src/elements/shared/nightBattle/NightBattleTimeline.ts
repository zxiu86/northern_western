import { CameraPose, WorldPosition } from '../../../api/APIContract';
import {
  BRIDGE_ZONES,
  WORLD_DIMENSIONS,
  getRiverCenterZ,
  getTerrainGroundHeight,
  offsetAlongBridge,
} from '../../../data/worldConfig';
import { clamp01, EASINGS, lerp } from '../AnimationCore';

export const NIGHT_BATTLE_DURATION_SECONDS = 90;
export const TRACER_POOL_SIZE = 108;
export const IMPACT_SPARK_POOL_SIZE = 20;
export const EXPLOSION_POOL_SIZE = 6;

export type NightBattleSceneId =
  | '01-aerial-sky'
  | '02-right-tank-missile'
  | '03-howitzer-low-angle'
  | '04-bridge-clashes'
  | '05-stryker-target-hits'
  | '06-stryker-reload-resume'
  | '07-river-finale';

export interface NightBattleSceneSpec {
  id: NightBattleSceneId;
  titleEn: string;
  titleAr: string;
  startSec: number;
  endSec: number;
}

export const NIGHT_BATTLE_SCENES: readonly NightBattleSceneSpec[] = [
  {
    id: '01-aerial-sky',
    titleEn: 'Aerial Night Battlefield Opening',
    titleAr: 'افتتاحية المعركة الليلية من السماء',
    startSec: 0,
    endSec: 8.5,
  },
  {
    id: '02-right-tank-missile',
    titleEn: 'Right-Side Tank Approach & Missile Launch',
    titleAr: 'الاقتراب من الدبابة اليمنى وإطلاق الصاروخ',
    startSec: 8.5,
    endSec: 23.0,
  },
  {
    id: '03-howitzer-low-angle',
    titleEn: 'Low-Angle Howitzer Blast',
    titleAr: 'الهاوتزر من زاوية منخفضة جداً وإطلاق القذيفة',
    startSec: 23.0,
    endSec: 38.5,
  },
  {
    id: '04-bridge-clashes',
    titleEn: 'Main Bridge Clashes & Stryker Barrage',
    titleAr: 'اشتباكات الجسر الرئيسي وإطلاق نار السترايكر',
    startSec: 38.5,
    endSec: 47.0,
  },
  {
    id: '05-stryker-target-hits',
    titleEn: 'Stryker Rounds Slamming Target',
    titleAr: 'رصاص السترايكر يصيب الهدف',
    startSec: 47.0,
    endSec: 55.0,
  },
  {
    id: '06-stryker-reload-resume',
    titleEn: 'Pullback, Reload Pause & Resumed Fire',
    titleAr: 'تراجع الكاميرا والتلقيم واستئناف الضرب',
    startSec: 55.0,
    endSec: 72.5,
  },
  {
    id: '07-river-finale',
    titleEn: '200m Over-River Panorama Finale',
    titleAr: 'المشهد الختامي فوق النهر على بُعد 200 متر',
    startSec: 72.5,
    endSec: 90.0,
  },
];

export type NightVehicleKind = 'abrams' | 'abrams-missile' | 'dragoon' | 'howitzer';

export interface NightVehiclePoseState {
  id: string;
  kind: NightVehicleKind;
  faction: 'north' | 'south';
  visible: boolean;
  position: WorldPosition;
  yaw: number;
  pitch: number;
  roll: number;
  wheelRollRad: number;
  steerAngle: number;
  turretYaw: number;
  barrelElev: number;
  barrelRecoil: number;
  muzzleFlash: number;
  missileFired: boolean;
  shotTimestamps: number[];
}

export type NightInfantryStance = 'standing' | 'kneeling' | 'aiming' | 'firing';

export interface NightInfantryPoseState {
  id: string;
  faction: 'north' | 'south';
  visible: boolean;
  position: WorldPosition;
  yaw: number;
  stance: NightInfantryStance;
  stridePhase: number;
  aimPitch: number;
  kneelAmount: number;
  muzzleFlash: number;
}

export interface ThermalTracerState {
  active: boolean;
  kind: 'rifle' | 'autocannon' | 'tank-shell';
  start: WorldPosition;
  end: WorldPosition;
  progress: number;
  intensity: number;
  heat: number;
  colorType: 'orange' | 'red';
}

export interface ImpactSparkState {
  active: boolean;
  position: WorldPosition;
  age: number;
  strength: number;
  scale: number;
}

export interface ThermalProjectileState {
  active: boolean;
  position: WorldPosition;
  velocityDir: WorldPosition;
  trailProgress: number;
  heat: number;
}

export interface NightExplosionState {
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

export interface NightAtmosphereState {
  nightStrength: number;
  howitzerSmokeStrength: number;
  missileImpactSmokeStrength: number;
  strykerFiringActive: boolean;
  strykerReloading: boolean;
}

export interface NightBattleFrameState {
  timeSeconds: number;
  normalizedProgress: number;
  scene: NightBattleSceneSpec;
  camera: CameraPose;
  vehicles: NightVehiclePoseState[];
  infantry: NightInfantryPoseState[];
  tracers: ThermalTracerState[];
  impactSparks: ImpactSparkState[];
  tankMissile: ThermalProjectileState;
  artilleryShell: ThermalProjectileState;
  explosions: NightExplosionState[];
  atmosphere: NightAtmosphereState;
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

// ---------------------------------------------------------------------------
// Key World Coordinates (Main Central Bridge, North & South Banks)
// ---------------------------------------------------------------------------

const CENTER_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;

// Right-Side Hero Abrams Tank (+X East sector, North Bank) -> South-East Target Abrams
const HERO_TANK_START_2D = { x: 256, z: -158 };
const HERO_TANK_STOP_2D = { x: 232, z: -136 };
const SOUTH_RIGHT_TANK_2D = { x: 204, z: 204 };

const HERO_TANK_STOP_POS: WorldPosition = {
  x: HERO_TANK_STOP_2D.x,
  y: getTerrainGroundHeight(HERO_TANK_STOP_2D.x, HERO_TANK_STOP_2D.z),
  z: HERO_TANK_STOP_2D.z,
};

const SOUTH_RIGHT_TANK_POS: WorldPosition = {
  x: SOUTH_RIGHT_TANK_2D.x,
  y: getTerrainGroundHeight(SOUTH_RIGHT_TANK_2D.x, SOUTH_RIGHT_TANK_2D.z),
  z: SOUTH_RIGHT_TANK_2D.z,
};

// Hero M777 155mm Howitzer (North-West sector) -> South Enemy Target Sector
const HOWITZER_2D = { x: -195, z: -158 };
const HOWITZER_POS: WorldPosition = {
  x: HOWITZER_2D.x,
  y: getTerrainGroundHeight(HOWITZER_2D.x, HOWITZER_2D.z),
  z: HOWITZER_2D.z,
};
const HOWITZER_TARGET_2D = { x: 118, z: 192 };
const HOWITZER_TARGET_POS: WorldPosition = {
  x: HOWITZER_TARGET_2D.x,
  y: getTerrainGroundHeight(HOWITZER_TARGET_2D.x, HOWITZER_TARGET_2D.z) + 0.6,
  z: HOWITZER_TARGET_2D.z,
};
const HOWITZER_YAW = Math.atan2(
  HOWITZER_TARGET_POS.x - HOWITZER_POS.x,
  HOWITZER_TARGET_POS.z - HOWITZER_POS.z
);
const HOWITZER_ELEV_RAD = 0.72; // ~41.2 degrees steep upward angle

// Main Central Bridge Hero Stryker (North approach) & Target Armor (South approach)
const BRIDGE_STRYKER_2D = offsetAlongBridge(CENTER_BRIDGE, 'north', 36, -3.6);
const BRIDGE_STRYKER_POS: WorldPosition = {
  x: BRIDGE_STRYKER_2D.x,
  y: getTerrainGroundHeight(BRIDGE_STRYKER_2D.x, BRIDGE_STRYKER_2D.z),
  z: BRIDGE_STRYKER_2D.z,
};

const BRIDGE_TARGET_2D = offsetAlongBridge(CENTER_BRIDGE, 'south', 42, 3.4);
const BRIDGE_TARGET_POS: WorldPosition = {
  x: BRIDGE_TARGET_2D.x,
  y: getTerrainGroundHeight(BRIDGE_TARGET_2D.x, BRIDGE_TARGET_2D.z),
  z: BRIDGE_TARGET_2D.z,
};

const BRIDGE_STRYKER_YAW = Math.atan2(
  BRIDGE_TARGET_POS.x - BRIDGE_STRYKER_POS.x,
  BRIDGE_TARGET_POS.z - BRIDGE_STRYKER_POS.z
);

// Key Projectile Timestamps
export const HERO_TANK_MISSILE_FIRE_TIME = 16.5;
export const HERO_TANK_MISSILE_FLIGHT_SEC = 5.6;
export const HERO_TANK_MISSILE_IMPACT_TIME = HERO_TANK_MISSILE_FIRE_TIME + HERO_TANK_MISSILE_FLIGHT_SEC;

export const HOWITZER_FIRE_TIME = 34.0;
export const HOWITZER_SHELL_FLIGHT_SEC = 5.2;
export const HOWITZER_SHELL_IMPACT_TIME = HOWITZER_FIRE_TIME + HOWITZER_SHELL_FLIGHT_SEC;

// Main Bridge Hero Stryker Heavy Fire -> Reload Pause -> Resumed Heavy Fire
export const STRYKER_BURST1_START = 43.2;
export const STRYKER_BURST1_END = 61.6;
export const STRYKER_RELOAD_START = 61.6;
export const STRYKER_RELOAD_END = 67.4;
export const STRYKER_BURST2_START = 67.4;
export const STRYKER_BURST2_END = 89.6;

export function isStrykerFiringAt(t: number): boolean {
  return (
    (t >= STRYKER_BURST1_START && t <= STRYKER_BURST1_END) ||
    (t >= STRYKER_BURST2_START && t <= STRYKER_BURST2_END)
  );
}

export function isStrykerReloadingAt(t: number): boolean {
  return t > STRYKER_RELOAD_START && t < STRYKER_RELOAD_END;
}

// 200m Over-River Finale Camera Position (directly above river centerline looking west at Main Bridge)
const FINALE_CAM_X = CENTER_BRIDGE.centerX + 186;
const FINALE_CAM_Z = getRiverCenterZ(FINALE_CAM_X);
const FINALE_CAM_POS: WorldPosition = {
  x: FINALE_CAM_X,
  y: 66,
  z: FINALE_CAM_Z,
};
const FINALE_CAM_TARGET: WorldPosition = {
  x: CENTER_BRIDGE.centerX,
  y: 2.5,
  z: CENTER_BRIDGE.centerZ,
};

export function getNightBattleKeyLocations() {
  return {
    heroTankPos: HERO_TANK_STOP_POS,
    southRightTankPos: SOUTH_RIGHT_TANK_POS,
    howitzerPos: HOWITZER_POS,
    howitzerYaw: HOWITZER_YAW,
    howitzerTargetPos: HOWITZER_TARGET_POS,
    bridgeStrykerPos: BRIDGE_STRYKER_POS,
    bridgeStrykerYaw: BRIDGE_STRYKER_YAW,
    bridgeTargetPos: BRIDGE_TARGET_POS,
    bridgeCenter: {
      x: CENTER_BRIDGE.centerX,
      y: CENTER_BRIDGE.deckElevation,
      z: CENTER_BRIDGE.centerZ,
    },
    finaleCameraPos: FINALE_CAM_POS,
    finaleCameraTarget: FINALE_CAM_TARGET,
  };
}

// ---------------------------------------------------------------------------
// Vehicle Roster (North vs South Armored Units Across Battlefield)
// ---------------------------------------------------------------------------

interface StaticVehicleBlueprint {
  id: string;
  kind: NightVehicleKind;
  faction: 'north' | 'south';
  x: number;
  z: number;
  aimX: number;
  aimZ: number;
  cadenceSec: number;
  phaseOffset: number;
  barrelElev: number;
}

const SUPPORT_VEHICLES: StaticVehicleBlueprint[] = [
  // North Bank Vehicles
  {
    id: 'north-abrams-center',
    kind: 'abrams',
    faction: 'north',
    x: -92,
    z: -152,
    aimX: -120,
    aimZ: 200,
    cadenceSec: 4.4,
    phaseOffset: 1.1,
    barrelElev: 0.08,
  },
  {
    id: 'north-abrams-left',
    kind: 'abrams',
    faction: 'north',
    x: -315,
    z: -165,
    aimX: -300,
    aimZ: 195,
    cadenceSec: 4.9,
    phaseOffset: 2.6,
    barrelElev: 0.08,
  },
  {
    id: 'north-stryker-west',
    kind: 'dragoon',
    faction: 'north',
    x: -255,
    z: -138,
    aimX: -230,
    aimZ: 185,
    cadenceSec: 2.8,
    phaseOffset: 0.5,
    barrelElev: 0.06,
  },

  // South Bank Vehicles
  {
    id: 'south-abrams-right',
    kind: 'abrams',
    faction: 'south',
    x: SOUTH_RIGHT_TANK_2D.x,
    z: SOUTH_RIGHT_TANK_2D.z,
    aimX: HERO_TANK_STOP_2D.x,
    aimZ: HERO_TANK_STOP_2D.z,
    cadenceSec: 4.6,
    phaseOffset: 1.8,
    barrelElev: 0.08,
  },
  {
    id: 'south-abrams-center',
    kind: 'abrams',
    faction: 'south',
    x: -124,
    z: 204,
    aimX: -95,
    aimZ: -150,
    cadenceSec: 4.3,
    phaseOffset: 0.4,
    barrelElev: 0.08,
  },
  {
    id: 'south-abrams-left',
    kind: 'abrams',
    faction: 'south',
    x: -312,
    z: 192,
    aimX: -310,
    aimZ: -162,
    cadenceSec: 5.1,
    phaseOffset: 3.1,
    barrelElev: 0.08,
  },
  {
    id: 'south-stryker-east',
    kind: 'dragoon',
    faction: 'south',
    x: 150,
    z: 186,
    aimX: 210,
    aimZ: -140,
    cadenceSec: 2.9,
    phaseOffset: 1.3,
    barrelElev: 0.06,
  },
];

function buildStrykerShotTimestamps(): number[] {
  const shots: number[] = [];
  for (let s = STRYKER_BURST1_START; s <= STRYKER_BURST1_END; s += 0.34) {
    shots.push(Number(s.toFixed(2)));
  }
  for (let s = STRYKER_BURST2_START; s <= STRYKER_BURST2_END; s += 0.34) {
    shots.push(Number(s.toFixed(2)));
  }
  return shots;
}

const BRIDGE_STRYKER_SHOTS = buildStrykerShotTimestamps();

function buildPeriodicShots(start: number, end: number, cadence: number, offset: number): number[] {
  const shots: number[] = [];
  for (let s = start + offset; s <= end; s += cadence) {
    shots.push(Number(s.toFixed(2)));
  }
  return shots;
}

const SUPPORT_SHOT_TABLES = new Map<string, number[]>(
  SUPPORT_VEHICLES.map((v) => [
    v.id,
    buildPeriodicShots(1.0, v.id === 'south-abrams-right' ? 22.0 : 89.2, v.cadenceSec, v.phaseOffset),
  ])
);

const BRIDGE_TARGET_SHOTS = [
  ...buildPeriodicShots(40.2, 54.0, 2.2, 0.2),
  ...buildPeriodicShots(68.2, 89.2, 1.35, 0.1),
];

function evaluateHeroRightTank(t: number): NightVehiclePoseState {
  // Drives smoothly forward from (256, -158) to (232, -136) over t = 3.5 -> 13.8s, pauses, fires missile at 16.5s
  const moveU = EASINGS.easeInOutCubic(smoothstep(3.5, 13.8, t));
  const px = lerp(HERO_TANK_START_2D.x, HERO_TANK_STOP_2D.x, moveU);
  const pz = lerp(HERO_TANK_START_2D.z, HERO_TANK_STOP_2D.z, moveU);
  const py = getTerrainGroundHeight(px, pz);

  const hullYaw = Math.atan2(HERO_TANK_STOP_2D.x - HERO_TANK_START_2D.x, HERO_TANK_STOP_2D.z - HERO_TANK_START_2D.z);
  const targetYaw = Math.atan2(SOUTH_RIGHT_TANK_POS.x - px, SOUTH_RIGHT_TANK_POS.z - pz);
  const aimBlend = EASINGS.easeInOutSine(smoothstep(10.5, 15.2, t));
  const desiredTurretWorldYaw = lerpAngle(hullYaw, targetYaw, aimBlend);
  const turretYaw = desiredTurretWorldYaw - hullYaw;

  const missileAge = t - HERO_TANK_MISSILE_FIRE_TIME;
  const missileFlash = missileAge >= 0 && missileAge < 0.95 ? 1 - missileAge / 0.95 : 0;
  const cannonShotTime = 6.2;
  const cannonAge = t - cannonShotTime;
  const cannonFlash = cannonAge >= 0 && cannonAge < 0.35 ? 1 - cannonAge / 0.35 : 0;
  const pitchImpulse =
    (missileAge >= 0 && missileAge < 0.9 ? -Math.sin((missileAge / 0.9) * Math.PI) * 0.025 : 0) +
    (cannonAge >= 0 && cannonAge < 0.8 ? -Math.sin((cannonAge / 0.8) * Math.PI) * 0.035 : 0);

  return {
    id: 'north-abrams-right',
    kind: 'abrams-missile',
    faction: 'north',
    visible: true,
    position: { x: px, y: py, z: pz },
    yaw: hullYaw,
    pitch: pitchImpulse,
    roll: 0,
    wheelRollRad: moveU * 18.0,
    steerAngle: 0,
    turretYaw,
    barrelElev: lerp(0.05, 0.14, aimBlend),
    barrelRecoil: cannonAge >= 0 && cannonAge < 0.6 ? Math.sin((cannonAge / 0.6) * Math.PI) * 0.3 : 0,
    muzzleFlash: Math.max(missileFlash, cannonFlash),
    missileFired: t >= HERO_TANK_MISSILE_FIRE_TIME,
    shotTimestamps: [cannonShotTime, 27.5, 48.0, 63.0, 77.5, 84.5],
  };
}

function evaluateHowitzer(t: number): NightVehiclePoseState {
  const age = t - HOWITZER_FIRE_TIME;
  const isBlast = age >= 0 && age < 1.1;
  const recoil = isBlast ? Math.sin(clamp01(age / 0.65) * Math.PI) * 0.9 : 0;
  const flash = age >= 0 && age < 0.78 ? 1 - age / 0.78 : 0;

  return {
    id: 'north-howitzer-hero',
    kind: 'howitzer',
    faction: 'north',
    visible: true,
    position: { ...HOWITZER_POS },
    yaw: HOWITZER_YAW,
    pitch: isBlast ? -Math.sin(clamp01(age / 0.8) * Math.PI) * 0.06 : 0,
    roll: 0,
    wheelRollRad: 0,
    steerAngle: 0,
    turretYaw: 0,
    barrelElev: HOWITZER_ELEV_RAD,
    barrelRecoil: recoil,
    muzzleFlash: flash,
    missileFired: false,
    shotTimestamps: [HOWITZER_FIRE_TIME],
  };
}

function evaluateBridgeStryker(t: number): NightVehiclePoseState {
  const firing = isStrykerFiringAt(t);
  const reloading = isStrykerReloadingAt(t);

  // Rapid firing barrel recoil + reload elevation dip signal
  let reloadElevDip = 0;
  if (reloading) {
    const u = (t - STRYKER_RELOAD_START) / (STRYKER_RELOAD_END - STRYKER_RELOAD_START);
    reloadElevDip = -Math.sin(u * Math.PI) * 0.095;
  }

  let latestFlash = 0;
  let latestRecoil = 0;
  if (firing) {
    const cycle = ((t - STRYKER_BURST1_START) % 0.16 + 0.16) % 0.16;
    latestFlash = cycle < 0.085 ? 1 - cycle / 0.085 : 0;
    latestRecoil = cycle < 0.1 ? (1 - cycle / 0.1) * 0.22 : 0;
  }

  // Gentle aiming micro-sweep onto South target across Main Bridge
  const sweep = firing ? Math.sin(t * 1.9) * 0.032 : 0;

  return {
    id: 'north-stryker-bridge',
    kind: 'dragoon',
    faction: 'north',
    visible: true,
    position: { ...BRIDGE_STRYKER_POS },
    yaw: BRIDGE_STRYKER_YAW,
    pitch: firing ? -latestFlash * 0.014 : 0,
    roll: 0,
    wheelRollRad: 0,
    steerAngle: 0,
    turretYaw: sweep,
    barrelElev: 0.02 + reloadElevDip,
    barrelRecoil: latestRecoil,
    muzzleFlash: latestFlash,
    missileFired: false,
    shotTimestamps: BRIDGE_STRYKER_SHOTS,
  };
}

function evaluateBridgeTargetStryker(t: number): NightVehiclePoseState {
  const targetYaw = BRIDGE_STRYKER_YAW + Math.PI * 0.84;
  // Slightly shakes/rocks when Stryker bullets slam into its hull
  const underHeavyFire = isStrykerFiringAt(t) && t >= STRYKER_BURST1_START + 0.4;
  const hitJitter = underHeavyFire ? Math.sin(t * 31.0) * 0.015 : 0;

  let flash = 0;
  for (let i = 0; i < BRIDGE_TARGET_SHOTS.length; i++) {
    const age = t - BRIDGE_TARGET_SHOTS[i];
    if (age >= 0 && age < 0.28) {
      flash = Math.max(flash, 1 - age / 0.28);
    }
  }

  return {
    id: 'south-stryker-bridge-target',
    kind: 'dragoon',
    faction: 'south',
    visible: true,
    position: { ...BRIDGE_TARGET_POS },
    yaw: targetYaw,
    pitch: hitJitter,
    roll: underHeavyFire ? Math.cos(t * 27.0) * 0.018 : 0,
    wheelRollRad: 0,
    steerAngle: 0,
    turretYaw: 0.16,
    barrelElev: 0.04,
    barrelRecoil: flash * 0.18,
    muzzleFlash: flash,
    missileFired: false,
    shotTimestamps: BRIDGE_TARGET_SHOTS,
  };
}

function evaluateVehicles(t: number): NightVehiclePoseState[] {
  const vehicles: NightVehiclePoseState[] = [
    evaluateHeroRightTank(t),
    evaluateHowitzer(t),
    evaluateBridgeStryker(t),
    evaluateBridgeTargetStryker(t),
  ];

  for (let i = 0; i < SUPPORT_VEHICLES.length; i++) {
    const bp = SUPPORT_VEHICLES[i];
    const py = getTerrainGroundHeight(bp.x, bp.z);
    const hullYaw = Math.atan2(bp.aimX - bp.x, bp.aimZ - bp.z);
    const shots = SUPPORT_SHOT_TABLES.get(bp.id) ?? [];

    let flash = 0;
    let recoil = 0;
    for (let s = 0; s < shots.length; s++) {
      const age = t - shots[s];
      if (age >= 0 && age < 0.35) {
        flash = Math.max(flash, 1 - age / 0.35);
        recoil = Math.max(recoil, Math.sin((age / 0.35) * Math.PI) * 0.28);
      }
    }

    // Gentle forward/lateral battle repositioning for distant flank units
    const wiggle = Math.sin(t * 0.22 + i * 1.4) * 3.5;
    const vx = bp.x + wiggle * 0.6;
    const vz = bp.z;

    vehicles.push({
      id: bp.id,
      kind: bp.kind,
      faction: bp.faction,
      visible: true,
      position: { x: vx, y: getTerrainGroundHeight(vx, vz), z: vz },
      yaw: hullYaw + (bp.faction === 'north' ? 0.18 : -0.18),
      pitch: -flash * 0.025,
      roll: 0,
      wheelRollRad: t * 0.35,
      steerAngle: 0,
      turretYaw: -(bp.faction === 'north' ? 0.18 : -0.18) + Math.sin(t * 0.4 + i) * 0.06,
      barrelElev: bp.barrelElev,
      barrelRecoil: recoil,
      muzzleFlash: flash,
      missileFired: false,
      shotTimestamps: shots,
    });
    void py;
  }

  return vehicles;
}

// ---------------------------------------------------------------------------
// Exactly 20 Infantry Soldiers (10 North + 10 South) Distributed Both Sides
// ---------------------------------------------------------------------------

interface SoldierBlueprint {
  id: string;
  faction: 'north' | 'south';
  index: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
}

function buildTwentySoldiers(): SoldierBlueprint[] {
  const list: SoldierBlueprint[] = [];

  // 4 North Soldiers flanking Main Bridge North Approach + 6 North Soldiers spread across North Bank = 10 North
  const northBridgeFlank1 = offsetAlongBridge(CENTER_BRIDGE, 'north', 10, -10.5);
  const northBridgeFlank2 = offsetAlongBridge(CENTER_BRIDGE, 'north', 15, 9.5);
  const northBridgeFlank3 = offsetAlongBridge(CENTER_BRIDGE, 'north', 24, -12.0);
  const northBridgeFlank4 = offsetAlongBridge(CENTER_BRIDGE, 'north', 28, 10.2);

  const northSpots: Array<[number, number, number, number]> = [
    [northBridgeFlank1.x, northBridgeFlank1.z, BRIDGE_TARGET_POS.x, BRIDGE_TARGET_POS.z],
    [northBridgeFlank2.x, northBridgeFlank2.z, BRIDGE_TARGET_POS.x + 8, BRIDGE_TARGET_POS.z],
    [northBridgeFlank3.x, northBridgeFlank3.z, BRIDGE_TARGET_POS.x - 10, BRIDGE_TARGET_POS.z],
    [northBridgeFlank4.x, northBridgeFlank4.z, BRIDGE_TARGET_POS.x + 12, BRIDGE_TARGET_POS.z],
    [-145, -118, -140, 165],
    [-115, -124, -105, 168],
    [-240, -128, -235, 175],
    [135, -122, 145, 172],
    [195, -118, 198, 182],
    [255, -126, 215, 188],
  ];

  // 4 South Soldiers flanking Main Bridge South Approach + 6 South Soldiers spread across South Bank = 10 South
  const southBridgeFlank1 = offsetAlongBridge(CENTER_BRIDGE, 'south', 12, 10.4);
  const southBridgeFlank2 = offsetAlongBridge(CENTER_BRIDGE, 'south', 18, -9.8);
  const southBridgeFlank3 = offsetAlongBridge(CENTER_BRIDGE, 'south', 29, 11.2);
  const southBridgeFlank4 = offsetAlongBridge(CENTER_BRIDGE, 'south', 32, -10.6);

  const southSpots: Array<[number, number, number, number]> = [
    [southBridgeFlank1.x, southBridgeFlank1.z, BRIDGE_STRYKER_POS.x, BRIDGE_STRYKER_POS.z],
    [southBridgeFlank2.x, southBridgeFlank2.z, BRIDGE_STRYKER_POS.x - 8, BRIDGE_STRYKER_POS.z],
    [southBridgeFlank3.x, southBridgeFlank3.z, BRIDGE_STRYKER_POS.x + 10, BRIDGE_STRYKER_POS.z],
    [southBridgeFlank4.x, southBridgeFlank4.z, BRIDGE_STRYKER_POS.x - 12, BRIDGE_STRYKER_POS.z],
    [-142, 166, -145, -120],
    [-108, 170, -115, -124],
    [-238, 174, -240, -128],
    [142, 174, 135, -122],
    [196, 180, 195, -118],
    [224, 188, 250, -128],
  ];

  for (let i = 0; i < northSpots.length; i++) {
    const [x, z, tx, tz] = northSpots[i];
    list.push({
      id: `north-soldier-${i}`,
      faction: 'north',
      index: i,
      x,
      z,
      targetX: tx,
      targetZ: tz,
    });
  }

  for (let i = 0; i < southSpots.length; i++) {
    const [x, z, tx, tz] = southSpots[i];
    list.push({
      id: `south-soldier-${i}`,
      faction: 'south',
      index: i,
      x,
      z,
      targetX: tx,
      targetZ: tz,
    });
  }

  return list;
}

const TWENTY_SOLDIERS = buildTwentySoldiers();

function evaluateTwentyInfantry(t: number): NightInfantryPoseState[] {
  const results: NightInfantryPoseState[] = [];
  for (let i = 0; i < TWENTY_SOLDIERS.length; i++) {
    const bp = TWENTY_SOLDIERS[i];
    const phase = bp.index * 1.37 + (bp.faction === 'south' ? 2.4 : 0);
    const localCycle = ((t * 0.22 + phase) % 1 + 1) % 1;

    // Slight combat sidestepping around cover spot
    const sway = Math.sin(t * 0.65 + phase) * 1.1;
    const baseYaw = Math.atan2(bp.targetX - bp.x, bp.targetZ - bp.z);
    const rightX = Math.cos(baseYaw);
    const rightZ = -Math.sin(baseYaw);
    const px = bp.x + (localCycle < 0.22 ? rightX * sway : 0);
    const pz = bp.z + (localCycle < 0.22 ? rightZ * sway : 0);
    const py = getTerrainGroundHeight(px, pz);

    let stance: NightInfantryStance = 'aiming';
    let kneelAmount = bp.index % 2 === 1 ? 0.55 : 0;
    let stridePhase = 0;
    let aimPitch = 0.08;
    let muzzleFlash = 0;

    if (localCycle < 0.18) {
      stance = 'kneeling';
      kneelAmount = 0.65;
      aimPitch = 0.05;
    } else if (localCycle < 0.85) {
      stance = 'firing';
      aimPitch = 0.1;
      const fireBeat = ((t * 2.9 + phase * 1.9) % 1 + 1) % 1;
      muzzleFlash = fireBeat < 0.24 ? 1 - fireBeat / 0.24 : 0;
    } else {
      stance = 'aiming';
      aimPitch = 0.07;
      stridePhase = t * 4.0;
    }

    results.push({
      id: bp.id,
      faction: bp.faction,
      visible: true,
      position: { x: px, y: py, z: pz },
      yaw: baseYaw + Math.sin(t * 0.8 + phase) * 0.08,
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
// Hero Tank Missile & 155mm Howitzer Artillery Ballistics
// ---------------------------------------------------------------------------

function getHeroTankMissileOrigin(tankPose: NightVehiclePoseState): WorldPosition {
  const worldYaw = tankPose.yaw + tankPose.turretYaw;
  const fwdX = Math.sin(worldYaw);
  const fwdZ = Math.cos(worldYaw);
  const rightX = Math.cos(worldYaw);
  const rightZ = -Math.sin(worldYaw);
  // Roof ATGM missile pod mounted at local X = -0.82 -> world offset -right * 0.82
  return {
    x: tankPose.position.x + fwdX * 0.95 - rightX * 0.82,
    y: tankPose.position.y + 2.95,
    z: tankPose.position.z + fwdZ * 0.95 - rightZ * 0.82,
  };
}

function evaluateTankMissile(t: number, heroTankAtShot: NightVehiclePoseState): ThermalProjectileState {
  if (t < HERO_TANK_MISSILE_FIRE_TIME || t > HERO_TANK_MISSILE_IMPACT_TIME) {
    return {
      active: false,
      position: { ...HERO_TANK_STOP_POS },
      velocityDir: { x: 0, y: 0.4, z: 1 },
      trailProgress: 0,
      heat: 0,
    };
  }

  const rawU = clamp01((t - HERO_TANK_MISSILE_FIRE_TIME) / HERO_TANK_MISSILE_FLIGHT_SEC);
  // Smooth booster acceleration off the rail so missile stays clearly visible near turret right after ignition
  const u = rawU < 0.25 ? rawU * rawU * 2.2 : 0.1375 + ((rawU - 0.25) / 0.75) * 0.8625;
  const start = getHeroTankMissileOrigin(heroTankAtShot);
  const end: WorldPosition = {
    x: SOUTH_RIGHT_TANK_POS.x,
    y: SOUTH_RIGHT_TANK_POS.y + 1.8,
    z: SOUTH_RIGHT_TANK_POS.z,
  };
  const arc = 4 * 36 * u * (1 - u);

  const px = lerp(start.x, end.x, u);
  const pz = lerp(start.z, end.z, u);
  const py = lerp(start.y, end.y, u) + arc;

  const uNext = Math.min(1, u + 0.006);
  const arcNext = 4 * 34 * uNext * (1 - uNext);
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
    heat: 1.0,
  };
}

function getHowitzerMuzzleWorldPos(): WorldPosition {
  const pivotY = HOWITZER_POS.y + 1.48;
  const pivotFwd = 0.27;
  const barrelLen = 5.52;
  const forwardReach = pivotFwd + Math.cos(HOWITZER_ELEV_RAD) * barrelLen;
  const muzzleY = pivotY + Math.sin(HOWITZER_ELEV_RAD) * barrelLen;
  return {
    x: HOWITZER_POS.x + Math.sin(HOWITZER_YAW) * forwardReach,
    y: muzzleY,
    z: HOWITZER_POS.z + Math.cos(HOWITZER_YAW) * forwardReach,
  };
}

function evaluateHowitzerShell(t: number): ThermalProjectileState {
  if (t < HOWITZER_FIRE_TIME || t > HOWITZER_SHELL_IMPACT_TIME) {
    return {
      active: false,
      position: { ...HOWITZER_POS },
      velocityDir: { x: 0, y: 1, z: 0 },
      trailProgress: 0,
      heat: 0,
    };
  }

  const rawU = clamp01((t - HOWITZER_FIRE_TIME) / HOWITZER_SHELL_FLIGHT_SEC);
  // Rapid exit from muzzle brake while staying readable during the first second of climb
  const u = rawU < 0.22 ? rawU * 0.65 : 0.143 + ((rawU - 0.22) / 0.78) * 0.857;
  const start = getHowitzerMuzzleWorldPos();
  const end = HOWITZER_TARGET_POS;
  const apexHeight = 68;
  const arc = 4 * apexHeight * u * (1 - u);

  const px = lerp(start.x, end.x, u);
  const pz = lerp(start.z, end.z, u);
  const py = lerp(start.y, end.y, u) + arc;

  const uNext = Math.min(1, u + 0.006);
  const arcNext = 4 * apexHeight * uNext * (1 - uNext);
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
    heat: Math.max(0.75, 1.0 - u * 0.2),
  };
}

function evaluateExplosion(
  t: number,
  triggerTime: number,
  center: WorldPosition,
  scaleMultiplier = 1
): NightExplosionState {
  const age = t - triggerTime;
  if (age < 0 || age > 14) {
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
  const fireballGrow = EASINGS.easeOutCubic(clamp01(age / 1.2));
  const fireballFade = age < 3.0 ? Math.pow(1 - clamp01((age - 0.35) / 2.65), 1.4) : 0;
  const shockU = clamp01(age / 1.0);
  const smokeBuild = smoothstep(0.08, 1.4, age);
  const smokeFade = 1 - smoothstep(6.0, 13.5, age);

  return {
    active: true,
    center,
    age,
    flashStrength,
    fireballScale: (1.1 + fireballGrow * 6.8) * scaleMultiplier,
    fireballOpacity: fireballFade * 0.96,
    shockwaveScale: (1.0 + EASINGS.easeOutCubic(shockU) * 16.0) * scaleMultiplier,
    shockwaveOpacity: (1 - shockU) * 0.72,
    smokeIntensity: smokeBuild * smokeFade,
    debrisProgress: clamp01(age / 2.3),
  };
}

// ---------------------------------------------------------------------------
// Superheated Thermal Tracers, Stryker Autocannon Stream & Target Hit Sparks
// ---------------------------------------------------------------------------

interface TracerScheduleSpec {
  startTime: number;
  duration: number;
  kind: 'rifle' | 'autocannon' | 'tank-shell';
  from: WorldPosition;
  to: WorldPosition;
  colorType: 'orange' | 'red';
  spawnsImpact: boolean;
}

function getStrykerMuzzleWorldPos(): WorldPosition {
  // Stryker Dragoon turret (y=2.02, z=0.06) + gunPivot (x=-0.14, y=0.44, z=0.22) + barrel muzzle (z=2.42)
  const fwdX = Math.sin(BRIDGE_STRYKER_YAW);
  const fwdZ = Math.cos(BRIDGE_STRYKER_YAW);
  const rightX = Math.cos(BRIDGE_STRYKER_YAW);
  const rightZ = -Math.sin(BRIDGE_STRYKER_YAW);
  return {
    x: BRIDGE_STRYKER_POS.x + fwdX * 2.7 + rightX * 0.14,
    y: BRIDGE_STRYKER_POS.y + 2.48,
    z: BRIDGE_STRYKER_POS.z + fwdZ * 2.7 + rightZ * 0.14,
  };
}

function buildTracerSchedule(): TracerScheduleSpec[] {
  const specs: TracerScheduleSpec[] = [];
  const jitter = (s: number, amp: number) => (hash01(s) - 0.5) * amp;

  // 1. Hero Main-Bridge Stryker Dragoon Heavy 30mm Autocannon Bursts
  //    Burst 1: 43.2s -> 61.6s | RELOAD PAUSE: 61.6s -> 67.4s (ZERO Stryker rounds!) | Burst 2: 67.4s -> 75.6s
  const strykerMuzzle = getStrykerMuzzleWorldPos();
  const addStrykerBurst = (startSec: number, endSec: number, seedBase: number) => {
    let idx = 0;
    for (let fireT = startSec; fireT <= endSec; fireT += 0.12) {
      idx++;
      specs.push({
        startTime: Number(fireT.toFixed(3)),
        duration: 0.56,
        kind: 'autocannon',
        from: {
          x: strykerMuzzle.x + jitter(seedBase + idx * 1.3, 0.16),
          y: strykerMuzzle.y + jitter(seedBase + idx * 1.9, 0.14),
          z: strykerMuzzle.z + jitter(seedBase + idx * 2.7, 0.16),
        },
        to: {
          x: BRIDGE_TARGET_POS.x + jitter(seedBase + idx * 3.7, 2.5),
          y: BRIDGE_TARGET_POS.y + 1.0 + hash01(seedBase + idx * 4.3) * 1.45,
          z: BRIDGE_TARGET_POS.z + jitter(seedBase + idx * 5.1, 2.0),
        },
        colorType: 'orange',
        spawnsImpact: true,
      });
    }
  };
  addStrykerBurst(STRYKER_BURST1_START, STRYKER_BURST1_END, 100);
  addStrykerBurst(STRYKER_BURST2_START, STRYKER_BURST2_END, 900);

  // 2. Main Bridge South Target Return Fire (before Stryker overwhelms it)
  for (let i = 0; i < BRIDGE_TARGET_SHOTS.length; i++) {
    const fireT = BRIDGE_TARGET_SHOTS[i];
    specs.push({
      startTime: fireT,
      duration: 0.58,
      kind: 'autocannon',
      from: {
        x: BRIDGE_TARGET_POS.x,
        y: BRIDGE_TARGET_POS.y + 2.45,
        z: BRIDGE_TARGET_POS.z,
      },
      to: {
        x: BRIDGE_STRYKER_POS.x + jitter(i * 4.1 + 50, 9.0),
        y: BRIDGE_STRYKER_POS.y + 2.2 + hash01(i * 6.3) * 2.2,
        z: BRIDGE_STRYKER_POS.z + jitter(i * 7.9 + 50, 6.0),
      },
      colorType: 'red',
      spawnsImpact: false,
    });
  }

  // 3. Long-Range Armor Tank / Vehicle Duel Rounds Across North & South (0s -> 75.5s)
  for (let vIdx = 0; vIdx < SUPPORT_VEHICLES.length; vIdx++) {
    const v = SUPPORT_VEHICLES[vIdx];
    const shots = SUPPORT_SHOT_TABLES.get(v.id) ?? [];
    for (let s = 0; s < shots.length; s++) {
      const fireT = shots[s];
      specs.push({
        startTime: fireT,
        duration: v.kind === 'abrams' ? 0.92 : 0.72,
        kind: v.kind === 'abrams' ? 'tank-shell' : 'autocannon',
        from: {
          x: v.x,
          y: getTerrainGroundHeight(v.x, v.z) + 2.35,
          z: v.z,
        },
        to: {
          x: v.aimX + jitter(vIdx * 31 + s * 7.1, 14),
          y: getTerrainGroundHeight(v.aimX, v.aimZ) + 1.8 + hash01(vIdx * 19 + s) * 3.8,
          z: v.aimZ + jitter(vIdx * 43 + s * 5.7, 14),
        },
        colorType: v.faction === 'north' ? 'orange' : 'red',
        spawnsImpact: v.kind === 'abrams',
      });
    }
  }

  // Hero Right-Side Tank Cannon Shots (other than the big missile at 16.5s)
  for (const cannonT of [2.4, 6.2, 27.5, 48.0, 63.0, 77.5, 84.5]) {
    specs.push({
      startTime: cannonT,
      duration: 0.9,
      kind: 'tank-shell',
      from: {
        x: HERO_TANK_STOP_POS.x,
        y: HERO_TANK_STOP_POS.y + 2.25,
        z: HERO_TANK_STOP_POS.z,
      },
      to: {
        x: SOUTH_RIGHT_TANK_POS.x + jitter(cannonT * 3.1, 12),
        y: SOUTH_RIGHT_TANK_POS.y + 1.8,
        z: SOUTH_RIGHT_TANK_POS.z + jitter(cannonT * 4.7, 10),
      },
      colorType: 'orange',
      spawnsImpact: true,
    });
  }

  // 4. All 20 Infantry Soldiers (10 North + 10 South) Exchanging Glowing Thermal Rifle Fire (0s -> 89.2s)
  for (let i = 0; i < TWENTY_SOLDIERS.length; i++) {
    const s = TWENTY_SOLDIERS[i];
    const startOffset = hash01(i * 5.3 + 2.1) * 0.9;
    for (let fireT = 0.25 + startOffset; fireT <= 89.2; fireT += 0.92 + (i % 3) * 0.14) {
      specs.push({
        startTime: Number(fireT.toFixed(2)),
        duration: 0.64,
        kind: 'rifle',
        from: {
          x: s.x,
          y: getTerrainGroundHeight(s.x, s.z) + 1.38,
          z: s.z,
        },
        to: {
          x: s.targetX + jitter(i * 11.3 + fireT, 10),
          y: getTerrainGroundHeight(s.targetX, s.targetZ) + 1.6 + hash01(i * 7.7 + fireT) * 2.5,
          z: s.targetZ + jitter(i * 13.7 + fireT, 10),
        },
        colorType: s.faction === 'north' ? 'orange' : 'red',
        spawnsImpact: false,
      });
    }
  }

  return specs.sort((a, b) => a.startTime - b.startTime);
}

const TRACER_SCHEDULE = buildTracerSchedule();

function evaluateTracersAndImpacts(t: number): {
  tracers: ThermalTracerState[];
  impactSparks: ImpactSparkState[];
} {
  const tracers: ThermalTracerState[] = [];
  const impactSparks: ImpactSparkState[] = [];

  for (let i = 0; i < TRACER_SCHEDULE.length; i++) {
    const sp = TRACER_SCHEDULE[i];
    if (sp.startTime > t) break;
    const age = t - sp.startTime;

    if (age >= 0 && age <= sp.duration && tracers.length < TRACER_POOL_SIZE) {
      const progress = clamp01(age / sp.duration);
      // Launch peak heat at ignition + incandescent flight warmth
      const launchPeak = progress < 0.16 ? 1.0 : 0.88 - progress * 0.12;
      const edgeFade = Math.min(1, progress / 0.05) * Math.min(1, (1 - progress) / 0.08);
      tracers.push({
        active: true,
        kind: sp.kind,
        start: sp.from,
        end: sp.to,
        progress,
        intensity: edgeFade,
        heat: launchPeak,
        colorType: sp.colorType,
      });
    }

    const impactAge = age - sp.duration;
    if (
      sp.spawnsImpact &&
      impactAge >= 0 &&
      impactAge <= 0.42 &&
      impactSparks.length < IMPACT_SPARK_POOL_SIZE
    ) {
      const strength = Math.pow(1 - impactAge / 0.42, 1.35);
      impactSparks.push({
        active: true,
        position: sp.to,
        age: impactAge,
        strength,
        scale: sp.kind === 'tank-shell' ? 2.6 : 1.45,
      });
    }
  }

  while (tracers.length < TRACER_POOL_SIZE) {
    tracers.push({
      active: false,
      kind: 'rifle',
      start: { x: 0, y: 0, z: 0 },
      end: { x: 0, y: 0, z: 1 },
      progress: 0,
      intensity: 0,
      heat: 0,
      colorType: 'orange',
    });
  }

  while (impactSparks.length < IMPACT_SPARK_POOL_SIZE) {
    impactSparks.push({
      active: false,
      position: { x: 0, y: 0, z: 0 },
      age: 0,
      strength: 0,
      scale: 1,
    });
  }

  return { tracers, impactSparks };
}

// ---------------------------------------------------------------------------
// Smooth Continuous Camera Choreography (No Harsh Cuts — Seamless Glides)
// ---------------------------------------------------------------------------

interface CameraKeyframe {
  t: number;
  pos: WorldPosition;
  target: WorldPosition;
  fov: number;
}

function buildCameraKeyframes(): CameraKeyframe[] {
  const hYaw = HOWITZER_YAW;
  const hRightX = Math.cos(hYaw);
  const hRightZ = -Math.sin(hYaw);
  const hFwdX = Math.sin(hYaw);
  const hFwdZ = Math.cos(hYaw);

  const bFwdX = Math.sin(BRIDGE_STRYKER_YAW);
  const bFwdZ = Math.cos(BRIDGE_STRYKER_YAW);
  const bRightX = Math.cos(BRIDGE_STRYKER_YAW);
  const bRightZ = -Math.sin(BRIDGE_STRYKER_YAW);

  const heroTankLaunchPos = HERO_TANK_STOP_POS;
  const heroYaw = Math.atan2(
    SOUTH_RIGHT_TANK_POS.x - heroTankLaunchPos.x,
    SOUTH_RIGHT_TANK_POS.z - heroTankLaunchPos.z
  );
  const heroFwdX = Math.sin(heroYaw);
  const heroFwdZ = Math.cos(heroYaw);
  const heroRightX = Math.cos(heroYaw);
  const heroRightZ = -Math.sin(heroYaw);

  return [
    // 01. High Aerial Sky Opening (0s -> 8.5s) looking across North & South night combat
    {
      t: 0.0,
      pos: { x: 25, y: 122, z: 220 },
      target: { x: 0, y: 4, z: getRiverCenterZ(0) - 10 },
      fov: 46,
    },
    {
      t: 7.5,
      pos: { x: 145, y: 78, z: 65 },
      target: { x: 135, y: 3, z: -60 },
      fov: 44,
    },

    // 02. Smoothly descend & approach the Right-Side Abrams Tank (+X) -> Missile Launch at 16.5s
    //     Camera frames the full Abrams + roof missile pod on the -heroRight (pod-facing) 3/4 front side
    {
      t: 13.5,
      pos: {
        x: heroTankLaunchPos.x + heroFwdX * 10.6 - heroRightX * 10.2,
        y: heroTankLaunchPos.y + 4.2,
        z: heroTankLaunchPos.z + heroFwdZ * 10.6 - heroRightZ * 10.2,
      },
      target: {
        x: heroTankLaunchPos.x + heroFwdX * 1.4,
        y: heroTankLaunchPos.y + 2.45,
        z: heroTankLaunchPos.z + heroFwdZ * 1.4,
      },
      fov: 42,
    },
    {
      t: 16.5,
      pos: {
        x: heroTankLaunchPos.x + heroFwdX * 9.8 - heroRightX * 9.4,
        y: heroTankLaunchPos.y + 3.7,
        z: heroTankLaunchPos.z + heroFwdZ * 9.8 - heroRightZ * 9.4,
      },
      target: {
        x: heroTankLaunchPos.x + heroFwdX * 2.0,
        y: heroTankLaunchPos.y + 2.85,
        z: heroTankLaunchPos.z + heroFwdZ * 2.0,
      },
      fov: 42,
    },
    // Hold tank + climbing realistic missile together in crisp medium-close frame right after ignition (16.5s -> 17.8s)
    {
      t: 17.8,
      pos: {
        x: heroTankLaunchPos.x + heroFwdX * 8.6 - heroRightX * 10.4,
        y: heroTankLaunchPos.y + 4.1,
        z: heroTankLaunchPos.z + heroFwdZ * 8.6 - heroRightZ * 10.4,
      },
      target: {
        x: heroTankLaunchPos.x + heroFwdX * 6.5,
        y: heroTankLaunchPos.y + 5.2,
        z: heroTankLaunchPos.z + heroFwdZ * 6.5,
      },
      fov: 43,
    },
    // Follow missile climbing arc slightly before rising smoothly into the sky
    {
      t: 20.4,
      pos: {
        x: heroTankLaunchPos.x + heroFwdX * 4.5 - heroRightX * 14.0,
        y: heroTankLaunchPos.y + 8.5,
        z: heroTankLaunchPos.z + heroFwdZ * 4.5 - heroRightZ * 14.0,
      },
      target: {
        x: lerp(heroTankLaunchPos.x, SOUTH_RIGHT_TANK_POS.x, 0.44),
        y: 26,
        z: lerp(heroTankLaunchPos.z, SOUTH_RIGHT_TANK_POS.z, 0.44),
      },
      fov: 45,
    },

    // 03. Smoothly climb high into night sky -> swoop down to VERY LOW ground-hugging upward angle at Howitzer!
    {
      t: 23.6,
      pos: { x: 135, y: 48, z: -98 },
      target: { x: 30, y: 5, z: -5 },
      fov: 45,
    },
    {
      t: 26.6,
      pos: { x: 25, y: 64, z: -84 },
      target: { x: -45, y: 5, z: -40 },
      fov: 45,
    },
    {
      t: 29.6,
      pos: { x: -95, y: 50, z: -96 },
      target: { x: -145, y: 4, z: -115 },
      fov: 45,
    },
    {
      t: 32.5,
      pos: {
        x: HOWITZER_POS.x + hRightX * 8.4 - hFwdX * 1.4,
        y: HOWITZER_POS.y + 0.62,
        z: HOWITZER_POS.z + hRightZ * 8.4 - hFwdZ * 1.4,
      },
      target: {
        x: HOWITZER_POS.x + hFwdX * 3.2,
        y: HOWITZER_POS.y + 4.45,
        z: HOWITZER_POS.z + hFwdZ * 3.2,
      },
      fov: 49,
    },
    // Hold very low ground-hugging angle right through the sudden 34.0s blast & glowing 155mm shell launch
    {
      t: 36.2,
      pos: {
        x: HOWITZER_POS.x + hRightX * 8.8 - hFwdX * 1.1,
        y: HOWITZER_POS.y + 0.60,
        z: HOWITZER_POS.z + hRightZ * 8.8 - hFwdZ * 1.1,
      },
      target: {
        x: HOWITZER_POS.x + hFwdX * 4.2,
        y: HOWITZER_POS.y + 5.2,
        z: HOWITZER_POS.z + hFwdZ * 4.2,
      },
      fov: 50,
    },

    // 04. Smoothly lift and return to Main Central Bridge clashes (38.5s -> 47.0s)
    {
      t: 40.2,
      pos: { x: -48, y: 34, z: -52 },
      target: { x: CENTER_BRIDGE.centerX, y: 2.5, z: CENTER_BRIDGE.centerZ + 12 },
      fov: 44,
    },
    {
      t: 45.8,
      pos: {
        x: CENTER_BRIDGE.centerX + bRightX * 22 - bFwdX * 8,
        y: 12.5,
        z: CENTER_BRIDGE.centerZ + bRightZ * 22 - bFwdZ * 8,
      },
      target: {
        x: lerp(BRIDGE_STRYKER_POS.x, BRIDGE_TARGET_POS.x, 0.55),
        y: 2.4,
        z: lerp(BRIDGE_STRYKER_POS.z, BRIDGE_TARGET_POS.z, 0.55),
      },
      fov: 42,
    },

    // 05. Camera moves to Target end of Main Bridge -> films Stryker bullets slamming target (47.0s -> 55.0s)
    {
      t: 49.0,
      pos: {
        x: BRIDGE_TARGET_POS.x + bRightX * 6.8 + bFwdX * 7.5,
        y: BRIDGE_TARGET_POS.y + 2.8,
        z: BRIDGE_TARGET_POS.z + bRightZ * 6.8 + bFwdZ * 7.5,
      },
      target: {
        x: BRIDGE_TARGET_POS.x - bFwdX * 3.5,
        y: BRIDGE_TARGET_POS.y + 1.8,
        z: BRIDGE_TARGET_POS.z - bFwdZ * 3.5,
      },
      fov: 38,
    },
    {
      t: 53.8,
      pos: {
        x: BRIDGE_TARGET_POS.x - bRightX * 6.4 + bFwdX * 6.2,
        y: BRIDGE_TARGET_POS.y + 3.1,
        z: BRIDGE_TARGET_POS.z - bRightZ * 6.4 + bFwdZ * 6.2,
      },
      target: {
        x: BRIDGE_TARGET_POS.x - bFwdX * 5.0,
        y: BRIDGE_TARGET_POS.y + 1.85,
        z: BRIDGE_TARGET_POS.z - bFwdZ * 5.0,
      },
      fov: 39,
    },

    // 06. Pull back smoothly along Main Bridge to Stryker itself firing -> Reload Pause -> Resumed Firing!
    {
      t: 56.6,
      pos: {
        x: CENTER_BRIDGE.centerX - bRightX * 12.5,
        y: 11.2,
        z: CENTER_BRIDGE.centerZ - bRightZ * 12.5,
      },
      target: {
        x: lerp(BRIDGE_TARGET_POS.x, BRIDGE_STRYKER_POS.x, 0.6),
        y: 3.2,
        z: lerp(BRIDGE_TARGET_POS.z, BRIDGE_STRYKER_POS.z, 0.6),
      },
      fov: 41,
    },
    {
      t: 59.4,
      pos: {
        x: BRIDGE_STRYKER_POS.x - bFwdX * 9.5 + bRightX * 5.4,
        y: BRIDGE_STRYKER_POS.y + 4.1,
        z: BRIDGE_STRYKER_POS.z - bFwdZ * 9.5 + bRightZ * 5.4,
      },
      target: {
        x: BRIDGE_STRYKER_POS.x + bFwdX * 14.0,
        y: BRIDGE_STRYKER_POS.y + 2.3,
        z: BRIDGE_STRYKER_POS.z + bFwdZ * 14.0,
      },
      fov: 40,
    },
    // Holds behind/beside Stryker during end of Burst 1 (61.6s) and Reload Pause (61.6s -> 67.4s)
    {
      t: 65.5,
      pos: {
        x: BRIDGE_STRYKER_POS.x - bFwdX * 7.8 - bRightX * 5.0,
        y: BRIDGE_STRYKER_POS.y + 3.5,
        z: BRIDGE_STRYKER_POS.z - bFwdZ * 7.8 - bRightZ * 5.0,
      },
      target: {
        x: BRIDGE_STRYKER_POS.x + bFwdX * 10.5,
        y: BRIDGE_STRYKER_POS.y + 2.35,
        z: BRIDGE_STRYKER_POS.z + bFwdZ * 10.5,
      },
      fov: 39,
    },
    // Stryker resumes firing heavily at 67.4s -> hold behind/beside Stryker until 71.2s
    {
      t: 71.2,
      pos: {
        x: BRIDGE_STRYKER_POS.x - bFwdX * 10.4 - bRightX * 5.8,
        y: BRIDGE_STRYKER_POS.y + 4.3,
        z: BRIDGE_STRYKER_POS.z - bFwdZ * 10.4 - bRightZ * 5.8,
      },
      target: {
        x: BRIDGE_STRYKER_POS.x + bFwdX * 18.0,
        y: BRIDGE_STRYKER_POS.y + 2.2,
        z: BRIDGE_STRYKER_POS.z + bFwdZ * 18.0,
      },
      fov: 42,
    },

    // 07. Smooth pullback to 200m directly above the river -> stationary finale showing Main Bridge centered + North & South cities + bullets & explosions
    {
      t: 74.6,
      pos: {
        x: lerp(BRIDGE_STRYKER_POS.x, FINALE_CAM_POS.x, 0.34),
        y: 26,
        z: getRiverCenterZ(lerp(BRIDGE_STRYKER_POS.x, FINALE_CAM_POS.x, 0.34)) - 12,
      },
      target: {
        x: CENTER_BRIDGE.centerX,
        y: 2.5,
        z: CENTER_BRIDGE.centerZ + 4,
      },
      fov: 45,
    },
    {
      t: 77.8,
      pos: {
        x: lerp(BRIDGE_STRYKER_POS.x, FINALE_CAM_POS.x, 0.72),
        y: 49,
        z: getRiverCenterZ(lerp(BRIDGE_STRYKER_POS.x, FINALE_CAM_POS.x, 0.72)),
      },
      target: { ...FINALE_CAM_TARGET },
      fov: 48,
    },
    {
      t: 80.5,
      pos: { ...FINALE_CAM_POS },
      target: { ...FINALE_CAM_TARGET },
      fov: 50,
    },
    {
      t: NIGHT_BATTLE_DURATION_SECONDS,
      pos: { ...FINALE_CAM_POS },
      target: { ...FINALE_CAM_TARGET },
      fov: 50,
    },
  ];
}

const CAMERA_KEYFRAMES = buildCameraKeyframes();

function evaluateCameraPose(t: number, shakeStrength: number): CameraPose {
  let idx = 0;
  while (idx < CAMERA_KEYFRAMES.length - 2 && CAMERA_KEYFRAMES[idx + 1].t < t) {
    idx++;
  }

  const k0 = CAMERA_KEYFRAMES[idx];
  const k1 = CAMERA_KEYFRAMES[idx + 1];
  const span = Math.max(0.001, k1.t - k0.t);
  const rawU = clamp01((t - k0.t) / span);
  const alpha = EASINGS.easeInOutSine(rawU);

  const pos: WorldPosition = {
    x: lerp(k0.pos.x, k1.pos.x, alpha),
    y: lerp(k0.pos.y, k1.pos.y, alpha),
    z: lerp(k0.pos.z, k1.pos.z, alpha),
  };
  const target: WorldPosition = {
    x: lerp(k0.target.x, k1.target.x, alpha),
    y: lerp(k0.target.y, k1.target.y, alpha),
    z: lerp(k0.target.z, k1.target.z, alpha),
  };
  const fov = lerp(k0.fov, k1.fov, alpha);

  if (shakeStrength > 0.001) {
    const sx = (Math.sin(t * 53.7) * 0.6 + Math.cos(t * 89.3) * 0.4) * shakeStrength;
    const sy = (Math.cos(t * 61.1) * 0.7 + Math.sin(t * 97.9) * 0.3) * shakeStrength * 0.75;
    pos.x += sx;
    pos.y += sy;
    target.x += sx * 0.35;
    target.y += sy * 0.35;
  }

  // Ground & water safety clearance (preserves low-angle Howitzer shot >= 0.45m over land)
  const groundY = getTerrainGroundHeight(pos.x, pos.z);
  const overWater = groundY < WORLD_DIMENSIONS.waterSurfaceY + 0.25;
  const minClear = t >= 29.0 && t <= 37.5 ? 0.45 : 0.85;
  const safeMinY = overWater ? WORLD_DIMENSIONS.waterSurfaceY + 2.4 : groundY + minClear;
  if (pos.y < safeMinY) pos.y = safeMinY;

  return { position: pos, target, fov };
}

function getSceneAtTime(t: number): NightBattleSceneSpec {
  for (let i = 0; i < NIGHT_BATTLE_SCENES.length; i++) {
    if (t < NIGHT_BATTLE_SCENES[i].endSec) return NIGHT_BATTLE_SCENES[i];
  }
  return NIGHT_BATTLE_SCENES[NIGHT_BATTLE_SCENES.length - 1];
}

// ---------------------------------------------------------------------------
// Public Pure Timeline Evaluator
// ---------------------------------------------------------------------------

export function evaluateNightBattleTimeline(timeSeconds: number): NightBattleFrameState {
  const t = Math.max(0, Math.min(NIGHT_BATTLE_DURATION_SECONDS, timeSeconds));
  const vehicles = evaluateVehicles(t);
  const infantry = evaluateTwentyInfantry(t);

  const heroTankAtShot = evaluateHeroRightTank(HERO_TANK_MISSILE_FIRE_TIME);
  const tankMissile = evaluateTankMissile(t, heroTankAtShot);
  const artilleryShell = evaluateHowitzerShell(t);

  const missileImpact = evaluateExplosion(
    t,
    HERO_TANK_MISSILE_IMPACT_TIME,
    { x: SOUTH_RIGHT_TANK_POS.x, y: SOUTH_RIGHT_TANK_POS.y + 0.6, z: SOUTH_RIGHT_TANK_POS.z },
    1.15
  );
  const shellImpact = evaluateExplosion(
    t,
    HOWITZER_SHELL_IMPACT_TIME,
    HOWITZER_TARGET_POS,
    1.35
  );
  const finaleSouthCenterExplosion = evaluateExplosion(
    t,
    77.2,
    { x: 28, y: getTerrainGroundHeight(28, 108) + 0.6, z: 108 },
    1.45
  );
  const finaleNorthWestExplosion = evaluateExplosion(
    t,
    80.6,
    { x: -38, y: getTerrainGroundHeight(-38, -108) + 0.6, z: -108 },
    1.5
  );
  const finaleSouthWestExplosion = evaluateExplosion(
    t,
    83.4,
    { x: -64, y: getTerrainGroundHeight(-64, 128) + 0.6, z: 128 },
    1.55
  );
  const finaleNorthEastExplosion = evaluateExplosion(
    t,
    86.2,
    { x: 46, y: getTerrainGroundHeight(46, -92) + 0.6, z: -92 },
    1.45
  );
  const explosions = [
    missileImpact,
    shellImpact,
    finaleSouthCenterExplosion,
    finaleNorthWestExplosion,
    finaleSouthWestExplosion,
    finaleNorthEastExplosion,
  ];

  const { tracers, impactSparks } = evaluateTracersAndImpacts(t);

  // Camera impact shake on missile launch, howitzer blast, and explosions
  const missileLaunchShake =
    t >= HERO_TANK_MISSILE_FIRE_TIME && t < HERO_TANK_MISSILE_FIRE_TIME + 0.6
      ? (1 - (t - HERO_TANK_MISSILE_FIRE_TIME) / 0.6) * 0.14
      : 0;
  const howitzerBlastShake =
    t >= HOWITZER_FIRE_TIME && t < HOWITZER_FIRE_TIME + 0.85
      ? (1 - (t - HOWITZER_FIRE_TIME) / 0.85) * 0.24
      : 0;

  const camera = evaluateCameraPose(t, Math.max(missileLaunchShake, howitzerBlastShake));

  const howitzerSmokeStrength =
    t >= HOWITZER_FIRE_TIME && t < HOWITZER_FIRE_TIME + 10.0
      ? smoothstep(HOWITZER_FIRE_TIME, HOWITZER_FIRE_TIME + 0.4, t) *
        (1 - smoothstep(HOWITZER_FIRE_TIME + 3.5, HOWITZER_FIRE_TIME + 10.0, t))
      : 0;

  const missileImpactSmokeStrength =
    t >= HERO_TANK_MISSILE_IMPACT_TIME
      ? smoothstep(HERO_TANK_MISSILE_IMPACT_TIME, HERO_TANK_MISSILE_IMPACT_TIME + 1.0, t) *
        (1 - smoothstep(HERO_TANK_MISSILE_IMPACT_TIME + 18, HERO_TANK_MISSILE_IMPACT_TIME + 28, t))
      : 0;

  return {
    timeSeconds: t,
    normalizedProgress: t / NIGHT_BATTLE_DURATION_SECONDS,
    scene: getSceneAtTime(t),
    camera,
    vehicles,
    infantry,
    tracers,
    impactSparks,
    tankMissile,
    artilleryShell,
    explosions,
    atmosphere: {
      nightStrength: 1.0,
      howitzerSmokeStrength,
      missileImpactSmokeStrength,
      strykerFiringActive: isStrykerFiringAt(t),
      strykerReloading: isStrykerReloadingAt(t),
    },
  };
}
