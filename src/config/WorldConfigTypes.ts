export const WORLD_CONFIG_VERSION = 1 as const;

export type WorldConfigSectionId =
  | 'lighting'
  | 'environment'
  | 'atmosphere'
  | 'terrain'
  | 'rendering';

export type ShadowQualitySize = 512 | 1024 | 2048 | 4096;

export interface LightingConfig {
  globalIntensity: number;
  sunIntensity: number;
  sunColor: string;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  ambientIntensity: number;
  ambientSkyColor: string;
  ambientGroundColor: string;
  fillIntensity: number;
  fillColor: string;
  regionalBalance: number;
  nightEmissiveFactor: number;
  shadowsEnabled: boolean;
  shadowQuality: ShadowQualitySize;
  shadowRange: number;
  shadowBias: number;
}

export interface EnvironmentConfig {
  skyTopColor: string;
  skyHorizonColor: string;
  skyGroundBounceColor: string;
  envIntensity: number;
  sunGlowStrength: number;
}

export interface AtmosphereConfig {
  fogEnabled: boolean;
  fogColor: string;
  fogDensity: number;
  waterColor: string;
  waterOpacity: number;
  waterRoughness: number;
}

export interface TerrainConfig {
  grassBaseColor: string;
  hillTintColor: string;
  bankTintColor: string;
  terrainRoughness: number;
  foliageColor: string;
  treeDensity: number;
  treeScale: number;
  roadAsphaltShade: number;
}

export interface RenderingConfig {
  toneMappingExposure: number;
  pixelRatioCap: number;
  syncOfflineLightingWithWorld: boolean;
}

export interface WorldConfig {
  version: number;
  lighting: LightingConfig;
  environment: EnvironmentConfig;
  atmosphere: AtmosphereConfig;
  terrain: TerrainConfig;
  rendering: RenderingConfig;
}

export interface WorldTemplate {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  isModified?: boolean;
  updatedAt: string;
  config: WorldConfig;
}

export interface WorldTemplatesState {
  version: number;
  activeTemplateId: string | null;
  builtInOverrides: Record<string, { name: string; description: string; updatedAt: string; config: WorldConfig }>;
  customTemplates: WorldTemplate[];
}

export interface NumericRangeSpec {
  min: number;
  max: number;
  step: number;
}

export const SHADOW_QUALITY_OPTIONS: readonly ShadowQualitySize[] = [512, 1024, 2048, 4096];

export const WORLD_CONFIG_LIMITS = {
  lighting: {
    globalIntensity: { min: 0.2, max: 2.0, step: 0.05 },
    sunIntensity: { min: 0, max: 4.0, step: 0.05 },
    sunAzimuthDeg: { min: -180, max: 180, step: 1 },
    sunElevationDeg: { min: 5, max: 85, step: 1 },
    ambientIntensity: { min: 0, max: 2.0, step: 0.05 },
    fillIntensity: { min: 0, max: 1.5, step: 0.02 },
    regionalBalance: { min: -0.5, max: 0.5, step: 0.05 },
    nightEmissiveFactor: { min: 0, max: 1.0, step: 0.02 },
    shadowRange: { min: 400, max: 1600, step: 20 },
    shadowBias: { min: -0.002, max: 0.0, step: 0.0001 },
  },
  environment: {
    envIntensity: { min: 0, max: 1.5, step: 0.05 },
    sunGlowStrength: { min: 0, max: 1.0, step: 0.02 },
  },
  atmosphere: {
    fogDensity: { min: 0, max: 0.002, step: 0.00002 },
    waterOpacity: { min: 0.45, max: 1.0, step: 0.01 },
    waterRoughness: { min: 0.08, max: 0.9, step: 0.02 },
  },
  terrain: {
    terrainRoughness: { min: 0.45, max: 1.0, step: 0.01 },
    treeDensity: { min: 0, max: 1.0, step: 0.05 },
    treeScale: { min: 0.5, max: 1.6, step: 0.05 },
    roadAsphaltShade: { min: 0.65, max: 1.35, step: 0.05 },
  },
  rendering: {
    toneMappingExposure: { min: 0.5, max: 1.8, step: 0.05 },
    pixelRatioCap: { min: 0.5, max: 2.0, step: 0.25 },
  },
} as const satisfies Record<string, Record<string, NumericRangeSpec>>;
