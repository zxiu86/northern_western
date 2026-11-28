import { BridgeId, NeighborhoodId, RegionId } from '../api/APIContract';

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

export interface NeighborhoodDefinition {
  id: NeighborhoodId;
  region: RegionId;
  nameEn: string;
  nameAr: string;
  description: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  elevation: number;
  groundColor: string;
  accentColor: string;
  slotColumns: number;
  slotRows: number;
  /** Optional street-aligned jitter/angle so urban blocks avoid rigid square symmetry */
  blockRotation?: number;
  cameraPosition: { x: number; y: number; z: number };
}

export interface BridgeZoneDefinition {
  id: BridgeId;
  name: string;
  kind: 'main' | 'secondary';
  centerX: number;
  centerZ: number;
  /** Unit tangent along North -> South bridge span */
  axisX: number;
  axisZ: number;
  /** Yaw rotation so local +Z aligns with North -> South axis */
  rotationY: number;
  deckWidth: number;
  deckLength: number;
  deckElevation: number;
  northEnd: Point2D;
  southEnd: Point2D;
  /** Strict non-buildable exclusion box enforced by Core for civilian elements */
  exclusionBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export type RoadTier = 'arterial' | 'secondary' | 'local';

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
  side: 'north' | 'south';
  roleKind: 'post' | 'vehicle' | 'soldier';
  region: RegionId;
  neighborhood: NeighborhoodId;
  x: number;
  z: number;
  rotationY: number;
  width: number;
  depth: number;
}

export const WORLD_DIMENSIONS = {
  /** 1600m x 1250m = 2,000,000 m² = 2.00 km² playable urban world */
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
 * Smooth, natural winding river centerline Z(x) dividing North & South urban regions.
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
  kind: 'main' | 'secondary',
  centerX: number,
  deckWidth: number
): BridgeZoneDefinition {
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
    kind,
    centerX,
    centerZ,
    axisX: Number(axisX.toFixed(5)),
    axisZ: Number(axisZ.toFixed(5)),
    rotationY: Number(rotationY.toFixed(5)),
    deckWidth,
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
  createBridgeSpec('bridge-west', 'West Harbor Steel-Arch Bridge', 'secondary', -460, 12),
  createBridgeSpec('bridge-center', 'Grand Twin-Bank Main Bridge', 'main', 20, 18),
  createBridgeSpec('bridge-east', 'East Corniche Girder Bridge', 'secondary', 480, 12),
];

const WEST_BRIDGE = BRIDGE_ZONES[0];
const CENTER_BRIDGE = BRIDGE_ZONES[1];
const EAST_BRIDGE = BRIDGE_ZONES[2];

function offsetAlongBridge(
  bridge: BridgeZoneDefinition,
  side: 'north' | 'south',
  distPastEnd: number,
  lateralRightOffset: number
): Point2D {
  const dir = side === 'north' ? -1 : 1;
  const end = side === 'north' ? bridge.northEnd : bridge.southEnd;
  // Right-hand perpendicular to axis (axisX, axisZ) is (axisZ, -axisX)
  const rightX = bridge.axisZ;
  const rightZ = -bridge.axisX;
  return {
    x: Number((end.x + bridge.axisX * dir * distPastEnd + rightX * lateralRightOffset).toFixed(2)),
    z: Number((end.z + bridge.axisZ * dir * distPastEnd + rightZ * lateralRightOffset).toFixed(2)),
  };
}

export const REGIONS: RegionDefinition[] = [
  {
    id: 'north',
    nameEn: 'North City',
    nameAr: 'المدينة الشمالية',
    cameraFocus: { x: 0, y: 2, z: -290 },
    cameraPosition: { x: 0, y: 340, z: 120 },
  },
  {
    id: 'south',
    nameEn: 'South City',
    nameAr: 'المدينة الجنوبية',
    cameraFocus: { x: 0, y: 2, z: 290 },
    cameraPosition: { x: 0, y: 340, z: 720 },
  },
];

/**
 * Distinct, non-mirrored urban neighborhoods across North & South regions (~2 km²).
 * Every neighborhood lies cleanly inside an urban road block and outside river/bridge zones.
 */
export const NEIGHBORHOODS: NeighborhoodDefinition[] = [
  // NORTH REGION (Highland terraces & historic urban blocks)
  {
    id: 'north-quiet',
    region: 'north',
    nameEn: 'Quiet Gardens',
    nameAr: 'حي الهدوء',
    description: 'Shaded hillside residences tucked inside curved western terrace avenues.',
    bounds: { minX: -630, maxX: -415, minZ: -445, maxZ: -315 },
    elevation: 2.35,
    groundColor: '#5c7253',
    accentColor: '#7ca982',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: 0.04,
    cameraPosition: { x: -515, y: 95, z: -230 },
  },
  {
    id: 'north-castle',
    region: 'north',
    nameEn: 'Castle Quarter',
    nameAr: 'حي القلعة',
    description: 'Historic limestone citadel terrace overlooking the Main Central Bridge plaza.',
    bounds: { minX: -270, maxX: -75, minZ: -380, maxZ: -275 },
    elevation: 2.85,
    groundColor: '#8d8678',
    accentColor: '#d4a373',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: -0.05,
    cameraPosition: { x: -172, y: 90, z: -185 },
  },
  {
    id: 'north-market',
    region: 'north',
    nameEn: 'Market Square',
    nameAr: 'حي السوق',
    description: 'Bustling merchant avenues and stone-arched shops east of the Citadel spine.',
    bounds: { minX: 75, maxX: 270, minZ: -375, maxZ: -275 },
    elevation: 2.2,
    groundColor: '#9c8c74',
    accentColor: '#e07a5f',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: 0.03,
    cameraPosition: { x: 175, y: 90, z: -185 },
  },
  {
    id: 'north-school',
    region: 'north',
    nameEn: 'Academy District',
    nameAr: 'حي المدارس',
    description: 'Campus courtyards, libraries, and study pavilions north of the East Bridge.',
    bounds: { minX: 395, maxX: 605, minZ: -440, maxZ: -325 },
    elevation: 2.45,
    groundColor: '#6f7e70',
    accentColor: '#6b9080',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: -0.04,
    cameraPosition: { x: 500, y: 95, z: -230 },
  },

  // SOUTH REGION (Coastal corniche, harbor port & arts quarters — distinct non-mirrored layout)
  {
    id: 'south-port',
    region: 'south',
    nameEn: 'Harbor Port',
    nameAr: 'حي الميناء',
    description: 'Working riverfront quays, trade warehouses, and port loop roads.',
    bounds: { minX: -675, maxX: -485, minZ: 185, maxZ: 315 },
    elevation: 1.55,
    groundColor: '#7a7d7d',
    accentColor: '#457b9d',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: 0.06,
    cameraPosition: { x: -580, y: 92, z: 395 },
  },
  {
    id: 'south-palms',
    region: 'south',
    nameEn: 'Palm Oasis',
    nameAr: 'حي النخيل',
    description: 'Sunlit diagonal avenues lined with date palms and courtyard villas.',
    bounds: { minX: -315, maxX: -105, minZ: 245, maxZ: 380 },
    elevation: 1.75,
    groundColor: '#9a8f6e',
    accentColor: '#52b788',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: -0.06,
    cameraPosition: { x: -210, y: 92, z: 465 },
  },
  {
    id: 'south-artists',
    region: 'south',
    nameEn: 'Artists Quarter',
    nameAr: 'حي الفنانين',
    description: 'Craft galleries, studios, and sunlit plazas along the southeastern crescent.',
    bounds: { minX: 145, maxX: 345, minZ: 235, maxZ: 365 },
    elevation: 1.85,
    groundColor: '#968072',
    accentColor: '#3d5a80',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: 0.05,
    cameraPosition: { x: 245, y: 92, z: 450 },
  },
  {
    id: 'south-cafes',
    region: 'south',
    nameEn: 'Cafe Corniche',
    nameAr: 'حي القهاوي',
    description: 'Waterfront coffeehouses and evening patios near the eastern corniche.',
    bounds: { minX: 540, maxX: 705, minZ: 245, maxZ: 385 },
    elevation: 1.65,
    groundColor: '#8c7a6b',
    accentColor: '#d97706',
    slotColumns: 4,
    slotRows: 4,
    blockRotation: -0.05,
    cameraPosition: { x: 635, y: 92, z: 460 },
  },
];

/**
 * Connected, hierarchical urban road network:
 * - Main Arterial (16m wide): feeds Central Main Bridge & primary regional spines
 * - Secondary Roads (11m wide): feeds West/East Secondary Bridges & district collectors
 * - Local Streets (7.5m wide): neighborhood loops and expansion avenues
 */
export const ROAD_ROUNDABOUTS: RoundaboutDef[] = [
  { id: 'north-citadel-roundabout', region: 'north', center: { x: 26, z: -145 }, radius: 26, roadWidth: 14, hasIslandPlaza: true },
  { id: 'north-west-hub', region: 'north', center: { x: -456, z: -185 }, radius: 18, roadWidth: 11, hasIslandPlaza: true },
  { id: 'north-east-hub', region: 'north', center: { x: 477, z: -155 }, radius: 18, roadWidth: 11, hasIslandPlaza: true },
  { id: 'south-plaza-roundabout', region: 'south', center: { x: 13, z: 168 }, radius: 26, roadWidth: 14, hasIslandPlaza: true },
  { id: 'south-harbor-roundabout', region: 'south', center: { x: -464, z: 150 }, radius: 20, roadWidth: 11, hasIslandPlaza: true },
];

export const ROAD_POLYLINES: RoadPolylineDef[] = [
  // =========================================================================
  // NORTH REGION ROADS
  // =========================================================================
  // Main Bridge North Throat (connects seamlessly to bridge-center.northEnd -> Citadel Roundabout)
  {
    id: 'north-main-bridge-throat',
    region: 'north',
    tier: 'arterial',
    width: 16,
    points: [
      offsetAlongBridge(CENTER_BRIDGE, 'north', -2, 0),
      offsetAlongBridge(CENTER_BRIDGE, 'north', 44, 0),
      { x: 26, z: -145 },
    ],
  },
  // North Spine Arterial (Citadel Roundabout -> Highland Cross -> Far North Ridge)
  {
    id: 'north-spine-arterial',
    region: 'north',
    tier: 'arterial',
    width: 16,
    points: [
      { x: 26, z: -145 },
      { x: 0, z: -245 },
      { x: -12, z: -380 },
      { x: -38, z: -535 },
    ],
  },
  // North Highland Cross-Arterial (East-West curved highland boulevard)
  {
    id: 'north-highland-cross',
    region: 'north',
    tier: 'arterial',
    width: 15,
    points: [
      { x: -710, z: -305 },
      { x: -510, z: -275 },
      { x: -295, z: -248 },
      { x: 0, z: -245 },
      { x: 290, z: -252 },
      { x: 515, z: -288 },
      { x: 715, z: -335 },
    ],
  },
  // West Bridge North Throat -> North-West Hub -> connects to Citadel & Highland Cross
  {
    id: 'north-west-bridge-throat',
    region: 'north',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(WEST_BRIDGE, 'north', -2, 0),
      offsetAlongBridge(WEST_BRIDGE, 'north', 44, 0),
      { x: -456, z: -185 },
    ],
  },
  {
    id: 'north-west-collector',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      { x: -670, z: -175 },
      { x: -456, z: -185 },
      { x: -225, z: -165 },
      { x: 26, z: -145 },
    ],
  },
  {
    id: 'north-west-link',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      { x: -456, z: -185 },
      { x: -375, z: -260 },
      { x: -375, z: -495 },
      { x: -310, z: -525 },
      { x: -38, z: -535 },
    ],
  },
  // East Bridge North Throat -> North-East Hub -> connects to Citadel & Highland Cross
  {
    id: 'north-east-bridge-throat',
    region: 'north',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(EAST_BRIDGE, 'north', -2, 0),
      offsetAlongBridge(EAST_BRIDGE, 'north', 44, 0),
      { x: 477, z: -155 },
    ],
  },
  {
    id: 'north-east-collector',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      { x: 26, z: -145 },
      { x: 245, z: -150 },
      { x: 477, z: -155 },
      { x: 685, z: -185 },
      { x: 715, z: -335 },
    ],
  },
  {
    id: 'north-east-link',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      { x: 477, z: -155 },
      { x: 645, z: -318 },
      { x: 640, z: -475 },
      { x: 355, z: -475 },
      { x: 245, z: -535 },
      { x: -38, z: -535 },
    ],
  },
  // Local Neighborhood Streets (North Blocks)
  {
    id: 'north-local-quiet-loop',
    region: 'north',
    tier: 'local',
    width: 7.5,
    points: [
      { x: -670, z: -175 },
      { x: -670, z: -305 },
      { x: -650, z: -480 },
      { x: -520, z: -475 },
    ],
  },
  {
    id: 'north-local-quiet-branch',
    region: 'north',
    tier: 'local',
    width: 7.5,
    points: [
      { x: -375, z: -260 },
      { x: -375, z: -495 },
    ],
  },
  {
    id: 'north-local-castle-market-ring',
    region: 'north',
    tier: 'local',
    width: 7.5,
    points: [
      { x: -295, z: -248 },
      { x: -300, z: -415 },
      { x: -12, z: -415 },
      { x: 295, z: -410 },
      { x: 290, z: -252 },
    ],
  },
  {
    id: 'north-local-academy-loop',
    region: 'north',
    tier: 'local',
    width: 7.5,
    points: [
      { x: 355, z: -258 },
      { x: 355, z: -475 },
      { x: 640, z: -475 },
      { x: 645, z: -318 },
    ],
  },

  // =========================================================================
  // SOUTH REGION ROADS (Distinct Coastal Corniche + Diagonal Harbor Network)
  // =========================================================================
  // Main Bridge South Throat -> South Fountain Plaza Roundabout
  {
    id: 'south-main-bridge-throat',
    region: 'south',
    tier: 'arterial',
    width: 16,
    points: [
      offsetAlongBridge(CENTER_BRIDGE, 'south', -2, 0),
      offsetAlongBridge(CENTER_BRIDGE, 'south', 44, 0),
      { x: 13, z: 168 },
    ],
  },
  // Southern Grand Avenue (Diagonal South-Southeast Corridor)
  {
    id: 'south-grand-avenue',
    region: 'south',
    tier: 'arterial',
    width: 16,
    points: [
      { x: 13, z: 168 },
      { x: 62, z: 335 },
      { x: 88, z: 475 },
      { x: 52, z: 575 },
    ],
  },
  // South Corniche Waterfront Boulevard (follows South riverbank curve cleanly)
  {
    id: 'south-corniche-boulevard',
    region: 'south',
    tier: 'arterial',
    width: 15,
    points: [
      { x: -710, z: 165 },
      { x: -464, z: 150 },
      { x: -210, z: 175 },
      { x: 13, z: 168 },
      { x: 265, z: 188 },
      { x: 483, z: 198 },
      { x: 720, z: 220 },
    ],
  },
  // West Bridge South Throat -> South Harbor Roundabout
  {
    id: 'south-west-bridge-throat',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(WEST_BRIDGE, 'south', -2, 0),
      offsetAlongBridge(WEST_BRIDGE, 'south', 44, 0),
      { x: -464, z: 150 },
    ],
  },
  // South Harbor Loop & Diagonal Oasis Collector
  {
    id: 'south-harbor-diagonal',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: [
      { x: -464, z: 150 },
      { x: -440, z: 355 },
      { x: -260, z: 445 },
      { x: 62, z: 335 },
    ],
  },
  {
    id: 'south-west-outer-ring',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: [
      { x: -710, z: 165 },
      { x: -715, z: 375 },
      { x: -535, z: 515 },
      { x: -225, z: 545 },
      { x: 52, z: 575 },
    ],
  },
  // East Bridge South Throat -> East Corniche Hub -> Southeastern Crescent
  {
    id: 'south-east-bridge-throat',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(EAST_BRIDGE, 'south', -2, 0),
      offsetAlongBridge(EAST_BRIDGE, 'south', 44, 0),
      { x: 483, z: 198 },
    ],
  },
  {
    id: 'south-east-crescent',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: [
      { x: 483, z: 198 },
      { x: 505, z: 410 },
      { x: 325, z: 505 },
      { x: 88, z: 475 },
    ],
  },
  // Local Neighborhood Streets (South Blocks)
  {
    id: 'south-local-port-cross',
    region: 'south',
    tier: 'local',
    width: 7.5,
    points: [
      { x: -715, z: 350 },
      { x: -440, z: 355 },
    ],
  },
  {
    id: 'south-local-palms-street',
    region: 'south',
    tier: 'local',
    width: 7.5,
    points: [
      { x: -355, z: 165 },
      { x: -355, z: 415 },
      { x: -65, z: 415 },
      { x: -65, z: 170 },
    ],
  },
  {
    id: 'south-local-artists-loop',
    region: 'south',
    tier: 'local',
    width: 7.5,
    points: [
      { x: 110, z: 175 },
      { x: 115, z: 405 },
      { x: 385, z: 405 },
      { x: 390, z: 192 },
    ],
  },
  {
    id: 'south-local-cafes-outer',
    region: 'south',
    tier: 'local',
    width: 7.5,
    points: [
      { x: 720, z: 220 },
      { x: 745, z: 425 },
      { x: 505, z: 410 },
    ],
  },
  {
    id: 'south-local-coastal-south-loop',
    region: 'south',
    tier: 'local',
    width: 7.5,
    points: [
      { x: 325, z: 505 },
      { x: 575, z: 545 },
      { x: 745, z: 425 },
    ],
  },
];

function buildCheckpointSlots(): CheckpointSlotDef[] {
  const slots: CheckpointSlotDef[] = [];
  const meta: Array<{
    bridge: BridgeZoneDefinition;
    northNb: NeighborhoodId;
    southNb: NeighborhoodId;
  }> = [
    { bridge: WEST_BRIDGE, northNb: 'north-quiet', southNb: 'south-port' },
    { bridge: CENTER_BRIDGE, northNb: 'north-castle', southNb: 'south-palms' },
    { bridge: EAST_BRIDGE, northNb: 'north-school', southNb: 'south-cafes' },
  ];

  for (const { bridge, northNb, southNb } of meta) {
    const halfRoad = bridge.deckWidth / 2;

    for (const side of ['north', 'south'] as const) {
      const nb = side === 'north' ? northNb : southNb;
      // Outward facing direction along road toward approaching region
      const outwardYaw = side === 'north' ? bridge.rotationY + Math.PI : bridge.rotationY;
      // Right shoulder of road when facing outward from bridge:
      // For south side (+axis): right shoulder is +right offset
      // For north side (-axis): right shoulder is -right offset
      const sideSign = side === 'south' ? 1 : -1;

      // 1. Checkpoint inspection post + barrier gate (shoulder, barrier reaches partial lane)
      const postPos = offsetAlongBridge(bridge, side, 20, sideSign * (halfRoad + 3.4));
      slots.push({
        slotId: `checkpoint-post-${bridge.id}-${side}`,
        bridgeId: bridge.id,
        side,
        roleKind: 'post',
        region: side,
        neighborhood: nb,
        x: postPos.x,
        z: postPos.z,
        rotationY: Number(outwardYaw.toFixed(4)),
        width: 4.8,
        depth: 5.4,
      });

      // 2. Armored tactical vehicle / APC (opposite shoulder pull-out pad, slightly angled)
      const vehPos = offsetAlongBridge(bridge, side, 27, -sideSign * (halfRoad + 4.4));
      slots.push({
        slotId: `checkpoint-vehicle-${bridge.id}-${side}`,
        bridgeId: bridge.id,
        side,
        roleKind: 'vehicle',
        region: side,
        neighborhood: nb,
        x: vehPos.x,
        z: vehPos.z,
        rotationY: Number((outwardYaw + sideSign * 0.22).toFixed(4)),
        width: 3.6,
        depth: 6.4,
      });

      // 3. Two standing guard soldiers flanking inspection lane (grounded, non-overlapping)
      const soldier1Pos = offsetAlongBridge(bridge, side, 13.0, sideSign * (halfRoad + 1.9));
      slots.push({
        slotId: `checkpoint-soldier-${bridge.id}-${side}-1`,
        bridgeId: bridge.id,
        side,
        roleKind: 'soldier',
        region: side,
        neighborhood: nb,
        x: soldier1Pos.x,
        z: soldier1Pos.z,
        rotationY: Number((outwardYaw - sideSign * 0.45).toFixed(4)),
        width: 1.4,
        depth: 1.4,
      });

      const soldier2Pos = offsetAlongBridge(bridge, side, 20.5, -sideSign * (halfRoad + 1.9));
      slots.push({
        slotId: `checkpoint-soldier-${bridge.id}-${side}-2`,
        bridgeId: bridge.id,
        side,
        roleKind: 'soldier',
        region: side,
        neighborhood: nb,
        x: soldier2Pos.x,
        z: soldier2Pos.z,
        rotationY: Number((outwardYaw + sideSign * 0.45).toFixed(4)),
        width: 1.4,
        depth: 1.4,
      });
    }
  }

  return slots;
}

export const CHECKPOINT_SLOTS: CheckpointSlotDef[] = buildCheckpointSlots();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes minimum distance from point (x, z) to a polyline segment.
 */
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
 * Pure TypeScript (zero Three.js) so Core Geography & 3D Renderer share identical heights.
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

  // 2. Determine gentle regional base elevation (North highlands vs South coastal plain)
  const isNorth = dz < 0;
  const distPastBank = Math.max(0, absDz - bankHalfW);

  let regionalHeight = WORLD_DIMENSIONS.baseBankY;
  if (isNorth) {
    const northSlope = Math.min(distPastBank / 460, 1) * 1.45;
    const undulation =
      Math.sin(x * 0.008 + 0.4) * Math.cos(z * 0.009) * 0.32;
    regionalHeight = WORLD_DIMENSIONS.baseBankY + northSlope + undulation;
  } else {
    const southSlope = Math.min(distPastBank / 520, 1) * 0.75;
    const undulation =
      Math.cos(x * 0.007 - 0.5) * Math.sin(z * 0.008) * 0.24;
    regionalHeight = WORLD_DIMENSIONS.baseBankY + southSlope + undulation;
  }

  // 3. Smoothly flatten around neighborhood blocks so pads & buildings sit level
  for (const n of NEIGHBORHOODS) {
    if (
      x >= n.bounds.minX - 24 &&
      x <= n.bounds.maxX + 24 &&
      z >= n.bounds.minZ - 24 &&
      z <= n.bounds.maxZ + 24
    ) {
      const dx = Math.max(n.bounds.minX - x, 0, x - n.bounds.maxX);
      const dzPad = Math.max(n.bounds.minZ - z, 0, z - n.bounds.maxZ);
      const edgeDist = Math.hypot(dx, dzPad);
      const blend = 1 - smoothstep(0, 24, edgeDist);
      regionalHeight = regionalHeight * (1 - blend) + n.elevation * blend;
    }
  }

  // 4. Smoothly level bridge approach & checkpoint corridors at baseBankY (1.4m)
  for (const b of BRIDGE_ZONES) {
    for (const side of ['north', 'south'] as const) {
      const end = side === 'north' ? b.northEnd : b.southEnd;
      const far = offsetAlongBridge(b, side, 48, 0);
      const dBridgeCorridor = distToSegment(x, z, end.x, end.z, far.x, far.z);
      if (dBridgeCorridor < 28) {
        const flatBlend = 1 - smoothstep(14, 28, dBridgeCorridor);
        regionalHeight = regionalHeight * (1 - flatBlend) + WORLD_DIMENSIONS.baseBankY * flatBlend;
      }
    }
  }

  // 5. Outer perimeter hills beyond 2 km² playable city bounds (smooth organic elliptical horizon bowl)
  const ellipticalDist = Math.hypot(x / 840, z / 660);
  if (ellipticalDist > 0.92) {
    const hillFactor = smoothstep(0.92, 1.45, ellipticalDist);
    const ridgeWave =
      Math.sin(x * 0.0085) * Math.cos(z * 0.0095) * 6.5 +
      Math.sin(x * 0.019 + 1.2) * 2.8;
    regionalHeight += hillFactor * (18.0 + ridgeWave);
  }

  // Blend cleanly from water edge (-0.55m) up to regional terrain
  return Number((WORLD_DIMENSIONS.waterSurfaceY * (1 - bankAlpha) + regionalHeight * bankAlpha).toFixed(3));
}
