import {
  ElementManifest,
  FootprintSize,
  NeighborhoodId,
  RegionId,
  SubmissionReceipt,
} from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import { Assist, DiscoveredPluginDescriptor } from '../assist/Assist';

export type DistributionStrategy = 'balanced' | 'sequential' | 'spread';
export type PopulationHouseType = 'house' | 'modern-villa';

export interface PopulationGroupConfig {
  groupId?: string;
  groupName: string;
  region: RegionId | 'both';
  neighborhoods?: NeighborhoodId[];
  distributionStrategy?: DistributionStrategy;
  houseType?: PopulationHouseType;
  animationDurationSeconds?: number;
}

export interface PopulationGroup {
  groupId: string;
  groupName: string;
  region: RegionId | 'both';
  neighborhoods: NeighborhoodId[];
  distributionStrategy: DistributionStrategy;
  houseType: PopulationHouseType;
  animationDurationSeconds: number;
  residentIds: string[];
  createdAt: string;
}

export interface ResidentInput {
  username: string;
  displayName?: string;
  color?: string;
  accentColor?: string;
  size?: 'small' | 'medium' | 'large';
  preferredNeighborhood?: NeighborhoodId;
  houseType?: PopulationHouseType;
}

export interface ResidentRecord {
  id: string;
  username: string;
  displayName: string;
  groupId: string;
  houseType: PopulationHouseType;
  assignedRegion?: RegionId;
  assignedNeighborhood?: NeighborhoodId;
  assignedSlotId?: string;
  elementId: string;
  status: 'ACTIVE' | 'REJECTED' | 'REMOVED';
  color?: string;
  accentColor?: string;
  size: 'small' | 'medium' | 'large';
  errorReason?: string;
  createdAt: string;
}

export interface GroupBuildResult {
  group: PopulationGroup;
  residents: ResidentRecord[];
  acceptedCount: number;
  rejectedCount: number;
  receipts: SubmissionReceipt[];
}

export type PopulationChangeListener = (snapshot: {
  groups: PopulationGroup[];
  residents: ResidentRecord[];
}) => void;

const PALETTE_COLORS = [
  '#dcc3a6',
  '#e7d6c0',
  '#d2b494',
  '#cbd5e1',
  '#e2d4b7',
  '#d8c2a8',
];

const ACCENT_COLORS = ['#9b948e', '#764523', '#64748b', '#9a3412', '#475569'];

/**
 * PopulationSystem — Resident Houses, Distribution, Usernames & Groups
 * ---------------------------------------------------------------------------
 * ARCHITECTURAL INVARIANT:
 * - Zero Three.js or DOM imports.
 * - Never computes terrain elevations, road buffers, or bridge exclusion coordinates.
 * - Queries Core exclusively via WorldAPI.getGeography() and WorldAPI.inspectSpace()
 *   to select valid neighborhoods/locations and submits houses via WorldAPI.submit().
 */
class PopulationSystemService {
  private readonly groups = new Map<string, PopulationGroup>();
  private readonly residents = new Map<string, ResidentRecord>();
  private readonly listeners = new Set<PopulationChangeListener>();
  private sequenceCounter = 0;

  public subscribe(listener: PopulationChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public listGroups(): PopulationGroup[] {
    return Array.from(this.groups.values()).map((g) => ({
      ...g,
      neighborhoods: [...g.neighborhoods],
      residentIds: [...g.residentIds],
    }));
  }

  public getGroup(groupId: string): PopulationGroup | undefined {
    const g = this.groups.get(groupId);
    if (!g) return undefined;
    return {
      ...g,
      neighborhoods: [...g.neighborhoods],
      residentIds: [...g.residentIds],
    };
  }

  public listResidents(groupId?: string): ResidentRecord[] {
    const all = Array.from(this.residents.values());
    if (!groupId) return all.map((r) => ({ ...r }));
    return all.filter((r) => r.groupId === groupId).map((r) => ({ ...r }));
  }

  public createGroup(config: PopulationGroupConfig): PopulationGroup {
    const geo = WorldAPI.getGeography();
    const eligibleFromGeo = geo.neighborhoods
      .filter((n) => config.region === 'both' || n.region === config.region)
      .map((n) => n.id);

    const requestedNeighborhoods = (config.neighborhoods ?? []).filter((id) =>
      eligibleFromGeo.includes(id)
    );
    const neighborhoods =
      requestedNeighborhoods.length > 0 ? requestedNeighborhoods : eligibleFromGeo;

    const cleanName = config.groupName.trim() || `Group ${this.groups.size + 1}`;
    const rawId = config.groupId?.trim();
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'group';
    let groupId = rawId || `grp-${slug}`;
    if (!rawId && this.groups.has(groupId)) {
      this.sequenceCounter += 1;
      groupId = `${groupId}-${this.sequenceCounter}`;
    }

    const existing = this.groups.get(groupId);
    if (existing) {
      return this.getGroup(groupId)!;
    }

    const group: PopulationGroup = {
      groupId,
      groupName: cleanName,
      region: config.region,
      neighborhoods,
      distributionStrategy: config.distributionStrategy ?? 'balanced',
      houseType: config.houseType ?? 'house',
      animationDurationSeconds: Math.max(0.5, config.animationDurationSeconds ?? 2.2),
      residentIds: [],
      createdAt: new Date().toISOString(),
    };

    this.groups.set(groupId, group);
    this.notify();
    return this.getGroup(groupId)!;
  }

  public addResidentsToGroup(
    groupId: string,
    inputs: Array<ResidentInput | string>
  ): GroupBuildResult {
    const group = this.groups.get(groupId);
    if (!group) {
      throw new Error(`PopulationSystem: unknown groupId "${groupId}". Create the group first.`);
    }

    const normalizedInputs: ResidentInput[] = inputs
      .map((entry) => (typeof entry === 'string' ? { username: entry } : entry))
      .filter((entry) => entry.username && entry.username.trim().length > 0);

    const geo = WorldAPI.getGeography();
    const regionLookup = new Map<NeighborhoodId, RegionId>();
    for (const n of geo.neighborhoods) {
      regionLookup.set(n.id, n.region);
    }

    const createdResidents: ResidentRecord[] = [];
    const receipts: SubmissionReceipt[] = [];
    let acceptedCount = 0;
    let rejectedCount = 0;
    let spreadCursor = group.residentIds.length;

    for (const input of normalizedInputs) {
      this.sequenceCounter += 1;
      const username = input.username.trim();
      const displayName = input.displayName?.trim() || username;
      const houseType: PopulationHouseType = input.houseType ?? group.houseType;
      const descriptor = this.resolveHouseDescriptor(houseType);
      const footprint: FootprintSize = descriptor
        ? { ...descriptor.defaultFootprint }
        : houseType === 'modern-villa'
          ? { width: 21, depth: 12.6 }
          : { width: 15.4, depth: 11.8 };

      const targetNeighborhood = this.selectNeighborhoodViaCore(
        group,
        footprint,
        spreadCursor,
        input.preferredNeighborhood
      );
      spreadCursor += 1;

      const targetRegion: RegionId =
        regionLookup.get(targetNeighborhood) ??
        (group.region === 'south' ? 'south' : 'north');

      const userSlug =
        username
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `resident-${this.sequenceCounter}`;
      const elementId = `pop-${group.groupId}-${userSlug}-${this.sequenceCounter}`;
      const residentId = `res-${this.sequenceCounter}-${userSlug}`;

      const color = input.color || PALETTE_COLORS[this.sequenceCounter % PALETTE_COLORS.length];
      const accentColor =
        input.accentColor || ACCENT_COLORS[this.sequenceCounter % ACCENT_COLORS.length];
      const size = input.size ?? 'medium';

      if (!descriptor) {
        const err = WorldAPI.reportError(
          'src/population/PopulationSystem.ts',
          'Discovery',
          `House type "${houseType}" is not discovered in src/elements/.`,
          elementId,
          undefined,
          { category: 'Discovery error' }
        );
        const rejectedReceipt: SubmissionReceipt = {
          elementId,
          name: `${displayName} (${username})`,
          type: houseType,
          region: targetRegion,
          neighborhood: targetNeighborhood,
          accepted: false,
          stageReached: 'FAILED',
          error: err,
          timestamp: new Date().toISOString(),
        };
        receipts.push(rejectedReceipt);
        rejectedCount += 1;
        continue;
      }

      const manifest: ElementManifest = {
        id: elementId,
        type: descriptor.type,
        name: `${displayName} (${username})`,
        region: targetRegion,
        neighborhood: targetNeighborhood,
        groupId: group.groupId,
        groupName: group.groupName,
        variant: descriptor.defaultVariant,
        footprint,
        implementation: descriptor.factory,
        settings: {
          size,
          color,
          accentColor,
          label: username,
        },
        metadata: {
          createdBy: 'population-system',
          username,
          followerName: displayName,
          source: `Population group "${group.groupName}" (${group.groupId})`,
          filename: descriptor.filename,
          language: descriptor.language,
        },
        animation: {
          riseOnMount: true,
          ambientMotion: true,
          hasAnimation: true,
          speed: 1,
          durationSeconds: group.animationDurationSeconds,
          visibilityPolicy: 'throttle-offscreen',
        },
        interaction: {
          selectable: true,
          focusZoomDistance: houseType === 'modern-villa' ? 24 : 18,
          description: `Resident house for @${username} in group "${group.groupName}".`,
          ...descriptor.interaction,
        },
      };

      const response = WorldAPI.submit(manifest);
      const receipt: SubmissionReceipt = response.data ?? {
        elementId: manifest.id,
        name: manifest.name,
        type: manifest.type,
        region: manifest.region,
        neighborhood: manifest.neighborhood,
        accepted: false,
        stageReached: 'FAILED',
        error: response.error,
        timestamp: new Date().toISOString(),
      };
      receipts.push(receipt);

      const resident: ResidentRecord = {
        id: residentId,
        username,
        displayName,
        groupId: group.groupId,
        houseType,
        assignedRegion: receipt.placement?.region,
        assignedNeighborhood: receipt.placement?.neighborhood,
        assignedSlotId: receipt.placement?.slotId,
        elementId: manifest.id,
        status: receipt.accepted ? 'ACTIVE' : 'REJECTED',
        color,
        accentColor,
        size,
        errorReason: receipt.accepted ? undefined : receipt.error?.reason,
        createdAt: receipt.timestamp,
      };

      this.residents.set(resident.id, resident);
      if (receipt.accepted) {
        group.residentIds.push(resident.id);
        acceptedCount += 1;
      } else {
        rejectedCount += 1;
      }
      createdResidents.push({ ...resident });
    }

    this.notify();
    return {
      group: this.getGroup(group.groupId)!,
      residents: createdResidents,
      acceptedCount,
      rejectedCount,
      receipts,
    };
  }

  public buildAndDistributeGroup(
    config: PopulationGroupConfig,
    inputs: Array<ResidentInput | string>
  ): GroupBuildResult {
    const group = this.createGroup(config);
    return this.addResidentsToGroup(group.groupId, inputs);
  }

  public removeResident(residentId: string): boolean {
    const resident = this.residents.get(residentId);
    if (!resident) return false;

    if (resident.status === 'ACTIVE') {
      WorldAPI.remove(resident.elementId);
    }
    resident.status = 'REMOVED';
    const group = this.groups.get(resident.groupId);
    if (group) {
      group.residentIds = group.residentIds.filter((id) => id !== residentId);
    }
    this.residents.delete(residentId);
    this.notify();
    return true;
  }

  public removeGroup(groupId: string): { removedCount: number } {
    const group = this.groups.get(groupId);
    let removedCount = 0;

    // Remove via WorldAPI for all active Core elements belonging to this groupId
    const coreElements = WorldAPI.getGroupElements(groupId);
    for (const el of coreElements) {
      const res = WorldAPI.remove(el.id);
      if (res.ok) removedCount += 1;
    }

    for (const [resId, rec] of this.residents.entries()) {
      if (rec.groupId === groupId) {
        this.residents.delete(resId);
      }
    }

    if (group) {
      this.groups.delete(groupId);
    }
    this.notify();
    return { removedCount };
  }

  public clearAllGroups(): void {
    for (const groupId of Array.from(this.groups.keys())) {
      this.removeGroup(groupId);
    }
  }

  private resolveHouseDescriptor(houseType: PopulationHouseType): DiscoveredPluginDescriptor | undefined {
    return Assist.getDescriptor(houseType) ?? Assist.getDescriptor('house');
  }

  private selectNeighborhoodViaCore(
    group: PopulationGroup,
    footprint: FootprintSize,
    cursor: number,
    preferred?: NeighborhoodId
  ): NeighborhoodId {
    const candidateIds = group.neighborhoods;
    if (preferred && candidateIds.includes(preferred)) {
      const prefCheck = WorldAPI.inspectSpace({
        neighborhood: preferred,
        footprint,
        limit: 1,
      });
      if (prefCheck.availableSlots > 0) {
        return preferred;
      }
    }

    const inspections = candidateIds.map((id) => ({
      id,
      report: WorldAPI.inspectSpace({ neighborhood: id, footprint, limit: 4 }),
    }));
    const available = inspections.filter((entry) => entry.report.availableSlots > 0);

    if (available.length === 0) {
      return candidateIds[0] || 'north-quiet';
    }

    if (group.distributionStrategy === 'sequential') {
      return available[0].id;
    }

    if (group.distributionStrategy === 'spread') {
      return available[cursor % available.length].id;
    }

    // 'balanced': pick neighborhood with fewest occupied slots (tie-break by most available slots)
    available.sort((a, b) => {
      if (a.report.occupiedSlots !== b.report.occupiedSlots) {
        return a.report.occupiedSlots - b.report.occupiedSlots;
      }
      return b.report.availableSlots - a.report.availableSlots;
    });
    return available[0].id;
  }

  private notify(): void {
    const snapshot = {
      groups: this.listGroups(),
      residents: this.listResidents(),
    };
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const PopulationSystem = new PopulationSystemService();
