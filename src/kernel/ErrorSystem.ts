import { ErrorSeverity, ErrorStage, WorldErrorRecord } from '../api/APIContract';

export interface ErrorInput {
  elementId?: string;
  module: string;
  stage: ErrorStage;
  reason: string;
  stack?: string;
  location?: string;
  severity?: ErrorSeverity;
}

export class ErrorSystem {
  private errors: WorldErrorRecord[] = [];
  private sequence = 0;
  private maxEntries = 250;

  public record(input: ErrorInput): WorldErrorRecord {
    this.sequence += 1;
    const entry: WorldErrorRecord = {
      id: `ERR-${String(this.sequence).padStart(4, '0')}`,
      elementId: input.elementId,
      module: input.module,
      stage: input.stage,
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

    const prefix = `[WorldEngine:${entry.stage}${entry.elementId ? `:${entry.elementId}` : ''}]`;
    if (entry.severity === 'error') {
      console.error(`${prefix} ${entry.reason}`, {
        id: entry.id,
        module: entry.module,
        location: entry.location,
        stack: entry.stack,
      });
    } else if (entry.severity === 'warning') {
      console.warn(`${prefix} ${entry.reason}`, { id: entry.id, module: entry.module });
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
