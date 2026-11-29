import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ElementSummary,
  NeighborhoodId,
  RegionId,
  SubmissionReceipt,
  WorldSnapshot,
} from './api/APIContract';
import { WorldAPI } from './api/WorldAPI';
import { Assist } from './assist/Assist';
import { Core } from './kernel/Core';
import { renderAnimationJob } from './rendering/OfflineWorldRenderer';
import { detectSystemCapabilities } from './rendering/RenderCapabilities';
import { RenderQueueManager } from './rendering/RenderQueueManager';
import {
  RenderJob,
  RenderSettings,
  RenderSystemCapabilities,
} from './rendering/RenderTypes';
import { WorldUI } from './ui/WorldUI';
import { WorldPerformanceMetrics, WorldScene } from './world/WorldScene';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<WorldScene | null>(null);
  const renderQueueRef = useRef<RenderQueueManager | null>(null);

  if (!renderQueueRef.current) {
    renderQueueRef.current = new RenderQueueManager();
  }

  const [snapshot, setSnapshot] = useState<WorldSnapshot>(() => WorldAPI.getSnapshot());
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => Assist.getReceipts());
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [isNight, setIsNight] = useState(false);
  const [shadowsEnabled, setShadowsEnabled] = useState(true);
  const [showBridgeZones, setShowBridgeZones] = useState(false);
  const [cinematicActive, setCinematicActive] = useState(false);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [systemCapabilities, setSystemCapabilities] =
    useState<RenderSystemCapabilities | null>(null);
  const [metrics, setMetrics] = useState<WorldPerformanceMetrics>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    isSoftwareGl: false,
  });

  useEffect(() => {
    const unsubWorld = WorldAPI.subscribe((next) => {
      setSnapshot(next);
    });
    const unsubAssist = Assist.subscribeReceipts((nextReceipts) => {
      setReceipts(nextReceipts);
    });

    // Hydrate world via Assist -> WorldAPI -> Core
    Assist.bootstrapWorld();
    setSnapshot(WorldAPI.getSnapshot());
    setReceipts(Assist.getReceipts());

    const queue = renderQueueRef.current!;
    const unsubQueue = queue.subscribe((jobs) => {
      setRenderJobs(jobs);
    });

    let unsubCinematic: (() => void) | undefined;
    if (mountRef.current && !sceneRef.current) {
      const worldScene = new WorldScene(mountRef.current, {
        onSelectElement: (id) => setSelectedElementId(id),
        onMetrics: (m) => setMetrics(m),
      });
      sceneRef.current = worldScene;
      setShadowsEnabled(!worldScene.isSoftwareGl);
      setCinematicActive(Boolean(worldScene.cameraController.getActiveCinematicOwner()));
      setSystemCapabilities(
        detectSystemCapabilities(worldScene.renderer, worldScene.isSoftwareGl)
      );
      queue.setExecutor((settings, controls, onProgress) =>
        renderAnimationJob(worldScene, settings, controls, onProgress)
      );
      unsubCinematic = worldScene.cameraController.subscribeCinematicState((active) => {
        setCinematicActive(active);
      });
    }

    return () => {
      unsubCinematic?.();
      unsubQueue();
      queue.dispose();
      unsubWorld();
      unsubAssist();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  const directorElement = snapshot.elements.find(
    (e) => e.active && e.interaction?.isCameraDirector
  );

  const handleToggleCinematicTour = useCallback(() => {
    const director = snapshot.elements.find((e) => e.active && e.interaction?.isCameraDirector);
    if (!director) return;
    WorldAPI.interact(director.id, 'toggle');
  }, [snapshot.elements]);

  const handleInteractElement = useCallback((elementId: string, action: string) => {
    WorldAPI.interact(elementId, action);
  }, []);

  const handleToggleNight = useCallback((night: boolean) => {
    setIsNight(night);
    sceneRef.current?.setNightMode(night);
  }, []);

  const handleToggleShadows = useCallback((enabled: boolean) => {
    setShadowsEnabled(enabled);
    sceneRef.current?.setShadowsEnabled(enabled);
  }, []);

  const handleToggleBridgeZones = useCallback((visible: boolean) => {
    setShowBridgeZones(visible);
    sceneRef.current?.setShowBridgeZones(visible);
  }, []);

  const handleResetCamera = useCallback(() => {
    sceneRef.current?.cameraController.reset();
  }, []);

  const handleFocusRegion = useCallback((region: RegionId) => {
    sceneRef.current?.cameraController.focusRegion(region);
  }, []);

  const handleFocusNeighborhood = useCallback((id: NeighborhoodId) => {
    sceneRef.current?.cameraController.focusNeighborhood(id);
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

  const handleRemoveElement = useCallback((elementId: string) => {
    const ok = Assist.removeElement(elementId);
    if (ok && selectedElementId === elementId) {
      setSelectedElementId(null);
    }
  }, [selectedElementId]);

  const handleDisableElement = useCallback((elementId: string) => {
    const ok = Assist.disableElement(elementId);
    if (ok && selectedElementId === elementId) {
      sceneRef.current?.highlightElement(null);
    }
  }, [selectedElementId]);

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
  }, []);

  const handleClearFinishedRenders = useCallback(() => {
    renderQueueRef.current?.clearFinished();
  }, []);

  const isRenderPaused = useCallback(
    (jobId: string) => Boolean(renderQueueRef.current?.isJobPaused(jobId)),
    []
  );

  return (
    <main className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Dedicated isolated WebGL canvas container */}
      <div
        ref={mountRef}
        data-testid="world-canvas-container"
        aria-label="Interactive 3D Twin-Bank World Viewport"
        className="absolute inset-0 w-full h-full"
      />

      {/* Semantic Management HUD */}
      <WorldUI
        snapshot={snapshot}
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
        onToggleCinematicTour={handleToggleCinematicTour}
        onInteractElement={handleInteractElement}
        onToggleNight={handleToggleNight}
        onToggleShadows={handleToggleShadows}
        onToggleBridgeZones={handleToggleBridgeZones}
        onResetCamera={handleResetCamera}
        onFocusRegion={handleFocusRegion}
        onFocusNeighborhood={handleFocusNeighborhood}
        onSelectElement={handleSelectElement}
        onFocusElement={handleFocusElement}
        onRemoveElement={handleRemoveElement}
        onDisableElement={handleDisableElement}
        onEnableElement={handleEnableElement}
        onSubmitElement={(input) => Assist.submitElement(input)}
        onAddFollower={(follower) => Assist.addFollowerAndSync(follower)}
        onSyncFollowers={() => Assist.syncFollowers()}
        onTestBridgeRejection={() => Assist.testBridgePlacementRejection()}
        onTestMismatchRejection={() => Assist.testRegionMismatchRejection()}
        onClearErrors={() => Core.clearErrors()}
        onEnqueueRender={handleEnqueueRender}
        onPauseRender={handlePauseRender}
        onResumeRender={handleResumeRender}
        onCancelRender={handleCancelRender}
        onRetryRender={handleRetryRender}
        onRemoveRender={handleRemoveRender}
        onClearFinishedRenders={handleClearFinishedRenders}
        isRenderPaused={isRenderPaused}
      />
    </main>
  );
}
