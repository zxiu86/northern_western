/**
 * AnimationCore — Pure Engine-Agnostic Element Animation System
 * ---------------------------------------------------------------------------
 * Lightweight, zero-allocation animation controller for Elements.
 * Supports multi-track timing, easing, looping ('once' | 'loop' | 'pingpong'),
 * smooth state transitions, play/pause/resume/stop/seek, and zero Three.js deps.
 */

export type EasingName =
  | 'linear'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeInOutSine'
  | 'smoothstep'
  | 'smootherstep';

export type EasingFn = (t: number) => number;
export type AnimationLoopMode = 'once' | 'loop' | 'pingpong';
export type Vec3Tuple = [number, number, number];

export const EASINGS: Record<EasingName, EasingFn> = {
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeInOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  smoothstep: (t) => t * t * (3 - 2 * t),
  smootherstep: (t) => t * t * t * (t * (t * 6 - 15) + 10),
};

export function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function dampScalar(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-Math.max(0, lambda) * Math.max(0, dt)));
}

export function resolveEasing(easing?: EasingName | EasingFn): EasingFn {
  if (typeof easing === 'function') return easing;
  if (easing && easing in EASINGS) return EASINGS[easing];
  return EASINGS.easeInOutCubic;
}

function toVec3Tuple(val: Vec3Tuple | number | undefined, fallback: number): Vec3Tuple {
  if (typeof val === 'number') return [val, val, val];
  if (Array.isArray(val)) return [val[0], val[1], val[2]];
  return [fallback, fallback, fallback];
}

export interface AnimationTrackOptions {
  name: string;
  /** Duration in seconds for one cycle. Use <= 0 for continuous ambient time tracks. */
  duration: number;
  delay?: number;
  loop?: AnimationLoopMode;
  easing?: EasingName | EasingFn;
  autoPlay?: boolean;
  speed?: number;
  from?: Vec3Tuple | number;
  to?: Vec3Tuple | number;
  onUpdate?: (
    value: Readonly<Vec3Tuple>,
    easedProgress: number,
    rawProgress: number,
    trackElapsed: number
  ) => void;
  onComplete?: () => void;
}

interface InternalTrack {
  name: string;
  duration: number;
  delay: number;
  loop: AnimationLoopMode;
  easingFn: EasingFn;
  playing: boolean;
  speed: number;
  elapsed: number;
  rawProgress: number;
  easedProgress: number;
  from: Vec3Tuple;
  to: Vec3Tuple;
  current: Vec3Tuple;
  onUpdate?: AnimationTrackOptions['onUpdate'];
  onComplete?: () => void;
}

export class ElementAnimationController {
  private readonly tracks = new Map<string, InternalTrack>();
  private readonly trackList: InternalTrack[] = [];
  private globalPaused = false;
  private lastReportedActive: boolean | null = null;
  private onActiveChange?: (active: boolean) => void;

  constructor(options?: { onActiveChange?: (active: boolean) => void }) {
    this.onActiveChange = options?.onActiveChange;
  }

  public setOnActiveChange(cb?: (active: boolean) => void): void {
    this.onActiveChange = cb;
    this.lastReportedActive = null;
    this.notifyActiveIfChanged();
  }

  public addTrack(options: AnimationTrackOptions): this {
    const existing = this.tracks.get(options.name);
    const from = toVec3Tuple(options.from, 0);
    const to = toVec3Tuple(options.to, 1);
    const track: InternalTrack = existing ?? {
      name: options.name,
      duration: Math.max(0, options.duration),
      delay: Math.max(0, options.delay ?? 0),
      loop: options.loop ?? 'once',
      easingFn: resolveEasing(options.easing),
      playing: options.autoPlay !== false,
      speed: options.speed ?? 1,
      elapsed: 0,
      rawProgress: 0,
      easedProgress: 0,
      from: [from[0], from[1], from[2]],
      to: [to[0], to[1], to[2]],
      current: [from[0], from[1], from[2]],
      onUpdate: options.onUpdate,
      onComplete: options.onComplete,
    };

    if (existing) {
      existing.duration = Math.max(0, options.duration);
      existing.delay = Math.max(0, options.delay ?? 0);
      existing.loop = options.loop ?? 'once';
      existing.easingFn = resolveEasing(options.easing);
      existing.playing = options.autoPlay !== false;
      existing.speed = options.speed ?? 1;
      existing.elapsed = 0;
      existing.rawProgress = 0;
      existing.easedProgress = 0;
      existing.from[0] = from[0];
      existing.from[1] = from[1];
      existing.from[2] = from[2];
      existing.to[0] = to[0];
      existing.to[1] = to[1];
      existing.to[2] = to[2];
      existing.current[0] = from[0];
      existing.current[1] = from[1];
      existing.current[2] = from[2];
      existing.onUpdate = options.onUpdate;
      existing.onComplete = options.onComplete;
    } else {
      this.tracks.set(options.name, track);
      this.trackList.push(track);
    }

    this.notifyActiveIfChanged();
    return this;
  }

  /**
   * Smoothly transitions an existing (or newly created) track from its current
   * interpolated value to a new target value over `duration` seconds.
   */
  public transitionTo(
    name: string,
    target: Vec3Tuple | number,
    duration: number,
    easing?: EasingName | EasingFn,
    onUpdate?: AnimationTrackOptions['onUpdate']
  ): this {
    const existing = this.tracks.get(name);
    const dest = toVec3Tuple(target, 0);

    if (!existing) {
      return this.addTrack({
        name,
        duration: Math.max(0.001, duration),
        loop: 'once',
        easing,
        autoPlay: true,
        from: dest,
        to: dest,
        onUpdate,
      });
    }

    existing.from[0] = existing.current[0];
    existing.from[1] = existing.current[1];
    existing.from[2] = existing.current[2];
    existing.to[0] = dest[0];
    existing.to[1] = dest[1];
    existing.to[2] = dest[2];
    existing.duration = Math.max(0.001, duration);
    existing.delay = 0;
    existing.loop = 'once';
    if (easing) existing.easingFn = resolveEasing(easing);
    if (onUpdate) existing.onUpdate = onUpdate;
    existing.elapsed = 0;
    existing.rawProgress = 0;
    existing.easedProgress = 0;
    existing.playing = true;
    this.notifyActiveIfChanged();
    return this;
  }

  public play(name?: string): void {
    if (name !== undefined) {
      const t = this.tracks.get(name);
      if (t) {
        if (t.loop === 'once' && t.duration > 0 && t.elapsed >= t.delay + t.duration) {
          t.elapsed = 0;
        }
        t.playing = true;
      }
    } else {
      this.globalPaused = false;
      for (let i = 0; i < this.trackList.length; i++) {
        const t = this.trackList[i];
        if (t.loop === 'once' && t.duration > 0 && t.elapsed >= t.delay + t.duration) {
          t.elapsed = 0;
        }
        t.playing = true;
      }
    }
    this.notifyActiveIfChanged();
  }

  public pause(name?: string): void {
    if (name !== undefined) {
      const t = this.tracks.get(name);
      if (t) t.playing = false;
    } else {
      this.globalPaused = true;
    }
    this.notifyActiveIfChanged();
  }

  public resume(name?: string): void {
    if (name !== undefined) {
      const t = this.tracks.get(name);
      if (t) t.playing = true;
    } else {
      this.globalPaused = false;
    }
    this.notifyActiveIfChanged();
  }

  public stop(name?: string): void {
    if (name !== undefined) {
      const t = this.tracks.get(name);
      if (t) {
        t.playing = false;
        t.elapsed = 0;
        this.evaluateTrack(t);
      }
    } else {
      this.globalPaused = false;
      for (let i = 0; i < this.trackList.length; i++) {
        const t = this.trackList[i];
        t.playing = false;
        t.elapsed = 0;
        this.evaluateTrack(t);
      }
    }
    this.notifyActiveIfChanged();
  }

  public seek(name: string, timeSeconds: number): void {
    const t = this.tracks.get(name);
    if (!t) return;
    t.elapsed = Math.max(0, timeSeconds);
    this.evaluateTrack(t);
  }

  public isPlaying(name?: string): boolean {
    if (this.globalPaused) return false;
    if (name !== undefined) {
      return Boolean(this.tracks.get(name)?.playing);
    }
    for (let i = 0; i < this.trackList.length; i++) {
      if (this.trackList[i].playing) return true;
    }
    return false;
  }

  public hasActiveTracks(): boolean {
    return this.isPlaying();
  }

  public getTrackState(name: string):
    | { playing: boolean; elapsed: number; progress: number; value: Vec3Tuple }
    | undefined {
    const t = this.tracks.get(name);
    if (!t) return undefined;
    return {
      playing: !this.globalPaused && t.playing,
      elapsed: t.elapsed,
      progress: t.easedProgress,
      value: [t.current[0], t.current[1], t.current[2]],
    };
  }

  /**
   * Advances all playing tracks by `deltaSeconds`.
   * Returns true if at least one track stepped forward; returns false with zero
   * per-track work when paused or idle.
   */
  public update(deltaSeconds: number): boolean {
    if (this.globalPaused || this.trackList.length === 0) {
      return false;
    }

    const dt = Math.max(0, deltaSeconds);
    let anyUpdated = false;

    for (let i = 0; i < this.trackList.length; i++) {
      const t = this.trackList[i];
      if (!t.playing) continue;

      t.elapsed += dt * t.speed;
      anyUpdated = true;

      if (t.elapsed < t.delay) {
        continue;
      }

      const activeTime = t.elapsed - t.delay;
      let completedNow = false;

      if (t.duration > 0) {
        if (t.loop === 'once') {
          if (activeTime >= t.duration) {
            t.elapsed = t.delay + t.duration;
            t.playing = false;
            completedNow = true;
          }
        }
      }

      this.evaluateTrack(t);
      if (completedNow) {
        t.onComplete?.();
      }
    }

    if (anyUpdated) {
      this.notifyActiveIfChanged();
    }
    return anyUpdated;
  }

  /**
   * Deterministically evaluates every registered track at an exact timestamp
   * `timeSeconds` without depending on frame deltas or live playback state.
   */
  public evaluateAt(timeSeconds: number): boolean {
    if (this.trackList.length === 0) {
      return false;
    }
    const tSec = Math.max(0, timeSeconds);
    for (let i = 0; i < this.trackList.length; i++) {
      const t = this.trackList[i];
      t.elapsed = tSec * t.speed;
      if (t.elapsed < t.delay) {
        t.rawProgress = 0;
        t.easedProgress = 0;
        t.current[0] = t.from[0];
        t.current[1] = t.from[1];
        t.current[2] = t.from[2];
        t.onUpdate?.(t.current, 0, 0, 0);
        continue;
      }
      this.evaluateTrack(t);
    }
    return true;
  }

  public clear(): void {
    this.tracks.clear();
    this.trackList.length = 0;
    this.notifyActiveIfChanged();
  }

  private evaluateTrack(t: InternalTrack): void {
    const activeTime = Math.max(0, t.elapsed - t.delay);

    if (t.duration <= 0) {
      t.rawProgress = activeTime;
      t.easedProgress = activeTime;
      t.onUpdate?.(t.current, t.easedProgress, t.rawProgress, activeTime);
      return;
    }

    let u: number;
    if (t.loop === 'loop') {
      u = (activeTime / t.duration) % 1;
      if (u < 0) u += 1;
    } else if (t.loop === 'pingpong') {
      const cycle = (activeTime / t.duration) % 2;
      const wrapped = cycle < 0 ? cycle + 2 : cycle;
      u = wrapped <= 1 ? wrapped : 2 - wrapped;
    } else {
      u = clamp01(activeTime / t.duration);
    }

    const eased = clamp01(t.easingFn(u));
    t.rawProgress = u;
    t.easedProgress = eased;
    t.current[0] = lerp(t.from[0], t.to[0], eased);
    t.current[1] = lerp(t.from[1], t.to[1], eased);
    t.current[2] = lerp(t.from[2], t.to[2], eased);

    t.onUpdate?.(t.current, eased, u, activeTime);
  }

  private notifyActiveIfChanged(): void {
    if (!this.onActiveChange) return;
    const active = this.hasActiveTracks();
    if (active !== this.lastReportedActive) {
      this.lastReportedActive = active;
      this.onActiveChange(active);
    }
  }
}
