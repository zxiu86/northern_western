import { ElementFactory, FootprintSize, NeighborhoodId, RegionId } from '../api/APIContract';
import { createCafeElement } from '../elements/cafe/CafeElement';
import { createHouseElement } from '../elements/house/HouseElement';
import { createLanternPavilionElement } from '../elements/lanternPavilion/LanternPavilionElement';
import { createShopElement } from '../elements/shop/ShopElement';
import { createTreeElement } from '../elements/tree/TreeElement';

export interface AssistPluginDescriptor {
  type: string;
  label: string;
  description: string;
  defaultVariant: string;
  variants: string[];
  defaultFootprint: FootprintSize;
  defaultColor: string;
  defaultAccentColor: string;
  factory: ElementFactory;
}

/**
 * ASSIST ELEMENT REGISTRY
 * ---------------------------------------------------------------------------
 * This is the ONLY file developers or AI agents need to register new 3D
 * element plugins in. Never open or modify Core / Kernel to add elements.
 */
export const ASSIST_ELEMENT_CATALOG: Record<string, AssistPluginDescriptor> = {
  cafe: {
    type: 'cafe',
    label: 'Artisan Cafe',
    description: 'Full cafe with storefront glazing, visible espresso bar interior, striped awning, patio seating, and swaying lantern.',
    defaultVariant: 'waterfront',
    variants: ['waterfront', 'courtyard', 'roastery'],
    defaultFootprint: { width: 5.8, depth: 5.6 },
    defaultColor: '#d8b48a',
    defaultAccentColor: '#9a3412',
    factory: createCafeElement,
  },
  house: {
    type: 'house',
    label: 'Residence House',
    description: 'Regional home (North gabled stone or South terracotta terrace) with glowing windows and resident nameplate.',
    defaultVariant: 'standard',
    variants: ['standard', 'courtyard', 'villa'],
    defaultFootprint: { width: 5.2, depth: 5.0 },
    defaultColor: '#dccab4',
    defaultAccentColor: '#b4533c',
    factory: createHouseElement,
  },
  shop: {
    type: 'shop',
    label: 'Market Shop',
    description: 'Boutique bazaar stall with striped awning, display counter, colorful goods, and painted signboard.',
    defaultVariant: 'bazaar',
    variants: ['bazaar', 'studio', 'bakery'],
    defaultFootprint: { width: 4.8, depth: 4.6 },
    defaultColor: '#d2b89a',
    defaultAccentColor: '#b45309',
    factory: createShopElement,
  },
  tree: {
    type: 'tree',
    label: 'Urban Tree',
    description: 'Organic palm, cypress, or oak tree with stone pit collar and gentle wind sway.',
    defaultVariant: 'standard',
    variants: ['standard', 'palm', 'cypress', 'oak'],
    defaultFootprint: { width: 2.8, depth: 2.8 },
    defaultColor: '#4a8f4d',
    defaultAccentColor: '#5b402c',
    factory: createTreeElement,
  },
  'lantern-pavilion': {
    type: 'lantern-pavilion',
    label: 'Lantern Pavilion',
    description: 'Example plugin added exclusively via Assist: octagonal stone pavilion with suspended glowing brass lantern.',
    defaultVariant: 'heritage',
    variants: ['heritage', 'night-beacon'],
    defaultFootprint: { width: 5.2, depth: 5.2 },
    defaultColor: '#a8a29e',
    defaultAccentColor: '#1e3a5f',
    factory: createLanternPavilionElement,
  },
};

export interface SeedElementBlueprint {
  id: string;
  type: string;
  name: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  variant?: string;
  color?: string;
  accentColor?: string;
  size?: 'small' | 'medium' | 'large';
  source: string;
}

/**
 * Initial curated world elements submitted automatically through Assist -> WorldAPI -> Core.
 */
export const INITIAL_ASSIST_ELEMENTS: SeedElementBlueprint[] = [
  {
    id: 'cafe-south-001',
    type: 'cafe',
    name: 'Corniche Roastery',
    region: 'south',
    neighborhood: 'south-cafes',
    variant: 'waterfront',
    color: '#d8b48a',
    accentColor: '#9a3412',
    size: 'large',
    source: 'Initial South Cafes anchor landmark',
  },
  {
    id: 'cafe-south-002',
    type: 'cafe',
    name: 'Qahwa Al-Nakhil',
    region: 'south',
    neighborhood: 'south-cafes',
    variant: 'courtyard',
    color: '#e5ccb0',
    accentColor: '#0f766e',
    size: 'medium',
    source: 'Second coffeehouse along South Cafes promenade',
  },
  {
    id: 'cafe-north-001',
    type: 'cafe',
    name: 'Citadel Espresso',
    region: 'north',
    neighborhood: 'north-market',
    variant: 'roastery',
    color: '#cbbba0',
    accentColor: '#7c2d12',
    size: 'medium',
    source: 'North Market square cafe',
  },
  {
    id: 'shop-north-001',
    type: 'shop',
    name: 'Saffron & Silk',
    region: 'north',
    neighborhood: 'north-market',
    variant: 'bazaar',
    color: '#dec5a4',
    accentColor: '#b45309',
    source: 'Market Square spice boutique',
  },
  {
    id: 'shop-north-002',
    type: 'shop',
    name: 'Academy Books',
    region: 'north',
    neighborhood: 'north-school',
    variant: 'studio',
    color: '#cbd5e1',
    accentColor: '#334155',
    source: 'Academy District bookshop',
  },
  {
    id: 'shop-south-001',
    type: 'shop',
    name: 'Atelier Azure',
    region: 'south',
    neighborhood: 'south-artists',
    variant: 'studio',
    color: '#e6d3bd',
    accentColor: '#1d4ed8',
    source: 'Artists Quarter gallery shop',
  },
  {
    id: 'shop-south-002',
    type: 'shop',
    name: 'Harbor Chandlery',
    region: 'south',
    neighborhood: 'south-port',
    variant: 'bazaar',
    color: '#cbd5e1',
    accentColor: '#0369a1',
    source: 'Harbor Port maritime outfitter',
  },
  {
    id: 'pavilion-south-001',
    type: 'lantern-pavilion',
    name: 'Crescent Lantern Pavilion',
    region: 'south',
    neighborhood: 'south-palms',
    variant: 'heritage',
    color: '#b6afa4',
    accentColor: '#1e3a5f',
    source: 'Demonstrates adding a new element exclusively through Assist',
  },
  {
    id: 'pavilion-north-001',
    type: 'lantern-pavilion',
    name: 'Castle Watch Pavilion',
    region: 'north',
    neighborhood: 'north-castle',
    variant: 'night-beacon',
    color: '#a8a29e',
    accentColor: '#4c1d95',
    source: 'North Castle courtyard lantern pavilion',
  },
  {
    id: 'tree-south-palms-01',
    type: 'tree',
    name: 'Oasis Date Palm I',
    region: 'south',
    neighborhood: 'south-palms',
    variant: 'palm',
    size: 'large',
    source: 'Palm Oasis avenue tree',
  },
  {
    id: 'tree-south-palms-02',
    type: 'tree',
    name: 'Oasis Date Palm II',
    region: 'south',
    neighborhood: 'south-palms',
    variant: 'palm',
    size: 'medium',
    source: 'Palm Oasis avenue tree',
  },
  {
    id: 'tree-north-quiet-01',
    type: 'tree',
    name: 'Quiet Cedar Cypress I',
    region: 'north',
    neighborhood: 'north-quiet',
    variant: 'cypress',
    size: 'large',
    source: 'Quiet Gardens grove',
  },
  {
    id: 'tree-north-quiet-02',
    type: 'tree',
    name: 'Quiet Heritage Oak',
    region: 'north',
    neighborhood: 'north-quiet',
    variant: 'oak',
    size: 'medium',
    source: 'Quiet Gardens courtyard oak',
  },
  {
    id: 'tree-north-school-01',
    type: 'tree',
    name: 'Academy Courtyard Oak',
    region: 'north',
    neighborhood: 'north-school',
    variant: 'oak',
    size: 'large',
    source: 'Academy District shade tree',
  },
  {
    id: 'tree-south-cafes-01',
    type: 'tree',
    name: 'Corniche Date Palm I',
    region: 'south',
    neighborhood: 'south-cafes',
    variant: 'palm',
    size: 'large',
    source: 'Cafe Corniche waterfront palm',
  },
  {
    id: 'tree-south-cafes-02',
    type: 'tree',
    name: 'Corniche Date Palm II',
    region: 'south',
    neighborhood: 'south-cafes',
    variant: 'palm',
    size: 'medium',
    source: 'Cafe Corniche patio palm',
  },
  {
    id: 'tree-north-castle-01',
    type: 'tree',
    name: 'Citadel Cypress',
    region: 'north',
    neighborhood: 'north-castle',
    variant: 'cypress',
    size: 'large',
    source: 'Castle Quarter courtyard cypress',
  },
  {
    id: 'tree-south-artists-01',
    type: 'tree',
    name: 'Atelier Olive Oak',
    region: 'south',
    neighborhood: 'south-artists',
    variant: 'oak',
    size: 'medium',
    source: 'Artists Quarter shade tree',
  },
  {
    id: 'shop-north-003',
    type: 'shop',
    name: 'Citadel Brassworks',
    region: 'north',
    neighborhood: 'north-castle',
    variant: 'bazaar',
    color: '#d6c7b2',
    accentColor: '#92400e',
    source: 'Castle Quarter artisan shop',
  },
];
