import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementSettings,
  ErrorCategory,
  ErrorStage,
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
 * Wraps an ElementInstance so once it is disabled or disposed, any stale
 * update/interaction/dispose calls are strictly blocked.
 */
function guardElementInstance(raw: ElementInstance): {
  guarded: ElementInstance;
  markDisposed: () => void;
} {
  let disposed = false;

  const guarded: ElementInstance = {
    get id() {
      return raw.id;
    },
    build(context: ElementContext) {
      if (disposed) {
        throw new Error(`Cannot build disposed element instance "${raw.id}".`);
      }
      return raw.build(context);
    },
    mount(context: ElementContext) {
      if (disposed) return;
      raw.mount?.(context);
    },
    update(deltaSeconds, elapsedSeconds, env) {
      if (disposed) return;
      raw.update?.(deltaSeconds, elapsedSeconds, env);
    },
    onVisibilityChange(visible) {
      if (disposed) return;
      raw.onVisibilityChange?.(visible);
    },
    onInteract(action) {
      if (disposed) return;
      raw.onInteract?.(action);
    },
    onDisable() {
      if (disposed) return;
      raw.onDisable?.();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      raw.dispose();
    },
    getStats() {
      return raw.getStats?.() ?? {};
    },
  };

  if (typeof raw.evaluateAt === 'function') {
    guarded.evaluateAt = (timeSeconds, env) => {
      if (disposed) return;
      raw.evaluateAt!(timeSeconds, env);
    };
  }

  if (typeof raw.getAnimationState === 'function') {
    guarded.getAnimationState = () => {
      if (disposed) {
        return { hasAnimation: false, playing: false };
      }
      return raw.getAnimationState!();
    };
  }

  return {
    guarded,
    markDisposed: () => {
      disposed = true;
    },
  };
}

/**
 * LifecycleManager — Transactional Element Lifecycle Engine
 * ---------------------------------------------------------------------------
 * Manages:
 *   VALIDATING -> REJECTED / ACCEPTED -> INITIALIZING -> MOUNTED -> ACTIVE
 *   DISABLED (unmounted + disposed, slot retained) <-> enable -> ACTIVE
 *   REPLACE (atomic build -> swap -> dispose old, rollback on failure)
 *   REMOVING -> REMOVED (full cleanup + slot release)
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
    const filename = manifest.metadata?.filename;

    // 1. VALIDATING (Duplicate & Geography Rules)
    if (this.registry.has(manifest.id)) {
      const existing = this.registry.get(manifest.id);
      const err = this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        category: 'Validation rejection',
        reason:
          existing?.stage === 'DISABLED'
            ? `Element "${manifest.id}" is currently DISABLED. Enable, replace, or remove it instead of re-submitting.`
            : `Duplicate element ID "${manifest.id}". Unique IDs are required by Core.`,
        severity: 'warning',
      });
      return this.rejectReceipt(manifest, 'REJECTED', err, timestamp);
    }

    const validationError = this.validateManifestRules(manifest);
    if (validationError) {
      return this.rejectReceipt(manifest, 'REJECTED', validationError, timestamp);
    }

    // 2. RESOLVE PLACEMENT
    const placementResult = this.placementManager.resolvePlacement(manifest);
    if (!placementResult.ok || !placementResult.placement) {
      const err = this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/PlacementManager.ts',
        stage: 'Placement',
        category: 'Placement error',
        reason: placementResult.reason || 'Placement resolution failed.',
      });
      return this.rejectReceipt(manifest, 'REJECTED', err, timestamp);
    }

    const placement = placementResult.placement;
    const settings: ElementSettings = { ...(manifest.settings ?? {}) };
    const variant = manifest.variant || 'standard';
    const context = this.createElementContext(manifest, variant, placement, settings);

    // 3. INITIALIZING -> MOUNTED -> ACTIVE (Transactional Rollback)
    let guardedInstance: ElementInstance | null = null;
    let phase: 'INITIALIZING' | 'MOUNTED' = 'INITIALIZING';

    try {
      const rawInstance = manifest.implementation(manifest);
      if (!rawInstance || typeof rawInstance.build !== 'function' || typeof rawInstance.dispose !== 'function') {
        throw new Error('Element implementation factory must return an object with build() and dispose().');
      }

      const wrapped = guardElementInstance(rawInstance);
      guardedInstance = wrapped.guarded;

      const renderableHandle = guardedInstance.build(context);
      if (!renderableHandle) {
        throw new Error('Element build() returned null or undefined renderable handle.');
      }

      phase = 'MOUNTED';
      const stats = guardedInstance.getStats?.() ?? {};
      const record: RegisteredElementRecord = {
        manifest,
        variant,
        stage: 'MOUNTED',
        active: false,
        placement,
        settings,
        context,
        instance: guardedInstance,
        renderableHandle,
        meshCount: stats.meshCount ?? 1,
        triangleEstimate: stats.triangleEstimate ?? 120,
        createdAt: timestamp,
        anim: this.createScheduleState(manifest, guardedInstance, placement),
      };

      this.registry.set(manifest.id, record);
      this.worldManager.mountRenderable(record);
      guardedInstance.mount?.(context);
      record.stage = 'ACTIVE';
      record.active = true;
      this.worldManager.syncRecordScheduling(record);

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
      this.rollback(manifest.id, guardedInstance);

      const errorStage: ErrorStage = phase === 'INITIALIZING' ? 'Element initialization' : 'Mount';
      const category: ErrorCategory = phase === 'INITIALIZING' ? 'Initialization error' : 'Mount error';

      const recordErr = this.errors.fromUnknown(err, {
        elementId: manifest.id,
        filename,
        module: `Element:${manifest.type}`,
        stage: errorStage,
        category,
        fallbackReason: `Failed during ${phase} phase; rollback completed.`,
      });

      return this.rejectReceipt(manifest, 'FAILED', recordErr, timestamp);
    }
  }

  public disable(elementId: string): { ok: boolean; error?: WorldErrorRecord } {
    const record = this.registry.get(elementId);
    if (!record) {
      const err = this.errors.record({
        elementId,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Cleanup',
        category: 'Cleanup error',
        reason: `Cannot disable "${elementId}": element does not exist in Core registry.`,
        severity: 'warning',
      });
      return { ok: false, error: err };
    }

    if (record.stage === 'DISABLED' && !record.active) {
      return { ok: true };
    }

    try {
      record.active = false;
      record.stage = 'DISABLED';
      record.instance.onDisable?.();
      this.worldManager.unmountRenderable(elementId);
      record.instance.dispose();
      record.renderableHandle = null;
      return { ok: true };
    } catch (err) {
      const errRecord = this.errors.fromUnknown(err, {
        elementId,
        filename: record.manifest.metadata?.filename,
        module: `Element:${record.manifest.type}`,
        stage: 'Cleanup',
        category: 'Cleanup error',
        fallbackReason: 'Error occurred while disabling element.',
      });
      record.active = false;
      record.stage = 'FAILED';
      return { ok: false, error: errRecord };
    }
  }

  public enable(elementId: string): { ok: boolean; error?: WorldErrorRecord } {
    const record = this.registry.get(elementId);
    if (!record) {
      const err = this.errors.record({
        elementId,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Element initialization',
        category: 'Initialization error',
        reason: `Cannot enable "${elementId}": element does not exist in Core registry.`,
        severity: 'warning',
      });
      return { ok: false, error: err };
    }

    if (record.active && record.stage === 'ACTIVE') {
      return { ok: true };
    }

    let guardedInstance: ElementInstance | null = null;
    try {
      const rawInstance = record.manifest.implementation(record.manifest);
      if (!rawInstance || typeof rawInstance.build !== 'function' || typeof rawInstance.dispose !== 'function') {
        throw new Error('Element implementation factory must return an object with build() and dispose().');
      }
      guardedInstance = guardElementInstance(rawInstance).guarded;
      const context = this.createElementContext(
        record.manifest,
        record.variant,
        record.placement,
        record.settings
      );

      const renderableHandle = guardedInstance.build(context);
      if (!renderableHandle) {
        throw new Error('Element build() returned null or undefined renderable handle.');
      }

      const stats = guardedInstance.getStats?.() ?? {};
      record.context = context;
      record.instance = guardedInstance;
      record.renderableHandle = renderableHandle;
      record.meshCount = stats.meshCount ?? record.meshCount;
      record.triangleEstimate = stats.triangleEstimate ?? record.triangleEstimate;
      record.anim = this.createScheduleState(record.manifest, guardedInstance, record.placement);
      record.stage = 'MOUNTED';

      this.worldManager.mountRenderable(record);
      guardedInstance.mount?.(context);
      record.stage = 'ACTIVE';
      record.active = true;
      this.worldManager.syncRecordScheduling(record);
      return { ok: true };
    } catch (err) {
      this.worldManager.unmountRenderable(elementId);
      try {
        guardedInstance?.dispose();
      } catch {
        // Ignore secondary rollback error
      }
      record.active = false;
      record.stage = 'FAILED';
      const errRecord = this.errors.fromUnknown(err, {
        elementId,
        filename: record.manifest.metadata?.filename,
        module: `Element:${record.manifest.type}`,
        stage: 'Element initialization',
        category: 'Initialization error',
        fallbackReason: 'Failed to re-enable element.',
      });
      return { ok: false, error: errRecord };
    }
  }

  public replace(manifest: ElementManifest): LifecycleResult {
    const timestamp = new Date().toISOString();
    const filename = manifest.metadata?.filename;
    const oldRecord = this.registry.get(manifest.id);

    if (!oldRecord) {
      return this.integrate(manifest);
    }

    // 1. Validate new manifest before touching old element
    const validationError = this.validateManifestRules(manifest);
    if (validationError) {
      return this.rejectReceipt(manifest, 'REJECTED', validationError, timestamp);
    }

    const placementResult = this.placementManager.resolvePlacement(manifest, {
      ignoreElementId: manifest.id,
    });
    if (!placementResult.ok || !placementResult.placement) {
      const err = this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/PlacementManager.ts',
        stage: 'Placement',
        category: 'Placement error',
        reason: placementResult.reason || 'Replacement placement resolution failed.',
      });
      return this.rejectReceipt(manifest, 'REJECTED', err, timestamp);
    }

    const nextPlacement = placementResult.placement;
    const nextSettings: ElementSettings = { ...(manifest.settings ?? {}) };
    const nextVariant = manifest.variant || 'standard';
    const nextContext = this.createElementContext(manifest, nextVariant, nextPlacement, nextSettings);

    // 2. Build new instance BEFORE tearing down old instance so failed builds leave old intact
    let nextInstance: ElementInstance | null = null;
    let nextRenderable: unknown = null;
    try {
      const rawInstance = manifest.implementation(manifest);
      if (!rawInstance || typeof rawInstance.build !== 'function' || typeof rawInstance.dispose !== 'function') {
        throw new Error('Replacement implementation factory must return an object with build() and dispose().');
      }
      nextInstance = guardElementInstance(rawInstance).guarded;
      nextRenderable = nextInstance.build(nextContext);
      if (!nextRenderable) {
        throw new Error('Replacement element build() returned null or undefined renderable handle.');
      }
    } catch (err) {
      try {
        nextInstance?.dispose();
      } catch {
        // ignore secondary cleanup error
      }
      const recordErr = this.errors.fromUnknown(err, {
        elementId: manifest.id,
        filename,
        module: `Element:${manifest.type}`,
        stage: 'Element initialization',
        category: 'Initialization error',
        fallbackReason: 'Replacement failed during initialization; previous element kept active.',
      });
      return this.rejectReceipt(manifest, 'FAILED', recordErr, timestamp);
    }

    // 3. Stop and clean up old instance before mounting new one (never run both simultaneously)
    const oldWasActive = oldRecord.active && oldRecord.stage === 'ACTIVE';
    try {
      oldRecord.active = false;
      oldRecord.stage = 'REMOVING';
      this.worldManager.unmountRenderable(manifest.id);
      oldRecord.instance.dispose();
    } catch (cleanupErr) {
      this.errors.fromUnknown(cleanupErr, {
        elementId: manifest.id,
        filename: oldRecord.manifest.metadata?.filename,
        module: `Element:${oldRecord.manifest.type}`,
        stage: 'Cleanup',
        category: 'Cleanup error',
        severity: 'warning',
        fallbackReason: 'Warning while cleaning up previous element during replacement.',
      });
    }

    // 4. Mount new instance and commit placement; rollback to old manifest if mount fails
    try {
      const stats = nextInstance.getStats?.() ?? {};
      const nextRecord: RegisteredElementRecord = {
        manifest,
        variant: nextVariant,
        stage: 'MOUNTED',
        active: false,
        placement: nextPlacement,
        settings: nextSettings,
        context: nextContext,
        instance: nextInstance,
        renderableHandle: nextRenderable,
        meshCount: stats.meshCount ?? 1,
        triangleEstimate: stats.triangleEstimate ?? 120,
        createdAt: timestamp,
        anim: this.createScheduleState(manifest, nextInstance, nextPlacement),
      };

      this.placementManager.commitPlacement(manifest.id, nextPlacement);
      this.registry.set(manifest.id, nextRecord);
      this.worldManager.mountRenderable(nextRecord);
      nextInstance.mount?.(nextContext);
      nextRecord.stage = 'ACTIVE';
      nextRecord.active = true;
      this.worldManager.syncRecordScheduling(nextRecord);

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
          placement: nextPlacement,
          timestamp,
        },
      };
    } catch (mountErr) {
      // Rollback failed new instance and attempt to restore old active element
      this.worldManager.unmountRenderable(manifest.id);
      try {
        nextInstance.dispose();
      } catch {
        // ignore
      }
      this.placementManager.commitPlacement(manifest.id, oldRecord.placement);
      this.registry.set(manifest.id, oldRecord);
      if (oldWasActive) {
        this.enable(manifest.id);
      } else {
        oldRecord.stage = 'DISABLED';
        oldRecord.active = false;
      }

      const recordErr = this.errors.fromUnknown(mountErr, {
        elementId: manifest.id,
        filename,
        module: `Element:${manifest.type}`,
        stage: 'Mount',
        category: 'Mount error',
        fallbackReason: 'Replacement failed during mount; rolled back to previous element.',
      });
      return this.rejectReceipt(manifest, 'FAILED', recordErr, timestamp);
    }
  }

  public remove(elementId: string): { ok: boolean; error?: WorldErrorRecord } {
    const record = this.registry.get(elementId);
    if (!record) {
      const err = this.errors.record({
        elementId,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Cleanup',
        category: 'Cleanup error',
        reason: `Cannot remove "${elementId}": element does not exist in Core registry.`,
        severity: 'warning',
      });
      return { ok: false, error: err };
    }

    try {
      record.stage = 'REMOVING';
      record.active = false;
      this.worldManager.unmountRenderable(elementId);
      record.instance.dispose();
      record.renderableHandle = null;
      record.stage = 'REMOVED';
    } catch (err) {
      const errRecord = this.errors.fromUnknown(err, {
        elementId,
        filename: record.manifest.metadata?.filename,
        module: `Element:${record.manifest.type}`,
        stage: 'Cleanup',
        category: 'Cleanup error',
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

  private validateManifestRules(manifest: ElementManifest): WorldErrorRecord | null {
    const filename = manifest.metadata?.filename;

    if (!manifest.type || typeof manifest.type !== 'string' || !manifest.type.trim()) {
      return this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        category: 'Validation rejection',
        reason: 'Element manifest is missing a valid "type" identifier.',
      });
    }

    if (!manifest.name || typeof manifest.name !== 'string' || !manifest.name.trim()) {
      return this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        category: 'Validation rejection',
        reason: 'Element manifest is missing a display "name".',
      });
    }

    if (!this.geography.isValidRegion(manifest.region)) {
      return this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        category: 'Validation rejection',
        reason: `Invalid region "${String(manifest.region)}". Allowed regions: "north", "south".`,
      });
    }

    if (!this.geography.isValidNeighborhood(manifest.neighborhood)) {
      return this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        category: 'Validation rejection',
        reason: `Unknown neighborhood "${String(manifest.neighborhood)}".`,
      });
    }

    if (!this.geography.doesNeighborhoodBelongToRegion(manifest.neighborhood, manifest.region)) {
      return this.errors.record({
        elementId: manifest.id,
        filename,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Validation',
        category: 'Validation rejection',
        reason: `Geographic mismatch: neighborhood "${manifest.neighborhood}" does not belong to region "${manifest.region}".`,
      });
    }

    return null;
  }

  private createScheduleState(
    manifest: ElementManifest,
    instance: ElementInstance,
    placement: PlacementAssignment
  ): RegisteredElementRecord['anim'] {
    const hasUpdate = typeof instance.update === 'function';
    const animCfg = manifest.animation;
    const declaredHas = animCfg?.hasAnimation;
    const hasAnimation =
      hasUpdate && (declaredHas !== undefined ? declaredHas : animCfg?.ambientMotion !== false);
    const envReactiveOnly = hasUpdate && !hasAnimation;
    const defaultRadius = Math.max(4, Math.hypot(placement.footprint.width, placement.footprint.depth) * 0.75 + 2);

    return {
      hasAnimation,
      envReactiveOnly,
      playing: true,
      visibilityPolicy: animCfg?.visibilityPolicy ?? 'cull-when-offscreen',
      importance: animCfg?.importance ?? 'normal',
      boundingRadius: animCfg?.boundingRadius ?? defaultRadius,
      offscreenUpdateInterval: Math.max(0.05, animCfg?.offscreenUpdateInterval ?? 0.5),
      isVisible: false,
      timeSinceLastUpdate: 0,
      lastNightFactor: -1,
    };
  }

  private createElementContext(
    manifest: ElementManifest,
    variant: string,
    placement: PlacementAssignment,
    settings: ElementSettings
  ): ElementContext {
    return {
      id: manifest.id,
      type: manifest.type,
      name: manifest.name,
      variant,
      groupId: manifest.groupId,
      groupName: manifest.groupName,
      placement,
      settings,
      metadata: { ...(manifest.metadata ?? {}) },
      animation: {
        riseOnMount: manifest.animation?.riseOnMount ?? true,
        ambientMotion: manifest.animation?.ambientMotion ?? true,
        speed: manifest.animation?.speed ?? 1,
        hasAnimation: manifest.animation?.hasAnimation,
        visibilityPolicy: manifest.animation?.visibilityPolicy ?? 'cull-when-offscreen',
        importance: manifest.animation?.importance ?? 'normal',
        boundingRadius: manifest.animation?.boundingRadius,
        offscreenUpdateInterval: manifest.animation?.offscreenUpdateInterval,
        durationSeconds: manifest.animation?.durationSeconds,
      },
      getGroundHeight: (x, z) => this.geography.getGroundHeightAt(x, z),
      camera: {
        acquire: (ownerId, onInterrupt) =>
          this.worldManager.getCameraBridge()?.acquire(ownerId, onInterrupt) ?? false,
        release: (ownerId, restorePose) =>
          this.worldManager.getCameraBridge()?.release(ownerId, restorePose),
        setPose: (ownerId, pose) =>
          this.worldManager.getCameraBridge()?.setPose(ownerId, pose) ?? false,
        getPose: () => this.worldManager.getCameraBridge()?.getPose() ?? null,
        isOwner: (ownerId) => this.worldManager.getCameraBridge()?.isOwner(ownerId) ?? false,
      },
      setAnimationActive: (playing: boolean) => {
        this.worldManager.setAnimationActive(manifest.id, playing);
      },
      reportError: (reason, stage = 'Runtime', err) => {
        this.errors.fromUnknown(err ?? new Error(reason), {
          elementId: manifest.id,
          filename: manifest.metadata?.filename,
          module: `Element:${manifest.type}`,
          stage,
          fallbackReason: reason,
        });
      },
    };
  }

  private rollback(elementId: string, instance: ElementInstance | null): void {
    try {
      this.worldManager.unmountRenderable(elementId);
    } catch (unmountErr) {
      this.errors.fromUnknown(unmountErr, {
        elementId,
        module: 'src/kernel/LifecycleManager.ts',
        stage: 'Cleanup',
        category: 'Cleanup error',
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
          category: 'Cleanup error',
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
