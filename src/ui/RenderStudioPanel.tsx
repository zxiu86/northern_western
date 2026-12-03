import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Cpu,
  Download,
  ListPlus,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ElementGroupSummary, ElementSummary } from '../api/APIContract';
import { MontageDescriptor } from '../montage/MontageTypes';
import { computeAdaptivePipelinePlan } from '../rendering/AdaptiveScheduler';
import { probeCodecSupport } from '../rendering/RenderCapabilities';
import {
  ASPECT_RATIOS,
  FPS_OPTIONS,
  QUALITY_PROFILES,
  RESOLUTION_PRESETS,
  buildAnimationCatalog,
  calculateTargetBitrate,
  calculateTotalFrames,
  estimateFileSizeBytes,
  resolveRenderDimensions,
  sanitizeFilename,
} from '../rendering/RenderTimeline';
import {
  AspectRatioPreset,
  CodecCapabilityResult,
  LightingMode,
  PerformanceMode,
  RenderFpsOption,
  RenderJob,
  RenderQualityPreset,
  RenderSettings,
  RenderSystemCapabilities,
  ResolutionPreset,
  VideoFormat,
} from '../rendering/RenderTypes';

interface RenderStudioPanelProps {
  elements: ElementSummary[];
  groups?: ElementGroupSummary[];
  jobs: RenderJob[];
  systemCapabilities: RenderSystemCapabilities | null;
  montages?: MontageDescriptor[];
  activeMontageId?: string | null;
  onSelectMontageId?: (id: string | null) => void;
  preselectedTargetId: string | null;
  onClearPreselectedTarget: () => void;
  preselectedAspectRatio?: AspectRatioPreset | null;
  onClearPreselectedAspectRatio?: () => void;
  onEnqueueRender: (settings: RenderSettings) => void;
  onPauseJob: (jobId: string) => void;
  onResumeJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
  onRemoveJob: (jobId: string) => void;
  onClearFinished: () => void;
  isJobPaused: (jobId: string) => boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0.0s';
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.floor(seconds % 60);
  return `${mins}m ${rem}s`;
}

export const RenderStudioPanel: React.FC<RenderStudioPanelProps> = ({
  elements,
  groups = [],
  jobs,
  systemCapabilities,
  montages = [],
  activeMontageId = null,
  onSelectMontageId,
  preselectedTargetId,
  onClearPreselectedTarget,
  preselectedAspectRatio = null,
  onClearPreselectedAspectRatio,
  onEnqueueRender,
  onPauseJob,
  onResumeJob,
  onCancelJob,
  onRetryJob,
  onRemoveJob,
  onClearFinished,
  isJobPaused,
}) => {
  const catalog = useMemo(() => buildAnimationCatalog(elements, groups), [elements, groups]);
  const groupCatalog = useMemo(() => catalog.filter((c) => c.kind === 'group'), [catalog]);
  const elementCatalog = useMemo(() => catalog.filter((c) => c.kind !== 'group'), [catalog]);

  const [targetId, setTargetId] = useState<string>(() => catalog[0]?.id ?? '');
  const [durationSeconds, setDurationSeconds] = useState<number>(
    () => catalog[0]?.defaultDurationSeconds ?? 8
  );
  const [startOffsetSeconds, setStartOffsetSeconds] = useState<number>(0);
  const [resolutionPreset, setResolutionPreset] = useState<ResolutionPreset>('720p');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioPreset>('16:9');
  const [customWidth, setCustomWidth] = useState<number>(1280);
  const [customHeight, setCustomHeight] = useState<number>(720);
  const [fps, setFps] = useState<RenderFpsOption>(30);
  const [quality, setQuality] = useState<RenderQualityPreset>('standard');
  const [format, setFormat] = useState<VideoFormat>('webm');
  const [lightingMode, setLightingMode] = useState<LightingMode>('live');
  const [performanceMode, setPerformanceMode] = useState<PerformanceMode>('performance');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const advancedSectionRef = React.useRef<HTMLDivElement | null>(null);
  const [workerThreads, setWorkerThreads] = useState<number | 'auto'>('auto');
  const [shadowsOverride, setShadowsOverride] = useState<'profile' | 'on' | 'off'>('profile');
  const [antialiasOverride, setAntialiasOverride] = useState<'profile' | 'on' | 'off'>('profile');
  const [filename, setFilename] = useState<string>('twin-bank-tour');
  const [filenameDirty, setFilenameDirty] = useState(false);
  const [codecCap, setCodecCap] = useState<CodecCapabilityResult | null>(null);
  const [probingCodec, setProbingCodec] = useState(false);

  useEffect(() => {
    if (showAdvanced) {
      advancedSectionRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [showAdvanced]);

  // Sync default selection once catalog populates or preselectedTargetId arrives
  useEffect(() => {
    if (preselectedTargetId) {
      const match = catalog.find((c) => c.id === preselectedTargetId);
      if (match) {
        setTargetId(match.id);
        setDurationSeconds(match.defaultDurationSeconds);
        if (!filenameDirty) {
          setFilename(match.id);
        }
      }
      onClearPreselectedTarget();
      return;
    }

    const activeValid = catalog.some((c) => c.id === targetId);
    if ((!targetId || !activeValid) && catalog.length > 0) {
      const first = catalog[0];
      setTargetId(first.id);
      setDurationSeconds(first.defaultDurationSeconds);
      if (!filenameDirty) {
        setFilename(first.id);
      }
    }
  }, [catalog, preselectedTargetId, targetId, filenameDirty, onClearPreselectedTarget]);

  useEffect(() => {
    if (preselectedAspectRatio && ASPECT_RATIOS[preselectedAspectRatio]) {
      setAspectRatio(preselectedAspectRatio);
      onClearPreselectedAspectRatio?.();
    }
  }, [preselectedAspectRatio, onClearPreselectedAspectRatio]);

  const selectedEntry = useMemo(
    () => catalog.find((c) => c.id === targetId) ?? catalog[0] ?? null,
    [catalog, targetId]
  );
  const maxDurationSeconds = Math.max(180, Math.ceil(selectedEntry?.defaultDurationSeconds ?? 180));

  const maxDim = useMemo(() => {
    if (!systemCapabilities) return 4096;
    return Math.min(4096, systemCapabilities.maxTextureSize, systemCapabilities.maxRenderbufferSize);
  }, [systemCapabilities]);

  const dimensions = useMemo(
    () => resolveRenderDimensions(resolutionPreset, aspectRatio, customWidth, customHeight, maxDim),
    [resolutionPreset, aspectRatio, customWidth, customHeight, maxDim]
  );

  const totalFrames = useMemo(
    () => calculateTotalFrames(durationSeconds, fps),
    [durationSeconds, fps]
  );

  const targetBitrate = useMemo(
    () => calculateTargetBitrate(dimensions.width, dimensions.height, fps, quality),
    [dimensions.width, dimensions.height, fps, quality]
  );

  const estimatedBytes = useMemo(
    () => estimateFileSizeBytes(targetBitrate, durationSeconds),
    [targetBitrate, durationSeconds]
  );

  const pipelinePlanPreview = useMemo(() => {
    if (!systemCapabilities) return null;
    return computeAdaptivePipelinePlan({
      mode: performanceMode,
      quality,
      width: dimensions.width,
      height: dimensions.height,
      fps,
      hardwareConcurrency: systemCapabilities.hardwareConcurrency,
      isSoftwareGl: systemCapabilities.isSoftwareGl,
      pboAsyncSupported: systemCapabilities.pboAsyncSupported,
      workerSupported: systemCapabilities.workerSupported,
      workerWebCodecsSupported: systemCapabilities.workerWebCodecsSupported,
      offscreenWebglSupported: systemCapabilities.offscreenWebgl2Supported,
      totalFrames,
      workerThreadsOverride: workerThreads,
      isMobile: systemCapabilities.isMobile,
      deviceMemoryGB: systemCapabilities.deviceMemoryGB,
    });
  }, [
    systemCapabilities,
    performanceMode,
    quality,
    dimensions.width,
    dimensions.height,
    fps,
    totalFrames,
    workerThreads,
  ]);

  // Dynamically probe browser encoder support whenever format/dimensions/fps/bitrate/mode/quality change
  useEffect(() => {
    let active = true;
    setProbingCodec(true);
    void probeCodecSupport(
      format,
      dimensions.width,
      dimensions.height,
      fps,
      targetBitrate,
      performanceMode,
      quality
    ).then((res) => {
      if (!active) return;
      setCodecCap(res);
      setProbingCodec(false);
    });
    return () => {
      active = false;
    };
  }, [format, dimensions.width, dimensions.height, fps, targetBitrate, performanceMode, quality]);

  const handleSelectTarget = (nextId: string) => {
    setTargetId(nextId);
    const entry = catalog.find((c) => c.id === nextId);
    if (entry) {
      setDurationSeconds(entry.defaultDurationSeconds);
      if (!filenameDirty) {
        setFilename(entry.id);
      }
    }
  };

  const selectedMontage = useMemo(
    () => (activeMontageId ? montages.find((m) => m.id === activeMontageId) ?? null : null),
    [montages, activeMontageId]
  );

  const buildSettings = (): RenderSettings | null => {
    if (!selectedEntry) return null;
    return {
      targetId: selectedEntry.id,
      targetName: selectedEntry.name,
      targetKind: selectedEntry.kind ?? 'element',
      targetGroupId: selectedEntry.groupId,
      isCameraDirector: selectedEntry.isCameraDirector,
      montageId: selectedMontage ? selectedMontage.id : null,
      montageName: selectedMontage?.name,
      durationSeconds: Math.max(0.2, durationSeconds),
      startOffsetSeconds: Math.max(0, startOffsetSeconds),
      fps,
      resolutionPreset,
      aspectRatio,
      customWidth: dimensions.width,
      customHeight: dimensions.height,
      quality,
      format,
      lightingMode,
      filename: sanitizeFilename(
        filename || (selectedEntry.groupId ? `group-${selectedEntry.groupId}` : selectedEntry.id),
        format
      ),
      performanceMode,
      workerThreads,
      shadowsOverride,
      antialiasOverride,
    };
  };

  const handleStartExport = () => {
    const s = buildSettings();
    if (!s) return;
    onEnqueueRender(s);
  };

  const canExport = Boolean(selectedEntry) && !probingCodec && Boolean(codecCap?.supported);
  const finishedCount = jobs.filter(
    (j) => j.status === 'Completed' || j.status === 'Cancelled' || j.status === 'Failed'
  ).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
      {/* Left: Offline Render Configuration */}
      <div className="lg:col-span-6 p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2 min-h-[240px]">
        <div className="flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5 whitespace-nowrap">
            <Clapperboard className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            Offline Render Settings
          </h3>
          <span className="text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap">
            Fixed-Time · Viewport Independent
          </span>
        </div>

        <div className="max-h-[250px] overflow-y-auto world-scroll pr-1 flex flex-col gap-2">

        {/* Animation Target & Auto-Composited Montage Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Target Animation ({catalog.length} available)</span>
            <select
              data-testid="render-target-select"
              value={selectedEntry?.id ?? ''}
              onChange={(e) => handleSelectTarget(e.target.value)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {catalog.length === 0 ? (
                <option value="">No animated elements active</option>
              ) : (
                <>
                  {groupCatalog.length > 0 && (
                    <optgroup label="Groups (Group ID — Isolated Group Export)">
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

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Montage Layer ({montages.length} discovered)</span>
            <select
              data-testid="render-montage-select"
              value={selectedMontage?.id ?? '__none__'}
              onChange={(e) => {
                const v = e.target.value;
                onSelectMontageId?.(v === '__none__' ? null : v);
              }}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="__none__">None (3D World Only)</option>
              {montages.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({['HTML', m.hasCss ? 'CSS' : null, m.hasJs ? 'JS' : null].filter(Boolean).join('+')})
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Timing & Lighting Row */}
        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Duration (sec)</span>
            <input
              data-testid="render-duration-input"
              type="number"
              min={0.5}
              max={maxDurationSeconds}
              step={0.5}
              value={durationSeconds}
              onChange={(e) =>
                setDurationSeconds(
                  Math.max(0.5, Math.min(maxDurationSeconds, Number(e.target.value) || 1))
                )
              }
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Start Offset (sec)</span>
            <input
              data-testid="render-offset-input"
              type="number"
              min={0}
              max={120}
              step={0.5}
              value={startOffsetSeconds}
              onChange={(e) => setStartOffsetSeconds(Math.max(0, Number(e.target.value) || 0))}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Lighting Mode</span>
            <select
              data-testid="render-lighting-select"
              value={lightingMode}
              onChange={(e) => setLightingMode(e.target.value as LightingMode)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="live">Match Live</option>
              <option value="daylight">Daylight</option>
              <option value="night">Night</option>
            </select>
          </label>
        </div>

        {/* Resolution, Aspect Ratio & Custom Dimensions */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Resolution</span>
            <select
              data-testid="render-resolution-select"
              value={resolutionPreset}
              onChange={(e) => setResolutionPreset(e.target.value as ResolutionPreset)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {(Object.keys(RESOLUTION_PRESETS) as Array<Exclude<ResolutionPreset, 'custom'>>).map(
                (key) => (
                  <option key={key} value={key}>
                    {RESOLUTION_PRESETS[key].label}
                  </option>
                )
              )}
              <option value="custom">Custom W × H</option>
            </select>
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Aspect Ratio</span>
            <select
              data-testid="render-aspect-select"
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as AspectRatioPreset)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {(Object.keys(ASPECT_RATIOS) as AspectRatioPreset[]).map((key) => (
                <option key={key} value={key}>
                  {ASPECT_RATIOS[key].label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-0.5 col-span-2 sm:col-span-1">
            <span className="text-[11px] text-slate-400">Frame Rate (FPS)</span>
            <select
              data-testid="render-fps-select"
              value={fps}
              onChange={(e) => setFps(Number(e.target.value) as RenderFpsOption)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {FPS_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {f} FPS
                </option>
              ))}
            </select>
          </label>
        </div>

        {(resolutionPreset === 'custom' || aspectRatio === 'custom') && (
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-slate-400">Custom Width (px)</span>
              <input
                data-testid="render-custom-width"
                type="number"
                min={64}
                max={maxDim}
                step={2}
                value={customWidth}
                onChange={(e) => setCustomWidth(Math.max(64, Number(e.target.value) || 1280))}
                className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-slate-400">Custom Height (px)</span>
              <input
                data-testid="render-custom-height"
                type="number"
                min={64}
                max={maxDim}
                step={2}
                value={customHeight}
                onChange={(e) => setCustomHeight(Math.max(64, Number(e.target.value) || 720))}
                className="h-9 px-2.5 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100"
              />
            </label>
          </div>
        )}

        {/* Quality, Format, Performance Mode & Filename */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Quality Preset</span>
            <select
              data-testid="render-quality-select"
              value={quality}
              onChange={(e) => setQuality(e.target.value as RenderQualityPreset)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {(Object.keys(QUALITY_PROFILES) as RenderQualityPreset[]).map((key) => (
                <option key={key} value={key}>
                  {QUALITY_PROFILES[key].label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Container Format</span>
            <select
              data-testid="render-format-select"
              value={format}
              onChange={(e) => setFormat(e.target.value as VideoFormat)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="webm">WebM (VP9 / VP8)</option>
              <option value="mp4">MP4 (H.264 / AVC)</option>
            </select>
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Pipeline Mode</span>
            <select
              data-testid="render-perf-mode-select"
              value={performanceMode}
              onChange={(e) => setPerformanceMode(e.target.value as PerformanceMode)}
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="balanced">Balanced</option>
              <option value="performance">Performance</option>
              <option value="max-throughput">Max Throughput</option>
            </select>
          </label>

          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] text-slate-400">Output Filename</span>
            <input
              data-testid="render-filename-input"
              type="text"
              value={filename}
              onChange={(e) => {
                setFilenameDirty(true);
                setFilename(e.target.value);
              }}
              placeholder="twin-bank-render"
              className="h-8 px-2 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </label>
        </div>

        {/* Collapsible Advanced Pipeline Overrides */}
        <div>
          <button
            type="button"
            data-testid="render-advanced-toggle"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-[11px] text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 transition-colors"
          >
            {showAdvanced ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            <span>Advanced Pipeline & Quality Overrides</span>
          </button>

          {showAdvanced && (
            <div
              ref={advancedSectionRef}
              className="grid grid-cols-3 gap-2 mt-1.5 p-2 rounded-md bg-slate-900/70 border border-slate-800"
            >
              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-slate-400">Worker Threads</span>
                <select
                  data-testid="render-workers-select"
                  value={String(workerThreads)}
                  onChange={(e) =>
                    setWorkerThreads(e.target.value === 'auto' ? 'auto' : Number(e.target.value))
                  }
                  className="h-7 px-1.5 rounded bg-slate-950 border border-slate-700 text-[11px] font-mono-tabular text-slate-100"
                >
                  <option value="auto">Auto</option>
                  <option value="1">1 Worker</option>
                  <option value="2">2 Workers</option>
                  <option value="3">3 Workers</option>
                  <option value="4">4 Workers</option>
                  <option value="6">6 Workers</option>
                  <option value="8">8 Workers</option>
                </select>
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-slate-400">Shadows</span>
                <select
                  data-testid="render-shadows-select"
                  value={shadowsOverride}
                  onChange={(e) => setShadowsOverride(e.target.value as 'profile' | 'on' | 'off')}
                  className="h-7 px-1.5 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100"
                >
                  <option value="profile">Match Preset</option>
                  <option value="on">Force On</option>
                  <option value="off">Force Off</option>
                </select>
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[10px] text-slate-400">Antialiasing</span>
                <select
                  data-testid="render-antialias-select"
                  value={antialiasOverride}
                  onChange={(e) =>
                    setAntialiasOverride(e.target.value as 'profile' | 'on' | 'off')
                  }
                  className="h-7 px-1.5 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100"
                >
                  <option value="profile">Match Preset</option>
                  <option value="on">Force MSAA</option>
                  <option value="off">Off</option>
                </select>
              </label>
            </div>
          )}
        </div>
        </div>

        {/* Summary & Verified Capability Status */}
        <div className="p-2 rounded-md bg-slate-900/90 border border-slate-800 flex flex-col gap-1 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300 font-mono-tabular">
            <span>
              Output: <strong className="text-slate-100">{dimensions.width}×{dimensions.height}</strong> ·{' '}
              {totalFrames} frames @ {fps} FPS
            </span>
            <span>
              {(targetBitrate / 1_000_000).toFixed(1)} Mbps · ~{formatBytes(estimatedBytes)}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
            <span>{QUALITY_PROFILES[quality].description}</span>
            {systemCapabilities && (
              <span
                data-testid="render-hardware-pipeline-info"
                className="inline-flex items-center gap-1 font-mono-tabular text-[10px] text-slate-300"
              >
                <Cpu className="w-3 h-3 text-amber-400 shrink-0" />
                {selectedMontage
                  ? 'Single-Pass Montage Composite'
                  : pipelinePlanPreview?.useParallelGop
                    ? `Parallel GOP (${pipelinePlanPreview.renderWorkerCount}w)`
                    : systemCapabilities.offscreenWebgl2Supported && systemCapabilities.workerWebCodecsSupported
                      ? 'Zero-Copy Worker (1w)'
                      : systemCapabilities.pboAsyncSupported
                        ? 'PBO Async'
                        : 'Sync Readback'}{' '}
                · {systemCapabilities.workerWebCodecsSupported ? 'WebCodecs' : 'Main Thread'} ·{' '}
                {systemCapabilities.hardwareConcurrency} cores
              </span>
            )}
          </div>
          <div
            data-testid="render-capability-status"
            className={`flex items-center gap-1.5 font-mono-tabular ${
              probingCodec
                ? 'text-slate-400'
                : codecCap?.supported
                  ? 'text-emerald-400'
                  : 'text-rose-400'
            }`}
          >
            {probingCodec ? (
              <span>Probing browser encoder capabilities...</span>
            ) : codecCap?.supported ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Supported: {codecCap.note}</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{codecCap?.note || 'Encoder configuration unsupported'}</span>
              </>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            data-testid="render-export-now"
            disabled={!canExport}
            onClick={handleStartExport}
            className="flex-1 h-9 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            Render & Export Video
          </button>

          <button
            type="button"
            data-testid="render-enqueue-btn"
            disabled={!canExport}
            onClick={handleStartExport}
            className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <ListPlus className="w-3.5 h-3.5" />
            Queue Job
          </button>
        </div>
      </div>

      {/* Right: Independent Render Queue & Playable Results */}
      <div className="lg:col-span-6 p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col gap-2.5 min-h-[240px]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-100">
            Render Queue & Exported Videos ({jobs.length})
          </h3>
          {finishedCount > 0 && (
            <button
              type="button"
              data-testid="render-clear-finished"
              onClick={onClearFinished}
              className="h-7 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium transition-colors"
            >
              Clear Finished
            </button>
          )}
        </div>

        <div className="flex-1 max-h-[300px] overflow-y-auto world-scroll flex flex-col gap-2 pr-0.5">
          {jobs.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-md">
              <p className="text-slate-300 font-medium mb-1">No render jobs yet</p>
              <p>
                Select any animated world element or the Cinematic World Tour, configure resolution and frame rate, and click Render & Export Video.
              </p>
            </div>
          ) : (
            jobs.map((job) => {
              const isRunning =
                job.status === 'Preparing' ||
                job.status === 'Rendering' ||
                job.status === 'Processing' ||
                job.status === 'Encoding' ||
                job.status === 'Finalizing';
              const paused = isJobPaused(job.id);

              return (
                <div
                  key={job.id}
                  data-testid="render-job-card"
                  data-job-status={job.status}
                  className="p-2.5 rounded-md bg-slate-900 border border-slate-800 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {job.settings.targetName}
                        </span>
                        <StatusBadge status={job.status} paused={paused} />
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-400 mt-0.5 truncate">
                        {job.settings.customWidth}×{job.settings.customHeight} · {job.settings.fps} FPS ·{' '}
                        {job.settings.format.toUpperCase()} · {QUALITY_PROFILES[job.settings.quality].label} ·{' '}
                        {job.settings.lightingMode}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isRunning && (
                        <button
                          type="button"
                          data-testid="render-job-pause-resume"
                          onClick={() => (paused ? onResumeJob(job.id) : onPauseJob(job.id))}
                          aria-label={paused ? 'Resume render' : 'Pause render'}
                          className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] inline-flex items-center gap-1"
                        >
                          {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                          {paused ? 'Resume' : 'Pause'}
                        </button>
                      )}

                      {(isRunning || job.status === 'Queued') && (
                        <button
                          type="button"
                          data-testid="render-job-cancel"
                          onClick={() => onCancelJob(job.id)}
                          aria-label="Cancel render job"
                          className="h-7 px-2 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-800/60 text-rose-200 text-[11px] inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3 h-3" />
                          Cancel
                        </button>
                      )}

                      {(job.status === 'Failed' || job.status === 'Cancelled') && (
                        <button
                          type="button"
                          onClick={() => onRetryJob(job.id)}
                          className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Retry
                        </button>
                      )}

                      {!isRunning && (
                        <button
                          type="button"
                          onClick={() => onRemoveJob(job.id)}
                          aria-label="Remove render job"
                          className="h-7 w-7 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Active Progress Telemetry */}
                  {(isRunning || job.status === 'Queued') && (
                    <div className="flex flex-col gap-1">
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-500 transition-all duration-150"
                          style={{ width: `${Math.round(job.progress.percentage)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-slate-400">
                        <span className="text-amber-300">
                          {paused ? 'Paused' : job.progress.phase}
                        </span>
                        <span>
                          Frame {job.progress.currentFrame} / {job.progress.totalFrames} (
                          {Math.round(job.progress.percentage)}%)
                        </span>
                        <span>
                          {job.progress.renderSpeedFps > 0
                            ? `${job.progress.renderSpeedFps.toFixed(1)} f/s · ETA ${formatDuration(job.progress.estimatedRemainingSeconds)}`
                            : `Elapsed ${formatDuration(job.progress.elapsedSeconds)}`}
                        </span>
                      </div>
                      {(job.progress.activeWorkers != null ||
                        job.progress.renderedFrame != null ||
                        (job.progress.checkpointSavedFrames ?? 0) > 0 ||
                        (job.resumedFromFrame ?? 0) > 0) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-500">
                          <span>
                            R:{job.progress.renderedFrame ?? job.progress.currentFrame} · P:
                            {job.progress.processedFrame ?? job.progress.currentFrame} · E:
                            {job.progress.encodedFrame ?? job.progress.currentFrame}
                            {(job.progress.checkpointSavedFrames ?? 0) > 0 && (
                              <span
                                data-testid="render-checkpoint-status"
                                className="text-emerald-400/90"
                              >
                                {' '}
                                · Checkpoint {job.progress.checkpointSavedFrames}/{job.progress.totalFrames}
                              </span>
                            )}
                            {(job.resumedFromFrame ?? 0) > 0 && (
                              <span
                                data-testid="render-resumed-badge"
                                className="text-amber-300/90"
                              >
                                {' '}
                                · Resumed from F{job.resumedFromFrame}
                              </span>
                            )}
                          </span>
                          <span>
                            {job.progress.wakeLockActive && (
                              <span
                                data-testid="render-wakelock-badge"
                                className="text-sky-300/90 mr-1.5"
                              >
                                Wake Lock Active ·
                              </span>
                            )}
                            {job.progress.readbackMode === 'parallel-gop'
                              ? 'Parallel GOP'
                              : job.progress.readbackMode === 'zero-copy-videoframe'
                                ? 'Zero-Copy'
                                : job.progress.readbackMode === 'pbo-async'
                                  ? 'PBO Async'
                                  : 'Sync'}{' '}
                            · {job.progress.activeWorkers ?? 0} workers · depth{' '}
                            {job.progress.pipelineDepth ?? 1}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Explicit Error Phase, Worker, Frame & Reason */}
                  {job.status === 'Failed' && job.error && (
                    <div
                      data-testid="render-job-error"
                      className="p-2 rounded bg-rose-950/60 border border-rose-900/70 text-[11px] text-rose-200 flex flex-col gap-0.5"
                    >
                      <div>
                        <strong>Failed in {job.error.phase}:</strong> {job.error.reason}
                      </div>
                      <div className="text-[10px] font-mono-tabular text-rose-300/80 flex flex-wrap gap-x-2">
                        {job.error.workerName && <span>Worker: {job.error.workerName}</span>}
                        {job.error.frameIndex != null && <span>Frame: #{job.error.frameIndex}</span>}
                        {job.error.timestampSeconds != null && (
                          <span>t={job.error.timestampSeconds.toFixed(3)}s</span>
                        )}
                        {job.error.elementId && <span>Target: {job.error.elementId}</span>}
                      </div>
                    </div>
                  )}

                  {/* Completed Output Preview + Real Measured Benchmark + Download */}
                  {job.status === 'Completed' && job.result && (
                    <div className="flex flex-col gap-2 pt-1 border-t border-slate-800/80">
                      {job.result.blobUrl ? (
                        <video
                          data-testid="rendered-video-preview"
                          controls
                          playsInline
                          preload="metadata"
                          src={job.result.blobUrl}
                          className="w-full max-h-36 rounded bg-black border border-slate-800 object-contain"
                        />
                      ) : (
                        <div className="p-2 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-400">
                          Video file is no longer cached in browser storage. Use Retry or render again.
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-slate-300">
                        <span>
                          {job.result.width}×{job.result.height} · {job.result.fps} FPS ·{' '}
                          {job.result.durationSeconds.toFixed(2)}s · {formatBytes(job.result.byteSize)} ·{' '}
                          {job.result.codec}
                        </span>
                        {job.result.blobUrl && (
                          <a
                            data-testid="rendered-video-download"
                            href={job.result.blobUrl}
                            download={job.result.filename}
                            className="h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download .{job.result.format}
                          </a>
                        )}
                      </div>
                      {job.result.telemetry && (
                        <div
                          data-testid="render-job-telemetry"
                          data-telemetry={JSON.stringify(job.result.telemetry)}
                          className="text-[10px] font-mono-tabular text-slate-400 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span>
                            {(job.result.telemetry.totalMs / 1000).toFixed(2)}s wall ·{' '}
                            {job.result.telemetry.avgFrameMs} ms/f ({job.result.telemetry.effectiveFps} f/s)
                          </span>
                          <span>
                            {job.result.telemetry.readbackMode} · {job.result.telemetry.encoderMode} ·{' '}
                            {job.result.telemetry.workerCount}w · PBO×{job.result.telemetry.pipelineDepth}
                            {job.result.telemetry.peakHeapMB != null
                              ? ` · ${job.result.telemetry.peakHeapMB} MB heap`
                              : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

const StatusBadge: React.FC<{ status: RenderJob['status']; paused: boolean }> = ({ status, paused }) => {
  const label = paused ? 'Paused' : status;
  const cls =
    status === 'Completed'
      ? 'bg-emerald-950/90 border-emerald-700/60 text-emerald-300'
      : status === 'Failed'
        ? 'bg-rose-950/90 border-rose-700/60 text-rose-300'
        : status === 'Cancelled'
          ? 'bg-slate-800 border-slate-700 text-slate-400'
          : 'bg-amber-950/90 border-amber-700/60 text-amber-300';

  return (
    <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono-tabular ${cls}`}>
      {label}
    </span>
  );
};
