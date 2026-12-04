import {
  BRIDGE_ZONES,
  CHECKPOINT_SLOTS,
  NORTH_HIGHWAY_END,
  NORTH_HIGHWAY_START,
  Point2D,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getTerrainGroundHeight,
  offsetAlongBridge,
} from '../../../data/worldConfig';

export const RIVER_CITY_FILM_DURATION_SECONDS = 49.5;
export const RIVER_CITY_AUDIO_DURATION_SECONDS = 49.162438;
export const RIVER_CITY_AUDIO_URL =
  '/assets/aistudio/_________________________________be315690.mp3';

export type RiverCitySceneId =
  | 'city-alive'
  | 'seven-days-warning'
  | 'unknown-kingdom'
  | 'city-empties'
  | 'lone-house'
  | 'house-number-one'
  | 'door-nameplate'
  | 'first-neighborhood'
  | 'bridge-problem'
  | 'tomorrow-hook'
  | 'day-two-choices';

export interface RiverCitySceneBeat {
  id: RiverCitySceneId;
  startSeconds: number;
  endSeconds: number;
  titleAr: string;
  captionAr: string;
}

export const RIVER_CITY_FILM_SCENES: readonly RiverCitySceneBeat[] = [
  {
    id: 'city-alive',
    startSeconds: 0.0,
    endSeconds: 2.2,
    titleAr: 'مدينة نابضة بالحياة',
    captionAr: 'هاي المدينة اللي تشوفها',
  },
  {
    id: 'seven-days-warning',
    startSeconds: 2.2,
    endSeconds: 4.71,
    titleAr: 'عدّ تنازلي · ٧ أيام',
    captionAr: 'بعد سبع أيام راح تختفي',
  },
  {
    id: 'unknown-kingdom',
    startSeconds: 4.71,
    endSeconds: 10.31,
    titleAr: 'تهديد المملكة المجهولة',
    captionAr: 'مو لأنها ضعيفة، لأن مملكة مجهولة قررت تمحيها من الوجود',
  },
  {
    id: 'city-empties',
    startSeconds: 10.31,
    endSeconds: 14.61,
    titleAr: 'مدينة فارغة',
    captionAr: 'بس للأسف، المدينة فارغة، ما بيها ولا واحد',
  },
  {
    id: 'lone-house',
    startSeconds: 14.61,
    endSeconds: 17.54,
    titleAr: 'بيت واحد ينتظر صاحبه',
    captionAr: 'بس بيها بيت واحد، ينتظر صاحبه',
  },
  {
    id: 'house-number-one',
    startSeconds: 17.54,
    endSeconds: 19.83,
    titleAr: 'البيت رقم واحد',
    captionAr: 'هذا البيت رقم واحد',
  },
  {
    id: 'door-nameplate',
    startSeconds: 19.83,
    endSeconds: 25.52,
    titleAr: 'اسمك على الباب · أول ساكن',
    captionAr: 'إذا علقت باسمك هسه، راح ينكتب اسمك على بابه، وتصير أول ساكن بيها',
  },
  {
    id: 'first-neighborhood',
    startSeconds: 25.52,
    endSeconds: 30.75,
    titleAr: 'أول حي وأقرب ١٠ بيوت للنهر',
    captionAr: 'وأول عشر بيوت، راح يصيرون أول حي بالمدينة، وأقرب بيوت للنهر',
  },
  {
    id: 'bridge-problem',
    startSeconds: 30.75,
    endSeconds: 37.0,
    titleAr: 'أزمة الجسر والإمداد · ٤ أيام',
    captionAr: 'بس أكو مشكلة: بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل',
  },
  {
    id: 'tomorrow-hook',
    startSeconds: 37.0,
    endSeconds: 42.27,
    titleAr: 'خطة الغد',
    captionAr: 'باجر راح أراويكم شنو راح نسوي. تابع، حتى لا يروح بيتك لغيرك',
  },
  {
    id: 'day-two-choices',
    startSeconds: 42.27,
    endSeconds: RIVER_CITY_FILM_DURATION_SECONDS,
    titleAr: 'خيارات اليوم الثاني',
    captionAr: 'شنو نبني باليوم الثاني؟ ١: شركة شحن · ٢: مستشفى · ٣: نختار من التعليقات',
  },
] as const;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type CityBuildingCategory = 'skyscraper' | 'midrise' | 'house';

export interface CityBuildingSpec {
  id: string;
  category: CityBuildingCategory;
  archetype: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleXZ: number;
  scaleY: number;
  paletteVariant: number;
  ringNorm: number; // 0 = inner, 1 = outer edge (for horizon-to-center vanish wave)
}

export interface CityBuildingFrameState {
  visible: boolean;
  scaleFactor: number;
  sinkY: number;
  opacity: number;
}

export interface UrbanPropSpec {
  id: string;
  kind: 'tree' | 'lamp';
  variant: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  ringNorm: number;
}

export interface TrafficVehicleSpec {
  id: string;
  roadId: string;
  archetype: 0 | 1 | 2 | 3; // 0: sedan, 1: suv, 2: van, 3: coupe
  colorIndex: number;
  direction: 1 | -1;
  laneOffsetMeters: number;
  speedMps: number;
  startS: number; // normalized [0, 1)
}

export interface TrafficVehiclePose {
  id: string;
  archetype: 0 | 1 | 2 | 3;
  colorIndex: number;
  visible: boolean;
  position: Vec3;
  yaw: number;
  wheelSpinRad: number;
  opacity: number;
}

export interface WaterfrontHouseSpec {
  id: string;
  index: number; // 1 = Hero House #1, 2..10 = neighbors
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
}

export interface WaterfrontHouseState {
  id: string;
  index: number;
  visible: boolean;
  position: Vec3;
  yaw: number;
  scale: number;
  riseProgress: number; // 0..1
  interiorGlow: number; // 0..1
  highlightPulse: number; // 0..1
}

export interface SupplyTruckPose {
  id: string;
  visible: boolean;
  position: Vec3;
  yaw: number;
  wheelSpinRad: number;
  hazardBlink: number; // 0..1
}

export interface DayTwoChoiceState {
  id: 'shipping' | 'hospital' | 'comments';
  order: 1 | 2 | 3;
  visible: boolean;
  riseProgress: number; // 0..1
  activeFocus: number; // 0..1
  position: Vec3;
  yaw: number;
}

export interface RiverCityFilmFrameState {
  timeSeconds: number;
  scene: RiverCitySceneBeat;
  camera: {
    position: Vec3;
    target: Vec3;
    fov: number;
  };
  threatAtmosphere: {
    intensity: number; // 0..1
    skyDarken: number; // 0..1
    warningHorizonGlow: number; // 0..1
  };
  cityPresence: number; // 0..1 overall city presence (0 once emptied)
  trafficFade: number; // 0..1
  buildingStates: CityBuildingFrameState[];
  vehicles: TrafficVehiclePose[];
  heroHouse: WaterfrontHouseState;
  badgeOne: {
    visible: boolean;
    opacity: number;
    scale: number;
    bobOffsetY: number;
  };
  doorWriting: {
    visible: boolean;
    progress: number; // 0..1 calligraphic sweep without fake username
    glow: number;
  };
  waterfrontHouses: WaterfrontHouseState[]; // index 2..10
  bridgeWarning: {
    active: boolean;
    cautionIntensity: number; // 0..1
    barrierDrop: number; // 0..1
    cutoffPulse: number; // 0..1
    barrierCenter: Vec3;
    barrierYaw: number;
  };
  supplyTrucks: SupplyTruckPose[];
  dayTwoChoices: DayTwoChoiceState[];
}

// ---------------------------------------------------------------------------
// Pure Math Helpers
// ---------------------------------------------------------------------------

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const u = clamp01((x - edge0) / denom);
  return u * u * (3 - 2 * u);
}

export function easeOutCubic(u: number): number {
  const c = clamp01(u);
  return 1 - Math.pow(1 - c, 3);
}

export function easeOutBack(u: number): number {
  const c = clamp01(u);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

function distToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, pz - az);
  const t = clamp01(((px - ax) * dx + (pz - az) * dz) / lenSq);
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function isFootprintInsideSouthTerritory(x: number, z: number, halfSpan = 3.2): boolean {
  if (x < -735 || x > 735 || z < 44 || z > 586) return false;
  const corners: Array<[number, number]> = [
    [x, z],
    [x - halfSpan, z - halfSpan],
    [x + halfSpan, z - halfSpan],
    [x - halfSpan, z + halfSpan],
    [x + halfSpan, z + halfSpan],
  ];
  for (const [cx, cz] of corners) {
    if (cx < -762 || cx > 762 || cz > 593) return false;
    if (cz - getRiverCenterZ(cx) <= getRiverBankHalfWidth(cx) + 4.3) return false;
    for (const bridge of BRIDGE_ZONES) {
      const dx = cx - bridge.centerX;
      const dz = cz - bridge.centerZ;
      const along = Math.abs(dx * bridge.axisX + dz * bridge.axisZ);
      const across = Math.abs(dx * bridge.axisZ - dz * bridge.axisX);
      if (along <= bridge.deckLength * 0.5 + 6.4 && across <= bridge.deckWidth * 0.5 + 6.4) {
        return false;
      }
    }
  }
  return true;
}

function isClearSouthPlot(
  x: number,
  z: number,
  radius: number,
  existing: Array<{ x: number; z: number; r: number }> = [],
  margin = 0.85
): boolean {
  if (!isFootprintInsideSouthTerritory(x, z, 3.2)) return false;

  // 1. Keep safely clear of South bank river slope according to building radius
  const riverZ = getRiverCenterZ(x);
  const bankPad = Math.max(3.0, radius * 0.65);
  if (Math.abs(z - riverZ) < getRiverBankHalfWidth(x) + bankPad) return false;

  // 2. Keep clear of Grand Main Bridge exclusion corridor
  for (const bridge of BRIDGE_ZONES) {
    const dx = x - bridge.centerX;
    const dz = z - bridge.centerZ;
    const along = Math.abs(dx * bridge.axisX + dz * bridge.axisZ);
    const across = Math.abs(dx * bridge.axisZ - dz * bridge.axisX);
    if (
      along <= bridge.deckLength * 0.5 + 4 + Math.max(2.8, radius * 0.68) &&
      across <= bridge.deckWidth * 0.5 + 4 + Math.max(2.8, radius * 0.68)
    ) {
      return false;
    }
  }

  // 3. Keep clear of South checkpoint slots
  for (const cp of CHECKPOINT_SLOTS) {
    if (Math.hypot(x - cp.x, z - cp.z) < Math.max(16.4, radius + 10.0)) return false;
  }

  // 4. Keep clear of roundabouts
  const rbPad = Math.max(2.8, radius * 0.65);
  for (const rb of ROAD_ROUNDABOUTS) {
    if (Math.hypot(x - rb.center.x, z - rb.center.z) < rb.radius + rb.roadWidth * 0.5 + rbPad) {
      return false;
    }
  }

  // 5. Keep clear of all roads (strict >= 2.5m for test contract, tighter curb hugging for smaller homes)
  const roadPad = Math.max(2.6, radius * 0.56);
  for (const road of ROAD_POLYLINES) {
    const minDist = road.width * 0.5 + roadPad;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (distToSegment(x, z, a.x, a.z, b.x, b.z) < minDist) {
        return false;
      }
    }
  }

  // 6. Compact neighborhood spacing without ugly overlaps
  for (const prev of existing) {
    if (Math.hypot(x - prev.x, z - prev.z) < radius + prev.r + margin) {
      return false;
    }
  }

  return true;
}

// ---------------------------------------------------------------------------
// 1. Hero House #1 + 9 Neighbor Waterfront Houses (10 Houses Nearest the River)
// ---------------------------------------------------------------------------

const HERO_HOUSE_RAW = { x: -102, z: 76, yaw: 0.24 };

// Carefully curated curved waterfront neighborhood hugging the South river bank
// immediately west and east of the central waterfront vista, all unobstructed by roads/bridge.
const NEIGHBOR_CANDIDATES: Array<{
  x: number;
  z: number;
  yaw: number;
  archetype: 0 | 1 | 2 | 3;
  scale: number;
  wallHex: string;
  accentHex: string;
  roofHex: string;
}> = [
  { x: -129, z: 70, yaw: 0.22, archetype: 1, scale: 0.96, wallHex: '#eadfd0', accentHex: '#b45309', roofHex: '#8c3b27' },
  { x: -75, z: 80, yaw: 0.16, archetype: 2, scale: 0.98, wallHex: '#f1ebe2', accentHex: '#475569', roofHex: '#64748b' },
  { x: -156, z: 65, yaw: 0.26, archetype: 3, scale: 1.0, wallHex: '#e4d5bf', accentHex: '#7c5338', roofHex: '#9a4732' },
  { x: -183, z: 63, yaw: 0.24, archetype: 0, scale: 0.95, wallHex: '#efe7dc', accentHex: '#9c7853', roofHex: '#785a40' },
  { x: -209, z: 67, yaw: 0.2, archetype: 1, scale: 0.97, wallHex: '#dfd3c3', accentHex: '#334155', roofHex: '#52606d' },
  { x: -138, z: 97, yaw: 0.2, archetype: 2, scale: 0.94, wallHex: '#ede3d5', accentHex: '#9a3412', roofHex: '#a3482d' },
  { x: -165, z: 92, yaw: 0.25, archetype: 3, scale: 0.96, wallHex: '#e7dccb', accentHex: '#57534e', roofHex: '#6b655e' },
  { x: -192, z: 90, yaw: 0.22, archetype: 0, scale: 0.95, wallHex: '#f3ede4', accentHex: '#854d0e', roofHex: '#8b4933' },
  { x: -72, z: 108, yaw: 0.14, archetype: 1, scale: 0.95, wallHex: '#e6d8c5', accentHex: '#3f4a59', roofHex: '#6a727e' },
];

export const WATERFRONT_HOUSES: readonly WaterfrontHouseSpec[] = (() => {
  const list: WaterfrontHouseSpec[] = [
    {
      id: 'waterfront-house-1',
      index: 1,
      archetype: 0,
      x: HERO_HOUSE_RAW.x,
      y: getTerrainGroundHeight(HERO_HOUSE_RAW.x, HERO_HOUSE_RAW.z),
      z: HERO_HOUSE_RAW.z,
      yaw: HERO_HOUSE_RAW.yaw,
      scale: 1.04,
      wallHex: '#e8dccb',
      accentHex: '#b45309',
      roofHex: '#8c3f2b',
      emergeAtSeconds: 0.0, // Hero House #1 stands throughout
    },
  ];

  NEIGHBOR_CANDIDATES.forEach((cand, idx) => {
    const num = idx + 2;
    list.push({
      id: `waterfront-house-${num}`,
      index: num,
      archetype: cand.archetype,
      x: cand.x,
      y: getTerrainGroundHeight(cand.x, cand.z),
      z: cand.z,
      yaw: cand.yaw,
      scale: cand.scale,
      wallHex: cand.wallHex,
      accentHex: cand.accentHex,
      roofHex: cand.roofHex,
      // Stagger emergence cleanly across "وأول عشر بيوت، راح يصيرون أول حي بالمدينة، وأقرب بيوت للنهر" (25.55s -> 29.45s)
      emergeAtSeconds: 25.55 + idx * 0.36,
    });
  });

  return list;
})();

export const HERO_HOUSE_1_SPEC = WATERFRONT_HOUSES[0];

// Day-2 three sculptural choice pedestals anchored in clear South riverside plaza east-south-east of House #10
const CHOICE_PLAZA_BASE = { x: -34, z: 126 };
export const DAY_TWO_CHOICE_LAYOUT: readonly {
  id: 'shipping' | 'hospital' | 'comments';
  order: 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  yaw: number;
  appearAtSeconds: number;
  focusStart: number;
  focusEnd: number;
}[] = [
  {
    id: 'shipping',
    order: 1,
    x: CHOICE_PLAZA_BASE.x - 13.5,
    y: getTerrainGroundHeight(CHOICE_PLAZA_BASE.x - 13.5, CHOICE_PLAZA_BASE.z + 2),
    z: CHOICE_PLAZA_BASE.z + 2,
    yaw: 0.14,
    appearAtSeconds: 43.75,
    focusStart: 43.82,
    focusEnd: 45.25,
  },
  {
    id: 'hospital',
    order: 2,
    x: CHOICE_PLAZA_BASE.x,
    y: getTerrainGroundHeight(CHOICE_PLAZA_BASE.x, CHOICE_PLAZA_BASE.z),
    z: CHOICE_PLAZA_BASE.z,
    yaw: 0.08,
    appearAtSeconds: 45.18,
    focusStart: 45.25,
    focusEnd: 46.95,
  },
  {
    id: 'comments',
    order: 3,
    x: CHOICE_PLAZA_BASE.x + 13.5,
    y: getTerrainGroundHeight(CHOICE_PLAZA_BASE.x + 13.5, CHOICE_PLAZA_BASE.z + 2),
    z: CHOICE_PLAZA_BASE.z + 2,
    yaw: 0.02,
    appearAtSeconds: 46.88,
    focusStart: 46.95,
    focusEnd: 49.5,
  },
];

// ---------------------------------------------------------------------------
// 2. Diverse South Metropolis Architecture (Scene 1–4, cleared by 13.85s)
// ---------------------------------------------------------------------------

function hash01(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function buildCityBuildingsAndProps(): {
  buildings: CityBuildingSpec[];
  props: UrbanPropSpec[];
} {
  // Reserve ONLY Hero House #1 (permanently standing from t=0..49.5s) so Act I-II waterfront
  // fills seamlessly right up to the river promenade before clearing completely by 13.82s.
  const reservedZones: Array<{ x: number; z: number; r: number }> = [
    { x: HERO_HOUSE_1_SPEC.x, z: HERO_HOUSE_1_SPEC.z, r: 10.5 },
  ];

  const placed: CityBuildingSpec[] = [];
  const props: UrbanPropSpec[] = [];
  let seq = 1;

  const pushBuilding = (
    category: CityBuildingCategory,
    archetype: number,
    x: number,
    z: number,
    scaleXZ: number,
    scaleY: number,
    yaw: number,
    paletteVariant: number,
    clearRadius: number
  ) => {
    reservedZones.push({ x, z, r: clearRadius });
    const distFromHero = Math.hypot(x - HERO_HOUSE_RAW.x, z - HERO_HOUSE_RAW.z);
    placed.push({
      id: `city-${category}-${placed.length}`,
      category,
      archetype,
      x: Number(x.toFixed(1)),
      y: getTerrainGroundHeight(x, z),
      z: Number(z.toFixed(1)),
      yaw: Number(yaw.toFixed(4)),
      scaleXZ: Number(scaleXZ.toFixed(3)),
      scaleY: Number(scaleY.toFixed(3)),
      paletteVariant,
      ringNorm: clamp01(distFromHero / 680),
    });
  };

  // -------------------------------------------------------------------------
  // Pass A: High-Impact Multi-Height Skyscraper Cores (~85-100 towers, 8 archetypes)
  // -------------------------------------------------------------------------
  const landmarkTowers: Array<{ x: number; z: number; sXZ: number; sY: number }> = [
    // East Financial Skyline (right behind bridge & East Corniche)
    { x: 96, z: 124, sXZ: 1.24, sY: 1.92 },
    { x: 142, z: 118, sXZ: 1.32, sY: 2.28 },
    { x: 188, z: 124, sXZ: 1.16, sY: 1.65 },
    { x: 118, z: 215, sXZ: 1.28, sY: 2.15 },
    { x: 168, z: 212, sXZ: 1.18, sY: 1.82 },
    { x: 74, z: 235, sXZ: 1.22, sY: 1.98 },
    // West Midtown Signature Towers
    { x: -64, z: 218, sXZ: 1.22, sY: 1.95 },
    { x: -118, z: 222, sXZ: 1.3, sY: 2.22 },
    { x: -172, z: 226, sXZ: 1.15, sY: 1.72 },
    { x: -144, z: 320, sXZ: 1.28, sY: 2.08 },
    // West Harbor Skyline (hero establishing left cluster)
    { x: -310, z: 204, sXZ: 1.22, sY: 1.85 },
    { x: -358, z: 214, sXZ: 1.26, sY: 2.05 },
    { x: -405, z: 225, sXZ: 1.18, sY: 1.72 },
    // East Garden Skyline
    { x: 315, z: 204, sXZ: 1.24, sY: 1.88 },
    { x: 366, z: 218, sXZ: 1.18, sY: 1.74 },
  ];

  for (let i = 0; i < landmarkTowers.length; i++) {
    const tc = landmarkTowers[i];
    if (!isClearSouthPlot(tc.x, tc.z, 9.8, reservedZones, 1.4)) continue;
    pushBuilding(
      'skyscraper',
      i % 8,
      tc.x,
      tc.z,
      tc.sXZ,
      tc.sY,
      ((i * 3) % 4) * (Math.PI * 0.5) + (hash01(i + 17) - 0.5) * 0.14,
      i % 8,
      9.8
    );
  }

  const towerClusters: Array<{ cx: number; cz: number; rx: number; rz: number; maxTier: number }> = [
    { cx: 145, cz: 215, rx: 120, rz: 135, maxTier: 2.15 }, // East Financial Core
    { cx: -125, cz: 235, rx: 115, rz: 130, maxTier: 2.05 }, // West Midtown Core
    { cx: -350, cz: 240, rx: 140, rz: 125, maxTier: 1.85 }, // West Harbor Cluster
    { cx: 345, cz: 245, rx: 135, rz: 125, maxTier: 1.82 }, // East Commercial Core
    { cx: 15, cz: 395, rx: 210, rz: 95, maxTier: 1.65 }, // South Spine & Beltway Towers
  ];

  for (const cl of towerClusters) {
    for (let z = cl.cz - cl.rz; z <= cl.cz + cl.rz; z += 26) {
      const rowOffset = Math.round(z / 26) % 2 === 1 ? 13 : 0;
      for (let x = cl.cx - cl.rx + rowOffset; x <= cl.cx + cl.rx; x += 26) {
        seq += 1;
        const jx = (hash01(seq * 2.13) - 0.5) * 7.5;
        const jz = (hash01(seq * 4.71) - 0.5) * 7.5;
        const px = x + jx;
        const pz = z + jz;
        const distNorm = Math.hypot((px - cl.cx) / cl.rx, (pz - cl.cz) / cl.rz);
        if (distNorm > 1.02) continue;
        // Organic density modulation so towers form dramatic clusters & canyons
        if (hash01(seq * 8.31) < 0.24 + distNorm * 0.28) continue;

        const clearR = 9.0;
        if (!isClearSouthPlot(px, pz, clearR, reservedZones, 1.1)) continue;

        const heightMix = hash01(seq * 5.93);
        const sY = (0.85 + heightMix * (cl.maxTier - 0.75)) * (1.06 - distNorm * 0.22);
        const sXZ = 0.88 + hash01(seq * 3.37) * 0.42;
        pushBuilding(
          'skyscraper',
          seq % 8,
          px,
          pz,
          sXZ,
          sY,
          ((seq * 5) % 4) * (Math.PI * 0.5) + (hash01(seq * 9.17) - 0.5) * 0.2,
          seq % 8,
          clearR
        );
        if (placed.length >= 96) break;
      }
      if (placed.length >= 96) break;
    }
    if (placed.length >= 96) break;
  }

  // -------------------------------------------------------------------------
  // Pass B: Dense Mid-Rise Apartment & Commercial Urban Blocks (~240-290 blocks, 6 archetypes)
  // -------------------------------------------------------------------------
  for (let zi = 0, z = 62; z <= 515; z += 17.5, zi++) {
    const stagger = zi % 2 === 1 ? 8.75 : 0;
    for (let x = -635 + stagger; x <= 635; x += 17.5) {
      seq += 1;
      const jx = (hash01(seq * 3.17) - 0.5) * 4.2;
      const jz = (hash01(seq * 6.41) - 0.5) * 4.2;
      const px = x + jx;
      const pz = z + jz;

      // Dense urban core has ~80% mid-rises + 20% townhouses; outer belts mix ~42% mid-rises
      const urbanFactor = 1 - clamp01(Math.hypot(px * 0.66, pz - 255) / 480);
      const midriseChance = 0.28 + urbanFactor * 0.54;
      if (hash01(seq * 11.13) > midriseChance) continue;

      const clearR = 6.9;
      if (!isClearSouthPlot(px, pz, clearR, reservedZones, 0.75)) continue;

      const sXZ = 0.84 + hash01(seq * 4.19) * 0.36;
      const sY = 0.74 + hash01(seq * 7.87) * (0.62 + urbanFactor * 0.58);
      pushBuilding(
        'midrise',
        seq % 6,
        px,
        pz,
        sXZ,
        sY,
        (seq % 4) * (Math.PI * 0.5) + (hash01(seq * 13.7) - 0.5) * 0.24,
        seq % 8,
        clearR
      );
      if (placed.length >= 365) break;
    }
    if (placed.length >= 365) break;
  }

  // -------------------------------------------------------------------------
  // Pass C: Primary Tightly Packed Residential Houses & Courtyard Villas (Core First, then Wings)
  // -------------------------------------------------------------------------
  const housePassBands: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; step: number; clearR: number; margin: number; cap: number }> = [
    // Inner & Midtown South City core (100% packed wall-to-wall)
    { minX: -480, maxX: 480, minZ: 48, maxZ: 485, step: 12.6, clearR: 5.1, margin: 0.5, cap: 820 },
    // Outer East/West & South Suburbs
    { minX: -700, maxX: 700, minZ: 52, maxZ: 572, step: 14.5, clearR: 5.4, margin: 0.6, cap: 940 },
    // Fine Townhome Infill across Central Vista & Curved Pockets
    { minX: -520, maxX: 520, minZ: 46, maxZ: 510, step: 9.8, clearR: 4.15, margin: 0.42, cap: 1060 },
  ];

  for (let bIdx = 0; bIdx < housePassBands.length; bIdx++) {
    const band = housePassBands[bIdx];
    for (let zi = 0, z = band.minZ; z <= band.maxZ; z += band.step, zi++) {
      const stagger = zi % 2 === 1 ? band.step * 0.5 : 0;
      for (let x = band.minX + stagger; x <= band.maxX; x += band.step) {
        seq += 1;
        const jMax = bIdx === 2 ? 1.8 : 2.8;
        const px = x + (hash01(seq * 2.91) - 0.5) * jMax;
        const pz = z + (hash01(seq * 5.73) - 0.5) * jMax;

        if (!isClearSouthPlot(px, pz, band.clearR, reservedZones, band.margin)) continue;

        const sXZ = bIdx === 2 ? 0.68 + hash01(seq * 2.47) * 0.22 : 0.78 + hash01(seq * 3.91) * 0.34;
        const sY = 0.76 + hash01(seq * 8.23) * 0.64;
        pushBuilding(
          'house',
          (seq + bIdx) % 6,
          px,
          pz,
          sXZ,
          sY,
          (seq % 4) * (Math.PI * 0.5) + (hash01(seq * 14.3) - 0.5) * 0.34,
          (seq + bIdx * 2) % 8,
          band.clearR
        );
        if (placed.length >= band.cap) break;
      }
      if (placed.length >= band.cap) break;
    }
  }

  // -------------------------------------------------------------------------
  // Pass E: Urban Streetscape Trees & Warm Sunset Streetlamps in Remaining Pockets
  // -------------------------------------------------------------------------
  for (let zi = 0, z = 56; z <= 560; z += 18, zi++) {
    const stagger = zi % 2 === 1 ? 9 : 0;
    for (let x = -660 + stagger; x <= 660; x += 18) {
      seq += 1;
      const px = x + (hash01(seq * 3.7) - 0.5) * 7.0;
      const pz = z + (hash01(seq * 5.9) - 0.5) * 7.0;
      if (!isClearSouthPlot(px, pz, 2.5, reservedZones, 0.4)) continue;

      reservedZones.push({ x: px, z: pz, r: 2.1 });
      const distFromHero = Math.hypot(px - HERO_HOUSE_RAW.x, pz - HERO_HOUSE_RAW.z);
      const isLamp = seq % 3 === 0;
      props.push({
        id: `city-prop-${props.length}`,
        kind: isLamp ? 'lamp' : 'tree',
        variant: seq % 3,
        x: Number(px.toFixed(1)),
        y: getTerrainGroundHeight(px, pz),
        z: Number(pz.toFixed(1)),
        yaw: hash01(seq * 7.1) * Math.PI * 2,
        scale: isLamp ? 0.95 + hash01(seq * 2.3) * 0.2 : 0.8 + hash01(seq * 4.9) * 0.55,
        ringNorm: clamp01(distFromHero / 680),
      });
      if (props.length >= 340) break;
    }
    if (props.length >= 340) break;
  }

  return { buildings: placed, props };
}

const GENERATED_CITY = buildCityBuildingsAndProps();
export const CITY_BUILDINGS: readonly CityBuildingSpec[] = GENERATED_CITY.buildings;
export const CITY_URBAN_PROPS: readonly UrbanPropSpec[] = GENERATED_CITY.props;

// ---------------------------------------------------------------------------
// 3. Bidirectional Traffic Paths & Vehicle Specs
// ---------------------------------------------------------------------------

interface SampledRoadPath {
  roadId: string;
  pts: Point2D[];
  cumLen: number[];
  totalLen: number;
  yOffset: number;
}

function buildSampledRoadPath(roadId: string): SampledRoadPath | null {
  const def = ROAD_POLYLINES.find((r) => r.id === roadId);
  if (!def || def.points.length < 2) return null;
  const pts = def.points;
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    cumLen.push(total);
  }
  const yOffset =
    def.tier === 'highway' ? 0.26 : def.tier === 'arterial' ? 0.24 : def.tier === 'secondary' ? 0.21 : 0.17;
  return { roadId, pts, cumLen, totalLen: Math.max(1, total), yOffset };
}

const TRAFFIC_ROAD_IDS = [
  'south-corniche-boulevard',
  'south-civic-spine',
  'south-outer-crescent',
  'south-mid-cross-west',
  'south-mid-cross-east',
  'south-central-crescent-arc',
] as const;

const SAMPLED_ROADS = new Map<string, SampledRoadPath>();
for (const rid of TRAFFIC_ROAD_IDS) {
  const path = buildSampledRoadPath(rid);
  if (path) SAMPLED_ROADS.set(rid, path);
}

function samplePathWithLane(
  path: SampledRoadPath,
  sNorm: number,
  direction: 1 | -1,
  laneOffsetMeters: number
): { x: number; y: number; z: number; yaw: number } {
  const wrapped = ((sNorm % 1) + 1) % 1;
  const dist = wrapped * path.totalLen;

  let segIdx = 0;
  for (let i = 1; i < path.cumLen.length; i++) {
    if (path.cumLen[i] >= dist || i === path.cumLen.length - 1) {
      segIdx = i - 1;
      break;
    }
  }
  const segStart = path.cumLen[segIdx];
  const segEnd = path.cumLen[segIdx + 1];
  const segLen = Math.max(1e-4, segEnd - segStart);
  const localU = clamp01((dist - segStart) / segLen);

  const a = path.pts[segIdx];
  const b = path.pts[segIdx + 1];
  const cx = a.x + (b.x - a.x) * localU;
  const cz = a.z + (b.z - a.z) * localU;

  const dx = (b.x - a.x) * direction;
  const dz = (b.z - a.z) * direction;
  const dirLen = Math.hypot(dx, dz) || 1;
  const fwdX = dx / dirLen;
  const fwdZ = dz / dirLen;

  // Right-hand lane normal in XZ (cross(up, fwd) or (-fwdZ, fwdX))
  const rightX = -fwdZ;
  const rightZ = fwdX;
  const px = cx + rightX * laneOffsetMeters;
  const pz = cz + rightZ * laneOffsetMeters;
  const py = getTerrainGroundHeight(px, pz) + path.yOffset;
  const yaw = Math.atan2(fwdX, fwdZ);

  return { x: px, y: py, z: pz, yaw };
}

function buildTrafficSpecs(): TrafficVehicleSpec[] {
  const specs: TrafficVehicleSpec[] = [];
  const distribution: Array<{ roadId: string; count: number; laneOffset: number }> = [
    { roadId: 'south-corniche-boulevard', count: 12, laneOffset: 3.1 },
    { roadId: 'south-civic-spine', count: 8, laneOffset: 3.1 },
    { roadId: 'south-outer-crescent', count: 8, laneOffset: 3.0 },
    { roadId: 'south-mid-cross-west', count: 4, laneOffset: 2.4 },
    { roadId: 'south-mid-cross-east', count: 4, laneOffset: 2.4 },
    { roadId: 'south-central-crescent-arc', count: 6, laneOffset: 2.4 },
  ];

  let idx = 0;
  for (const item of distribution) {
    for (let k = 0; k < item.count; k++) {
      const direction: 1 | -1 = k % 2 === 0 ? 1 : -1;
      specs.push({
        id: `traffic-car-${idx}`,
        roadId: item.roadId,
        archetype: (idx % 4) as 0 | 1 | 2 | 3,
        colorIndex: idx % 7,
        direction,
        laneOffsetMeters: item.laneOffset,
        speedMps: 15.5 + (idx % 5) * 2.1,
        startS: ((k + 0.35 * (idx % 3)) / item.count) % 1,
      });
      idx += 1;
    }
  }
  return specs;
}

export const TRAFFIC_VEHICLE_SPECS: readonly TrafficVehicleSpec[] = buildTrafficSpecs();

// ---------------------------------------------------------------------------
// 4. Camera Keyframe Spline Evaluator (16:9 & 9:16 Safe Composition)
// ---------------------------------------------------------------------------

interface CameraKeyframe {
  t: number;
  pos: Vec3;
  target: Vec3;
  fov: number;
}

const CAMERA_KEYFRAMES: readonly CameraKeyframe[] = [
  // 0.00 - 2.20: «هاي المدينة اللي تشوفها» — cinematic golden-sunset sweep through dense South supertalls & homes
  {
    t: 0.0,
    pos: { x: -232, y: 92, z: 312 },
    target: { x: 45, y: 26, z: 140 },
    fov: 46,
  },
  {
    t: 2.2,
    pos: { x: -112, y: 104, z: 338 },
    target: { x: 86, y: 30, z: 120 },
    fov: 46,
  },
  // 2.20 - 4.71: «بعد سبع أيام راح تختفي» — soaring downtown skyline as glowing sunset sky deepens
  {
    t: 4.71,
    pos: { x: 64, y: 120, z: 344 },
    target: { x: 24, y: 24, z: 65 },
    fov: 47,
  },
  // 4.71 - 10.31: «مو لأنها ضعيفة، لأن مملكة مجهولة قررت تمحيها من الوجود»
  {
    t: 7.9,
    pos: { x: 162, y: 118, z: 272 },
    target: { x: 0, y: 22, z: 55 },
    fov: 47,
  },
  {
    t: 10.31,
    pos: { x: 128, y: 116, z: 238 },
    target: { x: -42, y: 14, z: 110 },
    fov: 46,
  },
  // 10.31 - 14.61: «بس للأسف، المدينة فارغة، ما بيها ولا واحد» — sweeping view as buildings & traffic vanish
  {
    t: 12.2,
    pos: { x: 24, y: 98, z: 215 },
    target: { x: -75, y: 8, z: 105 },
    fov: 45,
  },
  {
    t: 14.1,
    pos: { x: -48, y: 54, z: 168 },
    target: { x: -102, y: 4, z: 76 },
    fov: 44,
  },
  // 14.61 - 17.54: «بس بيها بيت واحد، ينتظر صاحبه» — warm riverside reveal of Hero House #1 with river & bridge behind
  {
    t: 16.2,
    pos: { x: -84, y: 18.5, z: 114 },
    target: { x: -102, y: 4.6, z: 76 },
    fov: 42,
  },
  // 17.54 - 19.83: «هذا البيت رقم واحد» — Hero House #1 + floating #1 crest
  {
    t: 18.6,
    pos: { x: -91.5, y: 12.5, z: 101.5 },
    target: { x: -102, y: 5.5, z: 76 },
    fov: 41,
  },
  {
    t: 19.83,
    pos: { x: -94.2, y: 9.8, z: 97.5 },
    target: { x: -102.3, y: 4.4, z: 77.5 },
    fov: 40,
  },
  // 19.83 - 25.52: «إذا علقت باسمك هسه، راح ينكتب اسمك على بابه، وتصير أول ساكن بيها» — front-door nameplate close-up
  {
    t: 21.8,
    pos: { x: -100.2, y: 5.1, z: 86.4 },
    target: { x: -102.6, y: 4.35, z: 78.9 },
    fov: 37,
  },
  {
    t: 23.85,
    pos: { x: -98.8, y: 5.5, z: 87.8 },
    target: { x: -102.2, y: 4.3, z: 78.2 },
    fov: 39,
  },
  {
    t: 25.4,
    pos: { x: -89.5, y: 14.5, z: 105.0 },
    target: { x: -104, y: 4.5, z: 77 },
    fov: 43,
  },
  // 25.52 - 30.75: «وأول عشر بيوت، راح يصيرون أول حي بالمدينة، وأقرب بيوت للنهر» — pull back framing all 10 houses & river
  {
    t: 27.9,
    pos: { x: -102, y: 48, z: 162 },
    target: { x: -134, y: 5, z: 80 },
    fov: 45,
  },
  {
    t: 30.6,
    pos: { x: -124, y: 58, z: 184 },
    target: { x: -126, y: 5, z: 76 },
    fov: 46,
  },
  // 30.75 - 37.00: «بس أكو مشكلة: بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل»
  {
    t: 32.8,
    pos: { x: -46, y: 42, z: 146 },
    target: { x: 18, y: 8, z: 10 },
    fov: 45,
  },
  {
    t: 35.4,
    pos: { x: -16, y: 23.5, z: 52 },
    target: { x: 22, y: 5.5, z: -42 },
    fov: 44,
  },
  {
    t: 36.9,
    pos: { x: 2, y: 27.5, z: 68 },
    target: { x: 20, y: 5.5, z: -34 },
    fov: 44,
  },
  // 37.00 - 42.27: «باجر راح أراويكم شنو راح نسوي. تابع، حتى لا يروح بيتك لغيرك»
  {
    t: 39.6,
    pos: { x: -34, y: 62, z: 196 },
    target: { x: -72, y: 6, z: 62 },
    fov: 46,
  },
  {
    t: 42.27,
    pos: { x: -34, y: 31, z: 184 },
    target: { x: -34, y: 6.5, z: 124 },
    fov: 45,
  },
  // 42.27 - 49.50: «شنو نبني باليوم الثاني؟ ١: شركة شحن · ٢: مستشفى · ٣: نختار من التعليقات»
  {
    t: 44.5,
    pos: { x: -39, y: 21.0, z: 170 },
    target: { x: -36, y: 6.2, z: 125 },
    fov: 44,
  },
  {
    t: 46.8,
    pos: { x: -34, y: 21.5, z: 171 },
    target: { x: -34, y: 6.5, z: 125 },
    fov: 44,
  },
  {
    t: 49.5,
    pos: { x: -30, y: 23.0, z: 174 },
    target: { x: -34, y: 6.5, z: 125 },
    fov: 45,
  },
];

function catmullRomValue(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function sampleCameraSpline(t: number, viewportAspect: number): { position: Vec3; target: Vec3; fov: number } {
  const clamped = Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, t));
  let idx = 0;
  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i++) {
    if (clamped >= CAMERA_KEYFRAMES[i].t) idx = i;
  }
  const k1 = CAMERA_KEYFRAMES[idx];
  const k2 = CAMERA_KEYFRAMES[Math.min(CAMERA_KEYFRAMES.length - 1, idx + 1)];
  const k0 = CAMERA_KEYFRAMES[Math.max(0, idx - 1)];
  const k3 = CAMERA_KEYFRAMES[Math.min(CAMERA_KEYFRAMES.length - 1, idx + 2)];

  const span = Math.max(1e-4, k2.t - k1.t);
  const rawU = clamp01((clamped - k1.t) / span);
  // Subtle S-curve ease across beat boundaries keeps camera motion silky without jarring snaps
  const u = rawU * rawU * (3 - 2 * rawU);

  const px = catmullRomValue(k0.pos.x, k1.pos.x, k2.pos.x, k3.pos.x, u);
  const py = catmullRomValue(k0.pos.y, k1.pos.y, k2.pos.y, k3.pos.y, u);
  const pz = catmullRomValue(k0.pos.z, k1.pos.z, k2.pos.z, k3.pos.z, u);

  const tx = catmullRomValue(k0.target.x, k1.target.x, k2.target.x, k3.target.x, u);
  const ty = catmullRomValue(k0.target.y, k1.target.y, k2.target.y, k3.target.y, u);
  const tz = catmullRomValue(k0.target.z, k1.target.z, k2.target.z, k3.target.z, u);

  const baseFov = lerp(k1.fov, k2.fov, u);

  // Portrait / Shorts framing adaptation (9:16): pull back cleanly (wider in Day-2 group shot) and expand vertical FOV
  const aspect = Number.isFinite(viewportAspect) && viewportAspect > 0.2 ? viewportAspect : 16 / 9;
  const portraitBlend = clamp01((1.15 - aspect) / 0.58);
  const wideFinaleBlend = smoothstep(42.0, 43.2, clamped);
  const pullbackFactor = 1 + portraitBlend * (0.34 + wideFinaleBlend * 0.28);
  const pos = {
    x: tx + (px - tx) * pullbackFactor,
    y: Math.max(
      getTerrainGroundHeight(px, pz) + 2.5,
      ty + (py - ty) * (1 + portraitBlend * (0.16 + wideFinaleBlend * 0.22))
    ),
    z: tz + (pz - tz) * pullbackFactor,
  };
  const fov = baseFov + portraitBlend * (8.0 + wideFinaleBlend * 3.0);

  return {
    position: pos,
    target: { x: tx, y: ty, z: tz },
    fov,
  };
}

// ---------------------------------------------------------------------------
// 5. Master Deterministic Timeline Evaluator
// ---------------------------------------------------------------------------

const MAIN_BRIDGE = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;

export function getSceneAtTime(timeSeconds: number): RiverCitySceneBeat {
  const t = Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, timeSeconds));
  for (let i = RIVER_CITY_FILM_SCENES.length - 1; i >= 0; i--) {
    if (t >= RIVER_CITY_FILM_SCENES[i].startSeconds) {
      return RIVER_CITY_FILM_SCENES[i];
    }
  }
  return RIVER_CITY_FILM_SCENES[0];
}

export function evaluateCityVanishState(
  ringNorm: number,
  t: number
): CityBuildingFrameState {
  const startVanish = 11.05 + (1 - ringNorm) * 1.65; // outer rings ~11.05s, inner ~12.70s
  const endVanish = startVanish + 1.12; // finishes at latest 13.82s < 13.93s
  const vanish = smoothstep(startVanish, endVanish, t);
  const keep = 1 - vanish;
  if (keep <= 0.004) {
    return { visible: false, scaleFactor: 0.001, sinkY: -12, opacity: 0 };
  }
  return {
    visible: true,
    scaleFactor: lerp(0.86, 1.0, easeOutCubic(keep)),
    sinkY: -vanish * vanish * 9.5,
    opacity: keep,
  };
}

export function evaluateRiverCityFilmTimeline(
  timeSeconds: number,
  viewportAspect = 16 / 9
): RiverCityFilmFrameState {
  const t = Number.isFinite(timeSeconds)
    ? Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, timeSeconds))
    : 0;
  const scene = getSceneAtTime(t);
  const camera = sampleCameraSpline(t, viewportAspect);

  // Atmospheric threat mood: climbs smoothly on "بعد سبع أيام راح تختفي... مملكة مجهولة",
  // peaks gently around 7.5-10.3s, clears cleanly before Hero House #1 standalone reveal (15.6s)
  const threatRise = smoothstep(2.15, 7.6, t);
  const threatEase = 1 - smoothstep(12.8, 15.6, t);
  const threatIntensity = clamp01(threatRise * threatEase);

  // Traffic active in Act I-II, decelerates & fades gracefully on "بس للأسف، المدينة فارغة" (10.31 -> 11.55s)
  const trafficFade = 1 - smoothstep(10.32, 11.55, t);
  const trafficTime = Math.min(t, 11.55) - Math.max(0, t - 10.32) * 0.42;

  const vehicles: TrafficVehiclePose[] = TRAFFIC_VEHICLE_SPECS.map((spec) => {
    const path = SAMPLED_ROADS.get(spec.roadId);
    if (!path || trafficFade <= 0.005) {
      return {
        id: spec.id,
        archetype: spec.archetype,
        colorIndex: spec.colorIndex,
        visible: false,
        position: { x: 0, y: -50, z: 0 },
        yaw: 0,
        wheelSpinRad: 0,
        opacity: 0,
      };
    }
    const distanceTravelled = spec.speedMps * Math.max(0, trafficTime) * spec.direction;
    const sNorm = spec.startS + distanceTravelled / path.totalLen;
    const pose = samplePathWithLane(path, sNorm, spec.direction, spec.laneOffsetMeters);
    return {
      id: spec.id,
      archetype: spec.archetype,
      colorIndex: spec.colorIndex,
      visible: true,
      position: { x: pose.x, y: pose.y, z: pose.z },
      yaw: pose.yaw,
      wheelSpinRad: (distanceTravelled / 0.36) % (Math.PI * 2),
      opacity: trafficFade,
    };
  });

  // South City buildings vanish cleanly in outer-to-inner poetic wave across 11.10s -> 13.86s
  // Guaranteeing 100% cleared by 13.93s ("ما بيها ولا واحد")
  let citySum = 0;
  const buildingStates: CityBuildingFrameState[] = CITY_BUILDINGS.map((b) => {
    const state = evaluateCityVanishState(b.ringNorm, t);
    citySum += state.opacity;
    return state;
  });
  const cityPresence = CITY_BUILDINGS.length > 0 ? citySum / CITY_BUILDINGS.length : 0;

  // Hero House #1 stays permanently grounded as the sole surviving house
  // Interior warm lamp blooms on "وتصير أول ساكن بيها" (23.35s+) and gently pulses on "تابع، حتى لا يروح بيتك لغيرك" (39-42s)
  const ownerWelcome = smoothstep(23.25, 24.45, t);
  const followHighlight =
    smoothstep(38.8, 39.8, t) * (1 - smoothstep(41.8, 42.6, t));
  const heroHouse: WaterfrontHouseState = {
    id: HERO_HOUSE_1_SPEC.id,
    index: 1,
    visible: true,
    position: { x: HERO_HOUSE_1_SPEC.x, y: HERO_HOUSE_1_SPEC.y, z: HERO_HOUSE_1_SPEC.z },
    yaw: HERO_HOUSE_1_SPEC.yaw,
    scale: HERO_HOUSE_1_SPEC.scale,
    riseProgress: 1,
    interiorGlow: clamp01(0.18 + ownerWelcome * 0.82),
    highlightPulse: clamp01(followHighlight * (0.6 + 0.4 * Math.sin(t * 5.2))),
  };

  // House Badge "1 / البيت رقم ١" — pops at 17.50s ("هذا البيت رقم واحد"), fades cleanly before door close-up (~20.3s)
  const badgeIn = smoothstep(17.48, 18.08, t);
  const badgeOut = 1 - smoothstep(19.55, 20.3, t);
  const badgeOpacity = clamp01(badgeIn * badgeOut);
  const badgeOne = {
    visible: badgeOpacity > 0.01,
    opacity: badgeOpacity,
    scale: badgeIn < 1 ? easeOutBack(badgeIn) : 1,
    bobOffsetY: Math.sin(t * 2.8) * 0.14,
  };

  // Door Nameplate Calligraphy — reveals smoothly on "إذا علقت باسمك هسه، راح ينكتب اسمك على بابه" (19.83 -> 23.6s)
  const doorPlateAppear = smoothstep(19.65, 20.1, t);
  const doorPlateHide = 1 - smoothstep(31.2, 32.0, t);
  const doorWriteProgress = smoothstep(20.05, 23.5, t);
  const doorWriting = {
    visible: doorPlateAppear * doorPlateHide > 0.01,
    progress: doorWriteProgress,
    glow: clamp01(doorPlateAppear * doorPlateHide * (0.45 + 0.55 * doorWriteProgress)),
  };

  // Neighboring 9 Waterfront Houses (Total 10 houses nearest the river) — emerge 25.55 -> 29.8s
  const waterfrontHouses: WaterfrontHouseState[] = WATERFRONT_HOUSES.slice(1).map((spec) => {
    const riseRaw = smoothstep(spec.emergeAtSeconds, spec.emergeAtSeconds + 0.92, t);
    const eased = easeOutCubic(riseRaw);
    const visible = riseRaw > 0.005;
    return {
      id: spec.id,
      index: spec.index,
      visible,
      position: {
        x: spec.x,
        y: spec.y - (1 - eased) * 7.5,
        z: spec.z,
      },
      yaw: spec.yaw,
      scale: spec.scale,
      riseProgress: eased,
      interiorGlow: clamp01(0.35 + eased * 0.55),
      highlightPulse: clamp01(followHighlight * 0.45),
    };
  });

  // Bridge Warning ("بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل", 30.75 -> 42.2s)
  const warnIn = smoothstep(31.6, 33.1, t);
  const warnOut = 1 - smoothstep(42.2, 43.3, t);
  const cautionIntensity = clamp01(warnIn * warnOut);
  const barrierDrop = easeOutCubic(smoothstep(32.95, 33.9, t)) * warnOut;
  const cutoffPulse =
    cautionIntensity * (0.55 + 0.45 * Math.sin((t - 32.5) * 6.5));
  const northApproachPt = offsetAlongBridge(MAIN_BRIDGE, 'north', 6.5, 0);
  const bridgeWarning = {
    active: cautionIntensity > 0.01,
    cautionIntensity,
    barrierDrop,
    cutoffPulse,
    barrierCenter: {
      x: northApproachPt.x,
      y: MAIN_BRIDGE.deckElevation + 0.24,
      z: northApproachPt.z,
    },
    barrierYaw: MAIN_BRIDGE.rotationY,
  };

  // Food Supply Trucks approaching bridge from North Highway & halting cleanly at blocked barrier (30.8 -> 42.5s)
  const truckWindowIn = smoothstep(30.6, 31.3, t);
  const truckWindowOut = 1 - smoothstep(42.2, 43.2, t);
  const trucksActive = truckWindowIn * truckWindowOut > 0.01;
  const hwVecX = NORTH_HIGHWAY_END.x - NORTH_HIGHWAY_START.x;
  const hwVecZ = NORTH_HIGHWAY_END.z - NORTH_HIGHWAY_START.z;
  const hwLen = Math.hypot(hwVecX, hwVecZ) || 1;
  const toSouthDirX = -hwVecX / hwLen;
  const toSouthDirZ = -hwVecZ / hwLen;
  const southYaw = Math.atan2(toSouthDirX, toSouthDirZ);
  // Right-hand lane heading South
  const laneRightX = -toSouthDirZ * 3.4;
  const laneRightZ = toSouthDirX * 3.4;

  const supplyApproach = easeOutCubic(smoothstep(31.0, 35.15, t)); // reaches barrier right as "والأكل ما راح يوصل" speaks!
  const truckStopDists = [21, 37];
  const supplyTrucks: SupplyTruckPose[] = truckStopDists.map((stopDist, idx) => {
    const startDist = stopDist + 76;
    const distFromNorthEnd = lerp(startDist, stopDist, supplyApproach);
    const pt = offsetAlongBridge(MAIN_BRIDGE, 'north', distFromNorthEnd, 0);
    const px = pt.x + laneRightX;
    const pz = pt.z + laneRightZ;
    const py = getTerrainGroundHeight(px, pz) + 0.26;
    const travelled = startDist - distFromNorthEnd;
    const hazardActive = t >= 34.8 ? (Math.sin(t * 8.0 + idx) > 0 ? 1 : 0.15) : 0;
    return {
      id: `supply-truck-${idx + 1}`,
      visible: trucksActive,
      position: { x: px, y: py, z: pz },
      yaw: southYaw,
      wheelSpinRad: travelled / 0.42,
      hazardBlink: hazardActive * truckWindowOut,
    };
  });

  // Day-2 Three Choice Diorama Pedestals ("واحد: شركة شحن. اثنين: مستشفى. ثلاثة: نختار من التعليقات")
  const dayTwoChoices: DayTwoChoiceState[] = DAY_TWO_CHOICE_LAYOUT.map((item) => {
    const rise = easeOutBack(smoothstep(item.appearAtSeconds, item.appearAtSeconds + 0.72, t));
    const visible = t >= item.appearAtSeconds - 0.05;
    const focusOn =
      smoothstep(item.focusStart, item.focusStart + 0.25, t) *
      (1 - smoothstep(item.focusEnd - 0.15, item.focusEnd + 0.25, t));
    return {
      id: item.id,
      order: item.order,
      visible,
      riseProgress: clamp01(rise),
      activeFocus: clamp01(focusOn),
      position: {
        x: item.x,
        y: item.y - (1 - clamp01(rise)) * 5.2,
        z: item.z,
      },
      yaw: item.yaw,
    };
  });

  return {
    timeSeconds: t,
    scene,
    camera,
    threatAtmosphere: {
      intensity: threatIntensity,
      skyDarken: threatIntensity * 0.72,
      warningHorizonGlow: threatIntensity * 0.65,
    },
    cityPresence,
    trafficFade,
    buildingStates,
    vehicles,
    heroHouse,
    badgeOne,
    doorWriting,
    waterfrontHouses,
    bridgeWarning,
    supplyTrucks,
    dayTwoChoices,
  };
}
