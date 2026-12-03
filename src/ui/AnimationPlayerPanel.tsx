import React, { useMemo } from 'react';
import {
  Camera,
  Clapperboard,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Square,
  Video,
} from 'lucide-react';
import { ElementGroupSummary, ElementSummary } from '../api/APIContract';
import {
  LIVE_PLAYER_SPEED_OPTIONS,
  LiveAnimationPlayerState,
  LivePlayerCameraMode,
  LivePlayerLightingMode,
  LivePlayerTargetKind,
} from '../elements/shared/LiveAnimationPlayer';
import { MontageDescriptor } from '../montage/MontageTypes';
import { buildAnimationCatalog } from '../rendering/RenderTimeline';

interface AnimationPlayerPanelProps {
  elements: ElementSummary[];
  groups?: ElementGroupSummary[];
  playerState: LiveAnimationPlayerState;
  onSelectTarget: (
    target: {
      id: string;
      name: string;
      isCameraDirector: boolean;
      durationSeconds: number;
      targetKind?: LivePlayerTargetKind;
      groupId?: string | null;
    },
    autoPlay?: boolean
  ) => void;
  onTogglePlayPause: () => void;
  onSeek: (timeSeconds: number) => void;
  onRestart: () => void;
  onStop: () => void;
  onChangeSpeed: (speed: number) => void;
  onToggleLoop: (loop: boolean) => void;
  onChangeCameraMode: (mode: LivePlayerCameraMode) => void;
  onChangeLightingMode: (mode: LivePlayerLightingMode) => void;
  viewportFrame?: 'auto' | '9:16' | '16:9';
  onChangeViewportFrame?: (frame: 'auto' | '9:16' | '16:9') => void;
  montages?: MontageDescriptor[];
  activeMontageId?: string | null;
  onSelectMontageId?: (id: string | null) => void;
  onRefreshMontages?: () => void;
  onOpenExportForTarget: (elementId: string) => void;
}

export const AnimationPlayerPanel: React.FC<AnimationPlayerPanelProps> = ({
  elements,
  groups = [],
  playerState,
  onSelectTarget,
  onTogglePlayPause,
  onSeek,
  onRestart,
  onStop,
  onChangeSpeed,
  onToggleLoop,
  onChangeCameraMode,
  onChangeLightingMode,
  viewportFrame = 'auto',
  onChangeViewportFrame,
  montages = [],
  activeMontageId = null,
  onSelectMontageId,
  onRefreshMontages,
  onOpenExportForTarget,
}) => {
  const catalog = useMemo(() => buildAnimationCatalog(elements, groups), [elements, groups]);
  const groupCatalog = useMemo(() => catalog.filter((c) => c.kind === 'group'), [catalog]);
  const elementCatalog = useMemo(() => catalog.filter((c) => c.kind !== 'group'), [catalog]);

  const activeEntry = useMemo(
    () => catalog.find((c) => c.id === playerState.targetId) ?? catalog[0] ?? null,
    [catalog, playerState.targetId]
  );

  const selectedMontage = useMemo(
    () => (activeMontageId ? montages.find((m) => m.id === activeMontageId) ?? null : null),
    [montages, activeMontageId]
  );

  const duration = playerState.targetId
    ? playerState.durationSeconds
    : activeEntry?.defaultDurationSeconds ?? 8;

  const currentTime = playerState.targetId ? playerState.currentTimeSeconds : 0;

  return (
    <div
      data-testid="live-animation-player-panel"
      className="grid grid-cols-1 lg:grid-cols-12 gap-3"
    >
      {/* Left: Target Selection & Transport Bar */}
      <div className="lg:col-span-7 p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
            <Video className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Live Animation Player</span>
          </h3>
          <span className="text-[10px] font-mono-tabular text-slate-400">
            Direct 3D Viewport Playback · Zero Video Conversion
          </span>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-slate-400">
            Active Animation ({catalog.length} available)
          </span>
          <select
            data-testid="player-target-select"
            value={activeEntry?.id ?? ''}
            onChange={(e) => {
              const found = catalog.find((c) => c.id === e.target.value);
              if (found) {
                onSelectTarget({
                  id: found.id,
                  name: found.name,
                  isCameraDirector: found.isCameraDirector,
                  durationSeconds: found.defaultDurationSeconds,
                  targetKind: found.kind ?? 'element',
                  groupId: found.groupId ?? null,
                });
              }
            }}
            className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
          >
            {catalog.length === 0 ? (
              <option value="">No animated elements active</option>
            ) : (
              <>
                {groupCatalog.length > 0 && (
                  <optgroup label="Groups (Group ID — Isolated Group Playback)">
                    {groupCatalog.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {elementCatalog.length > 0 && (
                  <optgroup label="World Elements">
                    {elementCatalog.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </>
            )}
          </select>
        </label>

        {/* Timeline Scrubber */}
        <div className="p-2.5 rounded-md bg-slate-900/90 border border-slate-800 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono-tabular">
            <span className="text-slate-300 truncate">
              {activeEntry ? activeEntry.name : 'No Target'}
            </span>
            <span data-testid="player-time-readout" className="text-amber-300 shrink-0">
              {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
            </span>
          </div>
          <input
            data-testid="player-timeline-scrubber"
            type="range"
            min={0}
            max={duration}
            step={0.02}
            value={Math.min(duration, currentTime)}
            disabled={!activeEntry}
            onChange={(e) => {
              const t = Number(e.target.value);
              if (!playerState.targetId && activeEntry) {
                onSelectTarget(
                  {
                    id: activeEntry.id,
                    name: activeEntry.name,
                    isCameraDirector: activeEntry.isCameraDirector,
                    durationSeconds: activeEntry.defaultDurationSeconds,
                    targetKind: activeEntry.kind ?? 'element',
                    groupId: activeEntry.groupId ?? null,
                  },
                  false
                );
              }
              onSeek(t);
            }}
            aria-label="Live animation timeline scrubber"
            className="w-full accent-amber-500 cursor-pointer h-2 bg-slate-800 rounded-lg"
          />
        </div>

        {/* Transport Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="player-play-pause"
              disabled={!activeEntry}
              onClick={() => {
                if (!playerState.targetId && activeEntry) {
                  onSelectTarget(
                    {
                      id: activeEntry.id,
                      name: activeEntry.name,
                      isCameraDirector: activeEntry.isCameraDirector,
                      durationSeconds: activeEntry.defaultDurationSeconds,
                      targetKind: activeEntry.kind ?? 'element',
                      groupId: activeEntry.groupId ?? null,
                    },
                    true
                  );
                  return;
                }
                onTogglePlayPause();
              }}
              className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              {playerState.playing ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="player-restart"
              disabled={!activeEntry}
              onClick={() => {
                if (!playerState.targetId && activeEntry) {
                  onSelectTarget(
                    {
                      id: activeEntry.id,
                      name: activeEntry.name,
                      isCameraDirector: activeEntry.isCameraDirector,
                      durationSeconds: activeEntry.defaultDurationSeconds,
                      targetKind: activeEntry.kind ?? 'element',
                      groupId: activeEntry.groupId ?? null,
                    },
                    true
                  );
                  return;
                }
                onRestart();
              }}
              className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart</span>
            </button>

            <button
              type="button"
              data-testid="player-stop"
              disabled={!playerState.active}
              onClick={onStop}
              className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop Preview</span>
            </button>
          </div>

          {activeEntry && (
            <button
              type="button"
              data-testid="player-export-shortcut"
              onClick={() => onOpenExportForTarget(activeEntry.id)}
              className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>Export Video</span>
            </button>
          )}
        </div>
      </div>

      {/* Right: Playback Speed, Camera Follow & Lighting Controls */}
      <div className="lg:col-span-5 p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span>Live Viewport Controls</span>
          </h3>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {playerState.active
              ? playerState.playing
                ? 'Playing Live'
                : 'Paused'
              : 'Idle'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400">Speed</span>
            <select
              data-testid="player-speed-select"
              value={String(playerState.speed)}
              onChange={(e) => onChangeSpeed(Number(e.target.value))}
              className="h-9 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {LIVE_PLAYER_SPEED_OPTIONS.map((spd) => (
                <option key={spd} value={String(spd)}>
                  {spd}×
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400">Lighting</span>
            <select
              data-testid="player-lighting-select"
              value={playerState.lightingMode}
              onChange={(e) => onChangeLightingMode(e.target.value as LivePlayerLightingMode)}
              className="h-9 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="live">Match Live</option>
              <option value="daylight">Daylight</option>
              <option value="night">Night</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400">Screen Frame</span>
            <select
              data-testid="player-viewport-frame-select"
              value={viewportFrame}
              onChange={(e) =>
                onChangeViewportFrame?.(e.target.value as 'auto' | '9:16' | '16:9')
              }
              className="h-9 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="auto">Auto Full</option>
              <option value="9:16">9:16 Vertical</option>
              <option value="16:9">16:9 Wide</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            data-testid="player-camera-mode"
            onClick={() =>
              onChangeCameraMode(playerState.cameraMode === 'follow' ? 'free' : 'follow')
            }
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              playerState.cameraMode === 'follow'
                ? 'bg-sky-950/80 border-sky-700/70 text-sky-200 hover:bg-sky-900/80'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{playerState.cameraMode === 'follow' ? 'Follow Camera' : 'Free Orbit'}</span>
          </button>

          <button
            type="button"
            data-testid="player-loop-toggle"
            aria-pressed={playerState.loop}
            onClick={() => onToggleLoop(!playerState.loop)}
            className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
              playerState.loop
                ? 'bg-amber-950/60 border-amber-700/60 text-amber-200 hover:bg-amber-900/60'
                : 'bg-slate-900 border-slate-700 text-slate-400 hover:bg-slate-800'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>{playerState.loop ? 'Loop: On' : 'Loop: Off'}</span>
          </button>
        </div>

        {/* Auto-Discovered HTML/CSS/JS Montage Layer (Auto-Synced to Timeline) */}
        <div className="p-2 rounded-md bg-slate-900/80 border border-slate-800 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>طبقة المونتاج التلقائية · Montage Layer ({montages.length})</span>
            </span>
            {onRefreshMontages && (
              <button
                type="button"
                data-testid="player-montage-refresh"
                onClick={onRefreshMontages}
                title="Refresh discovered files in /montages/"
                className="text-[10px] text-slate-400 hover:text-slate-100 inline-flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            )}
          </div>
          <select
            data-testid="player-montage-select"
            value={activeMontageId ?? '__none__'}
            onChange={(e) => {
              const val = e.target.value;
              onSelectMontageId?.(val === '__none__' ? null : val);
            }}
            className="h-8 px-2 rounded bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="__none__">None (3D World Only)</option>
            {montages.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({[ 'HTML', m.hasCss ? 'CSS' : null, m.hasJs ? 'JS' : null ].filter(Boolean).join(' + ')})
              </option>
            ))}
          </select>
          {selectedMontage ? (
            <div className="text-[10px] font-mono-tabular text-emerald-300/90 truncate">
              Auto-synced with timeline · {selectedMontage.files.length} file(s): {selectedMontage.entryPath}
            </div>
          ) : (
            <div className="text-[10px] text-slate-400">
              Drop standard HTML/CSS/JS inside <code className="text-slate-300">/montages/</code> to auto-discover.
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Plays and scrubs animations directly inside the live 3D world and automatically drives the active Montage Layer in lockstep.
        </p>
      </div>
    </div>
  );
};
