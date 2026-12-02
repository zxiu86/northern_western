import {
  AnimationImportance,
  AnimationVisibilityPolicy,
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementSettings,
  ElementSummary,
  LifecycleStage,
  PlacementAssignment,
} from '../api/APIContract';

export interface AnimationScheduleState {
  hasAnimation: boolean;
  envReactiveOnly: boolean;
  playing: boolean;
  visibilityPolicy: AnimationVisibilityPolicy;
  importance: AnimationImportance;
  boundingRadius: number;
  offscreenUpdateInterval: number;
  isVisible: boolean;
  timeSinceLastUpdate: number;
  lastNightFactor: number;
}

export interface RegisteredElementRecord {
  manifest: ElementManifest;
  variant: string;
  stage: LifecycleStage;
  active: boolean;
  placement: PlacementAssignment;
  settings: ElementSettings;
  context: ElementContext;
  instance: ElementInstance;
  renderableHandle: unknown;
  meshCount: number;
  triangleEstimate: number;
  createdAt: string;
  anim: AnimationScheduleState;
}

/**
 * ElementRegistry (Kernel)
 * ---------------------------------------------------------------------------
 * Authoritative registry of validated, mounted, and active world elements.
 * Enforces unique IDs and duplicate prevention.
 */
export class KernelElementRegistry {
  private readonly records = new Map<string, RegisteredElementRecord>();

  public has(id: string): boolean {
    return this.records.has(id);
  }

  public get(id: string): RegisteredElementRecord | undefined {
    return this.records.get(id);
  }

  public set(id: string, record: RegisteredElementRecord): void {
    this.records.set(id, record);
  }

  public delete(id: string): boolean {
    return this.records.delete(id);
  }

  public values(): IterableIterator<RegisteredElementRecord> {
    return this.records.values();
  }

  public count(): number {
    return this.records.size;
  }

  public toSummary(record: RegisteredElementRecord): ElementSummary {
    return {
      id: record.manifest.id,
      type: record.manifest.type,
      name: record.manifest.name,
      variant: record.variant,
      groupId: record.manifest.groupId,
      groupName: record.manifest.groupName,
      region: record.placement.region,
      neighborhood: record.placement.neighborhood,
      stage: record.stage,
      active: record.active,
      placement: { ...record.placement, position: { ...record.placement.position } },
      settings: { ...record.settings },
      metadata: { ...(record.manifest.metadata ?? {}) },
      animation: {
        ...record.context.animation,
        hasAnimation: record.anim.hasAnimation,
        visibilityPolicy: record.anim.visibilityPolicy,
        importance: record.anim.importance,
        boundingRadius: record.anim.boundingRadius,
        offscreenUpdateInterval: record.anim.offscreenUpdateInterval,
      },
      interaction: { ...(record.manifest.interaction ?? { selectable: true }) },
      meshCount: record.meshCount,
      triangleEstimate: record.triangleEstimate,
      createdAt: record.createdAt,
    };
  }

  public listSummaries(): ElementSummary[] {
    const list: ElementSummary[] = [];
    for (const rec of this.records.values()) {
      list.push(this.toSummary(rec));
    }
    return list;
  }
}
