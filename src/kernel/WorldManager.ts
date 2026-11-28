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
    for (const rec of this.registry.values()) {
      if (rec.active && rec.stage === 'ACTIVE' && rec.renderableHandle) {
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
      if (!rec.active || rec.stage !== 'ACTIVE' || !rec.instance.update) continue;

      let dist = 0;
      if (cameraPos) {
        const dx = rec.placement.position.x - cameraPos.x;
        const dz = rec.placement.position.z - cameraPos.z;
        dist = Math.hypot(dx, dz);
        const maxUpdateDist = Math.max(600, Math.abs(cameraPos.y) * 2.5 + 500);
        if (dist > maxUpdateDist) {
          continue;
        }
      }

      try {
        rec.instance.update(clampedDelta, elapsedSeconds, {
          ...env,
          cameraDistance: dist,
        });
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
}
