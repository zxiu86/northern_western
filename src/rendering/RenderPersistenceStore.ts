import { CompletedGopSummary } from './RenderCheckpointPlanner';
import { RenderJob } from './RenderTypes';
import type { SerializedEncodedChunk } from './workers/renderEncode.worker';

export interface PersistedGopSegment extends CompletedGopSummary {
  key: string;
  jobId: string;
  chunks: SerializedEncodedChunk[];
  savedAt: number;
}

export interface PersistedRenderOutput {
  jobId: string;
  blob: Blob;
  mimeType: string;
  filename: string;
  savedAt: number;
}

export interface HydratedRenderState {
  jobs: RenderJob[];
  outputsByJobId: Map<string, Blob>;
  checkpointsByJobId: Map<string, PersistedGopSegment[]>;
}

const DB_NAME = 'twin_bank_render_persistence_v1';
const DB_VERSION = 1;
const STORE_JOBS = 'jobs';
const STORE_SEGMENTS = 'segments';
const STORE_OUTPUTS = 'outputs';
const MAX_PERSISTED_JOBS = 14;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function sanitizeJobForStorage(job: RenderJob): RenderJob {
  return {
    ...job,
    settings: { ...job.settings },
    progress: { ...job.progress },
    result: job.result
      ? {
          ...job.result,
          // Rebuilt dynamically from persisted Blob on hydration
          blobUrl: '',
        }
      : undefined,
    error: job.error ? { ...job.error } : undefined,
  };
}

function cloneChunksForStorage(chunks: SerializedEncodedChunk[]): SerializedEncodedChunk[] {
  return chunks.map((ch) => ({
    frameType: ch.frameType,
    timestamp: ch.timestamp,
    duration: ch.duration,
    data: ch.data.slice(0),
    decoderConfig: ch.decoderConfig
      ? {
          ...ch.decoderConfig,
          ...(ch.decoderConfig.description
            ? {
                description: ArrayBuffer.isView(ch.decoderConfig.description)
                  ? new Uint8Array(
                      ch.decoderConfig.description.buffer,
                      ch.decoderConfig.description.byteOffset,
                      ch.decoderConfig.description.byteLength
                    ).slice()
                  : new Uint8Array(ch.decoderConfig.description.slice(0)),
              }
            : {}),
        }
      : undefined,
  }));
}

export class RenderPersistenceStore {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private disposed = false;

  private openDb(): Promise<IDBDatabase | null> {
    if (this.disposed || !isIndexedDbAvailable()) {
      return Promise.resolve(null);
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_JOBS)) {
            db.createObjectStore(STORE_JOBS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_SEGMENTS)) {
            const segStore = db.createObjectStore(STORE_SEGMENTS, { keyPath: 'key' });
            segStore.createIndex('byJobId', 'jobId', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_OUTPUTS)) {
            db.createObjectStore(STORE_OUTPUTS, { keyPath: 'jobId' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try {
              db.close();
            } catch {
              // Ignore close error
            }
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  public async saveJob(job: RenderJob): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    const record = sanitizeJobForStorage(job);
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_JOBS, 'readwrite');
        tx.objectStore(STORE_JOBS).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async saveGopSegment(
    jobId: string,
    segment: { startFrame: number; endFrame: number; encodedBytes: number; chunks: SerializedEncodedChunk[] }
  ): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    const record: PersistedGopSegment = {
      key: `${jobId}:${segment.startFrame}`,
      jobId,
      startFrame: segment.startFrame,
      endFrame: segment.endFrame,
      encodedBytes: segment.encodedBytes,
      chunks: cloneChunksForStorage(segment.chunks),
      savedAt: Date.now(),
    };
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_SEGMENTS, 'readwrite');
        tx.objectStore(STORE_SEGMENTS).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async loadGopSegments(jobId: string): Promise<PersistedGopSegment[]> {
    const db = await this.openDb();
    if (!db) return [];
    return new Promise<PersistedGopSegment[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_SEGMENTS, 'readonly');
        const idx = tx.objectStore(STORE_SEGMENTS).index('byJobId');
        const req = idx.getAll(IDBKeyRange.only(jobId));
        req.onsuccess = () => {
          const rows = (req.result as PersistedGopSegment[] | undefined) ?? [];
          rows.sort((a, b) => a.startFrame - b.startFrame);
          resolve(rows);
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  public async saveFinalOutput(
    jobId: string,
    blob: Blob,
    mimeType: string,
    filename: string
  ): Promise<void> {
    const db = await this.openDb();
    if (!db) return;

    const putAndCleanup = async () =>
      new Promise<boolean>((resolve) => {
        try {
          const tx = db.transaction([STORE_OUTPUTS, STORE_SEGMENTS], 'readwrite');
          tx.objectStore(STORE_OUTPUTS).put({
            jobId,
            blob,
            mimeType,
            filename,
            savedAt: Date.now(),
          } satisfies PersistedRenderOutput);

          const segStore = tx.objectStore(STORE_SEGMENTS);
          const req = segStore.index('byJobId').openCursor(IDBKeyRange.only(jobId));
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              cursor.delete();
              cursor.continue();
            }
          };

          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      });

    const ok = await putAndCleanup();
    if (!ok) {
      // Evict older saved outputs to free IndexedDB quota and retry once
      await this.evictOldOutputs(jobId);
      await putAndCleanup();
    }
  }

  private async evictOldOutputs(exceptJobId: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_OUTPUTS, 'readwrite');
        const store = tx.objectStore(STORE_OUTPUTS);
        const req = store.getAll();
        req.onsuccess = () => {
          const all = ((req.result as PersistedRenderOutput[] | undefined) ?? [])
            .filter((o) => o.jobId !== exceptJobId)
            .sort((a, b) => a.savedAt - b.savedAt);
          const deleteCount = Math.max(1, Math.ceil(all.length / 2));
          for (let i = 0; i < Math.min(deleteCount, all.length); i++) {
            store.delete(all[i].jobId);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async deleteJob(jobId: string): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction([STORE_JOBS, STORE_SEGMENTS, STORE_OUTPUTS], 'readwrite');
        tx.objectStore(STORE_JOBS).delete(jobId);
        tx.objectStore(STORE_OUTPUTS).delete(jobId);
        const req = tx.objectStore(STORE_SEGMENTS).index('byJobId').openCursor(IDBKeyRange.only(jobId));
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  public async hydrateAll(): Promise<HydratedRenderState> {
    const empty: HydratedRenderState = {
      jobs: [],
      outputsByJobId: new Map(),
      checkpointsByJobId: new Map(),
    };
    const db = await this.openDb();
    if (!db) return empty;

    const rawJobs = await new Promise<RenderJob[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_JOBS, 'readonly');
        const req = tx.objectStore(STORE_JOBS).getAll();
        req.onsuccess = () => resolve((req.result as RenderJob[] | undefined) ?? []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    rawJobs.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const keptJobs = rawJobs.slice(0, MAX_PERSISTED_JOBS);
    const staleJobs = rawJobs.slice(MAX_PERSISTED_JOBS);
    for (const stale of staleJobs) {
      void this.deleteJob(stale.id);
    }

    const outputsByJobId = new Map<string, Blob>();
    const checkpointsByJobId = new Map<string, PersistedGopSegment[]>();

    for (const job of keptJobs) {
      if (job.status === 'Completed') {
        const outBlob = await new Promise<Blob | null>((resolve) => {
          try {
            const tx = db.transaction(STORE_OUTPUTS, 'readonly');
            const req = tx.objectStore(STORE_OUTPUTS).get(job.id);
            req.onsuccess = () => {
              const row = req.result as PersistedRenderOutput | undefined;
              resolve(row?.blob ?? null);
            };
            req.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        });
        if (outBlob) {
          outputsByJobId.set(job.id, outBlob);
        }
      } else if (
        job.status === 'Queued' ||
        job.status === 'Preparing' ||
        job.status === 'Rendering' ||
        job.status === 'Processing' ||
        job.status === 'Encoding' ||
        job.status === 'Finalizing' ||
        job.status === 'Failed'
      ) {
        const segments = await this.loadGopSegments(job.id);
        if (segments.length > 0) {
          checkpointsByJobId.set(job.id, segments);
        }
      }
    }

    return {
      jobs: keptJobs,
      outputsByJobId,
      checkpointsByJobId,
    };
  }

  public dispose(): void {
    this.disposed = true;
    const p = this.dbPromise;
    this.dbPromise = null;
    if (p) {
      void p.then((db) => {
        try {
          db?.close();
        } catch {
          // Ignore close error
        }
      });
    }
  }
}
