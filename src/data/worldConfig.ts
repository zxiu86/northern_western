import { BridgeId, RegionId } from '../api/APIContract';

export interface Point2D {
  x: number;
  z: number;
}

export interface RegionDefinition {
  id: RegionId;
  nameEn: string;
  nameAr: string;
  cameraFocus: { x: number; y: number; z: number };
  cameraPosition: { x: number; y: number; z: number };
}

export interface BridgeZoneDefinition {
  id: BridgeId;
  name: string;
  kind: 'main';
  centerX: number;
  centerZ: number;
  /** Unit tangent along North -> South bridge span */
  axisX: number;
  axisZ: number;
  /** Yaw rotation so local +Z aligns with North -> South axis */
  rotationY: number;
  deckWidth: number;
  roadwayWidth: number;
  deckLength: number;
  deckElevation: number;
  northEnd: Point2D;
  southEnd: Point2D;
  /** Strict non-buildable exclusion box enforced by Core for urban elements */
  exclusionBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export type RoadTier = 'highway' | 'arterial' | 'secondary' | 'local';

export interface RoadPolylineDef {
  id: string;
  region: RegionId;
  tier: RoadTier;
  width: number;
  points: Point2D[];
  closed?: boolean;
}

export interface RoundaboutDef {
  id: string;
  region: RegionId;
  center: Point2D;
  radius: number;
  roadWidth: number;
  hasIslandPlaza?: boolean;
}

export interface CheckpointSlotDef {
  slotId: string;
  bridgeId: BridgeId;
  side: 'south';
  roleKind: 'post' | 'vehicle' | 'soldier';
  region: RegionId;
  x: number;
  z: number;
  rotationY: number;
  width: number;
  depth: number;
  isMainBridge: boolean;
}

export const WORLD_DIMENSIONS = {
  /** 1600m x 1250m = 2.00 km² primary world canvas */
  playableHalfWidth: 800,
  playableHalfDepth: 625,
  playableAreaSqM: 1600 * 1250,
  /** Extended outer terrain bowl so aerial/horizon camera views never show void */
  terrainWidth: 2400,
  terrainDepth: 2000,
  waterSurfaceY: -0.55,
  baseBankY: 1.4,
};

/**
 * Smooth, natural winding river centerline Z(x) dividing South River City from the open North Reserve.
 */
export function getRiverCenterZ(x: number): number {
  return 38 * Math.sin(x * 0.0038 + 0.35) + 14 * Math.sin(x * 0.0085 - 0.6);
}

/**
 * First derivative dZ/dX of the river centerline for perpendicular bridge alignment.
 */
export function getRiverSlope(x: number): number {
  return (
    38 * 0.0038 * Math.cos(x * 0.0038 + 0.35) +
    14 * 0.0085 * Math.cos(x * 0.0085 - 0.6)
  );
}

/**
 * Non-uniform natural river half-width (total channel width varies ~42m to ~72m).
 */
export function getRiverHalfWidth(x: number): number {
  return 28 + 5.5 * Math.sin(x * 0.0052 + 1.1) + 2.5 * Math.cos(x * 0.011);
}

/**
 * Outer bank terrace half-width beyond water edge.
 */
export function getRiverBankHalfWidth(x: number): number {
  return getRiverHalfWidth(x) + 13;
}

function createBridgeSpec(
  id: BridgeId,
  name: string,
  centerX: number,
  roadwayWidth: number,
  sidewalkTotal: number
): BridgeZoneDefinition {
  const deckWidth = Number((roadwayWidth + sidewalkTotal).toFixed(2));
  const centerZ = Number(getRiverCenterZ(centerX).toFixed(2));
  const slope = getRiverSlope(centerX);
  // River tangent T = (1, slope); perpendicular North->South unit vector N = normalize(-slope, 1)
  const len = Math.hypot(-slope, 1);
  const axisX = -slope / len;
  const axisZ = 1 / len;
  const rotationY = Math.atan2(axisX, axisZ);

  const riverHalfW = getRiverHalfWidth(centerX);
  const halfSpan = Math.round(riverHalfW + 22);
  const deckLength = halfSpan * 2;

  const northEnd = {
    x: Number((centerX - axisX * halfSpan).toFixed(2)),
    z: Number((centerZ - axisZ * halfSpan).toFixed(2)),
  };
  const southEnd = {
    x: Number((centerX + axisX * halfSpan).toFixed(2)),
    z: Number((centerZ + axisZ * halfSpan).toFixed(2)),
  };

  const padX = Math.abs(axisX) * halfSpan + deckWidth * 0.65 + 4;
  const padZ = Math.abs(axisZ) * halfSpan + deckWidth * 0.65 + 4;

  return {
    id,
    name,
    kind: 'main',
    centerX,
    centerZ,
    axisX: Number(axisX.toFixed(5)),
    axisZ: Number(axisZ.toFixed(5)),
    rotationY: Number(rotationY.toFixed(5)),
    deckWidth,
    roadwayWidth,
    deckLength,
    deckElevation: WORLD_DIMENSIONS.baseBankY,
    northEnd,
    southEnd,
    exclusionBounds: {
      minX: Number((centerX - padX).toFixed(2)),
      maxX: Number((centerX + padX).toFixed(2)),
      minZ: Number((centerZ - padZ).toFixed(2)),
      maxZ: Number((centerZ + padZ).toFixed(2)),
    },
  };
}

export const BRIDGE_ZONES: BridgeZoneDefinition[] = [
  createBridgeSpec('bridge-center', 'Grand River Crossing Bridge', 20, 16.0, 3.4),
];

export const MAIN_BRIDGE = BRIDGE_ZONES[0];

export function offsetAlongBridge(
  bridge: BridgeZoneDefinition,
  side: 'north' | 'south',
  distPastEnd: number,
  lateralRightOffset: number
): Point2D {
  const dir = side === 'north' ? -1 : 1;
  const end = side === 'north' ? bridge.northEnd : bridge.southEnd;
  const rightX = bridge.axisZ;
  const rightZ = -bridge.axisX;
  return {
    x: Number((end.x + bridge.axisX * dir * distPastEnd + rightX * lateralRightOffset).toFixed(2)),
    z: Number((end.z + bridge.axisZ * dir * distPastEnd + rightZ * lateralRightOffset).toFixed(2)),
  };
}

export const REGIONS: RegionDefinition[] = [
  {
    id: 'south',
    nameEn: 'River City',
    nameAr: 'مدينة النهر',
    cameraFocus: { x: 10, y: 2, z: 310 },
    cameraPosition: { x: -45, y: 245, z: 685 },
  },
  {
    id: 'north',
    nameEn: 'North Reserve & International Highway',
    nameAr: 'الضفة الشمالية والطريق الدولي',
    cameraFocus: { x: 110, y: 2, z: -360 },
    cameraPosition: { x: 240, y: 230, z: 90 },
  },
];

// ---------------------------------------------------------------------------
// Organic Curved Span Generator for South City Planimetric Road Network
// ---------------------------------------------------------------------------
function roundPt(x: number, z: number): Point2D {
  return { x: Number(x.toFixed(1)), z: Number(z.toFixed(1)) };
}

function buildCurvedSpan(a: Point2D, b: Point2D, bowMeters: number, steps = 3): Point2D[] {
  const pts: Point2D[] = [a];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const offset = bowMeters * Math.sin(Math.PI * t);
    pts.push(roundPt(a.x + dx * t + nx * offset, a.z + dz * t + nz * offset));
  }
  pts.push(b);
  return pts;
}

function chainSpans(spans: Point2D[][]): Point2D[] {
  const out: Point2D[] = [];
  for (const s of spans) {
    for (let i = 0; i < s.length; i++) {
      if (out.length > 0 && i === 0) continue;
      out.push(s[i]);
    }
  }
  return out;
}

// North Bank International Expressway Anchor (straight to northern edge of world)
export const NORTH_HIGHWAY_START = offsetAlongBridge(MAIN_BRIDGE, 'north', 0, 0);
export const NORTH_HIGHWAY_END = offsetAlongBridge(MAIN_BRIDGE, 'north', 985, 0);

// South Roundabout Hubs
const RB_GATEWAY = offsetAlongBridge(MAIN_BRIDGE, 'south', 112, 0);
const RB_WEST_HARBOR: Point2D = { x: -455, z: 235 };
const RB_MID_CIVIC: Point2D = { x: 24, z: 385 };
const RB_EAST_GARDEN: Point2D = { x: 475, z: 265 };

// South Corniche Row (follows riverfront safely south of riverbank promenade)
const J_CORN_W: Point2D = { x: -715, z: 96 };
const J_CORN_NW: Point2D = { x: -475, z: 92 };
const J_CORN_CW: Point2D = { x: -230, z: 108 };
const J_CORN_CE: Point2D = { x: 245, z: 162 };
const J_CORN_NE: Point2D = { x: 505, z: 138 };
const J_CORN_E: Point2D = { x: 715, z: 122 };

// Shared Internal T-Anchors along Collector Corridors
const J_CW_MID_TOP: Point2D = { x: -232, z: 188 };
const J_SPINE_NW: Point2D = { x: -8, z: 226 };
const J_SPINE_NE: Point2D = { x: 1, z: 256 };
const J_CE_MID_TOP: Point2D = { x: 250, z: 224 };

// Row 2 Mid-Upper Collector Junctions
const J_W_HARBOR_NW: Point2D = { x: -706, z: 205 };
const J_OUTER_W: Point2D = { x: -695, z: 315 };
const J_CW_MID: Point2D = { x: -235, z: 268 };
const J_SPINE_N: Point2D = { x: 8, z: 282 };
const J_CE_MID: Point2D = { x: 255, z: 288 };
const J_E_CORN_NE: Point2D = { x: 711, z: 220 };
const J_OUTER_E: Point2D = { x: 705, z: 318 };

// Row 3 Mid-Lower Collector Junctions
const J_OUTER_WSW: Point2D = { x: -620, z: 428 };
const J_W_MID: Point2D = { x: -468, z: 382 };
const J_CW_LOW: Point2D = { x: -242, z: 422 };
const J_CE_LOW: Point2D = { x: 265, z: 425 };
const J_E_MID: Point2D = { x: 495, z: 396 };
const J_E_OUTER_ARC: Point2D = { x: 642, z: 422 };

// Shared Internal T-Anchors in Lower Half
const J_CW_LOWER_MID: Point2D = { x: -245, z: 492 };
const J_SPINE_S: Point2D = { x: 21, z: 488 };
const J_CE_LOWER_MID: Point2D = { x: 271, z: 492 };
const J_E_MID_LOW: Point2D = { x: 516, z: 446 };

// Row 4 Outer Southern Crescent
const J_OUTER_SW: Point2D = { x: -512, z: 506 };
const J_OUTER_SCW: Point2D = { x: -248, z: 558 };
const J_OUTER_C: Point2D = { x: 16, z: 575 };
const J_OUTER_SCE: Point2D = { x: 278, z: 554 };
const J_OUTER_SE: Point2D = { x: 536, z: 494 };

export const ROAD_ROUNDABOUTS: RoundaboutDef[] = [
  { id: 'south-gateway-roundabout', region: 'south', center: RB_GATEWAY, radius: 26, roadWidth: 14, hasIslandPlaza: true },
  { id: 'south-west-harbor-hub', region: 'south', center: RB_WEST_HARBOR, radius: 19, roadWidth: 11.5, hasIslandPlaza: true },
  { id: 'south-civic-mid-hub', region: 'south', center: RB_MID_CIVIC, radius: 21, roadWidth: 13, hasIslandPlaza: true },
  { id: 'south-east-garden-hub', region: 'south', center: RB_EAST_GARDEN, radius: 19, roadWidth: 11.5, hasIslandPlaza: true },
];

export const ROAD_POLYLINES: RoadPolylineDef[] = [
  // =========================================================================
  // NORTH BANK: SINGLE STRAIGHT INTERNATIONAL EXPRESSWAY TO HORIZON
  // =========================================================================
  {
    id: 'north-international-highway',
    region: 'north',
    tier: 'highway',
    width: 24,
    points: [
      NORTH_HIGHWAY_START,
      offsetAlongBridge(MAIN_BRIDGE, 'north', 140, 0),
      offsetAlongBridge(MAIN_BRIDGE, 'north', 420, 0),
      offsetAlongBridge(MAIN_BRIDGE, 'north', 700, 0),
      NORTH_HIGHWAY_END,
    ],
  },

  // =========================================================================
  // SOUTH CITY: CLEAN ORGANIC INTEGRATED URBAN NETWORK
  // =========================================================================
  {
    id: 'south-main-bridge-approach',
    region: 'south',
    tier: 'arterial',
    width: 16,
    points: [
      offsetAlongBridge(MAIN_BRIDGE, 'south', 0, 0),
      offsetAlongBridge(MAIN_BRIDGE, 'south', 48, 0),
      RB_GATEWAY,
    ],
  },
  {
    id: 'south-civic-spine',
    region: 'south',
    tier: 'arterial',
    width: 15,
    points: chainSpans([
      buildCurvedSpan(RB_GATEWAY, J_SPINE_NW, 0, 2),
      [J_SPINE_NW, J_SPINE_NE, J_SPINE_N],
      buildCurvedSpan(J_SPINE_N, RB_MID_CIVIC, 8, 3),
      buildCurvedSpan(RB_MID_CIVIC, J_SPINE_S, -6, 3),
      buildCurvedSpan(J_SPINE_S, J_OUTER_C, -4, 2),
    ]),
  },
  {
    id: 'south-corniche-boulevard',
    region: 'south',
    tier: 'arterial',
    width: 14.5,
    points: chainSpans([
      buildCurvedSpan(J_CORN_W, J_CORN_NW, -10, 4),
      buildCurvedSpan(J_CORN_NW, J_CORN_CW, -8, 4),
      buildCurvedSpan(J_CORN_CW, RB_GATEWAY, 10, 4),
      buildCurvedSpan(RB_GATEWAY, J_CORN_CE, 10, 4),
      buildCurvedSpan(J_CORN_CE, J_CORN_NE, -12, 4),
      buildCurvedSpan(J_CORN_NE, J_CORN_E, -8, 3),
    ]),
  },
  {
    id: 'south-outer-crescent',
    region: 'south',
    tier: 'arterial',
    width: 14,
    points: chainSpans([
      buildCurvedSpan(J_CORN_W, J_W_HARBOR_NW, 5, 2),
      buildCurvedSpan(J_W_HARBOR_NW, J_OUTER_W, 8, 2),
      buildCurvedSpan(J_OUTER_W, J_OUTER_WSW, 12, 3),
      buildCurvedSpan(J_OUTER_WSW, J_OUTER_SW, 10, 2),
      buildCurvedSpan(J_OUTER_SW, J_OUTER_SCW, 14, 4),
      buildCurvedSpan(J_OUTER_SCW, J_OUTER_C, 12, 4),
      buildCurvedSpan(J_OUTER_C, J_OUTER_SCE, 12, 4),
      buildCurvedSpan(J_OUTER_SCE, J_OUTER_SE, 14, 4),
      buildCurvedSpan(J_OUTER_SE, J_E_OUTER_ARC, 10, 2),
      buildCurvedSpan(J_E_OUTER_ARC, J_OUTER_E, 10, 3),
      buildCurvedSpan(J_OUTER_E, J_E_CORN_NE, 8, 2),
      buildCurvedSpan(J_E_CORN_NE, J_CORN_E, 6, 2),
    ]),
  },

  // --- Secondary Collectors (Sweeping Cross-Town & Radial Boulevards) ---
  {
    id: 'south-west-harbor-collector',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: chainSpans([
      buildCurvedSpan(J_CORN_NW, RB_WEST_HARBOR, -7, 3),
      buildCurvedSpan(RB_WEST_HARBOR, J_W_MID, 10, 3),
      buildCurvedSpan(J_W_MID, J_OUTER_SW, -8, 3),
    ]),
  },
  {
    id: 'south-mid-cross-west',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: chainSpans([
      buildCurvedSpan(J_OUTER_W, RB_WEST_HARBOR, -10, 4),
      buildCurvedSpan(RB_WEST_HARBOR, J_CW_MID, -8, 4),
      buildCurvedSpan(J_CW_MID, J_SPINE_N, 10, 4),
    ]),
  },
  {
    id: 'south-mid-cross-east',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: chainSpans([
      buildCurvedSpan(J_SPINE_N, J_CE_MID, 10, 4),
      buildCurvedSpan(J_CE_MID, RB_EAST_GARDEN, -8, 4),
      buildCurvedSpan(RB_EAST_GARDEN, J_OUTER_E, -10, 4),
    ]),
  },
  {
    id: 'south-east-garden-collector',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: chainSpans([
      buildCurvedSpan(J_CORN_NE, RB_EAST_GARDEN, 8, 3),
      buildCurvedSpan(RB_EAST_GARDEN, J_E_MID, -10, 3),
      [J_E_MID, J_E_MID_LOW],
      buildCurvedSpan(J_E_MID_LOW, J_OUTER_SE, 6, 2),
    ]),
  },
  {
    id: 'south-west-park-collector',
    region: 'south',
    tier: 'secondary',
    width: 10.5,
    points: chainSpans([
      [J_CORN_CW, J_CW_MID_TOP],
      buildCurvedSpan(J_CW_MID_TOP, J_CW_MID, 4, 2),
      buildCurvedSpan(J_CW_MID, J_CW_LOW, -8, 3),
      [J_CW_LOW, J_CW_LOWER_MID],
      buildCurvedSpan(J_CW_LOWER_MID, J_OUTER_SCW, 5, 2),
    ]),
  },
  {
    id: 'south-east-terrace-collector',
    region: 'south',
    tier: 'secondary',
    width: 10.5,
    points: chainSpans([
      [J_CORN_CE, J_CE_MID_TOP],
      buildCurvedSpan(J_CE_MID_TOP, J_CE_MID, -4, 2),
      buildCurvedSpan(J_CE_MID, J_CE_LOW, 8, 3),
      [J_CE_LOW, J_CE_LOWER_MID],
      buildCurvedSpan(J_CE_LOWER_MID, J_OUTER_SCE, -5, 2),
    ]),
  },
  {
    id: 'south-central-crescent-arc',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: chainSpans([
      buildCurvedSpan(J_W_MID, J_CW_LOW, 10, 4),
      buildCurvedSpan(J_CW_LOW, RB_MID_CIVIC, -8, 4),
      buildCurvedSpan(RB_MID_CIVIC, J_CE_LOW, -8, 4),
      buildCurvedSpan(J_CE_LOW, J_E_MID, 10, 4),
    ]),
  },

  // --- Curved Local Urban Streets (covering interior blocks smoothly) ---
  {
    id: 'south-west-cove-lane',
    region: 'south',
    tier: 'local',
    width: 8,
    points: buildCurvedSpan(J_W_HARBOR_NW, RB_WEST_HARBOR, -12, 4),
  },
  {
    id: 'south-garden-west-lane',
    region: 'south',
    tier: 'local',
    width: 8,
    points: buildCurvedSpan(J_CW_MID_TOP, J_SPINE_NW, 10, 4),
  },
  {
    id: 'south-garden-east-lane',
    region: 'south',
    tier: 'local',
    width: 8,
    points: buildCurvedSpan(J_SPINE_NE, J_CE_MID_TOP, -10, 4),
  },
  {
    id: 'south-east-cove-lane',
    region: 'south',
    tier: 'local',
    width: 8,
    points: buildCurvedSpan(RB_EAST_GARDEN, J_E_CORN_NE, -12, 4),
  },
  {
    id: 'south-harbor-meadow-lane',
    region: 'south',
    tier: 'local',
    width: 8,
    points: buildCurvedSpan(J_OUTER_WSW, J_W_MID, -11, 3),
  },
  {
    id: 'south-meadow-south-arc',
    region: 'south',
    tier: 'local',
    width: 8,
    points: chainSpans([
      buildCurvedSpan(J_CW_LOWER_MID, J_SPINE_S, 10, 4),
      buildCurvedSpan(J_SPINE_S, J_CE_LOWER_MID, 10, 4),
      buildCurvedSpan(J_CE_LOWER_MID, J_E_MID_LOW, -10, 4),
    ]),
  },
  {
    id: 'south-east-orchard-lane',
    region: 'south',
    tier: 'local',
    width: 8,
    points: buildCurvedSpan(J_E_MID, J_E_OUTER_ARC, -11, 3),
  },
];

function buildCheckpointSlots(): CheckpointSlotDef[] {
  const bridge = MAIN_BRIDGE;
  const halfRoad = bridge.roadwayWidth / 2;
  const outwardYaw = bridge.rotationY;

  const postPos = offsetAlongBridge(bridge, 'south', 21, halfRoad + 3.6);
  const vehPos = offsetAlongBridge(bridge, 'south', 30, -(halfRoad + 4.4));
  const soldier1Pos = offsetAlongBridge(bridge, 'south', 12.5, halfRoad + 1.8);
  const soldier2Pos = offsetAlongBridge(bridge, 'south', 22.0, -(halfRoad + 1.85));

  return [
    {
      slotId: `checkpoint-post-${bridge.id}-south`,
      bridgeId: bridge.id,
      side: 'south',
      roleKind: 'post',
      region: 'south',
      x: postPos.x,
      z: postPos.z,
      rotationY: Number(outwardYaw.toFixed(4)),
      width: 6.2,
      depth: 8.2,
      isMainBridge: true,
    },
    {
      slotId: `checkpoint-vehicle-${bridge.id}-south`,
      bridgeId: bridge.id,
      side: 'south',
      roleKind: 'vehicle',
      region: 'south',
      x: vehPos.x,
      z: vehPos.z,
      rotationY: Number((outwardYaw + 0.26).toFixed(4)),
      width: 4.0,
      depth: 7.0,
      isMainBridge: true,
    },
    {
      slotId: `checkpoint-soldier-${bridge.id}-south-1`,
      bridgeId: bridge.id,
      side: 'south',
      roleKind: 'soldier',
      region: 'south',
      x: soldier1Pos.x,
      z: soldier1Pos.z,
      rotationY: Number((outwardYaw - 0.35).toFixed(4)),
      width: 1.4,
      depth: 1.4,
      isMainBridge: true,
    },
    {
      slotId: `checkpoint-soldier-${bridge.id}-south-2`,
      bridgeId: bridge.id,
      side: 'south',
      roleKind: 'soldier',
      region: 'south',
      x: soldier2Pos.x,
      z: soldier2Pos.z,
      rotationY: Number((outwardYaw + 0.48).toFixed(4)),
      width: 1.4,
      depth: 1.4,
      isMainBridge: true,
    },
  ];
}

export const CHECKPOINT_SLOTS: CheckpointSlotDef[] = buildCheckpointSlots();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/**
 * Continuous, deterministic terrain height function for the 2 km² world.
 * North bank stays open & smoothly contoured, graded flat along the International Highway;
 * outer perimeter rises very gently well past city limits without sudden walls or spotlight rings.
 */
export function getTerrainGroundHeight(x: number, z: number): number {
  const riverZ = getRiverCenterZ(x);
  const dz = z - riverZ;
  const absDz = Math.abs(dz);
  const riverHalfW = getRiverHalfWidth(x);
  const bankHalfW = riverHalfW + 14;

  // 1. River channel depression & embankment transition
  if (absDz < riverHalfW) {
    const norm = absDz / riverHalfW;
    return -3.6 * (1 - norm * norm) - 0.65;
  }

  const bankAlpha = smoothstep(riverHalfW, bankHalfW, absDz);

  // 2. Gentle, open natural valley elevation across North Reserve & South River City
  const isNorth = dz < 0;
  const distPastBank = Math.max(0, absDz - bankHalfW);

  let regionalHeight = WORLD_DIMENSIONS.baseBankY;
  if (isNorth) {
    const northSlope = Math.min(distPastBank / 620, 1) * 1.1;
    const undulation = Math.sin(x * 0.0065 + 0.4) * Math.cos(z * 0.0075) * 0.28;
    regionalHeight = WORLD_DIMENSIONS.baseBankY + northSlope + undulation;
  } else {
    const southSlope = Math.min(distPastBank / 540, 1) * 0.85;
    const undulation = Math.cos(x * 0.0065 - 0.5) * Math.sin(z * 0.0075) * 0.25;
    regionalHeight = WORLD_DIMENSIONS.baseBankY + southSlope + undulation;
  }

  // 3. Level the North International Highway & South Bridge Approach at baseBankY (1.4m)
  const dHighway = distToSegment(
    x,
    z,
    NORTH_HIGHWAY_START.x,
    NORTH_HIGHWAY_START.z,
    NORTH_HIGHWAY_END.x,
    NORTH_HIGHWAY_END.z
  );
  if (dHighway < 34) {
    const hwBlend = 1 - smoothstep(16, 34, dHighway);
    regionalHeight = regionalHeight * (1 - hwBlend) + WORLD_DIMENSIONS.baseBankY * hwBlend;
  }

  const southFar = offsetAlongBridge(MAIN_BRIDGE, 'south', 58, 0);
  const dSouthApproach = distToSegment(
    x,
    z,
    MAIN_BRIDGE.southEnd.x,
    MAIN_BRIDGE.southEnd.z,
    southFar.x,
    southFar.z
  );
  if (dSouthApproach < 28) {
    const approachBlend = 1 - smoothstep(14, 28, dSouthApproach);
    regionalHeight = regionalHeight * (1 - approachBlend) + WORLD_DIMENSIONS.baseBankY * approachBlend;
  }

  // 4. Very gentle distant rolling horizon beyond playable bounds (keeps North Highway flat)
  const ellipticalDist = Math.hypot(x / 940, z / 740);
  if (ellipticalDist > 1.04) {
    const highwayCorridorMask = dHighway < 42 ? smoothstep(20, 42, dHighway) : 1;
    const hillFactor = smoothstep(1.04, 1.5, ellipticalDist) * highwayCorridorMask;
    const ridgeWave =
      Math.sin(x * 0.007) * Math.cos(z * 0.008) * 2.6 +
      Math.sin(x * 0.014 + 1.1) * 1.2;
    regionalHeight += hillFactor * (7.5 + ridgeWave);
  }

  return Number((WORLD_DIMENSIONS.waterSurfaceY * (1 - bankAlpha) + regionalHeight * bankAlpha).toFixed(3));
}
