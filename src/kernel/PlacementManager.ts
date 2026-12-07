import {
  ClusterSearchRequest,
  ClusterSearchResult,
  CoordinateInspectionResult,
  ElementManifest,
  FootprintSize,
  PlacementAssignment,
  RegionId,
  SpaceCheckRequest,
  SpaceInspectionReport,
  ValidLocationCandidate,
} from '../api/APIContract';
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
        if (
          slot &&
          !this.overlapsAnyAssigned(slot.x, slot.z, footprint, ignoreId) &&
          this.geography.isFootprintInBuildableTerritory(manifest.region, slot.x, slot.z, footprint)
        ) {
          const updatedPlacement: PlacementAssignment = {
            ...current,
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

    const slots = this.geography.getSlotsForRegion(manifest.region);
    if (slots.length === 0) {
      return {
        ok: false,
        reason: `No buildable slots exist in region "${manifest.region}".`,
      };
    }

    const candidate = this.findAvailableSlot(slots, footprint, manifest.id, ignoreId);
    if (!candidate) {
      return {
        ok: false,
        reason: `South River City has no available clear slot for "${manifest.id}" (${footprint.width}x${footprint.depth}).`,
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

    const placement: PlacementAssignment = {
      slotId: candidate.slotId,
      region: candidate.region,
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

  public findValidLocations(
    footprint: FootprintSize = { width: 12, depth: 10 },
    limit = 24,
    region: RegionId = 'south'
  ): ValidLocationCandidate[] {
    const slots = this.geography.getSlotsForRegion(region);
    if (slots.length === 0) return [];
    const safeFootprint: FootprintSize = {
      width: Math.max(1, footprint.width),
      depth: Math.max(1, footprint.depth),
    };
    const halfMax = Math.max(safeFootprint.width, safeFootprint.depth) / 2;
    const candidates: ValidLocationCandidate[] = [];

    for (const slot of slots) {
      if (this.occupiedSlots.has(slot.slotId)) continue;
      if (this.geography.isPointInBridgeExclusionZone(slot.x, slot.z, halfMax)) continue;
      if (!this.geography.isFootprintInBuildableTerritory(slot.region, slot.x, slot.z, safeFootprint)) {
        continue;
      }
      if (this.overlapsAnyAssigned(slot.x, slot.z, safeFootprint)) continue;

      candidates.push({
        slotId: slot.slotId,
        region: slot.region,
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
    const footprint: FootprintSize = {
      width: Math.max(1, request.footprint?.width ?? 15.4),
      depth: Math.max(1, request.footprint?.depth ?? 11.8),
    };
    const edgeGapMeters = Math.max(0, request.edgeGapMeters ?? 3.0);
    const needed = Math.max(0, Math.floor(request.count));

    if (region !== 'south') {
      return {
        region,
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

    const minX = -735 + halfW;
    const maxX = 735 - halfW;
    const minZ = 82 + halfD;
    const maxZ = 748 - halfD;

    const numCols = Math.max(0, Math.floor((maxX - minX) / stepX) + 1);
    const numRows = Math.max(0, Math.floor((maxZ - minZ) / stepZ) + 1);

    interface GridCell {
      row: number;
      col: number;
      x: number;
      z: number;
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
        if (this.overlapsAnyAssigned(x, z, footprint, undefined, sideMargin)) continue;

        const slotId = `cluster-south-${Math.round(x * 10)}_${Math.round(z * 10)}`;
        if (this.occupiedSlots.has(slotId)) continue;

        const key = `${r}:${c}`;
        validMap.set(key, { row: r, col: c, x, z, key });
      }
    }

    const totalCandidateCapacity = validMap.size;
    if (needed === 0 || totalCandidateCapacity === 0) {
      return {
        region,
        footprint,
        edgeGapMeters,
        totalCandidateCapacity,
        locations: [],
      };
    }

    // Group valid cells into 4-connected contiguous urban blocks across South River City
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
          if (next && !visited.has(nk)) {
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
      position: {
        x: cell.x,
        y: this.geography.getGroundHeightAt(cell.x, cell.z),
        z: cell.z,
      },
      rotationY: solveFrontGateOrientation(cell.x, cell.z, 'south').yaw,
    }));

    return {
      region,
      footprint,
      edgeGapMeters,
      totalCandidateCapacity,
      locations,
    };
  }

  public inspectSpace(request: SpaceCheckRequest): SpaceInspectionReport {
    const region: RegionId = request.region ?? 'south';
    const footprint: FootprintSize = {
      width: Math.max(1, request.footprint?.width ?? 12),
      depth: Math.max(1, request.footprint?.depth ?? 10),
    };
    const allSlots = this.geography.getSlotsForRegion(region);
    const occupiedCount = region === 'south' ? this.getOccupancyCount() : 0;
    const validLocations = this.findValidLocations(footprint, request.limit ?? 24, region);

    let coordinateCheck: CoordinateInspectionResult | undefined;
    if (request.coordinates) {
      const { x, z } = request.coordinates;
      const pointRules = this.geography.inspectPointRules(x, z, footprint, region);
      const overlapsExistingElement = this.overlapsAnyAssigned(x, z, footprint);
      const valid =
        !pointRules.inRiver &&
        pointRules.inBridgeZone === null &&
        !pointRules.nearRoadOrInfra &&
        pointRules.insideBuildTerritory &&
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
        overlapsExistingElement,
        reason,
      };
    }

    return {
      region,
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
    ignoreElementId?: string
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
      const occupant = this.occupiedSlots.get(slot.slotId);
      if (occupant && occupant !== ignoreElementId) continue;
      if (this.geography.isPointInBridgeExclusionZone(slot.x, slot.z, halfMax)) continue;
      if (!this.geography.isFootprintInBuildableTerritory(slot.region, slot.x, slot.z, footprint)) {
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
