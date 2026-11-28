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
  CHECKPOINT_SLOTS,
  CheckpointSlotDef,
  NEIGHBORHOODS,
  NeighborhoodDefinition,
  REGIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getTerrainGroundHeight,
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
 * Enforces North/South separation, winding river channel bounds, protected
 * bridge crossing corridors, checkpoint approach pads, neighborhood
 * boundaries, ground elevation, and slot grids.
 */
export class Geography {
  private readonly neighborhoodMap = new Map<NeighborhoodId, NeighborhoodDefinition>();
  private readonly bridgeMap = new Map<BridgeId, BridgeZoneDefinition>();
  private readonly checkpointMap = new Map<string, CheckpointSlotDef>();
  private readonly slotsByNeighborhood = new Map<NeighborhoodId, PlacementSlot[]>();

  constructor() {
    for (const n of NEIGHBORHOODS) {
      this.neighborhoodMap.set(n.id, n);
      this.slotsByNeighborhood.set(n.id, this.buildSlotsForNeighborhood(n));
    }
    for (const b of BRIDGE_ZONES) {
      this.bridgeMap.set(b.id, b);
    }
    for (const cp of CHECKPOINT_SLOTS) {
      this.checkpointMap.set(cp.slotId, cp);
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

  public getBridgeZone(id: string): BridgeZoneDefinition | undefined {
    return this.bridgeMap.get(id as BridgeId);
  }

  public getCheckpointSlot(slotId: string): CheckpointSlotDef | undefined {
    return this.checkpointMap.get(slotId);
  }

  public getAllCheckpointSlots(): CheckpointSlotDef[] {
    return CHECKPOINT_SLOTS;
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

  public isPointInRiver(xOrZ: number, maybeZ?: number): boolean {
    const x = maybeZ === undefined ? 0 : xOrZ;
    const z = maybeZ === undefined ? xOrZ : maybeZ;
    const centerZ = getRiverCenterZ(x);
    return Math.abs(z - centerZ) <= getRiverBankHalfWidth(x);
  }

  public isPointInBridgeExclusionZone(x: number, z: number, padding = 0): BridgeZoneDefinition | null {
    for (const bridge of BRIDGE_ZONES) {
      const dx = x - bridge.centerX;
      const dz = z - bridge.centerZ;
      // Project onto bridge longitudinal axis (axisX, axisZ) and lateral axis (axisZ, -axisX)
      const alongSpan = Math.abs(dx * bridge.axisX + dz * bridge.axisZ);
      const acrossSpan = Math.abs(dx * bridge.axisZ - dz * bridge.axisX);
      if (
        alongSpan <= bridge.deckLength * 0.5 + 4 + padding &&
        acrossSpan <= bridge.deckWidth * 0.5 + 4 + padding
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
    return getTerrainGroundHeight(x, z);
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
    const padX = 16;
    const padZ = 14;
    const usableW = maxX - minX - padX * 2;
    const usableD = maxZ - minZ - padZ * 2;
    const cols = def.slotColumns;
    const rows = def.slotRows;
    const blockRot = def.blockRotation ?? 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = cols > 1 ? c / (cols - 1) : 0.5;
        const tz = rows > 1 ? r / (rows - 1) : 0.5;
        // Subtle organic street-row stagger so blocks feel lived-in rather than rigid checkerboards
        const staggerX = r % 2 === 1 ? 6.5 : -6.5;
        const x = Number(Math.min(maxX - padX, Math.max(minX + padX, minX + padX + tx * usableW + staggerX)).toFixed(2));
        const z = Number((minZ + padZ + tz * usableD).toFixed(2));
        const baseYaw = def.region === 'north' ? 0 : Math.PI;
        const rotationY = Number((baseYaw + blockRot + ((r + c) % 3 - 1) * 0.06).toFixed(4));
        slots.push({
          slotId: `${def.id}-slot-${r + 1}-${c + 1}`,
          region: def.region,
          neighborhood: def.id,
          x,
          y: this.getGroundHeightAt(x, z),
          z,
          rotationY,
          maxFootprint: { width: 12, depth: 12 },
        });
      }
    }
    return slots;
  }
}
