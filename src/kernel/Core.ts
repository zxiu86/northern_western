import {
  APIResponse,
  ClusterSearchRequest,
  ClusterSearchResult,
  CoreReceiver,
  DistrictId,
  ElementAnimationStatus,
  ElementGroupSummary,
  ElementManifest,
  ElementSettings,
  ElementSummary,
  EnvironmentUpdateState,
  ErrorCategory,
  FootprintSize,
  GeographySnapshot,
  RegionId,
  RelocateElementInput,
  RelocateGroupResult,
  SpaceCheckRequest,
  SpaceInspectionReport,
  SubmissionReceipt,
  ValidLocationCandidate,
  WORLD_API_VERSION,
  WorldChangeListener,
  WorldErrorRecord,
  WorldSnapshot,
} from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import { findStrictDistrictAtPoint } from '../world/DistrictDefinitions';
import { KernelElementRegistry } from './ElementRegistry';
import { ErrorSystem } from './ErrorSystem';
import { Geography } from './Geography';
import { LifecycleManager } from './LifecycleManager';
import { PlacementManager } from './PlacementManager';
import { AnimationUpdateStats, SceneMountAdapter, WorldManager } from './WorldManager';

/**
 * Core — Locked World Kernel Authority
 * ---------------------------------------------------------------------------
 * The permanent central authority for geography, placement rules, lifecycle,
 * validation, element management, and error isolation.
 *
 * ARCHITECTURAL INVARIANT:
 * - Core NEVER imports individual elements (cafe, house, tree, shop, etc.).
 * - Core NEVER imports Assist.
 * - Core receives elements exclusively through WorldAPI.
 */
export class WorldCore implements CoreReceiver {
  public readonly geography = new Geography();
  public readonly errors = new ErrorSystem();
  public readonly registry = new KernelElementRegistry();
  public readonly placement = new PlacementManager(this.geography);
  public readonly worldManager = new WorldManager(this.registry, this.errors);
  public readonly lifecycle = new LifecycleManager(
    this.geography,
    this.placement,
    this.registry,
    this.worldManager,
    this.errors
  );

  private readonly listeners = new Set<WorldChangeListener>();

  public bindToAPI(): void {
    if (!WorldAPI.isBound()) {
      WorldAPI.bindCore(this);
    }
  }

  public attachSceneAdapter(adapter: SceneMountAdapter): void {
    this.worldManager.attachSceneAdapter(adapter);
  }

  public detachSceneAdapter(): void {
    this.worldManager.detachSceneAdapter();
  }

  public ingestSubmission(manifest: ElementManifest): APIResponse<SubmissionReceipt> {
    const result = this.lifecycle.integrate(manifest);
    this.notifyListeners();

    if (!result.ok) {
      return {
        apiVersion: WORLD_API_VERSION,
        ok: false,
        data: result.receipt,
        error: result.error,
      };
    }

    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: result.receipt,
    };
  }

  public replaceElement(manifest: ElementManifest): APIResponse<SubmissionReceipt> {
    const result = this.lifecycle.replace(manifest);
    this.notifyListeners();

    if (!result.ok) {
      return {
        apiVersion: WORLD_API_VERSION,
        ok: false,
        data: result.receipt,
        error: result.error,
      };
    }

    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: result.receipt,
    };
  }

  public disableElement(elementId: string): APIResponse<ElementSummary> {
    const result = this.lifecycle.disable(elementId);
    this.notifyListeners();

    const record = this.registry.get(elementId);
    if (!result.ok || !record) {
      return {
        apiVersion: WORLD_API_VERSION,
        ok: false,
        error: result.error,
      };
    }

    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: this.registry.toSummary(record),
    };
  }

  public enableElement(elementId: string): APIResponse<ElementSummary> {
    const result = this.lifecycle.enable(elementId);
    this.notifyListeners();

    const record = this.registry.get(elementId);
    if (!result.ok || !record) {
      return {
        apiVersion: WORLD_API_VERSION,
        ok: false,
        error: result.error,
      };
    }

    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: this.registry.toSummary(record),
    };
  }

  public removeElement(elementId: string): APIResponse<{ removedId: string }> {
    const result = this.lifecycle.remove(elementId);
    this.notifyListeners();

    if (!result.ok) {
      return {
        apiVersion: WORLD_API_VERSION,
        ok: false,
        error: result.error,
      };
    }

    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: { removedId: elementId },
    };
  }

  public updateElementSettings(
    elementId: string,
    patch: Partial<ElementSettings>
  ): APIResponse<ElementSummary> {
    const record = this.registry.get(elementId);
    if (!record) {
      const error = this.errors.record({
        elementId,
        module: 'src/kernel/Core.ts',
        stage: 'Update',
        category: 'Update error',
        reason: `Cannot update "${elementId}": element not found in Core registry.`,
      });
      this.notifyListeners();
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }

    if (!record.active) {
      const error = this.errors.record({
        elementId,
        filename: record.manifest.metadata?.filename,
        module: 'src/kernel/Core.ts',
        stage: 'Update',
        category: 'Update error',
        reason: `Cannot update "${elementId}": element is currently disabled.`,
        severity: 'warning',
      });
      this.notifyListeners();
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }

    Object.assign(record.settings, patch);
    record.instance.onInteract?.('settings-updated');
    this.worldManager.syncRecordScheduling(record);
    this.notifyListeners();
    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: this.registry.toSummary(record),
    };
  }

  public relocateElements(updates: RelocateElementInput[]): APIResponse<RelocateGroupResult> {
    if (!Array.isArray(updates) || updates.length === 0) {
      return {
        apiVersion: WORLD_API_VERSION,
        ok: true,
        data: { updatedCount: 0, elements: [] },
      };
    }

    for (const u of updates) {
      const rec = this.registry.get(u.elementId);
      if (!rec) {
        const error = this.errors.record({
          elementId: u.elementId,
          module: 'src/kernel/Core.ts',
          stage: 'Placement',
          category: 'Placement error',
          reason: `Cannot relocate "${u.elementId}": element not found in Core registry.`,
        });
        return { apiVersion: WORLD_API_VERSION, ok: false, error };
      }
      if (!rec.active) {
        const error = this.errors.record({
          elementId: u.elementId,
          filename: rec.manifest.metadata?.filename,
          module: 'src/kernel/Core.ts',
          stage: 'Placement',
          category: 'Placement error',
          reason: `Cannot relocate "${u.elementId}": element is currently disabled.`,
        });
        return { apiVersion: WORLD_API_VERSION, ok: false, error };
      }
    }

    const res = this.placement.relocatePlacements(updates);
    if (!res.ok || !res.placements) {
      const error = this.errors.record({
        elementId: updates[0]?.elementId,
        module: 'src/kernel/PlacementManager.ts',
        stage: 'Placement',
        category: 'Placement error',
        reason: res.reason || 'Relocation rejected by Core spatial rules.',
      });
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }

    const updatedSummaries: ElementSummary[] = [];
    for (const u of updates) {
      const rec = this.registry.get(u.elementId)!;
      const nextPlacement = res.placements.get(u.elementId)!;
      rec.manifest.requestedCoordinates = {
        x: nextPlacement.position.x,
        z: nextPlacement.position.z,
      };
      rec.manifest.infrastructureSlot = nextPlacement.slotId;
      rec.manifest.districtId = nextPlacement.districtId;
      rec.settings.rotationY = nextPlacement.rotationY;
      this.worldManager.updateElementPlacement(rec, nextPlacement);
      rec.instance.onInteract?.('settings-updated');
      updatedSummaries.push(this.registry.toSummary(rec));
    }

    this.notifyListeners();
    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: {
        updatedCount: updatedSummaries.length,
        elements: updatedSummaries,
      },
    };
  }

  public interactElement(elementId: string, action: string): APIResponse<ElementSummary> {
    const record = this.registry.get(elementId);
    if (!record) {
      const error = this.errors.record({
        elementId,
        module: 'src/kernel/Core.ts',
        stage: 'Runtime',
        category: 'Runtime error',
        reason: `Cannot interact with "${elementId}": element not found in Core registry.`,
        severity: 'warning',
      });
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }

    if (!record.active || record.stage !== 'ACTIVE') {
      const error = this.errors.record({
        elementId,
        filename: record.manifest.metadata?.filename,
        module: 'src/kernel/Core.ts',
        stage: 'Runtime',
        category: 'Runtime error',
        reason: `Cannot interact with "${elementId}": element is currently ${record.stage}.`,
        severity: 'warning',
      });
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }

    try {
      record.instance.onInteract?.(action);
      this.worldManager.syncRecordScheduling(record);
      this.notifyListeners();
      return {
        apiVersion: WORLD_API_VERSION,
        ok: true,
        data: this.registry.toSummary(record),
      };
    } catch (err) {
      const error = this.errors.fromUnknown(err, {
        elementId,
        filename: record.manifest.metadata?.filename,
        module: `Element:${record.manifest.type}`,
        stage: 'Runtime',
        category: 'Runtime error',
        fallbackReason: `Element interaction "${action}" failed.`,
      });
      this.notifyListeners();
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }
  }

  public getElementStatus(elementId: string): APIResponse<ElementSummary> {
    const record = this.registry.get(elementId);
    if (!record) {
      const error = this.errors.record({
        elementId,
        module: 'src/kernel/Core.ts',
        stage: 'API',
        category: 'API submission error',
        reason: `Element "${elementId}" is not registered.`,
        severity: 'warning',
      });
      return { apiVersion: WORLD_API_VERSION, ok: false, error };
    }
    return {
      apiVersion: WORLD_API_VERSION,
      ok: true,
      data: this.registry.toSummary(record),
    };
  }

  public listElements(): ElementSummary[] {
    return this.registry.listSummaries();
  }

  public getManifest(elementId: string): ElementManifest | undefined {
    const rec = this.registry.get(elementId);
    return rec ? { ...rec.manifest } : undefined;
  }

  public listManifests(): ElementManifest[] {
    const manifests: ElementManifest[] = [];
    for (const rec of this.registry.values()) {
      manifests.push({ ...rec.manifest });
    }
    return manifests;
  }

  public getGeography(): GeographySnapshot {
    return this.geography.getSnapshot(this.placement.getOccupancyCount());
  }

  public inspectSpace(request: SpaceCheckRequest): SpaceInspectionReport {
    return this.placement.inspectSpace(request);
  }

  public findValidLocations(
    footprint?: FootprintSize,
    limit?: number,
    region?: RegionId,
    districtId?: DistrictId
  ): ValidLocationCandidate[] {
    return this.placement.findValidLocations(footprint, limit, region, districtId);
  }

  public findClusterLocations(request: ClusterSearchRequest): ClusterSearchResult {
    return this.placement.findClusterLocations(request);
  }

  public listGroups(): ElementGroupSummary[] {
    const grouped = new Map<string, ElementSummary[]>();
    for (const summary of this.registry.listSummaries()) {
      const groupId = summary.groupId?.trim();
      if (!groupId) continue;
      const list = grouped.get(groupId) ?? [];
      list.push(summary);
      grouped.set(groupId, list);
    }

    const result: ElementGroupSummary[] = [];
    for (const [groupId, items] of grouped.entries()) {
      const regions = Array.from(new Set(items.map((item) => item.region))) as RegionId[];
      const districtSet = new Set<DistrictId>();
      for (const item of items) {
        const dId =
          item.placement.districtId ??
          findStrictDistrictAtPoint(item.placement.position.x, item.placement.position.z)?.id;
        if (dId) districtSet.add(dId);
      }

      let sumX = 0;
      let sumY = 0;
      let sumZ = 0;
      let activeCount = 0;
      let animatedCount = 0;
      let maxDuration = 2.0;

      for (const item of items) {
        sumX += item.placement.position.x;
        sumY += item.placement.position.y;
        sumZ += item.placement.position.z;
        if (item.active) activeCount += 1;
        if (item.animation?.hasAnimation) animatedCount += 1;
        if (typeof item.animation?.durationSeconds === 'number') {
          maxDuration = Math.max(maxDuration, item.animation.durationSeconds);
        }
      }

      const cx = sumX / items.length;
      const cy = sumY / items.length;
      const cz = sumZ / items.length;
      let maxDist = 14;
      for (const item of items) {
        const radiusPad = Math.max(item.placement.footprint.width, item.placement.footprint.depth) * 0.5;
        const d = Math.hypot(item.placement.position.x - cx, item.placement.position.z - cz) + radiusPad;
        if (d > maxDist) maxDist = d;
      }

      result.push({
        groupId,
        groupName: items.find((i) => i.groupName)?.groupName || groupId,
        elementIds: items.map((i) => i.id),
        activeCount,
        animatedCount,
        regions,
        districtIds: Array.from(districtSet),
        centroid: {
          x: Number(cx.toFixed(2)),
          y: Number(cy.toFixed(2)),
          z: Number(cz.toFixed(2)),
        },
        boundingRadius: Number(maxDist.toFixed(2)),
        durationSeconds: Number(maxDuration.toFixed(2)),
      });
    }

    return result;
  }

  public getGroupElements(groupId: string): ElementSummary[] {
    const normalized = groupId.trim();
    if (!normalized) return [];
    return this.registry.listSummaries().filter((el) => el.groupId === normalized);
  }

  public getErrors(): WorldErrorRecord[] {
    return this.errors.list();
  }

  public clearErrors(): void {
    this.errors.clear();
    this.notifyListeners();
  }

  public recordExternalError(
    error: Omit<WorldErrorRecord, 'id' | 'timestamp' | 'category'> & { category?: ErrorCategory }
  ): WorldErrorRecord {
    const entry = this.errors.record(error);
    this.notifyListeners();
    return entry;
  }

  public getSnapshot(): WorldSnapshot {
    const elements = this.registry.listSummaries();
    let totalActive = 0;
    let totalDisabled = 0;
    let northCount = 0;
    let southCount = 0;
    let realHouseCount = 0;
    const realHouseByDistrict: Partial<Record<DistrictId, number>> = {};
    let totalTriangles = 0;
    let totalMeshes = 0;

    for (const el of elements) {
      if (el.active) {
        totalActive += 1;
        if (el.region === 'north') northCount += 1;
        else southCount += 1;
        totalTriangles += el.triangleEstimate;
        totalMeshes += el.meshCount;

        // Strictly exclude animation props (e.g. river-city-film's 10 story houses) & non-house infra
        const isRealHouseType = el.type === 'house' || el.type === 'modern-villa';
        const isAnimationProp = Boolean(el.metadata?.isAnimationProp);
        if (isRealHouseType && !isAnimationProp) {
          realHouseCount += 1;
          const distId =
            el.placement.districtId ??
            findStrictDistrictAtPoint(el.placement.position.x, el.placement.position.z)?.id;
          if (distId) {
            realHouseByDistrict[distId] = (realHouseByDistrict[distId] ?? 0) + 1;
          }
        }
      } else {
        totalDisabled += 1;
      }
    }

    return {
      apiVersion: WORLD_API_VERSION,
      elements,
      geography: this.getGeography(),
      errors: this.errors.list(),
      stats: {
        totalActive,
        totalDisabled,
        northCount,
        southCount,
        realHouseCount,
        realHouseByDistrict,
        totalTriangles,
        totalMeshes,
      },
    };
  }

  public subscribe(listener: WorldChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getAnimationStats(): AnimationUpdateStats {
    return this.worldManager.getAnimationStats();
  }

  public tick(
    deltaSeconds: number,
    elapsedSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): void {
    this.worldManager.updateAll(deltaSeconds, elapsedSeconds, env, cameraPos);
  }

  public setLivePlayerManaged(elementId: string | null, managed: boolean): void {
    this.worldManager.setLivePlayerManaged(elementId, managed);
  }

  public setActiveAnimationGroup(groupId: string | null): void {
    this.worldManager.setActiveAnimationGroup(groupId);
  }

  public getActiveAnimationGroup(): string | null {
    return this.worldManager.getActiveAnimationGroup();
  }

  public setLivePlayerManagedGroup(groupId: string | null): void {
    this.worldManager.setLivePlayerManagedGroup(groupId);
  }

  public evaluateElementAt(
    elementId: string,
    timeSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): boolean {
    return this.worldManager.evaluateElementAt(elementId, timeSeconds, env, cameraPos);
  }

  public evaluateGroupAt(
    groupId: string,
    timeSeconds: number,
    env: EnvironmentUpdateState,
    cameraPos?: { x: number; y: number; z: number }
  ): number {
    return this.worldManager.evaluateGroupAt(groupId, timeSeconds, env, cameraPos);
  }

  public getElementAnimationStatus(elementId: string): ElementAnimationStatus | null {
    return this.worldManager.getElementAnimationStatus(elementId);
  }

  private notifyListeners(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        this.errors.fromUnknown(err, {
          module: 'src/kernel/Core.ts',
          stage: 'Runtime',
          category: 'Runtime error',
          severity: 'warning',
          fallbackReason: 'Snapshot subscriber threw an error.',
        });
      }
    }
  }
}

export const Core = new WorldCore();
Core.bindToAPI();
