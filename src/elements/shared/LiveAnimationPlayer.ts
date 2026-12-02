export type LivePlayerCameraMode = 'follow' | 'free';
export type LivePlayerLightingMode = 'live' | 'daylight' | 'night';

export const LIVE_PLAYER_SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2, 4] as const;

export type LivePlayerTargetKind = 'element' | 'group';

export interface LiveAnimationPlayerState {
  active: boolean;
  targetKind: LivePlayerTargetKind;
  targetId: string | null;
  groupId: string | null;
  targetName: string;
  isCameraDirector: boolean;
  playing: boolean;
  currentTimeSeconds: number;
  durationSeconds: number;
  speed: number;
  loop: boolean;
  cameraMode: LivePlayerCameraMode;
  lightingMode: LivePlayerLightingMode;
}

export function createInitialLivePlayerState(): LiveAnimationPlayerState {
  return {
    active: false,
    targetKind: 'element',
    targetId: null,
    groupId: null,
    targetName: '',
    isCameraDirector: false,
    playing: false,
    currentTimeSeconds: 0,
    durationSeconds: 8,
    speed: 1,
    loop: true,
    cameraMode: 'follow',
    lightingMode: 'live',
  };
}

export function clampLiveTime(timeSeconds: number, durationSeconds: number): number {
  const safeDur = Math.max(0.1, Number.isFinite(durationSeconds) ? durationSeconds : 8);
  const safeT = Number.isFinite(timeSeconds) ? timeSeconds : 0;
  return Math.max(0, Math.min(safeDur, safeT));
}

export function selectLivePlayerTarget(
  state: LiveAnimationPlayerState,
  target: {
    id: string;
    name: string;
    isCameraDirector: boolean;
    durationSeconds: number;
    targetKind?: LivePlayerTargetKind;
    groupId?: string | null;
  },
  autoPlay = false
): LiveAnimationPlayerState {
  const targetKind: LivePlayerTargetKind = target.targetKind ?? 'element';
  const groupId =
    targetKind === 'group'
      ? (target.groupId ?? (target.id.startsWith('group:') ? target.id.slice(6) : target.id))
      : null;
  const safeDuration = Math.max(
    0.5,
    target.durationSeconds || (target.isCameraDirector ? 68 : targetKind === 'group' ? 2.2 : 8)
  );
  return {
    ...state,
    active: true,
    targetKind,
    targetId: targetKind === 'group' && groupId ? `group:${groupId}` : target.id,
    groupId,
    targetName: target.name,
    isCameraDirector: targetKind === 'group' ? false : target.isCameraDirector,
    durationSeconds: safeDuration,
    currentTimeSeconds: 0,
    playing: autoPlay,
  };
}

export function selectLiveGroupTarget(
  state: LiveAnimationPlayerState,
  target: {
    groupId: string;
    name: string;
    durationSeconds?: number;
  },
  autoPlay = false
): LiveAnimationPlayerState {
  const safeDuration = Math.max(0.5, target.durationSeconds ?? 2.2);
  return {
    ...state,
    active: true,
    targetKind: 'group',
    targetId: `group:${target.groupId}`,
    groupId: target.groupId,
    targetName: target.name,
    isCameraDirector: false,
    durationSeconds: safeDuration,
    currentTimeSeconds: 0,
    playing: autoPlay,
  };
}

export function stepLivePlayback(
  state: LiveAnimationPlayerState,
  deltaSeconds: number
): LiveAnimationPlayerState {
  if (!state.active || !state.playing || !state.targetId) {
    return state;
  }
  const safeDt = Math.max(0, Math.min(deltaSeconds, 0.25));
  const safeDur = Math.max(0.1, state.durationSeconds);
  const nextRaw = state.currentTimeSeconds + safeDt * state.speed;

  if (nextRaw >= safeDur) {
    if (state.loop) {
      const wrapped = nextRaw % safeDur;
      return {
        ...state,
        currentTimeSeconds: wrapped,
      };
    }
    return {
      ...state,
      currentTimeSeconds: safeDur,
      playing: false,
    };
  }

  return {
    ...state,
    currentTimeSeconds: nextRaw,
  };
}

export function seekLivePlayer(
  state: LiveAnimationPlayerState,
  timeSeconds: number
): LiveAnimationPlayerState {
  return {
    ...state,
    active: Boolean(state.targetId),
    currentTimeSeconds: clampLiveTime(timeSeconds, state.durationSeconds),
  };
}

export function toggleLivePlayPause(state: LiveAnimationPlayerState): LiveAnimationPlayerState {
  if (!state.targetId) return state;
  const shouldReset = !state.playing && state.currentTimeSeconds >= state.durationSeconds - 1e-4;
  return {
    ...state,
    active: true,
    playing: !state.playing,
    currentTimeSeconds: shouldReset ? 0 : state.currentTimeSeconds,
  };
}

export function restartLivePlayer(state: LiveAnimationPlayerState): LiveAnimationPlayerState {
  if (!state.targetId) return state;
  return {
    ...state,
    active: true,
    playing: true,
    currentTimeSeconds: 0,
  };
}

export function setLivePlaybackSpeed(
  state: LiveAnimationPlayerState,
  speed: number
): LiveAnimationPlayerState {
  const clamped = Math.max(0.1, Math.min(8, Number.isFinite(speed) ? speed : 1));
  return {
    ...state,
    speed: clamped,
  };
}

export function setLivePlayerLoop(
  state: LiveAnimationPlayerState,
  loop: boolean
): LiveAnimationPlayerState {
  return {
    ...state,
    loop,
  };
}

export function setLivePlayerCameraMode(
  state: LiveAnimationPlayerState,
  cameraMode: LivePlayerCameraMode
): LiveAnimationPlayerState {
  return {
    ...state,
    cameraMode,
  };
}

export function setLivePlayerLightingMode(
  state: LiveAnimationPlayerState,
  lightingMode: LivePlayerLightingMode
): LiveAnimationPlayerState {
  return {
    ...state,
    lightingMode,
  };
}

export function stopLivePlayer(state: LiveAnimationPlayerState): LiveAnimationPlayerState {
  return {
    ...state,
    active: false,
    playing: false,
    currentTimeSeconds: 0,
  };
}
