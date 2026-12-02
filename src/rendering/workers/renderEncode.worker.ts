import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementSummary,
  EnvironmentUpdateState,
  WorldPosition,
} from '../../api/APIContract';
import {
  discoverViteElementModules,
  processDiscoveredModules,
} from '../../assist/ElementDiscovery';
import { WorldConfig } from '../../config/WorldConfigTypes';
import { Core } from '../../kernel/Core';
import { createDistricts } from '../../world/Districts';
import { createRiver } from '../../world/River';
import { createRoads } from '../../world/Roads';
import { createTerrain } from '../../world/Terrain';
import {
  computeSunPositionFromAngles,
  createOutdoorSkyEnvironment,
} from '../../world/WorldScene';
import {
  applyElementTextureAnisotropy,
  createSoftShadowTexture,
} from '../../elements/shared/materialUtils';
import {
  computeElementShowcaseCamera,
  computeGroupShowcaseCamera,
  createEnvironmentForTime,
  getFrameDurationMicroseconds,
  getFramePtsMicroseconds,
  getFrameTimestampSeconds,
} from '../RenderTimeline';
import { CodecCapabilityResult, LightingMode } from '../RenderTypes';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<RenderEncodeWorkerRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerScope;

export interface RenderEncodeInitMessage {
  type: 'init';
  workerIndex: number;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  shadowsEnabled: boolean;
  msaaEnabled: boolean;
  shadowMapSize: number;
  anisotropy: number;
  shadowRefreshInterval: number;
  offlineCfg: WorldConfig;
  codecCap: CodecCapabilityResult;
  elementsSnapshot: ElementSummary[];
  targetSummary: ElementSummary;
  poseTableBuffer: ArrayBuffer | null;
  poseStride: number;
  targetId: string;
  targetKind?: 'element' | 'group';
  targetGroupId?: string;
  groupCentroid?: WorldPosition;
  groupBoundingRadius?: number;
  isCameraDirector: boolean;
  durationSeconds: number;
  startOffsetSeconds: number;
  lightingMode: LightingMode;
  gopKeyframeInterval: number;
  encoderQueueLimit: number;
  isMobile?: boolean;
  isSoftwareGl?: boolean;
  manifestExtrasById?: Record<string, Record<string, unknown>>;
}

export interface RenderEncodeGopMessage {
  type: 'renderGop';
  taskId: number;
  startFrame: number;
  endFrame: number;
}

export type RenderEncodeWorkerRequest =
  | RenderEncodeInitMessage
  | RenderEncodeGopMessage
  | { type: 'abort' }
  | { type: 'dispose' };

export interface SerializedEncodedChunk {
  frameType: 'key' | 'delta';
  timestamp: number;
  duration: number;
  data: ArrayBuffer;
  decoderConfig?: EncodedVideoChunkMetadata['decoderConfig'];
}

interface WorkerMountedElement {
  summary: ElementSummary;
  instance: ElementInstance;
  wrapper: THREE.Group;
  isAnimated: boolean;
  isDirector: boolean;
  isInactiveDirector: boolean;
  legacyStepTime: number;
}

function freezeObjectMatrices(root: THREE.Object3D): void {
  root.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });
}

function evaluateElementDeterministic(
  el: WorkerMountedElement,
  t: number,
  env: EnvironmentUpdateState
): void {
  if (typeof el.instance.evaluateAt === 'function') {
    el.instance.evaluateAt(t, env);
  } else if (typeof el.instance.update === 'function') {
    if (el.legacyStepTime > t) {
      el.legacyStepTime = -1;
    }
    if (el.legacyStepTime < 0) {
      el.legacyStepTime = 0;
      el.instance.update(0, 0, env);
    }
    const fixedDt = 1 / 60;
    while (el.legacyStepTime + fixedDt <= t + 1e-6) {
      el.legacyStepTime += fixedDt;
      el.instance.update(fixedDt, el.legacyStepTime, env);
    }
  }
}

function cloneDecoderConfig(
  cfg: EncodedVideoChunkMetadata['decoderConfig']
): EncodedVideoChunkMetadata['decoderConfig'] | undefined {
  if (!cfg) return undefined;
  let description: Uint8Array | undefined;
  if (cfg.description) {
    if (cfg.description instanceof ArrayBuffer) {
      description = new Uint8Array(cfg.description.slice(0));
    } else if (ArrayBuffer.isView(cfg.description)) {
      const view = cfg.description;
      description = new Uint8Array(
        view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)
      );
    }
  }
  return {
    ...cfg,
    ...(description ? { description } : {}),
  };
}

async function waitForEncoderDrain(
  enc: VideoEncoder,
  limit: number,
  shouldStop: () => boolean
): Promise<void> {
  if (enc.encodeQueueSize < limit || shouldStop()) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      try {
        enc.removeEventListener('dequeue', onDequeue);
      } catch {
        // Ignore listener removal errors in older workers
      }
      resolve();
    };
    const onDequeue = () => {
      if (enc.encodeQueueSize < limit || shouldStop()) {
        finish();
      }
    };
    try {
      enc.addEventListener('dequeue', onDequeue);
    } catch {
      // Fallback relies on bounded timeout
    }
    timer = setTimeout(finish, 10);
  });
}

let workerIndex = 0;
let aborted = false;
let contextLost = false;
let offscreenCanvas: OffscreenCanvas | null = null;
let onContextLostHandler: ((ev: Event) => void) | null = null;
let renderer: THREE.WebGLRenderer | null = null;
let offlineScene: THREE.Scene | null = null;
let offlineCamera: THREE.PerspectiveCamera | null = null;
let envTexture: THREE.Texture | null = null;
let sunLight: THREE.DirectionalLight | null = null;
let offlineTerrain: ReturnType<typeof createTerrain> | null = null;
let offlineRiver: ReturnType<typeof createRiver> | null = null;
let offlineRoads: ReturnType<typeof createRoads> | null = null;
let offlineDistricts: ReturnType<typeof createDistricts> | null = null;
let offlineElementsRoot: THREE.Group | null = null;
let contactShadowGeo: THREE.PlaneGeometry | null = null;
let contactShadowTex: THREE.Texture | null = null;
let contactShadowMat: THREE.MeshBasicMaterial | null = null;
const mountedElements: WorkerMountedElement[] = [];
let dynamicElements: WorkerMountedElement[] = [];
let staticElements: WorkerMountedElement[] = [];
let hasDynamicNonDirector = false;

let encoder: VideoEncoder | null = null;
let encoderError: Error | null = null;
let activeGopChunks: SerializedEncodedChunk[] = [];
let activeFrameDurationUs = 33333;

let configSnapshot: {
  width: number;
  height: number;
  fps: number;
  shadowsEnabled: boolean;
  shadowRefreshInterval: number;
  offlineCfg: WorldConfig;
  targetSummary: ElementSummary;
  poseTable: Float64Array | null;
  poseStride: number;
  targetKind: 'element' | 'group';
  targetGroupId?: string;
  groupCentroid?: WorldPosition;
  groupBoundingRadius?: number;
  isCameraDirector: boolean;
  durationSeconds: number;
  startOffsetSeconds: number;
  lightingMode: LightingMode;
  gopKeyframeInterval: number;
  encoderQueueLimit: number;
} | null = null;

let hasRenderedFirstFrame = false;
let lastStaticNightFactor = -1;

function disposeWorkerResources(): void {
  aborted = true;
  if (offscreenCanvas && onContextLostHandler) {
    try {
      offscreenCanvas.removeEventListener('webglcontextlost', onContextLostHandler);
    } catch {
      // Ignore cleanup error
    }
  }
  onContextLostHandler = null;

  try {
    if (encoder && encoder.state !== 'closed') {
      encoder.close();
    }
  } catch {
    // Ignore already closed encoder
  }
  encoder = null;

  for (const el of mountedElements) {
    try {
      el.instance.dispose();
      el.wrapper.clear();
    } catch {
      // Guard element cleanup
    }
  }
  mountedElements.length = 0;
  dynamicElements = [];
  staticElements = [];
  offlineElementsRoot?.clear();
  offlineElementsRoot = null;

  contactShadowGeo?.dispose();
  contactShadowTex?.dispose();
  contactShadowMat?.dispose();
  contactShadowGeo = null;
  contactShadowTex = null;
  contactShadowMat = null;

  offlineTerrain?.dispose();
  offlineRiver?.dispose();
  offlineRoads?.dispose();
  offlineDistricts?.dispose();
  offlineTerrain = null;
  offlineRiver = null;
  offlineRoads = null;
  offlineDistricts = null;

  envTexture?.dispose();
  envTexture = null;
  sunLight?.shadow.map?.dispose();
  sunLight = null;
  offlineScene?.clear();
  offlineScene = null;
  offlineCamera = null;

  if (renderer) {
    try {
      const gl = renderer.getContext();
      renderer.dispose();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Guard WebGL context release
    }
    renderer = null;
  }
  offscreenCanvas = null;
  configSnapshot = null;
}

workerSelf.onmessage = async (ev: MessageEvent<RenderEncodeWorkerRequest>) => {
  const msg = ev.data;

  if (msg.type === 'abort') {
    aborted = true;
    return;
  }

  if (msg.type === 'dispose') {
    disposeWorkerResources();
    return;
  }

  if (msg.type === 'init') {
    workerIndex = msg.workerIndex;
    aborted = false;
    contextLost = false;
    encoderError = null;
    hasRenderedFirstFrame = false;
    lastStaticNightFactor = -1;
    activeFrameDurationUs = getFrameDurationMicroseconds(msg.fps);

    try {
      const poseTable = msg.poseTableBuffer ? new Float64Array(msg.poseTableBuffer) : null;
      configSnapshot = {
        width: msg.width,
        height: msg.height,
        fps: msg.fps,
        shadowsEnabled: msg.shadowsEnabled,
        shadowRefreshInterval: msg.shadowRefreshInterval,
        offlineCfg: msg.offlineCfg,
        targetSummary: msg.targetSummary,
        poseTable,
        poseStride: msg.poseStride,
        targetKind: msg.targetKind ?? 'element',
        targetGroupId: msg.targetGroupId,
        groupCentroid: msg.groupCentroid,
        groupBoundingRadius: msg.groupBoundingRadius,
        isCameraDirector: msg.isCameraDirector,
        durationSeconds: msg.durationSeconds,
        startOffsetSeconds: msg.startOffsetSeconds,
        lightingMode: msg.lightingMode,
        gopKeyframeInterval: Math.max(1, msg.gopKeyframeInterval),
        encoderQueueLimit: Math.max(1, msg.encoderQueueLimit || 2),
      };

      offscreenCanvas = new OffscreenCanvas(msg.width, msg.height);
      onContextLostHandler = (ev: Event) => {
        ev.preventDefault();
        contextLost = true;
        aborted = true;
      };
      offscreenCanvas.addEventListener('webglcontextlost', onContextLostHandler);

      renderer = new THREE.WebGLRenderer({
        canvas: offscreenCanvas as unknown as HTMLCanvasElement,
        alpha: false,
        antialias: msg.msaaEnabled,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      renderer.setPixelRatio(1);
      renderer.setSize(msg.width, msg.height, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = msg.offlineCfg.rendering.toneMappingExposure;
      renderer.shadowMap.enabled = msg.shadowsEnabled;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.shadowMap.autoUpdate = false;

      const maxTex = renderer.capabilities.maxTextureSize || 4096;
      const offlineCfg = msg.offlineCfg;

      offlineScene = new THREE.Scene();
      offlineScene.background = new THREE.Color(offlineCfg.environment.skyHorizonColor);
      const fog = new THREE.FogExp2(
        new THREE.Color(offlineCfg.atmosphere.fogColor).getHex(),
        offlineCfg.atmosphere.fogDensity
      );
      offlineScene.fog = offlineCfg.atmosphere.fogEnabled ? fog : null;

      envTexture = createOutdoorSkyEnvironment(renderer, offlineCfg.environment);
      offlineScene.environment = envTexture;
      offlineScene.environmentIntensity = offlineCfg.environment.envIntensity;

      offlineCamera = new THREE.PerspectiveCamera(46, msg.width / msg.height, 1.0, 5200);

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
      sunLight.castShadow = msg.shadowsEnabled;
      if (msg.shadowsEnabled && msg.shadowMapSize > 0) {
        const safeShadowSize = Math.min(msg.shadowMapSize, maxTex);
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

      const aniso = Math.min(msg.anisotropy, renderer.capabilities.getMaxAnisotropy());
      offlineTerrain = createTerrain(aniso);
      offlineTerrain.applyConfig({
        grassBaseColor: offlineCfg.terrain.grassBaseColor,
        hillTintColor: offlineCfg.terrain.hillTintColor,
        bankTintColor: offlineCfg.terrain.bankTintColor,
        terrainRoughness: offlineCfg.terrain.terrainRoughness,
      });
      offlineRiver = createRiver(aniso, {
        lightweightWater: Boolean(msg.isMobile),
      });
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
      offlineDistricts = createDistricts(aniso, {
        castTreeShadows: !msg.isMobile && msg.shadowsEnabled,
      });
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
      offlineElementsRoot.name = 'worker-mounted-elements';
      offlineScene.add(offlineElementsRoot);

      contactShadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
      contactShadowGeo.rotateX(-Math.PI / 2);
      contactShadowTex = createSoftShadowTexture();
      contactShadowMat = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });

      // Instantiate discovered elements using shared catalog
      const isGroupMode = msg.targetKind === 'group' && Boolean(msg.targetGroupId);
      const discovery = processDiscoveredModules(discoverViteElementModules());
      for (const summary of msg.elementsSnapshot) {
        if (!summary.active) continue;
        const descriptor = discovery.catalog[summary.type];
        if (!descriptor) {
          throw new Error(`Element type "${summary.type}" is not in worker catalog.`);
        }

        const isTargetDirector =
          !isGroupMode &&
          summary.id === msg.targetId &&
          Boolean(summary.interaction?.isCameraDirector);

        const inferredRole =
          descriptor.role ??
          (summary.placement.slotId.startsWith('bridge-')
            ? 'bridge'
            : summary.placement.slotId.startsWith('checkpoint-')
              ? 'checkpoint'
              : 'urban');

        const manifestExtras = msg.manifestExtrasById?.[summary.id] ?? {};
        const manifest: ElementManifest = {
          ...manifestExtras,
          id: summary.id,
          type: summary.type,
          name: summary.name,
          region: summary.region,
          neighborhood: summary.neighborhood,
          role: inferredRole,
          infrastructureSlot: descriptor.infrastructureSlot ?? summary.placement.slotId,
          variant: summary.variant,
          footprint: summary.placement.footprint,
          settings: summary.settings,
          metadata: summary.metadata,
          animation: summary.animation,
          interaction: summary.interaction,
          implementation: descriptor.factory,
        };

        const inst = descriptor.factory(manifest);
        const ctx: ElementContext = {
          id: summary.id,
          type: summary.type,
          name: summary.name,
          variant: summary.variant,
          placement: summary.placement,
          settings: summary.settings,
          metadata: summary.metadata,
          animation: summary.animation,
          getGroundHeight: (x, z) => Core.geography.getGroundHeightAt(x, z),
          setAnimationActive: () => {},
          reportError: () => {},
        };

        const renderable = inst.build(ctx);
        if (!(renderable instanceof THREE.Object3D)) {
          inst.dispose();
          continue;
        }

        const wrapper = new THREE.Group();
        wrapper.name = `worker-el-${summary.id}`;
        wrapper.position.set(
          summary.placement.position.x,
          summary.placement.position.y,
          summary.placement.position.z
        );
        wrapper.rotation.y = summary.placement.rotationY;
        if (!summary.placement.slotId.startsWith('bridge-')) {
          const shadowDisc = new THREE.Mesh(contactShadowGeo, contactShadowMat);
          const scaleX = Math.max(summary.placement.footprint.width / 4.8, 0.6);
          const scaleZ = Math.max(summary.placement.footprint.depth / 4.8, 0.6);
          shadowDisc.scale.set(scaleX, 1, scaleZ);
          shadowDisc.position.y = 0.03;
          wrapper.add(shadowDisc);
        }
        wrapper.add(renderable);
        offlineElementsRoot.add(wrapper);
        inst.mount?.(ctx);
        applyElementTextureAnisotropy(renderable, aniso);

        const isInactiveDirector =
          Boolean(summary.interaction?.isCameraDirector) &&
          (isGroupMode || summary.id !== msg.targetId);
        const isAnimated = isGroupMode
          ? summary.groupId === msg.targetGroupId
          : !isInactiveDirector && (Boolean(summary.animation?.hasAnimation) || isTargetDirector);
        mountedElements.push({
          summary,
          instance: inst,
          wrapper,
          isAnimated,
          isDirector: isTargetDirector,
          isInactiveDirector,
          legacyStepTime: -1,
        });
      }

      dynamicElements = mountedElements.filter((e) => e.isAnimated);
      staticElements = mountedElements.filter((e) => !e.isAnimated);
      hasDynamicNonDirector = dynamicElements.some((e) => !e.isDirector);

      offlineScene.updateMatrixWorld(true);
      freezeObjectMatrices(offlineTerrain.group);
      freezeObjectMatrices(offlineRoads.group);
      freezeObjectMatrices(offlineDistricts.group);
      for (const el of staticElements) {
        freezeObjectMatrices(el.wrapper);
      }
      if (!msg.isSoftwareGl) {
        renderer.compile(offlineScene, offlineCamera);
      }

      // Initialize worker-local VideoEncoder outputting into activeGopChunks
      let videoEncoderConfig: VideoEncoderConfig = {
        codec: msg.codecCap.codecString,
        width: msg.width,
        height: msg.height,
        bitrate: msg.bitrate,
        framerate: msg.fps,
        hardwareAcceleration: msg.codecCap.hardwareAcceleration ?? 'prefer-hardware',
        latencyMode: msg.codecCap.latencyMode ?? 'realtime',
        ...(msg.codecCap.format === 'mp4' ? { avc: { format: 'avc' as const } } : {}),
      };

      let supportCheck = await VideoEncoder.isConfigSupported(videoEncoderConfig);
      if (!supportCheck.supported && videoEncoderConfig.hardwareAcceleration !== 'no-preference') {
        videoEncoderConfig = {
          ...videoEncoderConfig,
          hardwareAcceleration: 'no-preference',
        };
        supportCheck = await VideoEncoder.isConfigSupported(videoEncoderConfig);
      }
      if (!supportCheck.supported) {
        throw new Error(`Worker VideoEncoder rejected config for ${msg.codecCap.codecString}.`);
      }

      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (aborted) return;
          const dataBuf = new ArrayBuffer(chunk.byteLength);
          chunk.copyTo(new Uint8Array(dataBuf));
          activeGopChunks.push({
            frameType: chunk.type,
            timestamp: chunk.timestamp,
            duration: chunk.duration ?? activeFrameDurationUs,
            data: dataBuf,
            decoderConfig: cloneDecoderConfig(meta?.decoderConfig),
          });
        },
        error: (err) => {
          encoderError = err instanceof Error ? err : new Error(String(err));
        },
      });
      try {
        encoder.configure(videoEncoderConfig);
      } catch (cfgErr) {
        if (videoEncoderConfig.hardwareAcceleration !== 'no-preference') {
          encoder.configure({ ...videoEncoderConfig, hardwareAcceleration: 'no-preference' });
        } else {
          throw cfgErr;
        }
      }

      workerSelf.postMessage({ type: 'ready', workerIndex });
    } catch (err) {
      disposeWorkerResources();
      workerSelf.postMessage({
        type: 'error',
        phase: 'Preparation',
        workerName: `RenderEncodeWorker-${workerIndex + 1}`,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
    return;
  }

  if (msg.type === 'renderGop') {
    if (contextLost) {
      workerSelf.postMessage({
        type: 'error',
        contextLost: true,
        phase: 'Frame Rendering',
        workerName: `RenderEncodeWorker-${workerIndex + 1}`,
        frameIndex: msg.startFrame,
        message: 'OffscreenCanvas WebGL2 context was lost due to GPU reset or screen lock.',
      });
      return;
    }
    if (aborted) return;
    if (!configSnapshot || !renderer || !offscreenCanvas || !offlineScene || !offlineCamera || !encoder) {
      workerSelf.postMessage({
        type: 'error',
        phase: 'Frame Rendering',
        workerName: `RenderEncodeWorker-${workerIndex + 1}`,
        frameIndex: msg.startFrame,
        message: 'RenderEncodeWorker received renderGop before initialization.',
      });
      return;
    }

    const cfg = configSnapshot;
    const viewportAspect = cfg.width / Math.max(1, cfg.height);
    const initialEnv = {
      ...createEnvironmentForTime(
        cfg.lightingMode,
        cfg.offlineCfg.lighting.nightEmissiveFactor
      ),
      viewportAspect,
    };

    activeGopChunks = [];
    let gopEvalMs = 0;
    let gopRenderMs = 0;
    let gopEncodeMs = 0;
    let deltaFramesReported = 0;
    let lastProgressReportMs = performance.now();
    let lastYieldMs = lastProgressReportMs;

    try {
      for (let frameIdx = msg.startFrame; frameIdx < msg.endFrame; frameIdx++) {
        if (contextLost) {
          throw Object.assign(
            new Error('OffscreenCanvas WebGL2 context was lost due to GPU memory pressure or screen sleep.'),
            { contextLost: true }
          );
        }
        if (aborted) return;
        if (encoderError) throw encoderError;

        const t = getFrameTimestampSeconds(frameIdx, cfg.fps, cfg.startOffsetSeconds);
        const evalStart = performance.now();

        const env =
          cfg.lightingMode === 'live'
            ? initialEnv
            : {
                ...createEnvironmentForTime(
                  cfg.lightingMode,
                  cfg.offlineCfg.lighting.nightEmissiveFactor
                ),
                viewportAspect,
              };

        offlineRiver?.update(t, env.nightFactor);
        if (Math.abs(env.nightFactor - lastStaticNightFactor) > 1e-4) {
          lastStaticNightFactor = env.nightFactor;
          offlineRoads?.updateNight(env.nightFactor);
          for (const el of staticElements) {
            if (el.isInactiveDirector) continue;
            if (cfg.targetKind === 'group' && el.summary.animation?.hasAnimation) continue;
            evaluateElementDeterministic(el, t, env);
          }
        }
        offlineDistricts?.update(t, env.nightFactor);

        for (const el of dynamicElements) {
          evaluateElementDeterministic(el, t, env);
        }

        if (cfg.poseTable) {
          const base = frameIdx * cfg.poseStride;
          offlineCamera.position.set(
            cfg.poseTable[base],
            cfg.poseTable[base + 1],
            cfg.poseTable[base + 2]
          );
          offlineCamera.lookAt(
            cfg.poseTable[base + 3],
            cfg.poseTable[base + 4],
            cfg.poseTable[base + 5]
          );
          const fov = cfg.poseTable[base + 6];
          if (fov > 0 && Math.abs(offlineCamera.fov - fov) > 0.01) {
            offlineCamera.fov = fov;
            offlineCamera.updateProjectionMatrix();
          }
        } else {
          const activePose =
            cfg.targetKind === 'group' && cfg.groupCentroid
              ? computeGroupShowcaseCamera(
                  cfg.groupCentroid,
                  cfg.groupBoundingRadius ?? 22,
                  t - cfg.startOffsetSeconds,
                  cfg.durationSeconds
                )
              : computeElementShowcaseCamera(
                  cfg.targetSummary.placement,
                  t - cfg.startOffsetSeconds,
                  cfg.durationSeconds,
                  cfg.targetSummary.animation.boundingRadius ?? 10
                );
          offlineCamera.position.set(
            activePose.position.x,
            activePose.position.y,
            activePose.position.z
          );
          offlineCamera.lookAt(activePose.target.x, activePose.target.y, activePose.target.z);
          if (activePose.fov && Math.abs(offlineCamera.fov - activePose.fov) > 0.01) {
            offlineCamera.fov = activePose.fov;
            offlineCamera.updateProjectionMatrix();
          }
        }
        offlineCamera.updateMatrixWorld();
        gopEvalMs += performance.now() - evalStart;

        // Shadow caching: skip shadow pass at night when sun intensity < 0.05; otherwise refresh selectively
        const localIdx = frameIdx - msg.startFrame;
        const activeShadows =
          cfg.shadowsEnabled && (!sunLight || sunLight.intensity >= 0.05);
        renderer.shadowMap.enabled = activeShadows;
        if (activeShadows) {
          if (
            !hasRenderedFirstFrame ||
            (hasDynamicNonDirector &&
              cfg.shadowRefreshInterval > 0 &&
              localIdx % cfg.shadowRefreshInterval === 0)
          ) {
            renderer.shadowMap.needsUpdate = true;
            hasRenderedFirstFrame = true;
          }
        }

        const renderStart = performance.now();
        renderer.render(offlineScene, offlineCamera);
        gopRenderMs += performance.now() - renderStart;

        if (contextLost) {
          throw Object.assign(
            new Error('OffscreenCanvas WebGL2 context was lost during frame render.'),
            { contextLost: true }
          );
        }

        const encodeStart = performance.now();
        const ptsUs = getFramePtsMicroseconds(frameIdx, cfg.fps);
        const videoFrame = new VideoFrame(offscreenCanvas, {
          timestamp: ptsUs,
          duration: activeFrameDurationUs,
        });
        try {
          const isKeyFrame =
            localIdx === 0 || localIdx % cfg.gopKeyframeInterval === 0;
          encoder.encode(videoFrame, { keyFrame: isKeyFrame });
        } finally {
          videoFrame.close();
        }
        gopEncodeMs += performance.now() - encodeStart;

        deltaFramesReported += 1;
        const now = performance.now();
        if (deltaFramesReported >= 4 || now - lastProgressReportMs >= 80) {
          workerSelf.postMessage({
            type: 'progress',
            workerIndex,
            deltaFrames: deltaFramesReported,
            latestFrameIndex: frameIdx,
          });
          deltaFramesReported = 0;
          lastProgressReportMs = now;
        }

        // Event-driven encoder queue drain backpressure & periodic event-loop yield
        if (encoder.encodeQueueSize >= cfg.encoderQueueLimit) {
          const waitStart = performance.now();
          while (
            encoder.encodeQueueSize >= cfg.encoderQueueLimit &&
            !aborted &&
            !contextLost &&
            !encoderError
          ) {
            await waitForEncoderDrain(
              encoder,
              cfg.encoderQueueLimit,
              () => aborted || contextLost || Boolean(encoderError)
            );
          }
          gopEncodeMs += performance.now() - waitStart;
        } else if ((localIdx & 7) === 7 || now - lastYieldMs >= 32) {
          lastYieldMs = now;
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }

      if (deltaFramesReported > 0) {
        workerSelf.postMessage({
          type: 'progress',
          workerIndex,
          deltaFrames: deltaFramesReported,
          latestFrameIndex: msg.endFrame - 1,
        });
      }

      if (contextLost) {
        throw Object.assign(
          new Error('OffscreenCanvas WebGL2 context was lost prior to GOP flush.'),
          { contextLost: true }
        );
      }
      if (aborted) return;

      const flushStart = performance.now();
      await encoder.flush();
      gopEncodeMs += performance.now() - flushStart;
      if (encoderError) throw encoderError;

      const chunks = activeGopChunks;
      activeGopChunks = [];

      let encodedBytes = 0;
      const transfers: Transferable[] = [];
      for (const ch of chunks) {
        encodedBytes += ch.data.byteLength;
        transfers.push(ch.data);
      }

      workerSelf.postMessage(
        {
          type: 'gopComplete',
          workerIndex,
          taskId: msg.taskId,
          startFrame: msg.startFrame,
          endFrame: msg.endFrame,
          chunks,
          evalMs: gopEvalMs,
          renderMs: gopRenderMs,
          encodeMs: gopEncodeMs,
          encodedBytes,
        },
        transfers
      );
    } catch (err) {
      activeGopChunks = [];
      const isCtxLost = contextLost || Boolean((err as { contextLost?: boolean })?.contextLost);
      workerSelf.postMessage({
        type: 'error',
        contextLost: isCtxLost,
        phase: 'Frame Rendering',
        workerName: `RenderEncodeWorker-${workerIndex + 1}`,
        frameIndex: msg.startFrame,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    }
  }
};
