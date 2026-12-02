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
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getTerrainGroundHeight,
  isPointInNeighborhoodPolygon,
} from '../data/worldConfig';

export interface PlacementSlot {
  slotId: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  x: number;
  y: number;
  z: number;
  rotationY: number;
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
    const corners: Array<[number, number]> = [
      [x, z],
      [x - hw, z - hd],
      [x + hw, z - hd],
      [x - hw, z + hd],
      [x + hw, z + hd],
    ];
    for (const [cx, cz] of corners) {
      if (!isPointInNeighborhoodPolygon(neighborhood, cx, cz)) return false;
      if (this.isPointInRiver(cx, cz)) return false;
      if (this.isPointInBridgeExclusionZone(cx, cz, 2)) return false;
    }
    return true;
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

  public isClearOfRoadsAndInfra(x: number, z: number, pad = 9.5): boolean {
    if (this.isPointInRiver(x, z)) return false;
    const rz = getRiverCenterZ(x);
    if (Math.abs(z - rz) < getRiverBankHalfWidth(x) + pad) return false;
    if (this.isPointInBridgeExclusionZone(x, z, pad)) return false;

    for (const cp of CHECKPOINT_SLOTS) {
      if (Math.hypot(x - cp.x, z - cp.z) < 16) return false;
    }
    for (const rb of ROAD_ROUNDABOUTS) {
      if (Math.hypot(x - rb.center.x, z - rb.center.z) < rb.radius + rb.roadWidth * 0.5 + pad) {
        return false;
      }
    }
    for (const road of ROAD_POLYLINES) {
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const lenSq = dx * dx + dz * dz;
        const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
        const dist = Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz));
        if (dist < road.width * 0.5 + pad) return false;
      }
    }
    return true;
  }

  public inspectPointRules(
    x: number,
    z: number,
    footprint: FootprintSize = { width: 8, depth: 8 },
    neighborhood?: NeighborhoodId
  ): {
    groundHeight: number;
    inRiver: boolean;
    inBridgeZone: BridgeId | null;
    nearRoadOrInfra: boolean;
    insideRequestedNeighborhood: boolean;
    reason: string;
  } {
    const pad = Math.max(footprint.width, footprint.depth) * 0.5;
    const groundHeight = Number(this.getGroundHeightAt(x, z).toFixed(2));
    const inRiver =
      this.isPointInRiver(x, z) ||
      Math.abs(z - getRiverCenterZ(x)) < getRiverBankHalfWidth(x) + pad;
    const bridgeHit = this.isPointInBridgeExclusionZone(x, z, pad);
    const inBridgeZone = bridgeHit ? bridgeHit.id : null;
    const clearOfRoads = this.isClearOfRoadsAndInfra(x, z, Math.max(6, pad));
    const nearRoadOrInfra = !clearOfRoads && !inRiver && !inBridgeZone;
    const insideRequestedNeighborhood = neighborhood
      ? this.isFootprintInsideNeighborhood(neighborhood, x, z, footprint)
      : true;

    let reason = 'Valid ground point clear of river, bridges, roads, and checkpoints.';
    if (inRiver) {
      reason = 'Blocked: point or footprint falls inside the river channel exclusion corridor.';
    } else if (bridgeHit) {
      reason = `Blocked: protected bridge zone "${bridgeHit.name}" (${bridgeHit.id}).`;
    } else if (nearRoadOrInfra) {
      reason = 'Blocked: intersects road corridor, roundabout, or military checkpoint pad.';
    } else if (neighborhood && !insideRequestedNeighborhood) {
      reason = `Blocked: footprint (${footprint.width}x${footprint.depth}) extends outside neighborhood "${neighborhood}".`;
    }

    return {
      groundHeight,
      inRiver,
      inBridgeZone,
      nearRoadOrInfra,
      insideRequestedNeighborhood,
      reason,
    };
  }

  private buildSlotsForNeighborhood(def: NeighborhoodDefinition): PlacementSlot[] {
    const slots: PlacementSlot[] = [];
    const { minX, maxX, minZ, maxZ } = def.bounds;
    const targetCount = Math.max(16, def.slotColumns * def.slotRows);
    const blockRot = def.blockRotation ?? 0;

    // Sample candidate urban block coordinates across the entire polygon territory
    const cols = 10;
    const rows = 9;
    const padX = 24;
    const padZ = 22;
    const usableW = Math.max(40, maxX - minX - padX * 2);
    const usableD = Math.max(40, maxZ - minZ - padZ * 2);

    let index = 0;
    for (let r = 0; r < rows && slots.length < targetCount; r++) {
      for (let c = 0; c < cols && slots.length < targetCount; c++) {
        const tx = cols > 1 ? c / (cols - 1) : 0.5;
        const tz = rows > 1 ? r / (rows - 1) : 0.5;
        const staggerX = r % 2 === 1 ? 11 : -11;
        const x = Number((minX + padX + tx * usableW + staggerX).toFixed(2));
        const z = Number((minZ + padZ + tz * usableD).toFixed(2));

        if (!isPointInNeighborhoodPolygon(def.id, x, z)) continue;
        if (!this.isFootprintInsideNeighborhood(def.id, x, z, { width: 8, depth: 8 })) continue;
        if (!this.isClearOfRoadsAndInfra(x, z, 10)) continue;

        let tooClose = false;
        for (const prev of slots) {
          if (Math.hypot(x - prev.x, z - prev.z) < 28) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        index += 1;
        const baseYaw = def.region === 'north' ? 0 : Math.PI;
        const rotationY = Number((baseYaw + blockRot + ((r + c) % 3 - 1) * 0.08).toFixed(4));
        slots.push({
          slotId: `${def.id}-slot-${index}`,
          region: def.region,
          neighborhood: def.id,
          x,
          y: this.getGroundHeightAt(x, z),
          z,
          rotationY,
        });
      }
    }
    return slots;
  }
}
