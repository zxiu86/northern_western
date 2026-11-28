import { EnvironmentUpdateState, PlacementAssignment } from '../api/APIContract';
import { KernelElementRegistry, RegisteredElementRecord } from './ElementRegistry';
import { ErrorSystem } from './ErrorSystem';

export interface SceneMountAdapter {
  mountObject: (
    elementId: string,
    renderable: unknown,
    placement: PlacementAssignment,
    animateRise: boolean
  ) => void;
  unmountObject: (elementId: string) => void;
  setHighlighted?: (elementId: string | null) => void;
}

/**
 * WorldManager — Runtime Scene Integration & Distance-Aware Update Loop
 * ---------------------------------------------------------------------------
 * Integrates validated element renderables via the opaque SceneMountAdapter.
 * Contains zero Three.js imports and zero knowledge of individual element types.
 */
export class WorldManager {
  private adapter: SceneMountAdapter | null = null;

  constructor(
    private readonly registry: KernelElementRegistry,
    private readonly errors: ErrorSystem
  ) {}

  public attachSceneAdapter(adapter: SceneMountAdapter): void {
    this.adapter = adapter;
    // Mount any elements that were accepted prior to renderer attachment (e.g. early hydration)
    for (const rec of this.registry.values()) {
      if (rec.active && rec.renderableHandle) {
        this.adapter.mountObject(
          rec.manifest.id,
          rec.renderableHandle,
          rec.placement,
          Boolean(rec.manifest.animation?.riseOnMount ?? true)
        );
      }
    }
  }

  public detachSceneAdapter(): void {
    this.adapter = null;
  }

  public mountRenderable(record: RegisteredElementRecord): void {
    if (!this.adapter) {
      // Headless / pre-mount mode: element stays registered and mounts once adapter attaches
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
    if (!this.adapter) return;
    this.adapter.unmountObject(elementId);
  }

  public setHighlighted(elementId: string | null): void {
    this.adapter?.setHighlighted?.(elementId);
  }

  public updateAll(
    deltaSeconds: number,
    elapsedSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): void {
    const clampedDelta = Math.min(deltaSeconds, 0.1);
    for (const rec of this.registry.values()) {
      if (!rec.active || !rec.instance.update) continue;

      // Distance-based optimization for large worlds: skip distant ambient updates when far away
      let dist = 0;
      if (cameraPos) {
        const dx = rec.placement.position.x - cameraPos.x;
        const dz = rec.placement.position.z - cameraPos.z;
        dist = Math.hypot(dx, dz);
        if (dist > 155) {
          continue;
        }
      }

      try {
        rec.stage = 'UPDATE';
        rec.instance.update(clampedDelta, elapsedSeconds, {
          ...env,
          cameraDistance: dist,
        });
        rec.stage = 'ACTIVE';
      } catch (err) {
        this.errors.fromUnknown(err, {
          elementId: rec.manifest.id,
          module: `Element:${rec.manifest.type}`,
          stage: 'Update',
          severity: 'warning',
          fallbackReason: 'Element update loop threw an exception; update isolated.',
        });
      }
    }
  }
}
