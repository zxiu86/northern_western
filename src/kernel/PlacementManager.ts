import {
  ClusterSearchRequest,
  ClusterSearchResult,
  CoordinateInspectionResult,
  DistrictId,
  ElementManifest,
  FootprintSize,
  PlacementAssignment,
  RegionId,
  RelocateElementInput,
  SpaceCheckRequest,
  SpaceInspectionReport,
  ValidLocationCandidate,
} from '../api/APIContract';
import {
  DISTRICT_BY_ID,
  findStrictDistrictAtPoint,
  isFootprintStrictlyInDistrict,
} from '../world/DistrictDefinitions';
import { solveFrontGateOrientation } from '../world/HouseGateSolver';
import { Geography, PlacementSlot } from './Geography';

export interface PlacementValidationResult {
  ok: boolean;
  reason?: string;
  placement?: PlacementAssignment;
}

/**
 * PlacementManager — Slot Resolution, Occupancy & Infrastructure Protection
 * ---------------------------------------------------------------------------
 * Resolves exact world coordinates for incoming element manifests across the
 * South River City territory using Geography rules, prevents collisions and
 * overlaps, protects the open North Reserve + International Highway from
 * urban sprawl, and supports bridge-center & South checkpoint infrastructure.
 */
export class PlacementManager {
  private readonly occupiedSlots = new Map<string, string>(); // slotId -> elementId
  private readonly elementToSlot = new Map<string, PlacementAssignment>(); // elementId -> PlacementAssignment

  constructor(private readonly geography: Geography) {}

  public resolvePlacement(
    manifest: ElementManifest,
    options?: { ignoreElementId?: string }
  ): PlacementValidationResult {
    const ignoreId = options?.ignoreElementId;
    const role = manifest.role ?? 'urban';

    // Explicit central bridge crossing resolution
    if (role === 'bridge') {
      const slotId = manifest.infrastructureSlot?.trim();
      const bridge = slotId ? this.geography.getBridgeZone(slotId) : undefined;
      if (!bridge) {
        return {
          ok: false,
          reason: `Bridge element "${manifest.id}" must declare a valid "infrastructureSlot" ("bridge-center").`,
        };
      }
      const occupant = this.occupiedSlots.get(bridge.id);
      if (occupant && occupant !== ignoreId) {
        return {
          ok: false,
          reason: `Bridge crossing "${bridge.id}" is already occupied by element "${occupant}". Remove or replace it first.`,
        };
      }
      const placement: PlacementAssignment = {
        slotId: bridge.id,
        region: manifest.region,
        position: {
          x: bridge.centerX,
          y: bridge.deckElevation,
          z: bridge.centerZ,
        },
        rotationY: bridge.rotationY,
        footprint: manifest.footprint
          ? { ...manifest.footprint }
          : { width: bridge.deckWidth, depth: bridge.deckLength },
      };
      if (!ignoreId) {
        this.occupiedSlots.set(bridge.id, manifest.id);
        this.elementToSlot.set(manifest.id, placement);
      }
      return { ok: true, placement };
    }

    // Explicit South bridge-approach military checkpoint element resolution
    if (role === 'checkpoint') {
      const slotId = manifest.infrastructureSlot?.trim();
      const cp = slotId ? this.geography.getCheckpointSlot(slotId) : undefined;
      if (!cp) {
        return {
          ok: false,
          reason: `Checkpoint element "${manifest.id}" must declare a valid "infrastructureSlot" South checkpoint pad ID.`,
        };
      }
      const occupant = this.occupiedSlots.get(cp.slotId);
      if (occupant && occupant !== ignoreId) {
        return {
          ok: false,
          reason: `Checkpoint slot "${cp.slotId}" is already occupied by "${occupant}".`,
        };
      }
      const placement: PlacementAssignment = {
        slotId: cp.slotId,
        region: cp.region,
        position: {
          x: cp.x,
          y: this.geography.getGroundHeightAt(cp.x, cp.z),
          z: cp.z,
        },
        rotationY: cp.rotationY,
        footprint: manifest.footprint
          ? { ...manifest.footprint }
          : { width: cp.width, depth: cp.depth },
      };
      if (!ignoreId) {
        this.occupiedSlots.set(cp.slotId, manifest.id);
        this.elementToSlot.set(manifest.id, placement);
      }
      return { ok: true, placement };
    }

    // Standard urban element validation (South River City only)
    if (manifest.region !== 'south') {
      return {
        ok: false,
        reason: `North Reserve protection: urban element "${manifest.id}" cannot be built in region "${manifest.region}". Only South River City accepts urban construction.`,
      };
    }

    if (manifest.districtId && !DISTRICT_BY_ID[manifest.districtId]) {
      return {
        ok: false,
        reason: `Unknown district "${String(manifest.districtId)}". Urban construction requires one of the 8 approved South River City districts.`,
      };
    }

    if (this.geography.isBridgeIdentifier(manifest.requestedZone)) {
      return {
        ok: false,
        reason: `Protected infrastructure violation: "${manifest.requestedZone}" is a non-buildable bridge zone controlled exclusively by Core.`,
      };
    }

    if (manifest.requestedCoordinates) {
      const { x, z } = manifest.requestedCoordinates;
      const bridgeHit = this.geography.isPointInBridgeExclusionZone(x, z, 2.5);
      if (bridgeHit) {
        return {
          ok: false,
          reason: `Protected bridge exclusion violation: requested coordinates (${x}, ${z}) fall inside "${bridgeHit.name}" (${bridgeHit.id}).`,
        };
      }
      if (this.geography.isPointInRiver(x, z)) {
        return {
          ok: false,
          reason: `River channel violation: requested (${x}, ${z}) lies inside the protected waterway.`,
        };
      }
      if (!this.geography.isPointOnSouthBank(x, z, 4)) {
        return {
          ok: false,
          reason: `North Reserve protection: requested coordinates (${x}, ${z}) lie outside South River City territory.`,
        };
      }
      const strictCoordDistrict = findStrictDistrictAtPoint(x, z);
      if (!strictCoordDistrict) {
        return {
          ok: false,
          reason: `Non-district territory violation: (${x}, ${z}) is outside the 8 approved South River City districts. Construction is forbidden in non-district areas.`,
        };
      }
      if (manifest.districtId && strictCoordDistrict.id !== manifest.districtId) {
        return {
          ok: false,
          reason: `District mismatch: (${x}, ${z}) falls inside "${strictCoordDistrict.nameAr}" instead of "${DISTRICT_BY_ID[manifest.districtId].nameAr}".`,
        };
      }
    }

    const footprint: FootprintSize = manifest.footprint ?? this.inferGenericFootprint(manifest);
    if (footprint.width <= 0 || footprint.depth <= 0) {
      return {
        ok: false,
        reason: `Invalid footprint dimensions (${footprint.width} x ${footprint.depth}). Width and depth must be positive.`,
      };
    }

    if (ignoreId) {
      const current = this.elementToSlot.get(ignoreId);
      if (current && current.region === manifest.region) {
        const slot = this.geography
          .getSlotsForRegion(manifest.region)
          .find((s) => s.slotId === current.slotId);
        const strictExisting = slot
          ? isFootprintStrictlyInDistrict(slot.x, slot.z, footprint, manifest.districtId)
          : null;
        if (
          slot &&
          strictExisting &&
          !this.overlapsAnyAssigned(slot.x, slot.z, footprint, ignoreId) &&
          this.geography.isFootprintInBuildableTerritory(manifest.region, slot.x, slot.z, footprint)
        ) {
          const updatedPlacement: PlacementAssignment = {
            ...current,
            districtId: strictExisting.id,
            footprint: { ...footprint },
          };
          return { ok: true, placement: updatedPlacement };
        }
      }
    }

    if (
      manifest.requestedCoordinates &&
      (manifest.placementMode === 'cluster' || manifest.placementMode === 'exact')
    ) {
      const rx = Number(manifest.requestedCoordinates.x.toFixed(2));
      const rz = Number(manifest.requestedCoordinates.z.toFixed(2));
      const halfMax = Math.max(footprint.width, footprint.depth) / 2;

      const bridgeCollision = this.geography.isPointInBridgeExclusionZone(rx, rz, halfMax);
      if (bridgeCollision) {
        return {
          ok: false,
          reason: `Protected bridge exclusion violation: (${rx}, ${rz}) falls inside "${bridgeCollision.name}" (${bridgeCollision.id}).`,
        };
      }
      if (this.geography.isPointInRiver(rx, rz)) {
        return {
          ok: false,
          reason: `River channel violation: (${rx}, ${rz}) lies inside the protected waterway.`,
        };
      }
      if (!this.geography.isClearOfRoadsAndInfra(rx, rz, Math.max(6, halfMax))) {
        return {
          ok: false,
          reason: `Road/infrastructure violation: (${rx}, ${rz}) intersects a road corridor, roundabout, or checkpoint.`,
        };
      }
      if (!this.geography.isFootprintInBuildableTerritory(manifest.region, rx, rz, footprint)) {
        return {
          ok: false,
          reason: `Footprint ${footprint.width}x${footprint.depth} at (${rx}, ${rz}) extends outside South River City buildable territory.`,
        };
      }
      const strictFootprintDistrict = isFootprintStrictlyInDistrict(
        rx,
        rz,
        footprint,
        manifest.districtId
      );
      if (!strictFootprintDistrict) {
        return {
          ok: false,
          reason: `District boundary violation: (${rx}, ${rz}) falls outside ${
            manifest.districtId
              ? `"${DISTRICT_BY_ID[manifest.districtId].nameAr}"`
              : 'any approved district polygon'
          }.`,
        };
      }
      if (this.overlapsAnyAssigned(rx, rz, footprint, ignoreId)) {
        return {
          ok: false,
          reason: `Spacing violation: (${rx}, ${rz}) violates the required 3m edge-to-edge clearance with an existing building.`,
        };
      }

      const desiredSlotId =
        manifest.infrastructureSlot?.trim() ||
        `cluster-${manifest.region}-${Math.round(rx * 10)}_${Math.round(rz * 10)}`;
      const existingOccupant = this.occupiedSlots.get(desiredSlotId);
      if (existingOccupant && existingOccupant !== ignoreId) {
        return {
          ok: false,
          reason: `Cluster slot "${desiredSlotId}" is already occupied by "${existingOccupant}".`,
        };
      }

      const requestedYaw =
        typeof manifest.settings?.rotationY === 'number'
          ? manifest.settings.rotationY
          : solveFrontGateOrientation(rx, rz, manifest.region).yaw;

      const exactPlacement: PlacementAssignment = {
        slotId: desiredSlotId,
        region: manifest.region,
        districtId: strictFootprintDistrict.id,
        position: {
          x: rx,
          y: this.geography.getGroundHeightAt(rx, rz),
          z: rz,
        },
        rotationY: requestedYaw,
        footprint: { ...footprint },
      };

      if (!ignoreId) {
        this.occupiedSlots.set(desiredSlotId, manifest.id);
        this.elementToSlot.set(manifest.id, exactPlacement);
      }
      return { ok: true, placement: exactPlacement };
    }

    const allSlots = this.geography.getSlotsForRegion(manifest.region);
    const slots = manifest.districtId
      ? allSlots.filter((s) => s.districtId === manifest.districtId)
      : allSlots;
    if (slots.length === 0) {
      return {
        ok: false,
        reason: manifest.districtId
          ? `No buildable slots exist in district "${DISTRICT_BY_ID[manifest.districtId].nameAr}".`
          : `No buildable slots exist in region "${manifest.region}".`,
      };
    }

    const candidate = this.findAvailableSlot(
      slots,
      footprint,
      manifest.id,
      ignoreId,
      manifest.districtId
    );
    if (!candidate) {
      return {
        ok: false,
        reason: manifest.districtId
          ? `District "${DISTRICT_BY_ID[manifest.districtId].nameAr}" has no available clear slot for "${manifest.id}" (${footprint.width}x${footprint.depth}).`
          : `South River City has no available clear slot for "${manifest.id}" (${footprint.width}x${footprint.depth}).`,
      };
    }

    const halfMax = Math.max(footprint.width, footprint.depth) / 2;
    const bridgeCollision = this.geography.isPointInBridgeExclusionZone(candidate.x, candidate.z, halfMax);
    if (bridgeCollision) {
      return {
        ok: false,
        reason: `Placement rejected: resolved slot "${candidate.slotId}" intersects protected bridge "${bridgeCollision.id}".`,
      };
    }

    if (!this.geography.isFootprintInBuildableTerritory(manifest.region, candidate.x, candidate.z, footprint)) {
      return {
        ok: false,
        reason: `Footprint ${footprint.width}x${footprint.depth} exceeds buildable territory boundaries.`,
      };
    }

    const resolvedDist =
      isFootprintStrictlyInDistrict(candidate.x, candidate.z, footprint, manifest.districtId) ??
      DISTRICT_BY_ID[candidate.districtId];

    const placement: PlacementAssignment = {
      slotId: candidate.slotId,
      region: candidate.region,
      districtId: resolvedDist.id,
      position: {
        x: candidate.x,
        y: this.geography.getGroundHeightAt(candidate.x, candidate.z),
        z: candidate.z,
      },
      rotationY: candidate.rotationY,
      footprint: { ...footprint },
    };

    if (!ignoreId) {
      this.occupiedSlots.set(candidate.slotId, manifest.id);
      this.elementToSlot.set(manifest.id, placement);
    }

    return { ok: true, placement };
  }

  public commitPlacement(elementId: string, placement: PlacementAssignment): void {
    const existing = this.elementToSlot.get(elementId);
    if (existing && existing.slotId !== placement.slotId) {
      this.occupiedSlots.delete(existing.slotId);
    }
    this.occupiedSlots.set(placement.slotId, elementId);
    this.elementToSlot.set(elementId, placement);
  }

  public release(elementId: string): void {
    const existing = this.elementToSlot.get(elementId);
    if (!existing) return;
    this.occupiedSlots.delete(existing.slotId);
    this.elementToSlot.delete(elementId);
  }

  public getPlacement(elementId: string): PlacementAssignment | undefined {
    return this.elementToSlot.get(elementId);
  }

  public getOccupancyCount(): number {
    let count = 0;
    for (const assignment of this.elementToSlot.values()) {
      if (
        assignment.slotId.startsWith('bridge-') ||
        assignment.slotId.startsWith('checkpoint-')
      ) {
        continue;
      }
      count += 1;
    }
    return count;
  }

  public relocatePlacements(
    updates: RelocateElementInput[]
  ): { ok: boolean; reason?: string; placements?: Map<string, PlacementAssignment> } {
    if (updates.length === 0) {
      return { ok: true, placements: new Map() };
    }

    const ignoreIds = new Set(updates.map((u) => u.elementId));
    const resolved = new Map<string, PlacementAssignment>();
    const acceptedBoxes: Array<{ x: number; z: number; width: number; depth: number }> = [];

    for (const u of updates) {
      const existing = this.elementToSlot.get(u.elementId);
      if (!existing) {
        return {
          ok: false,
          reason: `Cannot relocate "${u.elementId}": no active placement found in Core.`,
        };
      }
      if (existing.slotId.startsWith('bridge-') || existing.slotId.startsWith('checkpoint-')) {
        return {
          ok: false,
          reason: `Infrastructure element "${u.elementId}" cannot be relocated out of protected slots.`,
        };
      }

      const rx = Number(u.position.x.toFixed(2));
      const rz = Number(u.position.z.toFixed(2));
      const fp = { ...existing.footprint };
      const halfMax = Math.max(fp.width, fp.depth) * 0.5;

      if (!this.geography.isFootprintInBuildableTerritory('south', rx, rz, fp)) {
        return {
          ok: false,
          reason: `مرفوض: إحداثيات النقل (${rx}, ${rz}) تقع خارج حدود البناء في جنوب مدينة النهر.`,
        };
      }
      if (!this.geography.isClearOfRoadsAndInfra(rx, rz, Math.max(6, halfMax))) {
        return {
          ok: false,
          reason: `مرفوض: الموقع الجديد (${rx}, ${rz}) يتقاطع مع شارع أو دوار أو حاجز.`,
        };
      }
      const strictDist = isFootprintStrictlyInDistrict(rx, rz, fp, u.districtId);
      if (!strictDist) {
        return {
          ok: false,
          reason: `مرفوض: الموقع الجديد (${rx}, ${rz}) خارج الأحياء الثمانية المعتمدة (غير مسموح خارج الحي).`,
        };
      }

      // Check collisions against static external elements not in this moved batch
      const margin = 1.5;
      const hw = fp.width * 0.5 + margin;
      const hd = fp.depth * 0.5 + margin;
      for (const [otherId, other] of this.elementToSlot.entries()) {
        if (ignoreIds.has(otherId)) continue;
        if (other.slotId.startsWith('bridge-') || other.slotId.startsWith('checkpoint-')) continue;
        const ohw = other.footprint.width * 0.5 + margin;
        const ohd = other.footprint.depth * 0.5 + margin;
        if (
          Math.abs(rx - other.position.x) < hw + ohw - 0.01 &&
          Math.abs(rz - other.position.z) < hd + ohd - 0.01
        ) {
          return {
            ok: false,
            reason: `مرفوض: الموقع الجديد يتعارض مع مبنى آخر موجود ("${otherId}").`,
          };
        }
      }

      // Check collisions against siblings already placed in this batch
      for (const prev of acceptedBoxes) {
        const phw = prev.width * 0.5 + margin;
        const phd = prev.depth * 0.5 + margin;
        if (Math.abs(rx - prev.x) < hw + phw - 0.01 && Math.abs(rz - prev.z) < hd + phd - 0.01) {
          return {
            ok: false,
            reason: `مرفوض: تداخل بين منازل المجموعة أثناء النقل عند (${rx}, ${rz}).`,
          };
        }
      }

      const nextSlotId =
        u.slotId?.trim() || `cluster-south-${Math.round(rx * 10)}_${Math.round(rz * 10)}`;
      const occupant = this.occupiedSlots.get(nextSlotId);
      if (occupant && !ignoreIds.has(occupant)) {
        return {
          ok: false,
          reason: `الموقع المستهدف "${nextSlotId}" مشغول بالفعل بعنصر "${occupant}".`,
        };
      }

      acceptedBoxes.push({ x: rx, z: rz, width: fp.width, depth: fp.depth });
      resolved.set(u.elementId, {
        slotId: nextSlotId,
        region: 'south',
        districtId: strictDist.id,
        position: {
          x: rx,
          y: this.geography.getGroundHeightAt(rx, rz),
          z: rz,
        },
        rotationY: Number(u.rotationY),
        footprint: fp,
      });
    }

    // Atomic commit
    for (const u of updates) {
      const old = this.elementToSlot.get(u.elementId);
      if (old) {
        this.occupiedSlots.delete(old.slotId);
      }
    }
    for (const [elId, next] of resolved.entries()) {
      this.occupiedSlots.set(next.slotId, elId);
      this.elementToSlot.set(elId, next);
    }

    return { ok: true, placements: resolved };
  }

  public findValidLocations(
    footprint: FootprintSize = { width: 12, depth: 10 },
    limit = 24,
    region: RegionId = 'south',
    districtId?: DistrictId
  ): ValidLocationCandidate[] {
    if (districtId && !DISTRICT_BY_ID[districtId]) {
      return [];
    }
    const slots = this.geography.getSlotsForRegion(region);
    if (slots.length === 0) return [];
    const safeFootprint: FootprintSize = {
      width: Math.max(1, footprint.width),
      depth: Math.max(1, footprint.depth),
    };
    const halfMax = Math.max(safeFootprint.width, safeFootprint.depth) / 2;
    const candidates: ValidLocationCandidate[] = [];

    for (const slot of slots) {
      if (districtId && slot.districtId !== districtId) continue;
      if (this.occupiedSlots.has(slot.slotId)) continue;
      if (this.geography.isPointInBridgeExclusionZone(slot.x, slot.z, halfMax)) continue;
      if (!this.geography.isFootprintInBuildableTerritory(slot.region, slot.x, slot.z, safeFootprint)) {
        continue;
      }
      const strictDist = isFootprintStrictlyInDistrict(
        slot.x,
        slot.z,
        safeFootprint,
        districtId
      );
      if (!strictDist) continue;
      if (this.overlapsAnyAssigned(slot.x, slot.z, safeFootprint)) continue;

      candidates.push({
        slotId: slot.slotId,
        region: slot.region,
        districtId: strictDist.id,
        position: {
          x: slot.x,
          y: this.geography.getGroundHeightAt(slot.x, slot.z),
          z: slot.z,
        },
        rotationY: slot.rotationY,
      });

      if (candidates.length >= limit) break;
    }

    return candidates;
  }

  public findClusterLocations(request: ClusterSearchRequest): ClusterSearchResult {
    const region: RegionId = request.region ?? 'south';
    const districtId = request.districtId;
    const footprint: FootprintSize = {
      width: Math.max(1, request.footprint?.width ?? 15.4),
      depth: Math.max(1, request.footprint?.depth ?? 11.8),
    };
    const edgeGapMeters = Math.max(0, request.edgeGapMeters ?? 3.0);
    const needed = Math.max(0, Math.floor(request.count));

    if (region !== 'south' || (districtId && !DISTRICT_BY_ID[districtId])) {
      return {
        region,
        districtId,
        footprint,
        edgeGapMeters,
        totalCandidateCapacity: 0,
        locations: [],
      };
    }

    const stepX = footprint.width + edgeGapMeters;
    const stepZ = footprint.depth + edgeGapMeters;
    const halfW = footprint.width * 0.5;
    const halfD = footprint.depth * 0.5;
    const halfMax = Math.max(footprint.width, footprint.depth) * 0.5;
    const sideMargin = edgeGapMeters * 0.5;

    const targetDistrict = districtId ? DISTRICT_BY_ID[districtId] : null;
    const minX = Math.max(-700 + halfW, targetDistrict ? targetDistrict.bounds.minX + halfW : -700);
    const maxX = Math.min(700 - halfW, targetDistrict ? targetDistrict.bounds.maxX - halfW : 700);
    const minZ = Math.max(60 + halfD, targetDistrict ? targetDistrict.bounds.minZ + halfD : 60);
    const maxZ = Math.min(755 - halfD, targetDistrict ? targetDistrict.bounds.maxZ - halfD : 755);

    const numCols = Math.max(0, Math.floor((maxX - minX) / stepX) + 1);
    const numRows = Math.max(0, Math.floor((maxZ - minZ) / stepZ) + 1);

    interface GridCell {
      row: number;
      col: number;
      x: number;
      z: number;
      districtId: DistrictId;
      key: string;
    }

    const validMap = new Map<string, GridCell>();
    for (let r = 0; r < numRows; r++) {
      const z = Number((minZ + r * stepZ).toFixed(2));
      for (let c = 0; c < numCols; c++) {
        const x = Number((minX + c * stepX).toFixed(2));
        if (this.geography.isPointInBridgeExclusionZone(x, z, halfMax)) continue;
        if (!this.geography.isFootprintInBuildableTerritory('south', x, z, footprint)) continue;
        if (!this.geography.isClearOfRoadsAndInfra(x, z, Math.max(6, halfMax))) continue;
        const strictDist = isFootprintStrictlyInDistrict(x, z, footprint, districtId);
        if (!strictDist) continue;
        if (this.overlapsAnyAssigned(x, z, footprint, undefined, sideMargin)) continue;

        const slotId = `cluster-south-${Math.round(x * 10)}_${Math.round(z * 10)}`;
        if (this.occupiedSlots.has(slotId)) continue;

        const key = `${r}:${c}`;
        validMap.set(key, { row: r, col: c, x, z, districtId: strictDist.id, key });
      }
    }

    const totalCandidateCapacity = validMap.size;
    if (needed === 0 || totalCandidateCapacity === 0) {
      return {
        region,
        districtId,
        footprint,
        edgeGapMeters,
        totalCandidateCapacity,
        locations: [],
      };
    }

    // Group valid cells into 4-connected contiguous urban blocks inside approved district(s)
    const visited = new Set<string>();
    const components: GridCell[][] = [];
    const dirs = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ];

    for (const cell of validMap.values()) {
      if (visited.has(cell.key)) continue;
      const comp: GridCell[] = [];
      const queue: GridCell[] = [cell];
      visited.add(cell.key);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        comp.push(cur);
        for (const [dr, dc] of dirs) {
          const nk = `${cur.row + dr}:${cur.col + dc}`;
          const next = validMap.get(nk);
          if (next && !visited.has(nk) && next.districtId === cur.districtId) {
            visited.add(nk);
            queue.push(next);
          }
        }
      }
      comp.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
      components.push(comp);
    }

    const fitting = components
      .filter((c) => c.length >= needed)
      .sort((a, b) => a.length - b.length);
    const orderedComponents =
      fitting.length > 0
        ? [fitting[0], ...components.filter((c) => c !== fitting[0]).sort((a, b) => b.length - a.length)]
        : [...components].sort((a, b) => b.length - a.length);

    const chosen: GridCell[] = [];
    for (const comp of orderedComponents) {
      if (chosen.length >= needed) break;
      for (const cell of comp) {
        chosen.push(cell);
        if (chosen.length >= needed) break;
      }
    }

    const locations: ValidLocationCandidate[] = chosen.map((cell) => ({
      slotId: `cluster-south-${Math.round(cell.x * 10)}_${Math.round(cell.z * 10)}`,
      region: 'south',
      districtId: cell.districtId,
      position: {
        x: cell.x,
        y: this.geography.getGroundHeightAt(cell.x, cell.z),
        z: cell.z,
      },
      rotationY: solveFrontGateOrientation(cell.x, cell.z, 'south').yaw,
    }));

    return {
      region,
      districtId,
      footprint,
      edgeGapMeters,
      totalCandidateCapacity,
      locations,
    };
  }

  public inspectSpace(request: SpaceCheckRequest): SpaceInspectionReport {
    const region: RegionId = request.region ?? 'south';
    const districtId = request.districtId;
    const footprint: FootprintSize = {
      width: Math.max(1, request.footprint?.width ?? 12),
      depth: Math.max(1, request.footprint?.depth ?? 10),
    };
    const allSlots = this.geography
      .getSlotsForRegion(region)
      .filter((s) => !districtId || s.districtId === districtId);
    const occupiedCount = region === 'south' ? this.getOccupancyCount() : 0;
    const validLocations = this.findValidLocations(
      footprint,
      request.limit ?? 24,
      region,
      districtId
    );

    let coordinateCheck: CoordinateInspectionResult | undefined;
    if (request.coordinates) {
      const { x, z } = request.coordinates;
      const pointRules = this.geography.inspectPointRules(x, z, footprint, region, districtId);
      const overlapsExistingElement = this.overlapsAnyAssigned(x, z, footprint);
      const valid =
        !pointRules.inRiver &&
        pointRules.inBridgeZone === null &&
        !pointRules.nearRoadOrInfra &&
        pointRules.insideBuildTerritory &&
        pointRules.insideDistrict &&
        !overlapsExistingElement;
      const reason =
        overlapsExistingElement && !valid
          ? 'Blocked: overlaps an already occupied element footprint.'
          : pointRules.reason;

      coordinateCheck = {
        x,
        z,
        valid,
        groundHeight: pointRules.groundHeight,
        inRiver: pointRules.inRiver,
        inBridgeZone: pointRules.inBridgeZone,
        nearRoadOrInfra: pointRules.nearRoadOrInfra,
        insideBuildTerritory: pointRules.insideBuildTerritory,
        insideDistrict: pointRules.insideDistrict,
        districtId: pointRules.districtId,
        districtNameAr: pointRules.districtNameAr,
        overlapsExistingElement,
        reason,
      };
    }

    return {
      region,
      districtId,
      footprint,
      totalSlots: allSlots.length,
      occupiedSlots: occupiedCount,
      availableSlots: validLocations.length,
      validLocations,
      coordinateCheck,
    };
  }

  private findAvailableSlot(
    slots: PlacementSlot[],
    footprint: FootprintSize,
    elementId: string,
    ignoreElementId?: string,
    requiredDistrictId?: DistrictId
  ): PlacementSlot | null {
    let hash = 0;
    for (let i = 0; i < elementId.length; i++) {
      hash = (hash * 31 + elementId.charCodeAt(i)) >>> 0;
    }

    const len = slots.length;
    const startIdx = hash % len;

    const halfMax = Math.max(footprint.width, footprint.depth) / 2;
    for (let offset = 0; offset < len; offset++) {
      const slot = slots[(startIdx + offset) % len];
      if (requiredDistrictId && slot.districtId !== requiredDistrictId) continue;
      const occupant = this.occupiedSlots.get(slot.slotId);
      if (occupant && occupant !== ignoreElementId) continue;
      if (this.geography.isPointInBridgeExclusionZone(slot.x, slot.z, halfMax)) continue;
      if (!this.geography.isFootprintInBuildableTerritory(slot.region, slot.x, slot.z, footprint)) {
        continue;
      }
      if (!isFootprintStrictlyInDistrict(slot.x, slot.z, footprint, requiredDistrictId)) {
        continue;
      }
      if (this.overlapsAnyAssigned(slot.x, slot.z, footprint, ignoreElementId)) {
        continue;
      }
      return slot;
    }

    return null;
  }

  private overlapsAnyAssigned(
    x: number,
    z: number,
    footprint: FootprintSize,
    ignoreElementId?: string,
    sideMargin = 1.5
  ): boolean {
    const margin = sideMargin;
    const halfW = footprint.width / 2 + margin;
    const halfD = footprint.depth / 2 + margin;

    for (const [otherId, other] of this.elementToSlot.entries()) {
      if (ignoreElementId && otherId === ignoreElementId) continue;
      if (other.slotId.startsWith('bridge-') || other.slotId.startsWith('checkpoint-')) continue;
      const oHalfW = other.footprint.width / 2 + margin;
      const oHalfD = other.footprint.depth / 2 + margin;
      const overlapX = Math.abs(x - other.position.x) < halfW + oHalfW - 0.001;
      const overlapZ = Math.abs(z - other.position.z) < halfD + oHalfD - 0.001;
      if (overlapX && overlapZ) {
        return true;
      }
    }
    return false;
  }

  private inferGenericFootprint(manifest: ElementManifest): FootprintSize {
    const size = manifest.settings?.size ?? 'medium';
    if (size === 'small') return { width: 3.8, depth: 3.8 };
    if (size === 'large') return { width: 6.2, depth: 6.0 };
    return { width: 5.0, depth: 5.0 };
  }
}
