import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ElementSummary,
  RegionId,
  SubmissionReceipt,
  WorldSnapshot,
} from './api/APIContract';
import { WorldAPI } from './api/WorldAPI';
import { Assist } from './assist/Assist';
import {
  applyTimeOfDayToConfig,
  cloneWorldConfig,
} from './config/WorldConfigDefaults';
import { WorldConfigStore } from './config/WorldConfigStore';
import {
  WorldConfig,
  WorldConfigSectionId,
  WorldTemplate,
} from './config/WorldConfigTypes';
import { WorldTemplatesManager } from './config/WorldTemplates';
import { Core } from './kernel/Core';
import { CloudSyncState, ResidentCloudStore } from './persistence/ResidentCloudStore';
import { GroupBuildResult, PopulationSystem } from './population/PopulationSystem';
import { renderAnimationJob } from './rendering/OfflineWorldRenderer';
import { detectSystemCapabilities } from './rendering/RenderCapabilities';
import { RenderPersistenceStore } from './rendering/RenderPersistenceStore';
import { RenderCheckpointSegment, RenderQueueManager } from './rendering/RenderQueueManager';
import {
  RenderJob,
  RenderSettings,
  RenderSystemCapabilities,
} from './rendering/RenderTypes';
import { ScreenWakeLockManager } from './rendering/WakeLockManager';
import type { SerializedEncodedChunk } from './rendering/workers/renderEncode.worker';
import { AdminPage } from './ui/AdminPage';
import { WorldUI } from './ui/WorldUI';
import { DISTRICT_BY_ID, DistrictDefinition } from './world/DistrictDefinitions';
import {
  DynamicGroupMoveLayout,
  HouseGroupLayoutConfig,
  getDefaultHouseGroupLayout,
} from './world/HouseGateSolver';
import { WorldPerformanceMetrics, WorldScene } from './world/WorldScene';
import { MontageOverlayHost } from './montage/MontageOverlayHost';
import { MontageRegistry, MontageRegistrySnapshot } from './montage/MontageRegistry';
import { MontageFrameSync } from './montage/MontageTypes';
import {
  LiveAnimationPlayerState,
  LivePlayerCameraMode,
  LivePlayerLightingMode,
  LivePlayerTargetKind,
  createInitialLivePlayerState,
  restartLivePlayer,
  seekLivePlayer,
  selectLiveGroupTarget,
  selectLivePlayerTarget,
  setLivePlaybackSpeed,
  setLivePlayerCameraMode,
  setLivePlayerLightingMode,
  setLivePlayerLoop,
  stopLivePlayer,
  toggleLivePlayPause,
} from './elements/shared/LiveAnimationPlayer';

const HOUSE_GROUP_LAYOUT_STORAGE_KEY = 'rivercity_house_group_layout_v1';

function loadSavedHouseGroupLayout(): HouseGroupLayoutConfig {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(HOUSE_GROUP_LAYOUT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<HouseGroupLayoutConfig>;
        if (
          parsed &&
          parsed.version === 1 &&
          Array.isArray(parsed.houses) &&
          parsed.houses.length === 10 &&
          typeof parsed.districtId === 'string' &&
          parsed.districtId in DISTRICT_BY_ID &&
          parsed.anchorCenter &&
          typeof parsed.anchorCenter.x === 'number' &&
          typeof parsed.anchorCenter.z === 'number'
        ) {
          return parsed as HouseGroupLayoutConfig;
        }
      }
    }
  } catch {
    // Ignore storage read or parse error
  }
  return getDefaultHouseGroupLayout();
}

function saveHouseGroupLayout(layout: HouseGroupLayoutConfig): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HOUSE_GROUP_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    }
  } catch {
    // Ignore storage write quota errors
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<WorldScene | null>(null);
  const renderQueueRef = useRef<RenderQueueManager | null>(null);
  const persistenceRef = useRef<RenderPersistenceStore | null>(null);
  const wakeLockRef = useRef<ScreenWakeLockManager | null>(null);
  const configStoreRef = useRef<WorldConfigStore | null>(null);
  const templatesManagerRef = useRef<WorldTemplatesManager | null>(null);
  const previewBackupRef = useRef<{
    config: WorldConfig;
    activeTemplateId: string | null;
    templateName: string;
  } | null>(null);

  if (!renderQueueRef.current) {
    renderQueueRef.current = new RenderQueueManager();
  }
  if (!configStoreRef.current) {
    configStoreRef.current = new WorldConfigStore();
  }
  if (!templatesManagerRef.current) {
    templatesManagerRef.current = new WorldTemplatesManager();
  }

  const [viewMode, setViewMode] = useState<'world' | 'admin'>(() => {
    if (typeof window !== 'undefined') {
      const mode = new URLSearchParams(window.location.search).get('mode');
      if (mode === 'admin') return 'admin';
    }
    return 'world';
  });
  const pendingFocusElementRef = useRef<ElementSummary | null>(null);
  const [snapshot, setSnapshot] = useState<WorldSnapshot>(() => WorldAPI.getSnapshot());
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => Assist.getReceipts());
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [worldConfig, setWorldConfig] = useState<WorldConfig>(() =>
    configStoreRef.current!.getConfig()
  );
  const [templates, setTemplates] = useState<WorldTemplate[]>(() =>
    templatesManagerRef.current!.listTemplates()
  );
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(() =>
    templatesManagerRef.current!.getActiveTemplateId()
  );
  const [previewTemplateName, setPreviewTemplateName] = useState<string | null>(null);
  const [showBridgeZones, setShowBridgeZones] = useState(false);
  const [cinematicOwnerId, setCinematicOwnerId] = useState<string | null>(null);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [systemCapabilities, setSystemCapabilities] =
    useState<RenderSystemCapabilities | null>(null);
  const [metrics, setMetrics] = useState<WorldPerformanceMetrics>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    isSoftwareGl: false,
    maxTextureSize: 2048,
    antialiasActive: true,
  });
  const [livePlayer, setLivePlayer] = useState<LiveAnimationPlayerState>(() =>
    createInitialLivePlayerState()
  );
  const [viewportFrame, setViewportFrame] = useState<'auto' | '9:16' | '16:9'>('auto');
  const [montageState, setMontageState] = useState<MontageRegistrySnapshot>(() =>
    MontageRegistry.getSnapshot()
  );
  const [cloudSync, setCloudSync] = useState<CloudSyncState>(() =>
    ResidentCloudStore.getState()
  );
  const [houseGroupLayout, setHouseGroupLayout] = useState<HouseGroupLayoutConfig>(() =>
    loadSavedHouseGroupLayout()
  );
  const houseGroupLayoutRef = useRef<HouseGroupLayoutConfig>(houseGroupLayout);
  houseGroupLayoutRef.current = houseGroupLayout;
  const [houseGroupMoveMode, setHouseGroupMoveMode] = useState(false);
  const [residentMoveTarget, setResidentMoveTarget] = useState<{
    groupId: string;
    groupName: string;
    elementIds?: string[];
  } | null>(null);
  const residentMoveTargetRef = useRef<{
    groupId: string;
    groupName: string;
    elementIds?: string[];
  } | null>(null);
  residentMoveTargetRef.current = residentMoveTarget;
  const [residentMoveLayout, setResidentMoveLayout] = useState<DynamicGroupMoveLayout | null>(
    null
  );
  const [moveErrorBanner, setMoveErrorBanner] = useState<string | null>(null);
  const [showDistrictBoundaries, setShowDistrictBoundaries] = useState(true);
  const [lastLayoutSyncAt, setLastLayoutSyncAt] = useState<string | null>(null);
  const livePlayerRef = useRef<LiveAnimationPlayerState>(livePlayer);
  livePlayerRef.current = livePlayer;
  const montageFrameHandlerRef = useRef<((frame: MontageFrameSync) => void) | null>(null);
  const commitResidentGroupMoveRef = useRef<(layout: DynamicGroupMoveLayout) => void>(() => {});

  const registerMontageSyncHandler = useCallback(
    (handler: (frame: MontageFrameSync) => void) => {
      montageFrameHandlerRef.current = handler;
      return () => {
        if (montageFrameHandlerRef.current === handler) {
          montageFrameHandlerRef.current = null;
        }
      };
    },
    []
  );

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      sceneRef.current?.resize();
    });
    return () => window.cancelAnimationFrame(id);
  }, [viewportFrame, viewMode]);

  const groups = useMemo(() => WorldAPI.listGroups(), [snapshot]);

  useEffect(() => {
    const store = configStoreRef.current!;
    const tplMgr = templatesManagerRef.current!;

    const unsubWorld = WorldAPI.subscribe((next) => {
      setSnapshot(next);
    });
    const unsubAssist = Assist.subscribeReceipts((nextReceipts) => {
      setReceipts(nextReceipts);
    });
    const unsubConfig = store.subscribe((nextCfg) => {
      setWorldConfig(nextCfg);
      sceneRef.current?.applyWorldConfig(nextCfg, false);
    });
    const unsubTemplates = tplMgr.subscribe(() => {
      setTemplates(tplMgr.listTemplates());
      setActiveTemplateId(tplMgr.getActiveTemplateId());
    });

    // Hydrate world via Assist -> WorldAPI -> Core, then restore persisted houses (Local + Firebase)
    Assist.bootstrapWorld();
    WorldAPI.updateElement('river-city-film-01', {
      houseGroupLayout: houseGroupLayoutRef.current,
    });
    const unsubMontage = MontageRegistry.subscribe((nextMontage) => {
      setMontageState(nextMontage);
    });
    const unsubCloud = ResidentCloudStore.subscribe((nextCloud) => {
      setCloudSync(nextCloud);
    });
    ResidentCloudStore.start();
    setSnapshot(WorldAPI.getSnapshot());
    setReceipts(Assist.getReceipts());

    let effectDisposed = false;
    const queue = renderQueueRef.current!;
    const persistence = new RenderPersistenceStore();
    const wakeLock = new ScreenWakeLockManager();
    persistenceRef.current = persistence;
    wakeLockRef.current = wakeLock;

    const lastPersistedStatus = new Map<string, string>();
    const lastPersistedAt = new Map<string, number>();
    const persistedOutputIds = new Set<string>();
    const persistingOutputIds = new Set<string>();

    const persistJobSnapshot = (job: RenderJob, force = false) => {
      const now = Date.now();
      const prevStatus = lastPersistedStatus.get(job.id);
      const prevAt = lastPersistedAt.get(job.id) ?? 0;
      const statusChanged = prevStatus !== job.status;
      if (force || statusChanged || now - prevAt >= 500) {
        lastPersistedStatus.set(job.id, job.status);
        lastPersistedAt.set(job.id, now);
        void persistence.saveJob(job);
      }

      if (
        job.status === 'Completed' &&
        job.result?.blobUrl &&
        !persistedOutputIds.has(job.id) &&
        !persistingOutputIds.has(job.id)
      ) {
        persistingOutputIds.add(job.id);
        const { blobUrl, mimeType, filename } = job.result;
        void fetch(blobUrl)
          .then((res) => res.blob())
          .then((blob) => persistence.saveFinalOutput(job.id, blob, mimeType, filename))
          .then(() => {
            persistedOutputIds.add(job.id);
          })
          .catch(() => {})
          .finally(() => {
            persistingOutputIds.delete(job.id);
          });
      }
    };

    queue.setExecutionHooks({
      loadCheckpoints: (jobId) => persistence.loadGopSegments(jobId),
      saveCheckpoint: (jobId, segment: RenderCheckpointSegment) =>
        persistence.saveGopSegment(jobId, {
          startFrame: segment.startFrame,
          endFrame: segment.endFrame,
          encodedBytes: segment.encodedBytes,
          chunks: segment.chunks as SerializedEncodedChunk[],
        }),
      isWakeLockActive: () => wakeLock.isActive(),
    });

    const unsubQueue = queue.subscribe((jobs) => {
      setRenderJobs(jobs);
      const hasActive = jobs.some(
        (j) =>
          j.status === 'Queued' ||
          j.status === 'Preparing' ||
          j.status === 'Rendering' ||
          j.status === 'Processing' ||
          j.status === 'Encoding' ||
          j.status === 'Finalizing'
      );
      wakeLock.setKeepAwake(hasActive);
      for (const job of jobs) {
        persistJobSnapshot(job);
      }
    });

    const flushActiveJobsToStorage = () => {
      for (const job of queue.listJobs()) {
        persistJobSnapshot(job, true);
      }
    };
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        flushActiveJobsToStorage();
      }
    };
    window.addEventListener('pagehide', flushActiveJobsToStorage);
    document.addEventListener('visibilitychange', handleVisibilityOrHide);

    queue.setExecutor((settings, controls, onProgress) =>
      renderAnimationJob(
        sceneRef.current,
        settings,
        controls,
        onProgress,
        configStoreRef.current?.getConfig()
      )
    );

    // Hydrate persisted completed renders + interrupted GOP checkpoints across reloads
    void persistence.hydrateAll().then((hydrated) => {
      if (effectDisposed) return;
      const outputsByJobId = new Map<string, string>();
      for (const [jobId, blob] of hydrated.outputsByJobId.entries()) {
        persistedOutputIds.add(jobId);
        outputsByJobId.set(jobId, URL.createObjectURL(blob));
      }
      const checkpointInfoByJobId = new Map<string, { savedFrames: number; gopCount: number }>();
      for (const [jobId, segments] of hydrated.checkpointsByJobId.entries()) {
        let savedFrames = 0;
        for (const seg of segments) {
          savedFrames += Math.max(0, seg.endFrame - seg.startFrame);
        }
        checkpointInfoByJobId.set(jobId, { savedFrames, gopCount: segments.length });
      }
      for (const j of hydrated.jobs) {
        lastPersistedStatus.set(j.id, j.status);
        lastPersistedAt.set(j.id, Date.now());
      }
      queue.hydratePersistedJobs(hydrated.jobs, {
        outputsByJobId,
        checkpointInfoByJobId,
      });
    });

    return () => {
      effectDisposed = true;
      window.removeEventListener('pagehide', flushActiveJobsToStorage);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      unsubQueue();
      queue.dispose();
      wakeLock.dispose();
      persistence.dispose();
      wakeLockRef.current = null;
      persistenceRef.current = null;
      unsubWorld();
      unsubAssist();
      unsubConfig();
      unsubTemplates();
      unsubMontage();
      unsubCloud();
      ResidentCloudStore.stop();
    };
  }, []);

  // Mount Three.js WorldScene ONLY when viewMode === 'world'.
  // Leaving to Admin Page disposes WorldScene completely so 0 Three.js / WebGL / rAF runs in background.
  useEffect(() => {
    if (viewMode !== 'world') {
      return;
    }

    const container = mountRef.current;
    if (!container) return;

    const initialConfig = configStoreRef.current!.getConfig();
    const worldScene = new WorldScene(container, {
      initialConfig,
      initialHouseGroupLayout: houseGroupLayoutRef.current,
      onSelectElement: (id) => setSelectedElementId(id),
      onMetrics: (m) => setMetrics(m),
      onLivePlayerUpdate: (nextLive) => {
        livePlayerRef.current = nextLive;
        setLivePlayer(nextLive);
      },
      onAnimationFrameSync: (frame) => {
        montageFrameHandlerRef.current?.(frame);
      },
      onHouseGroupPreview: (layout) => {
        houseGroupLayoutRef.current = layout;
        setHouseGroupLayout(layout);
      },
      onCommitHouseGroupLayout: (layout) => {
        houseGroupLayoutRef.current = layout;
        setHouseGroupLayout(layout);
        saveHouseGroupLayout(layout);
        WorldAPI.updateElement('river-city-film-01', { houseGroupLayout: layout });
        setLastLayoutSyncAt(
          new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
      },
      onResidentGroupMovePreview: (layout) => {
        setResidentMoveLayout(layout);
        if (layout && !layout.validPlacement && layout.rejectionReason) {
          setMoveErrorBanner(layout.rejectionReason);
        } else if (layout && layout.validPlacement) {
          setMoveErrorBanner(null);
        }
      },
      onCommitResidentGroupMove: (layout) => {
        commitResidentGroupMoveRef.current(layout);
      },
    });
    sceneRef.current = worldScene;
    worldScene.setShowBridgeZones(showBridgeZones);
    worldScene.setShowDistrictBoundaries(showDistrictBoundaries);
    worldScene.setHouseGroupMoveMode(houseGroupMoveMode);
    setMetrics((prev) => ({
      ...prev,
      isSoftwareGl: worldScene.isSoftwareGl,
      maxTextureSize: worldScene.maxTextureSize,
      antialiasActive: worldScene.antialiasActive,
    }));
    setCinematicOwnerId(worldScene.cameraController.getActiveCinematicOwner());
    setSystemCapabilities(
      detectSystemCapabilities(worldScene.renderer, worldScene.isSoftwareGl)
    );

    if (livePlayerRef.current.active && livePlayerRef.current.targetId) {
      worldScene.setLivePlayerState(livePlayerRef.current);
    }

    if (residentMoveTargetRef.current) {
      worldScene.startMoveResidentGroup(residentMoveTargetRef.current);
    }

    if (pendingFocusElementRef.current) {
      const targetEl = pendingFocusElementRef.current;
      pendingFocusElementRef.current = null;
      worldScene.highlightElement(targetEl.id);
      worldScene.cameraController.focusPosition(
        targetEl.placement.position,
        targetEl.interaction.focusZoomDistance ?? 16,
        targetEl.placement.rotationY
      );
    }

    const unsubCinematic = worldScene.cameraController.subscribeCinematicState(
      (_active, ownerId) => {
        setCinematicOwnerId(ownerId);
      }
    );

    return () => {
      unsubCinematic();
      setCinematicOwnerId(null);
      worldScene.dispose();
      if (sceneRef.current === worldScene) {
        sceneRef.current = null;
      }
    };
  }, [viewMode]);

  const activeMontage = useMemo(
    () =>
      montageState.activeMontageId
        ? montageState.montages.find((m) => m.id === montageState.activeMontageId) ?? null
        : null,
    [montageState]
  );

  const isNight = worldConfig.lighting.nightEmissiveFactor >= 0.5;
  const shadowsEnabled = !metrics.isSoftwareGl && worldConfig.lighting.shadowsEnabled;

  const directorElement =
    snapshot.elements.find((e) => e.active && e.type === 'cinematic-camera') ??
    snapshot.elements.find((e) => e.active && e.interaction?.isCameraDirector);
  const cinematicActive = Boolean(cinematicOwnerId && cinematicOwnerId === directorElement?.id);

  const clearPreviewState = useCallback(() => {
    previewBackupRef.current = null;
    setPreviewTemplateName(null);
  }, []);

  const handleUpdateWorldSection = useCallback(
    <S extends WorldConfigSectionId>(section: S, patch: Partial<WorldConfig[S]>) => {
      clearPreviewState();
      configStoreRef.current?.updateSection(section, patch);
    },
    [clearPreviewState]
  );

  const handleResetWorldSetting = useCallback(
    <S extends WorldConfigSectionId, K extends keyof WorldConfig[S]>(
      section: S,
      key: K
    ) => {
      clearPreviewState();
      configStoreRef.current?.resetSetting(section, key);
    },
    [clearPreviewState]
  );

  const handleResetWorldSection = useCallback(
    (section: WorldConfigSectionId) => {
      clearPreviewState();
      configStoreRef.current?.resetSection(section);
    },
    [clearPreviewState]
  );

  const handleResetAllWorld = useCallback(() => {
    clearPreviewState();
    configStoreRef.current?.resetAll();
    templatesManagerRef.current?.setActiveTemplateId('default-daylight');
  }, [clearPreviewState]);

  const handlePreviewTemplate = useCallback((templateId: string) => {
    const tpl = templatesManagerRef.current?.getTemplate(templateId);
    if (!tpl) return;
    if (!previewBackupRef.current) {
      previewBackupRef.current = {
        config: cloneWorldConfig(configStoreRef.current!.getConfig()),
        activeTemplateId: templatesManagerRef.current!.getActiveTemplateId(),
        templateName: tpl.name,
      };
    } else {
      previewBackupRef.current.templateName = tpl.name;
    }
    setPreviewTemplateName(tpl.name);
    setWorldConfig(cloneWorldConfig(tpl.config));
    sceneRef.current?.applyWorldConfig(tpl.config, true);
  }, []);

  const handleCommitPreview = useCallback(() => {
    const backup = previewBackupRef.current;
    if (!backup) return;
    const matched = templatesManagerRef.current
      ?.listTemplates()
      .find((t) => t.name === backup.templateName);
    clearPreviewState();
    configStoreRef.current?.setConfig(worldConfig);
    if (matched) {
      templatesManagerRef.current?.setActiveTemplateId(matched.id);
    }
  }, [clearPreviewState, worldConfig]);

  const handleRevertPreview = useCallback(() => {
    const backup = previewBackupRef.current;
    if (!backup) return;
    clearPreviewState();
    setWorldConfig(backup.config);
    sceneRef.current?.applyWorldConfig(backup.config, true);
    templatesManagerRef.current?.setActiveTemplateId(backup.activeTemplateId);
  }, [clearPreviewState]);

  const handleApplyTemplate = useCallback(
    (templateId: string) => {
      const tpl = templatesManagerRef.current?.getTemplate(templateId);
      if (!tpl) return;
      clearPreviewState();
      templatesManagerRef.current?.setActiveTemplateId(templateId);
      configStoreRef.current?.setConfig(tpl.config);
    },
    [clearPreviewState]
  );

  const handleSaveEditsToTemplate = useCallback(
    (templateId: string, name?: string, description?: string) => {
      clearPreviewState();
      const current = configStoreRef.current!.getConfig();
      templatesManagerRef.current?.saveChangesToTemplate(templateId, current, {
        name,
        description,
      });
    },
    [clearPreviewState]
  );

  const handleSaveAsNewTemplate = useCallback(
    (name: string, description: string) => {
      clearPreviewState();
      const current = configStoreRef.current!.getConfig();
      templatesManagerRef.current?.saveAsNewTemplate(name, description, current);
    },
    [clearPreviewState]
  );

  const handleRenameTemplate = useCallback((templateId: string, newName: string) => {
    templatesManagerRef.current?.renameTemplate(templateId, newName);
  }, []);

  const handleDeleteTemplate = useCallback((templateId: string) => {
    templatesManagerRef.current?.deleteTemplate(templateId);
  }, []);

  const handleResetBuiltInTemplate = useCallback((templateId: string) => {
    const restored = templatesManagerRef.current?.resetBuiltInTemplate(templateId);
    if (restored && templatesManagerRef.current?.getActiveTemplateId() === templateId) {
      configStoreRef.current?.setConfig(restored.config);
    }
  }, []);

  const handleToggleCinematicTour = useCallback(() => {
    const director =
      snapshot.elements.find((e) => e.active && e.type === 'cinematic-camera') ??
      snapshot.elements.find((e) => e.active && e.interaction?.isCameraDirector);
    if (!director) return;
    WorldAPI.interact(director.id, 'toggle');
  }, [snapshot.elements]);

  const handleInteractElement = useCallback((elementId: string, action: string) => {
    WorldAPI.interact(elementId, action);
  }, []);

  const handleToggleNight = useCallback(
    (night: boolean) => {
      clearPreviewState();
      const next = applyTimeOfDayToConfig(configStoreRef.current!.getConfig(), night);
      configStoreRef.current?.setConfig(next);
    },
    [clearPreviewState]
  );

  const handleToggleShadows = useCallback(
    (enabled: boolean) => {
      clearPreviewState();
      configStoreRef.current?.updateSection('lighting', { shadowsEnabled: enabled });
    },
    [clearPreviewState]
  );

  const handleToggleBridgeZones = useCallback((visible: boolean) => {
    setShowBridgeZones(visible);
    sceneRef.current?.setShowBridgeZones(visible);
  }, []);

  const handleToggleDistrictBoundaries = useCallback((visible: boolean) => {
    setShowDistrictBoundaries(visible);
    sceneRef.current?.setShowDistrictBoundaries(visible);
  }, []);

  const handleFocusDistrict = useCallback((district: DistrictDefinition) => {
    sceneRef.current?.cameraController.focusCoords(district.cameraPosition, district.cameraFocus);
  }, []);

  const handleResetCamera = useCallback(() => {
    sceneRef.current?.cameraController.reset();
  }, []);

  const handleFocusRegion = useCallback((region: RegionId) => {
    sceneRef.current?.cameraController.focusRegion(region);
  }, []);

  const handleSelectElement = useCallback((id: string | null) => {
    setSelectedElementId(id);
    sceneRef.current?.highlightElement(id);
  }, []);

  const handleFocusElement = useCallback((el: ElementSummary) => {
    setSelectedElementId(el.id);
    sceneRef.current?.highlightElement(el.id);
    sceneRef.current?.cameraController.focusPosition(
      el.placement.position,
      el.interaction.focusZoomDistance ?? 16,
      el.placement.rotationY
    );
  }, []);

  const handleRemoveElement = useCallback(
    (elementId: string) => {
      const ok = Assist.removeElement(elementId);
      if (ok && selectedElementId === elementId) {
        setSelectedElementId(null);
      }
      if (ok) {
        void ResidentCloudStore.deletePersistedResidentByElementId(elementId);
      }
    },
    [selectedElementId]
  );

  const handlePersistBuiltGroup = useCallback((result: GroupBuildResult) => {
    void ResidentCloudStore.persistBuiltGroupsAndResidents(result.groups, result.residents);
  }, []);

  const handleDeletePersistedGroup = useCallback((groupId: string) => {
    void ResidentCloudStore.deletePersistedGroup(groupId);
  }, []);

  const handleSignInGoogle = useCallback(() => {
    void ResidentCloudStore.signInWithGoogle();
  }, []);

  const handleSignOutGoogle = useCallback(() => {
    void ResidentCloudStore.signOut();
  }, []);

  const handleDisableElement = useCallback(
    (elementId: string) => {
      const ok = Assist.disableElement(elementId);
      if (ok && selectedElementId === elementId) {
        sceneRef.current?.highlightElement(null);
      }
    },
    [selectedElementId]
  );

  const handleEnableElement = useCallback((elementId: string) => {
    Assist.enableElement(elementId);
  }, []);

  const handleEnqueueRender = useCallback((settings: RenderSettings) => {
    renderQueueRef.current?.enqueue(settings, true);
  }, []);

  const handlePauseRender = useCallback((jobId: string) => {
    renderQueueRef.current?.pauseJob(jobId);
  }, []);

  const handleResumeRender = useCallback((jobId: string) => {
    renderQueueRef.current?.resumeJob(jobId);
  }, []);

  const handleCancelRender = useCallback((jobId: string) => {
    renderQueueRef.current?.cancelJob(jobId);
  }, []);

  const handleRetryRender = useCallback((jobId: string) => {
    renderQueueRef.current?.retryJob(jobId);
  }, []);

  const handleRemoveRender = useCallback((jobId: string) => {
    renderQueueRef.current?.removeJob(jobId);
    void persistenceRef.current?.deleteJob(jobId);
  }, []);

  const handleClearFinishedRenders = useCallback(() => {
    const queue = renderQueueRef.current;
    if (!queue) return;
    const finishedIds = queue
      .listJobs()
      .filter((j) => j.status === 'Completed' || j.status === 'Cancelled' || j.status === 'Failed')
      .map((j) => j.id);
    queue.clearFinished();
    for (const id of finishedIds) {
      void persistenceRef.current?.deleteJob(id);
    }
  }, []);

  const isRenderPaused = useCallback(
    (jobId: string) => Boolean(renderQueueRef.current?.isJobPaused(jobId)),
    []
  );

  const applyLivePlayerUpdate = useCallback(
    (updater: (prev: LiveAnimationPlayerState) => LiveAnimationPlayerState) => {
      const next = updater(livePlayerRef.current);
      livePlayerRef.current = next;
      setLivePlayer(next);
      sceneRef.current?.setLivePlayerState(next);
    },
    []
  );

  const handleSelectLiveTarget = useCallback(
    (
      target: {
        id: string;
        name: string;
        isCameraDirector: boolean;
        durationSeconds: number;
        targetKind?: LivePlayerTargetKind;
        groupId?: string | null;
      },
      autoPlay = false
    ) => {
      if (target.id === 'river-city-film-01') {
        if (MontageRegistry.getSnapshot().activeMontageId !== null) {
          MontageRegistry.setActiveMontageId(null);
        }
      }
      applyLivePlayerUpdate((prev) => selectLivePlayerTarget(prev, target, autoPlay));
    },
    [applyLivePlayerUpdate]
  );

  const handlePlayGroupAnimation = useCallback(
    (groupId: string, groupName: string, durationSeconds: number) => {
      setSelectedElementId(null);
      pendingFocusElementRef.current = null;
      applyLivePlayerUpdate((prev) =>
        selectLiveGroupTarget(prev, { groupId, name: groupName, durationSeconds }, true)
      );
      setViewMode('world');
    },
    [applyLivePlayerUpdate]
  );

  const handlePlayElementFromAdmin = useCallback(
    (el: ElementSummary) => {
      if (el.id === 'river-city-film-01' && MontageRegistry.getSnapshot().activeMontageId !== null) {
        MontageRegistry.setActiveMontageId(null);
      }
      const isDir = Boolean(el.interaction?.isCameraDirector);
      applyLivePlayerUpdate((prev) =>
        selectLivePlayerTarget(
          prev,
          {
            id: el.id,
            name: el.name,
            isCameraDirector: isDir,
            durationSeconds: el.animation?.durationSeconds ?? (isDir ? 68 : 8),
            targetKind: 'element',
            groupId: null,
          },
          true
        )
      );
      setSelectedElementId(el.id);
      setViewMode('world');
    },
    [applyLivePlayerUpdate]
  );

  const handleFocusElementFromAdmin = useCallback((el: ElementSummary) => {
    setSelectedElementId(el.id);
    pendingFocusElementRef.current = el;
    setViewMode('world');
  }, []);

  const handleToggleLivePlayPause = useCallback(() => {
    applyLivePlayerUpdate((prev) => toggleLivePlayPause(prev));
  }, [applyLivePlayerUpdate]);

  const handleSeekLivePlayer = useCallback(
    (timeSeconds: number) => {
      applyLivePlayerUpdate((prev) => seekLivePlayer(prev, timeSeconds));
    },
    [applyLivePlayerUpdate]
  );

  const handleRestartLivePlayer = useCallback(() => {
    applyLivePlayerUpdate((prev) => restartLivePlayer(prev));
  }, [applyLivePlayerUpdate]);

  const handleStopLivePlayer = useCallback(() => {
    applyLivePlayerUpdate((prev) => stopLivePlayer(prev));
  }, [applyLivePlayerUpdate]);

  const handleChangeLiveSpeed = useCallback(
    (speed: number) => {
      applyLivePlayerUpdate((prev) => setLivePlaybackSpeed(prev, speed));
    },
    [applyLivePlayerUpdate]
  );

  const handleToggleLiveLoop = useCallback(
    (loop: boolean) => {
      applyLivePlayerUpdate((prev) => setLivePlayerLoop(prev, loop));
    },
    [applyLivePlayerUpdate]
  );

  const handleChangeLiveCameraMode = useCallback(
    (mode: LivePlayerCameraMode) => {
      applyLivePlayerUpdate((prev) => setLivePlayerCameraMode(prev, mode));
    },
    [applyLivePlayerUpdate]
  );

  const handleChangeLiveLightingMode = useCallback(
    (mode: LivePlayerLightingMode) => {
      applyLivePlayerUpdate((prev) => setLivePlayerLightingMode(prev, mode));
    },
    [applyLivePlayerUpdate]
  );

  const handleCommitResidentGroupMove = useCallback((layout: DynamicGroupMoveLayout) => {
    if (!layout.validPlacement || layout.members.length === 0) {
      setMoveErrorBanner(
        layout.rejectionReason ?? 'مرفوض: الموقع خارج نطاق الأحياء الثمانية المعتمدة.'
      );
      return;
    }

    const res = WorldAPI.relocateElements(
      layout.members.map((m) => ({
        elementId: m.elementId,
        position: { x: m.x, y: m.y, z: m.z },
        rotationY: m.yaw,
        districtId: m.districtId ?? undefined,
        slotId: m.slotId,
      }))
    );

    if (!res.ok || !res.data) {
      setMoveErrorBanner(res.error?.reason ?? 'تعذر حفظ الموقع الجديد للمجموعة.');
      return;
    }

    PopulationSystem.syncMovedElements(res.data.elements);
    void ResidentCloudStore.persistRelocatedGroup(
      layout.groupId && !layout.groupId.startsWith('single:')
        ? layout.groupId
        : layout.members.map((m) => m.elementId)
    );
    setMoveErrorBanner(null);
    setLastLayoutSyncAt(
      new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    );
  }, []);
  commitResidentGroupMoveRef.current = handleCommitResidentGroupMove;

  const handleStartMoveGroup = useCallback(
    (groupId: string, explicitElementIds?: string[]) => {
      const allGroups = WorldAPI.listGroups();
      const matchedGroup = allGroups.find((g) => g.groupId === groupId);
      const groupElements = matchedGroup
        ? WorldAPI.getGroupElements(matchedGroup.groupId)
        : WorldAPI.listElements().filter(
            (e) => e.active && explicitElementIds?.includes(e.id)
          );

      if (groupElements.length === 0) {
        setMoveErrorBanner('لا توجد منازل نشطة في هذه المجموعة لنقلها.');
        return;
      }

      const target = {
        groupId: matchedGroup?.groupId ?? groupId,
        groupName: matchedGroup?.groupName ?? groupElements[0].name,
        elementIds: groupElements.map((e) => e.id),
      };

      if (livePlayerRef.current.active) {
        applyLivePlayerUpdate((prev) => stopLivePlayer(prev));
      }
      setHouseGroupMoveMode(false);
      sceneRef.current?.setHouseGroupMoveMode(false);
      setMoveErrorBanner(null);
      setResidentMoveTarget(target);
      residentMoveTargetRef.current = target;
      setViewMode('world');

      if (sceneRef.current) {
        const initialLayout = sceneRef.current.startMoveResidentGroup(target);
        if (initialLayout) {
          setResidentMoveLayout(initialLayout);
        }
      }
    },
    [applyLivePlayerUpdate]
  );

  const handleMoveElement = useCallback(
    (el: ElementSummary) => {
      const gid =
        el.groupId ??
        (typeof el.metadata?.groupId === 'string' ? el.metadata.groupId : undefined);
      if (gid) {
        handleStartMoveGroup(gid);
      } else {
        handleStartMoveGroup(`single:${el.id}`, [el.id]);
      }
    },
    [handleStartMoveGroup]
  );

  const handleStopMoveGroup = useCallback(() => {
    setResidentMoveTarget(null);
    residentMoveTargetRef.current = null;
    setResidentMoveLayout(null);
    setMoveErrorBanner(null);
    sceneRef.current?.stopMoveResidentGroup();
  }, []);

  const handleToggleHouseGroupMoveMode = useCallback(
    (next?: boolean) => {
      if (residentMoveTargetRef.current) {
        if (next === false || next === undefined) {
          handleStopMoveGroup();
          return;
        }
      }
      const availableGroups = WorldAPI.listGroups();
      if ((next === true || next === undefined) && availableGroups.length > 0) {
        handleStartMoveGroup(availableGroups[0].groupId);
        return;
      }
      setHouseGroupMoveMode((prevMode) => {
        const targetMode = typeof next === 'boolean' ? next : !prevMode;
        if (
          targetMode &&
          livePlayerRef.current.active &&
          livePlayerRef.current.targetId === 'river-city-film-01'
        ) {
          applyLivePlayerUpdate((prev) => stopLivePlayer(prev));
        }
        sceneRef.current?.setHouseGroupMoveMode(targetMode);
        return targetMode;
      });
    },
    [applyLivePlayerUpdate, handleStartMoveGroup, handleStopMoveGroup]
  );

  const handleResetHouseGroupLayout = useCallback(() => {
    const def = getDefaultHouseGroupLayout();
    houseGroupLayoutRef.current = def;
    setHouseGroupLayout(def);
    saveHouseGroupLayout(def);
    sceneRef.current?.setHouseGroupLayout(def);
    WorldAPI.updateElement('river-city-film-01', { houseGroupLayout: def });
    setLastLayoutSyncAt(
      new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    );
  }, []);

  const handlePreviewHouseEmergence = useCallback(() => {
    setHouseGroupMoveMode(false);
    sceneRef.current?.setHouseGroupMoveMode(false);
    if (MontageRegistry.getSnapshot().activeMontageId !== null) {
      MontageRegistry.setActiveMontageId(null);
    }
    WorldAPI.updateElement('river-city-film-01', {
      houseGroupLayout: houseGroupLayoutRef.current,
    });
    const filmEl = WorldAPI.listElements().find(
      (e) => e.id === 'river-city-film-01' || e.type === 'river-city-film'
    );
    applyLivePlayerUpdate((prev) => {
      const selected = selectLivePlayerTarget(
        prev,
        {
          id: filmEl?.id ?? 'river-city-film-01',
          name: filmEl?.name ?? 'قصة مدينة النهر — River City Narrative Film',
          isCameraDirector: true,
          durationSeconds: filmEl?.animation?.durationSeconds ?? 90,
          targetKind: 'element',
          groupId: null,
        },
        true
      );
      return setLivePlayerCameraMode(seekLivePlayer(selected, 63.6), 'follow');
    });
  }, [applyLivePlayerUpdate]);

  return (
    <main
      data-view-mode={viewMode}
      data-three-active={viewMode === 'world' ? 'true' : 'false'}
      className="relative w-full h-full overflow-hidden bg-slate-950"
    >
      {viewMode === 'admin' ? (
        <AdminPage
          snapshot={snapshot}
          groups={groups}
          selectedElementId={selectedElementId}
          renderJobs={renderJobs}
          systemCapabilities={systemCapabilities}
          worldConfig={worldConfig}
          templates={templates}
          activeTemplateId={activeTemplateId}
          previewTemplateName={previewTemplateName}
          onEnterWorldView={() => setViewMode('world')}
          onPlayGroupAnimation={handlePlayGroupAnimation}
          onPlayElementInWorld={handlePlayElementFromAdmin}
          onFocusElementInWorld={handleFocusElementFromAdmin}
          onMoveGroup={handleStartMoveGroup}
          onMoveElement={handleMoveElement}
          onSelectElement={handleSelectElement}
          onDisableElement={handleDisableElement}
          onEnableElement={handleEnableElement}
          onRemoveElement={handleRemoveElement}
          onClearErrors={() => Core.clearErrors()}
          onUpdateWorldSection={handleUpdateWorldSection}
          onResetWorldSetting={handleResetWorldSetting}
          onResetWorldSection={handleResetWorldSection}
          onResetAllWorld={handleResetAllWorld}
          onPreviewTemplate={handlePreviewTemplate}
          onCommitPreview={handleCommitPreview}
          onRevertPreview={handleRevertPreview}
          onApplyTemplate={handleApplyTemplate}
          onSaveEditsToTemplate={handleSaveEditsToTemplate}
          onSaveAsNewTemplate={handleSaveAsNewTemplate}
          onRenameTemplate={handleRenameTemplate}
          onDeleteTemplate={handleDeleteTemplate}
          onResetBuiltInTemplate={handleResetBuiltInTemplate}
          onEnqueueRender={handleEnqueueRender}
          onPauseRender={handlePauseRender}
          onResumeRender={handleResumeRender}
          onCancelRender={handleCancelRender}
          onRetryRender={handleRetryRender}
          onRemoveRender={handleRemoveRender}
          onClearFinishedRenders={handleClearFinishedRenders}
          isRenderPaused={isRenderPaused}
          cloudSync={cloudSync}
          onSignInGoogle={handleSignInGoogle}
          onSignOutGoogle={handleSignOutGoogle}
          onPersistBuiltGroup={handlePersistBuiltGroup}
          onDeletePersistedGroup={handleDeletePersistedGroup}
        />
      ) : (
        <>
          {/* Dedicated isolated WebGL canvas stage supporting Full, 9:16 Vertical Shorts, and 16:9 Wide */}
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950">
            <div
              data-testid="world-canvas-container"
              data-viewport-frame={viewportFrame}
              aria-label="Interactive 3D Twin-Bank World Viewport"
              className={
                viewportFrame === '9:16'
                  ? 'relative aspect-[9/16] w-[min(100%,calc(100dvh*9/16))] h-[min(100%,calc(100dvw*16/9))] ring-1 ring-slate-700/80 shadow-2xl overflow-hidden'
                  : viewportFrame === '16:9'
                    ? 'relative aspect-video w-[min(100%,calc(100dvh*16/9))] h-[min(100%,calc(100dvw*9/16))] ring-1 ring-slate-700/80 shadow-2xl overflow-hidden'
                    : 'relative w-full h-full overflow-hidden'
              }
            >
              <div ref={mountRef} className="w-full h-full" />
              <MontageOverlayHost
                activeMontage={activeMontage}
                registerSyncHandler={registerMontageSyncHandler}
              />
            </div>
          </div>

          {/* Semantic Management HUD */}
          <WorldUI
            snapshot={snapshot}
            groups={groups}
            receipts={receipts}
            catalog={Assist.getCatalog()}
            metrics={metrics}
            selectedElementId={selectedElementId}
            isNight={isNight}
            shadowsEnabled={shadowsEnabled}
            showBridgeZones={showBridgeZones}
            hasCameraDirector={Boolean(directorElement)}
            cinematicActive={cinematicActive}
            renderJobs={renderJobs}
            systemCapabilities={systemCapabilities}
            worldConfig={worldConfig}
            templates={templates}
            activeTemplateId={activeTemplateId}
            previewTemplateName={previewTemplateName}
            onUpdateWorldSection={handleUpdateWorldSection}
            onResetWorldSetting={handleResetWorldSetting}
            onResetWorldSection={handleResetWorldSection}
            onResetAllWorld={handleResetAllWorld}
            onPreviewTemplate={handlePreviewTemplate}
            onCommitPreview={handleCommitPreview}
            onRevertPreview={handleRevertPreview}
            onApplyTemplate={handleApplyTemplate}
            onSaveEditsToTemplate={handleSaveEditsToTemplate}
            onSaveAsNewTemplate={handleSaveAsNewTemplate}
            onRenameTemplate={handleRenameTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            onResetBuiltInTemplate={handleResetBuiltInTemplate}
            onToggleCinematicTour={handleToggleCinematicTour}
            onInteractElement={handleInteractElement}
            onToggleNight={handleToggleNight}
            onToggleShadows={handleToggleShadows}
            onToggleBridgeZones={handleToggleBridgeZones}
            onResetCamera={handleResetCamera}
            onFocusRegion={handleFocusRegion}
            onSelectElement={handleSelectElement}
            onFocusElement={handleFocusElement}
            onRemoveElement={handleRemoveElement}
            onDisableElement={handleDisableElement}
            onEnableElement={handleEnableElement}
            onSubmitElement={(input) => Assist.submitElement(input)}
            onAddFollower={(follower) => Assist.addFollowerAndSync(follower)}
            onSyncFollowers={() => Assist.syncFollowers()}
            onTestBridgeRejection={() => Assist.testBridgePlacementRejection()}
            onTestRegionRejection={() => Assist.testRegionRejection()}
            onClearErrors={() => Core.clearErrors()}
            onEnqueueRender={handleEnqueueRender}
            onPauseRender={handlePauseRender}
            onResumeRender={handleResumeRender}
            onCancelRender={handleCancelRender}
            onRetryRender={handleRetryRender}
            onRemoveRender={handleRemoveRender}
            onClearFinishedRenders={handleClearFinishedRenders}
            isRenderPaused={isRenderPaused}
            livePlayer={livePlayer}
            onSelectLiveTarget={handleSelectLiveTarget}
            onToggleLivePlayPause={handleToggleLivePlayPause}
            onSeekLivePlayer={handleSeekLivePlayer}
            onRestartLivePlayer={handleRestartLivePlayer}
            onStopLivePlayer={handleStopLivePlayer}
            onChangeLiveSpeed={handleChangeLiveSpeed}
            onToggleLiveLoop={handleToggleLiveLoop}
            onChangeLiveCameraMode={handleChangeLiveCameraMode}
            onChangeLiveLightingMode={handleChangeLiveLightingMode}
            viewportFrame={viewportFrame}
            onChangeViewportFrame={setViewportFrame}
            montages={montageState.montages}
            activeMontageId={montageState.activeMontageId}
            onSelectMontageId={(id) => MontageRegistry.setActiveMontageId(id)}
            onRefreshMontages={() => {
              void MontageRegistry.refresh();
            }}
            onOpenAdmin={() => setViewMode('admin')}
            houseGroupLayout={houseGroupLayout}
            houseGroupMoveMode={houseGroupMoveMode}
            residentMoveLayout={residentMoveLayout}
            moveErrorBanner={moveErrorBanner}
            showDistrictBoundaries={showDistrictBoundaries}
            lastLayoutSyncAt={lastLayoutSyncAt}
            onToggleHouseGroupMoveMode={handleToggleHouseGroupMoveMode}
            onStopResidentGroupMove={handleStopMoveGroup}
            onMoveGroup={handleStartMoveGroup}
            onMoveElement={handleMoveElement}
            onResetHouseGroupLayout={handleResetHouseGroupLayout}
            onToggleDistrictBoundaries={handleToggleDistrictBoundaries}
            onFocusDistrict={handleFocusDistrict}
            onPreviewHouseEmergence={handlePreviewHouseEmergence}
          />
        </>
      )}
    </main>
  );
}
