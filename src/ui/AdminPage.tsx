import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clapperboard,
  Cloud,
  CloudOff,
  Compass,
  Layers,
  LogIn,
  LogOut,
  MapPin,
  Move,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  DistrictId,
  ElementGroupSummary,
  ElementSummary,
  RegionId,
  SpaceInspectionReport,
  WorldSnapshot,
} from '../api/APIContract';
import { DISTRICT_BY_ID, SOUTH_DISTRICTS } from '../world/DistrictDefinitions';
import { WorldAPI } from '../api/WorldAPI';
import { getRiverCenterZ } from '../data/worldConfig';
import {
  WorldConfig,
  WorldConfigSectionId,
  WorldTemplate,
} from '../config/WorldConfigTypes';
import type { CloudSyncState } from '../persistence/ResidentCloudStore';
import {
  DistributionStrategy,
  GroupBuildResult,
  PopulationHouseType,
  PopulationSystem,
} from '../population/PopulationSystem';
import {
  RenderJob,
  RenderSettings,
  RenderSystemCapabilities,
} from '../rendering/RenderTypes';
import { ElementPanel } from './ElementPanel';
import { ErrorPanel } from './ErrorPanel';
import { RenderStudioPanel } from './RenderStudioPanel';
import { WorldConfigPanel } from './WorldConfigPanel';

type AdminTab = 'population' | 'spatial' | 'render' | 'elements' | 'config' | 'diagnostics';

interface AdminPageProps {
  snapshot: WorldSnapshot;
  groups: ElementGroupSummary[];
  selectedElementId: string | null;
  renderJobs: RenderJob[];
  systemCapabilities: RenderSystemCapabilities | null;
  worldConfig: WorldConfig;
  templates: WorldTemplate[];
  activeTemplateId: string | null;
  previewTemplateName: string | null;
  onEnterWorldView: () => void;
  onPlayGroupAnimation: (groupId: string, groupName: string, durationSeconds: number) => void;
  onPlayElementInWorld: (element: ElementSummary) => void;
  onFocusElementInWorld: (element: ElementSummary) => void;
  onMoveGroup?: (groupId: string, elementIds?: string[]) => void;
  onMoveElement?: (element: ElementSummary) => void;
  onSelectElement: (id: string | null) => void;
  onDisableElement: (elementId: string) => void;
  onEnableElement: (elementId: string) => void;
  onRemoveElement: (elementId: string) => void;
  onClearErrors: () => void;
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
  onEnqueueRender: (settings: RenderSettings) => void;
  onPauseRender: (jobId: string) => void;
  onResumeRender: (jobId: string) => void;
  onCancelRender: (jobId: string) => void;
  onRetryRender: (jobId: string) => void;
  onRemoveRender: (jobId: string) => void;
  onClearFinishedRenders: () => void;
  isRenderPaused: (jobId: string) => boolean;
  cloudSync?: CloudSyncState;
  onSignInGoogle?: () => void;
  onSignOutGoogle?: () => void;
  onPersistBuiltGroup?: (result: GroupBuildResult) => void;
  onDeletePersistedGroup?: (groupId: string) => void;
}

const IDLE_METRICS = {
  fps: 0,
  drawCalls: 0,
  triangles: 0,
  isSoftwareGl: false,
  maxTextureSize: 4096,
  antialiasActive: false,
};

export const AdminPage: React.FC<AdminPageProps> = ({
  snapshot,
  groups,
  selectedElementId,
  renderJobs,
  systemCapabilities,
  worldConfig,
  templates,
  activeTemplateId,
  previewTemplateName,
  onEnterWorldView,
  onPlayGroupAnimation,
  onPlayElementInWorld,
  onFocusElementInWorld,
  onMoveGroup,
  onMoveElement,
  onSelectElement,
  onDisableElement,
  onEnableElement,
  onRemoveElement,
  onClearErrors,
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
  onEnqueueRender,
  onPauseRender,
  onResumeRender,
  onCancelRender,
  onRetryRender,
  onRemoveRender,
  onClearFinishedRenders,
  isRenderPaused,
  cloudSync,
  onSignInGoogle,
  onSignOutGoogle,
  onPersistBuiltGroup,
  onDeletePersistedGroup,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('population');
  const [preselectedRenderId, setPreselectedRenderId] = useState<string | null>(null);

  // Population Group Builder state
  const [groupIdInput, setGroupIdInput] = useState('grp-alpha');
  const [groupNameInput, setGroupNameInput] = useState('Alpha Residents');
  const [selectedDistrictId, setSelectedDistrictId] = useState<DistrictId>('west-central-district');
  const [distributionStrategy, setDistributionStrategy] =
    useState<DistributionStrategy>('cluster');
  const [maxHousesPerBatchInput, setMaxHousesPerBatchInput] = useState<string>('');
  const [houseType, setHouseType] = useState<PopulationHouseType>('house');
  const [groupDurationSec, setGroupDurationSec] = useState<number>(3);
  const [usernamesText, setUsernamesText] = useState('layla\nomar\nsara\ntariq');
  const [lastBuildResult, setLastBuildResult] = useState<GroupBuildResult | null>(null);
  const [lastBuildError, setLastBuildError] = useState<string | null>(null);

  // Core Spatial Inspector state
  const [inspectRegion, setInspectRegion] = useState<RegionId>('south');
  const [inspectDistrictId, setInspectDistrictId] = useState<DistrictId | ''>('');
  const [inspectX, setInspectX] = useState<number>(20);
  const [inspectZ, setInspectZ] = useState<number>(260);
  const [inspectWidth, setInspectWidth] = useState<number>(15.4);
  const [inspectDepth, setInspectDepth] = useState<number>(11.8);
  const [spatialReport, setSpatialReport] = useState<SpaceInspectionReport>(() =>
    WorldAPI.inspectSpace({
      region: 'south',
      footprint: { width: 15.4, depth: 11.8 },
      coordinates: { x: 20, z: 260 },
      limit: 12,
    })
  );

  const populationGroupsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof PopulationSystem.listGroups>[number]>();
    for (const pg of PopulationSystem.listGroups()) {
      map.set(pg.groupId, pg);
    }
    return map;
  }, [groups, lastBuildResult]);

  const parsedUsernames = useMemo(
    () =>
      usernamesText
        .split(/[\n,]+/)
        .map((u) => u.trim().replace(/^@+/, ''))
        .filter((u) => u.length > 0),
    [usernamesText]
  );

  const handleBuildPopulationGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedUsernames.length === 0) return;

    const parsedLimit = Number(maxHousesPerBatchInput.trim());
    const maxHousesPerBatch =
      maxHousesPerBatchInput.trim() && Number.isFinite(parsedLimit) && parsedLimit >= 1
        ? Math.floor(parsedLimit)
        : undefined;

    const result = PopulationSystem.buildAndDistributeGroup(
      {
        groupId: groupIdInput.trim() || undefined,
        groupName: groupNameInput.trim() || 'Resident Group',
        region: 'south',
        districtId: selectedDistrictId,
        distributionStrategy,
        houseType,
        animationDurationSeconds: Math.max(0.5, groupDurationSec || 2.5),
        maxHousesPerBatch,
      },
      parsedUsernames
    );
    setLastBuildResult(result);
    if (result.acceptedCount === 0 && result.rejectedCount > 0) {
      const firstErr = result.residents.find((r) => r.errorReason)?.errorReason;
      setLastBuildError(
        firstErr ?? 'تعذر البناء في الحي المختار: المساحة المتاحة ممتلئة أو خارج حدود الحي.'
      );
    } else {
      setLastBuildError(null);
    }
    onPersistBuiltGroup?.(result);
  };

  const handleRemoveGroup = (groupId: string) => {
    const popRemoved = PopulationSystem.removeGroup(groupId);
    if (popRemoved.removedCount === 0) {
      const members = WorldAPI.getGroupElements(groupId);
      for (const el of members) {
        WorldAPI.remove(el.id);
      }
    }
    onDeletePersistedGroup?.(groupId);
    if (
      lastBuildResult?.group.groupId === groupId ||
      lastBuildResult?.groups.some((g) => g.groupId === groupId)
    ) {
      setLastBuildResult(null);
    }
  };

  const runSpatialCheck = (
    override?: Partial<{
      region: RegionId;
      districtId: DistrictId | '';
      x: number;
      z: number;
      width: number;
      depth: number;
    }>
  ) => {
    const reg = override?.region ?? inspectRegion;
    const dist = override?.districtId !== undefined ? override.districtId : inspectDistrictId;
    const x = override?.x ?? inspectX;
    const z = override?.z ?? inspectZ;
    const width = override?.width ?? inspectWidth;
    const depth = override?.depth ?? inspectDepth;

    if (override?.region !== undefined) setInspectRegion(override.region);
    if (override?.districtId !== undefined) setInspectDistrictId(override.districtId);
    if (override?.x !== undefined) setInspectX(override.x);
    if (override?.z !== undefined) setInspectZ(override.z);
    if (override?.width !== undefined) setInspectWidth(override.width);
    if (override?.depth !== undefined) setInspectDepth(override.depth);

    const report = WorldAPI.inspectSpace({
      region: reg,
      districtId: reg === 'south' && dist ? dist : undefined,
      footprint: { width: Math.max(2, width), depth: Math.max(2, depth) },
      coordinates: { x, z },
      limit: 12,
    });
    setSpatialReport(report);
  };

  const handleOpenGroupRender = (groupId: string) => {
    setPreselectedRenderId(`group:${groupId}`);
    setActiveTab('render');
  };

  const totalCapacity = snapshot.geography.totalUrbanCapacity;
  const totalOccupied = snapshot.geography.occupiedUrbanCount;

  return (
    <div
      data-testid="admin-page-root"
      className="h-full w-full overflow-y-auto world-scroll bg-slate-950 text-slate-100"
    >
      {/* Top Admin Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 px-4 sm:px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-lg font-semibold text-slate-50">
              لوحة إدارة العالم · World Admin Console
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5">
              <span data-testid="admin-three-stopped-badge" className="text-emerald-400 inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Three.js متوقف · وضع Core المستقل
              </span>
              <span aria-hidden="true">·</span>
              <span>إدارة السكان والأحياء ونقل المجموعات</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {cloudSync && (
              <div
                data-testid="firebase-sync-status"
                className={`h-10 px-3 rounded-lg border text-xs inline-flex items-center gap-2 ${
                  cloudSync.status === 'synced' && cloudSync.user
                    ? 'border-emerald-700/70 bg-emerald-950/50 text-emerald-200'
                    : cloudSync.status === 'error'
                      ? 'border-rose-700/70 bg-rose-950/50 text-rose-200'
                      : 'border-slate-800 bg-slate-900 text-slate-300'
                }`}
              >
                {cloudSync.user ? (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="max-w-[170px] truncate" title={cloudSync.user.email ?? undefined}>
                      {cloudSync.user.email ?? cloudSync.user.displayName ?? 'Firebase Connected'}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-emerald-300">
                      ({cloudSync.cloudHouseCount})
                    </span>
                    {onSignOutGoogle && (
                      <button
                        type="button"
                        data-testid="firebase-auth-btn"
                        onClick={onSignOutGoogle}
                        title="Sign out of Firebase"
                        className="ml-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 text-[11px]"
                      >
                        <LogOut className="w-3 h-3" />
                        <span>خروج</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="hidden sm:inline text-[11px]">
                      حفظ محلي ({cloudSync.localHouseCount})
                    </span>
                    {onSignInGoogle && (
                      <button
                        type="button"
                        data-testid="firebase-auth-btn"
                        onClick={onSignInGoogle}
                        className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold inline-flex items-center gap-1 text-[11px] whitespace-nowrap transition-colors"
                      >
                        <LogIn className="w-3 h-3" />
                        <span>ربط Firebase</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="hidden md:flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono-tabular text-slate-300">
              <span data-testid="admin-real-house-count" className="text-amber-300 font-semibold">
                {snapshot.stats.realHouseCount} منازل حقيقية
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>{groups.length} مجموعات</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                {totalOccupied}/{totalCapacity} قطع
              </span>
            </div>

            <button
              type="button"
              data-testid="enter-world-view-btn"
              onClick={onEnterWorldView}
              className="h-10 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span>فتح المشهد ثلاثي الأبعاد</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
        {/* Section Tabs */}
        <nav
          role="tablist"
          aria-label="Admin sections"
          className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-900 border border-slate-800 overflow-x-auto world-scroll"
        >
          <AdminTabBtn
            active={activeTab === 'population'}
            testId="admin-tab-population"
            onClick={() => setActiveTab('population')}
            icon={<Users className="w-4 h-4 shrink-0" />}
            label={`السكان والمجموعات · Population (${groups.length})`}
          />
          <AdminTabBtn
            active={activeTab === 'spatial'}
            testId="admin-tab-spatial"
            onClick={() => setActiveTab('spatial')}
            icon={<MapPin className="w-4 h-4 shrink-0" />}
            label="فحص المساحات · Spatial Check"
          />
          <AdminTabBtn
            active={activeTab === 'render'}
            testId="admin-tab-render"
            onClick={() => setActiveTab('render')}
            icon={<Clapperboard className="w-4 h-4 shrink-0" />}
            label={`رندرة المجموعات · Render (${renderJobs.length})`}
          />
          <AdminTabBtn
            active={activeTab === 'elements'}
            testId="admin-tab-elements"
            onClick={() => setActiveTab('elements')}
            icon={<Layers className="w-4 h-4 shrink-0" />}
            label={`العناصر · Elements (${snapshot.stats.totalActive})`}
          />
          <AdminTabBtn
            active={activeTab === 'config'}
            testId="admin-tab-config"
            onClick={() => setActiveTab('config')}
            icon={<Sliders className="w-4 h-4 shrink-0" />}
            label="الإعدادات · World Config"
          />
          <AdminTabBtn
            active={activeTab === 'diagnostics'}
            testId="admin-tab-diagnostics"
            onClick={() => setActiveTab('diagnostics')}
            icon={<ShieldAlert className="w-4 h-4 shrink-0" />}
            label={`التشخيص · Diagnostics (${snapshot.errors.length})`}
          />
        </nav>

        {/* Tab 1: Population & Groups */}
        {activeTab === 'population' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Builder Form */}
            <form
              onSubmit={handleBuildPopulationGroup}
              className="lg:col-span-5 p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col gap-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-amber-400" />
                  <span>نظام بناء السكان · Population Builder</span>
                </h2>
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  Core-Validated
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">Group ID</span>
                  <input
                    data-testid="pop-group-id-input"
                    type="text"
                    value={groupIdInput}
                    onChange={(e) => setGroupIdInput(e.target.value)}
                    placeholder="grp-alpha"
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">اسم المجموعة · Group Name</span>
                  <input
                    data-testid="pop-group-name-input"
                    type="text"
                    value={groupNameInput}
                    onChange={(e) => setGroupNameInput(e.target.value)}
                    placeholder="Alpha Residents"
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-200 font-medium">
                  اختر حي البناء · Build District (ممنوع خارج الأحياء)
                </span>
                <select
                  data-testid="pop-district-select"
                  value={selectedDistrictId}
                  onChange={(e) => setSelectedDistrictId(e.target.value as DistrictId)}
                  className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  {SOUTH_DISTRICTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nameAr} — {d.nameEn} ({d.hasRoads ? 'مخدوم بالشوارع' : 'نهاية جنوبية دون شوارع'})
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-400">
                  يُبنى داخل حدود الحي المختار فقط — تُرفض المناطق غير المضمنة كحي تلقائياً.
                </span>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">نوع المنزل · House Type</span>
                  <select
                    data-testid="pop-house-type-select"
                    value={houseType}
                    onChange={(e) => setHouseType(e.target.value as PopulationHouseType)}
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    <option value="house">Low-Poly House (15.4×11.8m)</option>
                    <option value="modern-villa">Modern Villa (21.0×12.6m)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">مدة الأنيميشن (ثانية)</span>
                  <input
                    data-testid="pop-duration-input"
                    type="number"
                    min={0.5}
                    max={60}
                    step={0.5}
                    value={groupDurationSec}
                    onChange={(e) =>
                      setGroupDurationSec(Math.max(0.5, Number(e.target.value) || 2.5))
                    }
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">نمط التوزيع · Placement</span>
                  <select
                    data-testid="pop-strategy-select"
                    value={distributionStrategy}
                    onChange={(e) =>
                      setDistributionStrategy(e.target.value as DistributionStrategy)
                    }
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                  >
                    <option value="cluster">تجميع متلاصق (فراغ 3m بين الحدود)</option>
                    <option value="balanced">Balanced (Cluster + Spillover)</option>
                    <option value="sequential">Sequential (Cluster + Spillover)</option>
                    <option value="spread">Spread (Cluster + Spillover)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">حد الدفعة (اختياري) · Batch Split</span>
                  <input
                    data-testid="pop-max-per-batch-input"
                    type="number"
                    min={1}
                    max={200}
                    value={maxHousesPerBatchInput}
                    onChange={(e) => setMaxHousesPerBatchInput(e.target.value)}
                    placeholder="Auto (Single Group)"
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">
                    أسماء المستخدمين · Usernames ({parsedUsernames.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setUsernamesText('noor\nkhalid\namira\nzaid\nreem\nhassan')
                    }
                    className="text-[11px] text-amber-400 hover:text-amber-300"
                  >
                    Load 6 Sample Users
                  </button>
                </div>
                <textarea
                  data-testid="pop-usernames-input"
                  rows={4}
                  value={usernamesText}
                  onChange={(e) => setUsernamesText(e.target.value)}
                  placeholder="One username per line or comma-separated..."
                  className="p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </label>

              {lastBuildError && (
                <div
                  data-testid="pop-build-error"
                  className="px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-800/70 text-rose-200 text-xs"
                >
                  {lastBuildError}
                </div>
              )}

              <button
                type="submit"
                data-testid="pop-build-group-btn"
                disabled={parsedUsernames.length === 0}
                className="h-10 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Users className="w-4 h-4" />
                <span>بناء وتوزيع المجموعة · Build Group</span>
              </button>

              {lastBuildResult && (
                <div
                  data-testid="pop-build-result"
                  className="pt-3 border-t border-slate-800 flex flex-col gap-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-400">
                      تم بناء {lastBuildResult.group.groupId}
                    </span>
                    <span className="font-mono-tabular text-slate-400">
                      {lastBuildResult.acceptedCount} built ·{' '}
                      {lastBuildResult.skippedDuplicates.length} duplicates ·{' '}
                      {lastBuildResult.rejectedCount} rejected
                    </span>
                  </div>

                  {lastBuildResult.spilloverSplitCount > 0 && (
                    <div
                      data-testid="pop-spillover-notice"
                      className="px-2.5 py-1.5 rounded bg-sky-950/60 border border-sky-800/60 text-sky-200 text-[11px]"
                    >
                      تم تقسيم الفائض إلى {lastBuildResult.groups.length} مجموعات:{' '}
                      <span className="font-mono-tabular font-semibold">
                        {lastBuildResult.groups.map((g) => g.groupId).join(', ')}
                      </span>
                    </div>
                  )}

                  {lastBuildResult.skippedDuplicates.length > 0 && (
                    <div
                      data-testid="pop-duplicates-notice"
                      className="px-2.5 py-1.5 rounded bg-amber-950/50 border border-amber-800/60 text-amber-200 text-[11px]"
                    >
                      تم تخطي الأسماء المكررة:{' '}
                      <span className="font-mono-tabular">
                        {lastBuildResult.skippedDuplicates.map((d) => `@${d.username}`).join(', ')}
                      </span>
                    </div>
                  )}

                  <div className="max-h-36 overflow-y-auto world-scroll divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/70">
                    {lastBuildResult.residents.map((res) => (
                      <div
                        key={`${res.id}-${res.groupId}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-medium text-slate-100 truncate">
                          @{res.username}{' '}
                          <span className="text-amber-300 font-mono-tabular">
                            · {res.groupId}
                          </span>
                        </span>
                        <span className="font-mono-tabular text-slate-400 truncate">
                          {(res.assignedDistrictId && DISTRICT_BY_ID[res.assignedDistrictId]?.nameAr) ??
                            res.assignedRegion ??
                            'rejected'}{' '}
                          ·{' '}
                          {res.position
                            ? `(${res.position.x.toFixed(1)}, ${res.position.z.toFixed(1)})`
                            : res.errorReason}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>

            {/* Existing Groups List */}
            <div className="lg:col-span-7 p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  المجموعات النشطة · Active Groups ({groups.length})
                </h2>
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  انقل المجموعة كاملة لأي حي معتمد أو شغّل الأنيميشن
                </span>
              </div>

              {groups.length === 0 ? (
                <div className="p-8 rounded-lg border border-dashed border-slate-800 text-center text-xs text-slate-400">
                  <p className="text-slate-300 font-medium mb-1">
                    لا توجد مجموعات سكانية بعد · No groups created yet
                  </p>
                  <p>
                    اختر حي البناء وأنشئ مجموعة من النموذج على اليسار ليتم توزيع المنازل وتفعيل النقل والأنيميشن.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {groups.map((g) => {
                    const members = WorldAPI.getGroupElements(g.groupId);
                    const popMeta = populationGroupsMap.get(g.groupId);
                    const primaryDistrictId =
                      g.districtIds?.[0] ?? popMeta?.districtId ?? members[0]?.placement.districtId;
                    const primaryDistrict = primaryDistrictId
                      ? DISTRICT_BY_ID[primaryDistrictId]
                      : null;

                    return (
                      <div
                        key={g.groupId}
                        data-testid={`admin-group-card-${g.groupId}`}
                        className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-100 truncate">
                              {g.groupName}
                            </h3>
                            <div className="text-xs font-mono-tabular text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-amber-300">{g.groupId}</span>
                              <span aria-hidden="true">·</span>
                              <span>{g.activeCount} منازل</span>
                              <span aria-hidden="true">·</span>
                              <span>{primaryDistrict?.nameAr ?? 'متعدد الأحياء'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{g.durationSeconds}s</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {onMoveGroup && (
                              <button
                                type="button"
                                data-testid={`move-group-${g.groupId}`}
                                onClick={() => onMoveGroup(g.groupId, g.elementIds)}
                                className="h-8 px-3 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                              >
                                <Move className="w-3.5 h-3.5 shrink-0" />
                                <span>نقل المجموعة · Move</span>
                              </button>
                            )}

                            <button
                              type="button"
                              data-testid={`play-group-${g.groupId}`}
                              onClick={() =>
                                onPlayGroupAnimation(
                                  g.groupId,
                                  g.groupName,
                                  g.durationSeconds
                                )
                              }
                              className="h-8 px-2.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                            >
                              <Play className="w-3.5 h-3.5 shrink-0" />
                              <span>تشغيل</span>
                            </button>

                            <button
                              type="button"
                              data-testid={`render-group-${g.groupId}`}
                              onClick={() => handleOpenGroupRender(g.groupId)}
                              className="h-8 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                            >
                              <Clapperboard className="w-3.5 h-3.5 shrink-0" />
                              <span>رندرة</span>
                            </button>

                            <button
                              type="button"
                              data-testid={`remove-group-${g.groupId}`}
                              onClick={() => handleRemoveGroup(g.groupId)}
                              aria-label={`Remove group ${g.groupName}`}
                              className="h-8 px-2.5 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-800/60 text-rose-200 text-xs inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>حذف</span>
                            </button>
                          </div>
                        </div>

                        {members.length > 0 && (
                          <div className="max-h-40 overflow-y-auto world-scroll divide-y divide-slate-800/80 border border-slate-800/80 rounded-md bg-slate-900/40">
                            {members.map((m) => {
                              const houseDist = m.placement.districtId
                                ? DISTRICT_BY_ID[m.placement.districtId]?.nameAr
                                : undefined;
                              return (
                                <div
                                  key={m.id}
                                  className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0 flex items-center gap-2 font-mono-tabular">
                                    <span className="font-medium text-slate-100 truncate">
                                      {m.metadata?.username ? `@${m.metadata.username}` : m.name}
                                    </span>
                                    <span className="text-slate-500" aria-hidden="true">·</span>
                                    <span className="text-slate-400 truncate">
                                      {houseDist ?? m.placement.slotId}
                                    </span>
                                    <span className="hidden sm:inline text-slate-500" dir="ltr">
                                      ({m.placement.position.x.toFixed(0)}, {m.placement.position.z.toFixed(0)})
                                    </span>
                                  </div>

                                  {(onMoveElement || onMoveGroup) && (
                                    <button
                                      type="button"
                                      data-testid={`move-house-item-${m.id}`}
                                      onClick={() =>
                                        onMoveElement
                                          ? onMoveElement(m)
                                          : onMoveGroup?.(g.groupId, g.elementIds)
                                      }
                                      className="h-7 px-2 rounded bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-amber-300 text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors"
                                    >
                                      <Move className="w-3 h-3 shrink-0" />
                                      <span>نقل</span>
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Core Spatial Inspection */}
        {activeTab === 'spatial' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-amber-400" />
                  <span>فحص المساحات والمواقع عبر Core · Core Space Inspector</span>
                </h2>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="flex flex-col gap-1 col-span-2 sm:col-span-1">
                  <span className="text-xs text-slate-300">المنطقة · Region</span>
                  <select
                    data-testid="spatial-region-select"
                    value={inspectRegion}
                    onChange={(e) => setInspectRegion(e.target.value as RegionId)}
                    className="h-9 px-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="south">South River City</option>
                    <option value="north">North Reserve (Protected)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 col-span-2 sm:col-span-1">
                  <span className="text-xs text-slate-300">الحي · District</span>
                  <select
                    data-testid="spatial-district-select"
                    value={inspectDistrictId}
                    disabled={inspectRegion !== 'south'}
                    onChange={(e) => setInspectDistrictId(e.target.value as DistrictId | '')}
                    className="h-9 px-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-100 disabled:opacity-50"
                  >
                    <option value="">أي حي معتمد (8 أحياء)</option>
                    {SOUTH_DISTRICTS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nameAr}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">X (m)</span>
                  <input
                    data-testid="spatial-x-input"
                    type="number"
                    value={inspectX}
                    onChange={(e) => setInspectX(Number(e.target.value) || 0)}
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">Z (m)</span>
                  <input
                    data-testid="spatial-z-input"
                    type="number"
                    value={inspectZ}
                    onChange={(e) => setInspectZ(Number(e.target.value) || 0)}
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">Footprint Width (m)</span>
                  <input
                    type="number"
                    min={2}
                    step={0.5}
                    value={inspectWidth}
                    onChange={(e) => setInspectWidth(Number(e.target.value) || 12)}
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-slate-300">Footprint Depth (m)</span>
                  <input
                    type="number"
                    min={2}
                    step={0.5}
                    value={inspectDepth}
                    onChange={(e) => setInspectDepth(Number(e.target.value) || 12)}
                    className="h-9 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono-tabular text-slate-100"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="spatial-check-btn"
                  onClick={() => runSpatialCheck()}
                  className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                >
                  فحص الصلاحية عبر Core · Check Space
                </button>
                <button
                  type="button"
                  data-testid="spatial-preset-nondistrict"
                  onClick={() =>
                    runSpatialCheck({ region: 'south', districtId: '', x: -740, z: 450 })
                  }
                  className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-200 text-xs"
                >
                  Test Non-District Area
                </button>
                <button
                  type="button"
                  data-testid="spatial-preset-bridge"
                  onClick={() => {
                    const mainBridge =
                      snapshot.geography.bridges[1] ?? snapshot.geography.bridges[0];
                    const pt = mainBridge
                      ? {
                          x: Math.round((mainBridge.bounds.minX + mainBridge.bounds.maxX) / 2),
                          z: Math.round((mainBridge.bounds.minZ + mainBridge.bounds.maxZ) / 2),
                        }
                      : { x: 20, z: Math.round(getRiverCenterZ(20)) };
                    runSpatialCheck({ ...pt, region: 'south' });
                  }}
                  className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
                >
                  Test Protected Bridge
                </button>
                <button
                  type="button"
                  data-testid="spatial-preset-river"
                  onClick={() =>
                    runSpatialCheck({
                      region: 'south',
                      districtId: '',
                      x: 200,
                      z: Math.round(getRiverCenterZ(200)),
                    })
                  }
                  className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
                >
                  Test River Channel
                </button>
              </div>

              {spatialReport.coordinateCheck && (
                <div
                  data-testid="spatial-verdict"
                  className={`p-3.5 rounded-lg border flex flex-col gap-2 text-xs ${
                    spatialReport.coordinateCheck.valid
                      ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-100'
                      : 'bg-rose-950/50 border-rose-800/70 text-rose-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold inline-flex items-center gap-1.5">
                      {spatialReport.coordinateCheck.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400" />
                      )}
                      <span>
                        {spatialReport.coordinateCheck.valid
                          ? 'VALID BUILDABLE LOCATION'
                          : 'REJECTED BY CORE RULES'}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-[11px]">
                      ({spatialReport.coordinateCheck.x}, {spatialReport.coordinateCheck.z}) · y=
                      {spatialReport.coordinateCheck.groundHeight.toFixed(2)}m
                    </span>
                  </div>
                  <p className="text-[11px] opacity-90">
                    {spatialReport.coordinateCheck.reason}
                  </p>
                  <div className="flex flex-wrap gap-2 text-[10px] font-mono-tabular opacity-85">
                    <span>
                      insideDistrict: {String(spatialReport.coordinateCheck.insideDistrict)}
                    </span>
                    <span>
                      district: {spatialReport.coordinateCheck.districtNameAr ?? 'none'}
                    </span>
                    <span>inRiver: {String(spatialReport.coordinateCheck.inRiver)}</span>
                    <span>
                      inBridge: {spatialReport.coordinateCheck.inBridgeZone ?? 'null'}
                    </span>
                    <span>
                      nearRoad: {String(spatialReport.coordinateCheck.nearRoadOrInfra)}
                    </span>
                    <span>
                      overlaps: {String(spatialReport.coordinateCheck.overlapsExistingElement)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">
                  المواقع الصالحة المتاحة · Valid Candidate Slots (
                  {spatialReport.availableSlots} free / {spatialReport.totalSlots} total)
                </h2>
              </div>

              <div className="max-h-64 overflow-y-auto world-scroll flex flex-col gap-1.5">
                {spatialReport.validLocations.length === 0 ? (
                  <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-400">
                    No free candidate slots fit this footprint in {inspectRegion}.
                  </div>
                ) : (
                  spatialReport.validLocations.map((loc) => (
                    <div
                      key={loc.slotId}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-mono-tabular text-amber-300">{loc.slotId}</span>
                      <span className="text-slate-300">{loc.region}</span>
                      <span className="font-mono-tabular text-slate-400">
                        ({loc.position.x.toFixed(1)}, {loc.position.y.toFixed(2)},{' '}
                        {loc.position.z.toFixed(1)})
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="pt-2 border-t border-slate-800">
                <h3 className="text-xs font-semibold text-slate-300 mb-2">
                  Protected Infrastructure Zone (Non-Buildable)
                </h3>
                <div className="grid grid-cols-1 gap-2">
                  {snapshot.geography.bridges.map((b) => (
                    <div
                      key={b.id}
                      className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                    >
                      <div className="font-semibold text-amber-300">{b.name}</div>
                      <div className="font-mono-tabular text-slate-400 mt-0.5">
                        X [{b.bounds.minX}, {b.bounds.maxX}] · Z [{b.bounds.minZ},{' '}
                        {b.bounds.maxZ}]
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Offline Group / Element Render Studio (No background 3D scene) */}
        {activeTab === 'render' && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
            <RenderStudioPanel
              elements={snapshot.elements}
              groups={groups}
              jobs={renderJobs}
              systemCapabilities={systemCapabilities}
              preselectedTargetId={preselectedRenderId}
              onClearPreselectedTarget={() => setPreselectedRenderId(null)}
              onEnqueueRender={onEnqueueRender}
              onPauseJob={onPauseRender}
              onResumeJob={onResumeRender}
              onCancelJob={onCancelRender}
              onRetryJob={onRetryRender}
              onRemoveJob={onRemoveRender}
              onClearFinished={onClearFinishedRenders}
              isJobPaused={isRenderPaused}
            />
          </div>
        )}

        {/* Tab 4: World Elements Management */}
        {activeTab === 'elements' && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
            <ElementPanel
              elements={snapshot.elements}
              selectedElementId={selectedElementId}
              onSelectElement={(el) => onSelectElement(el.id)}
              onFocusElement={onFocusElementInWorld}
              onMoveElement={onMoveElement}
              onPlayLiveAnimation={onPlayElementInWorld}
              onExportAnimation={(el) => {
                setPreselectedRenderId(el.id);
                setActiveTab('render');
              }}
              onDisableElement={onDisableElement}
              onEnableElement={onEnableElement}
              onRemoveElement={onRemoveElement}
            />
          </div>
        )}

        {/* Tab 5: World Config */}
        {activeTab === 'config' && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
            <WorldConfigPanel
              config={worldConfig}
              templates={templates}
              activeTemplateId={activeTemplateId}
              previewTemplateName={previewTemplateName}
              metrics={IDLE_METRICS}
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
          </div>
        )}

        {/* Tab 6: Diagnostics */}
        {activeTab === 'diagnostics' && (
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
            <ErrorPanel errors={snapshot.errors} onClearErrors={onClearErrors} />
          </div>
        )}
      </div>
    </div>
  );
};

interface AdminTabBtnProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  testId?: string;
}

const AdminTabBtn: React.FC<AdminTabBtnProps> = ({
  active,
  onClick,
  icon,
  label,
  testId,
}) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    data-testid={testId}
    onClick={onClick}
    className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
      active
        ? 'bg-amber-500 text-slate-950 font-semibold'
        : 'text-slate-300 hover:text-white hover:bg-slate-800'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
