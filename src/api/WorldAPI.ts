import {
  APIResponse,
  CoreReceiver,
  ElementManifest,
  ElementSettings,
  ElementSummary,
  ErrorStage,
  GeographySnapshot,
  SubmissionReceipt,
  WORLD_API_VERSION,
  WorldChangeListener,
  WorldErrorRecord,
  WorldSnapshot,
} from './APIContract';

/**
 * WorldAPI — Permanent Engine-Agnostic Delivery Contract
 * ---------------------------------------------------------------------------
 * All elements entering or leaving the world MUST pass through WorldAPI.
 * WorldAPI validates envelope structure and routes calls to the bound
 * CoreReceiver without exposing Core internals or Three.js objects.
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

  public submit(manifest: ElementManifest): APIResponse<SubmissionReceipt> {
    const core = this.requireCore();

    if (!manifest || typeof manifest !== 'object') {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        reason: 'Submission payload must be a valid ElementManifest object.',
        severity: 'error',
        location: 'WorldAPI.submit',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }

    if (!manifest.id || typeof manifest.id !== 'string' || !manifest.id.trim()) {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        reason: 'Manifest is missing a non-empty string "id".',
        severity: 'error',
        location: 'WorldAPI.submit',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }

    if (typeof manifest.implementation !== 'function') {
      const err = core.recordExternalError({
        elementId: manifest.id,
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
        reason: 'Manifest "implementation" must be a factory function returning an ElementInstance.',
        severity: 'error',
        location: 'WorldAPI.submit',
      });
      return { apiVersion: this.version, ok: false, error: err };
    }

    return core.ingestSubmission(manifest);
  }

  public submitBatch(manifests: ElementManifest[]): Array<APIResponse<SubmissionReceipt>> {
    return manifests.map((manifest) => this.submit(manifest));
  }

  public remove(elementId: string): APIResponse<{ removedId: string }> {
    const core = this.requireCore();
    if (!elementId || typeof elementId !== 'string') {
      const err = core.recordExternalError({
        module: 'src/api/WorldAPI.ts',
        stage: 'API',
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

  public getElementStatus(elementId: string): APIResponse<ElementSummary> {
    return this.requireCore().getElementStatus(elementId);
  }

  public listElements(): ElementSummary[] {
    return this.requireCore().listElements();
  }

  public getGeography(): GeographySnapshot {
    return this.requireCore().getGeography();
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
    err?: unknown
  ): WorldErrorRecord {
    const core = this.requireCore();
    return core.recordExternalError({
      elementId,
      module,
      stage,
      reason,
      stack: err instanceof Error ? err.stack : undefined,
      severity: 'error',
    });
  }
}

export const WorldAPI = new WorldAPIService();
