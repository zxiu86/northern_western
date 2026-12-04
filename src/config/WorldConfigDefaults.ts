import {
  SHADOW_QUALITY_OPTIONS,
  ShadowQualitySize,
  WORLD_CONFIG_LIMITS,
  WORLD_CONFIG_VERSION,
  WorldConfig,
  WorldConfigSectionId,
  WorldTemplate,
} from './WorldConfigTypes';
import { WORLD_PALETTE } from './WorldPalette';

export const DEFAULT_WORLD_CONFIG: WorldConfig = {
  version: WORLD_CONFIG_VERSION,
  lighting: {
    globalIntensity: 1.0,
    sunIntensity: 2.38,
    sunColor: WORLD_PALETTE.lighting.sunset.sunColor,
    sunAzimuthDeg: -108,
    sunElevationDeg: 13,
    ambientIntensity: 0.78,
    ambientSkyColor: WORLD_PALETTE.lighting.sunset.ambientSkyColor,
    ambientGroundColor: WORLD_PALETTE.lighting.sunset.ambientGroundColor,
    fillIntensity: 0.52,
    fillColor: WORLD_PALETTE.lighting.sunset.fillColor,
    regionalBalance: 0,
    nightEmissiveFactor: 0,
    shadowsEnabled: true,
    shadowQuality: 2048,
    shadowRange: 1350,
    shadowBias: -0.00035,
  },
  environment: {
    skyTopColor: WORLD_PALETTE.lighting.sunset.skyTopColor,
    skyHorizonColor: WORLD_PALETTE.lighting.sunset.skyHorizonColor,
    skyGroundBounceColor: WORLD_PALETTE.lighting.sunset.skyGroundBounceColor,
    envIntensity: 0.58,
    sunGlowStrength: 0.72,
  },
  atmosphere: {
    fogEnabled: true,
    fogColor: WORLD_PALETTE.lighting.sunset.fogColor,
    fogDensity: 0.00026,
    waterColor: WORLD_PALETTE.water.sunsetChannel,
    waterOpacity: 0.92,
    waterRoughness: 0.28,
  },
  terrain: {
    grassBaseColor: WORLD_PALETTE.terrain.meadowBase,
    hillTintColor: WORLD_PALETTE.terrain.highlandMeadow,
    bankTintColor: WORLD_PALETTE.terrain.bankMoss,
    terrainRoughness: WORLD_PALETTE.terrain.defaultRoughness,
    foliageColor: WORLD_PALETTE.foliage.baseFoliage,
    treeDensity: 0,
    treeScale: 1.0,
    roadAsphaltShade: 1.0,
  },
  rendering: {
    toneMappingExposure: 1.08,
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
    description: 'Balanced midday sunlight across South River City, the river valley, and the northern international expressway.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 1.0,
        sunIntensity: 1.88,
        sunColor: WORLD_PALETTE.lighting.daylight.sunColor,
        sunAzimuthDeg: 48,
        sunElevationDeg: 50,
        ambientIntensity: 0.92,
        ambientSkyColor: WORLD_PALETTE.lighting.daylight.ambientSkyColor,
        ambientGroundColor: WORLD_PALETTE.lighting.daylight.ambientGroundColor,
        fillIntensity: 0.46,
        fillColor: WORLD_PALETTE.lighting.daylight.fillColor,
        regionalBalance: 0,
        nightEmissiveFactor: 0,
      },
      environment: {
        skyTopColor: WORLD_PALETTE.lighting.daylight.skyTopColor,
        skyHorizonColor: WORLD_PALETTE.lighting.daylight.skyHorizonColor,
        skyGroundBounceColor: WORLD_PALETTE.lighting.daylight.skyGroundBounceColor,
        envIntensity: 0.48,
        sunGlowStrength: 0.14,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: WORLD_PALETTE.lighting.daylight.fogColor,
        fogDensity: 0.00024,
        waterColor: WORLD_PALETTE.water.deepChannel,
        waterOpacity: 0.91,
        waterRoughness: 0.38,
      },
      rendering: {
        toneMappingExposure: 1.04,
      },
    }),
  },
  {
    id: 'golden-sunset',
    name: 'Golden Sunset',
    description: 'Warm low-angle amber sun, twilight rose-indigo gradient sky, and glowing dusk cityscape warmth.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 1.0,
        sunIntensity: 2.42,
        sunColor: WORLD_PALETTE.lighting.sunset.sunColor,
        sunAzimuthDeg: -108,
        sunElevationDeg: 13,
        ambientIntensity: 0.78,
        ambientSkyColor: WORLD_PALETTE.lighting.sunset.ambientSkyColor,
        ambientGroundColor: WORLD_PALETTE.lighting.sunset.ambientGroundColor,
        fillIntensity: 0.52,
        fillColor: WORLD_PALETTE.lighting.sunset.fillColor,
        regionalBalance: 0,
        nightEmissiveFactor: 0.54,
      },
      environment: {
        skyTopColor: WORLD_PALETTE.lighting.sunset.skyTopColor,
        skyHorizonColor: WORLD_PALETTE.lighting.sunset.skyHorizonColor,
        skyGroundBounceColor: WORLD_PALETTE.lighting.sunset.skyGroundBounceColor,
        envIntensity: 0.58,
        sunGlowStrength: 0.72,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: WORLD_PALETTE.lighting.sunset.fogColor,
        fogDensity: 0.00026,
        waterColor: WORLD_PALETTE.water.sunsetChannel,
        waterOpacity: 0.92,
        waterRoughness: 0.28,
      },
      terrain: {
        grassBaseColor: '#5c7c48',
        hillTintColor: '#455c39',
        bankTintColor: '#526544',
        foliageColor: '#4a6b3b',
      },
      rendering: {
        toneMappingExposure: 1.08,
      },
    }),
  },
  {
    id: 'moonlit-night',
    name: 'Moonlit Night',
    description: 'Cool silver moonlight with glowing building windows and bridge architectural illumination.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 1.04,
        sunIntensity: 0.84,
        sunColor: WORLD_PALETTE.lighting.moonlight.sunColor,
        sunAzimuthDeg: -125,
        sunElevationDeg: 40,
        ambientIntensity: 0.62,
        ambientSkyColor: WORLD_PALETTE.lighting.moonlight.ambientSkyColor,
        ambientGroundColor: WORLD_PALETTE.lighting.moonlight.ambientGroundColor,
        fillIntensity: 0.36,
        fillColor: WORLD_PALETTE.lighting.moonlight.fillColor,
        regionalBalance: 0,
        nightEmissiveFactor: 1.0,
      },
      environment: {
        skyTopColor: WORLD_PALETTE.lighting.moonlight.skyTopColor,
        skyHorizonColor: WORLD_PALETTE.lighting.moonlight.skyHorizonColor,
        skyGroundBounceColor: WORLD_PALETTE.lighting.moonlight.skyGroundBounceColor,
        envIntensity: 0.28,
        sunGlowStrength: 0.1,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: WORLD_PALETTE.lighting.moonlight.fogColor,
        fogDensity: 0.00036,
        waterColor: WORLD_PALETTE.water.nightChannel,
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
        globalIntensity: 0.96,
        sunIntensity: 1.1,
        sunColor: WORLD_PALETTE.lighting.overcast.sunColor,
        sunAzimuthDeg: 30,
        sunElevationDeg: 58,
        ambientIntensity: 1.15,
        ambientSkyColor: WORLD_PALETTE.lighting.overcast.ambientSkyColor,
        ambientGroundColor: WORLD_PALETTE.lighting.overcast.ambientGroundColor,
        fillIntensity: 0.56,
        fillColor: WORLD_PALETTE.lighting.overcast.fillColor,
        nightEmissiveFactor: 0.12,
      },
      environment: {
        skyTopColor: WORLD_PALETTE.lighting.overcast.skyTopColor,
        skyHorizonColor: WORLD_PALETTE.lighting.overcast.skyHorizonColor,
        skyGroundBounceColor: WORLD_PALETTE.lighting.overcast.skyGroundBounceColor,
        envIntensity: 0.5,
        sunGlowStrength: 0.06,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: WORLD_PALETTE.lighting.overcast.fogColor,
        fogDensity: 0.00054,
        waterColor: WORLD_PALETTE.water.overcastChannel,
        waterOpacity: 0.9,
        waterRoughness: 0.5,
      },
      terrain: {
        grassBaseColor: '#54784d',
        hillTintColor: '#426041',
        bankTintColor: '#4b654c',
        foliageColor: '#416943',
      },
    }),
  },
  {
    id: 'verdant-highland',
    name: 'Verdant Highland',
    description: 'Natural rich valley greens, clear turquoise river water, and crisp high-noon sun across the entire terrain.',
    isBuiltIn: true,
    updatedAt: BUILTIN_TIMESTAMP,
    config: sanitizeWorldConfig({
      lighting: {
        globalIntensity: 1.02,
        sunIntensity: 2.02,
        sunColor: '#fff9ea',
        sunAzimuthDeg: 65,
        sunElevationDeg: 62,
        ambientIntensity: 0.92,
        ambientSkyColor: '#c3e4ff',
        ambientGroundColor: '#44683e',
        fillIntensity: 0.46,
        fillColor: '#b0d6f6',
      },
      environment: {
        skyTopColor: '#5596d9',
        skyHorizonColor: '#b4dcf0',
        skyGroundBounceColor: '#4d7344',
        envIntensity: 0.48,
        sunGlowStrength: 0.14,
      },
      atmosphere: {
        fogEnabled: true,
        fogColor: '#b6dcf0',
        fogDensity: 0.0002,
        waterColor: '#166b7b',
        waterOpacity: 0.89,
        waterRoughness: 0.32,
      },
      terrain: {
        grassBaseColor: '#53864b',
        hillTintColor: '#406a3d',
        bankTintColor: '#486e44',
        foliageColor: '#3d7342',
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
