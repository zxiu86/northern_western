import {
  BUILTIN_TEMPLATES,
  cloneWorldConfig,
  getBuiltInTemplateDefault,
  sanitizeWorldConfig,
  worldConfigsEqual,
} from './WorldConfigDefaults';
import { StorageLike, resolveSafeStorage } from './WorldConfigStore';
import {
  WORLD_CONFIG_VERSION,
  WorldConfig,
  WorldTemplate,
  WorldTemplatesState,
} from './WorldConfigTypes';

export const WORLD_TEMPLATES_STORAGE_KEY = 'twin-bank-world-templates-v1';

function createEmptyTemplatesState(): WorldTemplatesState {
  return {
    version: WORLD_CONFIG_VERSION,
    activeTemplateId: 'default-daylight',
    builtInOverrides: {},
    customTemplates: [],
  };
}

function sanitizeCustomTemplate(raw: unknown): WorldTemplate | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id.trim() : null;
  const name = typeof rec.name === 'string' && rec.name.trim().length > 0 ? rec.name.trim() : null;
  if (!id || !name) return null;
  // Prevent custom entries from hijacking built-in IDs
  if (BUILTIN_TEMPLATES.some((b) => b.id === id)) return null;

  return {
    id,
    name: name.slice(0, 64),
    description:
      typeof rec.description === 'string'
        ? rec.description.trim().slice(0, 200)
        : 'Custom world template',
    isBuiltIn: false,
    isModified: false,
    updatedAt:
      typeof rec.updatedAt === 'string' && rec.updatedAt.length > 0
        ? rec.updatedAt
        : new Date().toISOString(),
    config: sanitizeWorldConfig(rec.config),
  };
}

export class WorldTemplatesManager {
  private state: WorldTemplatesState;
  private readonly storage: StorageLike | null;
  private readonly listeners = new Set<() => void>();

  constructor(storage?: StorageLike | null) {
    this.storage = resolveSafeStorage(storage);
    this.state = this.loadState();
  }

  private loadState(): WorldTemplatesState {
    if (!this.storage) return createEmptyTemplatesState();
    try {
      const raw = this.storage.getItem(WORLD_TEMPLATES_STORAGE_KEY);
      if (!raw) return createEmptyTemplatesState();
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const next = createEmptyTemplatesState();

      if (typeof parsed.activeTemplateId === 'string' || parsed.activeTemplateId === null) {
        next.activeTemplateId = parsed.activeTemplateId;
      }

      if (typeof parsed.builtInOverrides === 'object' && parsed.builtInOverrides !== null) {
        for (const [id, overrideRaw] of Object.entries(parsed.builtInOverrides as Record<string, unknown>)) {
          const builtIn = getBuiltInTemplateDefault(id);
          if (!builtIn || typeof overrideRaw !== 'object' || overrideRaw === null) continue;
          const ov = overrideRaw as Record<string, unknown>;
          const cleanConfig = sanitizeWorldConfig(ov.config, builtIn.config);
          next.builtInOverrides[id] = {
            name:
              typeof ov.name === 'string' && ov.name.trim().length > 0
                ? ov.name.trim().slice(0, 64)
                : builtIn.name,
            description:
              typeof ov.description === 'string'
                ? ov.description.trim().slice(0, 200)
                : builtIn.description,
            updatedAt:
              typeof ov.updatedAt === 'string' && ov.updatedAt.length > 0
                ? ov.updatedAt
                : new Date().toISOString(),
            config: cleanConfig,
          };
        }
      }

      if (Array.isArray(parsed.customTemplates)) {
        const seenIds = new Set<string>();
        for (const item of parsed.customTemplates) {
          const clean = sanitizeCustomTemplate(item);
          if (clean && !seenIds.has(clean.id)) {
            seenIds.add(clean.id);
            next.customTemplates.push(clean);
          }
        }
      }

      return next;
    } catch {
      return createEmptyTemplatesState();
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(WORLD_TEMPLATES_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota/security errors gracefully
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  public listTemplates(): WorldTemplate[] {
    const builtIns: WorldTemplate[] = BUILTIN_TEMPLATES.map((orig) => {
      const ov = this.state.builtInOverrides[orig.id];
      if (!ov) {
        return {
          ...orig,
          isModified: false,
          config: cloneWorldConfig(orig.config),
        };
      }
      const isModified =
        ov.name !== orig.name ||
        ov.description !== orig.description ||
        !worldConfigsEqual(ov.config, orig.config);
      return {
        id: orig.id,
        name: ov.name,
        description: ov.description,
        isBuiltIn: true,
        isModified,
        updatedAt: ov.updatedAt,
        config: cloneWorldConfig(ov.config),
      };
    });

    const customs = this.state.customTemplates.map((t) => ({
      ...t,
      config: cloneWorldConfig(t.config),
    }));

    return [...builtIns, ...customs];
  }

  public getTemplate(id: string): WorldTemplate | undefined {
    return this.listTemplates().find((t) => t.id === id);
  }

  public getActiveTemplateId(): string | null {
    return this.state.activeTemplateId;
  }

  public setActiveTemplateId(id: string | null): void {
    if (id !== null && !this.getTemplate(id)) {
      this.state.activeTemplateId = null;
    } else {
      this.state.activeTemplateId = id;
    }
    this.persist();
    this.emit();
  }

  /**
   * Saves changes directly to an existing template (custom or built-in via override),
   * without mutating the factory-original built-in definition.
   */
  public saveChangesToTemplate(
    id: string,
    config: WorldConfig,
    meta?: { name?: string; description?: string }
  ): WorldTemplate {
    const cleanConfig = sanitizeWorldConfig(config);
    const now = new Date().toISOString();
    const builtIn = getBuiltInTemplateDefault(id);

    if (builtIn) {
      const prev = this.state.builtInOverrides[id];
      const nextName =
        meta?.name && meta.name.trim().length > 0
          ? meta.name.trim().slice(0, 64)
          : prev?.name ?? builtIn.name;
      const nextDesc =
        typeof meta?.description === 'string'
          ? meta.description.trim().slice(0, 200)
          : prev?.description ?? builtIn.description;

      this.state.builtInOverrides[id] = {
        name: nextName,
        description: nextDesc,
        updatedAt: now,
        config: cleanConfig,
      };
      this.state.activeTemplateId = id;
      this.persist();
      this.emit();
      return this.getTemplate(id)!;
    }

    const idx = this.state.customTemplates.findIndex((t) => t.id === id);
    if (idx === -1) {
      throw new Error(`Template "${id}" not found.`);
    }

    const existing = this.state.customTemplates[idx];
    const updated: WorldTemplate = {
      ...existing,
      name:
        meta?.name && meta.name.trim().length > 0
          ? meta.name.trim().slice(0, 64)
          : existing.name,
      description:
        typeof meta?.description === 'string'
          ? meta.description.trim().slice(0, 200)
          : existing.description,
      updatedAt: now,
      config: cleanConfig,
    };
    this.state.customTemplates[idx] = updated;
    this.state.activeTemplateId = id;
    this.persist();
    this.emit();
    return {
      ...updated,
      config: cloneWorldConfig(updated.config),
    };
  }

  /**
   * Creates a new custom template from a config snapshot, leaving source templates untouched.
   */
  public saveAsNewTemplate(
    name: string,
    description: string,
    config: WorldConfig
  ): WorldTemplate {
    const cleanName = name.trim().slice(0, 64) || 'Custom Template';
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'custom';
    let candidateId = `custom-${slug}`;
    let counter = 2;
    const allIds = new Set(this.listTemplates().map((t) => t.id));
    while (allIds.has(candidateId)) {
      candidateId = `custom-${slug}-${counter}`;
      counter += 1;
    }

    const created: WorldTemplate = {
      id: candidateId,
      name: cleanName,
      description: description.trim().slice(0, 200) || 'Saved custom world preset.',
      isBuiltIn: false,
      isModified: false,
      updatedAt: new Date().toISOString(),
      config: sanitizeWorldConfig(config),
    };
    this.state.customTemplates.push(created);
    this.state.activeTemplateId = created.id;
    this.persist();
    this.emit();
    return {
      ...created,
      config: cloneWorldConfig(created.config),
    };
  }

  public renameTemplate(id: string, newName: string): WorldTemplate {
    const trimmed = newName.trim().slice(0, 64);
    if (!trimmed) {
      throw new Error('Template name cannot be empty.');
    }
    const existing = this.getTemplate(id);
    if (!existing) {
      throw new Error(`Template "${id}" not found.`);
    }
    return this.saveChangesToTemplate(id, existing.config, { name: trimmed });
  }

  public deleteTemplate(id: string): boolean {
    if (BUILTIN_TEMPLATES.some((b) => b.id === id)) {
      return false; // Built-in templates cannot be deleted; use resetBuiltInTemplate
    }
    const before = this.state.customTemplates.length;
    this.state.customTemplates = this.state.customTemplates.filter((t) => t.id !== id);
    if (this.state.customTemplates.length === before) return false;
    if (this.state.activeTemplateId === id) {
      this.state.activeTemplateId = null;
    }
    this.persist();
    this.emit();
    return true;
  }

  public resetBuiltInTemplate(id: string): WorldTemplate | undefined {
    const builtIn = getBuiltInTemplateDefault(id);
    if (!builtIn) return undefined;
    delete this.state.builtInOverrides[id];
    this.persist();
    this.emit();
    return builtIn;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
