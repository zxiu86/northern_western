import {
  ElementManifest,
  ElementRole,
  FootprintSize,
  LifecycleStage,
  NeighborhoodId,
  RegionId,
  SubmissionReceipt,
} from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import followersData from '../data/followers.json';
import {
  DiscoveredModuleRecord,
  DiscoveredPluginDescriptor,
  DiscoveredSeedEntry,
  DiscoveryIssue,
  discoverViteElementModules,
  processDiscoveredModules,
} from './ElementDiscovery';

export type { DiscoveredPluginDescriptor, DiscoveredModuleRecord, DiscoveryIssue };

export interface FollowerRecord {
  name: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  color?: string;
  size?: 'small' | 'medium' | 'large';
}

export interface CustomElementSubmissionInput {
  id?: string;
  type: string;
  name: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  role?: ElementRole;
  infrastructureSlot?: string;
  groupId?: string;
  groupName?: string;
  username?: string;
  variant?: string;
  color?: string;
  accentColor?: string;
  size?: 'small' | 'medium' | 'large';
  footprint?: FootprintSize;
  requestedZone?: string;
  requestedCoordinates?: { x: number; z: number };
  source?: string;
}

export interface AssistManagedElement {
  elementId: string;
  type: string;
  name: string;
  filename?: string;
  modulePath?: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
  state: LifecycleStage;
  receipt?: SubmissionReceipt;
  updatedAt: string;
}

export type AssistReceiptListener = (receipts: SubmissionReceipt[]) => void;

/**
 * Assist — Central Element Discovery, Intake & Lifecycle Hub
 * ---------------------------------------------------------------------------
 * Workflow:
 *   Element file in `src/elements/` -> Vite auto-discovery -> Assist prepares
 *   & tracks -> WorldAPI delivers -> Core validates & mounts -> World active.
 *
 * ARCHITECTURAL INVARIANT:
 * - Assist NEVER inserts objects into the Three.js scene directly.
 * - Assist NEVER bypasses WorldAPI.
 * - Assist NEVER decides world coordinates or mutates Core internals.
 */
class AssistHub {
  private catalog: Record<string, DiscoveredPluginDescriptor> = {};
  private discoveredModules: DiscoveredModuleRecord[] = [];
  private discoveredSeeds: DiscoveredSeedEntry[] = [];
  private discoveryIssues: DiscoveryIssue[] = [];
  private readonly managedElements = new Map<string, AssistManagedElement>();
  private receipts: SubmissionReceipt[] = [];
  private followers: FollowerRecord[] = [...(followersData as FollowerRecord[])];
  private readonly listeners = new Set<AssistReceiptListener>();
  private discovered = false;
  private bootstrapped = false;

  /**
   * Discovers element modules from `src/elements/` (or a provided module map in tests).
   * Prevents duplicate loading unless `force = true`.
   */
  public discoverElements(
    moduleMap?: Record<string, unknown>,
    force = false
  ): DiscoveredModuleRecord[] {
    if (this.discovered && !force && !moduleMap) {
      return this.getDiscoveredModules();
    }

    const rawModules = moduleMap ?? discoverViteElementModules();
    const result = processDiscoveredModules(rawModules);

    this.catalog = result.catalog;
    this.discoveredModules = result.modules;
    this.discoveredSeeds = result.seeds;
    this.discoveryIssues = result.issues;
    this.discovered = true;

    for (const issue of result.issues) {
      WorldAPI.reportError(
        issue.modulePath,
        issue.stage,
        issue.reason,
        issue.elementId,
        issue.stack ? new Error(issue.reason) : undefined,
        { category: issue.category, filename: issue.filename }
      );
    }

    return this.getDiscoveredModules();
  }

  public getCatalog(): DiscoveredPluginDescriptor[] {
    if (!this.discovered) {
      this.discoverElements();
    }
    return Object.values(this.catalog);
  }

  public getDescriptor(type: string): DiscoveredPluginDescriptor | undefined {
    if (!this.discovered) {
      this.discoverElements();
    }
    return this.catalog[type];
  }

  public getDiscoveredModules(): DiscoveredModuleRecord[] {
    if (!this.discovered) {
      this.discoverElements();
    }
    return [...this.discoveredModules];
  }

  public getDiscoveryIssues(): DiscoveryIssue[] {
    return [...this.discoveryIssues];
  }

  public getManagedElements(): AssistManagedElement[] {
    return Array.from(this.managedElements.values());
  }

  public getElementState(elementId: string): LifecycleStage | undefined {
    return this.managedElements.get(elementId)?.state;
  }

  public getReceipts(): SubmissionReceipt[] {
    return [...this.receipts];
  }

  public getFollowers(): FollowerRecord[] {
    return [...this.followers];
  }

  public subscribeReceipts(listener: AssistReceiptListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Hydrates the world on startup using auto-discovered seed instances + followers.json.
   * Safe against repeated calls.
   */
  public bootstrapWorld(moduleMap?: Record<string, unknown>): SubmissionReceipt[] {
    if (moduleMap) {
      this.discoverElements(moduleMap, true);
    } else if (!this.discovered) {
      this.discoverElements();
    }

    if (this.bootstrapped && !moduleMap) {
      return this.getReceipts();
    }
    this.bootstrapped = true;

    const existingIds = new Set(WorldAPI.listElements().map((el) => el.id));
    const batchResults: SubmissionReceipt[] = [];

    for (const seed of this.discoveredSeeds) {
      if (existingIds.has(seed.blueprint.id)) {
        continue;
      }
      const receipt = this.submitBlueprintSafe(seed);
      batchResults.push(receipt);
      if (receipt.accepted) {
        existingIds.add(receipt.elementId);
      }
    }

    const followerReceipts = this.syncFollowers(false);
    batchResults.push(...followerReceipts);
    this.notify();
    return batchResults;
  }

  public submitElement(input: CustomElementSubmissionInput): SubmissionReceipt {
    if (!this.discovered) {
      this.discoverElements();
    }

    let manifest: ElementManifest;
    let descriptor: DiscoveredPluginDescriptor | undefined;
    try {
      descriptor = this.catalog[input.type];
      manifest = this.buildManifestFromSubmission(input, descriptor);
    } catch (err) {
      const errRecord = WorldAPI.reportError(
        'src/assist/Assist.ts',
        'Assist',
        err instanceof Error ? err.message : 'Failed to prepare element manifest in Assist.',
        input.id,
        err,
        { category: 'Contract error' }
      );
      const failedReceipt: SubmissionReceipt = {
        elementId: input.id || 'unprepared',
        name: input.name || 'Unnamed',
        type: input.type || 'unknown',
        region: input.region,
        neighborhood: input.neighborhood,
        accepted: false,
        stageReached: 'FAILED',
        error: errRecord,
        timestamp: new Date().toISOString(),
      };
      this.trackManaged(failedReceipt, undefined, descriptor);
      this.recordReceipt(failedReceipt);
      this.notify();
      return failedReceipt;
    }

    const receipt = this.deliverManifest(manifest, descriptor);
    this.notify();
    return receipt;
  }

  public disableElement(elementId: string): boolean {
    const res = WorldAPI.disable(elementId);
    const existing = this.managedElements.get(elementId);
    if (res.ok && res.data) {
      this.managedElements.set(elementId, {
        elementId,
        type: res.data.type,
        name: res.data.name,
        filename: res.data.metadata?.filename,
        modulePath: existing?.modulePath,
        region: res.data.region,
        neighborhood: res.data.neighborhood,
        state: 'DISABLED',
        receipt: existing?.receipt,
        updatedAt: new Date().toISOString(),
      });
      this.notify();
      return true;
    }
    return false;
  }

  public enableElement(elementId: string): boolean {
    const res = WorldAPI.enable(elementId);
    const existing = this.managedElements.get(elementId);
    if (res.ok && res.data) {
      this.managedElements.set(elementId, {
        elementId,
        type: res.data.type,
        name: res.data.name,
        filename: res.data.metadata?.filename,
        modulePath: existing?.modulePath,
        region: res.data.region,
        neighborhood: res.data.neighborhood,
        state: 'ACTIVE',
        receipt: existing?.receipt,
        updatedAt: new Date().toISOString(),
      });
      this.notify();
      return true;
    }
    return false;
  }

  public removeElement(elementId: string): boolean {
    const existing = this.managedElements.get(elementId);
    if (existing) {
      existing.state = 'REMOVING';
    }
    const res = WorldAPI.remove(elementId);
    if (res.ok) {
      this.managedElements.delete(elementId);
      this.notify();
      return true;
    }
    return false;
  }

  public replaceElement(
    elementId: string,
    input: Omit<CustomElementSubmissionInput, 'id'> | ElementManifest
  ): SubmissionReceipt {
    if (!this.discovered) {
      this.discoverElements();
    }

    let manifest: ElementManifest;
    let descriptor: DiscoveredPluginDescriptor | undefined;

    try {
      if ('implementation' in input && typeof input.implementation === 'function') {
        manifest = { ...input, id: elementId };
      } else {
        const subInput = input as Omit<CustomElementSubmissionInput, 'id'>;
        descriptor = this.catalog[subInput.type];
        manifest = this.buildManifestFromSubmission({ ...subInput, id: elementId }, descriptor);
      }
    } catch (err) {
      const errRecord = WorldAPI.reportError(
        'src/assist/Assist.ts',
        'Assist',
        err instanceof Error ? err.message : 'Failed to prepare replacement manifest.',
        elementId,
        err,
        { category: 'Contract error' }
      );
      const failedReceipt: SubmissionReceipt = {
        elementId,
        name: input.name || elementId,
        type: input.type || 'unknown',
        region: input.region,
        neighborhood: input.neighborhood,
        accepted: false,
        stageReached: 'FAILED',
        error: errRecord,
        timestamp: new Date().toISOString(),
      };
      this.recordReceipt(failedReceipt);
      this.notify();
      return failedReceipt;
    }

    const response = WorldAPI.replace(manifest);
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

    if (receipt.accepted) {
      this.trackManaged(receipt, manifest, descriptor);
    }
    this.recordReceipt(receipt);
    this.notify();
    return receipt;
  }

  /**
   * Synchronizes follower data into automated house instances without duplicates.
   */
  public syncFollowers(notifyNow = true): SubmissionReceipt[] {
    if (!this.discovered) {
      this.discoverElements();
    }

    const existingIds = new Set(WorldAPI.listElements().map((el) => el.id));
    const results: SubmissionReceipt[] = [];

    for (const follower of this.followers) {
      const descriptor = this.catalog['house'];
      if (!descriptor) {
        const err = WorldAPI.reportError(
          'src/assist/Assist.ts',
          'Assist',
          'Assist cannot sync follower houses: "house" plugin was not discovered in src/elements/.',
          undefined,
          undefined,
          { category: 'Discovery error' }
        );
        results.push({
          elementId: `follower-house-${follower.name.toLowerCase()}`,
          name: `${follower.name}'s House`,
          type: 'house',
          region: follower.region,
          neighborhood: follower.neighborhood,
          accepted: false,
          stageReached: 'FAILED',
          error: err,
          timestamp: new Date().toISOString(),
        });
        break;
      }

      const manifest = this.buildFollowerHouseManifest(follower, descriptor);
      if (existingIds.has(manifest.id)) {
        continue;
      }
      const receipt = this.deliverManifest(manifest, descriptor);
      results.push(receipt);
      if (receipt.accepted) {
        existingIds.add(manifest.id);
      }
    }

    if (notifyNow) this.notify();
    return results;
  }

  public addFollowerAndSync(follower: FollowerRecord): SubmissionReceipt {
    if (!this.discovered) {
      this.discoverElements();
    }
    const cleanName = follower.name.trim();
    const exists = this.followers.some(
      (f) => f.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (!exists && cleanName) {
      this.followers.push({ ...follower, name: cleanName });
    }
    const descriptor = this.catalog['house'];
    if (!descriptor) {
      const err = WorldAPI.reportError(
        'src/assist/Assist.ts',
        'Assist',
        'Cannot create follower house: "house" element plugin is missing.',
        undefined,
        undefined,
        { category: 'Discovery error' }
      );
      const failed: SubmissionReceipt = {
        elementId: `follower-house-${cleanName.toLowerCase() || 'resident'}`,
        name: `${cleanName}'s House`,
        type: 'house',
        region: follower.region,
        neighborhood: follower.neighborhood,
        accepted: false,
        stageReached: 'FAILED',
        error: err,
        timestamp: new Date().toISOString(),
      };
      this.recordReceipt(failed);
      this.notify();
      return failed;
    }

    const manifest = this.buildFollowerHouseManifest({ ...follower, name: cleanName }, descriptor);
    const receipt = this.deliverManifest(manifest, descriptor);
    this.notify();
    return receipt;
  }

  public testBridgePlacementRejection(bridgeZone = 'bridge-center'): SubmissionReceipt {
    const fallbackType = this.catalog['cafe'] ? 'cafe' : Object.keys(this.catalog)[0] || 'cafe';
    return this.submitElement({
      id: `bridge-test-${Date.now().toString(36).slice(-4)}`,
      type: fallbackType,
      name: 'Unauthorized Bridge Cafe',
      region: 'south',
      neighborhood: 'south-cafes',
      requestedZone: bridgeZone,
      requestedCoordinates: { x: 0, z: 0 },
      source: 'Diagnostic test verifying Core rejects bridge construction',
    });
  }

  public testRegionMismatchRejection(): SubmissionReceipt {
    const fallbackType = this.catalog['house'] ? 'house' : Object.keys(this.catalog)[0] || 'house';
    return this.submitElement({
      id: `mismatch-test-${Date.now().toString(36).slice(-4)}`,
      type: fallbackType,
      name: 'Cross-Region Invalid House',
      region: 'north',
      neighborhood: 'south-cafes' as NeighborhoodId,
      source: 'Diagnostic test verifying Core rejects North/South region mismatch',
    });
  }

  public clearReceipts(): void {
    this.receipts = [];
    this.notify();
  }

  private buildManifestFromSubmission(
    input: CustomElementSubmissionInput,
    descriptor?: DiscoveredPluginDescriptor
  ): ElementManifest {
    if (!descriptor) {
      throw new Error(`Assist: unknown element type "${input.type}". Ensure its file exists in src/elements/.`);
    }

    const safeSlug =
      (input.name || input.type)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || input.type;

    const id = input.id?.trim() || `${input.type}-${safeSlug}-${Date.now().toString(36).slice(-4)}`;

    return {
      id,
      type: descriptor.type,
      name: input.name.trim(),
      region: input.region,
      neighborhood: input.neighborhood,
      groupId: input.groupId,
      groupName: input.groupName,
      role: input.role ?? descriptor.role,
      infrastructureSlot: input.infrastructureSlot ?? descriptor.infrastructureSlot,
      variant: input.variant || descriptor.defaultVariant,
      footprint: input.footprint ? { ...input.footprint } : { ...descriptor.defaultFootprint },
      requestedZone: input.requestedZone,
      requestedCoordinates: input.requestedCoordinates,
      implementation: descriptor.factory,
      settings: {
        size: input.size || 'medium',
        color: input.color || descriptor.defaultColor,
        accentColor: input.accentColor || descriptor.defaultAccentColor,
        label: input.username,
      },
      metadata: {
        createdBy: 'assist-user',
        username: input.username,
        source: input.source || `Submitted via Assist Hub to ${input.neighborhood}`,
        filename: descriptor.filename,
        language: descriptor.language,
        version: '2.0.0',
      },
      animation: {
        riseOnMount: true,
        ambientMotion: true,
        speed: 1,
        ...descriptor.animation,
      },
      interaction: {
        selectable: true,
        focusZoomDistance: 16,
        description: descriptor.description,
        ...descriptor.interaction,
      },
    };
  }

  private buildFollowerHouseManifest(
    follower: FollowerRecord,
    descriptor: DiscoveredPluginDescriptor
  ): ElementManifest {
    const slug = follower.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const deterministicId = `follower-house-${slug || 'resident'}`;

    return {
      id: deterministicId,
      type: descriptor.type,
      name: `${follower.name}'s House`,
      region: follower.region,
      neighborhood: follower.neighborhood,
      variant: follower.region === 'north' ? 'gabled-stone' : 'terracotta-courtyard',
      footprint: { ...descriptor.defaultFootprint },
      implementation: descriptor.factory,
      settings: {
        size: follower.size || 'medium',
        color: follower.color || descriptor.defaultColor,
        accentColor: follower.region === 'north' ? '#475569' : '#b4533c',
      },
      metadata: {
        createdBy: 'follower-automation',
        followerName: follower.name,
        filename: descriptor.filename,
        language: descriptor.language,
        source: `Auto-generated residence for follower ${follower.name}`,
      },
      animation: {
        riseOnMount: true,
        ambientMotion: true,
        ...descriptor.animation,
      },
      interaction: {
        selectable: true,
        focusZoomDistance: 15,
        description: `Automated follower home belonging to ${follower.name}.`,
        ...descriptor.interaction,
      },
    };
  }

  private submitBlueprintSafe(seed: DiscoveredSeedEntry): SubmissionReceipt {
    const { blueprint, descriptor } = seed;
    const manifest: ElementManifest = {
      id: blueprint.id,
      type: descriptor.type,
      name: blueprint.name,
      region: blueprint.region,
      neighborhood: blueprint.neighborhood,
      role: blueprint.role ?? descriptor.role,
      infrastructureSlot: blueprint.infrastructureSlot ?? descriptor.infrastructureSlot,
      variant: blueprint.variant || descriptor.defaultVariant,
      footprint: blueprint.footprint ? { ...blueprint.footprint } : { ...descriptor.defaultFootprint },
      requestedZone: blueprint.requestedZone,
      requestedCoordinates: blueprint.requestedCoordinates,
      implementation: descriptor.factory,
      settings: {
        size: blueprint.size || 'medium',
        color: blueprint.color || descriptor.defaultColor,
        accentColor: blueprint.accentColor || descriptor.defaultAccentColor,
      },
      metadata: {
        createdBy: 'assist-auto-discovery',
        source: blueprint.source || `Discovered from ${descriptor.filename}`,
        filename: descriptor.filename,
        language: descriptor.language,
        version: '2.0.0',
      },
      animation: {
        riseOnMount: !blueprint.role || blueprint.role === 'urban',
        ambientMotion: true,
        speed: 1,
        ...descriptor.animation,
      },
      interaction: {
        selectable: true,
        focusZoomDistance:
          blueprint.role === 'bridge' ? 95 : blueprint.role === 'checkpoint' ? 24 : 18,
        description: descriptor.description,
        ...descriptor.interaction,
      },
    };

    return this.deliverManifest(manifest, descriptor);
  }

  private deliverManifest(
    manifest: ElementManifest,
    descriptor?: DiscoveredPluginDescriptor
  ): SubmissionReceipt {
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

    this.trackManaged(receipt, manifest, descriptor);
    this.recordReceipt(receipt);
    return receipt;
  }

  private trackManaged(
    receipt: SubmissionReceipt,
    manifest?: ElementManifest,
    descriptor?: DiscoveredPluginDescriptor
  ): void {
    this.managedElements.set(receipt.elementId, {
      elementId: receipt.elementId,
      type: receipt.type,
      name: receipt.name,
      filename: descriptor?.filename ?? manifest?.metadata?.filename,
      modulePath: descriptor?.modulePath,
      region: receipt.region,
      neighborhood: receipt.neighborhood,
      state: receipt.stageReached,
      receipt,
      updatedAt: receipt.timestamp,
    });
  }

  private recordReceipt(receipt: SubmissionReceipt): void {
    this.receipts.unshift(receipt);
    if (this.receipts.length > 120) {
      this.receipts.length = 120;
    }
  }

  private notify(): void {
    const snapshot = this.getReceipts();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const Assist = new AssistHub();
