import {
  BridgeId,
  BridgeZoneInfo,
  DistrictId,
  FootprintSize,
  GeographySnapshot,
  RegionId,
} from '../api/APIContract';
import {
  BRIDGE_ZONES,
  BridgeZoneDefinition,
  CHECKPOINT_SLOTS,
  CheckpointSlotDef,
  REGIONS,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getTerrainGroundHeight,
} from '../data/worldConfig';
import {
  DISTRICT_BY_ID,
  findStrictDistrictAtPoint,
  isFootprintStrictlyInDistrict,
} from '../world/DistrictDefinitions';
import { solveFrontGateOrientation } from '../world/HouseGateSolver';

export interface PlacementSlot {
  slotId: string;
  region: RegionId;
  districtId: DistrictId;
  x: number;
  y: number;
  z: number;
  rotationY: number;
}

/**
 * Geography — Pure Authoritative Spatial Rules & Map Definitions
 * ---------------------------------------------------------------------------
 * Enforces the open green North Reserve + International Highway boundary,
 * South River City buildable territory, winding river channel bounds,
 * single central Grand Crossing bridge exclusion corridor, South-side border
 * checkpoint pads, ground elevation, and unified South City slot grid.
 */
export class Geography {
  private readonly bridgeMap = new Map<BridgeId, BridgeZoneDefinition>();
  private readonly checkpointMap = new Map<string, CheckpointSlotDef>();
  private readonly southBuildableSlots: PlacementSlot[];

  constructor() {
    for (const b of BRIDGE_ZONES) {
      this.bridgeMap.set(b.id, b);
    }
    for (const cp of CHECKPOINT_SLOTS) {
      this.checkpointMap.set(cp.slotId, cp);
    }
    this.southBuildableSlots = this.buildSouthCitySlots();
  }

  public isValidRegion(region: string): region is RegionId {
    return region === 'north' || region === 'south';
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

  public isPointOnSouthBank(x: number, z: number, bankBuffer = 5): boolean {
    const rz = getRiverCenterZ(x);
    return z - rz > getRiverBankHalfWidth(x) + bankBuffer;
  }

  public isFootprintInBuildableTerritory(
    region: RegionId,
    x: number,
    z: number,
    footprint: FootprintSize
  ): boolean {
    // North bank is strictly protected open green reserve + single International Highway.
    if (region !== 'south') return false;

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
      if (cx < -765 || cx > 765 || cz > 760) return false;
      if (!this.isPointOnSouthBank(cx, cz, 4)) return false;
      if (this.isPointInRiver(cx, cz)) return false;
      if (this.isPointInBridgeExclusionZone(cx, cz, 2)) return false;
    }
    return true;
  }

  public getGroundHeightAt(x: number, z: number): number {
    return getTerrainGroundHeight(x, z);
  }

  public getAllBuildableSlots(): PlacementSlot[] {
    return this.southBuildableSlots;
  }

  public getSlotsForRegion(region: RegionId): PlacementSlot[] {
    return region === 'south' ? this.southBuildableSlots : [];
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

  public getSnapshot(occupiedUrbanCount: number): GeographySnapshot {
    return {
      regions: REGIONS.map((r) => ({ id: r.id, nameEn: r.nameEn, nameAr: r.nameAr })),
      totalUrbanCapacity: this.southBuildableSlots.length,
      occupiedUrbanCount,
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
    region: RegionId = 'south',
    targetDistrictId?: DistrictId
  ): {
    groundHeight: number;
    inRiver: boolean;
    inBridgeZone: BridgeId | null;
    nearRoadOrInfra: boolean;
    insideBuildTerritory: boolean;
    insideDistrict: boolean;
    districtId: DistrictId | null;
    districtNameAr: string | null;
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
    const insideBuildTerritory = this.isFootprintInBuildableTerritory(region, x, z, footprint);

    const pointDistrict = region === 'south' ? findStrictDistrictAtPoint(x, z) : null;
    const footprintDistrict =
      region === 'south'
        ? isFootprintStrictlyInDistrict(x, z, footprint, targetDistrictId)
        : null;
    const insideDistrict = footprintDistrict !== null;
    const districtId = footprintDistrict?.id ?? pointDistrict?.id ?? null;
    const districtNameAr = footprintDistrict?.nameAr ?? pointDistrict?.nameAr ?? null;

    let reason = districtNameAr
      ? `Valid South River City buildable location inside ${districtNameAr}.`
      : 'Valid South River City ground point clear of river, bridge, roads, and checkpoint.';
    if (inRiver) {
      reason = 'Blocked: point or footprint falls inside the river channel exclusion corridor.';
    } else if (bridgeHit) {
      reason = `Blocked: protected bridge zone "${bridgeHit.name}" (${bridgeHit.id}).`;
    } else if (nearRoadOrInfra) {
      reason = 'Blocked: intersects road corridor, roundabout, or checkpoint pad.';
    } else if (region !== 'south' || !this.isPointOnSouthBank(x, z, 4)) {
      reason = 'Blocked: North bank is an open green reserve reserved exclusively for the International Highway.';
    } else if (!pointDistrict) {
      reason =
        'مرفوض: هذه المنطقة غير مضمنة ضمن الأحياء الثمانية المعتمدة (خارج حدود الحي) — غير مسموح بالبناء هنا.';
    } else if (targetDistrictId && pointDistrict.id !== targetDistrictId) {
      const targetDef = DISTRICT_BY_ID[targetDistrictId];
      reason = `مرفوض: الإحداثيات تقع في "${pointDistrict.nameAr}" وليس في الحي المختار "${targetDef?.nameAr ?? targetDistrictId}".`;
    } else if (!insideDistrict) {
      reason = `مرفوض: مساحة المبنى (${footprint.width}x${footprint.depth}) تخرج عن حدود الحي المعتمد "${pointDistrict.nameAr}".`;
    } else if (!insideBuildTerritory) {
      reason = `Blocked: footprint (${footprint.width}x${footprint.depth}) extends outside South River City buildable bounds.`;
    }

    return {
      groundHeight,
      inRiver,
      inBridgeZone,
      nearRoadOrInfra,
      insideBuildTerritory,
      insideDistrict,
      districtId,
      districtNameAr,
      reason,
    };
  }

  private buildSouthCitySlots(): PlacementSlot[] {
    const slots: PlacementSlot[] = [];
    const minX = -695;
    const maxX = 695;
    const minZ = 82;
    const maxZ = 740;
    const stepX = 32;
    const stepZ = 28;

    let row = 0;
    let index = 0;
    for (let z = minZ; z <= maxZ; z += stepZ, row++) {
      const staggerX = row % 2 === 1 ? 14 : 0;
      for (let x = minX + staggerX; x <= maxX; x += stepX) {
        const px = Number(x.toFixed(2));
        const pz = Number(z.toFixed(2));
        if (!this.isFootprintInBuildableTerritory('south', px, pz, { width: 8, depth: 8 })) {
          continue;
        }
        if (!this.isClearOfRoadsAndInfra(px, pz, 10)) continue;
        const hitDistrict = isFootprintStrictlyInDistrict(px, pz, { width: 8, depth: 8 });
        if (!hitDistrict) continue;

        let tooClose = false;
        for (const prev of slots) {
          if (Math.hypot(px - prev.x, pz - prev.z) < 26) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        index += 1;
        const gate = solveFrontGateOrientation(px, pz, 'south');
        slots.push({
          slotId: `south-slot-${index}`,
          region: 'south',
          districtId: hitDistrict.id,
          x: px,
          y: this.getGroundHeightAt(px, pz),
          z: pz,
          rotationY: Number(gate.yaw.toFixed(4)),
        });
      }
    }
    return slots;
  }
}
