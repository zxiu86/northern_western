import {
  DEFAULT_WORLD_CONFIG,
  cloneWorldConfig,
  resetConfigSection,
  sanitizeWorldConfig,
} from './WorldConfigDefaults';
import {
  WorldConfig,
  WorldConfigSectionId,
} from './WorldConfigTypes';

export const WORLD_CONFIG_STORAGE_KEY = 'twin-bank-world-config-v1';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export function resolveSafeStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage access blocked (e.g. sandboxed iframe)
  }
  return null;
}

export class WorldConfigStore {
  private current: WorldConfig;
  private readonly listeners = new Set<(config: WorldConfig) => void>();
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = resolveSafeStorage(storage);
    this.current = this.loadFromStorage();
  }

  private loadFromStorage(): WorldConfig {
    if (!this.storage) {
      return cloneWorldConfig(DEFAULT_WORLD_CONFIG);
    }
    try {
      const raw = this.storage.getItem(WORLD_CONFIG_STORAGE_KEY);
      if (!raw) return cloneWorldConfig(DEFAULT_WORLD_CONFIG);
      const parsed = JSON.parse(raw) as unknown;
      return sanitizeWorldConfig(parsed, DEFAULT_WORLD_CONFIG);
    } catch {
      return cloneWorldConfig(DEFAULT_WORLD_CONFIG);
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(WORLD_CONFIG_STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      // Ignore quota / security errors cleanly
    }
  }

  private emit(): void {
    const snap = cloneWorldConfig(this.current);
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public getConfig(): WorldConfig {
    return cloneWorldConfig(this.current);
  }

  public setConfig(next: WorldConfig): WorldConfig {
    this.current = sanitizeWorldConfig(next, DEFAULT_WORLD_CONFIG);
    this.persist();
    this.emit();
    return this.getConfig();
  }

  public updateSection<S extends WorldConfigSectionId>(
    section: S,
    patch: Partial<WorldConfig[S]>
  ): WorldConfig {
    const draft = cloneWorldConfig(this.current);
    draft[section] = {
      ...draft[section],
      ...patch,
    } as WorldConfig[S];
    return this.setConfig(draft);
  }

  public resetSetting<
    S extends WorldConfigSectionId,
    K extends keyof WorldConfig[S]
  >(section: S, key: K): WorldConfig {
    const draft = cloneWorldConfig(this.current);
    draft[section] = {
      ...draft[section],
      [key]: DEFAULT_WORLD_CONFIG[section][key],
    } as WorldConfig[S];
    return this.setConfig(draft);
  }

  public resetSection(section: WorldConfigSectionId): WorldConfig {
    return this.setConfig(resetConfigSection(this.current, section));
  }

  public resetAll(): WorldConfig {
    return this.setConfig(cloneWorldConfig(DEFAULT_WORLD_CONFIG));
  }

  public subscribe(listener: (config: WorldConfig) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
