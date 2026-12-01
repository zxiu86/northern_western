interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export type WakeLockListener = (active: boolean) => void;

/**
 * Manages the Screen Wake Lock API during long offline video renders on Android/desktop,
 * automatically re-acquiring the lock whenever the tab returns to foreground visibility.
 */
export class ScreenWakeLockManager {
  private wantAwake = false;
  private sentinel: WakeLockSentinelLike | null = null;
  private readonly listeners = new Set<WakeLockListener>();
  private disposed = false;

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (
      this.wantAwake &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      (!this.sentinel || this.sentinel.released)
    ) {
      void this.acquire();
    }
  };

  private readonly handleSentinelRelease = (): void => {
    this.sentinel = null;
    this.emit();
    if (
      this.wantAwake &&
      !this.disposed &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      void this.acquire();
    }
  };

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  public isActive(): boolean {
    return Boolean(this.sentinel && !this.sentinel.released);
  }

  public subscribe(listener: WakeLockListener): () => void {
    this.listeners.add(listener);
    listener(this.isActive());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setKeepAwake(active: boolean): void {
    if (this.disposed) return;
    this.wantAwake = active;
    if (active) {
      void this.acquire();
    } else {
      void this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (!this.wantAwake || this.disposed) return;
    if (this.sentinel && !this.sentinel.released) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const nav =
      typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorWithWakeLock) : undefined;
    if (!nav?.wakeLock?.request) return;

    try {
      const next = await nav.wakeLock.request('screen');
      if (!this.wantAwake || this.disposed) {
        await next.release().catch(() => {});
        return;
      }
      this.sentinel = next;
      next.addEventListener?.('release', this.handleSentinelRelease);
      this.emit();
    } catch {
      // Browsers may reject Wake Lock in headless or battery-saver modes; fail silently
    }
  }

  private async release(): Promise<void> {
    const current = this.sentinel;
    this.sentinel = null;
    if (current) {
      current.removeEventListener?.('release', this.handleSentinelRelease);
      try {
        if (!current.released) {
          await current.release();
        }
      } catch {
        // Ignore release error
      }
    }
    this.emit();
  }

  private emit(): void {
    const active = this.isActive();
    for (const listener of this.listeners) {
      listener(active);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.wantAwake = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    void this.release();
    this.listeners.clear();
  }
}
