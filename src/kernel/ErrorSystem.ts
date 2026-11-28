import { ErrorCategory, ErrorSeverity, ErrorStage, WorldErrorRecord } from '../api/APIContract';

export interface ErrorInput {
  elementId?: string;
  filename?: string;
  module: string;
  stage: ErrorStage;
  category?: ErrorCategory;
  reason: string;
  stack?: string;
  location?: string;
  severity?: ErrorSeverity;
}

const STAGE_TO_CATEGORY: Record<ErrorStage, ErrorCategory> = {
  Discovery: 'Discovery error',
  'Module import': 'Module import error',
  Contract: 'Contract error',
  Assist: 'Contract error',
  API: 'API submission error',
  Validation: 'Validation rejection',
  Placement: 'Placement error',
  'Element initialization': 'Initialization error',
  Mount: 'Mount error',
  Runtime: 'Runtime error',
  Update: 'Update error',
  Cleanup: 'Cleanup error',
};

export class ErrorSystem {
  private errors: WorldErrorRecord[] = [];
  private sequence = 0;
  private maxEntries = 250;

  public record(input: ErrorInput): WorldErrorRecord {
    this.sequence += 1;
    const entry: WorldErrorRecord = {
      id: `ERR-${String(this.sequence).padStart(4, '0')}`,
      elementId: input.elementId,
      filename: input.filename,
      module: input.module,
      stage: input.stage,
      category: input.category ?? STAGE_TO_CATEGORY[input.stage] ?? 'Runtime error',
      reason: input.reason,
      stack: input.stack,
      location: input.location ?? this.extractLocation(input.stack),
      timestamp: new Date().toISOString(),
      severity: input.severity ?? 'error',
    };

    this.errors.unshift(entry);
    if (this.errors.length > this.maxEntries) {
      this.errors.length = this.maxEntries;
    }

    const prefix = `[WorldEngine:${entry.category}${entry.elementId ? `:${entry.elementId}` : ''}]`;
    if (entry.severity === 'error') {
      console.error(`${prefix} ${entry.reason}`, {
        id: entry.id,
        module: entry.module,
        filename: entry.filename,
        location: entry.location,
        stack: entry.stack,
      });
    } else if (entry.severity === 'warning') {
      console.warn(`${prefix} ${entry.reason}`, {
        id: entry.id,
        module: entry.module,
        filename: entry.filename,
      });
    } else {
      console.info(`${prefix} ${entry.reason}`);
    }

    return entry;
  }

  public fromUnknown(
    err: unknown,
    fallback: Omit<ErrorInput, 'reason' | 'stack'> & { fallbackReason?: string }
  ): WorldErrorRecord {
    if (err instanceof Error) {
      return this.record({
        ...fallback,
        reason: err.message || fallback.fallbackReason || 'Unknown error',
        stack: err.stack,
      });
    }
    return this.record({
      ...fallback,
      reason: typeof err === 'string' && err ? err : fallback.fallbackReason || 'Unknown non-Error exception',
    });
  }

  public list(): WorldErrorRecord[] {
    return [...this.errors];
  }

  public clear(): void {
    this.errors = [];
  }

  private extractLocation(stack?: string): string | undefined {
    if (!stack) return undefined;
    const lines = stack.split('\n').slice(1);
    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('at ')) {
        return line.replace(/^at\s+/, '');
      }
    }
    return undefined;
  }
}
