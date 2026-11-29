import * as THREE from 'three';
import {
  CameraPose,
  ElementCameraBridge,
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementSummary,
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
  RenderJobProgress,
  RenderJobResult,
  RenderPhase,
  RenderSettings,
} from './RenderTypes';
import {
  OfflineVideoEncoderSession,
  createOfflineVideoEncoder,
} from './VideoEncoderPipeline';

interface OfflineMountedElement {
  manifest: ElementManifest;
  summary: ElementSummary;
  instance: ElementInstance;
  wrapper: THREE.Group;
  legacyStepTime: number;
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
        // Flip Y during fullscreen blit so readRenderTargetPixels outputs top-down RGBA directly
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

export async function renderAnimationJob(
  worldScene: WorldScene,
  settings: RenderSettings,
  controls: RenderExecutionControls,
  onProgress: (progress: RenderJobProgress) => void
): Promise<RenderJobResult> {
  const startWallMs = performance.now();
  const totalFrames = calculateTotalFrames(settings.durationSeconds, settings.fps);

  const emitProgress = (
    phase: RenderPhase,
    currentFrame: number,
    encodedBytes = 0
  ): void => {
    const metrics = computeProgressMetrics(
      currentFrame,
      totalFrames,
      performance.now() - startWallMs
    );
    onProgress({
      phase,
      currentFrame,
      totalFrames,
      percentage: metrics.percentage,
      elapsedSeconds: metrics.elapsedSeconds,
      estimatedRemainingSeconds: metrics.estimatedRemainingSeconds,
      renderSpeedFps: metrics.renderSpeedFps,
      encodedBytes,
    });
  };

  let currentPhase: RenderPhase = 'Preparation';
  emitProgress('Preparation', 0, 0);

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
  const effectiveSamples = Math.min(profile.msaaSamples, sysCaps.maxSamples);

  let encoderSession: OfflineVideoEncoderSession | null = null;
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

  try {
    await controls.waitIfPaused();
    if (controls.isCancelled()) throw new RenderCancelledError();

    // Verify codec capability dynamically before allocating heavy render targets
    const codecCap = await probeCodecSupport(settings.format, width, height, settings.fps, bitrate);
    if (!codecCap.supported) {
      throw new RenderPhaseError(
        'Preparation',
        codecCap.note || `Format ${settings.format.toUpperCase()} is unsupported at ${width}×${height}.`
      );
    }

    const liveCfg = worldScene.getWorldConfig();
    const baseCfg = liveCfg.rendering.syncOfflineLightingWithWorld
      ? liveCfg
      : DEFAULT_WORLD_CONFIG;
    const offlineCfg =
      settings.lightingMode === 'live'
        ? baseCfg
        : applyTimeOfDayToConfig(baseCfg, settings.lightingMode === 'night');

    // Build isolated offline Three.js scene matching WorldConfig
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
    const offlineShadows = profile.shadowsEnabled && offlineCfg.lighting.shadowsEnabled;
    sunLight.castShadow = offlineShadows;
    if (profile.shadowMapSize > 0) {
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

    // Offline camera bridge strictly captured by the targeted camera director (if any)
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

    // Instantiate isolated copies of every active element without mutating Core or live scene
    const manifests = WorldAPI.listManifests();
    let targetSummary: ElementSummary | null = null;

    for (const manifest of manifests) {
      const statusRes = WorldAPI.getElementStatus(manifest.id);
      if (!statusRes.ok || !statusRes.data || !statusRes.data.active) continue;
      const summary = statusRes.data;
      const isTargetDirector =
        manifest.id === settings.targetId && Boolean(summary.interaction?.isCameraDirector);

      if (manifest.id === settings.targetId) {
        targetSummary = summary;
      }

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

      offlineElements.push({
        manifest,
        summary,
        instance: inst,
        wrapper,
        legacyStepTime: 0,
      });
    }

    if (!targetSummary) {
      throw new RenderPhaseError(
        'Preparation',
        `Target animation "${settings.targetName}" (${settings.targetId}) is no longer active.`
      );
    }

    // Offscreen HalfFloat MSAA RenderTarget -> Tone-mapped sRGB top-down OutputRenderTarget
    sceneRT = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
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

    // O(1) reusable single-frame RGBA readback buffer
    const rgbaBuffer = new Uint8Array(width * height * 4);

    // Initialize video encoder session
    encoderSession = createOfflineVideoEncoder({
      capability: codecCap,
      width,
      height,
      fps: settings.fps,
      bitrate,
    });

    // Frame-by-frame deterministic offline render loop
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      await controls.waitIfPaused();
      if (controls.isCancelled()) throw new RenderCancelledError();

      // Phase 2: Animation Evaluation at exact fixed frame timestamp t
      currentPhase = 'Animation Evaluation';
      const t = getFrameTimestampSeconds(frameIdx, settings.fps, settings.startOffsetSeconds);
      const env = createEnvironmentForTime(
        settings.lightingMode,
        offlineCfg.lighting.nightEmissiveFactor
      );

      offlineRiver.update(t, env.nightFactor);
      offlineRoads.updateNight(env.nightFactor);
      offlineDistricts.update(t, env.nightFactor);

      for (const el of offlineElements) {
        if (typeof el.instance.evaluateAt === 'function') {
          el.instance.evaluateAt(t, env);
        } else if (typeof el.instance.update === 'function') {
          // Deterministic fixed-timestep fallback for plugins without evaluateAt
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
      offlineCamera.updateMatrixWorld();

      // Phase 3 & 4: Synchronous Offscreen Rendering & RGBA Readback with clean renderer state restoration
      currentPhase = 'Frame Rendering';
      const prevTarget = renderer.getRenderTarget();
      const prevPixelRatio = renderer.getPixelRatio();
      const prevShadowsEnabled = renderer.shadowMap.enabled;
      const prevShadowAutoUpdate = renderer.shadowMap.autoUpdate;
      const prevExposure = renderer.toneMappingExposure;

      try {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = offlineShadows;
        renderer.shadowMap.autoUpdate = true;
        renderer.toneMappingExposure = offlineCfg.rendering.toneMappingExposure;

        renderer.setRenderTarget(sceneRT);
        renderer.clear();
        renderer.render(offlineScene, offlineCamera);

        currentPhase = 'Frame Processing';
        renderer.setRenderTarget(outputRT);
        renderer.render(postScene, postCamera);
        renderer.readRenderTargetPixels(outputRT, 0, 0, width, height, rgbaBuffer);
      } finally {
        renderer.setRenderTarget(prevTarget);
        renderer.setPixelRatio(prevPixelRatio);
        renderer.shadowMap.enabled = prevShadowsEnabled;
        renderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
        renderer.toneMappingExposure = prevExposure;
      }

      // Phase 5: Video Encoding
      currentPhase = 'Encoding';
      await encoderSession.encodeFrame(rgbaBuffer, frameIdx);

      emitProgress('Encoding', frameIdx + 1, encoderSession.getEncodedBytes());

      // Cooperative event-loop yield so live viewport controls & Pause/Cancel stay responsive
      await yieldToEventLoop();
    }

    await controls.waitIfPaused();
    if (controls.isCancelled()) throw new RenderCancelledError();

    // Phase 6: Finalization & Container Muxing
    currentPhase = 'Finalization';
    emitProgress('Finalization', totalFrames, encoderSession.getEncodedBytes());
    const { blob, byteSize } = await encoderSession.finalize();
    const blobUrl = URL.createObjectURL(blob);
    const filename = sanitizeFilename(settings.filename, settings.format);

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
    };
  } catch (err) {
    encoderSession?.abort();
    if (err instanceof RenderCancelledError || err instanceof RenderPhaseError) {
      throw err;
    }
    throw new RenderPhaseError(
      currentPhase,
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    // Release 100% of temporary offline Three.js GPU & JS memory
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
