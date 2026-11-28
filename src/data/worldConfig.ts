import { BridgeId, NeighborhoodId, RegionId } from '../api/APIContract';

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
  cameraPosition: { x: number; y: number; z: number };
}

export interface BridgeZoneDefinition {
  id: BridgeId;
  name: string;
  centerX: number;
  deckWidth: number;
  deckLength: number;
  /** Strict non-buildable exclusion box enforced by Core */
  exclusionBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const WORLD_DIMENSIONS = {
  playableHalfWidth: 112,
  playableHalfDepth: 96,
  terrainSize: 480,
  riverCenterZ: 0,
  riverHalfWidth: 11,
  bankWalkwayHalfWidth: 15,
};

export const REGIONS: RegionDefinition[] = [
  {
    id: 'north',
    nameEn: 'North City',
    nameAr: 'المدينة الشمالية',
    cameraFocus: { x: 0, y: 0, z: -50 },
    cameraPosition: { x: 0, y: 68, z: 22 },
  },
  {
    id: 'south',
    nameEn: 'South City',
    nameAr: 'المدينة الجنوبية',
    cameraFocus: { x: 0, y: 0, z: 50 },
    cameraPosition: { x: 0, y: 68, z: 122 },
  },
];

export const BRIDGE_ZONES: BridgeZoneDefinition[] = [
  {
    id: 'bridge-west',
    name: 'West Harbor Arch Bridge',
    centerX: -46,
    deckWidth: 8,
    deckLength: 32,
    exclusionBounds: { minX: -53, maxX: -39, minZ: -18, maxZ: 18 },
  },
  {
    id: 'bridge-center',
    name: 'Grand Twin-Bank Bridge',
    centerX: 0,
    deckWidth: 10,
    deckLength: 32,
    exclusionBounds: { minX: -8, maxX: 8, minZ: -18, maxZ: 18 },
  },
  {
    id: 'bridge-east',
    name: 'East Promenade Bridge',
    centerX: 46,
    deckWidth: 8,
    deckLength: 32,
    exclusionBounds: { minX: 39, maxX: 53, minZ: -18, maxZ: 18 },
  },
];

export const NEIGHBORHOODS: NeighborhoodDefinition[] = [
  // NORTH REGION (Z < -18)
  {
    id: 'north-quiet',
    region: 'north',
    nameEn: 'Quiet Gardens',
    nameAr: 'حي الهدوء',
    description: 'Shaded hillside residences surrounded by cypress trees and stone terraces.',
    bounds: { minX: -94, maxX: -54, minZ: -84, maxZ: -26 },
    elevation: 0.45,
    groundColor: '#5c7253',
    accentColor: '#7ca982',
    slotColumns: 4,
    slotRows: 5,
    cameraPosition: { x: -58, y: 24, z: -12 },
  },
  {
    id: 'north-castle',
    region: 'north',
    nameEn: 'Castle Quarter',
    nameAr: 'حي القلعة',
    description: 'Historic limestone citadel district overlooking the central bridge.',
    bounds: { minX: -38, maxX: -8, minZ: -84, maxZ: -26 },
    elevation: 0.65,
    groundColor: '#8d8678',
    accentColor: '#d4a373',
    slotColumns: 3,
    slotRows: 5,
    cameraPosition: { x: -8, y: 24, z: -12 },
  },
  {
    id: 'north-market',
    region: 'north',
    nameEn: 'Market Square',
    nameAr: 'حي السوق',
    description: 'Bustling merchant avenues, spice stalls, and stone-arched shops.',
    bounds: { minX: 8, maxX: 38, minZ: -84, maxZ: -26 },
    elevation: 0.3,
    groundColor: '#9c8c74',
    accentColor: '#e07a5f',
    slotColumns: 3,
    slotRows: 5,
    cameraPosition: { x: 8, y: 24, z: -12 },
  },
  {
    id: 'north-school',
    region: 'north',
    nameEn: 'Academy District',
    nameAr: 'حي المدارس',
    description: 'Quiet courtyards, libraries, and shaded study pavilions.',
    bounds: { minX: 54, maxX: 94, minZ: -84, maxZ: -26 },
    elevation: 0.35,
    groundColor: '#6f7e70',
    accentColor: '#6b9080',
    slotColumns: 4,
    slotRows: 5,
    cameraPosition: { x: 58, y: 24, z: -12 },
  },

  // SOUTH REGION (Z > +18)
  {
    id: 'south-port',
    region: 'south',
    nameEn: 'Harbor Port',
    nameAr: 'حي الميناء',
    description: 'Working waterfront quays, trade warehouses, and moored wooden skiffs.',
    bounds: { minX: -94, maxX: -54, minZ: 26, maxZ: 84 },
    elevation: 0.18,
    groundColor: '#7a7d7d',
    accentColor: '#457b9d',
    slotColumns: 4,
    slotRows: 5,
    cameraPosition: { x: -58, y: 24, z: 12 },
  },
  {
    id: 'south-palms',
    region: 'south',
    nameEn: 'Palm Oasis',
    nameAr: 'حي النخيل',
    description: 'Sunlit boulevards lined with date palms and courtyard villas.',
    bounds: { minX: -38, maxX: -8, minZ: 26, maxZ: 84 },
    elevation: 0.25,
    groundColor: '#9a8f6e',
    accentColor: '#52b788',
    slotColumns: 3,
    slotRows: 5,
    cameraPosition: { x: -8, y: 24, z: 12 },
  },
  {
    id: 'south-artists',
    region: 'south',
    nameEn: 'Artists Quarter',
    nameAr: 'حي الفنانين',
    description: 'Painted plaster studios, craft galleries, and sunlit roof terraces.',
    bounds: { minX: 8, maxX: 38, minZ: 26, maxZ: 84 },
    elevation: 0.32,
    groundColor: '#968072',
    accentColor: '#3d5a80',
    slotColumns: 3,
    slotRows: 5,
    cameraPosition: { x: 8, y: 24, z: 12 },
  },
  {
    id: 'south-cafes',
    region: 'south',
    nameEn: 'Cafe Corniche',
    nameAr: 'حي القهاوي',
    description: 'Waterfront coffeehouses, glowing lanterns, and evening gathering patios.',
    bounds: { minX: 54, maxX: 94, minZ: 26, maxZ: 84 },
    elevation: 0.22,
    groundColor: '#8c7a6b',
    accentColor: '#d97706',
    slotColumns: 4,
    slotRows: 5,
    cameraPosition: { x: 56, y: 24, z: 12 },
  },
];
