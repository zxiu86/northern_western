import { calculateTotalFrames } from './RenderTimeline';
import {
  RenderJob,
  RenderJobProgress,
  RenderJobResult,
  RenderPhase,
  RenderSettings,
} from './RenderTypes';

export interface RenderExecutionControls {
  isCancelled: () => boolean;
  waitIfPaused: () => Promise<void>;
  jobId?: string;
}

export interface RenderPhaseErrorContext {
  jobId?: string;
  workerName?: string;
  frameIndex?: number;
  timestampSeconds?: number;
  elementId?: string;
  filename?: string;
  stack?: string;
}

export class RenderPhaseError extends Error {
  public readonly phase: RenderPhase;
  public readonly context: RenderPhaseErrorContext;

  constructor(phase: RenderPhase, message: string, context: RenderPhaseErrorContext = {}) {
    super(message);
    this.name = 'RenderPhaseError';
    this.phase = phase;
    this.context = context;
  }
}

export class RenderCancelledError extends Error {
  constructor(message = 'Render job cancelled by user.') {
    super(message);
    this.name = 'RenderCancelledError';
  }
}

export type RenderJobExecutor = (
  settings: RenderSettings,
  controls: RenderExecutionControls,
  onProgress: (progress: RenderJobProgress) => void
) => Promise<RenderJobResult>;

export type RenderQueueListener = (jobs: RenderJob[]) => void;

interface InternalJobControl {
  cancelled: boolean;
  paused: boolean;
  resumeWaiters: Array<() => void>;
}

function cloneSettings(s: RenderSettings): RenderSettings {
  return { ...s };
}

function cloneJob(job: RenderJob): RenderJob {
  return {
    ...job,
    settings: { ...job.settings },
    progress: { ...job.progress },
    result: job.result ? { ...job.result } : undefined,
    error: job.error ? { ...job.error } : undefined,
  };
}

export class RenderQueueManager {
  private readonly jobs: RenderJob[] = [];
  private readonly controls = new Map<string, InternalJobControl>();
  private readonly listeners = new Set<RenderQueueListener>();
  private executor: RenderJobExecutor | null = null;
  private activeJobId: string | null = null;
  private idCounter = 0;

  constructor(
    private readonly revokeUrl: (url: string) => void = (url) => {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function' && url.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
    }
  ) {}

  public setExecutor(executor: RenderJobExecutor | null): void {
    this.executor = executor;
    if (this.executor) {
      this.pumpQueue();
    }
  }

  public subscribe(listener: RenderQueueListener): () => void {
    this.listeners.add(listener);
    listener(this.listJobs());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public listJobs(): RenderJob[] {
    return this.jobs.map(cloneJob);
  }

  public getJob(jobId: string): RenderJob | undefined {
    const found = this.jobs.find((j) => j.id === jobId);
    return found ? cloneJob(found) : undefined;
  }

  public getActiveJobId(): string | null {
    return this.activeJobId;
  }

  public enqueue(rawSettings: RenderSettings, autoStart = true): RenderJob {
    this.idCounter += 1;
    const settings = cloneSettings(rawSettings);
    const totalFrames = calculateTotalFrames(settings.durationSeconds, settings.fps);

    const job: RenderJob = {
      id: `render-job-${Date.now()}-${this.idCounter}`,
      settings,
      status: 'Queued',
      progress: {
        phase: 'Preparation',
        currentFrame: 0,
        totalFrames,
        percentage: 0,
        elapsedSeconds: 0,
        estimatedRemainingSeconds: 0,
        renderSpeedFps: 0,
        encodedBytes: 0,
      },
      createdAt: new Date().toISOString(),
    };

    this.jobs.unshift(job);
    this.controls.set(job.id, {
      cancelled: false,
      paused: false,
      resumeWaiters: [],
    });
    this.emit();

    if (autoStart) {
      this.pumpQueue();
    }
    return cloneJob(job);
  }

  public startNext(): void {
    this.pumpQueue();
  }

  public pauseJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    const ctrl = this.controls.get(jobId);
    if (!job || !ctrl) return false;
    if (
      job.status !== 'Preparing' &&
      job.status !== 'Rendering' &&
      job.status !== 'Processing' &&
      job.status !== 'Encoding' &&
      job.status !== 'Finalizing'
    ) {
      return false;
    }
    ctrl.paused = true;
    return true;
  }

  public resumeJob(jobId: string): boolean {
    const ctrl = this.controls.get(jobId);
    if (!ctrl || !ctrl.paused) return false;
    ctrl.paused = false;
    const waiters = ctrl.resumeWaiters.splice(0, ctrl.resumeWaiters.length);
    for (const wake of waiters) {
      wake();
    }
    return true;
  }

  public isJobPaused(jobId: string): boolean {
    return Boolean(this.controls.get(jobId)?.paused);
  }

  public cancelJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    const ctrl = this.controls.get(jobId);
    if (!job) return false;

    if (job.status === 'Queued') {
      job.status = 'Cancelled';
      job.completedAt = new Date().toISOString();
      if (ctrl) ctrl.cancelled = true;
      this.emit();
      return true;
    }

    if (
      job.status === 'Preparing' ||
      job.status === 'Rendering' ||
      job.status === 'Processing' ||
      job.status === 'Encoding' ||
      job.status === 'Finalizing'
    ) {
      if (ctrl) {
        ctrl.cancelled = true;
        ctrl.paused = false;
        const waiters = ctrl.resumeWaiters.splice(0, ctrl.resumeWaiters.length);
        for (const wake of waiters) {
          wake();
        }
      }
      return true;
    }

    return false;
  }

  public retryJob(jobId: string): RenderJob | null {
    const existing = this.jobs.find((j) => j.id === jobId);
    if (!existing) return null;
    if (existing.status !== 'Failed' && existing.status !== 'Cancelled') {
      return null;
    }
    return this.enqueue(existing.settings, true);
  }

  public removeJob(jobId: string): boolean {
    const idx = this.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return false;
    const job = this.jobs[idx];

    if (job.id === this.activeJobId) {
      this.cancelJob(jobId);
    }

    if (job.result?.blobUrl) {
      this.revokeUrl(job.result.blobUrl);
    }

    this.jobs.splice(idx, 1);
    this.controls.delete(jobId);
    this.emit();
    return true;
  }

  public clearFinished(): void {
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const job = this.jobs[i];
      if (job.status === 'Completed' || job.status === 'Cancelled' || job.status === 'Failed') {
        if (job.result?.blobUrl) {
          this.revokeUrl(job.result.blobUrl);
        }
        this.controls.delete(job.id);
        this.jobs.splice(i, 1);
      }
    }
    this.emit();
  }

  public dispose(): void {
    for (const job of this.jobs) {
      if (job.id === this.activeJobId) {
        this.cancelJob(job.id);
      }
      if (job.result?.blobUrl) {
        this.revokeUrl(job.result.blobUrl);
      }
    }
    this.jobs.length = 0;
    this.controls.clear();
    this.listeners.clear();
    this.executor = null;
    this.activeJobId = null;
  }

  private pumpQueue(): void {
    if (this.activeJobId !== null || !this.executor) {
      return;
    }

    // FIFO among Queued jobs (since new jobs are unshifted at index 0, pick last Queued)
    let nextJob: RenderJob | undefined;
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      if (this.jobs[i].status === 'Queued') {
        nextJob = this.jobs[i];
        break;
      }
    }

    if (!nextJob) return;
    void this.runJob(nextJob);
  }

  private async runJob(job: RenderJob): Promise<void> {
    if (!this.executor) return;
    const ctrl = this.controls.get(job.id) ?? {
      cancelled: false,
      paused: false,
      resumeWaiters: [],
    };
    this.controls.set(job.id, ctrl);

    this.activeJobId = job.id;
    job.status = 'Preparing';
    job.startedAt = new Date().toISOString();
    job.error = undefined;
    this.emit();

    let lastPhase: RenderPhase = 'Preparation';

    const executionControls: RenderExecutionControls = {
      jobId: job.id,
      isCancelled: () => ctrl.cancelled,
      waitIfPaused: async () => {
        if (ctrl.cancelled) {
          throw new RenderCancelledError();
        }
        if (!ctrl.paused) return;
        await new Promise<void>((resolve) => {
          ctrl.resumeWaiters.push(resolve);
        });
        if (ctrl.cancelled) {
          throw new RenderCancelledError();
        }
      },
    };

    try {
      const result = await this.executor(job.settings, executionControls, (progress) => {
        if (ctrl.cancelled) return;
        lastPhase = progress.phase;
        job.progress = { ...progress };
        if (progress.phase === 'Preparation') {
          job.status = 'Preparing';
        } else if (progress.phase === 'Frame Processing') {
          job.status = 'Processing';
        } else if (progress.phase === 'Encoding') {
          job.status = 'Encoding';
        } else if (progress.phase === 'Finalization') {
          job.status = 'Finalizing';
        } else {
          job.status = 'Rendering';
        }
        this.emit();
      });

      if (ctrl.cancelled) {
        if (result.blobUrl) {
          this.revokeUrl(result.blobUrl);
        }
        job.status = 'Cancelled';
        job.completedAt = new Date().toISOString();
      } else {
        job.status = 'Completed';
        job.result = result;
        job.progress = {
          ...job.progress,
          phase: 'Finalization',
          currentFrame: job.progress.totalFrames,
          percentage: 100,
          estimatedRemainingSeconds: 0,
          encodedBytes: result.byteSize,
        };
        job.completedAt = new Date().toISOString();
      }
    } catch (err) {
      if (err instanceof RenderCancelledError || ctrl.cancelled) {
        job.status = 'Cancelled';
      } else if (err instanceof RenderPhaseError) {
        job.status = 'Failed';
        job.error = {
          phase: err.phase,
          reason: err.message,
          jobId: err.context.jobId ?? job.id,
          workerName: err.context.workerName,
          frameIndex: err.context.frameIndex,
          timestampSeconds: err.context.timestampSeconds,
          elementId: err.context.elementId ?? job.settings.targetId,
          filename: err.context.filename ?? job.settings.filename,
          stack: err.context.stack ?? err.stack,
        };
      } else {
        job.status = 'Failed';
        job.error = {
          phase: lastPhase,
          reason: err instanceof Error ? err.message : String(err),
          jobId: job.id,
          elementId: job.settings.targetId,
          filename: job.settings.filename,
          stack: err instanceof Error ? err.stack : undefined,
        };
      }
      job.completedAt = new Date().toISOString();
    } finally {
      if (this.activeJobId === job.id) {
        this.activeJobId = null;
      }
      this.emit();
      this.pumpQueue();
    }
  }

  private emit(): void {
    const snapshot = this.listJobs();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
