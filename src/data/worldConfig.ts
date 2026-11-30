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
  /** River-hugging, road-bounded polygon covering the full usable land of this district */
  polygon: Point2D[];
  elevation: number;
  groundColor: string;
  accentColor: string;
  slotColumns: number;
  slotRows: number;
  /** Optional street-aligned angle so urban blocks avoid rigid square symmetry */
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
  roadwayWidth: number;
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
  /** Optional neighborhood association for internal district streets */
  neighborhoodId?: NeighborhoodId;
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
  isMainBridge: boolean;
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
    kind,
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
  createBridgeSpec('bridge-west', 'West Harbor Steel-Arch Bridge', 'secondary', -460, 11.5, 2.5),
  createBridgeSpec('bridge-center', 'Grand Twin-Bank Main Bridge', 'main', 20, 16.0, 3.4),
  createBridgeSpec('bridge-east', 'East Corniche Girder Bridge', 'secondary', 480, 11.5, 2.5),
];

const WEST_BRIDGE = BRIDGE_ZONES[0];
const CENTER_BRIDGE = BRIDGE_ZONES[1];
const EAST_BRIDGE = BRIDGE_ZONES[2];

export function offsetAlongBridge(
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

// Compute exact collinear bridge-axis hubs so all 6 bridge approaches enter roundabouts straight & flush
const NORTH_CENTRAL_HUB = offsetAlongBridge(CENTER_BRIDGE, 'north', 108, 0);
const SOUTH_CENTRAL_HUB = offsetAlongBridge(CENTER_BRIDGE, 'south', 108, 0);
const NORTH_WEST_HUB = offsetAlongBridge(WEST_BRIDGE, 'north', 104, 0);
const SOUTH_WEST_HUB = offsetAlongBridge(WEST_BRIDGE, 'south', 104, 0);
const NORTH_EAST_HUB = offsetAlongBridge(EAST_BRIDGE, 'north', 104, 0);
const SOUTH_EAST_HUB = offsetAlongBridge(EAST_BRIDGE, 'south', 104, 0);

function sampleRiverShoreSpan(
  xStart: number,
  xEnd: number,
  side: 'north' | 'south',
  steps = 8,
  bankPad = 2
): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Number((xStart + (xEnd - xStart) * t).toFixed(1));
    const rz = getRiverCenterZ(x);
    const offset = getRiverBankHalfWidth(x) + bankPad;
    const z = Number((side === 'north' ? rz - offset : rz + offset).toFixed(1));
    pts.push({ x, z });
  }
  return pts;
}

function computePolygonBounds(polygon: Point2D[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    minX: Number(minX.toFixed(1)),
    maxX: Number(maxX.toFixed(1)),
    minZ: Number(minZ.toFixed(1)),
    maxZ: Number(maxZ.toFixed(1)),
  };
}

export function isPointInPolygon(x: number, z: number, polygon: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const zi = polygon[i].z;
    const xj = polygon[j].x;
    const zj = polygon[j].z;
    const intersect =
      (zi > z) !== (zj > z) &&
      x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export const REGIONS: RegionDefinition[] = [
  {
    id: 'north',
    nameEn: 'North City',
    nameAr: 'المدينة الشمالية',
    cameraFocus: { x: 0, y: 2, z: -310 },
    cameraPosition: { x: 0, y: 360, z: 140 },
  },
  {
    id: 'south',
    nameEn: 'South City',
    nameAr: 'المدينة الجنوبية',
    cameraFocus: { x: 0, y: 2, z: 310 },
    cameraPosition: { x: 0, y: 360, z: 760 },
  },
];

// Full-territory river-hugging non-overlapping polygons (4 North districts + 4 South districts)
const NORTH_DIV_1_SOUTH_X = -315;
const NORTH_DIV_1_NORTH_X = -345;
const NORTH_DIV_3_SOUTH_X = 335;
const NORTH_DIV_3_NORTH_X = 355;

const NORTH_SPINE_RIVER_X = CENTER_BRIDGE.northEnd.x;
const NORTH_SPINE_MID_X = 18;
const NORTH_SPINE_FAR_X = -26;

const polyNorthQuiet: Point2D[] = [
  { x: -790, z: -615 },
  { x: NORTH_DIV_1_NORTH_X, z: -615 },
  { x: -330, z: -260 },
  ...sampleRiverShoreSpan(NORTH_DIV_1_SOUTH_X, -790, 'north', 6),
];

const polyNorthCastle: Point2D[] = [
  { x: NORTH_DIV_1_NORTH_X, z: -615 },
  { x: NORTH_SPINE_FAR_X, z: -615 },
  { x: NORTH_SPINE_MID_X, z: -300 },
  { x: NORTH_CENTRAL_HUB.x, z: NORTH_CENTRAL_HUB.z },
  ...sampleRiverShoreSpan(NORTH_SPINE_RIVER_X, NORTH_DIV_1_SOUTH_X, 'north', 6),
  { x: -330, z: -260 },
];

const polyNorthMarket: Point2D[] = [
  { x: NORTH_SPINE_FAR_X, z: -615 },
  { x: NORTH_DIV_3_NORTH_X, z: -615 },
  { x: 345, z: -270 },
  ...sampleRiverShoreSpan(NORTH_DIV_3_SOUTH_X, NORTH_SPINE_RIVER_X, 'north', 6),
  { x: NORTH_CENTRAL_HUB.x, z: NORTH_CENTRAL_HUB.z },
  { x: NORTH_SPINE_MID_X, z: -300 },
];

const polyNorthSchool: Point2D[] = [
  { x: NORTH_DIV_3_NORTH_X, z: -615 },
  { x: 790, z: -615 },
  ...sampleRiverShoreSpan(790, NORTH_DIV_3_SOUTH_X, 'north', 6),
  { x: 345, z: -270 },
];

// South Region uses distinct asymmetric dividers & diagonal Grand Avenue spine
const SOUTH_DIV_1_RIVER_X = -355;
const SOUTH_DIV_1_FAR_X = -390;
const SOUTH_DIV_3_RIVER_X = 365;
const SOUTH_DIV_3_FAR_X = 400;

const SOUTH_SPINE_RIVER_X = CENTER_BRIDGE.southEnd.x;
const SOUTH_SPINE_MID_X = 48;
const SOUTH_SPINE_FAR_X = 72;

const polySouthPort: Point2D[] = [
  ...sampleRiverShoreSpan(-790, SOUTH_DIV_1_RIVER_X, 'south', 6),
  { x: -375, z: 340 },
  { x: SOUTH_DIV_1_FAR_X, z: 615 },
  { x: -790, z: 615 },
];

const polySouthPalms: Point2D[] = [
  ...sampleRiverShoreSpan(SOUTH_DIV_1_RIVER_X, SOUTH_SPINE_RIVER_X, 'south', 6),
  { x: SOUTH_CENTRAL_HUB.x, z: SOUTH_CENTRAL_HUB.z },
  { x: SOUTH_SPINE_MID_X, z: 345 },
  { x: SOUTH_SPINE_FAR_X, z: 615 },
  { x: SOUTH_DIV_1_FAR_X, z: 615 },
  { x: -375, z: 340 },
];

const polySouthArtists: Point2D[] = [
  ...sampleRiverShoreSpan(SOUTH_SPINE_RIVER_X, SOUTH_DIV_3_RIVER_X, 'south', 6),
  { x: 382, z: 350 },
  { x: SOUTH_DIV_3_FAR_X, z: 615 },
  { x: SOUTH_SPINE_FAR_X, z: 615 },
  { x: SOUTH_SPINE_MID_X, z: 345 },
  { x: SOUTH_CENTRAL_HUB.x, z: SOUTH_CENTRAL_HUB.z },
];

const polySouthCafes: Point2D[] = [
  ...sampleRiverShoreSpan(SOUTH_DIV_3_RIVER_X, 790, 'south', 6),
  { x: 790, z: 615 },
  { x: SOUTH_DIV_3_FAR_X, z: 615 },
  { x: 382, z: 350 },
];

/**
 * Eight distinct, river-hugging urban districts covering 100% of usable land
 * across North & South regions (~2 km²) with zero unassigned empty land strips.
 */
export const NEIGHBORHOODS: NeighborhoodDefinition[] = [
  {
    id: 'north-quiet',
    region: 'north',
    nameEn: 'Quiet Gardens',
    nameAr: 'حي الهدوء',
    description: 'Green woodland terraces, shaded gardens, and quiet avenues northwest of the river.',
    bounds: computePolygonBounds(polyNorthQuiet),
    polygon: polyNorthQuiet,
    elevation: 2.35,
    groundColor: '#4c7545',
    accentColor: '#6ca965',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: 0.04,
    cameraPosition: { x: -555, y: 145, z: -120 },
  },
  {
    id: 'north-castle',
    region: 'north',
    nameEn: 'Castle Quarter',
    nameAr: 'حي القلعة',
    description: 'Elevated limestone citadel parklands overlooking the North Main Bridge approach.',
    bounds: computePolygonBounds(polyNorthCastle),
    polygon: polyNorthCastle,
    elevation: 2.65,
    groundColor: '#527a48',
    accentColor: '#8fb974',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: -0.05,
    cameraPosition: { x: -165, y: 145, z: -120 },
  },
  {
    id: 'north-market',
    region: 'north',
    nameEn: 'Market Square',
    nameAr: 'حي السوق',
    description: 'Park-lined merchant avenues and garden squares east of the North Citadel spine.',
    bounds: computePolygonBounds(polyNorthMarket),
    polygon: polyNorthMarket,
    elevation: 2.2,
    groundColor: '#567e4c',
    accentColor: '#81b29a',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: 0.03,
    cameraPosition: { x: 185, y: 145, z: -120 },
  },
  {
    id: 'north-school',
    region: 'north',
    nameEn: 'Academy District',
    nameAr: 'حي المدارس',
    description: 'Verdant campus quads, botanical walks, and study pavilions north of East Bridge.',
    bounds: computePolygonBounds(polyNorthSchool),
    polygon: polyNorthSchool,
    elevation: 2.4,
    groundColor: '#4a7144',
    accentColor: '#6b9080',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: -0.04,
    cameraPosition: { x: 560, y: 145, z: -120 },
  },
  {
    id: 'south-port',
    region: 'south',
    nameEn: 'Harbor Port',
    nameAr: 'حي الميناء',
    description: 'Green waterfront parks, riverside quays, and harbor avenues in the southwest.',
    bounds: computePolygonBounds(polySouthPort),
    polygon: polySouthPort,
    elevation: 1.55,
    groundColor: '#4e7748',
    accentColor: '#4ea898',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: 0.06,
    cameraPosition: { x: -575, y: 145, z: 540 },
  },
  {
    id: 'south-palms',
    region: 'south',
    nameEn: 'Palm Oasis',
    nameAr: 'حي النخيل',
    description: 'Lush riverside meadows, palm avenues, and garden villas west of Grand Avenue.',
    bounds: computePolygonBounds(polySouthPalms),
    polygon: polySouthPalms,
    elevation: 1.75,
    groundColor: '#58824c',
    accentColor: '#52b788',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: -0.06,
    cameraPosition: { x: -175, y: 145, z: 545 },
  },
  {
    id: 'south-artists',
    region: 'south',
    nameEn: 'Artists Quarter',
    nameAr: 'حي الفنانين',
    description: 'Sculpture lawns, gallery lanes, and leafy plazas along the southeastern crescent.',
    bounds: computePolygonBounds(polySouthArtists),
    polygon: polySouthArtists,
    elevation: 1.85,
    groundColor: '#527b49',
    accentColor: '#6da37b',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: 0.05,
    cameraPosition: { x: 220, y: 145, z: 545 },
  },
  {
    id: 'south-cafes',
    region: 'south',
    nameEn: 'Cafe Corniche',
    nameAr: 'حي القهاوي',
    description: 'Shaded riverside esplanades, courtyard cafes, and garden terraces in the southeast.',
    bounds: computePolygonBounds(polySouthCafes),
    polygon: polySouthCafes,
    elevation: 1.65,
    groundColor: '#4d7646',
    accentColor: '#74a562',
    slotColumns: 5,
    slotRows: 4,
    blockRotation: -0.05,
    cameraPosition: { x: 585, y: 145, z: 540 },
  },
];

export function isPointInNeighborhoodPolygon(
  neighborhoodId: NeighborhoodId,
  x: number,
  z: number
): boolean {
  const def = NEIGHBORHOODS.find((n) => n.id === neighborhoodId);
  if (!def) return false;
  if (
    x < def.bounds.minX ||
    x > def.bounds.maxX ||
    z < def.bounds.minZ ||
    z > def.bounds.maxZ
  ) {
    return false;
  }
  return isPointInPolygon(x, z, def.polygon);
}

/**
 * Connected, hierarchical urban road network:
 * - Main Arterial (16m): collinear Central Bridge corridor & regional spines
 * - Secondary Collectors (11.5m): collinear West/East Bridge corridors & district collectors
 * - Local Neighborhood Streets (7.5m): internal streets inside every single neighborhood
 */
export const ROAD_ROUNDABOUTS: RoundaboutDef[] = [
  { id: 'north-citadel-roundabout', region: 'north', center: NORTH_CENTRAL_HUB, radius: 26, roadWidth: 14, hasIslandPlaza: true },
  { id: 'north-west-hub', region: 'north', center: NORTH_WEST_HUB, radius: 18, roadWidth: 11.5, hasIslandPlaza: true },
  { id: 'north-east-hub', region: 'north', center: NORTH_EAST_HUB, radius: 18, roadWidth: 11.5, hasIslandPlaza: true },
  { id: 'south-plaza-roundabout', region: 'south', center: SOUTH_CENTRAL_HUB, radius: 26, roadWidth: 14, hasIslandPlaza: true },
  { id: 'south-harbor-roundabout', region: 'south', center: SOUTH_WEST_HUB, radius: 20, roadWidth: 11.5, hasIslandPlaza: true },
  { id: 'south-east-hub', region: 'south', center: SOUTH_EAST_HUB, radius: 18, roadWidth: 11.5, hasIslandPlaza: true },
];

export const ROAD_POLYLINES: RoadPolylineDef[] = [
  // =========================================================================
  // NORTH REGION ARTERIAL & SECONDARY NETWORK
  // =========================================================================
  {
    id: 'north-main-bridge-throat',
    region: 'north',
    tier: 'arterial',
    width: 16,
    points: [
      offsetAlongBridge(CENTER_BRIDGE, 'north', 0, 0),
      offsetAlongBridge(CENTER_BRIDGE, 'north', 44, 0),
      NORTH_CENTRAL_HUB,
    ],
  },
  {
    id: 'north-spine-arterial',
    region: 'north',
    tier: 'arterial',
    width: 16,
    points: [
      NORTH_CENTRAL_HUB,
      { x: NORTH_SPINE_MID_X, z: -300 },
      { x: -8, z: -430 },
      { x: NORTH_SPINE_FAR_X, z: -555 },
    ],
  },
  {
    id: 'north-highland-cross',
    region: 'north',
    tier: 'arterial',
    width: 15,
    points: [
      { x: -725, z: -315 },
      { x: -515, z: -295 },
      { x: -330, z: -260 },
      { x: -230, z: -275 },
      { x: -165, z: -285 },
      { x: NORTH_SPINE_MID_X, z: -300 },
      { x: 185, z: -285 },
      { x: 250, z: -279 },
      { x: 345, z: -270 },
      { x: 545, z: -295 },
      { x: 725, z: -335 },
    ],
  },
  {
    id: 'north-west-bridge-throat',
    region: 'north',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(WEST_BRIDGE, 'north', 0, 0),
      offsetAlongBridge(WEST_BRIDGE, 'north', 44, 0),
      NORTH_WEST_HUB,
    ],
  },
  {
    id: 'north-west-collector',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      { x: -720, z: -175 },
      NORTH_WEST_HUB,
      { x: -215, z: -165 },
      NORTH_CENTRAL_HUB,
    ],
  },
  {
    id: 'north-west-ridge-loop',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      NORTH_WEST_HUB,
      { x: -515, z: -295 },
      { x: -495, z: -485 },
      { x: -345, z: -545 },
      { x: NORTH_SPINE_FAR_X, z: -555 },
    ],
  },
  {
    id: 'north-east-bridge-throat',
    region: 'north',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(EAST_BRIDGE, 'north', 0, 0),
      offsetAlongBridge(EAST_BRIDGE, 'north', 44, 0),
      NORTH_EAST_HUB,
    ],
  },
  {
    id: 'north-east-collector',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      NORTH_CENTRAL_HUB,
      { x: 255, z: -155 },
      NORTH_EAST_HUB,
      { x: 710, z: -195 },
      { x: 725, z: -335 },
    ],
  },
  {
    id: 'north-east-ridge-loop',
    region: 'north',
    tier: 'secondary',
    width: 11,
    points: [
      NORTH_EAST_HUB,
      { x: 545, z: -295 },
      { x: 560, z: -495 },
      { x: 355, z: -545 },
      { x: NORTH_SPINE_FAR_X, z: -555 },
    ],
  },

  // =========================================================================
  // NORTH INTERNAL NEIGHBORHOOD STREETS (all endpoints connect to road network)
  // =========================================================================
  {
    id: 'north-quiet-internal-crescent',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-quiet',
    points: [
      { x: -720, z: -175 },
      { x: -725, z: -315 },
      { x: -695, z: -505 },
      { x: -495, z: -485 },
    ],
  },
  {
    id: 'north-quiet-internal-lane',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-quiet',
    points: [
      { x: -695, z: -505 },
      { x: -600, z: -395 },
      { x: -515, z: -295 },
    ],
  },
  {
    id: 'north-castle-internal-avenue',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-castle',
    points: [
      { x: -215, z: -165 },
      { x: -230, z: -275 },
      { x: -245, z: -415 },
      { x: -165, z: -515 },
      { x: -8, z: -430 },
    ],
  },
  {
    id: 'north-castle-internal-cross',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-castle',
    points: [
      { x: -330, z: -260 },
      { x: -345, z: -435 },
      { x: -245, z: -415 },
    ],
  },
  {
    id: 'north-market-internal-loop',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-market',
    points: [
      { x: 255, z: -155 },
      { x: 250, z: -279 },
      { x: 245, z: -420 },
      { x: 145, z: -515 },
      { x: -8, z: -430 },
    ],
  },
  {
    id: 'north-market-internal-cross',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-market',
    points: [
      { x: 185, z: -285 },
      { x: 145, z: -405 },
      { x: 245, z: -420 },
    ],
  },
  {
    id: 'north-school-internal-quad',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-school',
    points: [
      { x: 725, z: -335 },
      { x: 705, z: -495 },
      { x: 560, z: -495 },
    ],
  },
  {
    id: 'north-school-internal-walk',
    region: 'north',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'north-school',
    points: [
      { x: 355, z: -545 },
      { x: 425, z: -405 },
      { x: 545, z: -295 },
    ],
  },

  // =========================================================================
  // SOUTH REGION ARTERIAL & SECONDARY NETWORK (distinct asymmetric layout)
  // =========================================================================
  {
    id: 'south-main-bridge-throat',
    region: 'south',
    tier: 'arterial',
    width: 16,
    points: [
      offsetAlongBridge(CENTER_BRIDGE, 'south', 0, 0),
      offsetAlongBridge(CENTER_BRIDGE, 'south', 44, 0),
      SOUTH_CENTRAL_HUB,
    ],
  },
  {
    id: 'south-grand-avenue',
    region: 'south',
    tier: 'arterial',
    width: 16,
    points: [
      SOUTH_CENTRAL_HUB,
      { x: SOUTH_SPINE_MID_X, z: 345 },
      { x: 72, z: 485 },
      { x: 64, z: 575 },
    ],
  },
  {
    id: 'south-corniche-boulevard',
    region: 'south',
    tier: 'arterial',
    width: 15,
    points: [
      { x: -725, z: 165 },
      { x: -585, z: 160 },
      SOUTH_WEST_HUB,
      { x: -235, z: 175 },
      SOUTH_CENTRAL_HUB,
      { x: 245, z: 190 },
      SOUTH_EAST_HUB,
      { x: 725, z: 220 },
    ],
  },
  {
    id: 'south-west-bridge-throat',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(WEST_BRIDGE, 'south', 0, 0),
      offsetAlongBridge(WEST_BRIDGE, 'south', 44, 0),
      SOUTH_WEST_HUB,
    ],
  },
  {
    id: 'south-harbor-diagonal',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: [
      SOUTH_WEST_HUB,
      { x: -420, z: 350 },
      { x: -235, z: 445 },
      { x: SOUTH_SPINE_MID_X, z: 345 },
    ],
  },
  {
    id: 'south-west-outer-ring',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: [
      { x: -725, z: 165 },
      { x: -725, z: 375 },
      { x: -575, z: 530 },
      { x: -245, z: 555 },
      { x: 64, z: 575 },
    ],
  },
  {
    id: 'south-east-bridge-throat',
    region: 'south',
    tier: 'secondary',
    width: 11.5,
    points: [
      offsetAlongBridge(EAST_BRIDGE, 'south', 0, 0),
      offsetAlongBridge(EAST_BRIDGE, 'south', 44, 0),
      SOUTH_EAST_HUB,
    ],
  },
  {
    id: 'south-east-crescent',
    region: 'south',
    tier: 'secondary',
    width: 11,
    points: [
      SOUTH_EAST_HUB,
      { x: 480, z: 410 },
      { x: 295, z: 525 },
      { x: 72, z: 485 },
    ],
  },

  // =========================================================================
  // SOUTH INTERNAL NEIGHBORHOOD STREETS (all endpoints connect to road network)
  // =========================================================================
  {
    id: 'south-port-internal-cross',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-port',
    points: [
      { x: -725, z: 375 },
      { x: -565, z: 355 },
      { x: -420, z: 350 },
    ],
  },
  {
    id: 'south-port-internal-quay-loop',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-port',
    points: [
      { x: -585, z: 160 },
      { x: -565, z: 355 },
      { x: -575, z: 530 },
    ],
  },
  {
    id: 'south-palms-internal-avenue',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-palms',
    points: [
      { x: -235, z: 175 },
      { x: -235, z: 325 },
      { x: -235, z: 445 },
      { x: -245, z: 555 },
    ],
  },
  {
    id: 'south-palms-internal-garden-lane',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-palms',
    points: [
      { x: -420, z: 350 },
      { x: -235, z: 325 },
      { x: -95, z: 300 },
      { x: SOUTH_CENTRAL_HUB.x, z: SOUTH_CENTRAL_HUB.z },
    ],
  },
  {
    id: 'south-artists-internal-promenade',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-artists',
    points: [
      { x: 245, z: 190 },
      { x: 235, z: 370 },
      { x: 295, z: 525 },
    ],
  },
  {
    id: 'south-artists-internal-studio-lane',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-artists',
    points: [
      { x: SOUTH_SPINE_MID_X, z: 345 },
      { x: 235, z: 370 },
      { x: 480, z: 410 },
    ],
  },
  {
    id: 'south-cafes-internal-outer',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-cafes',
    points: [
      { x: 725, z: 220 },
      { x: 735, z: 430 },
      { x: 480, z: 410 },
    ],
  },
  {
    id: 'south-cafes-internal-south-loop',
    region: 'south',
    tier: 'local',
    width: 7.5,
    neighborhoodId: 'south-cafes',
    points: [
      { x: 295, z: 525 },
      { x: 565, z: 555 },
      { x: 735, z: 430 },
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
    const isMain = bridge.kind === 'main';
    const halfRoad = bridge.roadwayWidth / 2;

    for (const side of ['north', 'south'] as const) {
      const nb = side === 'north' ? northNb : southNb;
      const outwardYaw = side === 'north' ? bridge.rotationY + Math.PI : bridge.rotationY;
      const sideSign = side === 'south' ? 1 : -1;

      // 1. Fortified Checkpoint Guardhouse + Chicane Barriers + Overhead Boom Gate
      const postPos = offsetAlongBridge(bridge, side, 21, sideSign * (halfRoad + 3.6));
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
        width: isMain ? 6.2 : 5.2,
        depth: isMain ? 8.2 : 6.8,
        isMainBridge: isMain,
      });

      // 2. Armored Tactical APC on prepared shoulder pad covering bridge lane
      const vehPos = offsetAlongBridge(bridge, side, 30, -sideSign * (halfRoad + 4.4));
      slots.push({
        slotId: `checkpoint-vehicle-${bridge.id}-${side}`,
        bridgeId: bridge.id,
        side,
        roleKind: 'vehicle',
        region: side,
        neighborhood: nb,
        x: vehPos.x,
        z: vehPos.z,
        rotationY: Number((outwardYaw + sideSign * 0.26).toFixed(4)),
        width: 4.0,
        depth: 7.0,
        isMainBridge: isMain,
      });

      // 3. Forward lane inspection soldier (ahead of gatehouse, facing approaching traffic)
      const soldier1Pos = offsetAlongBridge(bridge, side, 12.5, sideSign * (halfRoad + 1.8));
      slots.push({
        slotId: `checkpoint-soldier-${bridge.id}-${side}-1`,
        bridgeId: bridge.id,
        side,
        roleKind: 'soldier',
        region: side,
        neighborhood: nb,
        x: soldier1Pos.x,
        z: soldier1Pos.z,
        rotationY: Number((outwardYaw - sideSign * 0.35).toFixed(4)),
        width: 1.4,
        depth: 1.4,
        isMainBridge: isMain,
      });

      // 4. Overwatch sentry soldier (opposite shoulder near APC & barriers)
      const soldier2Pos = offsetAlongBridge(bridge, side, 22.0, -sideSign * (halfRoad + 1.85));
      slots.push({
        slotId: `checkpoint-soldier-${bridge.id}-${side}-2`,
        bridgeId: bridge.id,
        side,
        roleKind: 'soldier',
        region: side,
        neighborhood: nb,
        x: soldier2Pos.x,
        z: soldier2Pos.z,
        rotationY: Number((outwardYaw + sideSign * 0.48).toFixed(4)),
        width: 1.4,
        depth: 1.4,
        isMainBridge: isMain,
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
 * Continuous, deterministic terrain height function for the 2 km² green world.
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

  // 2. Gentle natural rolling elevation across North highlands & South parkland valley
  const isNorth = dz < 0;
  const distPastBank = Math.max(0, absDz - bankHalfW);

  let regionalHeight = WORLD_DIMENSIONS.baseBankY;
  if (isNorth) {
    const northSlope = Math.min(distPastBank / 460, 1) * 1.45;
    const undulation =
      Math.sin(x * 0.008 + 0.4) * Math.cos(z * 0.009) * 0.34;
    regionalHeight = WORLD_DIMENSIONS.baseBankY + northSlope + undulation;
  } else {
    const southSlope = Math.min(distPastBank / 500, 1) * 0.95;
    const undulation =
      Math.cos(x * 0.007 - 0.5) * Math.sin(z * 0.008) * 0.28;
    regionalHeight = WORLD_DIMENSIONS.baseBankY + southSlope + undulation;
  }

  // 3. Smoothly level bridge approach & checkpoint corridors at baseBankY (1.4m)
  for (const b of BRIDGE_ZONES) {
    for (const side of ['north', 'south'] as const) {
      const end = side === 'north' ? b.northEnd : b.southEnd;
      const far = offsetAlongBridge(b, side, 52, 0);
      const dBridgeCorridor = distToSegment(x, z, end.x, end.z, far.x, far.z);
      if (dBridgeCorridor < 28) {
        const flatBlend = 1 - smoothstep(14, 28, dBridgeCorridor);
        regionalHeight = regionalHeight * (1 - flatBlend) + WORLD_DIMENSIONS.baseBankY * flatBlend;
      }
    }
  }

  // 4. Outer green foothills beyond 2 km² playable city bounds (smooth elliptical horizon bowl)
  const ellipticalDist = Math.hypot(x / 840, z / 660);
  if (ellipticalDist > 0.92) {
    const hillFactor = smoothstep(0.92, 1.45, ellipticalDist);
    const ridgeWave =
      Math.sin(x * 0.0085) * Math.cos(z * 0.0095) * 6.5 +
      Math.sin(x * 0.019 + 1.2) * 2.8;
    regionalHeight += hillFactor * (18.0 + ridgeWave);
  }

  return Number((WORLD_DIMENSIONS.waterSurfaceY * (1 - bankAlpha) + regionalHeight * bankAlpha).toFixed(3));
}
