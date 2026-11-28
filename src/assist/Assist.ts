import {
  ElementManifest,
  NeighborhoodId,
  RegionId,
  SubmissionReceipt,
} from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import followersData from '../data/followers.json';
import {
  CustomElementSubmissionInput,
  ElementLoader,
  FollowerRecord,
} from './ElementLoader';
import {
  ASSIST_ELEMENT_CATALOG,
  AssistPluginDescriptor,
  INITIAL_ASSIST_ELEMENTS,
} from './ElementRegistry';

export type AssistReceiptListener = (receipts: SubmissionReceipt[]) => void;

/**
 * Assist — The Central Element Delivery Hub
 * ---------------------------------------------------------------------------
 * Workflow:
 *   Element creates itself -> Assist collects & prepares it -> WorldAPI
 *   delivers it -> Core validates & mounts it -> World receives it.
 *
 * Assist NEVER bypasses WorldAPI, NEVER touches Three.js Scene/Renderer,
 * and NEVER accesses Core internals directly.
 */
class AssistHub {
  private readonly loader = new ElementLoader();
  private receipts: SubmissionReceipt[] = [];
  private followers: FollowerRecord[] = [...(followersData as FollowerRecord[])];
  private readonly listeners = new Set<AssistReceiptListener>();
  private initialized = false;

  public getCatalog(): AssistPluginDescriptor[] {
    return Object.values(ASSIST_ELEMENT_CATALOG);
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
   * Hydrates the world on startup using registered seed elements + followers.json.
   * Safe against repeated calls (idempotent via deterministic IDs).
   */
  public bootstrapWorld(): SubmissionReceipt[] {
    if (this.initialized) {
      return this.getReceipts();
    }
    this.initialized = true;

    const batchResults: SubmissionReceipt[] = [];

    for (const blueprint of INITIAL_ASSIST_ELEMENTS) {
      const receipt = this.submitBlueprintSafe(() => this.loader.buildFromBlueprint(blueprint), blueprint.id);
      batchResults.push(receipt);
    }

    const followerReceipts = this.syncFollowers(false);
    batchResults.push(...followerReceipts);
    this.notify();
    return batchResults;
  }

  public submitElement(input: CustomElementSubmissionInput): SubmissionReceipt {
    let manifest: ElementManifest;
    try {
      manifest = this.loader.buildFromSubmission(input);
    } catch (err) {
      const errRecord = WorldAPI.reportError(
        'src/assist/ElementLoader.ts',
        'Assist',
        err instanceof Error ? err.message : 'Failed to prepare element manifest in Assist.',
        input.id,
        err
      );
      const failedReceipt: SubmissionReceipt = {
        elementId: input.id || 'unprepared',
        name: input.name || 'Unnamed',
        type: input.type || 'unknown',
        region: input.region,
        neighborhood: input.neighborhood,
        accepted: false,
        stageReached: 'ASSIST',
        error: errRecord,
        timestamp: new Date().toISOString(),
      };
      this.recordReceipt(failedReceipt);
      return failedReceipt;
    }

    const receipt = this.deliverManifest(manifest);
    this.notify();
    return receipt;
  }

  /**
   * Synchronizes follower data into automated house instances without creating duplicates.
   */
  public syncFollowers(notifyNow = true): SubmissionReceipt[] {
    const existingIds = new Set(WorldAPI.listElements().map((el) => el.id));
    const results: SubmissionReceipt[] = [];

    for (const follower of this.followers) {
      const manifest = this.loader.buildFollowerHouseManifest(follower);
      if (existingIds.has(manifest.id)) {
        continue; // Already mounted—avoid duplicates on reload/refresh
      }
      const receipt = this.deliverManifest(manifest);
      results.push(receipt);
      if (receipt.accepted) {
        existingIds.add(manifest.id);
      }
    }

    if (notifyNow) this.notify();
    return results;
  }

  public addFollowerAndSync(follower: FollowerRecord): SubmissionReceipt {
    const cleanName = follower.name.trim();
    const exists = this.followers.some(
      (f) => f.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (!exists && cleanName) {
      this.followers.push({ ...follower, name: cleanName });
    }
    const manifest = this.loader.buildFollowerHouseManifest({ ...follower, name: cleanName });
    const receipt = this.deliverManifest(manifest);
    this.notify();
    return receipt;
  }

  /**
   * Explicit diagnostic verification helpers exposed to the Assist UI so users
   * can test Core's protected bridge rules and invalid payload rejection live.
   */
  public testBridgePlacementRejection(bridgeZone = 'bridge-center'): SubmissionReceipt {
    return this.submitElement({
      id: `bridge-test-${Date.now().toString(36).slice(-4)}`,
      type: 'cafe',
      name: 'Unauthorized Bridge Cafe',
      region: 'south',
      neighborhood: 'south-cafes',
      requestedZone: bridgeZone,
      requestedCoordinates: { x: 0, z: 0 },
      source: 'Diagnostic test verifying Core rejects bridge construction',
    });
  }

  public testRegionMismatchRejection(): SubmissionReceipt {
    return this.submitElement({
      id: `mismatch-test-${Date.now().toString(36).slice(-4)}`,
      type: 'house',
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

  private submitBlueprintSafe(factory: () => ElementManifest, fallbackId: string): SubmissionReceipt {
    try {
      const manifest = factory();
      return this.deliverManifest(manifest);
    } catch (err) {
      const errRecord = WorldAPI.reportError(
        'src/assist/Assist.ts',
        'Assist',
        err instanceof Error ? err.message : 'Assist preparation error.',
        fallbackId,
        err
      );
      const failedReceipt: SubmissionReceipt = {
        elementId: fallbackId,
        name: fallbackId,
        type: 'unknown',
        region: 'north' as RegionId,
        neighborhood: 'north-castle',
        accepted: false,
        stageReached: 'ASSIST',
        error: errRecord,
        timestamp: new Date().toISOString(),
      };
      this.recordReceipt(failedReceipt);
      return failedReceipt;
    }
  }

  private deliverManifest(manifest: ElementManifest): SubmissionReceipt {
    const response = WorldAPI.submit(manifest);
    const receipt: SubmissionReceipt = response.data ?? {
      elementId: manifest.id,
      name: manifest.name,
      type: manifest.type,
      region: manifest.region,
      neighborhood: manifest.neighborhood,
      accepted: false,
      stageReached: 'API',
      error: response.error,
      timestamp: new Date().toISOString(),
    };

    this.recordReceipt(receipt);
    return receipt;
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
