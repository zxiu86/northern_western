import * as THREE from 'three';
import {
  CameraPose,
  ElementCameraBridge,
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementSummary,
  EnvironmentUpdateState,
} from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import {
  DEFAULT_WORLD_CONFIG,
  applyTimeOfDayToConfig,
} from '../config/WorldConfigDefaults';
import { Core } from '../kernel/Core';
import { createDistricts } from '../world/Districts';
import { createRiver } from '../world/River';
import { createRoads } from '../world/Roads';
import { createTerrain } from '../world/Terrain';
import {
  WorldScene,
  computeSunPositionFromAngles,
  createOutdoorSkyEnvironment,
} from '../world/WorldScene';
import {
  AdaptivePipelineController,
  computeAdaptivePipelinePlan,
} from './AdaptiveScheduler';
import { ArrayBufferPool, FrameOrderingGate } from './BufferPool';
import { detectSystemCapabilities, probeCodecSupport } from './RenderCapabilities';
import {
  RenderCancelledError,
  RenderExecutionControls,
  RenderPhaseError,
} from './RenderQueueManager';
import {
  QUALITY_PROFILES,
  calculateTargetBitrate,
  calculateTotalFrames,
  computeElementShowcaseCamera,
  computeProgressMetrics,
  createEnvironmentForTime,
  getFrameTimestampSeconds,
  resolveRenderDimensions,
  sanitizeFilename,
} from './RenderTimeline';
import {
  PerformanceMode,
  RenderJobProgress,
  RenderJobResult,
  RenderJobTelemetry,
  RenderPhase,
  RenderSettings,
} from './RenderTypes';
import {
  OfflineVideoEncoderSession,
  createOfflineVideoEncoder,
} from './VideoEncoderPipeline';
import { PboCompletedFrame, WebGL2PboReadbackRing } from './WebGL2PboReadback';

interface OfflineMountedElement {
  manifest: ElementManifest;
  summary: ElementSummary;
  instance: ElementInstance;
  wrapper: THREE.Group;
  isAnimated: boolean;
  isDirector: boolean;
  legacyStepTime: number;
}

interface PrecomputedPoseTable {
  poses: Float64Array;
  stride: number;
}

function getHeapSnapshot(): { usedBytes: number; ratio: number | null } {
  const perf = performance as unknown as {
    memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
  };
  if (perf?.memory && perf.memory.usedJSHeapSize > 0) {
    const ratio =
      perf.memory.jsHeapSizeLimit > 0
        ? perf.memory.usedJSHeapSize / perf.memory.jsHeapSizeLimit
        : null;
    return { usedBytes: perf.memory.usedJSHeapSize, ratio };
  }
  return { usedBytes: 0, ratio: null };
}

function createPostBlitMaterial(sceneTexture: THREE.Texture, exposure: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: sceneTexture },
      uExposure: { value: exposure },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        // Flip Y during fullscreen blit so readPixels outputs top-down RGBA directly
        vUv = vec2(uv.x, 1.0 - uv.y);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uExposure;
      varying vec2 vUv;

      vec3 acesFilmicToneMapping(vec3 color) {
        color *= uExposure;
        color = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
        return clamp(color, 0.0, 1.0);
      }

      vec3 linearToSRGB(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        vec3 mapped = linearToSRGB(acesFilmicToneMapping(texel.rgb));
        gl_FragColor = vec4(mapped, texel.a);
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function freezeObjectMatrices(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });
}

function evaluateElementDeterministic(
  el: OfflineMountedElement,
  t: number,
  env: EnvironmentUpdateState
): void {
  if (typeof el.instance.evaluateAt === 'function') {
    el.instance.evaluateAt(t, env);
  } else if (typeof el.instance.update === 'function') {
    if (el.legacyStepTime > t) {
      el.legacyStepTime = 0;
    }
    const fixedDt = 1 / 60;
    while (el.legacyStepTime + fixedDt <= t + 1e-6) {
      el.legacyStepTime += fixedDt;
      el.instance.update(fixedDt, el.legacyStepTime, env);
    }
  }
}

export async function renderAnimationJob(
  worldScene: WorldScene,
  settings: RenderSettings,
  controls: RenderExecutionControls,
  onProgress: (progress: RenderJobProgress) => void
): Promise<RenderJobResult> {
  const startWallMs = performance.now();
  const totalFrames = calculateTotalFrames(settings.durationSeconds, settings.fps);
  const perfMode: PerformanceMode = settings.performanceMode ?? 'performance';

  const renderer = worldScene.renderer;
  const sysCaps = detectSystemCapabilities(renderer, worldScene.isSoftwareGl);
  const maxDim = Math.min(4096, sysCaps.maxTextureSize, sysCaps.maxRenderbufferSize);
  const { width, height } = resolveRenderDimensions(
    settings.resolutionPreset,
    settings.aspectRatio,
    settings.customWidth,
    settings.customHeight,
    maxDim
  );

  const profile = QUALITY_PROFILES[settings.quality];
  const bitrate = calculateTargetBitrate(width, height, settings.fps, settings.quality);
  const initHeap = getHeapSnapshot();
  let peakHeapBytes = initHeap.usedBytes;

  const updatePeakHeap = (): number | null => {
    const h = getHeapSnapshot();
    if (h.usedBytes > peakHeapBytes) {
      peakHeapBytes = h.usedBytes;
    }
    return h.ratio;
  };

  const plan = computeAdaptivePipelinePlan({
    mode: perfMode,
    quality: settings.quality,
    width,
    height,
    hardwareConcurrency: sysCaps.hardwareConcurrency,
    isSoftwareGl: sysCaps.isSoftwareGl,
    pboAsyncSupported: sysCaps.pboAsyncSupported,
    workerSupported: sysCaps.workerSupported,
    workerWebCodecsSupported: sysCaps.workerWebCodecsSupported,
    workerThreadsOverride: settings.workerThreads,
    heapUsedRatio: initHeap.ratio,
  });

  const adaptiveCtrl = new AdaptivePipelineController(plan);
  const activeWorkerCount =
    (plan.useAnimationWorker ? 1 : 0) +
    plan.processorWorkerCount +
    (plan.useEncoderWorker ? 1 : 0);

  let currentPhase: RenderPhase = 'Preparation';
  let activeFrameIndex = 0;
  let activeTimestampSeconds = 0;
  let renderedCount = 0;
  let processedCount = 0;
  let encodedCount = 0;
  let encodedBytes = 0;
  let inFlightFrames = 0;
  let encoderQueueSize = 0;

  let prepMs = 0;
  let evalMs = 0;
  let renderMs = 0;
  let readbackMs = 0;
  let processingMs = 0;
  let encodeMs = 0;
  let finalizeMs = 0;
  let encodeStartedAtMs = 0;

  const emitProgress = (phase: RenderPhase): void => {
    const completed = encodedCount;
    const elapsedMs = performance.now() - startWallMs;
    const metrics = computeProgressMetrics(completed, totalFrames, elapsedMs);
    const encElapsedSec =
      encodeStartedAtMs > 0 ? Math.max(0.05, (performance.now() - encodeStartedAtMs) / 1000) : 0;

    onProgress({
      phase,
      currentFrame: completed,
      renderedFrame: renderedCount,
      processedFrame: processedCount,
      encodedFrame: encodedCount,
      totalFrames,
      percentage: metrics.percentage,
      elapsedSeconds: metrics.elapsedSeconds,
      estimatedRemainingSeconds: metrics.estimatedRemainingSeconds,
      renderSpeedFps: metrics.renderSpeedFps,
      encodingSpeedFps: encElapsedSec > 0 ? encodedCount / encElapsedSec : 0,
      encodedBytes,
      activeWorkers: activeWorkerCount,
      pipelineDepth: plan.pboRingSize,
      inFlightFrames,
      performanceMode: perfMode,
      readbackMode: plan.usePboAsync ? 'pbo-async' : 'sync-fallback',
    });
  };

  emitProgress('Preparation');

  // Resources to deterministically clean up in finally
  let animationWorker: Worker | null = null;
  const processorWorkers: Worker[] = [];
  let encoderWorker: Worker | null = null;
  let fallbackEncoder: OfflineVideoEncoderSession | null = null;
  let bufferPool: ArrayBufferPool | null = null;
  let pboRing: WebGL2PboReadbackRing | null = null;
  let sceneRT: THREE.WebGLRenderTarget | null = null;
  let outputRT: THREE.WebGLRenderTarget | null = null;
  let postQuadGeo: THREE.PlaneGeometry | null = null;
  let postMat: THREE.ShaderMaterial | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let offlineTerrain: ReturnType<typeof createTerrain> | null = null;
  let offlineRiver: ReturnType<typeof createRiver> | null = null;
  let offlineRoads: ReturnType<typeof createRoads> | null = null;
  let offlineDistricts: ReturnType<typeof createDistricts> | null = null;
  const offlineElements: OfflineMountedElement[] = [];
  let offlineElementsRoot: THREE.Group | null = null;
  let ownedOfflineEnvTex: THREE.Texture | null = null;
  let pipelineError: Error | null = null;

  const waitWithPauseAndCancel = async (): Promise<void> => {
    if (controls.isCancelled()) throw new RenderCancelledError();
    if (pipelineError) throw pipelineError;
    await controls.waitIfPaused();
    if (controls.isCancelled()) throw new RenderCancelledError();
    if (pipelineError) throw pipelineError;
  };

  try {
    const prepStartMs = performance.now();
    await waitWithPauseAndCancel();

    // Pause idle background live viewport renders so GPU/SwiftShader serves export cleanly
    worldScene.setOfflineRenderBusy(true);

    const codecCap = await probeCodecSupport(settings.format, width, height, settings.fps, bitrate);
    if (!codecCap.supported) {
      throw new RenderPhaseError(
        'Preparation',
        codecCap.note || `Format ${settings.format.toUpperCase()} is unsupported at ${width}×${height}.`,
        { jobId: controls.jobId, filename: settings.filename }
      );
    }

    const useEncoderWorker = plan.useEncoderWorker && codecCap.backend === 'webcodecs';
    const encoderMode: RenderJobTelemetry['encoderMode'] = useEncoderWorker
      ? 'worker-webcodecs'
      : codecCap.backend === 'webcodecs'
        ? 'main-webcodecs'
        : 'mediarecorder';

    // Query active elements snapshot & target summary before starting parallel workers
    const allElementSummaries = WorldAPI.listElements();
    const targetSummary = allElementSummaries.find((s) => s.id === settings.targetId && s.active) ?? null;
    if (!targetSummary) {
      throw new RenderPhaseError(
        'Preparation',
        `Target animation "${settings.targetName}" (${settings.targetId}) is no longer active.`,
        { jobId: controls.jobId, elementId: settings.targetId, filename: settings.filename }
      );
    }

    // 1. Launch AnimationEvalWorker immediately so spline LUT & camera poses bake concurrently with Three.js scene setup
    let precomputedPosesPromise: Promise<PrecomputedPoseTable | null> = Promise.resolve(null);
    if (plan.useAnimationWorker) {
      try {
        animationWorker = new Worker(
          new URL('./workers/animationEval.worker.ts', import.meta.url),
          { type: 'module' }
        );
        precomputedPosesPromise = new Promise<PrecomputedPoseTable | null>((resolve) => {
          const w = animationWorker!;
          w.onmessage = (ev) => {
            const msg = ev.data as
              | { type: 'ready'; posesBuffer: ArrayBuffer; stride: number }
              | { type: 'error'; message: string };
            if (msg.type === 'ready') {
              resolve({ poses: new Float64Array(msg.posesBuffer), stride: msg.stride });
            } else {
              resolve(null);
            }
          };
          w.onerror = () => resolve(null);
          w.postMessage({
            type: 'init',
            isCameraDirector: settings.isCameraDirector,
            elements: allElementSummaries,
            targetPlacement: targetSummary.placement,
            targetBoundingRadius: targetSummary.animation.boundingRadius ?? 10,
            directorSpeed: targetSummary.animation.speed ?? 1,
            tourDurationSeconds: targetSummary.animation.durationSeconds ?? 68,
            durationSeconds: settings.durationSeconds,
            startOffsetSeconds: settings.startOffsetSeconds,
            fps: settings.fps,
            totalFrames,
          });
        });
      } catch {
        animationWorker?.terminate();
        animationWorker = null;
        precomputedPosesPromise = Promise.resolve(null);
      }
    }

    // 2. Launch VideoEncoderWorker concurrently while building Three.js scene
    let encoderReadyPromise: Promise<void> = Promise.resolve();
    let encoderFinalizeResolve: ((res: { buffer: ArrayBuffer; byteSize: number; finalizeMs: number }) => void) | null = null;
    let encoderFinalizeReject: ((err: Error) => void) | null = null;

    if (useEncoderWorker) {
      try {
        encoderWorker = new Worker(
          new URL('./workers/videoEncoder.worker.ts', import.meta.url),
          { type: 'module' }
        );
        encoderReadyPromise = new Promise<void>((resolve, reject) => {
          const w = encoderWorker!;
          w.onmessage = (ev) => {
            const msg = ev.data as
              | { type: 'ready' }
              | {
                  type: 'recycle';
                  frameIndex: number;
                  buffer: ArrayBuffer;
                  encodedBytes: number;
                  encodedCount: number;
                  encodeQueueSize: number;
                  encodeMs: number;
                }
              | { type: 'finalized'; buffer: ArrayBuffer; byteSize: number; finalizeMs: number }
              | {
                  type: 'error';
                  phase?: RenderPhase;
                  workerName?: string;
                  frameIndex?: number;
                  timestampSeconds?: number;
                  message: string;
                  stack?: string;
                };

            if (msg.type === 'ready') {
              resolve();
            } else if (msg.type === 'recycle') {
              bufferPool?.release(msg.buffer);
              encodedBytes = msg.encodedBytes;
              encodedCount = msg.encodedCount;
              encoderQueueSize = msg.encodeQueueSize;
              encodeMs += msg.encodeMs;
              inFlightFrames = Math.max(0, inFlightFrames - 1);
              if (encodeStartedAtMs === 0) encodeStartedAtMs = performance.now();
              adaptiveCtrl.recordSample({
                readbackLatencyMs: adaptiveCtrl.getAverageReadbackMs(),
                encodeQueueSize: msg.encodeQueueSize,
                heapUsedRatio: updatePeakHeap(),
              });
            } else if (msg.type === 'finalized') {
              encoderFinalizeResolve?.({
                buffer: msg.buffer,
                byteSize: msg.byteSize,
                finalizeMs: msg.finalizeMs,
              });
            } else if (msg.type === 'error') {
              const err = new RenderPhaseError(msg.phase ?? 'Encoding', msg.message, {
                jobId: controls.jobId,
                workerName: msg.workerName ?? 'VideoEncoderWorker',
                frameIndex: msg.frameIndex ?? activeFrameIndex,
                timestampSeconds: msg.timestampSeconds ?? activeTimestampSeconds,
                elementId: settings.targetId,
                filename: settings.filename,
                stack: msg.stack,
              });
              pipelineError = err;
              reject(err);
              encoderFinalizeReject?.(err);
            }
          };
          w.onerror = (ev) => {
            const err = new RenderPhaseError('Encoding', ev.message || 'VideoEncoderWorker crashed.', {
              jobId: controls.jobId,
              workerName: 'VideoEncoderWorker',
              frameIndex: activeFrameIndex,
              timestampSeconds: activeTimestampSeconds,
              elementId: settings.targetId,
              filename: settings.filename,
            });
            pipelineError = err;
            reject(err);
            encoderFinalizeReject?.(err);
          };
          w.postMessage({
            type: 'init',
            capability: codecCap,
            width,
            height,
            fps: settings.fps,
            bitrate,
          });
        });
      } catch (err) {
        encoderWorker?.terminate();
        encoderWorker = null;
        throw err;
      }
    } else {
      fallbackEncoder = createOfflineVideoEncoder({
        capability: codecCap,
        width,
        height,
        fps: settings.fps,
        bitrate,
      });
    }

    // 3. Build isolated offline Three.js scene
    const liveCfg = worldScene.getWorldConfig();
    const baseCfg = liveCfg.rendering.syncOfflineLightingWithWorld
      ? liveCfg
      : DEFAULT_WORLD_CONFIG;
    const offlineCfg =
      settings.lightingMode === 'live'
        ? baseCfg
        : applyTimeOfDayToConfig(baseCfg, settings.lightingMode === 'night');

    const offlineScene = new THREE.Scene();
    offlineScene.background = new THREE.Color(offlineCfg.environment.skyHorizonColor);
    const fog = new THREE.FogExp2(
      new THREE.Color(offlineCfg.atmosphere.fogColor).getHex(),
      offlineCfg.atmosphere.fogDensity
    );
    offlineScene.fog = offlineCfg.atmosphere.fogEnabled ? fog : null;

    if (settings.lightingMode === 'live' && liveCfg.rendering.syncOfflineLightingWithWorld) {
      offlineScene.environment = worldScene.getEnvironmentTexture();
    } else {
      ownedOfflineEnvTex = createOutdoorSkyEnvironment(renderer, offlineCfg.environment);
      offlineScene.environment = ownedOfflineEnvTex;
    }
    offlineScene.environmentIntensity = offlineCfg.environment.envIntensity;

    const offlineCamera = new THREE.PerspectiveCamera(46, width / height, 1.0, 5200);

    const gIntensity = offlineCfg.lighting.globalIntensity;
    const hemiLight = new THREE.HemisphereLight(
      offlineCfg.lighting.ambientSkyColor,
      offlineCfg.lighting.ambientGroundColor,
      offlineCfg.lighting.ambientIntensity * gIntensity
    );
    offlineScene.add(hemiLight);

    const sunPos = computeSunPositionFromAngles(
      offlineCfg.lighting.sunAzimuthDeg,
      offlineCfg.lighting.sunElevationDeg,
      1255
    );
    sunLight = new THREE.DirectionalLight(
      offlineCfg.lighting.sunColor,
      offlineCfg.lighting.sunIntensity * gIntensity
    );
    sunLight.position.set(sunPos.x, sunPos.y, sunPos.z);

    const offlineShadows =
      settings.shadowsOverride === 'on'
        ? offlineCfg.lighting.shadowsEnabled
        : settings.shadowsOverride === 'off'
          ? false
          : profile.shadowsEnabled && offlineCfg.lighting.shadowsEnabled;

    sunLight.castShadow = offlineShadows;
    if (profile.shadowMapSize > 0 && offlineShadows) {
      const safeShadowSize = Math.min(profile.shadowMapSize, sysCaps.maxTextureSize);
      sunLight.shadow.mapSize.set(safeShadowSize, safeShadowSize);
    }
    sunLight.shadow.camera.near = 60;
    sunLight.shadow.camera.far = 2800;
    const d = offlineCfg.lighting.shadowRange;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = offlineCfg.lighting.shadowBias;
    sunLight.shadow.normalBias = 0.05;
    offlineScene.add(sunLight);

    const bal = offlineCfg.lighting.regionalBalance;
    const fillLight = new THREE.DirectionalLight(
      offlineCfg.lighting.fillColor,
      offlineCfg.lighting.fillIntensity * gIntensity * (1 + Math.abs(bal) * 0.25)
    );
    fillLight.position.set(
      -sunPos.x * 0.72,
      Math.max(280, sunPos.y * 0.45),
      -sunPos.z * 0.72 + bal * 520
    );
    offlineScene.add(fillLight);

    const aniso = Math.min(profile.anisotropy, renderer.capabilities.getMaxAnisotropy());
    offlineTerrain = createTerrain(aniso);
    offlineTerrain.applyConfig({
      grassBaseColor: offlineCfg.terrain.grassBaseColor,
      hillTintColor: offlineCfg.terrain.hillTintColor,
      bankTintColor: offlineCfg.terrain.bankTintColor,
      terrainRoughness: offlineCfg.terrain.terrainRoughness,
    });
    offlineRiver = createRiver(aniso);
    offlineRiver.applyConfig({
      waterColor: offlineCfg.atmosphere.waterColor,
      waterOpacity: offlineCfg.atmosphere.waterOpacity,
      waterRoughness: offlineCfg.atmosphere.waterRoughness,
    });
    offlineRoads = createRoads(aniso);
    offlineRoads.applyAppearance(
      offlineCfg.terrain.roadAsphaltShade,
      offlineCfg.terrain.grassBaseColor
    );
    offlineDistricts = createDistricts(aniso);
    offlineDistricts.applyNatureConfig({
      foliageColor: offlineCfg.terrain.foliageColor,
      treeDensity: offlineCfg.terrain.treeDensity,
      treeScale: offlineCfg.terrain.treeScale,
    });

    offlineScene.add(
      offlineTerrain.group,
      offlineRiver.group,
      offlineRoads.group,
      offlineDistricts.group
    );

    offlineElementsRoot = new THREE.Group();
    offlineElementsRoot.name = 'offline-mounted-elements';
    offlineScene.add(offlineElementsRoot);

    let directorPose: CameraPose = {
      position: { x: -240, y: 205, z: 420 },
      target: { x: 0, y: 6, z: 25 },
      fov: 46,
    };
    let directorOwner: string | null = null;

    const offlineCameraBridge: ElementCameraBridge = {
      acquire: (ownerId) => {
        directorOwner = ownerId;
        return true;
      },
      release: (ownerId) => {
        if (directorOwner === ownerId) directorOwner = null;
      },
      setPose: (ownerId, pose) => {
        if (directorOwner !== ownerId && directorOwner !== null) return false;
        directorPose = {
          position: { ...pose.position },
          target: { ...pose.target },
          fov: pose.fov ?? 46,
        };
        return true;
      },
      getPose: () => ({
        position: { ...directorPose.position },
        target: { ...directorPose.target },
        fov: directorPose.fov,
      }),
      isOwner: (ownerId) => directorOwner === ownerId,
    };

    const manifests = WorldAPI.listManifests();
    for (const manifest of manifests) {
      const statusRes = WorldAPI.getElementStatus(manifest.id);
      if (!statusRes.ok || !statusRes.data || !statusRes.data.active) continue;
      const summary = statusRes.data;
      const isTargetDirector =
        manifest.id === settings.targetId && Boolean(summary.interaction?.isCameraDirector);

      const inst = manifest.implementation(manifest);
      const ctx: ElementContext = {
        id: manifest.id,
        type: manifest.type,
        name: manifest.name,
        variant: summary.variant,
        placement: summary.placement,
        settings: summary.settings,
        metadata: summary.metadata,
        animation: summary.animation,
        getGroundHeight: (x, z) => Core.geography.getGroundHeightAt(x, z),
        camera: isTargetDirector ? offlineCameraBridge : undefined,
        setAnimationActive: () => {},
        reportError: (reason) => {
          console.warn(`[OfflineRender] Element ${manifest.id}: ${reason}`);
        },
      };

      const renderable = inst.build(ctx);
      if (!(renderable instanceof THREE.Object3D)) {
        inst.dispose();
        continue;
      }

      const wrapper = new THREE.Group();
      wrapper.name = `offline-${manifest.id}`;
      wrapper.position.set(
        summary.placement.position.x,
        summary.placement.position.y,
        summary.placement.position.z
      );
      wrapper.rotation.y = summary.placement.rotationY;
      wrapper.add(renderable);
      offlineElementsRoot.add(wrapper);
      inst.mount?.(ctx);

      const isAnimated = Boolean(summary.animation?.hasAnimation) || isTargetDirector;
      offlineElements.push({
        manifest,
        summary,
        instance: inst,
        wrapper,
        isAnimated,
        isDirector: isTargetDirector,
        legacyStepTime: 0,
      });
    }

    // Freeze static world matrices so Three.js skips redundant matrix recalculations per frame
    offlineScene.updateMatrixWorld(true);
    freezeObjectMatrices(offlineTerrain.group);
    freezeObjectMatrices(offlineRoads.group);
    freezeObjectMatrices(offlineDistricts.group);
    for (const el of offlineElements) {
      if (!el.isAnimated) {
        freezeObjectMatrices(el.wrapper);
      }
    }

    // 4. Configure Offscreen RenderTargets, BufferPool, PBO Ring, and FrameProcessorWorkers
    const requestedSamples =
      settings.antialiasOverride === 'off'
        ? 0
        : settings.antialiasOverride === 'on'
          ? Math.max(2, profile.msaaSamples)
          : profile.msaaSamples;
    const effectiveSamples = Math.min(requestedSamples, sysCaps.maxSamples);

    const useUnsignedSceneRT = plan.singlePassUnsignedTarget && effectiveSamples === 0;
    sceneRT = new THREE.WebGLRenderTarget(width, height, {
      type: useUnsignedSceneRT ? THREE.UnsignedByteType : THREE.HalfFloatType,
      samples: effectiveSamples,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    outputRT = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    postQuadGeo = new THREE.PlaneGeometry(2, 2);
    postMat = createPostBlitMaterial(sceneRT.texture, offlineCfg.rendering.toneMappingExposure);
    const postScene = new THREE.Scene();
    const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    postScene.add(new THREE.Mesh(postQuadGeo, postMat));

    const frameByteLength = width * height * 4;
    bufferPool = new ArrayBufferPool(frameByteLength, plan.bufferPoolSize, Math.min(3, plan.bufferPoolSize));

    const gl = renderer.getContext();
    if (plan.usePboAsync && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      pboRing = new WebGL2PboReadbackRing(gl, width, height, plan.pboRingSize, bufferPool);
    }

    // Spawn FrameProcessorWorkers + monotonic FrameOrderingGate
    const dispatchToEncoder = (frameIndex: number, timestampSeconds: number, buffer: ArrayBuffer): void => {
      if (controls.isCancelled() || pipelineError) {
        bufferPool?.release(buffer);
        return;
      }

      if (encoderWorker) {
        encoderWorker.postMessage(
          {
            type: 'encode',
            frameIndex,
            timestampSeconds,
            buffer,
          },
          [buffer]
        );
      } else if (fallbackEncoder) {
        const view = new Uint8Array(buffer, 0, frameByteLength);
        const encStart = performance.now();
        void fallbackEncoder
          .encodeFrame(view, frameIndex)
          .then(() => {
            encodeMs += performance.now() - encStart;
            encodedCount += 1;
            encodedBytes = fallbackEncoder?.getEncodedBytes() ?? encodedBytes;
            inFlightFrames = Math.max(0, inFlightFrames - 1);
            bufferPool?.release(buffer);
          })
          .catch((err) => {
            bufferPool?.release(buffer);
            pipelineError = new RenderPhaseError(
              'Encoding',
              err instanceof Error ? err.message : String(err),
              {
                jobId: controls.jobId,
                frameIndex,
                timestampSeconds,
                elementId: settings.targetId,
                filename: settings.filename,
              }
            );
          });
      }
    };

    const orderingGate = new FrameOrderingGate<{ timestampSeconds: number; buffer: ArrayBuffer }>(
      (orderedIdx, payload) => {
        processedCount += 1;
        dispatchToEncoder(orderedIdx, payload.timestampSeconds, payload.buffer);
      }
    );

    if (plan.processorWorkerCount > 0) {
      for (let i = 0; i < plan.processorWorkerCount; i++) {
        const workerName = `FrameProcessorWorker-${i + 1}`;
        const pw = new Worker(
          new URL('./workers/frameProcessor.worker.ts', import.meta.url),
          { type: 'module' }
        );
        pw.onmessage = (ev) => {
          const msg = ev.data as
            | {
                type: 'processed';
                frameIndex: number;
                timestampSeconds: number;
                processingMs: number;
                buffer: ArrayBuffer;
              }
            | {
                type: 'error';
                workerName?: string;
                frameIndex?: number;
                timestampSeconds?: number;
                message: string;
                stack?: string;
              };

          if (msg.type === 'processed') {
            processingMs += msg.processingMs;
            if (controls.isCancelled() || pipelineError) {
              bufferPool?.release(msg.buffer);
              return;
            }
            orderingGate.push(msg.frameIndex, {
              timestampSeconds: msg.timestampSeconds,
              buffer: msg.buffer,
            });
          } else if (msg.type === 'error') {
            pipelineError = new RenderPhaseError('Frame Processing', msg.message, {
              jobId: controls.jobId,
              workerName: msg.workerName ?? workerName,
              frameIndex: msg.frameIndex ?? activeFrameIndex,
              timestampSeconds: msg.timestampSeconds ?? activeTimestampSeconds,
              elementId: settings.targetId,
              filename: settings.filename,
              stack: msg.stack,
            });
          }
        };
        pw.onerror = (ev) => {
          pipelineError = new RenderPhaseError(
            'Frame Processing',
            ev.message || `${workerName} crashed.`,
            {
              jobId: controls.jobId,
              workerName,
              frameIndex: activeFrameIndex,
              timestampSeconds: activeTimestampSeconds,
              elementId: settings.targetId,
              filename: settings.filename,
            }
          );
        };
        processorWorkers.push(pw);
      }
    }

    const submitCompletedReadback = (completed: PboCompletedFrame): void => {
      readbackMs += completed.readbackLatencyMs;
      adaptiveCtrl.recordSample({
        readbackLatencyMs: completed.readbackLatencyMs,
        encodeQueueSize: encoderQueueSize,
        heapUsedRatio: updatePeakHeap(),
      });

      if (processorWorkers.length > 0) {
        const pw = processorWorkers[completed.frameIndex % processorWorkers.length];
        pw.postMessage(
          {
            type: 'process',
            frameIndex: completed.frameIndex,
            timestampSeconds: completed.timestampSeconds,
            width,
            height,
            flipY: false, // postScene already flipped Y on GPU
            buffer: completed.buffer,
          },
          [completed.buffer]
        );
      } else {
        orderingGate.push(completed.frameIndex, {
          timestampSeconds: completed.timestampSeconds,
          buffer: completed.buffer,
        });
      }
    };

    // Wait for concurrent preparation workers
    const [poseTable] = await Promise.all([precomputedPosesPromise, encoderReadyPromise]);
    animationWorker?.terminate();
    animationWorker = null;

    if (!sysCaps.isSoftwareGl) {
      renderer.compile(offlineScene, offlineCamera);
    }

    prepMs = performance.now() - prepStartMs;

    // Pre-evaluate static env-only elements once on frame 0
    const initialEnv = createEnvironmentForTime(
      settings.lightingMode,
      offlineCfg.lighting.nightEmissiveFactor
    );
    let lastStaticNightFactor = -1;

    // 5. Pipelined Frame Loop: Animation Eval -> GPU Render -> Non-Blocking PBO Readback -> Workers -> Encoder
    const dynamicElements = offlineElements.filter((e) => e.isAnimated);
    const staticElements = offlineElements.filter((e) => !e.isAnimated);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      await waitWithPauseAndCancel();

      // Backpressure wait if workers/encoder queue are saturated
      while (adaptiveCtrl.shouldThrottleSubmission(inFlightFrames, encoderQueueSize)) {
        await yieldToEventLoop();
        await waitWithPauseAndCancel();
      }

      activeFrameIndex = frameIdx;
      const t = getFrameTimestampSeconds(frameIdx, settings.fps, settings.startOffsetSeconds);
      activeTimestampSeconds = t;

      // A. Animation Evaluation
      currentPhase = 'Animation Evaluation';
      const evalStart = performance.now();
      const env =
        settings.lightingMode === 'live'
          ? initialEnv
          : createEnvironmentForTime(settings.lightingMode, offlineCfg.lighting.nightEmissiveFactor);

      offlineRiver.update(t, env.nightFactor);
      if (Math.abs(env.nightFactor - lastStaticNightFactor) > 1e-4) {
        lastStaticNightFactor = env.nightFactor;
        offlineRoads.updateNight(env.nightFactor);
        for (const el of staticElements) {
          evaluateElementDeterministic(el, t, env);
        }
      }
      offlineDistricts.update(t, env.nightFactor);

      for (const el of dynamicElements) {
        // When AnimationEvalWorker precomputed camera director poses, avoid redundant spline bake
        if (el.isDirector && poseTable) {
          continue;
        }
        evaluateElementDeterministic(el, t, env);
      }

      if (poseTable) {
        const base = frameIdx * poseTable.stride;
        offlineCamera.position.set(
          poseTable.poses[base],
          poseTable.poses[base + 1],
          poseTable.poses[base + 2]
        );
        offlineCamera.lookAt(
          poseTable.poses[base + 3],
          poseTable.poses[base + 4],
          poseTable.poses[base + 5]
        );
        const fov = poseTable.poses[base + 6];
        if (fov > 0 && Math.abs(offlineCamera.fov - fov) > 0.01) {
          offlineCamera.fov = fov;
          offlineCamera.updateProjectionMatrix();
        }
      } else {
        const activePose: CameraPose = settings.isCameraDirector
          ? directorPose
          : computeElementShowcaseCamera(
              targetSummary.placement,
              t - settings.startOffsetSeconds,
              settings.durationSeconds,
              targetSummary.animation.boundingRadius ?? 10
            );
        offlineCamera.position.set(activePose.position.x, activePose.position.y, activePose.position.z);
        offlineCamera.lookAt(activePose.target.x, activePose.target.y, activePose.target.z);
        if (activePose.fov && Math.abs(offlineCamera.fov - activePose.fov) > 0.01) {
          offlineCamera.fov = activePose.fov;
          offlineCamera.updateProjectionMatrix();
        }
      }
      offlineCamera.updateMatrixWorld();
      evalMs += performance.now() - evalStart;

      // B. Offscreen Render + Async PBO Readback Submission
      currentPhase = 'Frame Rendering';
      const renderStart = performance.now();
      const prevTarget = renderer.getRenderTarget();
      const prevPixelRatio = renderer.getPixelRatio();
      const prevShadowsEnabled = renderer.shadowMap.enabled;
      const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      const prevExposure = renderer.toneMappingExposure;

      let completedFrame: PboCompletedFrame | null = null;
      let syncFallbackBuffer: ArrayBuffer | null = null;

      try {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = offlineShadows;
        renderer.shadowMap.autoUpdate = true;
        renderer.toneMappingExposure = offlineCfg.rendering.toneMappingExposure;

        renderer.setRenderTarget(sceneRT);
        renderer.clear();
        renderer.render(offlineScene, offlineCamera);

        renderer.setRenderTarget(outputRT);
        renderer.render(postScene, postCamera);
        renderMs += performance.now() - renderStart;
        renderedCount += 1;
        inFlightFrames += 1;

        currentPhase = 'Frame Processing';
        if (pboRing) {
          // Non-blocking PBO DMA enqueue; collects earlier frame if ring wrapped
          completedFrame = await pboRing.enqueueReadback(
            frameIdx,
            t,
            controls.isCancelled,
            () => {
              renderer.setRenderTarget(outputRT);
            }
          );
        } else {
          const rbStart = performance.now();
          let buf = bufferPool.tryAcquire();
          while (!buf) {
            await yieldToEventLoop();
            await waitWithPauseAndCancel();
            buf = bufferPool.tryAcquire();
          }
          const view = new Uint8Array(buf, 0, frameByteLength);
          renderer.readRenderTargetPixels(outputRT, 0, 0, width, height, view);
          syncFallbackBuffer = buf;
          completedFrame = {
            frameIndex: frameIdx,
            timestampSeconds: t,
            buffer: syncFallbackBuffer,
            readbackLatencyMs: performance.now() - rbStart,
          };
        }
      } finally {
        renderer.setRenderTarget(prevTarget);
        renderer.setPixelRatio(prevPixelRatio);
        renderer.shadowMap.enabled = prevShadowsEnabled;
        renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
        renderer.toneMappingExposure = prevExposure;
      }

      if (completedFrame) {
        submitCompletedReadback(completedFrame);
      }

      emitProgress(encodedCount > 0 ? 'Encoding' : 'Frame Rendering');

      // Micro-yield so UI & Pause/Cancel events dispatch immediately without stalling
      await yieldToEventLoop();
    }

    // 6. Drain remaining PBO ring slots in strict frame order
    if (pboRing) {
      currentPhase = 'Frame Processing';
      const remaining = await pboRing.drainAll(controls.isCancelled);
      for (const frame of remaining) {
        await waitWithPauseAndCancel();
        submitCompletedReadback(frame);
        emitProgress('Frame Processing');
      }
    }

    // Wait for all ProcessorWorkers + OrderingGate + Encoder submissions to flush
    currentPhase = 'Encoding';
    while (encodedCount < totalFrames) {
      await waitWithPauseAndCancel();
      emitProgress('Encoding');
      await yieldToEventLoop();
    }

    // 7. Finalization & Container Muxing
    currentPhase = 'Finalization';
    emitProgress('Finalization');

    let blob: Blob;
    let byteSize: number;

    if (encoderWorker) {
      const fin = await new Promise<{ buffer: ArrayBuffer; byteSize: number; finalizeMs: number }>(
        (resolve, reject) => {
          encoderFinalizeResolve = resolve;
          encoderFinalizeReject = reject;
          encoderWorker!.postMessage({ type: 'finalize' });
        }
      );
      finalizeMs = fin.finalizeMs;
      byteSize = fin.byteSize;
      blob = new Blob([fin.buffer], { type: codecCap.mimeType });
    } else if (fallbackEncoder) {
      const finStart = performance.now();
      const fin = await fallbackEncoder.finalize();
      finalizeMs = performance.now() - finStart;
      blob = fin.blob;
      byteSize = fin.byteSize;
    } else {
      throw new RenderPhaseError('Finalization', 'No active encoder session at finalization.', {
        jobId: controls.jobId,
        filename: settings.filename,
      });
    }

    updatePeakHeap();
    const totalMs = performance.now() - startWallMs;
    const blobUrl = URL.createObjectURL(blob);
    const filename = sanitizeFilename(settings.filename, settings.format);

    const telemetry: RenderJobTelemetry = {
      prepMs: Math.round(prepMs),
      evalMs: Math.round(evalMs),
      renderMs: Math.round(renderMs),
      readbackMs: Math.round(readbackMs),
      processingMs: Math.round(processingMs),
      encodeMs: Math.round(encodeMs),
      finalizeMs: Math.round(finalizeMs),
      totalMs: Math.round(totalMs),
      avgFrameMs: +(totalMs / Math.max(1, totalFrames)).toFixed(2),
      effectiveFps: +(totalFrames / Math.max(0.001, totalMs / 1000)).toFixed(2),
      peakHeapMB: peakHeapBytes > 0 ? +(peakHeapBytes / (1024 * 1024)).toFixed(2) : null,
      readbackMode: pboRing ? 'pbo-async' : 'sync-fallback',
      encoderMode,
      workerCount: activeWorkerCount,
      pipelineDepth: plan.pboRingSize,
      performanceMode: perfMode,
      singlePass: useUnsignedSceneRT,
    };

    return {
      blobUrl,
      mimeType: codecCap.mimeType,
      filename,
      format: settings.format,
      codec: codecCap.codecString,
      width,
      height,
      fps: settings.fps,
      totalFrames,
      durationSeconds: totalFrames / settings.fps,
      byteSize,
      createdAt: new Date().toISOString(),
      telemetry,
    };
  } catch (err) {
    if (encoderWorker) {
      try {
        encoderWorker.postMessage({ type: 'abort' });
      } catch {
        // Ignore worker abort errors
      }
    }
    fallbackEncoder?.abort();

    if (err instanceof RenderCancelledError || err instanceof RenderPhaseError) {
      throw err;
    }
    throw new RenderPhaseError(
      currentPhase,
      err instanceof Error ? err.message : String(err),
      {
        jobId: controls.jobId,
        frameIndex: activeFrameIndex,
        timestampSeconds: activeTimestampSeconds,
        elementId: settings.targetId,
        filename: settings.filename,
        stack: err instanceof Error ? err.stack : undefined,
      }
    );
  } finally {
    worldScene.setOfflineRenderBusy(false);

    try {
      animationWorker?.terminate();
    } catch {
      // Ignore worker termination error
    }
    for (const pw of processorWorkers) {
      try {
        pw.postMessage({ type: 'dispose' });
        pw.terminate();
      } catch {
        // Ignore worker termination error
      }
    }
    processorWorkers.length = 0;
    try {
      encoderWorker?.terminate();
    } catch {
      // Ignore worker termination error
    }

    pboRing?.dispose();
    bufferPool?.dispose();

    for (const el of offlineElements) {
      try {
        el.instance.dispose();
        el.wrapper.clear();
      } catch {
        // Guard cleanup
      }
    }
    offlineElements.length = 0;
    offlineElementsRoot?.clear();
    offlineTerrain?.dispose();
    offlineRiver?.dispose();
    offlineRoads?.dispose();
    offlineDistricts?.dispose();
    ownedOfflineEnvTex?.dispose();
    sunLight?.shadow.map?.dispose();
    sceneRT?.dispose();
    outputRT?.dispose();
    postQuadGeo?.dispose();
    postMat?.dispose();
  }
}
