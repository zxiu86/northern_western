export interface DeviceHardwareProfile {
  isMobile: boolean;
  isAndroid: boolean;
  isLowMemoryDevice: boolean;
  deviceMemoryGB: number | null;
  hardwareConcurrency: number;
  maxLivePixelRatio: number;
  minLivePixelRatio: number;
  maxLiveShadowSize: number;
  maxLiveAnisotropy: number;
  preferLightweightWater: boolean;
  castTreeShadows: boolean;
}

export function detectDeviceHardwareProfile(
  isSoftwareGl = false,
  rendererString = ''
): DeviceHardwareProfile {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : undefined;

  const ua = nav?.userAgent ?? '';
  const isAndroid = /Android/i.test(ua);
  const hasCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const isMobile =
    isAndroid ||
    /iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    (hasCoarsePointer && typeof window !== 'undefined' && window.innerWidth <= 1024);

  const rawMem = typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
    ? nav.deviceMemory
    : null;
  const hardwareConcurrency =
    typeof nav?.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : isMobile
        ? 4
        : 4;

  const isMaliOrLowAdreno = /Mali-G5|Mali-T|Adreno \(TM\) [345]/i.test(rendererString);
  const isLowMemoryDevice =
    isSoftwareGl ||
    isMaliOrLowAdreno ||
    (rawMem !== null && rawMem <= 4) ||
    (isMobile && (rawMem === null || rawMem <= 6));

  if (isSoftwareGl) {
    return {
      isMobile,
      isAndroid,
      isLowMemoryDevice: true,
      deviceMemoryGB: rawMem,
      hardwareConcurrency,
      maxLivePixelRatio: 1,
      minLivePixelRatio: 0.75,
      maxLiveShadowSize: 0,
      maxLiveAnisotropy: 1,
      preferLightweightWater: true,
      castTreeShadows: false,
    };
  }

  if (isMobile) {
    const highMemAndroid = rawMem !== null && rawMem >= 8 && !isMaliOrLowAdreno;
    return {
      isMobile: true,
      isAndroid,
      isLowMemoryDevice,
      deviceMemoryGB: rawMem,
      hardwareConcurrency,
      maxLivePixelRatio: highMemAndroid ? 1.5 : 1.25,
      minLivePixelRatio: 0.85,
      maxLiveShadowSize: highMemAndroid ? 1024 : 512,
      maxLiveAnisotropy: 2,
      preferLightweightWater: true,
      castTreeShadows: false,
    };
  }

  return {
    isMobile: false,
    isAndroid: false,
    isLowMemoryDevice: rawMem !== null && rawMem <= 4,
    deviceMemoryGB: rawMem,
    hardwareConcurrency,
    maxLivePixelRatio: 2.0,
    minLivePixelRatio: 1.0,
    maxLiveShadowSize: 2048,
    maxLiveAnisotropy: 8,
    preferLightweightWater: false,
    castTreeShadows: true,
  };
}

/**
 * Closed-loop dynamic resolution scaling (DRS) governor for live viewport rendering.
 * Keeps Android & mobile GPUs cool and responsive without jarring resolution jumps.
 */
export class DynamicResolutionGovernor {
  private currentScale: number;
  private emaFrameMs = 16.7;
  private sampleCount = 0;
  private lowStressStreak = 0;
  private lastAdjustMs = 0;

  constructor(
    private minRatio: number,
    private maxRatio: number,
    initialRatio: number,
    private readonly targetFrameMs = 22
  ) {
    this.currentScale = Math.max(minRatio, Math.min(maxRatio, initialRatio));
  }

  public updateBounds(minRatio: number, maxRatio: number): number {
    this.minRatio = minRatio;
    this.maxRatio = Math.max(minRatio, maxRatio);
    this.currentScale = Math.max(this.minRatio, Math.min(this.maxRatio, this.currentScale));
    return this.currentScale;
  }

  public getCurrentScale(): number {
    return this.currentScale;
  }

  public recordFrame(frameMs: number, nowMs: number, isInteracting: boolean): number | null {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 400) return null;
    this.sampleCount += 1;
    const alpha = this.sampleCount <= 4 ? 0.35 : 0.14;
    this.emaFrameMs = this.emaFrameMs * (1 - alpha) + frameMs * alpha;

    if (nowMs - this.lastAdjustMs < 900) return null;

    const upperBudget = isInteracting ? this.targetFrameMs + 6 : this.targetFrameMs;
    const lowerBudget = this.targetFrameMs * 0.65;

    if (this.emaFrameMs > upperBudget && this.currentScale > this.minRatio + 0.02) {
      this.lowStressStreak = 0;
      this.lastAdjustMs = nowMs;
      const step = this.emaFrameMs > upperBudget * 1.6 ? 0.2 : 0.1;
      this.currentScale = Math.max(this.minRatio, +(this.currentScale - step).toFixed(2));
      return this.currentScale;
    }

    if (this.emaFrameMs < lowerBudget && this.currentScale < this.maxRatio - 0.02) {
      this.lowStressStreak += 1;
      if (this.lowStressStreak >= 3) {
        this.lowStressStreak = 0;
        this.lastAdjustMs = nowMs;
        this.currentScale = Math.min(this.maxRatio, +(this.currentScale + 0.05).toFixed(2));
        return this.currentScale;
      }
    } else {
      this.lowStressStreak = 0;
    }

    return null;
  }
}
