import {
  ClusterSearchResult,
  ElementManifest,
  FootprintSize,
  NeighborhoodId,
  RegionId,
  SubmissionReceipt,
  ValidLocationCandidate,
} from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import { Assist, DiscoveredPluginDescriptor } from '../assist/Assist';

export type DistributionStrategy = 'cluster' | 'balanced' | 'sequential' | 'spread';
export type PopulationHouseType = 'house' | 'modern-villa';

export interface PopulationGroupConfig {
  groupId?: string;
  groupName: string;
  region: RegionId | 'both';
  neighborhoods?: NeighborhoodId[];
  preferredNeighborhood?: NeighborhoodId;
  distributionStrategy?: DistributionStrategy;
  houseType?: PopulationHouseType;
  animationDurationSeconds?: number;
  maxHousesPerNeighborhood?: number;
  parentGroupId?: string;
  splitIndex?: number;
}

export interface PopulationGroup {
  groupId: string;
  groupName: string;
  region: RegionId | 'both';
  neighborhoods: NeighborhoodId[];
  distributionStrategy: DistributionStrategy;
  houseType: PopulationHouseType;
  animationDurationSeconds: number;
  parentGroupId?: string;
  splitIndex: number;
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
  normalizedUsername: string;
  displayName: string;
  groupId: string;
  houseType: PopulationHouseType;
  assignedRegion?: RegionId;
  assignedNeighborhood?: NeighborhoodId;
  assignedSlotId?: string;
  position?: { x: number; y: number; z: number };
  rotationY?: number;
  footprint?: FootprintSize;
  elementId: string;
  status: 'ACTIVE' | 'REJECTED' | 'REMOVED';
  color?: string;
  accentColor?: string;
  size: 'small' | 'medium' | 'large';
  errorReason?: string;
  createdAt: string;
}

export interface DuplicateResidentSkip {
  username: string;
  normalizedUsername: string;
  reason: string;
}

export interface PersistedGroupHydrationInput {
  groupId: string;
  groupName: string;
  region: RegionId | 'both';
  neighborhoods: NeighborhoodId[];
  houseType: PopulationHouseType;
  animationDurationSeconds: number;
  parentGroupId?: string;
  splitIndex: number;
  createdAt: string;
}

export interface PersistedHouseHydrationInput {
  houseId: string;
  elementId: string;
  username: string;
  normalizedUsername: string;
  displayName: string;
  groupId: string;
  groupName: string;
  houseType: PopulationHouseType;
  region: RegionId;
  neighborhood: NeighborhoodId;
  slotId: string;
  positionX: number;
  positionY: number;
  positionZ: number;
  rotationY: number;
  footprintWidth: number;
  footprintDepth: number;
  color: string;
  accentColor: string;
  size: 'small' | 'medium' | 'large';
  animationDurationSeconds: number;
  createdAt: string;
}

export interface GroupBuildResult {
  group: PopulationGroup;
  groups: PopulationGroup[];
  residents: ResidentRecord[];
  acceptedCount: number;
  rejectedCount: number;
  skippedDuplicates: DuplicateResidentSkip[];
  spilloverSplitCount: number;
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

export function normalizeResidentUsername(username: string): string {
  return username.trim().replace(/^@+/, '').toLocaleLowerCase();
}

export function encodeUsernameDocId(normalizedUsername: string): string {
  const bytes = new TextEncoder().encode(normalizedUsername);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `u_${hex.slice(0, 120)}`;
}

/**
 * PopulationSystem — Resident Houses, Contiguous Cluster Distribution,
 * Strict Unique Usernames, Spillover Group Splitting & Hydration
 * ---------------------------------------------------------------------------
 * ARCHITECTURAL INVARIANT:
 * - Zero Three.js or DOM imports.
 * - Never computes terrain elevations, road buffers, or bridge exclusion coordinates.
 * - Queries Core exclusively via WorldAPI.getGeography(), WorldAPI.inspectSpace(),
 *   and WorldAPI.findClusterLocations() and submits houses via WorldAPI.submit().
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

  public hasActiveUsername(username: string): boolean {
    const normalized = normalizeResidentUsername(username);
    if (!normalized) return false;
    return this.getActiveUsernameSet().has(normalized);
  }

  public createGroup(config: PopulationGroupConfig): PopulationGroup {
    const geo = WorldAPI.getGeography();
    const eligibleFromGeo = geo.neighborhoods
      .filter((n) => config.region === 'both' || n.region === config.region)
      .map((n) => n.id);

    const requestedNeighborhoods = (config.neighborhoods ?? []).filter((id) =>
      eligibleFromGeo.includes(id)
    );
    let neighborhoods =
      requestedNeighborhoods.length > 0 ? requestedNeighborhoods : eligibleFromGeo;

    if (config.preferredNeighborhood && neighborhoods.includes(config.preferredNeighborhood)) {
      neighborhoods = [
        config.preferredNeighborhood,
        ...neighborhoods.filter((id) => id !== config.preferredNeighborhood),
      ];
    }

    const cleanName = config.groupName.trim() || `Group ${this.groups.size + 1}`;
    const rawId = config.groupId?.trim();
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '') || 'group';
    let groupId = rawId
      ? rawId.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'group'
      : `grp-${slug}`;

    if (!rawId && this.groupIdExists(groupId)) {
      groupId = this.generateUniqueGroupId(groupId);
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
      distributionStrategy: config.distributionStrategy ?? 'cluster',
      houseType: config.houseType ?? 'house',
      animationDurationSeconds: Math.max(0.5, config.animationDurationSeconds ?? 2.5),
      ...(config.parentGroupId ? { parentGroupId: config.parentGroupId } : {}),
      splitIndex: config.splitIndex ?? 1,
      residentIds: [],
      createdAt: new Date().toISOString(),
    };

    this.groups.set(groupId, group);
    this.notify();
    return this.getGroup(groupId)!;
  }

  public addResidentsToGroup(
    groupId: string,
    inputs: Array<ResidentInput | string>,
    options?: { maxHousesPerNeighborhood?: number }
  ): GroupBuildResult {
    const primaryGroup = this.groups.get(groupId);
    if (!primaryGroup) {
      throw new Error(`PopulationSystem: unknown groupId "${groupId}". Create the group first.`);
    }

    const activeUsernames = this.getActiveUsernameSet();
    const skippedDuplicates: DuplicateResidentSkip[] = [];
    const dedupedInputs: ResidentInput[] = [];

    for (const rawEntry of inputs) {
      const entry = typeof rawEntry === 'string' ? { username: rawEntry } : rawEntry;
      const cleanName = entry.username?.trim().replace(/^@+/, '');
      if (!cleanName) continue;
      const norm = normalizeResidentUsername(cleanName);
      if (activeUsernames.has(norm)) {
        skippedDuplicates.push({
          username: cleanName,
          normalizedUsername: norm,
          reason: `Duplicate username "@${cleanName}": resident already owns an active house.`,
        });
        continue;
      }
      activeUsernames.add(norm);
      dedupedInputs.push({ ...entry, username: cleanName });
    }

    if (dedupedInputs.length === 0) {
      return {
        group: this.getGroup(groupId)!,
        groups: [this.getGroup(groupId)!],
        residents: [],
        acceptedCount: 0,
        rejectedCount: 0,
        skippedDuplicates,
        spilloverSplitCount: 0,
        receipts: [],
      };
    }

    const geo = WorldAPI.getGeography();
    const regionLookup = new Map<NeighborhoodId, RegionId>();
    for (const n of geo.neighborhoods) {
      regionLookup.set(n.id, n.region);
    }

    const createdResidents: ResidentRecord[] = [];
    const receipts: SubmissionReceipt[] = [];
    const touchedGroups: PopulationGroup[] = [primaryGroup];
    let acceptedCount = 0;
    let rejectedCount = 0;

    // Group inputs by houseType footprint if mixed, typically uniform for the group
    const primaryDescriptor = this.resolveHouseDescriptor(primaryGroup.houseType);
    const defaultFootprint: FootprintSize = primaryDescriptor
      ? { ...primaryDescriptor.defaultFootprint }
      : primaryGroup.houseType === 'modern-villa'
        ? { width: 21, depth: 12.6 }
        : { width: 15.4, depth: 11.8 };

    // Build ordered candidate neighborhoods (all eligible in selected region, starting with primaryGroup.neighborhoods)
    const allGeoNeighborhoods = geo.neighborhoods.map((n) => n.id);
    const sameRegionFallback = geo.neighborhoods
      .filter((n) => primaryGroup.region === 'both' || n.region === primaryGroup.region)
      .map((n) => n.id);
    const candidateNeighborhoods = Array.from(
      new Set<NeighborhoodId>([
        ...primaryGroup.neighborhoods,
        ...sameRegionFallback,
        ...(primaryGroup.region === 'both' ? allGeoNeighborhoods : []),
      ])
    );

    // Choose primary neighborhood:
    // If user explicitly picked first neighborhood (length === 1 or preferred), respect its order;
    // otherwise inspect Core cluster capacities and pick the ONE neighborhood that fits the whole batch side-by-side (or has the largest contiguous capacity).
    const orderedNeighborhoods = this.orderNeighborhoodsByCapacity(
      candidateNeighborhoods,
      defaultFootprint,
      dedupedInputs.length,
      primaryGroup.neighborhoods.length === 1
    );

    let cursor = 0;
    let neighborhoodIdx = 0;
    let activeTargetGroup = primaryGroup;
    let splitIndex = 1;
    let spilloverSplitCount = 0;
    const perNeighborhoodLimit = options?.maxHousesPerNeighborhood;

    while (cursor < dedupedInputs.length && neighborhoodIdx < orderedNeighborhoods.length) {
      const targetNeighborhood = orderedNeighborhoods[neighborhoodIdx];
      neighborhoodIdx += 1;

      const remainingCount = dedupedInputs.length - cursor;
      const requestCount =
        typeof perNeighborhoodLimit === 'number' && perNeighborhoodLimit > 0
          ? Math.min(remainingCount, perNeighborhoodLimit)
          : remainingCount;

      const clusterResult: ClusterSearchResult = WorldAPI.findClusterLocations({
        neighborhood: targetNeighborhood,
        footprint: defaultFootprint,
        count: requestCount,
        edgeGapMeters: 3.0,
      });

      if (clusterResult.locations.length === 0) {
        continue;
      }

      // If primary group already placed houses in an earlier neighborhood (or already occupies a different neighborhood)
      // and we had to spill into another neighborhood, create a distinct spillover group with a unique new Group ID!
      const alreadyOccupiedOtherNeighborhood =
        activeTargetGroup.residentIds.length > 0 &&
        this.groupHasNeighborhoodOtherThan(activeTargetGroup.groupId, targetNeighborhood);

      if (alreadyOccupiedOtherNeighborhood) {
        splitIndex += 1;
        spilloverSplitCount += 1;
        const newGroupId = this.generateUniqueGroupId(`${primaryGroup.groupId}-p${splitIndex}`);
        const splitGroup: PopulationGroup = {
          groupId: newGroupId,
          groupName: `${primaryGroup.groupName} (${splitIndex})`,
          region: regionLookup.get(targetNeighborhood) ?? primaryGroup.region,
          neighborhoods: [targetNeighborhood],
          distributionStrategy: primaryGroup.distributionStrategy,
          houseType: primaryGroup.houseType,
          animationDurationSeconds: primaryGroup.animationDurationSeconds,
          parentGroupId: primaryGroup.groupId,
          splitIndex,
          residentIds: [],
          createdAt: new Date().toISOString(),
        };
        this.groups.set(newGroupId, splitGroup);
        activeTargetGroup = splitGroup;
        touchedGroups.push(splitGroup);
      } else if (activeTargetGroup.residentIds.length === 0) {
        activeTargetGroup.neighborhoods = [targetNeighborhood];
      }

      const batchLocations: ValidLocationCandidate[] = clusterResult.locations;
      for (let i = 0; i < batchLocations.length && cursor < dedupedInputs.length; i++) {
        const input = dedupedInputs[cursor];
        const loc = batchLocations[i];
        cursor += 1;

        const built = this.submitResidentAtLocation(
          activeTargetGroup,
          input,
          loc,
          regionLookup
        );
        receipts.push(built.receipt);
        createdResidents.push({ ...built.resident });
        if (built.resident.status === 'ACTIVE') {
          acceptedCount += 1;
        } else {
          rejectedCount += 1;
        }
      }
    }

    // Any leftovers that could not fit anywhere in the entire world
    while (cursor < dedupedInputs.length) {
      const input = dedupedInputs[cursor];
      cursor += 1;
      const fallbackNeighborhood = orderedNeighborhoods[0] || 'north-quiet';
      const fallbackRegion = regionLookup.get(fallbackNeighborhood) ?? 'north';
      this.sequenceCounter += 1;
      const username = input.username.trim();
      const displayName = input.displayName?.trim() || username;
      const norm = normalizeResidentUsername(username);
      const elementId = `pop-${activeTargetGroup.groupId}-${encodeUsernameDocId(norm)}`.slice(0, 128);
      const err = WorldAPI.reportError(
        'src/population/PopulationSystem.ts',
        'Placement',
        `No valid buildable location remaining in any eligible neighborhood for "@${username}".`,
        elementId,
        undefined,
        { category: 'Placement error' }
      );
      const receipt: SubmissionReceipt = {
        elementId,
        name: `${displayName} (${username})`,
        type: activeTargetGroup.houseType,
        region: fallbackRegion,
        neighborhood: fallbackNeighborhood,
        accepted: false,
        stageReached: 'FAILED',
        error: err,
        timestamp: new Date().toISOString(),
      };
      receipts.push(receipt);
      const rejectedRec: ResidentRecord = {
        id: encodeUsernameDocId(norm),
        username,
        normalizedUsername: norm,
        displayName,
        groupId: activeTargetGroup.groupId,
        houseType: activeTargetGroup.houseType,
        elementId,
        status: 'REJECTED',
        size: input.size ?? 'medium',
        errorReason: err.reason,
        createdAt: receipt.timestamp,
      };
      this.residents.set(rejectedRec.id, rejectedRec);
      createdResidents.push({ ...rejectedRec });
      rejectedCount += 1;
    }

    this.notify();
    return {
      group: this.getGroup(primaryGroup.groupId)!,
      groups: touchedGroups.map((g) => this.getGroup(g.groupId)!),
      residents: createdResidents,
      acceptedCount,
      rejectedCount,
      skippedDuplicates,
      spilloverSplitCount,
      receipts,
    };
  }

  public buildAndDistributeGroup(
    config: PopulationGroupConfig,
    inputs: Array<ResidentInput | string>
  ): GroupBuildResult {
    const group = this.createGroup({
      ...config,
      neighborhoods: config.preferredNeighborhood
        ? [config.preferredNeighborhood]
        : config.neighborhoods,
    });
    return this.addResidentsToGroup(group.groupId, inputs, {
      maxHousesPerNeighborhood: config.maxHousesPerNeighborhood,
    });
  }

  public hydratePersistedWorld(
    persistedGroups: PersistedGroupHydrationInput[],
    persistedHouses: PersistedHouseHydrationInput[]
  ): { restoredGroups: number; restoredHouses: number } {
    let restoredGroups = 0;
    let restoredHouses = 0;

    const sortedGroups = [...persistedGroups].sort((a, b) => a.splitIndex - b.splitIndex);
    for (const g of sortedGroups) {
      if (!this.groups.has(g.groupId)) {
        this.groups.set(g.groupId, {
          groupId: g.groupId,
          groupName: g.groupName,
          region: g.region,
          neighborhoods: [...g.neighborhoods],
          distributionStrategy: 'cluster',
          houseType: g.houseType,
          animationDurationSeconds: Math.max(0.5, g.animationDurationSeconds || 2.5),
          ...(g.parentGroupId ? { parentGroupId: g.parentGroupId } : {}),
          splitIndex: g.splitIndex || 1,
          residentIds: [],
          createdAt: g.createdAt,
        });
        restoredGroups += 1;
      }
    }

    const activeUsernames = this.getActiveUsernameSet();
    const existingElementIds = new Set(WorldAPI.listElements().map((el) => el.id));

    for (const h of persistedHouses) {
      const norm = normalizeResidentUsername(h.normalizedUsername || h.username);
      if (!norm || activeUsernames.has(norm)) continue;

      if (!this.groups.has(h.groupId)) {
        this.groups.set(h.groupId, {
          groupId: h.groupId,
          groupName: h.groupName || h.groupId,
          region: h.region,
          neighborhoods: [h.neighborhood],
          distributionStrategy: 'cluster',
          houseType: h.houseType,
          animationDurationSeconds: Math.max(0.5, h.animationDurationSeconds || 2.5),
          splitIndex: 1,
          residentIds: [],
          createdAt: h.createdAt,
        });
        restoredGroups += 1;
      }

      const group = this.groups.get(h.groupId)!;
      const descriptor = this.resolveHouseDescriptor(h.houseType);
      if (!descriptor) continue;

      const footprint: FootprintSize = {
        width: h.footprintWidth || descriptor.defaultFootprint.width,
        depth: h.footprintDepth || descriptor.defaultFootprint.depth,
      };

      const alreadyInCore = existingElementIds.has(h.elementId);
      let assignedSlotId = h.slotId;
      let assignedRegion = h.region;
      let assignedNeighborhood = h.neighborhood;
      let assignedPos = { x: h.positionX, y: h.positionY, z: h.positionZ };
      let assignedYaw = h.rotationY;
      let accepted = true;
      let errReason: string | undefined;

      if (!alreadyInCore) {
        const manifest: ElementManifest = {
          id: h.elementId,
          type: descriptor.type,
          name: `${h.displayName || h.username} (${h.username})`,
          region: h.region,
          neighborhood: h.neighborhood,
          groupId: h.groupId,
          groupName: h.groupName || group.groupName,
          variant: descriptor.defaultVariant,
          placementMode: 'exact',
          infrastructureSlot: h.slotId,
          requestedCoordinates: { x: h.positionX, z: h.positionZ },
          footprint,
          implementation: descriptor.factory,
          settings: {
            size: h.size || 'medium',
            color: h.color,
            accentColor: h.accentColor,
            label: h.username,
            rotationY: h.rotationY,
          },
          metadata: {
            createdBy: 'population-system',
            username: h.username,
            followerName: h.displayName || h.username,
            source: `Firebase persisted group "${group.groupName}" (${h.groupId})`,
            filename: descriptor.filename,
            language: descriptor.language,
          },
          animation: {
            riseOnMount: true,
            ambientMotion: true,
            hasAnimation: true,
            speed: 1,
            durationSeconds: h.animationDurationSeconds || group.animationDurationSeconds,
            visibilityPolicy: 'throttle-offscreen',
          },
          interaction: {
            selectable: true,
            focusZoomDistance: h.houseType === 'modern-villa' ? 24 : 18,
            description: `Resident house for @${h.username} in group "${group.groupName}".`,
            ...descriptor.interaction,
          },
        };

        const res = WorldAPI.submit(manifest);
        accepted = Boolean(res.ok && res.data?.accepted);
        if (res.data?.placement) {
          assignedSlotId = res.data.placement.slotId;
          assignedRegion = res.data.placement.region;
          assignedNeighborhood = res.data.placement.neighborhood;
          assignedPos = { ...res.data.placement.position };
          assignedYaw = res.data.placement.rotationY;
        } else if (!accepted) {
          errReason = res.error?.reason || res.data?.error?.reason;
        }
      }

      const residentId = h.houseId || encodeUsernameDocId(norm);
      const residentRec: ResidentRecord = {
        id: residentId,
        username: h.username,
        normalizedUsername: norm,
        displayName: h.displayName || h.username,
        groupId: h.groupId,
        houseType: h.houseType,
        assignedRegion,
        assignedNeighborhood,
        assignedSlotId,
        position: assignedPos,
        rotationY: assignedYaw,
        footprint,
        elementId: h.elementId,
        status: accepted ? 'ACTIVE' : 'REJECTED',
        color: h.color,
        accentColor: h.accentColor,
        size: h.size || 'medium',
        errorReason: errReason,
        createdAt: h.createdAt,
      };
      this.residents.set(residentRec.id, residentRec);
      if (accepted) {
        activeUsernames.add(norm);
        if (!group.residentIds.includes(residentRec.id)) {
          group.residentIds.push(residentRec.id);
        }
        restoredHouses += 1;
      }
    }

    if (restoredGroups > 0 || restoredHouses > 0) {
      this.notify();
    }
    return { restoredGroups, restoredHouses };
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

  private submitResidentAtLocation(
    group: PopulationGroup,
    input: ResidentInput,
    loc: ValidLocationCandidate,
    regionLookup: Map<NeighborhoodId, RegionId>
  ): { resident: ResidentRecord; receipt: SubmissionReceipt } {
    this.sequenceCounter += 1;
    const username = input.username.trim();
    const norm = normalizeResidentUsername(username);
    const displayName = input.displayName?.trim() || username;
    const houseType: PopulationHouseType = input.houseType ?? group.houseType;
    const descriptor = this.resolveHouseDescriptor(houseType);
    const footprint: FootprintSize = descriptor
      ? { ...descriptor.defaultFootprint }
      : houseType === 'modern-villa'
        ? { width: 21, depth: 12.6 }
        : { width: 15.4, depth: 11.8 };

    const targetNeighborhood = loc.neighborhood;
    const targetRegion: RegionId = regionLookup.get(targetNeighborhood) ?? loc.region;
    const residentId = encodeUsernameDocId(norm);
    const elementId = `pop-${group.groupId}-${residentId}`.slice(0, 128);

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
      const rejectedResident: ResidentRecord = {
        id: residentId,
        username,
        normalizedUsername: norm,
        displayName,
        groupId: group.groupId,
        houseType,
        elementId,
        status: 'REJECTED',
        color,
        accentColor,
        size,
        errorReason: err.reason,
        createdAt: rejectedReceipt.timestamp,
      };
      this.residents.set(rejectedResident.id, rejectedResident);
      return { resident: rejectedResident, receipt: rejectedReceipt };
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
      placementMode: 'cluster',
      infrastructureSlot: loc.slotId,
      requestedCoordinates: { x: loc.position.x, z: loc.position.z },
      footprint,
      implementation: descriptor.factory,
      settings: {
        size,
        color,
        accentColor,
        label: username,
        rotationY: loc.rotationY,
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

    const resident: ResidentRecord = {
      id: residentId,
      username,
      normalizedUsername: norm,
      displayName,
      groupId: group.groupId,
      houseType,
      assignedRegion: receipt.placement?.region,
      assignedNeighborhood: receipt.placement?.neighborhood,
      assignedSlotId: receipt.placement?.slotId,
      position: receipt.placement ? { ...receipt.placement.position } : undefined,
      rotationY: receipt.placement?.rotationY,
      footprint: receipt.placement ? { ...receipt.placement.footprint } : footprint,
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
    }
    return { resident, receipt };
  }

  private getActiveUsernameSet(): Set<string> {
    const set = new Set<string>();
    for (const r of this.residents.values()) {
      if (r.status === 'ACTIVE') {
        set.add(normalizeResidentUsername(r.normalizedUsername || r.username));
      }
    }
    for (const el of WorldAPI.listElements()) {
      if (!el.active) continue;
      const uname =
        typeof el.metadata?.username === 'string' && el.metadata.username.trim()
          ? el.metadata.username
          : typeof el.settings?.label === 'string' && el.settings.label.trim()
            ? el.settings.label
            : null;
      if (uname) {
        set.add(normalizeResidentUsername(uname));
      }
    }
    return set;
  }

  private groupIdExists(id: string): boolean {
    if (this.groups.has(id)) return true;
    return WorldAPI.listGroups().some((g) => g.groupId === id);
  }

  private generateUniqueGroupId(base: string): string {
    const cleanBase =
      base.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'grp';
    if (!this.groupIdExists(cleanBase)) return cleanBase;
    let suffix = 2;
    while (this.groupIdExists(`${cleanBase}-${suffix}`)) {
      suffix += 1;
    }
    return `${cleanBase}-${suffix}`;
  }

  private groupHasNeighborhoodOtherThan(
    groupId: string,
    targetNeighborhood: NeighborhoodId
  ): boolean {
    for (const rec of this.residents.values()) {
      if (
        rec.groupId === groupId &&
        rec.status === 'ACTIVE' &&
        rec.assignedNeighborhood &&
        rec.assignedNeighborhood !== targetNeighborhood
      ) {
        return true;
      }
    }
    for (const el of WorldAPI.getGroupElements(groupId)) {
      if (el.active && el.neighborhood !== targetNeighborhood) {
        return true;
      }
    }
    return false;
  }

  private orderNeighborhoodsByCapacity(
    candidates: NeighborhoodId[],
    footprint: FootprintSize,
    neededCount: number,
    preservePrimaryOrder: boolean
  ): NeighborhoodId[] {
    if (candidates.length <= 1) return candidates;
    const capacities = candidates.map((id, idx) => ({
      id,
      idx,
      capacity: WorldAPI.findClusterLocations({
        neighborhood: id,
        footprint,
        count: Math.max(neededCount, 1),
        edgeGapMeters: 3.0,
      }).totalCandidateCapacity,
    }));

    if (preservePrimaryOrder) {
      const [first, ...rest] = capacities;
      rest.sort((a, b) => b.capacity - a.capacity);
      return [first.id, ...rest.map((r) => r.id)];
    }

    // Prefer neighborhoods that can fit the entire group contiguously (fewest excess or lowest index),
    // otherwise sort descending by capacity so the main batch stays together.
    const canFitAll = capacities.filter((c) => c.capacity >= neededCount);
    if (canFitAll.length > 0) {
      const primary = canFitAll[0];
      const others = capacities
        .filter((c) => c.id !== primary.id)
        .sort((a, b) => b.capacity - a.capacity);
      return [primary.id, ...others.map((o) => o.id)];
    }

    capacities.sort((a, b) => b.capacity - a.capacity);
    return capacities.map((c) => c.id);
  }

  private resolveHouseDescriptor(
    houseType: PopulationHouseType
  ): DiscoveredPluginDescriptor | undefined {
    return Assist.getDescriptor(houseType) ?? Assist.getDescriptor('house');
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
