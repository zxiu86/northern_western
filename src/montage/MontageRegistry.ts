import { clearMontageBundleCache } from './MontageBundle';
import { MontageCatalogResponse, MontageDescriptor } from './MontageTypes';

export interface MontageRegistrySnapshot {
  montages: MontageDescriptor[];
  activeMontageId: string | null;
  signature: string;
  loading: boolean;
  lastUpdatedAt: number;
  error: string | null;
}

type RegistryListener = (snapshot: MontageRegistrySnapshot) => void;

const STORAGE_ACTIVE_ID_KEY = 'twinbank_active_montage_id_v1';

function readStoredActiveId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
    return val === '__none__' ? null : val;
  } catch {
    return null;
  }
}

function writeStoredActiveId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_ACTIVE_ID_KEY, id === null ? '__none__' : id);
  } catch {
    // Ignore storage write error
  }
}

class MontageRegistryStore {
  private snapshot: MontageRegistrySnapshot = {
    montages: [],
    activeMontageId: null,
    signature: '',
    loading: false,
    lastUpdatedAt: 0,
    error: null,
  };

  private hasExplicitUserSelection = false;
  private listeners = new Set<RegistryListener>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private subscriberRefs = 0;
  private inflightRefresh: Promise<MontageCatalogResponse | null> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
        if (stored !== null) {
          this.hasExplicitUserSelection = true;
          this.snapshot.activeMontageId = stored === '__none__' ? null : stored;
        }
      } catch {
        // Ignore storage read error
      }
    }
  }

  public getSnapshot(): MontageRegistrySnapshot {
    return this.snapshot;
  }

  public getActiveMontage(): MontageDescriptor | null {
    const id = this.snapshot.activeMontageId;
    if (!id) return null;
    return this.snapshot.montages.find((m) => m.id === id) ?? null;
  }

  public getMontageById(id: string | null | undefined): MontageDescriptor | null {
    if (!id) return null;
    return this.snapshot.montages.find((m) => m.id === id) ?? null;
  }

  public setActiveMontageId(id: string | null): void {
    this.hasExplicitUserSelection = true;
    writeStoredActiveId(id);
    const resolvedId =
      id && this.snapshot.montages.some((m) => m.id === id) ? id : id === null ? null : this.snapshot.activeMontageId;
    if (resolvedId !== this.snapshot.activeMontageId || id === null) {
      this.snapshot = {
        ...this.snapshot,
        activeMontageId: id === null ? null : resolvedId,
      };
      this.emit();
    }
  }

  public subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    this.subscriberRefs += 1;
    if (this.subscriberRefs === 1) {
      this.startPolling();
      void this.refresh();
    }
    return () => {
      this.listeners.delete(listener);
      this.subscriberRefs = Math.max(0, this.subscriberRefs - 1);
      if (this.subscriberRefs === 0) {
        this.stopPolling();
      }
    };
  }

  public async refresh(): Promise<MontageCatalogResponse | null> {
    if (this.inflightRefresh) {
      return this.inflightRefresh;
    }

    this.inflightRefresh = (async () => {
      if (this.snapshot.lastUpdatedAt === 0 && !this.snapshot.loading) {
        this.snapshot = { ...this.snapshot, loading: true, error: null };
        this.emit();
      }

      try {
        const docBase =
          typeof document !== 'undefined' && document.baseURI
            ? document.baseURI
            : typeof window !== 'undefined'
              ? window.location.href
              : 'http://localhost/';
        let res = await fetch(new URL('api/montages', docBase).toString(), { cache: 'no-store' });
        if (!res.ok) {
          res = await fetch(new URL('api/montages.json', docBase).toString(), { cache: 'no-store' });
        }
        if (!res.ok) {
          throw new Error(`Catalog fetch failed (${res.status})`);
        }
        const catalog = (await res.json()) as MontageCatalogResponse;
        const montages = Array.isArray(catalog.montages) ? catalog.montages : [];
        const signature = catalog.signature || '';

        const prevById = new Map(this.snapshot.montages.map((m) => [m.id, m.signature]));
        for (const m of montages) {
          if (prevById.get(m.id) !== m.signature) {
            clearMontageBundleCache(m.id);
          }
        }
        for (const oldId of prevById.keys()) {
          if (!montages.some((m) => m.id === oldId)) {
            clearMontageBundleCache(oldId);
          }
        }

        let nextActiveId = this.snapshot.activeMontageId;
        const storedPref = readStoredActiveId();

        if (!this.hasExplicitUserSelection) {
          if (storedPref && montages.some((m) => m.id === storedPref)) {
            nextActiveId = storedPref;
          } else if (montages.length > 0 && !nextActiveId) {
            // Auto-activate the River City narrative overlay when available, falling back to first discovered montage
            const preferred = montages.find((m) => m.id === 'river-city-story-hud') ?? montages[0];
            nextActiveId = preferred.id;
          }
        } else if (nextActiveId !== null && !montages.some((m) => m.id === nextActiveId)) {
          // Previously selected montage was deleted from disk -> auto-pick next available or null
          const preferred = montages.find((m) => m.id === 'river-city-story-hud') ?? montages[0];
          nextActiveId = preferred ? preferred.id : null;
        }

        const changed =
          signature !== this.snapshot.signature ||
          nextActiveId !== this.snapshot.activeMontageId ||
          this.snapshot.loading ||
          this.snapshot.error !== null;

        this.snapshot = {
          montages,
          activeMontageId: nextActiveId,
          signature,
          loading: false,
          lastUpdatedAt: Date.now(),
          error: null,
        };

        if (changed) {
          this.emit();
        }
        return { signature, montages };
      } catch (err) {
        this.snapshot = {
          ...this.snapshot,
          loading: false,
          lastUpdatedAt: Date.now(),
          error: err instanceof Error ? err.message : 'Unable to scan montages',
        };
        this.emit();
        return null;
      } finally {
        this.inflightRefresh = null;
      }
    })();

    return this.inflightRefresh;
  }

  private startPolling(): void {
    if (this.pollTimer || typeof window === 'undefined') return;
    this.pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void this.refresh();
    }, 2200);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.snapshot);
      } catch {
        // Isolate subscriber error
      }
    }
  }
}

export const MontageRegistry = new MontageRegistryStore();
