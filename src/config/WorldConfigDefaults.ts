import {
  SHADOW_QUALITY_OPTIONS,
  ShadowQualitySize,
  WORLD_CONFIG_LIMITS,
  WORLD_CONFIG_VERSION,
  WorldConfig,
  WorldConfigSectionId,
  WorldTemplate,
} from './WorldConfigTypes';

export const DEFAULT_WORLD_CONFIG: WorldConfig = {
  version: WORLD_CONFIG_VERSION,
  lighting: {
    globalIntensity: 1.0,
    sunIntensity: 1.92,
    sunColor: '#fff5e0',
    sunAzimuthDeg: 53,
    sunElevationDeg: 47,
    ambientIntensity: 0.85,
    ambientSkyColor: '#cfe6ff',
    ambientGroundColor: '#3d5c37',
    fillIntensity: 0.42,
    fillColor: '#b9d6f2',
    regionalBalance: 0,
    nightEmissiveFactor: 0,
    shadowsEnabled: true,
    shadowQuality: 2048,
    shadowRange: 980,
    shadowBias: -0.0004,
  },
  environment: {
    skyTopColor: '#6ba4df',
    skyHorizonColor: '#b6d6ec',
    skyGroundBounceColor: '#506f47',
    envIntensity: 0.45,
    sunGlowStrength: 0.22,
  },
  atmosphere: {
    fogEnabled: true,
    fogColor: '#b6d6ec',
    fogDensity: 0.00032,
    waterColor: '#175b6f',
    waterOpacity: 0.91,
    waterRoughness: 0.4,
  },
  terrain: {
    grassBaseColor: '#547f4a',
    hillTintColor: '#3e633a',
    bankTintColor: '#4a6645',
    terrainRoughness: 0.97,
    foliageColor: '#427141',
    treeDensity: 1.0,
    treeScale: 1.0,
    roadAsphaltShade: 1.0,
  },
  rendering: {
    toneMappingExposure: 1.05,
    pixelRatioCap: 2.0,
    syncOfflineLightingWithWorld: true,
  },
};

export function cloneWorldConfig(config: WorldConfig): WorldConfig {
  return {
    version: config.version,
    lighting: { ...config.lighting },
    environment: { ...config.environment },
    atmosphere: { ...config.atmosphere },
    terrain: { ...config.terrain },
    rendering: { ...config.rendering },
  };
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function clampConfigNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function sanitizeShadowQuality(value: unknown, fallback: ShadowQualitySize): ShadowQualitySize {
  if (typeof value === 'number' && (SHADOW_QUALITY_OPTIONS as readonly number[]).includes(value)) {
    return value as ShadowQualitySize;
  }
  return fallback;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates, migrates, and clamps partial or legacy payloads cleanly into a safe WorldConfig.
 */
export function sanitizeWorldConfig(
  raw: unknown,
  base: WorldConfig = DEFAULT_WORLD_CONFIG
): WorldConfig {
  const src = isPlainObject(raw) ? raw : {};
  const srcL = isPlainObject(src.lighting) ? src.lighting : {};
  const srcE = isPlainObject(src.environment) ? src.environment : {};
  const srcA = isPlainObject(src.atmosphere) ? src.atmosphere : {};
  const srcT = isPlainObject(src.terrain) ? src.terrain : {};
  const srcR = isPlainObject(src.rendering) ? src.rendering : {};

  const limL = WORLD_CONFIG_LIMITS.lighting;
  const limE = WORLD_CONFIG_LIMITS.environment;
  const limA = WORLD_CONFIG_LIMITS.atmosphere;
  const limT = WORLD_CONFIG_LIMITS.terrain;
  const limR = WORLD_CONFIG_LIMITS.rendering;

  return {
    version: WORLD_CONFIG_VERSION,
    lighting: {
      globalIntensity: clampConfigNumber(srcL.globalIntensity, limL.globalIntensity.min, limL.globalIntensity.max, base.lighting.globalIntensity),
      sunIntensity: clampConfigNumber(srcL.sunIntensity, limL.sunIntensity.min, limL.sunIntensity.max, base.lighting.sunIntensity),
      sunColor: sanitizeHexColor(srcL.sunColor, base.lighting.sunColor),
      sunAzimuthDeg: clampConfigNumber(srcL.sunAzimuthDeg, limL.sunAzimuthDeg.min, limL.sunAzimuthDeg.max, base.lighting.sunAzimuthDeg),
      sunElevationDeg: clampConfigNumber(srcL.sunElevationDeg, limL.sunElevationDeg.min, limL.sunElevationDeg.max, base.lighting.sunElevationDeg),
      ambientIntensity: clampConfigNumber(srcL.ambientIntensity, limL.ambientIntensity.min, limL.ambientIntensity.max, base.lighting.ambientIntensity),
      ambientSkyColor: sanitizeHexColor(srcL.ambientSkyColor, base.lighting.ambientSkyColor),
      ambientGroundColor: sanitizeHexColor(srcL.ambientGroundColor, base.lighting.ambientGroundColor),
      fillIntensity: clampConfigNumber(srcL.fillIntensity, limL.fillIntensity.min, limL.fillIntensity.max, base.lighting.fillIntensity),
      fillColor: sanitizeHexColor(srcL.fillColor, base.lighting.fillColor),
      regionalBalance: clampConfigNumber(srcL.regionalBalance, limL.regionalBalance.min, limL.regionalBalance.max, base.lighting.regionalBalance),
      nightEmissiveFactor: clampConfigNumber(srcL.nightEmissiveFactor, limL.nightEmissiveFactor.min, limL.nightEmissiveFactor.max, base.lighting.nightEmissiveFactor),
      shadowsEnabled: typeof srcL.shadowsEnabled === 'boolean' ? srcL.shadowsEnabled : base.lighting.shadowsEnabled,
      shadowQuality: sanitizeShadowQuality(srcL.shadowQuality, base.lighting.shadowQuality),
      shadowRange: clampConfigNumber(srcL.shadowRange, limL.shadowRange.min, limL.shadowRange.max, base.lighting.shadowRange),
      shadowBias: clampConfigNumber(srcL.shadowBias, limL.shadowBias.min, limL.shadowBias.max, base.lighting.shadowBias),
    },
    environment: {
      skyTopColor: sanitizeHexColor(srcE.skyTopColor, base.environment.skyTopColor),
      skyHorizonColor: sanitizeHexColor(srcE.skyHorizonColor, base.environment.skyHorizonColor),
      skyGroundBounceColor: sanitizeHexColor(srcE.skyGroundBounceColor, base.environment.skyGroundBounceColor),
      envIntensity: clampConfigNumber(srcE.envIntensity, limE.envIntensity.min, limE.envIntensity.max, base.environment.envIntensity),
      sunGlowStrength: clampConfigNumber(srcE.sunGlowStrength, limE.sunGlowStrength.min, limE.sunGlowStrength.max, base.environment.sunGlowStrength),
    },
    atmosphere: {
      fogEnabled: typeof srcA.fogEnabled === 'boolean' ? srcA.fogEnabled : base.atmosphere.fogEnabled,
      fogColor: sanitizeHexColor(srcA.fogColor, base.atmosphere.fogColor),
      fogDensity: clampConfigNumber(srcA.fogDensity, limA.fogDensity.min, limA.fogDensity.max, base.atmosphere.fogDensity),
      waterColor: sanitizeHexColor(srcA.waterColor, base.atmosphere.waterColor),
      waterOpacity: clampConfigNumber(srcA.waterOpacity, limA.waterOpacity.min, limA.waterOpacity.max, base.atmosphere.waterOpacity),
      waterRoughness: clampConfigNumber(srcA.waterRoughness, limA.waterRoughness.min, limA.waterRoughness.max, base.atmosphere.waterRoughness),
    },
    terrain: {
      grassBaseColor: sanitizeHexColor(srcT.grassBaseColor, base.terrain.grassBaseColor),
      hillTintColor: sanitizeHexColor(srcT.hillTintColor, base.terrain.hillTintColor),
      bankTintColor: sanitizeHexColor(srcT.bankTintColor, base.terrain.bankTintColor),
      terrainRoughness: clampConfigNumber(srcT.terrainRoughness, limT.terrainRoughness.min, limT.terrainRoughness.max, base.terrain.terrainRoughness),
      foliageColor: sanitizeHexColor(srcT.foliageColor, base.terrain.foliageColor),
      treeDensity: clampConfigNumber(srcT.treeDensity, limT.treeDensity.min, limT.treeDensity.max, base.terrain.treeDensity),
      treeScale: clampConfigNumber(srcT.treeScale, limT.treeScale.min, limT.treeScale.max, base.terrain.treeScale),
      roadAsphaltShade: clampConfigNumber(srcT.roadAsphaltShade, limT.roadAsphaltShade.min, limT.roadAsphaltShade.max, base.terrain.roadAsphaltShade),
    },
    rendering: {
      toneMappingExposure: clampConfigNumber(srcR.toneMappingExposure, limR.toneMappingExposure.min, limR.toneMappingExposure.max, base.rendering.toneMappingExposure),
      pixelRatioCap: clampConfigNumber(srcR.pixelRatioCap, limR.pixelRatioCap.min, limR.pixelRatioCap.max, base.rendering.pixelRatioCap),
      syncOfflineLightingWithWorld:
        typeof srcR.syncOfflineLightingWithWorld === 'boolean'
          ? srcR.syncOfflineLightingWithWorld
          : base.rendering.syncOfflineLightingWithWorld,
    },
  };
}

export function resetConfigSection(config: WorldConfig, section: WorldConfigSectionId): WorldConfig {
  const next = cloneWorldConfig(config);
  const def = cloneWorldConfig(DEFAULT_WORLD_CONFIG);
  if (section === 'lighting') next.lighting = def.lighting;
  else if (section === 'environment') next.environment = def.environment;
  else if (section === 'atmosphere') next.atmosphere = def.atmosphere;
  else if (section === 'terrain') next.terrain = def.terrain;
  else if (section === 'rendering') next.rendering = def.rendering;
  return next;
}

export function worldConfigsEqual(a: WorldConfig, b: WorldConfig): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Applies a daylight or moonlit-night lighting/sky/fog preset while preserving
 * the user's custom terrain, foliage, water roughness, and rendering preferences.
 */
export function applyTimeOfDayToConfig(config: WorldConfig, isNight: boolean): WorldConfig {
  const next = cloneWorldConfig(config);
  const nightTemplate = BUILTIN_TEMPLATES.find((t) => t.id === 'moonlit-night')!.config;
  const source = isNight ? nightTemplate : DEFAULT_WORLD_CONFIG;

  next.lighting = {
    ...source.lighting,
    shadowsEnabled: next.lighting.shadowsEnabled,
    shadowQuality: next.lighting.shadowQuality,
    shadowRange: next.lighting.shadowRange,
    shadowBias: next.lighting.shadowBias,
    regionalBalance: next.lighting.regionalBalance,
  };
  next.environment = { ...source.environment };
  next.atmosphere = {
    ...next.atmosphere,
    fogColor: source.atmosphere.fogColor,
    fogDensity: source.atmosphere.fogDensity,
  };
  return next;
}

const BUILTIN_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const BUILTIN_TEMPLATES: readonly WorldTemplate[] = [
  {
    id: 'default-daylight',
    name: 'Clear Daylight',
    description: 'Crisp midday Mediterranean light across both riverbanks with balanced shadows and lush green meadows.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: cloneWorldConfig(DEFAULT_WORLD_CONFIG),
  },
  {
    id: 'golden-sunset',
    name: 'Golden Sunset',
    description: 'Warm low-angle amber sun, soft dusk horizon haze, and subtle twilight lantern warmth.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 1.0,
        sunIntensity: 2.15,
        sunColor: '#ffbf7a',
        sunAzimuthDeg: -108,
        sunElevationDeg: 18,
        ambientIntensity: 0.72,
        ambientSkyColor: '#e8b4a0',
        ambientGroundColor: '#3f3d2f',
        fillIntensity: 0.44,
        fillColor: '#8ba8d8',
        regionalBalance: 0,
        nightEmissiveFactor: 0.42,
      },
      environment: {
        skyTopColor: '#4c71a8',
        skyHorizonColor: '#e8b893',
        skyGroundBounceColor: '#56593d',
        envIntensity: 0.42,
        sunGlowStrength: 0.48,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: '#dfb595',
        fogDensity: 0.00044,
        waterColor: '#1f5368',
        waterOpacity: 0.92,
        waterRoughness: 0.34,
      },
      terrain: {
        grassBaseColor: '#5d7c42',
        hillTintColor: '#445c36',
        bankTintColor: '#526242',
        foliageColor: '#4e6f3a',
      },
      rendering: {
        toneMappingExposure: 1.1,
      },
    }),
  },
  {
    id: 'moonlit-night',
    name: 'Moonlit Night',
    description: 'Cool silver moonlight with glowing windows, street lamps, lighthouse beacon, and bridge LED illumination.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 0.95,
        sunIntensity: 0.48,
        sunColor: '#86b0f5',
        sunAzimuthDeg: -125,
        sunElevationDeg: 38,
        ambientIntensity: 0.34,
        ambientSkyColor: '#304a78',
        ambientGroundColor: '#18241d',
        fillIntensity: 0.18,
        fillColor: '#4d6ea3',
        regionalBalance: 0,
        nightEmissiveFactor: 1.0,
      },
      environment: {
        skyTopColor: '#0b1529',
        skyHorizonColor: '#111e38',
        skyGroundBounceColor: '#19261d',
        envIntensity: 0.14,
        sunGlowStrength: 0.1,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: '#111e38',
        fogDensity: 0.00046,
        waterColor: '#123e54',
        waterOpacity: 0.93,
        waterRoughness: 0.32,
      },
      rendering: {
        toneMappingExposure: 1.05,
      },
    }),
  },
  {
    id: 'overcast-mist',
    name: 'Soft Overcast Mist',
    description: 'Diffused cloud-filtered skylight, gentle river mist, muted reflections, and soft atmospheric depth.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 0.95,
        sunIntensity: 1.05,
        sunColor: '#e4ebf2',
        sunAzimuthDeg: 30,
        sunElevationDeg: 58,
        ambientIntensity: 1.15,
        ambientSkyColor: '#cad6e0',
        ambientGroundColor: '#465c4a',
        fillIntensity: 0.56,
        fillColor: '#c3d0dc',
        nightEmissiveFactor: 0.12,
      },
      environment: {
        skyTopColor: '#8da2b5',
        skyHorizonColor: '#c3d0db',
        skyGroundBounceColor: '#4d5e4c',
        envIntensity: 0.5,
        sunGlowStrength: 0.06,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: '#c0cdd8',
        fogDensity: 0.00068,
        waterColor: '#295763',
        waterOpacity: 0.9,
        waterRoughness: 0.52,
      },
      terrain: {
        grassBaseColor: '#4f7349',
        hillTintColor: '#3c593d',
        bankTintColor: '#476148',
        foliageColor: '#3e6640',
      },
    }),
  },
  {
    id: 'verdant-highland',
    name: 'Verdant Highland',
    description: 'Rich alpine greens, dense vibrant groves, crystal turquoise river water, and crisp high-noon sun.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 1.05,
        sunIntensity: 2.08,
        sunColor: '#fff9ea',
        sunAzimuthDeg: 70,
        sunElevationDeg: 62,
        ambientIntensity: 0.9,
        ambientSkyColor: '#bfe3ff',
        ambientGroundColor: '#396133',
        fillIntensity: 0.45,
        fillColor: '#aad3f5',
      },
      environment: {
        skyTopColor: '#4c94df',
        skyHorizonColor: '#b2ddf2',
        skyGroundBounceColor: '#436e3b',
        envIntensity: 0.48,
        sunGlowStrength: 0.2,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: '#b5dff2',
        fogDensity: 0.00024,
        waterColor: '#116d7d',
        waterOpacity: 0.88,
        waterRoughness: 0.3,
      },
      terrain: {
        grassBaseColor: '#4c8644',
        hillTintColor: '#346334',
        bankTintColor: '#416c3e',
        foliageColor: '#35743c',
        treeDensity: 1.0,
        treeScale: 1.15,
      },
    }),
  },
];

export function getBuiltInTemplateDefault(id: string): WorldTemplate | undefined {
  const found = BUILTIN_TEMPLATES.find((t) => t.id === id);
  if (!found) return undefined;
  return {
    ...found,
    isModified: false,
    config: cloneWorldConfig(found.config),
  };
}
