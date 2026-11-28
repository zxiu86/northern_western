import {
  BridgeId,
  BridgeZoneInfo,
  FootprintSize,
  GeographySnapshot,
  NeighborhoodId,
  NeighborhoodInfo,
  RegionId,
} from '../api/APIContract';
import {
  BRIDGE_ZONES,
  BridgeZoneDefinition,
  NEIGHBORHOODS,
  NeighborhoodDefinition,
  REGIONS,
  WORLD_DIMENSIONS,
} from '../data/worldConfig';

export interface PlacementSlot {
  slotId: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  maxFootprint: FootprintSize;
}

/**
 * Geography — Pure Authoritative Spatial Rules & Map Definitions
 * ---------------------------------------------------------------------------
 * Enforces North/South separation, river channel bounds, protected bridge
 * exclusion zones, neighborhood boundaries, ground elevation, and slot grids.
 */
export class Geography {
  private readonly neighborhoodMap = new Map<NeighborhoodId, NeighborhoodDefinition>();
  private readonly bridgeMap = new Map<BridgeId, BridgeZoneDefinition>();
  private readonly slotsByNeighborhood = new Map<NeighborhoodId, PlacementSlot[]>();

  constructor() {
    for (const n of NEIGHBORHOODS) {
      this.neighborhoodMap.set(n.id, n);
      this.slotsByNeighborhood.set(n.id, this.buildSlotsForNeighborhood(n));
    }
    for (const b of BRIDGE_ZONES) {
      this.bridgeMap.set(b.id, b);
    }
  }

  public isValidRegion(region: string): region is RegionId {
    return region === 'north' || region === 'south';
  }

  public isValidNeighborhood(neighborhood: string): neighborhood is NeighborhoodId {
    return this.neighborhoodMap.has(neighborhood as NeighborhoodId);
  }

  public getNeighborhood(id: NeighborhoodId): NeighborhoodDefinition | undefined {
    return this.neighborhoodMap.get(id);
  }

  public doesNeighborhoodBelongToRegion(neighborhood: NeighborhoodId, region: RegionId): boolean {
    const def = this.neighborhoodMap.get(neighborhood);
    return !!def && def.region === region;
  }

  public isBridgeIdentifier(zoneOrIdentifier: string | undefined): boolean {
    if (!zoneOrIdentifier) return false;
    const normalized = zoneOrIdentifier.trim().toLowerCase();
    if (normalized.includes('bridge')) return true;
    return this.bridgeMap.has(normalized as BridgeId);
  }

  public isPointInRiver(z: number): boolean {
    return Math.abs(z - WORLD_DIMENSIONS.riverCenterZ) <= WORLD_DIMENSIONS.bankWalkwayHalfWidth;
  }

  public isPointInBridgeExclusionZone(x: number, z: number, padding = 0): BridgeZoneDefinition | null {
    for (const bridge of BRIDGE_ZONES) {
      const b = bridge.exclusionBounds;
      if (
        x >= b.minX - padding &&
        x <= b.maxX + padding &&
        z >= b.minZ - padding &&
        z <= b.maxZ + padding
      ) {
        return bridge;
      }
    }
    return null;
  }

  public isFootprintInsideNeighborhood(
    neighborhood: NeighborhoodId,
    x: number,
    z: number,
    footprint: FootprintSize
  ): boolean {
    const def = this.neighborhoodMap.get(neighborhood);
    if (!def) return false;
    const hw = footprint.width / 2;
    const hd = footprint.depth / 2;
    return (
      x - hw >= def.bounds.minX &&
      x + hw <= def.bounds.maxX &&
      z - hd >= def.bounds.minZ &&
      z + hd <= def.bounds.maxZ
    );
  }

  public getGroundHeightAt(x: number, z: number): number {
    // River bed depression
    const absZ = Math.abs(z - WORLD_DIMENSIONS.riverCenterZ);
    if (absZ < WORLD_DIMENSIONS.riverHalfWidth) {
      const t = 1 - absZ / WORLD_DIMENSIONS.riverHalfWidth;
      return -2.4 * t - 0.35;
    }

    // Waterfront embankment rise
    if (absZ < WORLD_DIMENSIONS.bankWalkwayHalfWidth) {
      return 0.15;
    }

    // Check neighborhood terrace elevation
    for (const n of NEIGHBORHOODS) {
      if (
        x >= n.bounds.minX - 2 &&
        x <= n.bounds.maxX + 2 &&
        z >= n.bounds.minZ - 2 &&
        z <= n.bounds.maxZ + 2
      ) {
        return n.elevation;
      }
    }

    // Gentle outer hills beyond playable bounds
    const distFromCenter = Math.hypot(x * 0.7, z);
    if (distFromCenter > 98) {
      const hillFactor = Math.min((distFromCenter - 98) / 60, 1);
      const wave =
        Math.sin(x * 0.045) * Math.cos(z * 0.045) * 3.5 +
        Math.sin(x * 0.09 + 1.1) * 1.4;
      return 0.4 + hillFactor * (7.5 + wave);
    }

    return 0.2;
  }

  public getSlotsForNeighborhood(id: NeighborhoodId): PlacementSlot[] {
    return this.slotsByNeighborhood.get(id) ?? [];
  }

  public getAllBridges(): BridgeZoneInfo[] {
    return BRIDGE_ZONES.map((b) => ({
      id: b.id,
      name: b.name,
      protected: true,
      buildable: false,
      bounds: { ...b.exclusionBounds },
    }));
  }

  public getSnapshot(occupancyByNeighborhood: Map<NeighborhoodId, number>): GeographySnapshot {
    const neighborhoods: NeighborhoodInfo[] = NEIGHBORHOODS.map((n) => {
      const slots = this.slotsByNeighborhood.get(n.id) ?? [];
      return {
        id: n.id,
        region: n.region,
        nameEn: n.nameEn,
        nameAr: n.nameAr,
        description: n.description,
        center: {
          x: (n.bounds.minX + n.bounds.maxX) / 2,
          y: n.elevation,
          z: (n.bounds.minZ + n.bounds.maxZ) / 2,
        },
        bounds: { ...n.bounds },
        capacity: slots.length,
        occupiedCount: occupancyByNeighborhood.get(n.id) ?? 0,
        accentColor: n.accentColor,
      };
    });

    return {
      regions: REGIONS.map((r) => ({ id: r.id, nameEn: r.nameEn, nameAr: r.nameAr })),
      neighborhoods,
      bridges: this.getAllBridges(),
    };
  }

  private buildSlotsForNeighborhood(def: NeighborhoodDefinition): PlacementSlot[] {
    const slots: PlacementSlot[] = [];
    const { minX, maxX, minZ, maxZ } = def.bounds;
    const padX = 4.2;
    const padZ = 4.6;
    const usableW = maxX - minX - padX * 2;
    const usableD = maxZ - minZ - padZ * 2;
    const cols = def.slotColumns;
    const rows = def.slotRows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = cols > 1 ? c / (cols - 1) : 0.5;
        const tz = rows > 1 ? r / (rows - 1) : 0.5;
        const x = Number((minX + padX + tx * usableW).toFixed(2));
        const z = Number((minZ + padZ + tz * usableD).toFixed(2));
        // Face buildings toward the river/central boulevards
        const rotationY = def.region === 'north' ? 0 : Math.PI;
        slots.push({
          slotId: `${def.id}-slot-${r + 1}-${c + 1}`,
          region: def.region,
          neighborhood: def.id,
          x,
          y: def.elevation,
          z,
          rotationY,
          maxFootprint: { width: 7.4, depth: 7.4 },
        });
      }
    }
    return slots;
  }
}
