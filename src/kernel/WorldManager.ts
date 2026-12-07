import {
  ElementAnimationStatus,
  ElementCameraBridge,
  EnvironmentUpdateState,
  PlacementAssignment,
} from '../api/APIContract';
import { KernelElementRegistry, RegisteredElementRecord } from './ElementRegistry';
import { ErrorSystem } from './ErrorSystem';
import { SpatialGrid } from './SpatialGrid';

export interface SceneMountAdapter {
  mountObject: (
    elementId: string,
    renderable: unknown,
    placement: PlacementAssignment,
    animateRise: boolean
  ) => void;
  updateObjectPlacement?: (elementId: string, placement: PlacementAssignment) => void;
  unmountObject: (elementId: string) => void;
  setHighlighted?: (elementId: string | null) => void;
  isSphereInFrustum?: (x: number, y: number, z: number, radius: number) => boolean;
  cameraBridge?: ElementCameraBridge;
}

export interface AnimationUpdateStats {
  totalRegistered: number;
  animatedCount: number;
  envReactiveCount: number;
  alwaysActiveCount: number;
  excludedNonAnimatedCount: number;
  updatedLastTick: number;
  culledLastTick: number;
  throttledSkippedLastTick: number;
  pausedSkippedLastTick: number;
}

/**
 * WorldManager — Runtime Scene Integration & Smart Animation Scheduler
 * ---------------------------------------------------------------------------
 * Integrates validated element renderables via the opaque SceneMountAdapter
 * and manages smart animation updates:
 * - Excludes non-animated elements completely from animation loops.
 * - Skips paused/inactive animations with zero overhead.
 * - Uses 2D SpatialGrid + camera frustum sphere tests to cull/throttle
 *   off-screen and distant element animations while keeping 'always-active'
 *   elements (e.g., CinematicCamera) running continuously.
 * - Zero per-frame heap allocations inside updateAll().
 */
export class WorldManager {
  private adapter: SceneMountAdapter | null = null;
  private readonly spatialGrid = new SpatialGrid(140);
  private readonly animatedIds = new Set<string>();
  private readonly alwaysActiveIds = new Set<string>();
  private readonly envReactiveIds = new Set<string>();
  private readonly visibleAnimatedIds = new Set<string>();
  private readonly livePlayerManagedIds = new Set<string>();
  private readonly touchedVisibleIds = new Set<string>();
  private readonly scratchCandidates: string[] = [];
  private activeAnimationGroupId: string | null = null;
  private readonly scratchEnv: EnvironmentUpdateState = {
    isNight: false,
    nightFactor: 0,
    cameraDistance: 0,
  };

  private stats: AnimationUpdateStats = {
    totalRegistered: 0,
    animatedCount: 0,
    envReactiveCount: 0,
    alwaysActiveCount: 0,
    excludedNonAnimatedCount: 0,
    updatedLastTick: 0,
    culledLastTick: 0,
    throttledSkippedLastTick: 0,
    pausedSkippedLastTick: 0,
  };

  constructor(
    private readonly registry: KernelElementRegistry,
    private readonly errors: ErrorSystem
  ) {}

  public attachSceneAdapter(adapter: SceneMountAdapter): void {
    this.adapter = adapter;
    for (const rec of this.registry.values()) {
      if (rec.active && rec.stage === 'ACTIVE' && rec.renderableHandle) {
        this.adapter.mountObject(
          rec.manifest.id,
          rec.renderableHandle,
          rec.placement,
          false
        );
        this.syncRecordScheduling(rec);
      }
    }
  }

  public detachSceneAdapter(): void {
    this.adapter = null;
  }

  public getCameraBridge(): ElementCameraBridge | undefined {
    return this.adapter?.cameraBridge;
  }

  public mountRenderable(record: RegisteredElementRecord): void {
    this.syncRecordScheduling(record);
    if (!this.adapter) {
      return;
    }
    this.adapter.mountObject(
      record.manifest.id,
      record.renderableHandle,
      record.placement,
      Boolean(record.manifest.animation?.riseOnMount ?? true)
    );
  }

  public unmountRenderable(elementId: string): void {
    this.removeFromScheduling(elementId);
    this.adapter?.cameraBridge?.release(elementId);
    if (!this.adapter) return;
    this.adapter.unmountObject(elementId);
  }

  public updateElementPlacement(
    record: RegisteredElementRecord,
    placement: PlacementAssignment
  ): void {
    record.placement = {
      ...placement,
      position: { ...placement.position },
      footprint: { ...placement.footprint },
    };
    if (record.context) {
      (record.context as { placement: PlacementAssignment }).placement = record.placement;
    }
    this.syncRecordScheduling(record);
    this.adapter?.updateObjectPlacement?.(record.manifest.id, record.placement);
  }

  public syncRecordScheduling(record: RegisteredElementRecord): void {
    const id = record.manifest.id;
    this.removeFromScheduling(id);

    if (!record.active || (record.stage !== 'ACTIVE' && record.stage !== 'MOUNTED')) {
      return;
    }

    // Refresh bounding/policy state from optional live animation status hook
    const liveStatus = record.instance.getAnimationState?.();
    if (liveStatus) {
      record.anim.hasAnimation = liveStatus.hasAnimation;
      record.anim.playing = liveStatus.playing;
      if (liveStatus.policy) record.anim.visibilityPolicy = liveStatus.policy;
      if (liveStatus.importance) record.anim.importance = liveStatus.importance;
      if (typeof liveStatus.boundingRadius === 'number') {
        record.anim.boundingRadius = Math.max(1, liveStatus.boundingRadius);
      }
    }

    if (!record.instance.update) {
      record.anim.hasAnimation = false;
      record.anim.envReactiveOnly = false;
      return;
    }

    if (!record.anim.hasAnimation) {
      if (record.anim.envReactiveOnly) {
        this.envReactiveIds.add(id);
      }
      return;
    }

    this.animatedIds.add(id);
    if (record.anim.visibilityPolicy === 'always-active') {
      this.alwaysActiveIds.add(id);
    } else {
      this.spatialGrid.insert(
        id,
        record.placement.position.x,
        record.placement.position.z,
        record.anim.boundingRadius
      );
    }
  }

  public setAnimationActive(elementId: string, playing: boolean): void {
    const record = this.registry.get(elementId);
    if (!record) return;
    record.anim.playing = playing;
    if (playing) {
      record.anim.timeSinceLastUpdate = 0;
    }
  }

  public setLivePlayerManaged(elementId: string | null, managed: boolean): void {
    if (!managed) {
      if (elementId === null) {
        this.livePlayerManagedIds.clear();
      } else {
        this.livePlayerManagedIds.delete(elementId);
      }
      return;
    }
    this.livePlayerManagedIds.clear();
    if (elementId) {
      this.livePlayerManagedIds.add(elementId);
    }
  }

  public setActiveAnimationGroup(groupId: string | null): void {
    const normalized = groupId ? groupId.trim() : null;
    this.activeAnimationGroupId = normalized && normalized.length > 0 ? normalized : null;
  }

  public getActiveAnimationGroup(): string | null {
    return this.activeAnimationGroupId;
  }

  public setLivePlayerManagedGroup(groupId: string | null): void {
    this.livePlayerManagedIds.clear();
    const normalized = groupId ? groupId.trim() : null;
    this.activeAnimationGroupId = normalized && normalized.length > 0 ? normalized : null;
    if (!this.activeAnimationGroupId) return;

    for (const rec of this.registry.values()) {
      if (
        rec.active &&
        rec.stage === 'ACTIVE' &&
        rec.manifest.groupId === this.activeAnimationGroupId
      ) {
        this.livePlayerManagedIds.add(rec.manifest.id);
      }
    }
  }

  public evaluateElementAt(
    elementId: string,
    timeSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): boolean {
    const rec = this.registry.get(elementId);
    if (!rec || !rec.active || rec.stage !== 'ACTIVE') return false;

    const dist = cameraPos
      ? Math.hypot(rec.placement.position.x - cameraPos.x, rec.placement.position.z - cameraPos.z)
      : 0;

    this.scratchEnv.isNight = env.isNight;
    this.scratchEnv.nightFactor = env.nightFactor;
    this.scratchEnv.cameraDistance = dist;
    rec.anim.lastNightFactor = env.nightFactor;

    try {
      if (typeof rec.instance.evaluateAt === 'function') {
        rec.instance.evaluateAt(timeSeconds, this.scratchEnv);
        return true;
      }
      if (typeof rec.instance.update === 'function') {
        rec.instance.update(1 / 60, timeSeconds, this.scratchEnv);
        return true;
      }
      return false;
    } catch (err) {
      this.errors.fromUnknown(err, {
        elementId: rec.manifest.id,
        filename: rec.manifest.metadata?.filename,
        module: `Element:${rec.manifest.type}`,
        stage: 'Update',
        category: 'Update error',
        severity: 'warning',
        fallbackReason: 'Live Player element evaluation threw an exception; isolated.',
      });
      return false;
    }
  }

  public evaluateGroupAt(
    groupId: string,
    timeSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): number {
    const normalized = groupId.trim();
    if (!normalized) return 0;

    let count = 0;
    for (const rec of this.registry.values()) {
      if (!rec.active || rec.stage !== 'ACTIVE') continue;
      if (rec.manifest.groupId !== normalized) continue;

      const dist = cameraPos
        ? Math.hypot(rec.placement.position.x - cameraPos.x, rec.placement.position.z - cameraPos.z)
        : 0;

      this.scratchEnv.isNight = env.isNight;
      this.scratchEnv.nightFactor = env.nightFactor;
      this.scratchEnv.cameraDistance = dist;
      rec.anim.lastNightFactor = env.nightFactor;

      try {
        if (typeof rec.instance.evaluateAt === 'function') {
          rec.instance.evaluateAt(timeSeconds, this.scratchEnv);
          count += 1;
        } else if (typeof rec.instance.update === 'function') {
          rec.instance.update(1 / 60, timeSeconds, this.scratchEnv);
          count += 1;
        }
      } catch (err) {
        this.errors.fromUnknown(err, {
          elementId: rec.manifest.id,
          filename: rec.manifest.metadata?.filename,
          module: `Element:${rec.manifest.type}`,
          stage: 'Update',
          category: 'Update error',
          severity: 'warning',
          fallbackReason: `Group "${normalized}" element evaluation threw an exception; isolated.`,
        });
      }
    }
    return count;
  }

  private removeFromScheduling(elementId: string): void {
    this.spatialGrid.remove(elementId);
    this.animatedIds.delete(elementId);
    this.alwaysActiveIds.delete(elementId);
    this.envReactiveIds.delete(elementId);
    this.visibleAnimatedIds.delete(elementId);
    this.livePlayerManagedIds.delete(elementId);
  }

  public setHighlighted(elementId: string | null): void {
    this.adapter?.setHighlighted?.(elementId);
  }

  public getAnimationStats(): AnimationUpdateStats {
    const totalRegistered = this.registry.count();
    const animatedCount = this.animatedIds.size;
    const envReactiveCount = this.envReactiveIds.size;
    return {
      ...this.stats,
      totalRegistered,
      animatedCount,
      envReactiveCount,
      alwaysActiveCount: this.alwaysActiveIds.size,
      excludedNonAnimatedCount: Math.max(0, totalRegistered - animatedCount),
    };
  }

  public updateAll(
    deltaSeconds: number,
    elapsedSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): void {
    const clampedDelta = Math.min(Math.max(deltaSeconds, 0), 0.1);
    const hasFrustumCheck = Boolean(cameraPos && this.adapter?.isSphereInFrustum);

    let updatedCount = 0;
    let culledCount = 0;
    let throttledSkipped = 0;
    let pausedSkipped = 0;

    this.touchedVisibleIds.clear();

    // 1. Always-active animations (never culled or spatially dropped, e.g., CinematicCamera)
    for (const id of this.alwaysActiveIds) {
      if (this.livePlayerManagedIds.has(id)) continue;
      const rec = this.registry.get(id);
      if (!rec || !rec.active || rec.stage !== 'ACTIVE' || !rec.instance.update) continue;

      if (this.activeAnimationGroupId !== null && rec.manifest.groupId !== this.activeAnimationGroupId) {
        pausedSkipped += 1;
        continue;
      }

      if (!this.isRecordPlaying(rec)) {
        pausedSkipped += 1;
        continue;
      }

      const dist = cameraPos
        ? Math.hypot(rec.placement.position.x - cameraPos.x, rec.placement.position.z - cameraPos.z)
        : 0;

      if (!rec.anim.isVisible) {
        rec.anim.isVisible = true;
        this.invokeVisibilityChange(rec, true);
      }
      this.visibleAnimatedIds.add(id);
      this.touchedVisibleIds.add(id);

      this.invokeElementUpdate(rec, clampedDelta, elapsedSeconds, env, dist);
      updatedCount += 1;
    }

    // 2. Spatially queried / frustum-culled animated elements
    if (cameraPos) {
      const maxUpdateDist = Math.max(720, Math.abs(cameraPos.y) * 2.4 + 480);
      this.spatialGrid.queryRadius(cameraPos.x, cameraPos.z, maxUpdateDist, this.scratchCandidates);

      let spatialProcessed = 0;
      for (let i = 0; i < this.scratchCandidates.length; i++) {
        const id = this.scratchCandidates[i];
        if (this.livePlayerManagedIds.has(id)) {
          spatialProcessed += 1;
          continue;
        }
        const rec = this.registry.get(id);
        if (!rec || !rec.active || rec.stage !== 'ACTIVE' || !rec.instance.update) continue;
        spatialProcessed += 1;

        if (this.activeAnimationGroupId !== null && rec.manifest.groupId !== this.activeAnimationGroupId) {
          pausedSkipped += 1;
          continue;
        }

        if (!this.isRecordPlaying(rec)) {
          pausedSkipped += 1;
          continue;
        }

        const pos = rec.placement.position;
        const dist = Math.hypot(pos.x - cameraPos.x, pos.z - cameraPos.z);

        const inRadius = dist <= maxUpdateDist;
        const inFrustum =
          inRadius &&
          (hasFrustumCheck
            ? this.adapter!.isSphereInFrustum!(pos.x, pos.y + 1.5, pos.z, rec.anim.boundingRadius)
            : true);

        if (inFrustum !== rec.anim.isVisible) {
          rec.anim.isVisible = inFrustum;
          if (inFrustum) {
            // Reset accumulated throttle timer on re-entry so resume has zero sudden jump
            rec.anim.timeSinceLastUpdate = 0;
            this.visibleAnimatedIds.add(id);
          } else {
            this.visibleAnimatedIds.delete(id);
          }
          this.invokeVisibilityChange(rec, inFrustum);
        }

        if (inFrustum) {
          this.visibleAnimatedIds.add(id);
          this.touchedVisibleIds.add(id);

          // Distant-but-visible LOD throttling (low/normal importance beyond 460m)
          const farThreshold = rec.anim.importance === 'high' ? 680 : 460;
          if (dist > farThreshold && rec.anim.importance !== 'critical') {
            rec.anim.timeSinceLastUpdate += clampedDelta;
            if (rec.anim.timeSinceLastUpdate < 0.16 && Math.abs(env.nightFactor - rec.anim.lastNightFactor) <= 0.01) {
              throttledSkipped += 1;
              continue;
            }
            const stepDt = Math.min(rec.anim.timeSinceLastUpdate || clampedDelta, 0.1);
            rec.anim.timeSinceLastUpdate = 0;
            this.invokeElementUpdate(rec, stepDt, elapsedSeconds, env, dist);
            updatedCount += 1;
          } else {
            rec.anim.timeSinceLastUpdate = 0;
            this.invokeElementUpdate(rec, clampedDelta, elapsedSeconds, env, dist);
            updatedCount += 1;
          }
        } else if (rec.anim.visibilityPolicy === 'throttle-offscreen') {
          rec.anim.timeSinceLastUpdate += clampedDelta;
          const nightChanged = Math.abs(env.nightFactor - rec.anim.lastNightFactor) > 0.01;
          if (rec.anim.timeSinceLastUpdate < rec.anim.offscreenUpdateInterval && !nightChanged) {
            throttledSkipped += 1;
            continue;
          }
          const stepDt = Math.min(rec.anim.timeSinceLastUpdate || clampedDelta, 0.1);
          rec.anim.timeSinceLastUpdate = 0;
          this.invokeElementUpdate(rec, stepDt, elapsedSeconds, env, dist);
          updatedCount += 1;
        } else {
          // 'cull-when-offscreen'
          culledCount += 1;
        }
      }

      // Elements outside spatial query radius are culled; notify visibility false if previously visible
      const nonAlwaysCount = this.animatedIds.size - this.alwaysActiveIds.size;
      const outsideSpatialCount = Math.max(0, nonAlwaysCount - spatialProcessed);
      culledCount += outsideSpatialCount;

      for (const prevId of this.visibleAnimatedIds) {
        if (!this.touchedVisibleIds.has(prevId)) {
          const prevRec = this.registry.get(prevId);
          if (prevRec && prevRec.anim.isVisible) {
            prevRec.anim.isVisible = false;
            this.invokeVisibilityChange(prevRec, false);
          }
          this.visibleAnimatedIds.delete(prevId);
        }
      }
    } else {
      // Headless unit test / camera-less tick: update active non-paused animated elements
      for (const id of this.animatedIds) {
        if (this.alwaysActiveIds.has(id)) continue;
        const rec = this.registry.get(id);
        if (!rec || !rec.active || rec.stage !== 'ACTIVE' || !rec.instance.update) continue;

        if (this.activeAnimationGroupId !== null && rec.manifest.groupId !== this.activeAnimationGroupId) {
          pausedSkipped += 1;
          continue;
        }

        if (!this.isRecordPlaying(rec)) {
          pausedSkipped += 1;
          continue;
        }
        this.invokeElementUpdate(rec, clampedDelta, elapsedSeconds, env, 0);
        updatedCount += 1;
      }
    }

    // 3. Environment-reactive-only static elements (e.g., houses, static bridges):
    //    Skip completely unless nightFactor changed noticeably!
    for (const id of this.envReactiveIds) {
      const rec = this.registry.get(id);
      if (!rec || !rec.active || rec.stage !== 'ACTIVE' || !rec.instance.update) continue;
      if (this.activeAnimationGroupId !== null && rec.manifest.groupId !== this.activeAnimationGroupId) {
        continue;
      }
      if (Math.abs(env.nightFactor - rec.anim.lastNightFactor) > 0.002) {
        this.invokeElementUpdate(rec, 0, elapsedSeconds, env, 0);
        updatedCount += 1;
      }
    }

    this.stats.updatedLastTick = updatedCount;
    this.stats.culledLastTick = culledCount;
    this.stats.throttledSkippedLastTick = throttledSkipped;
    this.stats.pausedSkippedLastTick = pausedSkipped;
  }

  private isRecordPlaying(rec: RegisteredElementRecord): boolean {
    if (!rec.anim.playing) return false;
    const live = rec.instance.getAnimationState?.();
    if (live && !live.playing) {
      rec.anim.playing = false;
      return false;
    }
    return true;
  }

  public getElementAnimationStatus(elementId: string): ElementAnimationStatus | null {
    const rec = this.registry.get(elementId);
    if (!rec || !rec.active || rec.stage !== 'ACTIVE') return null;
    const live = rec.instance.getAnimationState?.();
    if (live) return live;
    return {
      hasAnimation: rec.anim.hasAnimation,
      playing: rec.anim.playing,
      policy: rec.anim.visibilityPolicy,
      importance: rec.anim.importance,
      boundingRadius: rec.anim.boundingRadius,
      durationSeconds: rec.manifest.animation?.durationSeconds,
    };
  }

  private invokeVisibilityChange(rec: RegisteredElementRecord, visible: boolean): void {
    if (!rec.instance.onVisibilityChange) return;
    try {
      rec.instance.onVisibilityChange(visible);
    } catch (err) {
      this.errors.fromUnknown(err, {
        elementId: rec.manifest.id,
        filename: rec.manifest.metadata?.filename,
        module: `Element:${rec.manifest.type}`,
        stage: 'Update',
        category: 'Update error',
        severity: 'warning',
        fallbackReason: 'Element onVisibilityChange hook threw an exception; isolated.',
      });
    }
  }

  private invokeElementUpdate(
    rec: RegisteredElementRecord,
    deltaSeconds: number,
    elapsedSeconds: number,
    env: EnvironmentUpdateState,
    cameraDistance: number
  ): void {
    this.scratchEnv.isNight = env.isNight;
    this.scratchEnv.nightFactor = env.nightFactor;
    this.scratchEnv.cameraDistance = cameraDistance;
    rec.anim.lastNightFactor = env.nightFactor;

    try {
      rec.instance.update?.(deltaSeconds, elapsedSeconds, this.scratchEnv);
    } catch (err) {
      this.errors.fromUnknown(err, {
        elementId: rec.manifest.id,
        filename: rec.manifest.metadata?.filename,
        module: `Element:${rec.manifest.type}`,
        stage: 'Update',
        category: 'Update error',
        severity: 'warning',
        fallbackReason: 'Element update loop threw an exception; update isolated.',
      });
    }
  }
}
