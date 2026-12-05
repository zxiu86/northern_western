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

export const RIVER_CITY_FILM_DURATION_SECONDS = 90.0;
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
    endSeconds: 8.5,
    titleAr: 'مدينة نابضة بالحياة',
    captionAr: 'هاي المدينة اللي تشوفها',
  },
  {
    id: 'seven-days-warning',
    startSeconds: 8.5,
    endSeconds: 14.5,
    titleAr: 'عدّ تنازلي · ٧ أيام',
    captionAr: 'بعد سبع أيام راح تختفي',
  },
  {
    id: 'unknown-kingdom',
    startSeconds: 14.5,
    endSeconds: 21.0,
    titleAr: 'تهديد المملكة المجهولة',
    captionAr: 'مو لأنها ضعيفة، لأن مملكة مجهولة قررت تمحيها من الوجود',
  },
  {
    id: 'city-empties',
    startSeconds: 21.0,
    endSeconds: 34.5,
    titleAr: 'مدينة فارغة',
    captionAr: 'بس للأسف، المدينة فارغة، ما بيها ولا واحد',
  },
  {
    id: 'lone-house',
    startSeconds: 34.5,
    endSeconds: 41.5,
    titleAr: 'بيت واحد ينتظر صاحبه',
    captionAr: 'بس بيها بيت واحد، ينتظر صاحبه',
  },
  {
    id: 'house-number-one',
    startSeconds: 41.5,
    endSeconds: 47.0,
    titleAr: 'البيت رقم واحد',
    captionAr: 'هذا البيت رقم واحد',
  },
  {
    id: 'door-nameplate',
    startSeconds: 47.0,
    endSeconds: 55.5,
    titleAr: 'اسمك على الباب · أول ساكن',
    captionAr: 'إذا علقت باسمك هسه، راح ينكتب اسمك على بابه، وتصير أول ساكن بيها',
  },
  {
    id: 'first-neighborhood',
    startSeconds: 55.5,
    endSeconds: 68.5,
    titleAr: 'أول حي وأقرب ١٠ بيوت للنهر',
    captionAr: 'وأول عشر بيوت، راح يصيرون أول حي بالمدينة، وأقرب بيوت للنهر',
  },
  {
    id: 'bridge-problem',
    startSeconds: 68.5,
    endSeconds: 76.5,
    titleAr: 'أزمة الجسر والإمداد · ٤ أيام',
    captionAr: 'بس أكو مشكلة: بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل',
  },
  {
    id: 'tomorrow-hook',
    startSeconds: 76.5,
    endSeconds: 81.5,
    titleAr: 'خطة الغد',
    captionAr: 'باجر راح أراويكم شنو راح نسوي. تابع، حتى لا يروح بيتك لغيرك',
  },
  {
    id: 'day-two-choices',
    startSeconds: 81.5,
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

const HERO_HOUSE_RAW = { x: -102, z: 76, yaw: -0.156 };

// Harmonious 2x5 riverfront crescent (5 front-row villas hugging the river promenade + 5 aligned avenue villas behind)
// with a cohesive warm limestone / sandstone / sage / slate architectural palette.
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
  // Row 1 adjacent flanks (emerge first around Hero House #1)
  { x: -130, z: 70, yaw: -0.127, archetype: 1, scale: 0.98, wallHex: '#f1eae0', accentHex: '#6b5344', roofHex: '#7d4431' },
  { x: -74,  z: 82, yaw: -0.182, archetype: 2, scale: 0.98, wallHex: '#e7dccb', accentHex: '#4b5563', roofHex: '#64748b' },
  // Row 1 outer riverfront villas
  { x: -158, z: 66, yaw: -0.096, archetype: 3, scale: 0.97, wallHex: '#e4ded3', accentHex: '#785a40', roofHex: '#8d4833' },
  { x: -186, z: 62, yaw: -0.067, archetype: 0, scale: 0.97, wallHex: '#ede6d9', accentHex: '#475569', roofHex: '#687788' },
  // Row 2 avenue-facing inner villas (directly behind Row 1 with even 26m courtyard separation)
  { x: -102, z: 102, yaw: -0.156, archetype: 3, scale: 0.96, wallHex: '#e8e2d5', accentHex: '#5b4e42', roofHex: '#745946' },
  { x: -130, z: 96,  yaw: -0.127, archetype: 0, scale: 0.96, wallHex: '#f0ece4', accentHex: '#475569', roofHex: '#64748b' },
  { x: -74,  z: 108, yaw: -0.182, archetype: 1, scale: 0.96, wallHex: '#e3d5c0', accentHex: '#7c5338', roofHex: '#8a4632' },
  // Row 2 outer avenue villas
  { x: -158, z: 92, yaw: -0.096, archetype: 2, scale: 0.95, wallHex: '#e5e8df', accentHex: '#475569', roofHex: '#5c6b7d' },
  { x: -186, z: 88, yaw: -0.067, archetype: 1, scale: 0.95, wallHex: '#ece3d5', accentHex: '#6c584c', roofHex: '#7a4534' },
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
      wallHex: '#eee6da',
      accentHex: '#b45309',
      roofHex: '#85422f',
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
      // Stagger emergence cleanly across Act VII pullback (56.0s -> 63.6s)
      emergeAtSeconds: 56.0 + idx * 0.85,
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
    appearAtSeconds: 82.3,
    focusStart: 82.45,
    focusEnd: 84.6,
  },
  {
    id: 'hospital',
    order: 2,
    x: CHOICE_PLAZA_BASE.x,
    y: getTerrainGroundHeight(CHOICE_PLAZA_BASE.x, CHOICE_PLAZA_BASE.z),
    z: CHOICE_PLAZA_BASE.z,
    yaw: 0.08,
    appearAtSeconds: 84.5,
    focusStart: 84.65,
    focusEnd: 86.9,
  },
  {
    id: 'comments',
    order: 3,
    x: CHOICE_PLAZA_BASE.x + 13.5,
    y: getTerrainGroundHeight(CHOICE_PLAZA_BASE.x + 13.5, CHOICE_PLAZA_BASE.z + 2),
    z: CHOICE_PLAZA_BASE.z + 2,
    yaw: 0.02,
    appearAtSeconds: 86.8,
    focusStart: 86.95,
    focusEnd: 90.0,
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
  // 0.00 - 8.50: Act I — Cinematic golden-sunset sweep clearing all tall skyscrapers smoothly
  {
    t: 0.0,
    pos: { x: -248, y: 108, z: 368 },
    target: { x: 26, y: 30, z: 152 },
    fov: 46,
  },
  {
    t: 5.0,
    pos: { x: -102, y: 122, z: 388 },
    target: { x: 64, y: 30, z: 142 },
    fov: 46,
  },
  // 8.50 - 21.00: Act II — 7-day countdown & unknown kingdom mood over the towering South skyline
  {
    t: 10.5,
    pos: { x: 74, y: 132, z: 364 },
    target: { x: 18, y: 24, z: 102 },
    fov: 47,
  },
  {
    t: 16.0,
    pos: { x: 176, y: 134, z: 286 },
    target: { x: -24, y: 20, z: 92 },
    fov: 47,
  },
  {
    t: 21.0,
    pos: { x: 108, y: 120, z: 234 },
    target: { x: -62, y: 14, z: 102 },
    fov: 46,
  },
  // 21.00 - 34.50: Act III — Extended city vanish (21.8 -> 30.0s) + generous empty-city vista pause (30.0 -> 34.5s)
  {
    t: 25.5,
    pos: { x: 12, y: 92, z: 206 },
    target: { x: -84, y: 10, z: 96 },
    fov: 45,
  },
  {
    t: 30.0,
    pos: { x: -42, y: 74, z: 186 },
    target: { x: -98, y: 6.5, z: 82 },
    fov: 45,
  },
  {
    t: 34.5,
    pos: { x: -68, y: 52, z: 158 },
    target: { x: -102, y: 5.0, z: 76 },
    fov: 44,
  },
  // 34.50 - 55.50: Act IV–VI — Unbroken, fluid swoop toward Hero House #1 -> Crest #1 -> Door Plaque ("اسمك هنا")
  {
    t: 38.0,
    pos: { x: -86, y: 26, z: 126 },
    target: { x: -102, y: 4.8, z: 76 },
    fov: 43,
  },
  {
    t: 41.5,
    pos: { x: -96, y: 13.8, z: 105 },
    target: { x: -102.5, y: 5.4, z: 76.5 },
    fov: 41,
  },
  {
    t: 45.0,
    pos: { x: -101.8, y: 8.6, z: 94.5 },
    target: { x: -103.2, y: 4.7, z: 77.8 },
    fov: 39,
  },
  {
    t: 48.2,
    pos: { x: -103.8, y: 5.4, z: 86.8 },
    target: { x: -103.5, y: 4.5, z: 78.4 },
    fov: 37,
  },
  {
    t: 52.8,
    pos: { x: -105.8, y: 5.7, z: 87.6 },
    target: { x: -103.3, y: 4.4, z: 78.2 },
    fov: 38,
  },
  // 55.50 - 68.50: Act VII — Continuous pullback & rise as 9 neighbor waterfront houses emerge in harmony
  {
    t: 55.5,
    pos: { x: -97.5, y: 13.5, z: 104.5 },
    target: { x: -108, y: 4.6, z: 78 },
    fov: 42,
  },
  {
    t: 59.5,
    pos: { x: -112, y: 36, z: 156 },
    target: { x: -128, y: 5.0, z: 84 },
    fov: 46,
  },
  {
    t: 64.5,
    pos: { x: -130, y: 64, z: 206 },
    target: { x: -130, y: 5.0, z: 85 },
    fov: 48,
  },
  {
    t: 68.5,
    pos: { x: -94, y: 52, z: 184 },
    target: { x: -72, y: 6.0, z: 62 },
    fov: 46,
  },
  // 68.50 - 76.50: Act VIII — Bridge warning barrier & halted food supply trucks
  {
    t: 72.5,
    pos: { x: -24, y: 29, z: 82 },
    target: { x: 18, y: 6.0, z: -26 },
    fov: 44,
  },
  {
    t: 76.5,
    pos: { x: 2, y: 26, z: 62 },
    target: { x: 20, y: 5.5, z: -36 },
    fov: 44,
  },
  // 76.50 - 81.50: Act IX — Wide sweep over lit 10-house riverside neighborhood
  {
    t: 81.5,
    pos: { x: -34, y: 56, z: 194 },
    target: { x: -76, y: 6.0, z: 68 },
    fov: 46,
  },
  // 81.50 - 90.00: Act X — Day-2 three sculptural choice dioramas
  {
    t: 85.0,
    pos: { x: -38, y: 22.5, z: 172 },
    target: { x: -35, y: 6.2, z: 125 },
    fov: 44,
  },
  {
    t: 90.0,
    pos: { x: -30, y: 23.5, z: 175 },
    target: { x: -34, y: 6.5, z: 125 },
    fov: 45,
  },
];

/**
 * Computes C1-continuous Bessel / weighted quadratic velocity tangent at keyframe `idx`
 * in world-units per second so uneven keyframe intervals never stop, freeze, or overshoot.
 */
function keyframeSlopeAt(
  idx: number,
  pick: (k: CameraKeyframe) => number
): number {
  const n = CAMERA_KEYFRAMES.length;
  if (n < 2) return 0;
  if (idx <= 0) {
    const dt = Math.max(1e-4, CAMERA_KEYFRAMES[1].t - CAMERA_KEYFRAMES[0].t);
    return (pick(CAMERA_KEYFRAMES[1]) - pick(CAMERA_KEYFRAMES[0])) / dt;
  }
  if (idx >= n - 1) {
    const dt = Math.max(1e-4, CAMERA_KEYFRAMES[n - 1].t - CAMERA_KEYFRAMES[n - 2].t);
    return (pick(CAMERA_KEYFRAMES[n - 1]) - pick(CAMERA_KEYFRAMES[n - 2])) / dt;
  }
  const dtL = Math.max(1e-4, CAMERA_KEYFRAMES[idx].t - CAMERA_KEYFRAMES[idx - 1].t);
  const dtR = Math.max(1e-4, CAMERA_KEYFRAMES[idx + 1].t - CAMERA_KEYFRAMES[idx].t);
  const slopeL = (pick(CAMERA_KEYFRAMES[idx]) - pick(CAMERA_KEYFRAMES[idx - 1])) / dtL;
  const slopeR = (pick(CAMERA_KEYFRAMES[idx + 1]) - pick(CAMERA_KEYFRAMES[idx])) / dtR;
  return (dtR * slopeL + dtL * slopeR) / (dtL + dtR);
}

function hermiteValue(
  p1: number,
  p2: number,
  m1: number,
  m2: number,
  u: number
): number {
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * p1 + h10 * m1 + h01 * p2 + h11 * m2;
}

function sampleHermiteChannel(
  idx: number,
  u: number,
  span: number,
  pick: (k: CameraKeyframe) => number
): number {
  const k1 = CAMERA_KEYFRAMES[idx];
  const k2 = CAMERA_KEYFRAMES[Math.min(CAMERA_KEYFRAMES.length - 1, idx + 1)];
  const p1 = pick(k1);
  const p2 = pick(k2);
  const v1 = keyframeSlopeAt(idx, pick) * span;
  const v2 = keyframeSlopeAt(Math.min(CAMERA_KEYFRAMES.length - 1, idx + 1), pick) * span;
  return hermiteValue(p1, p2, v1, v2, u);
}

function sampleCameraSpline(t: number, viewportAspect: number): { position: Vec3; target: Vec3; fov: number } {
  const clamped = Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, t));
  let idx = 0;
  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i++) {
    if (clamped >= CAMERA_KEYFRAMES[i].t) idx = i;
  }
  const k1 = CAMERA_KEYFRAMES[idx];
  const k2 = CAMERA_KEYFRAMES[Math.min(CAMERA_KEYFRAMES.length - 1, idx + 1)];

  const span = Math.max(1e-4, k2.t - k1.t);
  // Linear u inside time-scaled Hermite preserves continuous non-zero velocity across keyframes
  const u = clamp01((clamped - k1.t) / span);

  const px = sampleHermiteChannel(idx, u, span, (k) => k.pos.x);
  const py = sampleHermiteChannel(idx, u, span, (k) => k.pos.y);
  const pz = sampleHermiteChannel(idx, u, span, (k) => k.pos.z);

  const tx = sampleHermiteChannel(idx, u, span, (k) => k.target.x);
  const ty = sampleHermiteChannel(idx, u, span, (k) => k.target.y);
  const tz = sampleHermiteChannel(idx, u, span, (k) => k.target.z);

  const baseFov = sampleHermiteChannel(idx, u, span, (k) => k.fov);

  // Portrait / Shorts framing adaptation (9:16): pull back cleanly (wider in Day-2 group shot) and expand vertical FOV
  const aspect = Number.isFinite(viewportAspect) && viewportAspect > 0.2 ? viewportAspect : 16 / 9;
  const portraitBlend = clamp01((1.15 - aspect) / 0.58);
  const wideFinaleBlend = smoothstep(81.0, 83.0, clamped);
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
  // Extended poetic outer-to-inner city vanish: outer rings start 21.8s, inner ~27.0s, 100% cleared by 30.0s
  // leaving 4.5s (30.0 -> 34.5s) to clearly see the empty riverfront before approaching Hero House #1.
  const startVanish = 21.8 + (1 - ringNorm) * 5.2;
  const endVanish = startVanish + 3.0;
  const vanish = smoothstep(startVanish, endVanish, t);
  const keep = 1 - vanish;
  if (keep <= 0.004) {
    return { visible: false, scaleFactor: 0.001, sinkY: -12, opacity: 0 };
  }
  return {
    visible: true,
    scaleFactor: lerp(0.84, 1.0, easeOutCubic(keep)),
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

  // Atmospheric threat mood: climbs smoothly on Act II ("بعد سبع أيام راح تختفي... مملكة مجهولة"),
  // peaks around 15-21s, fades cleanly before the lone Hero House #1 reveal (34.5s)
  const threatRise = smoothstep(8.2, 16.2, t);
  const threatEase = 1 - smoothstep(28.5, 34.0, t);
  const threatIntensity = clamp01(threatRise * threatEase);

  // Traffic active throughout Act I-II, decelerates & fades gracefully across 21.0 -> 24.4s
  const trafficFade = 1 - smoothstep(21.0, 24.4, t);
  const trafficTime = Math.min(t, 24.4) - Math.max(0, t - 21.0) * 0.42;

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

  // South City buildings vanish cleanly in outer-to-inner poetic wave across 21.8 -> 30.0s
  // Guaranteeing 100% cleared by 30.1s while camera glides across the empty city until 34.5s
  let citySum = 0;
  const buildingStates: CityBuildingFrameState[] = CITY_BUILDINGS.map((b) => {
    const state = evaluateCityVanishState(b.ringNorm, t);
    citySum += state.opacity;
    return state;
  });
  const cityPresence = CITY_BUILDINGS.length > 0 ? citySum / CITY_BUILDINGS.length : 0;

  // Hero House #1 stays permanently grounded as the sole surviving house
  // Interior warm lamp blooms on "وتصير أول ساكن بيها" (51.8s+) and pulses warmly during Act IX ("تابع، حتى لا يروح بيتك لغيرك", 77-81s)
  const ownerWelcome = smoothstep(51.5, 53.8, t);
  const followHighlight =
    smoothstep(77.0, 78.2, t) * (1 - smoothstep(80.8, 82.0, t));
  const heroHouse: WaterfrontHouseState = {
    id: HERO_HOUSE_1_SPEC.id,
    index: 1,
    visible: true,
    position: { x: HERO_HOUSE_1_SPEC.x, y: HERO_HOUSE_1_SPEC.y, z: HERO_HOUSE_1_SPEC.z },
    yaw: HERO_HOUSE_1_SPEC.yaw,
    scale: HERO_HOUSE_1_SPEC.scale,
    riseProgress: 1,
    interiorGlow: clamp01(0.28 + ownerWelcome * 0.72),
    highlightPulse: clamp01(followHighlight * (0.6 + 0.4 * Math.sin(t * 4.6))),
  };

  // House Badge "1 / البيت رقم ١" — pops at 41.4s ("هذا البيت رقم واحد"), fades smoothly before door close-up (~46.8s)
  const badgeIn = smoothstep(41.4, 42.3, t);
  const badgeOut = 1 - smoothstep(45.8, 46.8, t);
  const badgeOpacity = clamp01(badgeIn * badgeOut);
  const badgeOne = {
    visible: badgeOpacity > 0.01,
    opacity: badgeOpacity,
    scale: badgeIn < 1 ? easeOutBack(badgeIn) : 1,
    bobOffsetY: Math.sin(t * 2.5) * 0.14,
  };

  // Door Nameplate Calligraphy — writes smoothly across 47.2 -> 52.8s during continuous camera glide
  const doorPlateAppear = smoothstep(46.8, 47.5, t);
  const doorPlateHide = 1 - smoothstep(66.5, 68.0, t);
  const doorWriteProgress = smoothstep(47.3, 52.6, t);
  const doorWriting = {
    visible: doorPlateAppear * doorPlateHide > 0.01,
    progress: doorWriteProgress,
    glow: clamp01(doorPlateAppear * doorPlateHide * (0.45 + 0.55 * doorWriteProgress)),
  };

  // Neighboring 9 Waterfront Houses (Total 10 houses nearest the river) — emerge smoothly 56.0 -> 64.5s as camera pulls away
  const waterfrontHouses: WaterfrontHouseState[] = WATERFRONT_HOUSES.slice(1).map((spec) => {
    const riseRaw = smoothstep(spec.emergeAtSeconds, spec.emergeAtSeconds + 1.4, t);
    const eased = easeOutCubic(riseRaw);
    const visible = riseRaw > 0.005;
    return {
      id: spec.id,
      index: spec.index,
      visible,
      position: {
        x: spec.x,
        y: spec.y - (1 - eased) * 6.5,
        z: spec.z,
      },
      yaw: spec.yaw,
      scale: spec.scale,
      riseProgress: eased,
      interiorGlow: clamp01(0.42 + eased * 0.52),
      highlightPulse: clamp01(followHighlight * 0.45),
    };
  });

  // Bridge Warning ("بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل", 68.5 -> 81.5s)
  const warnIn = smoothstep(69.5, 71.2, t);
  const warnOut = 1 - smoothstep(80.8, 82.2, t);
  const cautionIntensity = clamp01(warnIn * warnOut);
  const barrierDrop = easeOutCubic(smoothstep(71.0, 72.4, t)) * warnOut;
  const cutoffPulse =
    cautionIntensity * (0.55 + 0.45 * Math.sin((t - 70.5) * 6.2));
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

  // Food Supply Trucks approaching bridge from North Highway & halting cleanly at blocked barrier (68.5 -> 81.5s)
  const truckWindowIn = smoothstep(68.2, 69.1, t);
  const truckWindowOut = 1 - smoothstep(80.8, 82.0, t);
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

  const supplyApproach = easeOutCubic(smoothstep(68.8, 74.5, t));
  const truckStopDists = [21, 37];
  const supplyTrucks: SupplyTruckPose[] = truckStopDists.map((stopDist, idx) => {
    const startDist = stopDist + 76;
    const distFromNorthEnd = lerp(startDist, stopDist, supplyApproach);
    const pt = offsetAlongBridge(MAIN_BRIDGE, 'north', distFromNorthEnd, 0);
    const px = pt.x + laneRightX;
    const pz = pt.z + laneRightZ;
    const py = getTerrainGroundHeight(px, pz) + 0.26;
    const travelled = startDist - distFromNorthEnd;
    const hazardActive = t >= 74.0 ? (Math.sin(t * 7.8 + idx) > 0 ? 1 : 0.15) : 0;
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
    const rise = easeOutBack(smoothstep(item.appearAtSeconds, item.appearAtSeconds + 0.85, t));
    const visible = t >= item.appearAtSeconds - 0.05;
    const focusOn =
      smoothstep(item.focusStart, item.focusStart + 0.35, t) *
      (1 - smoothstep(item.focusEnd - 0.2, item.focusEnd + 0.35, t));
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
