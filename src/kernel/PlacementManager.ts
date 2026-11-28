import {
  ElementManifest,
  FootprintSize,
  NeighborhoodId,
  PlacementAssignment,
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
 * capacity, and blocks any placement touching protected bridge zones.
 *
 * ARCHITECTURAL INVARIANT:
 * - Zero element-type hardcoding (`cafe`, `tree`, etc.). Footprints come
 *   from the manifest or a generic size-based default.
 */
export class PlacementManager {
  private readonly occupiedSlots = new Map<string, string>(); // slotId -> elementId
  private readonly elementToSlot = new Map<string, PlacementAssignment>(); // elementId -> PlacementAssignment

  constructor(private readonly geography: Geography) {}

  public resolvePlacement(
    manifest: ElementManifest,
    options?: { ignoreElementId?: string }
  ): PlacementValidationResult {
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
      if (this.geography.isPointInRiver(z)) {
        return {
          ok: false,
          reason: `River channel violation: requested z=${z} lies inside the protected waterway.`,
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
    const ignoreId = options?.ignoreElementId;
    if (ignoreId) {
      const current = this.elementToSlot.get(ignoreId);
      if (current && current.neighborhood === manifest.neighborhood && current.region === manifest.region) {
        const slot = this.geography
          .getSlotsForNeighborhood(manifest.neighborhood)
          .find((s) => s.slotId === current.slotId);
        if (
          slot &&
          footprint.width <= slot.maxFootprint.width &&
          footprint.depth <= slot.maxFootprint.depth &&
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
        reason: `Neighborhood "${manifest.neighborhood}" is at full capacity (${slots.length}/${slots.length} slots occupied) or cannot accommodate footprint ${footprint.width}x${footprint.depth}.`,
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
      counts.set(assignment.neighborhood, (counts.get(assignment.neighborhood) ?? 0) + 1);
    }
    return counts;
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

    for (let offset = 0; offset < len; offset++) {
      const slot = slots[(startIdx + offset) % len];
      const occupant = this.occupiedSlots.get(slot.slotId);
      if (occupant && occupant !== ignoreElementId) continue;
      if (footprint.width > slot.maxFootprint.width || footprint.depth > slot.maxFootprint.depth) {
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
    const margin = 0.6;
    const halfW = footprint.width / 2 + margin;
    const halfD = footprint.depth / 2 + margin;

    for (const [otherId, other] of this.elementToSlot.entries()) {
      if (ignoreElementId && otherId === ignoreElementId) continue;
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
