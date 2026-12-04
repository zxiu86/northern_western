import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Compass,
  Crosshair,
  Film,
  Layers,
  LayoutDashboard,
  Moon,
  PauseCircle,
  Play,
  PlayCircle,
  PlusCircle,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  ElementGroupSummary,
  ElementSummary,
  RegionId,
  SubmissionReceipt,
  WorldSnapshot,
} from '../api/APIContract';
import {
  CustomElementSubmissionInput,
  DiscoveredPluginDescriptor,
  FollowerRecord,
} from '../assist/Assist';
import {
  WorldConfig,
  WorldConfigSectionId,
  WorldTemplate,
} from '../config/WorldConfigTypes';
import {
  LiveAnimationPlayerState,
  LivePlayerCameraMode,
  LivePlayerLightingMode,
  LivePlayerTargetKind,
} from '../elements/shared/LiveAnimationPlayer';
import { MontageDescriptor } from '../montage/MontageTypes';
import {
  AspectRatioPreset,
  RenderJob,
  RenderSettings,
  RenderSystemCapabilities,
} from '../rendering/RenderTypes';
import { WorldPerformanceMetrics } from '../world/WorldScene';
import { AnimationPlayerPanel } from './AnimationPlayerPanel';
import { AssistPanel } from './AssistPanel';
import { ElementPanel } from './ElementPanel';
import { ErrorPanel } from './ErrorPanel';
import { RenderStudioPanel } from './RenderStudioPanel';
import { SettingsPanel } from './SettingsPanel';
import { WorldConfigPanel } from './WorldConfigPanel';

type DockTab =
  | 'explore'
  | 'elements'
  | 'world'
  | 'player'
  | 'render'
  | 'assist'
  | 'diagnostics'
  | 'settings';

interface WorldUIProps {
  snapshot: WorldSnapshot;
  groups?: ElementGroupSummary[];
  receipts: SubmissionReceipt[];
  catalog: DiscoveredPluginDescriptor[];
  metrics: WorldPerformanceMetrics;
  selectedElementId: string | null;
  isNight: boolean;
  shadowsEnabled: boolean;
  showBridgeZones: boolean;
  hasCameraDirector: boolean;
  cinematicActive: boolean;
  renderJobs: RenderJob[];
  systemCapabilities: RenderSystemCapabilities | null;
  worldConfig: WorldConfig;
  templates: WorldTemplate[];
  activeTemplateId: string | null;
  previewTemplateName: string | null;
  onUpdateWorldSection: <S extends WorldConfigSectionId>(
    section: S,
    patch: Partial<WorldConfig[S]>
  ) => void;
  onResetWorldSetting: <S extends WorldConfigSectionId, K extends keyof WorldConfig[S]>(
    section: S,
    key: K
  ) => void;
  onResetWorldSection: (section: WorldConfigSectionId) => void;
  onResetAllWorld: () => void;
  onPreviewTemplate: (templateId: string) => void;
  onCommitPreview: () => void;
  onRevertPreview: () => void;
  onApplyTemplate: (templateId: string) => void;
  onSaveEditsToTemplate: (templateId: string, name?: string, description?: string) => void;
  onSaveAsNewTemplate: (name: string, description: string) => void;
  onRenameTemplate: (templateId: string, newName: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  onResetBuiltInTemplate: (templateId: string) => void;
  onToggleCinematicTour: () => void;
  onInteractElement: (elementId: string, action: string) => void;
  onToggleNight: (night: boolean) => void;
  onToggleShadows: (enabled: boolean) => void;
  onToggleBridgeZones: (visible: boolean) => void;
  onResetCamera: () => void;
  onFocusRegion: (region: RegionId) => void;
  onSelectElement: (id: string | null) => void;
  onFocusElement: (element: ElementSummary) => void;
  onRemoveElement: (elementId: string) => void;
  onDisableElement: (elementId: string) => void;
  onEnableElement: (elementId: string) => void;
  onSubmitElement: (input: CustomElementSubmissionInput) => SubmissionReceipt;
  onAddFollower: (follower: FollowerRecord) => SubmissionReceipt;
  onSyncFollowers: () => void;
  onTestBridgeRejection: () => SubmissionReceipt;
  onTestRegionRejection: () => SubmissionReceipt;
  onClearErrors: () => void;
  onEnqueueRender: (settings: RenderSettings) => void;
  onPauseRender: (jobId: string) => void;
  onResumeRender: (jobId: string) => void;
  onCancelRender: (jobId: string) => void;
  onRetryRender: (jobId: string) => void;
  onRemoveRender: (jobId: string) => void;
  onClearFinishedRenders: () => void;
  isRenderPaused: (jobId: string) => boolean;
  livePlayer: LiveAnimationPlayerState;
  onSelectLiveTarget: (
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
  onToggleLivePlayPause: () => void;
  onSeekLivePlayer: (timeSeconds: number) => void;
  onRestartLivePlayer: () => void;
  onStopLivePlayer: () => void;
  onChangeLiveSpeed: (speed: number) => void;
  onToggleLiveLoop: (loop: boolean) => void;
  onChangeLiveCameraMode: (mode: LivePlayerCameraMode) => void;
  onChangeLiveLightingMode: (mode: LivePlayerLightingMode) => void;
  viewportFrame?: 'auto' | '9:16' | '16:9';
  onChangeViewportFrame?: (frame: 'auto' | '9:16' | '16:9') => void;
  montages?: MontageDescriptor[];
  activeMontageId?: string | null;
  onSelectMontageId?: (id: string | null) => void;
  onRefreshMontages?: () => void;
  onOpenAdmin?: () => void;
}

export const WorldUI: React.FC<WorldUIProps> = ({
  snapshot,
  groups = [],
  receipts,
  catalog,
  metrics,
  selectedElementId,
  isNight,
  shadowsEnabled,
  showBridgeZones,
  hasCameraDirector,
  cinematicActive,
  renderJobs,
  systemCapabilities,
  worldConfig,
  templates,
  activeTemplateId,
  previewTemplateName,
  onUpdateWorldSection,
  onResetWorldSetting,
  onResetWorldSection,
  onResetAllWorld,
  onPreviewTemplate,
  onCommitPreview,
  onRevertPreview,
  onApplyTemplate,
  onSaveEditsToTemplate,
  onSaveAsNewTemplate,
  onRenameTemplate,
  onDeleteTemplate,
  onResetBuiltInTemplate,
  onToggleCinematicTour,
  onInteractElement,
  onToggleNight,
  onToggleShadows,
  onToggleBridgeZones,
  onResetCamera,
  onFocusRegion,
  onSelectElement,
  onFocusElement,
  onRemoveElement,
  onDisableElement,
  onEnableElement,
  onSubmitElement,
  onAddFollower,
  onSyncFollowers,
  onTestBridgeRejection,
  onTestRegionRejection,
  onClearErrors,
  onEnqueueRender,
  onPauseRender,
  onResumeRender,
  onCancelRender,
  onRetryRender,
  onRemoveRender,
  onClearFinishedRenders,
  isRenderPaused,
  livePlayer,
  onSelectLiveTarget,
  onToggleLivePlayPause,
  onSeekLivePlayer,
  onRestartLivePlayer,
  onStopLivePlayer,
  onChangeLiveSpeed,
  onToggleLiveLoop,
  onChangeLiveCameraMode,
  onChangeLiveLightingMode,
  viewportFrame = 'auto',
  onChangeViewportFrame,
  montages = [],
  activeMontageId = null,
  onSelectMontageId,
  onRefreshMontages,
  onOpenAdmin,
}) => {
  const [dockOpen, setDockOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<DockTab>('explore');
  const [exploreRegion, setExploreRegion] = useState<'all' | RegionId>('all');
  const [preselectedRenderId, setPreselectedRenderId] = useState<string | null>(null);
  const [preselectedAspectRatio, setPreselectedAspectRatio] = useState<AspectRatioPreset | null>(null);

  const openRenderForElement = (el: ElementSummary) => {
    setPreselectedRenderId(el.id);
    if (viewportFrame === '9:16') {
      setPreselectedAspectRatio('9:16');
    }
    setActiveTab('render');
    setDockOpen(true);
  };

  const openLivePlayerForElement = (el: ElementSummary) => {
    const isDir = Boolean(el.interaction?.isCameraDirector);
    onSelectLiveTarget(
      {
        id: el.id,
        name: el.name,
        isCameraDirector: isDir,
        durationSeconds: el.animation?.durationSeconds ?? (isDir ? 68 : 8),
      },
      true
    );
    setActiveTab('player');
    setDockOpen(true);
  };

  useEffect(() => {
    if (livePlayer.active && livePlayer.targetKind === 'group') {
      setActiveTab('player');
      setDockOpen(true);
    }
  }, [livePlayer.active, livePlayer.targetKind, livePlayer.groupId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectedElement = useMemo(
    () => snapshot.elements.find((e) => e.id === selectedElementId) || null,
    [snapshot.elements, selectedElementId]
  );

  const riverCityFilmElement = useMemo(
    () => snapshot.elements.find((e) => e.active && e.type === 'river-city-film') || null,
    [snapshot.elements]
  );
  const riverCityFilmPlaying =
    Boolean(riverCityFilmElement) &&
    livePlayer.active &&
    livePlayer.targetId === riverCityFilmElement?.id &&
    livePlayer.playing;

  const twinPoleElement = useMemo(
    () => snapshot.elements.find((e) => e.active && e.type === 'twin-pole-opening') || null,
    [snapshot.elements]
  );
  const twinPolePlaying =
    Boolean(twinPoleElement) &&
    livePlayer.active &&
    livePlayer.targetId === twinPoleElement?.id &&
    livePlayer.playing;

  const errorCount = snapshot.errors.length;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-4">
      {/* Top Bar: Minimal header leaving center viewport 100% open */}
      <header className="flex items-center justify-between gap-1.5 sm:gap-2.5 min-w-0">
        <div className="pointer-events-auto flex items-center gap-2 sm:gap-2.5 px-2 sm:px-3 py-1.5 rounded-xl bg-slate-900/95 border border-slate-700/80 shadow-lg shrink-0">
          <h1 className="font-display text-[11px] sm:text-sm font-semibold tracking-tight text-slate-50 whitespace-nowrap truncate max-w-[96px] sm:max-w-none">
            River City World
          </h1>
          <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-slate-400 font-mono-tabular whitespace-nowrap">
            <span data-testid="active-element-count">{snapshot.stats.totalActive} active</span>
            <span aria-hidden="true">·</span>
            <span>{metrics.fps} FPS</span>
            <span aria-hidden="true">·</span>
            <span data-testid="diagnostic-error-count">{errorCount} logs</span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
          {riverCityFilmElement && (
            <button
              type="button"
              data-testid="river-city-film-toggle"
              onClick={() => {
                if (livePlayer.active && livePlayer.targetId === riverCityFilmElement.id) {
                  onToggleLivePlayPause();
                } else {
                  openLivePlayerForElement(riverCityFilmElement);
                }
              }}
              aria-pressed={riverCityFilmPlaying}
              aria-label={riverCityFilmPlaying ? 'Pause River City narrative film' : 'Play River City narrative film'}
              className={`h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors ${
                riverCityFilmPlaying
                  ? 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950 font-semibold'
                  : 'bg-slate-900/95 hover:bg-slate-800 border-emerald-700/60 text-emerald-200'
              }`}
            >
              {riverCityFilmPlaying ? (
                <PauseCircle className="w-4 h-4 shrink-0" />
              ) : (
                <Play className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className="hidden sm:inline" dir="rtl">
                {riverCityFilmPlaying ? 'إيقاف الفيلم' : 'فيلم مدينة النهر'}
              </span>
            </button>
          )}

          {twinPoleElement && (
            <button
              type="button"
              data-testid="twin-pole-intro-toggle"
              onClick={() => {
                if (livePlayer.active && livePlayer.targetId === twinPoleElement.id) {
                  onToggleLivePlayPause();
                } else {
                  openLivePlayerForElement(twinPoleElement);
                }
              }}
              aria-pressed={twinPolePlaying}
              aria-label={twinPolePlaying ? 'Pause Twin-Pole opening film' : 'Play Twin-Pole opening film'}
              className={`h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors ${
                twinPolePlaying
                  ? 'bg-sky-500 hover:bg-sky-400 border-sky-400 text-slate-950 font-semibold'
                  : 'bg-slate-900/95 hover:bg-slate-800 border-sky-700/60 text-sky-200'
              }`}
            >
              {twinPolePlaying ? (
                <PauseCircle className="w-4 h-4 shrink-0" />
              ) : (
                <Play className="w-4 h-4 text-sky-400 shrink-0" />
              )}
              <span className="hidden sm:inline" dir="rtl">
                {twinPolePlaying ? 'إيقاف الافتتاح' : 'افتتاح القطبين'}
              </span>
            </button>
          )}

          {hasCameraDirector && (
            <button
              type="button"
              data-testid="cinema-tour-toggle"
              onClick={onToggleCinematicTour}
              aria-pressed={cinematicActive}
              aria-label={cinematicActive ? 'Pause cinematic world tour' : 'Start cinematic world tour'}
              className={`h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors ${
                cinematicActive
                  ? 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950 font-semibold'
                  : 'bg-slate-900/95 hover:bg-slate-800 border-slate-700/80 text-slate-100'
              }`}
            >
              {cinematicActive ? (
                <PauseCircle className="w-4 h-4 shrink-0" />
              ) : (
                <Film className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {cinematicActive ? 'Pause Tour' : 'Cinema Tour'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleNight(!isNight)}
            aria-label={isNight ? 'Switch to Daylight mode' : 'Switch to Night mode'}
            className="h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl bg-slate-900/95 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors"
          >
            {isNight ? <Sun className="w-4 h-4 text-amber-400 shrink-0" /> : <Moon className="w-4 h-4 text-sky-300 shrink-0" />}
            <span className="hidden sm:inline">{isNight ? 'Daylight' : 'Night'}</span>
          </button>

          <button
            type="button"
            onClick={onResetCamera}
            aria-label="Reset camera to full world view"
            className="h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl bg-slate-900/95 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors"
          >
            <RotateCcw className="w-4 h-4 text-slate-300 shrink-0" />
            <span className="hidden xl:inline">Reset View</span>
            <span className="hidden sm:inline xl:hidden">Reset</span>
          </button>

          {onOpenAdmin && (
            <button
              type="button"
              data-testid="open-admin-page-btn"
              onClick={onOpenAdmin}
              aria-label="Open standalone Admin Console"
              className="h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl bg-amber-500 hover:bg-amber-400 border border-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors"
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">صفحة الإدارة · Admin</span>
              <span className="hidden sm:inline xl:hidden">Admin</span>
            </button>
          )}

          {onChangeViewportFrame && (
            <button
              type="button"
              data-testid="viewport-frame-toggle"
              onClick={() =>
                onChangeViewportFrame(viewportFrame === '9:16' ? 'auto' : '9:16')
              }
              aria-pressed={viewportFrame === '9:16'}
              aria-label="Toggle 9:16 vertical short-form frame preview"
              className={`h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors ${
                viewportFrame === '9:16'
                  ? 'bg-emerald-500 hover:bg-emerald-400 border-emerald-400 text-slate-950 font-semibold'
                  : 'bg-slate-900/95 hover:bg-slate-800 border-slate-700/80 text-slate-100'
              }`}
            >
              <Smartphone className={`w-4 h-4 shrink-0 ${viewportFrame === '9:16' ? 'text-slate-950' : 'text-emerald-400'}`} />
              <span className="hidden sm:inline">
                {viewportFrame === '9:16' ? '9:16' : '9:16'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="dock-toggle-btn"
            onClick={() => setDockOpen((v) => !v)}
            aria-expanded={dockOpen}
            aria-label={dockOpen ? 'Hide control dock' : 'Show control dock'}
            className="h-8 w-8 sm:h-9 sm:w-auto px-0 sm:px-2.5 justify-center rounded-xl bg-slate-900/95 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shadow-lg transition-colors"
          >
            {dockOpen ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronUp className="w-4 h-4 shrink-0" />}
            <span className="hidden sm:inline">{dockOpen ? 'Hide' : 'Controls'}</span>
          </button>
        </div>
      </header>

      {/* Bottom Area: Selected Element Strip + Collapsible Dock */}
      <div className="flex flex-col items-center gap-2.5 w-full">
        {selectedElement && (
          <div
            data-testid="selected-element-inspector"
            className="pointer-events-auto w-[min(1040px,96vw)] px-3.5 py-2.5 rounded-xl bg-slate-900/95 border border-amber-500/50 shadow-xl flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-50 truncate">
                  {selectedElement.name}
                </span>
                <span className="text-xs font-mono-tabular text-amber-400">
                  {selectedElement.stage}
                </span>
              </div>
              <div className="text-xs text-slate-400 font-mono-tabular truncate">
                {selectedElement.id} · {selectedElement.type} · {selectedElement.region} · slot {selectedElement.placement.slotId}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedElement.active &&
                selectedElement.interaction.actions?.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onInteractElement(selectedElement.id, act.id)}
                    className="h-9 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    {act.label}
                  </button>
                ))}
              {selectedElement.active &&
                (selectedElement.animation?.hasAnimation === true ||
                  selectedElement.interaction?.isCameraDirector === true) && (
                  <>
                    <button
                      type="button"
                      onClick={() => openLivePlayerForElement(selectedElement)}
                      className="h-9 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/50 text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Play Live
                    </button>
                    <button
                      type="button"
                      onClick={() => openRenderForElement(selectedElement)}
                      className="h-9 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Clapperboard className="w-3.5 h-3.5" />
                      Export Video
                    </button>
                  </>
                )}
              <button
                type="button"
                onClick={() => onFocusElement(selectedElement)}
                className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5" />
                Focus
              </button>
              {selectedElement.active ? (
                <button
                  type="button"
                  onClick={() => onDisableElement(selectedElement.id)}
                  className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  Disable
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onEnableElement(selectedElement.id)}
                  className="h-9 px-3 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-700/60 text-emerald-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  Enable
                </button>
              )}
              <button
                type="button"
                onClick={() => onRemoveElement(selectedElement.id)}
                className="h-9 px-3 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-800/60 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
              <button
                type="button"
                onClick={() => onSelectElement(null)}
                aria-label="Close selected element inspector"
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {dockOpen && (
          <section
            aria-label="World Management Dock"
            className="pointer-events-auto w-[min(1040px,96vw)] rounded-2xl bg-slate-900/95 border border-slate-700/80 shadow-2xl overflow-hidden"
          >
            {/* Dock Navigation Tabs */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 overflow-x-auto world-scroll">
              <nav className="flex items-center gap-1" aria-label="Dock sections">
                <TabButton
                  active={activeTab === 'explore'}
                  onClick={() => setActiveTab('explore')}
                  icon={<Compass className="w-3.5 h-3.5" />}
                  label="Explore"
                />
                <TabButton
                  active={activeTab === 'elements'}
                  onClick={() => setActiveTab('elements')}
                  icon={<Layers className="w-3.5 h-3.5" />}
                  label={`Elements (${snapshot.stats.totalActive})`}
                />
                <TabButton
                  active={activeTab === 'world'}
                  testId="dock-tab-world"
                  onClick={() => setActiveTab('world')}
                  icon={<Sliders className="w-3.5 h-3.5" />}
                  label="World Config"
                />
                <TabButton
                  active={activeTab === 'player'}
                  testId="dock-tab-player"
                  onClick={() => setActiveTab('player')}
                  icon={<PlayCircle className="w-3.5 h-3.5" />}
                  label={livePlayer.playing ? 'Live Player ●' : 'Live Player'}
                />
                <TabButton
                  active={activeTab === 'render'}
                  testId="dock-tab-render"
                  onClick={() => setActiveTab('render')}
                  icon={<Clapperboard className="w-3.5 h-3.5" />}
                  label={`Render Studio${renderJobs.length > 0 ? ` (${renderJobs.length})` : ''}`}
                />
                <TabButton
                  active={activeTab === 'assist'}
                  onClick={() => setActiveTab('assist')}
                  icon={<PlusCircle className="w-3.5 h-3.5" />}
                  label="Assist Hub"
                />
                <TabButton
                  active={activeTab === 'diagnostics'}
                  onClick={() => setActiveTab('diagnostics')}
                  icon={<ShieldAlert className="w-3.5 h-3.5" />}
                  label={`Diagnostics (${errorCount})`}
                />
                <TabButton
                  active={activeTab === 'settings'}
                  onClick={() => setActiveTab('settings')}
                  icon={<Settings className="w-3.5 h-3.5" />}
                  label="Settings"
                />
              </nav>

              <span className="hidden 2xl:inline text-[11px] text-slate-500 font-mono-tabular whitespace-nowrap pr-1">
                Drag · Scroll · H to hide
              </span>
            </div>

            {/* Active Tab Body */}
            <div className="p-3 sm:p-3.5 max-h-[50vh] overflow-y-auto world-scroll">
              {activeTab === 'explore' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-950 border border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setExploreRegion('all');
                          onResetCamera();
                        }}
                        className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                          exploreRegion === 'all'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        Full World
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExploreRegion('north');
                          onFocusRegion('north');
                        }}
                        className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                          exploreRegion === 'north'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        North Reserve ({snapshot.stats.northCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExploreRegion('south');
                          onFocusRegion('south');
                        }}
                        className={`h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                          exploreRegion === 'south'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        River City ({snapshot.stats.southCount})
                      </button>
                    </div>

                    <div className="text-xs text-slate-400 font-mono-tabular">
                      1 Protected Bridge · South Border Checkpoint
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(exploreRegion === 'all' || exploreRegion === 'south') && (
                      <button
                        type="button"
                        onClick={() => onFocusRegion('south')}
                        className="p-3 rounded-lg bg-slate-950/80 hover:bg-slate-800/90 border border-slate-800 hover:border-slate-600 text-left transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            South River City (Unified Urban Territory)
                          </span>
                          <span className="text-[11px] font-mono-tabular text-amber-400 shrink-0">
                            {snapshot.geography.occupiedUrbanCount}/{snapshot.geography.totalUrbanCapacity} lots
                          </span>
                        </div>
                        <div className="text-xs text-amber-400/90 mt-0.5" dir="rtl">
                          مدينة النهر — الضفة الجنوبية المتكاملة
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          Active south elements: {snapshot.stats.southCount} · Curved arterial & collector road network
                        </div>
                      </button>
                    )}

                    {(exploreRegion === 'all' || exploreRegion === 'north') && (
                      <button
                        type="button"
                        onClick={() => onFocusRegion('north')}
                        className="p-3 rounded-lg bg-slate-950/80 hover:bg-slate-800/90 border border-slate-800 hover:border-slate-600 text-left transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-100">
                            North Reserve & International Highway
                          </span>
                          <span className="text-[11px] font-mono-tabular text-emerald-400 shrink-0">
                            Protected Open Green
                          </span>
                        </div>
                        <div className="text-xs text-amber-400/90 mt-0.5" dir="rtl">
                          الضفة الشمالية والطريق السريع الدولي
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          Open green countryside · Single divided expressway extending north to horizon
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'elements' && (
                <ElementPanel
                  elements={snapshot.elements}
                  selectedElementId={selectedElementId}
                  onSelectElement={(el) => {
                    onSelectElement(el.id);
                    onFocusElement(el);
                  }}
                  onFocusElement={onFocusElement}
                  onPlayLiveAnimation={openLivePlayerForElement}
                  onExportAnimation={openRenderForElement}
                  onDisableElement={onDisableElement}
                  onEnableElement={onEnableElement}
                  onRemoveElement={onRemoveElement}
                />
              )}

              {activeTab === 'world' && (
                <WorldConfigPanel
                  config={worldConfig}
                  templates={templates}
                  activeTemplateId={activeTemplateId}
                  previewTemplateName={previewTemplateName}
                  metrics={metrics}
                  onUpdateSection={onUpdateWorldSection}
                  onResetSetting={onResetWorldSetting}
                  onResetSection={onResetWorldSection}
                  onResetAll={onResetAllWorld}
                  onPreviewTemplate={onPreviewTemplate}
                  onCommitPreview={onCommitPreview}
                  onRevertPreview={onRevertPreview}
                  onApplyTemplate={onApplyTemplate}
                  onSaveEditsToTemplate={onSaveEditsToTemplate}
                  onSaveAsNewTemplate={onSaveAsNewTemplate}
                  onRenameTemplate={onRenameTemplate}
                  onDeleteTemplate={onDeleteTemplate}
                  onResetBuiltInTemplate={onResetBuiltInTemplate}
                />
              )}

              {activeTab === 'player' && (
                <AnimationPlayerPanel
                  elements={snapshot.elements}
                  groups={groups}
                  playerState={livePlayer}
                  onSelectTarget={(target, autoPlay) => onSelectLiveTarget(target, autoPlay ?? true)}
                  onTogglePlayPause={onToggleLivePlayPause}
                  onSeek={onSeekLivePlayer}
                  onRestart={onRestartLivePlayer}
                  onStop={onStopLivePlayer}
                  onChangeSpeed={onChangeLiveSpeed}
                  onToggleLoop={onToggleLiveLoop}
                  onChangeCameraMode={onChangeLiveCameraMode}
                  onChangeLightingMode={onChangeLiveLightingMode}
                  viewportFrame={viewportFrame}
                  onChangeViewportFrame={onChangeViewportFrame}
                  montages={montages}
                  activeMontageId={activeMontageId}
                  onSelectMontageId={onSelectMontageId}
                  onRefreshMontages={onRefreshMontages}
                  onOpenExportForTarget={(elId) => {
                    setPreselectedRenderId(elId);
                    if (viewportFrame === '9:16') {
                      setPreselectedAspectRatio('9:16');
                    }
                    setActiveTab('render');
                  }}
                />
              )}

              {activeTab === 'render' && (
                <RenderStudioPanel
                  elements={snapshot.elements}
                  groups={groups}
                  jobs={renderJobs}
                  systemCapabilities={systemCapabilities}
                  montages={montages}
                  activeMontageId={activeMontageId}
                  onSelectMontageId={onSelectMontageId}
                  preselectedTargetId={preselectedRenderId}
                  onClearPreselectedTarget={() => setPreselectedRenderId(null)}
                  preselectedAspectRatio={preselectedAspectRatio}
                  onClearPreselectedAspectRatio={() => setPreselectedAspectRatio(null)}
                  onEnqueueRender={onEnqueueRender}
                  onPauseJob={onPauseRender}
                  onResumeJob={onResumeRender}
                  onCancelJob={onCancelRender}
                  onRetryJob={onRetryRender}
                  onRemoveJob={onRemoveRender}
                  onClearFinished={onClearFinishedRenders}
                  isJobPaused={isRenderPaused}
                />
              )}

              {activeTab === 'assist' && (
                <AssistPanel
                  catalog={catalog}
                  receipts={receipts}
                  onSubmitElement={onSubmitElement}
                  onAddFollower={onAddFollower}
                  onSyncFollowers={onSyncFollowers}
                  onTestBridgeRejection={onTestBridgeRejection}
                  onTestRegionRejection={onTestRegionRejection}
                />
              )}

              {activeTab === 'diagnostics' && (
                <ErrorPanel errors={snapshot.errors} onClearErrors={onClearErrors} />
              )}

              {activeTab === 'settings' && (
                <SettingsPanel
                  isNight={isNight}
                  onToggleNight={onToggleNight}
                  shadowsEnabled={shadowsEnabled}
                  onToggleShadows={onToggleShadows}
                  showBridgeZones={showBridgeZones}
                  onToggleBridgeZones={onToggleBridgeZones}
                  metrics={metrics}
                  activeCount={snapshot.stats.totalActive}
                  northCount={snapshot.stats.northCount}
                  southCount={snapshot.stats.southCount}
                  onOpenWorldConfig={() => setActiveTab('world')}
                />
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

interface TabButtonProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  testId?: string;
}

const TabButton: React.FC<TabButtonProps> = ({ active, onClick, icon, label, testId }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={onClick}
    className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
      active
        ? 'bg-amber-500 text-slate-950 font-semibold'
        : 'text-slate-300 hover:text-white hover:bg-slate-800'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
