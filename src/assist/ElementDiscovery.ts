import {
  ElementAnimationSettings,
  ElementFactory,
  ElementInteractionSettings,
  ElementManifest,
  ElementMetadata,
  ElementModuleDefinition,
  ElementRole,
  ElementSeedBlueprint,
  ErrorCategory,
  ErrorStage,
  FootprintSize,
  LifecycleStage,
  RegionId,
} from '../api/APIContract';

export interface DiscoveredPluginDescriptor {
  type: string;
  label: string;
  description: string;
  role?: ElementRole;
  infrastructureSlot?: string;
  defaultVariant: string;
  variants: string[];
  defaultFootprint: FootprintSize;
  defaultColor: string;
  defaultAccentColor: string;
  animation?: ElementAnimationSettings;
  interaction?: ElementInteractionSettings;
  metadata?: ElementMetadata;
  filename: string;
  modulePath: string;
  language: 'ts' | 'js';
  factory: ElementFactory;
}

export interface DiscoveredSeedEntry {
  blueprint: ElementSeedBlueprint & {
    id: string;
    type: string;
    requestedZone?: string;
    requestedCoordinates?: { x: number; z: number };
  };
  descriptor: DiscoveredPluginDescriptor;
}

export interface DiscoveryIssue {
  elementId?: string;
  filename: string;
  modulePath: string;
  stage: ErrorStage;
  category: ErrorCategory;
  reason: string;
  stack?: string;
}

export interface DiscoveredModuleRecord {
  modulePath: string;
  filename: string;
  language: 'ts' | 'js';
  type?: string;
  elementId?: string;
  status: Extract<LifecycleStage, 'DISCOVERED' | 'LOADED' | 'READY' | 'DISABLED' | 'FAILED'>;
  descriptor?: DiscoveredPluginDescriptor;
  error?: DiscoveryIssue;
}

export interface DiscoveryResult {
  modules: DiscoveredModuleRecord[];
  catalog: Record<string, DiscoveredPluginDescriptor>;
  seeds: DiscoveredSeedEntry[];
  issues: DiscoveryIssue[];
}

function extractFilename(modulePath: string): string {
  const parts = modulePath.split('/');
  return parts[parts.length - 1] || modulePath;
}

function inferLanguage(filename: string): 'ts' | 'js' {
  return filename.toLowerCase().endsWith('.js') ? 'js' : 'ts';
}

function slugifyFilename(filename: string): string {
  return filename
    .replace(/\.(ts|js|tsx|jsx)$/i, '')
    .replace(/Element$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toTitleCase(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function isSharedFlagged(resource: unknown): boolean {
  return Boolean(
    resource &&
      typeof resource === 'object' &&
      (resource as Record<string, unknown>).__twinBankSharedResource
  );
}

/**
 * Engine-agnostic duck-typed cleanup fallback if a simple `build()` element
 * omits an explicit `dispose()` hook.
 */
function fallbackDisposeRenderable(renderable: unknown): void {
  if (!renderable || typeof renderable !== 'object') return;
  const obj = renderable as {
    traverse?: (cb: (child: unknown) => void) => void;
    clear?: () => void;
  };
  if (typeof obj.traverse === 'function') {
    obj.traverse((child) => {
      if (!child || typeof child !== 'object') return;
      const mesh = child as {
        geometry?: { dispose?: () => void };
        material?: unknown;
      };
      if (mesh.geometry && !isSharedFlagged(mesh.geometry) && typeof mesh.geometry.dispose === 'function') {
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [];
      for (const mat of mats) {
        if (!mat || typeof mat !== 'object' || isSharedFlagged(mat)) continue;
        for (const val of Object.values(mat as Record<string, unknown>)) {
          if (
            val &&
            typeof val === 'object' &&
            !isSharedFlagged(val) &&
            typeof (val as { dispose?: unknown }).dispose === 'function' &&
            'image' in (val as Record<string, unknown>)
          ) {
            (val as { dispose: () => void }).dispose();
          }
        }
        if (typeof (mat as { dispose?: unknown }).dispose === 'function') {
          (mat as { dispose: () => void }).dispose();
        }
      }
    });
  }
  if (typeof obj.clear === 'function') {
    obj.clear();
  }
}

function resolveModuleDefinition(rawModule: unknown): ElementModuleDefinition | null {
  if (!rawModule || typeof rawModule !== 'object') {
    return null;
  }
  const mod = rawModule as Record<string, unknown>;
  const candidate = mod.default ?? mod.element ?? rawModule;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return null;
  }
  return candidate as ElementModuleDefinition;
}

function normalizeFactory(def: ElementModuleDefinition, filename: string): ElementFactory {
  if (typeof def.create === 'function') {
    return (manifest: ElementManifest) => {
      const instance = def.create!(manifest);
      if (!instance || typeof instance !== 'object') {
        throw new Error(`Element "${filename}" create() did not return an ElementInstance object.`);
      }
      return instance;
    };
  }

  if (typeof def.build === 'function') {
    return (manifest: ElementManifest) => {
      let builtRoot: unknown = null;
      return {
        id: manifest.id,
        build(context) {
          builtRoot = def.build!(context);
          return builtRoot;
        },
        mount: typeof def.mount === 'function' ? (ctx) => def.mount!(ctx) : undefined,
        update:
          typeof def.update === 'function'
            ? (dt, elapsed, env) => def.update!(dt, elapsed, env)
            : undefined,
        evaluateAt:
          typeof def.evaluateAt === 'function'
            ? (timeSeconds, env) => def.evaluateAt!(timeSeconds, env)
            : undefined,
        onVisibilityChange:
          typeof def.onVisibilityChange === 'function'
            ? (visible) => def.onVisibilityChange!(visible)
            : undefined,
        getAnimationState:
          typeof def.getAnimationState === 'function'
            ? () => def.getAnimationState!()
            : undefined,
        onInteract: typeof def.onInteract === 'function' ? (action) => def.onInteract!(action) : undefined,
        onDisable: typeof def.onDisable === 'function' ? () => def.onDisable!() : undefined,
        dispose() {
          if (typeof def.dispose === 'function') {
            def.dispose();
          } else {
            fallbackDisposeRenderable(builtRoot);
          }
          builtRoot = null;
        },
        getStats: typeof def.getStats === 'function' ? () => def.getStats!() : undefined,
      };
    };
  }

  throw new Error(
    `Element module "${filename}" must export a default object with either "create(manifest)" or "build(context)".`
  );
}

/**
 * Pure discovery processor that normalizes, validates, and deduplicates
 * element modules without touching Core or Three.js.
 */
export function processDiscoveredModules(
  moduleMap: Record<string, unknown>
): DiscoveryResult {
  const modules: DiscoveredModuleRecord[] = [];
  const catalog: Record<string, DiscoveredPluginDescriptor> = {};
  const seeds: DiscoveredSeedEntry[] = [];
  const issues: DiscoveryIssue[] = [];

  const seenTypes = new Map<string, string>(); // type -> filename
  const seenSeedIds = new Map<string, string>(); // id -> filename

  const sortedEntries = Object.entries(moduleMap).sort(([a], [b]) => a.localeCompare(b));

  for (const [modulePath, rawModule] of sortedEntries) {
    const filename = extractFilename(modulePath);
    const language = inferLanguage(filename);

    try {
      const def = resolveModuleDefinition(rawModule);
      if (!def) {
        const issue: DiscoveryIssue = {
          filename,
          modulePath,
          stage: 'Contract',
          category: 'Contract error',
          reason: `Element module "${filename}" does not export a valid default element definition object.`,
        };
        issues.push(issue);
        modules.push({ modulePath, filename, language, status: 'FAILED', error: issue });
        continue;
      }

      const rawType = (def.type || def.id || slugifyFilename(filename) || '').trim();
      if (!rawType) {
        const issue: DiscoveryIssue = {
          filename,
          modulePath,
          stage: 'Contract',
          category: 'Contract error',
          reason: `Element module "${filename}" is missing a valid "type" or "id".`,
        };
        issues.push(issue);
        modules.push({ modulePath, filename, language, status: 'FAILED', error: issue });
        continue;
      }

      if (def.disabled) {
        modules.push({
          modulePath,
          filename,
          language,
          type: rawType,
          elementId: def.id,
          status: 'DISABLED',
        });
        continue;
      }

      const existingOwner = seenTypes.get(rawType);
      if (existingOwner) {
        const issue: DiscoveryIssue = {
          elementId: def.id,
          filename,
          modulePath,
          stage: 'Contract',
          category: 'Contract error',
          reason: `Duplicate element type "${rawType}" in "${filename}" (already registered by "${existingOwner}").`,
        };
        issues.push(issue);
        modules.push({
          modulePath,
          filename,
          language,
          type: rawType,
          elementId: def.id,
          status: 'FAILED',
          error: issue,
        });
        continue;
      }

      const factory = normalizeFactory(def, filename);
      const label = (def.label || def.name || toTitleCase(rawType)).trim();
      const defaultVariant = def.defaultVariant || def.variant || def.variants?.[0] || 'standard';
      const variants =
        Array.isArray(def.variants) && def.variants.length > 0 ? [...def.variants] : [defaultVariant];
      const defaultFootprint = def.defaultFootprint ?? def.footprint ?? { width: 4.8, depth: 4.8 };

      if (defaultFootprint.width <= 0 || defaultFootprint.depth <= 0) {
        const issue: DiscoveryIssue = {
          elementId: def.id,
          filename,
          modulePath,
          stage: 'Contract',
          category: 'Contract error',
          reason: `Element "${filename}" declared invalid footprint (${defaultFootprint.width}x${defaultFootprint.depth}).`,
        };
        issues.push(issue);
        modules.push({
          modulePath,
          filename,
          language,
          type: rawType,
          elementId: def.id,
          status: 'FAILED',
          error: issue,
        });
        continue;
      }

      const descriptor: DiscoveredPluginDescriptor = {
        type: rawType,
        label,
        description: def.description || `${label} plugin (${filename})`,
        role: def.role,
        infrastructureSlot: def.infrastructureSlot,
        defaultVariant,
        variants,
        defaultFootprint: { ...defaultFootprint },
        defaultColor: def.defaultColor || def.color || '#d8b48a',
        defaultAccentColor: def.defaultAccentColor || def.accentColor || '#9a3412',
        animation: def.animation ? { ...def.animation } : undefined,
        interaction: def.interaction
          ? {
              ...def.interaction,
              actions: def.interaction.actions ? def.interaction.actions.map((a) => ({ ...a })) : undefined,
            }
          : undefined,
        metadata: def.metadata ? { ...def.metadata } : undefined,
        filename,
        modulePath,
        language,
        factory,
      };

      // Validate explicit IDs & seed instances for duplicates before committing
      const candidateSeeds: DiscoveredSeedEntry[] = [];
      if (Array.isArray(def.instances) && def.instances.length > 0) {
        for (let idx = 0; idx < def.instances.length; idx++) {
          const inst = def.instances[idx];
          const seedId = (inst.id || `${rawType}-${idx + 1}`).trim();
          const prevFile = seenSeedIds.get(seedId);
          if (prevFile) {
            const dupIssue: DiscoveryIssue = {
              elementId: seedId,
              filename,
              modulePath,
              stage: 'Contract',
              category: 'Contract error',
              reason: `Duplicate element ID "${seedId}" in "${filename}" (already claimed by "${prevFile}").`,
            };
            issues.push(dupIssue);
            continue;
          }
          seenSeedIds.set(seedId, filename);
          candidateSeeds.push({
            descriptor,
            blueprint: {
              ...inst,
              id: seedId,
              type: rawType,
              role: inst.role ?? def.role,
              infrastructureSlot: inst.infrastructureSlot ?? def.infrastructureSlot,
              footprint: inst.footprint ?? { ...descriptor.defaultFootprint },
            },
          });
        }
      } else if (def.region && def.autoSpawn !== false) {
        const seedId = (def.id || `${rawType}-01`).trim();
        const prevFile = seenSeedIds.get(seedId);
        if (prevFile) {
          const dupIssue: DiscoveryIssue = {
            elementId: seedId,
            filename,
            modulePath,
            stage: 'Contract',
            category: 'Contract error',
            reason: `Duplicate element ID "${seedId}" in "${filename}" (already claimed by "${prevFile}").`,
          };
          issues.push(dupIssue);
          modules.push({
            modulePath,
            filename,
            language,
            type: rawType,
            elementId: seedId,
            status: 'FAILED',
            error: dupIssue,
          });
          continue;
        }
        seenSeedIds.set(seedId, filename);
        candidateSeeds.push({
          descriptor,
          blueprint: {
            id: seedId,
            type: rawType,
            name: def.name || label,
            region: def.region as RegionId,
            role: def.role,
            infrastructureSlot: def.infrastructureSlot,
            variant: def.variant || defaultVariant,
            color: def.color || descriptor.defaultColor,
            accentColor: def.accentColor || descriptor.defaultAccentColor,
            size: def.size || 'medium',
            footprint: { ...descriptor.defaultFootprint },
            requestedZone: def.requestedZone,
            requestedCoordinates: def.requestedCoordinates,
            source: `Auto-discovered from ${filename}`,
          },
        });
      }

      seenTypes.set(rawType, filename);
      catalog[rawType] = descriptor;
      seeds.push(...candidateSeeds);
      modules.push({
        modulePath,
        filename,
        language,
        type: rawType,
        elementId: def.id,
        status: 'READY',
        descriptor,
      });
    } catch (err) {
      const issue: DiscoveryIssue = {
        filename,
        modulePath,
        stage: 'Contract',
        category: 'Contract error',
        reason: err instanceof Error ? err.message : `Failed to load element module "${filename}".`,
        stack: err instanceof Error ? err.stack : undefined,
      };
      issues.push(issue);
      modules.push({
        modulePath,
        filename,
        language,
        status: 'FAILED',
        error: issue,
      });
    }
  }

  return { modules, catalog, seeds, issues };
}

/**
 * Vite build-time element auto-discovery across `src/elements/`.
 * Discovers both `.ts` and `.js` element modules automatically on build.
 * Note: In non-Vite Node test contexts (`tsx --test`), `import.meta.glob` is
 * undefined, so tests pass module maps directly into `processDiscoveredModules`
 * or `Assist.discoverFromModules(...)`.
 */
export function discoverViteElementModules(): Record<string, unknown> {
  try {
    return import.meta.glob(
      [
        '../elements/**/*.{ts,js}',
        '!../elements/shared/**',
        '!../elements/**/*.test.{ts,js}',
        '!../elements/**/*.d.ts',
      ],
      { eager: true }
    );
  } catch {
    return {};
  }
}
