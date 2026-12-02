import {
  CoordinateInspectionResult,
  ElementManifest,
  FootprintSize,
  NeighborhoodId,
  PlacementAssignment,
  SpaceCheckRequest,
  SpaceInspectionReport,
  ValidLocationCandidate,
} from '../api/APIContract';
import { Geography, PlacementSlot } from './Geography';

export interface PlacementValidationResult {
  ok: boolean;
  reason?: string;
  placement?: PlacementAssignment;
}

/**
 * PlacementManager — Slot Resolution, Occupancy & Bridge Protection
 * ---------------------------------------------------------------------------
 * Resolves exact world coordinates for incoming element manifests using
 * Geography rules, prevents collisions/overlaps, enforces neighborhood
 * capacity, blocks civilian construction on protected bridge/river zones,
 * and supports explicit bridge-crossing & checkpoint infrastructure slots.
 *
 * ARCHITECTURAL INVARIANT:
 * - Zero element-type hardcoding (`cafe`, `tree`, etc.). Footprints and roles
 *   come generically from the manifest.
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

    // Explicit bridge-crossing element resolution (independent removable/replaceable bridge plugins)
    if (role === 'bridge') {
      const slotId = manifest.infrastructureSlot?.trim();
      const bridge = slotId ? this.geography.getBridgeZone(slotId) : undefined;
      if (!bridge) {
        return {
          ok: false,
          reason: `Bridge element "${manifest.id}" must declare a valid "infrastructureSlot" ("bridge-west", "bridge-center", or "bridge-east").`,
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
        neighborhood: manifest.neighborhood,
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

    // Explicit bridge-approach military checkpoint element resolution
    if (role === 'checkpoint') {
      const slotId = manifest.infrastructureSlot?.trim();
      const cp = slotId ? this.geography.getCheckpointSlot(slotId) : undefined;
      if (!cp) {
        return {
          ok: false,
          reason: `Checkpoint element "${manifest.id}" must declare a valid "infrastructureSlot" checkpoint pad ID.`,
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
        neighborhood: cp.neighborhood,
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

    // Standard urban element validation:
    // 1. Explicit bridge zone identifier rejection
    if (this.geography.isBridgeIdentifier(manifest.requestedZone)) {
      return {
        ok: false,
        reason: `Protected infrastructure violation: "${manifest.requestedZone}" is a non-buildable bridge zone controlled exclusively by Core.`,
      };
    }

    // 2. Arbitrary coordinate override rejection if inside river or bridge exclusion zone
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
    }

    // 3. Footprint validation
    const footprint: FootprintSize = manifest.footprint ?? this.inferGenericFootprint(manifest);
    if (footprint.width <= 0 || footprint.depth <= 0) {
      return {
        ok: false,
        reason: `Invalid footprint dimensions (${footprint.width} x ${footprint.depth}). Width and depth must be positive.`,
      };
    }

    // 4. If replacing/updating an existing element in the same neighborhood, check if its current slot fits
    if (ignoreId) {
      const current = this.elementToSlot.get(ignoreId);
      if (current && current.neighborhood === manifest.neighborhood && current.region === manifest.region) {
        const slot = this.geography
          .getSlotsForNeighborhood(manifest.neighborhood)
          .find((s) => s.slotId === current.slotId);
        if (
          slot &&
          !this.overlapsAnyAssigned(slot.x, slot.z, footprint, ignoreId) &&
          this.geography.isFootprintInsideNeighborhood(manifest.neighborhood, slot.x, slot.z, footprint)
        ) {
          const updatedPlacement: PlacementAssignment = {
            ...current,
            footprint: { ...footprint },
          };
          return { ok: true, placement: updatedPlacement };
        }
      }
    }

    // 5. Find available compatible slot in target neighborhood
    const slots = this.geography.getSlotsForNeighborhood(manifest.neighborhood);
    if (slots.length === 0) {
      return {
        ok: false,
        reason: `No buildable slots exist in neighborhood "${manifest.neighborhood}".`,
      };
    }

    const candidate = this.findAvailableSlot(slots, footprint, manifest.id, ignoreId);
    if (!candidate) {
      return {
        ok: false,
        reason: `Neighborhood "${manifest.neighborhood}" has no available clear slot for "${manifest.id}" (${footprint.width}x${footprint.depth}).`,
      };
    }

    // 6. Final safety invariant check (double-verify bridge & river exclusion)
    const halfMax = Math.max(footprint.width, footprint.depth) / 2;
    const bridgeCollision = this.geography.isPointInBridgeExclusionZone(candidate.x, candidate.z, halfMax);
    if (bridgeCollision) {
      return {
        ok: false,
        reason: `Placement rejected: resolved slot "${candidate.slotId}" intersects protected bridge "${bridgeCollision.id}".`,
      };
    }

    if (!this.geography.isFootprintInsideNeighborhood(manifest.neighborhood, candidate.x, candidate.z, footprint)) {
      return {
        ok: false,
        reason: `Footprint ${footprint.width}x${footprint.depth} exceeds boundaries of "${manifest.neighborhood}".`,
      };
    }

    const placement: PlacementAssignment = {
      slotId: candidate.slotId,
      region: candidate.region,
      neighborhood: candidate.neighborhood,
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

  public getOccupancyCounts(): Map<NeighborhoodId, number> {
    const counts = new Map<NeighborhoodId, number>();
    for (const assignment of this.elementToSlot.values()) {
      if (
        assignment.slotId.startsWith('bridge-') ||
        assignment.slotId.startsWith('checkpoint-')
      ) {
        continue;
      }
      counts.set(assignment.neighborhood, (counts.get(assignment.neighborhood) ?? 0) + 1);
    }
    return counts;
  }

  public findValidLocations(
    neighborhood: NeighborhoodId,
    footprint: FootprintSize = { width: 12, depth: 10 },
    limit = 24
  ): ValidLocationCandidate[] {
    const slots = this.geography.getSlotsForNeighborhood(neighborhood);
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
      if (!this.geography.isFootprintInsideNeighborhood(slot.neighborhood, slot.x, slot.z, safeFootprint)) {
        continue;
      }
      if (this.overlapsAnyAssigned(slot.x, slot.z, safeFootprint)) continue;

      candidates.push({
        slotId: slot.slotId,
        region: slot.region,
        neighborhood: slot.neighborhood,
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

  public inspectSpace(request: SpaceCheckRequest): SpaceInspectionReport {
    const footprint: FootprintSize = {
      width: Math.max(1, request.footprint?.width ?? 12),
      depth: Math.max(1, request.footprint?.depth ?? 10),
    };
    const neighborhood = request.neighborhood ?? null;
    const allSlots = neighborhood ? this.geography.getSlotsForNeighborhood(neighborhood) : [];
    const occupiedCount = neighborhood
      ? this.getOccupancyCounts().get(neighborhood) ?? 0
      : 0;
    const validLocations = neighborhood
      ? this.findValidLocations(neighborhood, footprint, request.limit ?? 24)
      : [];

    let coordinateCheck: CoordinateInspectionResult | undefined;
    if (request.coordinates) {
      const { x, z } = request.coordinates;
      const pointRules = this.geography.inspectPointRules(
        x,
        z,
        footprint,
        neighborhood ?? undefined
      );
      const overlapsExistingElement = this.overlapsAnyAssigned(x, z, footprint);
      const valid =
        !pointRules.inRiver &&
        pointRules.inBridgeZone === null &&
        !pointRules.nearRoadOrInfra &&
        pointRules.insideRequestedNeighborhood &&
        !overlapsExistingElement;
      const reason = overlapsExistingElement && valid === false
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
        insideRequestedNeighborhood: pointRules.insideRequestedNeighborhood,
        overlapsExistingElement,
        reason,
      };
    }

    return {
      neighborhood,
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
      if (!this.geography.isFootprintInsideNeighborhood(slot.neighborhood, slot.x, slot.z, footprint)) {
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
    ignoreElementId?: string
  ): boolean {
    const margin = 1.2;
    const halfW = footprint.width / 2 + margin;
    const halfD = footprint.depth / 2 + margin;

    for (const [otherId, other] of this.elementToSlot.entries()) {
      if (ignoreElementId && otherId === ignoreElementId) continue;
      if (other.slotId.startsWith('bridge-') || other.slotId.startsWith('checkpoint-')) continue;
      const oHalfW = other.footprint.width / 2 + margin;
      const oHalfD = other.footprint.depth / 2 + margin;
      const overlapX = Math.abs(x - other.position.x) < halfW + oHalfW;
      const overlapZ = Math.abs(z - other.position.z) < halfD + oHalfD;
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
