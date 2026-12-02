import {
  CameraPose,
  ElementGroupSummary,
  ElementSummary,
  EnvironmentUpdateState,
  PlacementAssignment,
  WorldPosition,
} from '../api/APIContract';
import {
  AnimationCatalogEntry,
  AspectRatioPreset,
  LightingMode,
  QualityProfileSpec,
  RenderFpsOption,
  RenderQualityPreset,
  ResolutionPreset,
} from './RenderTypes';

export const FPS_OPTIONS: readonly RenderFpsOption[] = [24, 25, 30, 48, 50, 60, 120];

export const RESOLUTION_PRESETS: Record<
  Exclude<ResolutionPreset, 'custom'>,
  { label: string; width: number; height: number }
> = {
  '480p': { label: '480p SD (854×480)', width: 854, height: 480 },
  '720p': { label: '720p HD (1280×720)', width: 1280, height: 720 },
  '1080p': { label: '1080p Full HD (1920×1080)', width: 1920, height: 1080 },
  '1440p': { label: '1440p QHD (2560×1440)', width: 2560, height: 1440 },
  '2160p': { label: '2160p 4K UHD (3840×2160)', width: 3840, height: 2160 },
};

export const ASPECT_RATIOS: Record<AspectRatioPreset, { label: string; ratio: number | null }> = {
  '16:9': { label: '16:9 Widescreen', ratio: 16 / 9 },
  '9:16': { label: '9:16 Vertical (Shorts / Reels)', ratio: 9 / 16 },
  '4:5': { label: '4:5 Portrait Feed', ratio: 4 / 5 },
  '1:1': { label: '1:1 Square', ratio: 1 },
  '21:9': { label: '21:9 CinemaScope', ratio: 21 / 9 },
  '4:3': { label: '4:3 Classic', ratio: 4 / 3 },
  custom: { label: 'Custom Ratio', ratio: null },
};

export const QUALITY_PROFILES: Record<RenderQualityPreset, QualityProfileSpec> = {
  preview: {
    id: 'preview',
    label: 'Preview',
    description: 'Fast draft pass · 0× MSAA · Shadows off · Compact bitrate',
    msaaSamples: 0,
    shadowsEnabled: false,
    shadowMapSize: 0,
    anisotropy: 1,
    bitrateMultiplier: 0.55,
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    description: 'Balanced output · 2× MSAA · 1024px Shadows · 4× Aniso',
    msaaSamples: 2,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    bitrateMultiplier: 1.0,
  },
  high: {
    id: 'high',
    label: 'High',
    description: 'Production crispness · 4× MSAA · 2048px Shadows · 8× Aniso',
    msaaSamples: 4,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    bitrateMultiplier: 1.5,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    description: 'Maximum fidelity · 4× MSAA · 4096px Shadows · 16× Aniso',
    msaaSamples: 4,
    shadowsEnabled: true,
    shadowMapSize: 4096,
    anisotropy: 16,
    bitrateMultiplier: 2.35,
  },
};

export function clampEvenDimension(value: number, min = 64, max = 4096): number {
  const safeMax = Math.max(min, max - (max % 2));
  const clamped = Math.max(min, Math.min(safeMax, Math.round(Number.isFinite(value) ? value : min)));
  const even = clamped - (clamped % 2);
  return Math.max(min, even);
}

export function resolveRenderDimensions(
  preset: ResolutionPreset,
  aspectRatio: AspectRatioPreset,
  customWidth: number,
  customHeight: number,
  maxDimension = 4096
): { width: number; height: number } {
  const safeMax = Math.max(64, maxDimension);

  if (preset === 'custom') {
    const h = clampEvenDimension(customHeight || 720, 64, safeMax);
    const ratio = ASPECT_RATIOS[aspectRatio].ratio;
    const rawW = ratio ? h * ratio : customWidth || 1280;
    const w = clampEvenDimension(rawW, 64, safeMax);
    return { width: w, height: h };
  }

  const base = RESOLUTION_PRESETS[preset];
  const targetRatio = ASPECT_RATIOS[aspectRatio].ratio;

  let width = base.width;
  let height = base.height;

  if (targetRatio !== null) {
    if (aspectRatio === '16:9') {
      width = base.width;
      height = base.height;
    } else if (targetRatio < 1) {
      width = base.height;
      height = Math.round(width / targetRatio);
    } else {
      height = base.height;
      width = Math.round(height * targetRatio);
    }
  } else {
    const customRatio =
      customHeight > 0 && customWidth > 0 ? customWidth / customHeight : base.width / base.height;
    height = base.height;
    width = Math.round(height * customRatio);
  }

  // Scale down proportionally if exceeding hardware maxDimension while keeping aspect ratio intact
  const peak = Math.max(width, height);
  if (peak > safeMax) {
    const scale = safeMax / peak;
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  return {
    width: clampEvenDimension(width, 64, safeMax),
    height: clampEvenDimension(height, 64, safeMax),
  };
}

export function calculateTotalFrames(durationSeconds: number, fps: number): number {
  const safeDuration = Math.max(0.1, Number.isFinite(durationSeconds) ? durationSeconds : 1);
  const safeFps = Math.max(1, Number.isFinite(fps) ? fps : 30);
  return Math.max(1, Math.round(safeDuration * safeFps));
}

export function getFrameTimestampSeconds(
  frameIndex: number,
  fps: number,
  startOffsetSeconds = 0
): number {
  const safeFps = Math.max(1, fps);
  return Math.max(0, startOffsetSeconds) + frameIndex / safeFps;
}

export function getFramePtsMicroseconds(frameIndex: number, fps: number): number {
  const safeFps = Math.max(1, fps);
  return Math.round((frameIndex * 1_000_000) / safeFps);
}

export function getFrameDurationMicroseconds(fps: number): number {
  const safeFps = Math.max(1, fps);
  return Math.round(1_000_000 / safeFps);
}

export function calculateTargetBitrate(
  width: number,
  height: number,
  fps: number,
  quality: RenderQualityPreset
): number {
  const profile = QUALITY_PROFILES[quality];
  const pixelsPerSecond = Math.max(1, width * height * Math.max(1, fps));
  // ~0.11 bits per pixel gives clean H.264/VP9 quality before multiplier scaling
  const raw = pixelsPerSecond * 0.11 * profile.bitrateMultiplier;
  return Math.round(Math.max(600_000, Math.min(75_000_000, raw)));
}

export function estimateFileSizeBytes(bitrate: number, durationSeconds: number): number {
  return Math.round((Math.max(0, bitrate) / 8) * Math.max(0.1, durationSeconds));
}

export function computeProgressMetrics(
  completedFrames: number,
  totalFrames: number,
  elapsedMs: number
): {
  percentage: number;
  elapsedSeconds: number;
  estimatedRemainingSeconds: number;
  renderSpeedFps: number;
} {
  const safeTotal = Math.max(1, totalFrames);
  const safeCompleted = Math.max(0, Math.min(safeTotal, completedFrames));
  const elapsedSeconds = Math.max(0, elapsedMs / 1000);
  const percentage = Math.min(100, Math.max(0, (safeCompleted / safeTotal) * 100));

  if (safeCompleted === 0 || elapsedSeconds < 0.05) {
    return {
      percentage,
      elapsedSeconds,
      estimatedRemainingSeconds: 0,
      renderSpeedFps: 0,
    };
  }

  const renderSpeedFps = safeCompleted / elapsedSeconds;
  const remainingFrames = Math.max(0, safeTotal - safeCompleted);
  const estimatedRemainingSeconds = remainingFrames / Math.max(0.01, renderSpeedFps);

  return {
    percentage,
    elapsedSeconds,
    estimatedRemainingSeconds,
    renderSpeedFps,
  };
}

export function sanitizeFilename(raw: string, format: 'webm' | 'mp4'): string {
  const cleaned = raw
    .trim()
    .replace(/\.(webm|mp4)$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const stem = cleaned.length > 0 ? cleaned : 'twin-bank-render';
  return `${stem}.${format}`;
}

export function buildGroupAnimationCatalog(
  groups: ElementGroupSummary[]
): AnimationCatalogEntry[] {
  const sorted = groups
    .filter((g) => g.activeCount > 0)
    .slice()
    .sort((a, b) => a.groupName.localeCompare(b.groupName));

  return sorted.map((g) => ({
    id: `group:${g.groupId}`,
    elementId: g.elementIds[0] ?? g.groupId,
    kind: 'group',
    groupId: g.groupId,
    name: g.groupName,
    type: 'population-group',
    region: g.regions.join('/'),
    neighborhood: g.neighborhoods.join(', '),
    isCameraDirector: false,
    defaultDurationSeconds: g.durationSeconds,
    label: `[Group: ${g.groupId}] ${g.groupName} (${g.activeCount} elements · ${g.durationSeconds}s)`,
  }));
}

export function buildAnimationCatalog(
  elements: ElementSummary[],
  groups: ElementGroupSummary[] = []
): AnimationCatalogEntry[] {
  const groupEntries = buildGroupAnimationCatalog(groups);
  const animated = elements.filter(
    (el) => el.active && (el.animation?.hasAnimation === true || el.interaction?.isCameraDirector === true)
  );

  animated.sort((a, b) => {
    const aDir = a.interaction?.isCameraDirector ? 0 : 1;
    const bDir = b.interaction?.isCameraDirector ? 0 : 1;
    if (aDir !== bDir) return aDir - bDir;
    return a.name.localeCompare(b.name);
  });

  const elementEntries: AnimationCatalogEntry[] = animated.map((el) => {
    const isDir = Boolean(el.interaction?.isCameraDirector);
    const rawDuration = el.animation?.durationSeconds;
    const defaultDurationSeconds =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
        ? rawDuration
        : isDir
          ? 68
          : 8;
    return {
      id: el.id,
      elementId: el.id,
      kind: 'element',
      groupId: el.groupId,
      name: el.name,
      type: el.type,
      region: el.region,
      neighborhood: el.neighborhood,
      isCameraDirector: isDir,
      defaultDurationSeconds,
      label: isDir
        ? `${el.name} (Full World Cinematic Tour · ${defaultDurationSeconds}s)`
        : `${el.name} (${el.type} · ${el.neighborhood} · ${defaultDurationSeconds}s)`,
    };
  });

  return [...groupEntries, ...elementEntries];
}

export function computeGroupShowcaseCamera(
  centroid: WorldPosition,
  boundingRadius: number,
  timeSeconds: number,
  durationSeconds: number
): CameraPose {
  const safeDur = Math.max(0.1, durationSeconds);
  const u = Math.max(0, Math.min(1, timeSeconds / safeDur));
  const safeRadius = Math.max(12, boundingRadius || 24);
  const sweepAngle = Math.PI * 0.22 + u * Math.PI * 1.1;
  const dist = Math.max(28, safeRadius * 1.85);
  const height = Math.max(16, safeRadius * 0.65) + Math.sin(u * Math.PI) * Math.max(8, safeRadius * 0.25);

  return {
    position: {
      x: centroid.x + Math.sin(sweepAngle) * dist,
      y: centroid.y + height,
      z: centroid.z + Math.cos(sweepAngle) * dist,
    },
    target: {
      x: centroid.x,
      y: centroid.y + 3.5,
      z: centroid.z,
    },
    fov: 45,
  };
}

export function computeElementShowcaseCamera(
  placement: PlacementAssignment,
  timeSeconds: number,
  durationSeconds: number,
  boundingRadius = 10
): CameraPose {
  const safeDur = Math.max(0.1, durationSeconds);
  const u = Math.max(0, Math.min(1, timeSeconds / safeDur));
  const footprintRadius = Math.max(
    4.5,
    boundingRadius,
    Math.hypot(placement.footprint.width, placement.footprint.depth) * 0.75
  );

  // Smooth deterministic showcase orbit around element center with subtle crane elevation
  const baseYaw = placement.rotationY + Math.PI * 0.18;
  const sweepAngle = baseYaw + u * Math.PI * 1.15;
  const dist = Math.max(15, footprintRadius * 2.15);
  const height = Math.max(6.5, footprintRadius * 0.85) + Math.sin(u * Math.PI) * (footprintRadius * 0.45);

  return {
    position: {
      x: placement.position.x + Math.sin(sweepAngle) * dist,
      y: placement.position.y + height,
      z: placement.position.z + Math.cos(sweepAngle) * dist,
    },
    target: {
      x: placement.position.x,
      y: placement.position.y + Math.min(4.2, footprintRadius * 0.25),
      z: placement.position.z,
    },
    fov: 42,
  };
}

export function createEnvironmentForTime(
  lightingMode: LightingMode,
  liveNightFactor: number
): EnvironmentUpdateState {
  if (lightingMode === 'daylight') {
    return { isNight: false, nightFactor: 0 };
  }
  if (lightingMode === 'night') {
    return { isNight: true, nightFactor: 1 };
  }
  const nf = Math.max(0, Math.min(1, liveNightFactor));
  return { isNight: nf > 0.5, nightFactor: nf };
}
