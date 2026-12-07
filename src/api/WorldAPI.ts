import {
  APIResponse,
  ClusterSearchRequest,
  ClusterSearchResult,
  CoreReceiver,
  DistrictId,
  ElementGroupSummary,
  ElementManifest,
  ElementSettings,
  ElementSummary,
  ErrorCategory,
  ErrorStage,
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
} from './APIContract';

/**
 * WorldAPI — Permanent Engine-Agnostic Delivery Contract
 * ---------------------------------------------------------------------------
 * All elements entering, updating, disabling, replacing, or leaving the world
 * MUST pass through WorldAPI. WorldAPI validates envelope structure and routes
 * calls to the bound CoreReceiver without exposing Core internals or Three.js.
 */
class WorldAPIService {
  public readonly version = WORLD_API_VERSION;
  private core: CoreReceiver | null = null;

  public bindCore(receiver: CoreReceiver): void {
    if (this.core !== null && this.core !== receiver) {
      throw new Error('WorldAPI Core receiver is already locked and bound.');
    }
    this.core = receiver;
  }

  public isBound(): boolean {
    return this.core !== null;
  }

  private requireCore(): CoreReceiver {
    if (!this.core) {
      throw new Error('WorldAPI cannot process requests before Core is initialized.');
    }
    return this.core;
  }

  private validateManifestEnvelope(
    core: CoreReceiver,
    manifest: ElementManifest,
    location: string
  ): WorldErrorRecord | null {
    if (!manifest || typeof manifest !== 'object') {
      return core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Submission payload must be a valid ElementManifest object.',
        severity: 'error',
        location,
      });
    }

    if (!manifest.id || typeof manifest.id !== 'string' || !manifest.id.trim()) {
      return core.recordExternalError({
        filename: manifest.metadata?.filename,
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Manifest is missing a non-empty string "id".',
        severity: 'error',
        location,
      });
    }

    if (typeof manifest.implementation !== 'function') {
      return core.recordExternalError({
        elementId: manifest.id,
        filename: manifest.metadata?.filename,
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Manifest "implementation" must be a factory function returning an ElementInstance.',
        severity: 'error',
        location,
      });
    }

    return null;
  }

  public submit(manifest: ElementManifest): APIResponse<SubmissionReceipt> {
    const core = this.requireCore();
    const envelopeError = this.validateManifestEnvelope(core, manifest, 'WorldAPI.submit');
    if (envelopeError) {
      return { apiVersion: this.version, ok: false, error: envelopeError };
    }
    return core.ingestSubmission(manifest);
  }

  public submitBatch(manifests: ElementManifest[]): Array<APIResponse<SubmissionReceipt>> {
    return manifests.map((manifest) => this.submit(manifest));
  }

  public replace(manifest: ElementManifest): APIResponse<SubmissionReceipt> {
    const core = this.requireCore();
    const envelopeError = this.validateManifestEnvelope(core, manifest, 'WorldAPI.replace');
    if (envelopeError) {
      return { apiVersion: this.version, ok: false, error: envelopeError };
    }
    return core.replaceElement(manifest);
  }

  public disable(elementId: string): APIResponse<ElementSummary> {
    const core = this.requireCore();
    if (!elementId || typeof elementId !== 'string') {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Disable request requires a valid string elementId.',
        severity: 'error',
        location: 'WorldAPI.disable',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }
    return core.disableElement(elementId);
  }

  public enable(elementId: string): APIResponse<ElementSummary> {
    const core = this.requireCore();
    if (!elementId || typeof elementId !== 'string') {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Enable request requires a valid string elementId.',
        severity: 'error',
        location: 'WorldAPI.enable',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }
    return core.enableElement(elementId);
  }

  public remove(elementId: string): APIResponse<{ removedId: string }> {
    const core = this.requireCore();
    if (!elementId || typeof elementId !== 'string') {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Removal request requires a valid string elementId.',
        severity: 'error',
        location: 'WorldAPI.remove',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }
    return core.removeElement(elementId);
  }

  public updateElement(
    elementId: string,
    settingsPatch: Partial<ElementSettings>
  ): APIResponse<ElementSummary> {
    const core = this.requireCore();
    return core.updateElementSettings(elementId, settingsPatch);
  }

  public relocateElements(updates: RelocateElementInput[]): APIResponse<RelocateGroupResult> {
    const core = this.requireCore();
    if (!Array.isArray(updates)) {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'relocateElements requires an array of RelocateElementInput items.',
        severity: 'error',
        location: 'WorldAPI.relocateElements',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }
    return core.relocateElements(updates);
  }

  public interact(elementId: string, action: string): APIResponse<ElementSummary> {
    const core = this.requireCore();
    if (!elementId || typeof elementId !== 'string' || !action || typeof action !== 'string') {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        category: 'API submission error',
        reason: 'Interact request requires valid string elementId and action.',
        severity: 'error',
        location: 'WorldAPI.interact',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }
    return core.interactElement(elementId, action);
  }

  public getElementStatus(elementId: string): APIResponse<ElementSummary> {
    return this.requireCore().getElementStatus(elementId);
  }

  public listElements(): ElementSummary[] {
    return this.requireCore().listElements();
  }

  public getManifest(elementId: string): ElementManifest | undefined {
    return this.requireCore().getManifest(elementId);
  }

  public listManifests(): ElementManifest[] {
    return this.requireCore().listManifests();
  }

  public getGeography(): GeographySnapshot {
    return this.requireCore().getGeography();
  }

  public inspectSpace(request: SpaceCheckRequest): SpaceInspectionReport {
    return this.requireCore().inspectSpace(request);
  }

  public findValidLocations(
    footprint?: FootprintSize,
    limit?: number,
    region?: RegionId,
    districtId?: DistrictId
  ): ValidLocationCandidate[] {
    return this.requireCore().findValidLocations(footprint, limit, region, districtId);
  }

  public findClusterLocations(request: ClusterSearchRequest): ClusterSearchResult {
    return this.requireCore().findClusterLocations(request);
  }

  public listGroups(): ElementGroupSummary[] {
    return this.requireCore().listGroups();
  }

  public getGroupElements(groupId: string): ElementSummary[] {
    return this.requireCore().getGroupElements(groupId);
  }

  public getErrors(): WorldErrorRecord[] {
    return this.requireCore().getErrors();
  }

  public getSnapshot(): WorldSnapshot {
    return this.requireCore().getSnapshot();
  }

  public subscribe(listener: WorldChangeListener): () => void {
    return this.requireCore().subscribe(listener);
  }

  public reportError(
    module: string,
    stage: ErrorStage,
    reason: string,
    elementId?: string,
    err?: unknown,
    options?: { category?: ErrorCategory; filename?: string }
  ): WorldErrorRecord {
    const core = this.requireCore();
    return core.recordExternalError({
      elementId,
      filename: options?.filename,
      module,
      stage,
      category: options?.category,
      reason,
      stack: err instanceof Error ? err.stack : undefined,
      severity: 'error',
    });
  }
}

export const WorldAPI = new WorldAPIService();
