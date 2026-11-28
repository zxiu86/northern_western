import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementSettings,
  LifecycleStage,
  PlacementAssignment,
  SubmissionReceipt,
  WorldErrorRecord,
} from '../api/APIContract';
import { KernelElementRegistry, RegisteredElementRecord } from './ElementRegistry';
import { ErrorSystem } from './ErrorSystem';
import { Geography } from './Geography';
import { PlacementManager } from './PlacementManager';
import { WorldManager } from './WorldManager';

export interface LifecycleResult {
  ok: boolean;
  receipt: SubmissionReceipt;
  error?: WorldErrorRecord;
}

/**
 * LifecycleManager — Transactional Element Lifecycle Engine
 * ---------------------------------------------------------------------------
 * Executes:
 *   API -> VALIDATE -> RESOLVE -> ACCEPT/REJECT -> BUILD -> INITIALIZE -> MOUNT -> ACTIVE
 *   REMOVE -> CLEANUP
 *
 * Guarantees transactional rollback if any step fails: no leaked slots,
 * no half-mounted scene objects, no duplicate registry entries.
 */
export class LifecycleManager {
  constructor(
    private readonly geography: Geography,
    private readonly placementManager: PlacementManager,
    private readonly registry: KernelElementRegistry,
    private readonly worldManager: WorldManager,
    private readonly errors: ErrorSystem
  ) {}

  public integrate(manifest: ElementManifest): LifecycleResult {
    const timestamp = new Date().toISOString();
    let currentStage: LifecycleStage = 'VALIDATE';

    // 1. VALIDATE (Contract & Geography Rules)
    if (this.registry.has(manifest.id)) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        reason: `Duplicate element ID "${manifest.id}". Unique IDs are required by Core.`,
        severity: 'warning',
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    if (!manifest.type || typeof manifest.type !== 'string' || !manifest.type.trim()) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        reason: 'Element manifest is missing a valid "type" identifier.',
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    if (!manifest.name || typeof manifest.name !== 'string' || !manifest.name.trim()) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        reason: 'Element manifest is missing a display "name".',
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    if (!this.geography.isValidRegion(manifest.region)) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        reason: `Invalid region "${String(manifest.region)}". Allowed regions: "north", "south".`,
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    if (!this.geography.isValidNeighborhood(manifest.neighborhood)) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        reason: `Unknown neighborhood "${String(manifest.neighborhood)}".`,
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    if (!this.geography.doesNeighborhoodBelongToRegion(manifest.neighborhood, manifest.region)) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        reason: `Geographic mismatch: neighborhood "${manifest.neighborhood}" does not belong to region "${manifest.region}".`,
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    // 2. RESOLVE (Slot, Footprint & Bridge Protection)
    currentStage = 'RESOLVE';
    const placementResult = this.placementManager.resolvePlacement(manifest);
    if (!placementResult.ok || !placementResult.placement) {
      const err = this.errors.record({
        elementId: manifest.id,
        module: 'src/kernel/PlacementManager.ts',
        stage: 'Placement',
        reason: placementResult.reason || 'Placement resolution failed.',
      });
      return this.rejectReceipt(manifest, 'REJECT', err, timestamp);
    }

    const placement: PlacementAssignment = placementResult.placement;
    const settings: ElementSettings = { ...(manifest.settings ?? {}) };
    const variant = manifest.variant || 'standard';

    const context: ElementContext = {
      id: manifest.id,
      type: manifest.type,
      name: manifest.name,
      variant,
      placement,
      settings,
      metadata: { ...(manifest.metadata ?? {}) },
      animation: {
        riseOnMount: manifest.animation?.riseOnMount ?? true,
        ambientMotion: manifest.animation?.ambientMotion ?? true,
        speed: manifest.animation?.speed ?? 1,
      },
      getGroundHeight: (x, z) => this.geography.getGroundHeightAt(x, z),
      reportError: (reason, stage = 'Runtime', err) => {
        this.errors.fromUnknown(err ?? new Error(reason), {
          elementId: manifest.id,
          module: `Element:${manifest.type}`,
          stage,
          fallbackReason: reason,
        });
      },
    };

    // 3. BUILD / INITIALIZE / MOUNT (with Transactional Rollback)
    let instance: ElementInstance | null = null;
    let renderableHandle: unknown = null;

    try {
      currentStage = 'INITIALIZE';
      instance = manifest.implementation(manifest);
      if (!instance || typeof instance.build !== 'function' || typeof instance.dispose !== 'function') {
        throw new Error('Element implementation factory must return an object with build() and dispose().');
      }

      currentStage = 'BUILD';
      renderableHandle = instance.build(context);
      if (!renderableHandle) {
        throw new Error('Element build() returned null or undefined renderable handle.');
      }

      currentStage = 'MOUNT';
      const stats = instance.getStats?.() ?? {};
      const record: RegisteredElementRecord = {
        manifest,
        variant,
        stage: 'MOUNT',
        active: true,
        placement,
        settings,
        context,
        instance,
        renderableHandle,
        meshCount: stats.meshCount ?? 1,
        triangleEstimate: stats.triangleEstimate ?? 120,
        createdAt: timestamp,
      };

      this.worldManager.mountRenderable(record);
      instance.mount?.(context);
      record.stage = 'ACTIVE';
      this.registry.set(manifest.id, record);

      return {
        ok: true,
        receipt: {
          elementId: manifest.id,
          name: manifest.name,
          type: manifest.type,
          region: manifest.region,
          neighborhood: manifest.neighborhood,
          accepted: true,
          stageReached: 'ACTIVE',
          placement,
          timestamp,
        },
      };
    } catch (err) {
      // ROLLBACK: ensure zero leaks, zero orphaned scene objects, zero dangling slots
      this.rollback(manifest.id, instance);

      const errorStage =
        currentStage === 'INITIALIZE' || currentStage === 'BUILD'
          ? 'Element initialization'
          : 'Mount';

      const recordErr = this.errors.fromUnknown(err, {
        elementId: manifest.id,
        module: `Element:${manifest.type}`,
        stage: errorStage,
        fallbackReason: `Failed during ${currentStage} phase; rollback completed.`,
      });

      return this.rejectReceipt(manifest, 'REJECT', recordErr, timestamp);
    }
  }

  public remove(elementId: string): { ok: boolean; error?: WorldErrorRecord } {
    const record = this.registry.get(elementId);
    if (!record) {
      const err = this.errors.record({
        elementId,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Cleanup',
        reason: `Cannot remove "${elementId}": element does not exist in Core registry.`,
        severity: 'warning',
      });
      return { ok: false, error: err };
    }

    try {
      record.stage = 'REMOVE';
      record.active = false;
      this.worldManager.unmountRenderable(elementId);

      record.stage = 'CLEANUP';
      record.instance.dispose();
    } catch (err) {
      const errRecord = this.errors.fromUnknown(err, {
        elementId,
        module: `Element:${record.manifest.type}`,
        stage: 'Cleanup',
        fallbackReason: 'Error occurred while disposing element resources.',
      });
      this.registry.delete(elementId);
      this.placementManager.release(elementId);
      return { ok: false, error: errRecord };
    }

    this.registry.delete(elementId);
    this.placementManager.release(elementId);
    return { ok: true };
  }

  private rollback(elementId: string, instance: ElementInstance | null): void {
    try {
      this.worldManager.unmountRenderable(elementId);
    } catch (unmountErr) {
      this.errors.fromUnknown(unmountErr, {
        elementId,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Cleanup',
        severity: 'warning',
        fallbackReason: 'Rollback unmount encountered an error.',
      });
    }

    if (instance && typeof instance.dispose === 'function') {
      try {
        instance.dispose();
      } catch (disposeErr) {
        this.errors.fromUnknown(disposeErr, {
          elementId,
          module: 'src/kernel/LifecycleManager.ts',
          stage: 'Cleanup',
          severity: 'warning',
          fallbackReason: 'Rollback dispose encountered an error.',
        });
      }
    }

    this.registry.delete(elementId);
    this.placementManager.release(elementId);
  }

  private rejectReceipt(
    manifest: ElementManifest,
    stage: LifecycleStage,
    error: WorldErrorRecord,
    timestamp: string
  ): LifecycleResult {
    return {
      ok: false,
      error,
      receipt: {
        elementId: manifest.id,
        name: manifest.name || manifest.id,
        type: manifest.type || 'unknown',
        region: manifest.region,
        neighborhood: manifest.neighborhood,
        accepted: false,
        stageReached: stage,
        error,
        timestamp,
      },
    };
  }
}
