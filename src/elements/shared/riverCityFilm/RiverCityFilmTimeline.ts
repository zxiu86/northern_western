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
import {
  BASE_WATERFRONT_HOUSE_TEMPLATE,
  HouseGroupLayoutConfig,
  computeFrontGateEmergenceCamera,
  solveFrontGateOrientation,
} from '../../../world/HouseGateSolver';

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
  | 'river-city-pullback';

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
    endSeconds: 77.5,
    titleAr: 'أزمة الجسر والإمداد · ٤ أيام',
    captionAr: 'بس أكو مشكلة: بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل',
  },
  {
    id: 'tomorrow-hook',
    startSeconds: 77.5,
    endSeconds: 85.0,
    titleAr: 'خطة الغد',
    captionAr: 'باجر راح أراويكم شنو راح نسوي. تابع، حتى لا يروح بيتك لغيرك',
  },
  {
    id: 'river-city-pullback',
    startSeconds: 85.0,
    endSeconds: RIVER_CITY_FILM_DURATION_SECONDS,
    titleAr: 'مشهد ختامي · المدينة والنهر',
    captionAr: 'مدينة النهر والحي الأول بانتظار أصحابها',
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

const HERO_HOUSE_RAW = {
  x: BASE_WATERFRONT_HOUSE_TEMPLATE[0].x,
  z: BASE_WATERFRONT_HOUSE_TEMPLATE[0].z,
  yaw: solveFrontGateOrientation(
    BASE_WATERFRONT_HOUSE_TEMPLATE[0].x,
    BASE_WATERFRONT_HOUSE_TEMPLATE[0].z,
    'south'
  ).yaw,
};

export const WATERFRONT_HOUSES: readonly WaterfrontHouseSpec[] = BASE_WATERFRONT_HOUSE_TEMPLATE.map(
  (tpl) => {
    const gate = solveFrontGateOrientation(tpl.x, tpl.z, 'south');
    return {
      id: tpl.id,
      index: tpl.index,
      archetype: tpl.archetype,
      x: tpl.x,
      y: getTerrainGroundHeight(tpl.x, tpl.z),
      z: tpl.z,
      yaw: gate.yaw,
      scale: tpl.scale,
      wallHex: tpl.wallHex,
      accentHex: tpl.accentHex,
      roofHex: tpl.roofHex,
      emergeAtSeconds: tpl.emergeAtSeconds,
    };
  }
);

export const HERO_HOUSE_1_SPEC = WATERFRONT_HOUSES[0];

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

const PULLBACK_START_SECONDS = 85.0;

function localToWorldOnHouse(
  h: Pick<WaterfrontHouseSpec, 'x' | 'y' | 'z' | 'yaw' | 'scale'>,
  lx: number,
  ly: number,
  lz: number
): Vec3 {
  const c = Math.cos(h.yaw);
  const s = Math.sin(h.yaw);
  const wx = h.x + (lx * c + lz * s) * h.scale;
  const wz = h.z + (-lx * s + lz * c) * h.scale;
  const wy = h.y + ly * h.scale;
  return {
    x: Number(wx.toFixed(2)),
    y: Number(wy.toFixed(2)),
    z: Number(wz.toFixed(2)),
  };
}

function buildKeyframesForHouses(
  houses: readonly WaterfrontHouseSpec[],
  isRelocated: boolean,
  viewportAspect: number
): {
  keyframes: CameraKeyframe[];
  pullbackStartPos: Vec3;
  pullbackTarget: Vec3;
  pullbackFov: number;
} {
  const h1 = houses[0] ?? HERO_HOUSE_1_SPEC;
  const emergence = computeFrontGateEmergenceCamera(houses, viewportAspect);

  // Front-door plaque sits at local (-1.05, 2.98, 2.48) on Hero House #1 facing local +Z
  const doorPlaqueTarget = localToWorldOnHouse(h1, -1.05, 2.95, 2.48);
  const houseCenterTarget = { x: h1.x, y: h1.y + 3.6, z: h1.z };

  const p345 = localToWorldOnHouse(h1, 22, 48, 80);
  const p380 = localToWorldOnHouse(h1, 10, 23, 50);
  const p415 = localToWorldOnHouse(h1, 2.8, 12.2, 29.5);
  const p450 = localToWorldOnHouse(h1, -0.4, 7.1, 18.2);
  const p482 = localToWorldOnHouse(h1, -1.25, 3.9, 10.6);
  const p528 = localToWorldOnHouse(h1, -3.4, 4.2, 11.4);
  const p555 = localToWorldOnHouse(h1, 3.5, 11.8, 28.5);

  const p595: Vec3 = {
    x: Number(lerp(p555.x, emergence.position.x, 0.56).toFixed(2)),
    y: Number(lerp(p555.y, emergence.position.y, 0.54).toFixed(2)),
    z: Number(lerp(p555.z, emergence.position.z, 0.56).toFixed(2)),
  };
  const t595: Vec3 = {
    x: Number(lerp(h1.x, emergence.target.x, 0.72).toFixed(2)),
    y: Number((emergence.centroid.y + 4.4).toFixed(2)),
    z: Number(lerp(h1.z, emergence.target.z, 0.72).toFixed(2)),
  };

  const bridgeTargetX = 20;
  const bridgeTargetZ = -32;
  const p685: Vec3 = isRelocated
    ? {
        x: Number(lerp(emergence.position.x, -24, 0.38).toFixed(2)),
        y: Number(Math.max(46, emergence.position.y * 0.86).toFixed(2)),
        z: Number(lerp(emergence.position.z, 105, 0.36).toFixed(2)),
      }
    : { x: -94, y: 52, z: 184 };
  const t685: Vec3 = isRelocated
    ? {
        x: Number(lerp(emergence.target.x, bridgeTargetX, 0.42).toFixed(2)),
        y: 6.0,
        z: Number(lerp(emergence.target.z, bridgeTargetZ, 0.42).toFixed(2)),
      }
    : { x: -72, y: 6.0, z: 62 };

  const pullbackTarget: Vec3 = isRelocated
    ? {
        x: Number(((emergence.centroid.x + 10) * 0.45).toFixed(2)),
        y: 5.0,
        z: Number(((emergence.centroid.z - 20) * 0.42).toFixed(2)),
      }
    : { x: -62, y: 5.0, z: 26 };

  const pullbackStartPos: Vec3 = isRelocated
    ? {
        x: Number((pullbackTarget.x - 18).toFixed(2)),
        y: 62,
        z: Number((pullbackTarget.z + 185).toFixed(2)),
      }
    : { x: -62, y: 48, z: 186 };

  const keyframes: CameraKeyframe[] = [
    // 0.00 - 8.50: Act I — Cinematic golden-sunset sweep over the bustling South skyline
    { t: 0.0, pos: { x: -248, y: 108, z: 368 }, target: { x: 26, y: 30, z: 152 }, fov: 46 },
    { t: 5.0, pos: { x: -102, y: 122, z: 388 }, target: { x: 64, y: 30, z: 142 }, fov: 46 },
    // 8.50 - 21.00: Act II — 7-day countdown & unknown kingdom mood over South skyline
    { t: 10.5, pos: { x: 74, y: 132, z: 364 }, target: { x: 18, y: 24, z: 102 }, fov: 47 },
    { t: 16.0, pos: { x: 176, y: 134, z: 286 }, target: { x: -24, y: 20, z: 92 }, fov: 47 },
    { t: 21.0, pos: { x: 108, y: 120, z: 234 }, target: { x: -62, y: 14, z: 102 }, fov: 46 },
    // 21.00 - 34.50: Act III — Extended city vanish (21.8 -> 30.0s) + empty-city vista pause (30.0 -> 34.5s)
    { t: 25.5, pos: { x: 12, y: 92, z: 206 }, target: { x: lerp(-84, h1.x, 0.45), y: 10, z: lerp(96, h1.z, 0.45) }, fov: 45 },
    { t: 30.0, pos: { x: lerp(-42, p345.x, 0.52), y: 74, z: lerp(186, p345.z, 0.52) }, target: { x: lerp(-98, h1.x, 0.78), y: 6.5, z: lerp(82, h1.z, 0.78) }, fov: 45 },
    { t: 34.5, pos: p345, target: houseCenterTarget, fov: 44 },
    // 34.50 - 55.50: Act IV–VI — Fluid front-gate approach toward Hero House #1 & "اسمك هنا" door plaque
    { t: 38.0, pos: p380, target: houseCenterTarget, fov: 43 },
    { t: 41.5, pos: p415, target: { x: h1.x, y: h1.y + 3.9, z: h1.z }, fov: 41 },
    { t: 45.0, pos: p450, target: doorPlaqueTarget, fov: 39 },
    { t: 48.2, pos: p482, target: doorPlaqueTarget, fov: 37 },
    { t: 52.8, pos: p528, target: doorPlaqueTarget, fov: 38 },
    // 55.50 - 68.50: Act VII — Front-gate-aligned emergence framing showing ALL 10 houses & front gates
    { t: 55.5, pos: p555, target: { x: lerp(h1.x, emergence.target.x, 0.35), y: h1.y + 4.4, z: lerp(h1.z, emergence.target.z, 0.35) }, fov: 42 },
    { t: 59.5, pos: p595, target: t595, fov: 46 },
    { t: 64.5, pos: emergence.position, target: emergence.target, fov: emergence.fov },
    { t: 68.5, pos: p685, target: t685, fov: 46 },
    // 68.50 - 77.50: Act VIII — Bridge warning barrier & halted food supply convoy
    { t: 72.5, pos: { x: -24, y: 29, z: 82 }, target: { x: 18, y: 6.0, z: -26 }, fov: 44 },
    { t: 77.5, pos: { x: 2, y: 26, z: 62 }, target: { x: 20, y: 5.5, z: -36 }, fov: 44 },
    // 77.50 - 85.00: Act IX — Align toward River, Bridge & 10-House Neighborhood
    {
      t: 81.5,
      pos: {
        x: Number(lerp(2, pullbackStartPos.x, 0.65).toFixed(2)),
        y: Number(lerp(26, pullbackStartPos.y, 0.62).toFixed(2)),
        z: Number(lerp(62, pullbackStartPos.z, 0.65).toFixed(2)),
      },
      target: {
        x: Number(lerp(20, pullbackTarget.x, 0.68).toFixed(2)),
        y: 5.2,
        z: Number(lerp(-36, pullbackTarget.z, 0.68).toFixed(2)),
      },
      fov: 46,
    },
    { t: 85.0, pos: pullbackStartPos, target: pullbackTarget, fov: 48 },
  ];

  return {
    keyframes,
    pullbackStartPos,
    pullbackTarget,
    pullbackFov: 48,
  };
}

/**
 * Computes C1-continuous Bessel / weighted quadratic velocity tangent at keyframe `idx`
 * in world-units per second so uneven keyframe intervals never stop, freeze, or overshoot.
 */
function keyframeSlopeAt(
  keyframes: readonly CameraKeyframe[],
  idx: number,
  pick: (k: CameraKeyframe) => number
): number {
  const n = keyframes.length;
  if (n < 2) return 0;
  if (idx <= 0) {
    const dt = Math.max(1e-4, keyframes[1].t - keyframes[0].t);
    return (pick(keyframes[1]) - pick(keyframes[0])) / dt;
  }
  if (idx >= n - 1) {
    const dt = Math.max(1e-4, keyframes[n - 1].t - keyframes[n - 2].t);
    return (pick(keyframes[n - 1]) - pick(keyframes[n - 2])) / dt;
  }
  const dtL = Math.max(1e-4, keyframes[idx].t - keyframes[idx - 1].t);
  const dtR = Math.max(1e-4, keyframes[idx + 1].t - keyframes[idx].t);
  const slopeL = (pick(keyframes[idx]) - pick(keyframes[idx - 1])) / dtL;
  const slopeR = (pick(keyframes[idx + 1]) - pick(keyframes[idx])) / dtR;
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
  keyframes: readonly CameraKeyframe[],
  idx: number,
  u: number,
  span: number,
  pick: (k: CameraKeyframe) => number
): number {
  const k1 = keyframes[idx];
  const k2 = keyframes[Math.min(keyframes.length - 1, idx + 1)];
  const p1 = pick(k1);
  const p2 = pick(k2);
  const v1 = keyframeSlopeAt(keyframes, idx, pick) * span;
  const v2 = keyframeSlopeAt(keyframes, Math.min(keyframes.length - 1, idx + 1), pick) * span;
  return hermiteValue(p1, p2, v1, v2, u);
}

function sampleCameraSpline(
  t: number,
  viewportAspect: number,
  houses: readonly WaterfrontHouseSpec[],
  isRelocated: boolean
): { position: Vec3; target: Vec3; fov: number } {
  const clamped = Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, t));
  const aspect = Number.isFinite(viewportAspect) && viewportAspect > 0.2 ? viewportAspect : 16 / 9;
  const portraitBlend = clamp01((1.15 - aspect) / 0.58);
  const rig = buildKeyframesForHouses(houses, isRelocated, aspect);

  // Final 5 seconds (85.0 -> 90.0s): strict zero-rotation straight backward dolly facing City & River
  if (clamped >= PULLBACK_START_SECONDS) {
    const u = clamp01(
      (clamped - PULLBACK_START_SECONDS) /
        (RIVER_CITY_FILM_DURATION_SECONDS - PULLBACK_START_SECONDS)
    );
    const dx = rig.pullbackStartPos.x - rig.pullbackTarget.x;
    const dy = rig.pullbackStartPos.y - rig.pullbackTarget.y;
    const dz = rig.pullbackStartPos.z - rig.pullbackTarget.z;
    const baseDist = Math.hypot(dx, dy, dz) || 1;
    const dirX = dx / baseDist;
    const dirY = dy / baseDist;
    const dirZ = dz / baseDist;

    const pullDist = 140 * (0.28 * u + 0.72 * u * u);
    const totalDist = (baseDist + pullDist) * (1 + portraitBlend * 0.34);

    return {
      position: {
        x: rig.pullbackTarget.x + dirX * totalDist,
        y: rig.pullbackTarget.y + dirY * totalDist,
        z: rig.pullbackTarget.z + dirZ * totalDist,
      },
      target: { ...rig.pullbackTarget },
      fov: rig.pullbackFov + portraitBlend * 8.0,
    };
  }

  let idx = 0;
  for (let i = 0; i < rig.keyframes.length - 1; i++) {
    if (clamped >= rig.keyframes[i].t) idx = i;
  }
  const k1 = rig.keyframes[idx];
  const k2 = rig.keyframes[Math.min(rig.keyframes.length - 1, idx + 1)];

  const span = Math.max(1e-4, k2.t - k1.t);
  const u = clamp01((clamped - k1.t) / span);

  const px = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.pos.x);
  const py = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.pos.y);
  const pz = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.pos.z);

  const tx = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.target.x);
  const ty = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.target.y);
  const tz = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.target.z);

  const baseFov = sampleHermiteChannel(rig.keyframes, idx, u, span, (k) => k.fov);

  const pullbackFactor = 1 + portraitBlend * 0.34;
  const pos = {
    x: tx + (px - tx) * pullbackFactor,
    y: Math.max(
      getTerrainGroundHeight(px, pz) + 2.5,
      ty + (py - ty) * (1 + portraitBlend * 0.16)
    ),
    z: tz + (pz - tz) * pullbackFactor,
  };
  const fov = baseFov + portraitBlend * 8.0;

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
  viewportAspect = 16 / 9,
  houseGroupLayout?: HouseGroupLayoutConfig | null
): RiverCityFilmFrameState {
  const t = Number.isFinite(timeSeconds)
    ? Math.max(0, Math.min(RIVER_CITY_FILM_DURATION_SECONDS, timeSeconds))
    : 0;
  const isRelocated =
    Boolean(houseGroupLayout) &&
    houseGroupLayout!.mode === 'relocated' &&
    houseGroupLayout!.houses.length === 10;

  const activeHouses: readonly WaterfrontHouseSpec[] = isRelocated
    ? houseGroupLayout!.houses.map((h) => ({
        id: h.id,
        index: h.index,
        archetype: h.archetype,
        x: h.x,
        y: h.y,
        z: h.z,
        yaw: h.yaw,
        scale: h.scale,
        wallHex: h.wallHex,
        accentHex: h.accentHex,
        roofHex: h.roofHex,
        emergeAtSeconds: h.emergeAtSeconds,
      }))
    : WATERFRONT_HOUSES;

  const activeHero = activeHouses[0];
  const scene = getSceneAtTime(t);
  const camera = sampleCameraSpline(t, viewportAspect, activeHouses, isRelocated);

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
  // When Hero House #1 has been visually relocated, clear any static city building right on its footprint.
  let citySum = 0;
  const buildingStates: CityBuildingFrameState[] = CITY_BUILDINGS.map((b) => {
    if (isRelocated && Math.hypot(b.x - activeHero.x, b.z - activeHero.z) < 14.5) {
      return { visible: false, scaleFactor: 0.001, sinkY: -12, opacity: 0 };
    }
    const state = evaluateCityVanishState(b.ringNorm, t);
    citySum += state.opacity;
    return state;
  });
  const cityPresence = CITY_BUILDINGS.length > 0 ? citySum / CITY_BUILDINGS.length : 0;

  // Hero House #1 stays permanently grounded as the sole surviving house
  // Interior warm lamp blooms on "وتصير أول ساكن بيها" (51.8s+) and pulses warmly during Act IX (77.5-82.5s)
  const ownerWelcome = smoothstep(51.5, 53.8, t);
  const followHighlight =
    smoothstep(77.5, 78.7, t) * (1 - smoothstep(81.5, 83.0, t));
  const heroHouse: WaterfrontHouseState = {
    id: activeHero.id,
    index: 1,
    visible: true,
    position: { x: activeHero.x, y: activeHero.y, z: activeHero.z },
    yaw: activeHero.yaw,
    scale: activeHero.scale,
    riseProgress: 1,
    interiorGlow: clamp01(0.28 + ownerWelcome * 0.72),
    highlightPulse: clamp01(followHighlight * (0.6 + 0.4 * Math.sin(t * 4.6))),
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

  // Neighboring 9 Waterfront Houses (Total 10 houses) — emerge smoothly 56.0 -> 64.5s aligned toward nearest streets
  const waterfrontHouses: WaterfrontHouseState[] = activeHouses.slice(1).map((spec) => {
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

  // Bridge Warning ("بعد أربع أيام، هذا الجسر ما راح يبقى مثل ما هو، والأكل ما راح يوصل", 68.5 -> 77.5s)
  const warnIn = smoothstep(69.5, 71.2, t);
  const warnOut = 1 - smoothstep(79.5, 81.2, t);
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

  // Food Supply Trucks approaching bridge from North Highway & halting cleanly at blocked barrier
  const truckWindowIn = smoothstep(68.2, 69.1, t);
  const truckWindowOut = 1 - smoothstep(79.5, 81.2, t);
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
    doorWriting,
    waterfrontHouses,
    bridgeWarning,
    supplyTrucks,
  };
}
