import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import * as THREE from 'three';
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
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
import { discoverViteElementModules, processDiscoveredModules } from '../assist/ElementDiscovery';
import {
  DEFAULT_WORLD_CONFIG,
  applyTimeOfDayToConfig,
} from '../config/WorldConfigDefaults';
import { WorldConfig } from '../config/WorldConfigTypes';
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
  applyElementTextureAnisotropy,
  createSoftShadowTexture,
} from '../elements/shared/materialUtils';
import {
  AdaptivePipelineController,
  AdaptivePipelinePlan,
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
  getFrameDurationMicroseconds,
  getFramePtsMicroseconds,
  getFrameTimestampSeconds,
  resolveRenderDimensions,
  sanitizeFilename,
} from './RenderTimeline';
import {
  CodecCapabilityResult,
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
import type { SerializedEncodedChunk } from './workers/renderEncode.worker';

interface OfflineMountedElement {
  manifest: ElementManifest;
  summary: ElementSummary;
  instance: ElementInstance;
  wrapper: THREE.Group;
  isAnimated: boolean;
  isDirector: boolean;
  isInactiveDirector: boolean;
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

      vec3 rrtAndOdtFit(vec3 v) {
        vec3 a = v * (v + 0.0245786) - 0.000090537;
        vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
        return a / b;
      }

      vec3 acesFilmicToneMapping(vec3 color) {
        const mat3 ACESInputMat = mat3(
          vec3(0.59719, 0.07600, 0.02840),
          vec3(0.35458, 0.90834, 0.13383),
          vec3(0.04823, 0.01566, 0.83777)
        );
        const mat3 ACESOutputMat = mat3(
          vec3( 1.60475, -0.10208, -0.00327),
          vec3(-0.53108,  1.10813, -0.07276),
          vec3(-0.07367, -0.00605,  1.07602)
        );
        color *= uExposure / 0.6;
        color = ACESInputMat * color;
        color = rrtAndOdtFit(color);
        color = ACESOutputMat * color;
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
        gl_FragColor = vec4(mapped, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

// Zero-clamp MessageChannel yielder (avoids Chromium's 4ms setTimeout clamp per frame)
const yieldWaiters: Array<() => void> = [];
let yieldChannel: MessageChannel | null = null;
if (typeof MessageChannel !== 'undefined') {
  yieldChannel = new MessageChannel();
  yieldChannel.port1.onmessage = () => {
    const batch = yieldWaiters.splice(0, yieldWaiters.length);
    for (const resolve of batch) {
      resolve();
    }
  };
}

function fastYield(): Promise<void> {
  if (!yieldChannel) {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }
  return new Promise<void>((resolve) => {
    yieldWaiters.push(resolve);
    if (yieldWaiters.length === 1) {
      yieldChannel!.port2.postMessage(null);
    }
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

const STANDARD_MANIFEST_KEYS = new Set([
  'id',
  'type',
  'name',
  'region',
  'neighborhood',
  'role',
  'infrastructureSlot',
  'variant',
  'footprint',
  'settings',
  'metadata',
  'animation',
  'interaction',
  'implementation',
]);

function extractManifestExtras(manifests: ElementManifest[]): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const manifest of manifests) {
    const extras: Record<string, unknown> = {};
    let hasExtras = false;
    for (const [k, v] of Object.entries(manifest as unknown as Record<string, unknown>)) {
      if (STANDARD_MANIFEST_KEYS.has(k) || typeof v === 'function' || v === undefined) {
        continue;
      }
      try {
        extras[k] = structuredClone(v);
        hasExtras = true;
      } catch {
        // Skip non-cloneable properties
      }
    }
    if (hasExtras) {
      out[manifest.id] = extras;
    }
  }
  return out;
}

interface ParallelGopParams {
  settings: RenderSettings;
  controls: RenderExecutionControls;
  plan: AdaptivePipelinePlan;
  perfMode: PerformanceMode;
  width: number;
  height: number;
  totalFrames: number;
  bitrate: number;
  offlineShadows: boolean;
  msaaEnabled: boolean;
  shadowMapSize: number;
  anisotropy: number;
  offlineCfg: WorldConfig;
  codecCap: CodecCapabilityResult;
  allElementSummaries: ElementSummary[];
  manifestExtrasById: Record<string, Record<string, unknown>>;
  targetSummary: ElementSummary;
  poseTable: PrecomputedPoseTable | null;
  usedAnimWorker: boolean;
  startWallMs: number;
  prepStartMs: number;
  updatePeakHeap: () => number | null;
  waitWithPauseAndCancel: () => Promise<void>;
  onProgress: (progress: RenderJobProgress) => void;
}

async function tryRunParallelGopPipeline(
  params: ParallelGopParams
): Promise<RenderJobResult | null> {
  const {
    settings,
    controls,
    plan,
    perfMode,
    width,
    height,
    totalFrames,
    bitrate,
    offlineShadows,
    msaaEnabled,
    shadowMapSize,
    anisotropy,
    offlineCfg,
    codecCap,
    allElementSummaries,
    manifestExtrasById,
    targetSummary,
    poseTable,
    usedAnimWorker,
    startWallMs,
    prepStartMs,
    updatePeakHeap,
    waitWithPauseAndCancel,
    onProgress,
  } = params;

  const workers: Worker[] = [];
  const gopRanges: Array<{ startFrame: number; endFrame: number }> = [];
  const singleWorkerChunk = Math.max(30, Math.min(120, Math.round(settings.fps * 2)));
  const effectiveGopSize = plan.useParallelGop
    ? plan.gopFrames
    : totalFrames > 90 || width * height >= 3_500_000
      ? Math.min(totalFrames, singleWorkerChunk)
      : totalFrames;
  for (let start = 0; start < totalFrames; start += effectiveGopSize) {
    gopRanges.push({
      startFrame: start,
      endFrame: Math.min(totalFrames, start + effectiveGopSize),
    });
  }

  const workerCount = Math.min(plan.renderWorkerCount, gopRanges.length);
  if (workerCount < 1) return null;

  const activeWorkerCount = workerCount + (usedAnimWorker ? 1 : 0);
  const gopKeyframeInterval = Math.max(1, Math.round(settings.fps * 2));

  let renderedCount = 0;
  let encodedCount = 0;
  let encodedBytes = 0;
  let workerEvalMs = 0;
  let workerRenderMs = 0;
  let workerEncodeMs = 0;
  let lastProgressEmitMs = 0;
  let pipelineError: Error | null = null;

  const emitParallelProgress = (phase: RenderPhase, force = false): void => {
    const now = performance.now();
    if (!force && now - lastProgressEmitMs < 65) return;
    lastProgressEmitMs = now;
    const completed = Math.min(totalFrames, Math.max(encodedCount, renderedCount));
    const elapsedMs = now - startWallMs;
    const metrics = computeProgressMetrics(completed, totalFrames, elapsedMs);
    onProgress({
      phase,
      currentFrame: completed,
      renderedFrame: renderedCount,
      processedFrame: renderedCount,
      encodedFrame: encodedCount,
      totalFrames,
      percentage: metrics.percentage,
      elapsedSeconds: metrics.elapsedSeconds,
      estimatedRemainingSeconds: metrics.estimatedRemainingSeconds,
      renderSpeedFps: metrics.renderSpeedFps,
      encodingSpeedFps: metrics.renderSpeedFps,
      encodedBytes,
      activeWorkers: activeWorkerCount,
      pipelineDepth: effectiveGopSize,
      inFlightFrames: Math.max(0, renderedCount - encodedCount),
      performanceMode: perfMode,
      readbackMode: workerCount >= 2 ? 'parallel-gop' : 'zero-copy-videoframe',
    });
  };

  try {
    // 1. Spawn and initialize render+encode workers (staggered on high resolutions to avoid GPU/shader memory spikes)
    const initBatchSize = width * height >= 4_000_000 ? 1 : 2;
    for (let batchStart = 0; batchStart < workerCount; batchStart += initBatchSize) {
      if (controls.isCancelled()) {
        throw new RenderCancelledError();
      }
      const batchPromises: Array<Promise<void>> = [];
      const batchEnd = Math.min(workerCount, batchStart + initBatchSize);
      for (let i = batchStart; i < batchEnd; i++) {
        const w = new Worker(new URL('./workers/renderEncode.worker.ts', import.meta.url), {
          type: 'module',
        });
        workers.push(w);

        batchPromises.push(
          new Promise<void>((resolve, reject) => {
            const onInitMessage = (ev: MessageEvent) => {
              const msg = ev.data as { type: string; message?: string };
              if (msg.type === 'ready') {
                w.removeEventListener('message', onInitMessage);
                resolve();
              } else if (msg.type === 'error') {
                w.removeEventListener('message', onInitMessage);
                reject(new Error(msg.message || `RenderEncodeWorker-${i + 1} failed initialization.`));
              }
            };
            w.addEventListener('message', onInitMessage);
            w.onerror = (ev) => {
              reject(new Error(ev.message || `RenderEncodeWorker-${i + 1} crashed during init.`));
            };

            const clonedPoseBuf = poseTable ? poseTable.poses.buffer.slice(0) : null;
            w.postMessage(
              {
                type: 'init',
                workerIndex: i,
                width,
                height,
                fps: settings.fps,
                bitrate,
                shadowsEnabled: offlineShadows,
                msaaEnabled,
                shadowMapSize,
                anisotropy,
                shadowRefreshInterval: plan.shadowRefreshInterval,
                offlineCfg,
                codecCap,
                elementsSnapshot: allElementSummaries,
                manifestExtrasById,
                targetSummary,
                poseTableBuffer: clonedPoseBuf,
                poseStride: poseTable?.stride ?? 7,
                targetId: settings.targetId,
                isCameraDirector: settings.isCameraDirector,
                durationSeconds: settings.durationSeconds,
                startOffsetSeconds: settings.startOffsetSeconds,
                lightingMode: settings.lightingMode,
                gopKeyframeInterval,
                encoderQueueLimit: plan.encoderQueueLimit,
              },
              clonedPoseBuf ? [clonedPoseBuf] : []
            );
          })
        );
      }
      let cancelTimer: ReturnType<typeof setInterval> | null = null;
      try {
        await Promise.race([
          Promise.all(batchPromises),
          new Promise<never>((_, rejectRace) => {
            cancelTimer = setInterval(() => {
              if (controls.isCancelled()) {
                rejectRace(new RenderCancelledError());
              }
            }, 40);
          }),
        ]);
      } finally {
        if (cancelTimer !== null) {
          clearInterval(cancelTimer);
        }
      }
    }
  } catch (initErr) {
    // Always terminate partially spawned workers immediately
    for (const w of workers) {
      try {
        w.postMessage({ type: 'abort' });
        w.postMessage({ type: 'dispose' });
        w.terminate();
      } catch {
        // Ignore cleanup error
      }
    }
    if (initErr instanceof RenderCancelledError || controls.isCancelled()) {
      throw new RenderCancelledError();
    }
    console.warn('[OfflineRender] Parallel GOP initialization fell back to single-context pipeline:', initErr);
    return null;
  }

  try {
    await waitWithPauseAndCancel();
    const prepMs = performance.now() - prepStartMs;
    emitParallelProgress('Frame Rendering', true);

    // Prepare container muxer for progressive in-order GOP assembly
    let mp4Target: Mp4ArrayBufferTarget | null = null;
    let mp4Muxer: Mp4Muxer<Mp4ArrayBufferTarget> | null = null;
    let webmTarget: WebmArrayBufferTarget | null = null;
    let webmMuxer: WebmMuxer<WebmArrayBufferTarget> | null = null;

    if (codecCap.format === 'mp4') {
      mp4Target = new Mp4ArrayBufferTarget();
      mp4Muxer = new Mp4Muxer({
        target: mp4Target,
        video: {
          codec: 'avc',
          width,
          height,
          frameRate: settings.fps,
        },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'strict',
      });
    } else {
      webmTarget = new WebmArrayBufferTarget();
      webmMuxer = new WebmMuxer({
        target: webmTarget,
        video: {
          codec:
            codecCap.muxerCodec === 'V_VP8'
              ? 'V_VP8'
              : codecCap.muxerCodec === 'V_AV1'
                ? 'V_AV1'
                : 'V_VP9',
          width,
          height,
          frameRate: settings.fps,
        },
        firstTimestampBehavior: 'strict',
      });
    }

    // 2. Dynamic work-stealing GOP execution & progressive in-order muxing
    const completedGops = new Map<
      number,
      { endFrame: number; chunks: SerializedEncodedChunk[] }
    >();
    let nextGopQueueIdx = 0;
    let nextMuxStartFrame = 0;
    let finishedGopCount = 0;
    const totalGopCount = gopRanges.length;
    let firstMuxedChunkEmitted = false;

    const flushSequentialGops = () => {
      while (completedGops.has(nextMuxStartFrame)) {
        const gop = completedGops.get(nextMuxStartFrame)!;
        completedGops.delete(nextMuxStartFrame);

        for (const ch of gop.chunks) {
          const payload = new Uint8Array(ch.data);
          // Only pass decoderConfig on the very first chunk or if missing prior config
          const meta: EncodedVideoChunkMetadata | undefined =
            ch.decoderConfig && !firstMuxedChunkEmitted
              ? { decoderConfig: ch.decoderConfig }
              : ch.decoderConfig && codecCap.format === 'mp4' && ch.frameType === 'key'
                ? { decoderConfig: ch.decoderConfig }
                : undefined;

          if (mp4Muxer) {
            mp4Muxer.addVideoChunkRaw(payload, ch.frameType, ch.timestamp, ch.duration, meta);
          } else if (webmMuxer) {
            webmMuxer.addVideoChunkRaw(payload, ch.frameType, ch.timestamp, meta);
          }
          firstMuxedChunkEmitted = true;
        }

        encodedCount += gop.endFrame - nextMuxStartFrame;
        nextMuxStartFrame = gop.endFrame;
      }
    };

    await new Promise<void>((resolveAll, rejectAll) => {
      let settled = false;
      let cancelPollTimer: ReturnType<typeof setInterval> | null = null;

      const stopCancelPoll = () => {
        if (cancelPollTimer !== null) {
          clearInterval(cancelPollTimer);
          cancelPollTimer = null;
        }
      };

      const failAll = (err: Error) => {
        if (settled) return;
        settled = true;
        stopCancelPoll();
        pipelineError = err;
        for (const w of workers) {
          try {
            w.postMessage({ type: 'abort' });
          } catch {
            // Ignore abort error
          }
        }
        rejectAll(err);
      };

      cancelPollTimer = setInterval(() => {
        if (!settled && controls.isCancelled()) {
          failAll(new RenderCancelledError());
        }
      }, 40);

      const dispatchNextToWorker = async (w: Worker, wIdx: number) => {
        try {
          await waitWithPauseAndCancel();
        } catch (err) {
          failAll(err instanceof Error ? err : new Error(String(err)));
          return;
        }

        if (settled) return;
        if (nextGopQueueIdx >= totalGopCount) return;

        const gop = gopRanges[nextGopQueueIdx];
        const taskId = nextGopQueueIdx;
        nextGopQueueIdx += 1;
        w.postMessage({
          type: 'renderGop',
          taskId,
          startFrame: gop.startFrame,
          endFrame: gop.endFrame,
        });
        void wIdx;
      };

      for (let i = 0; i < workers.length; i++) {
        const w = workers[i];
        w.onmessage = (ev) => {
          if (settled) return;
          const msg = ev.data as
            | {
                type: 'progress';
                workerIndex: number;
                deltaFrames: number;
              }
            | {
                type: 'gopComplete';
                workerIndex: number;
                taskId: number;
                startFrame: number;
                endFrame: number;
                chunks: SerializedEncodedChunk[];
                evalMs: number;
                renderMs: number;
                encodeMs: number;
                encodedBytes: number;
              }
            | {
                type: 'error';
                phase?: RenderPhase;
                workerName?: string;
                frameIndex?: number;
                message: string;
                stack?: string;
              };

          if (msg.type === 'progress') {
            renderedCount = Math.min(totalFrames, renderedCount + msg.deltaFrames);
            emitParallelProgress('Frame Rendering');
          } else if (msg.type === 'gopComplete') {
            workerEvalMs += msg.evalMs;
            workerRenderMs += msg.renderMs;
            workerEncodeMs += msg.encodeMs;
            encodedBytes += msg.encodedBytes;
            updatePeakHeap();

            completedGops.set(msg.startFrame, {
              endFrame: msg.endFrame,
              chunks: msg.chunks,
            });
            flushSequentialGops();

            finishedGopCount += 1;
            emitParallelProgress('Encoding', true);

            if (finishedGopCount >= totalGopCount) {
              settled = true;
              stopCancelPoll();
              resolveAll();
            } else {
              void dispatchNextToWorker(w, i);
            }
          } else if (msg.type === 'error') {
            failAll(
              new RenderPhaseError(msg.phase ?? 'Frame Rendering', msg.message, {
                jobId: controls.jobId,
                workerName: msg.workerName ?? `RenderEncodeWorker-${i + 1}`,
                frameIndex: msg.frameIndex,
                elementId: settings.targetId,
                filename: settings.filename,
                stack: msg.stack,
              })
            );
          }
        };

        w.onerror = (ev) => {
          failAll(
            new RenderPhaseError(
              'Frame Rendering',
              ev.message || `RenderEncodeWorker-${i + 1} crashed.`,
              {
                jobId: controls.jobId,
                workerName: `RenderEncodeWorker-${i + 1}`,
                elementId: settings.targetId,
                filename: settings.filename,
              }
            )
          );
        };

        void dispatchNextToWorker(w, i);
      }
    });
    if (pipelineError) {
      throw pipelineError;
    }

    await waitWithPauseAndCancel();
    emitParallelProgress('Finalization', true);

    const finStart = performance.now();
    let outBuffer: ArrayBuffer;
    if (mp4Muxer && mp4Target) {
      mp4Muxer.finalize();
      outBuffer = mp4Target.buffer;
    } else if (webmMuxer && webmTarget) {
      webmMuxer.finalize();
      outBuffer = webmTarget.buffer;
    } else {
      throw new RenderPhaseError('Finalization', 'No active container muxer.', {
        jobId: controls.jobId,
        filename: settings.filename,
      });
    }
    const finalizeMs = performance.now() - finStart;

    const blob = new Blob([outBuffer], { type: codecCap.mimeType });
    const blobUrl = URL.createObjectURL(blob);
    const filename = sanitizeFilename(settings.filename, settings.format);
    const totalMs = performance.now() - startWallMs;
    const peakHeapRatio = updatePeakHeap();
    void peakHeapRatio;
    const peakHeapMB = (() => {
      const h = getHeapSnapshot();
      return h.usedBytes > 0 ? +(h.usedBytes / (1024 * 1024)).toFixed(2) : null;
    })();

    const telemetry: RenderJobTelemetry = {
      prepMs: Math.round(prepMs),
      evalMs: Math.round(workerEvalMs / workerCount),
      renderMs: Math.round(workerRenderMs / workerCount),
      readbackMs: 0,
      processingMs: 0,
      encodeMs: Math.round(workerEncodeMs / workerCount),
      finalizeMs: Math.round(finalizeMs),
      totalMs: Math.round(totalMs),
      avgFrameMs: +(totalMs / Math.max(1, totalFrames)).toFixed(2),
      effectiveFps: +(totalFrames / Math.max(0.001, totalMs / 1000)).toFixed(2),
      peakHeapMB,
      readbackMode: workerCount >= 2 ? 'parallel-gop' : 'zero-copy-videoframe',
      encoderMode: workerCount >= 2 ? 'parallel-workers-webcodecs' : 'worker-webcodecs',
      workerCount: activeWorkerCount,
      pipelineDepth: effectiveGopSize,
      performanceMode: perfMode,
      singlePass: true,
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
      byteSize: blob.size,
      createdAt: new Date().toISOString(),
      telemetry,
    };
  } finally {
    for (const w of workers) {
      try {
        w.postMessage({ type: 'dispose' });
        w.terminate();
      } catch {
        // Ignore worker termination error
      }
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

  const liveRenderer = worldScene.renderer;
  const sysCaps = detectSystemCapabilities(liveRenderer, worldScene.isSoftwareGl);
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
    fps: settings.fps,
    hardwareConcurrency: sysCaps.hardwareConcurrency,
    isSoftwareGl: sysCaps.isSoftwareGl,
    pboAsyncSupported: sysCaps.pboAsyncSupported,
    workerSupported: sysCaps.workerSupported,
    workerWebCodecsSupported: sysCaps.workerWebCodecsSupported,
    offscreenWebglSupported: sysCaps.offscreenWebgl2Supported,
    totalFrames,
    workerThreadsOverride: settings.workerThreads,
    heapUsedRatio: initHeap.ratio,
  });

  const adaptiveCtrl = new AdaptivePipelineController(plan);
  let activeWorkerCount =
    plan.useParallelGop || plan.useZeroCopyVideoFrame
      ? plan.renderWorkerCount + (plan.useAnimationWorker ? 1 : 0)
      : (plan.useAnimationWorker ? 1 : 0) +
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
  let lastProgressUiMs = 0;

  let currentReadbackMode: RenderJobProgress['readbackMode'] = plan.useParallelGop
    ? 'parallel-gop'
    : plan.useZeroCopyVideoFrame
      ? 'zero-copy-videoframe'
      : plan.usePboAsync
        ? 'pbo-async'
        : 'sync-fallback';

  const emitProgress = (phase: RenderPhase, force = false): void => {
    const now = performance.now();
    if (!force && now - lastProgressUiMs < 55) return;
    lastProgressUiMs = now;
    const completed = Math.max(encodedCount, currentReadbackMode === 'zero-copy-videoframe' ? encodedCount : 0);
    const elapsedMs = now - startWallMs;
    const metrics = computeProgressMetrics(completed, totalFrames, elapsedMs);
    const encElapsedSec =
      encodeStartedAtMs > 0 ? Math.max(0.05, (now - encodeStartedAtMs) / 1000) : 0;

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
      readbackMode: currentReadbackMode,
    });
  };

  emitProgress('Preparation', true);

  // Resources to deterministically clean up in finally
  let animationWorker: Worker | null = null;
  const processorWorkers: Worker[] = [];
  let encoderWorker: Worker | null = null;
  let fallbackEncoder: OfflineVideoEncoderSession | null = null;
  let bufferPool: ArrayBufferPool | null = null;
  let pboRing: WebGL2PboReadbackRing | null = null;
  let offscreenRenderer: THREE.WebGLRenderer | null = null;
  let offscreenCanvas: OffscreenCanvas | null = null;
  let onOffscreenContextLost: ((ev: Event) => void) | null = null;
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
  let contactShadowGeo: THREE.PlaneGeometry | null = null;
  let contactShadowTex: THREE.Texture | null = null;
  let contactShadowMat: THREE.MeshBasicMaterial | null = null;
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

    // Pause idle background live viewport renders so GPU serves export cleanly
    worldScene.setOfflineRenderBusy(true);

    const codecCap = await probeCodecSupport(
      settings.format,
      width,
      height,
      settings.fps,
      bitrate,
      perfMode,
      settings.quality
    );
    if (!codecCap.supported) {
      throw new RenderPhaseError(
        'Preparation',
        codecCap.note || `Format ${settings.format.toUpperCase()} is unsupported at ${width}×${height}.`,
        { jobId: controls.jobId, filename: settings.filename }
      );
    }

    const allElementSummaries = WorldAPI.listElements();
    const targetSummary =
      allElementSummaries.find((s) => s.id === settings.targetId && s.active) ?? null;
    if (!targetSummary) {
      throw new RenderPhaseError(
        'Preparation',
        `Target animation "${settings.targetName}" (${settings.targetId}) is no longer active.`,
        { jobId: controls.jobId, elementId: settings.targetId, filename: settings.filename }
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

    const offlineShadows =
      settings.shadowsOverride === 'on'
        ? offlineCfg.lighting.shadowsEnabled
        : settings.shadowsOverride === 'off'
          ? false
          : !sysCaps.isSoftwareGl &&
            profile.shadowsEnabled &&
            offlineCfg.lighting.shadowsEnabled;

    const requestedSamples =
      settings.antialiasOverride === 'off'
        ? 0
        : settings.antialiasOverride === 'on'
          ? Math.max(2, profile.msaaSamples)
          : sysCaps.isSoftwareGl
            ? 0
            : profile.msaaSamples;
    const effectiveSamples = Math.min(requestedSamples, sysCaps.maxSamples);

    const manifests = WorldAPI.listManifests();
    const manifestExtrasById = extractManifestExtras(manifests);

    // 1. Launch AnimationEvalWorker for standard showcase or CinematicCamera;
    // for any custom Camera Director plugin, bake poses directly from its ElementInstance without altering protocols.
    let precomputedPosesPromise: Promise<PrecomputedPoseTable | null> = Promise.resolve(null);
    const isCustomDirector = settings.isCameraDirector && targetSummary.type !== 'cinematic-camera';
    if (isCustomDirector) {
      const targetManifest = manifests.find((m) => m.id === settings.targetId);
      if (targetManifest) {
        try {
          const stride = 7;
          const poses = new Float64Array(totalFrames * stride);
          let directorPose: CameraPose = {
            position: { x: -240, y: 205, z: 420 },
            target: { x: 0, y: 6, z: 25 },
            fov: 46,
          };
          let owner: string | null = null;
          const dirManifest: ElementManifest = {
            ...targetManifest,
            variant: targetSummary.variant,
            settings: { ...targetSummary.settings },
          };
          const dirInst = dirManifest.implementation(dirManifest);
          const dirCtx: ElementContext = {
            id: dirManifest.id,
            type: dirManifest.type,
            name: dirManifest.name,
            variant: targetSummary.variant,
            placement: targetSummary.placement,
            settings: targetSummary.settings,
            metadata: targetSummary.metadata,
            animation: targetSummary.animation,
            getGroundHeight: (x, z) => Core.geography.getGroundHeightAt(x, z),
            camera: {
              acquire: (ownerId) => {
                owner = ownerId;
                return true;
              },
              release: (ownerId) => {
                if (owner === ownerId) owner = null;
              },
              setPose: (ownerId, pose) => {
                if (owner !== ownerId && owner !== null) return false;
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
              isOwner: (ownerId) => owner === ownerId,
            },
            setAnimationActive: () => {},
            reportError: () => {},
          };
          dirInst.build(dirCtx);
          dirInst.mount?.(dirCtx);
          const dirState: OfflineMountedElement = {
            manifest: dirManifest,
            summary: targetSummary,
            instance: dirInst,
            wrapper: new THREE.Group(),
            isAnimated: true,
            isDirector: true,
            isInactiveDirector: false,
            legacyStepTime: -1,
          };
          const evalEnv = createEnvironmentForTime(
            settings.lightingMode,
            offlineCfg.lighting.nightEmissiveFactor
          );
          for (let i = 0; i < totalFrames; i++) {
            const t = getFrameTimestampSeconds(i, settings.fps, settings.startOffsetSeconds);
            evaluateElementDeterministic(dirState, t, evalEnv);
            const base = i * stride;
            poses[base] = directorPose.position.x;
            poses[base + 1] = directorPose.position.y;
            poses[base + 2] = directorPose.position.z;
            poses[base + 3] = directorPose.target.x;
            poses[base + 4] = directorPose.target.y;
            poses[base + 5] = directorPose.target.z;
            poses[base + 6] = directorPose.fov ?? 46;
          }
          dirInst.dispose();
          precomputedPosesPromise = Promise.resolve({ poses, stride });
        } catch {
          precomputedPosesPromise = Promise.resolve(null);
        }
      }
    } else if (plan.useAnimationWorker) {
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

    // Check if all active element types exist in the worker-discoverable catalog
    const discoveryCatalog = processDiscoveredModules(discoverViteElementModules()).catalog;
    const allTypesKnownInCatalog = allElementSummaries.every(
      (s) => !s.active || Boolean(discoveryCatalog[s.type])
    );

    // TIER 1: Parallel Multi-Core GOP Pipeline (2-8 CPU cores) OR Dedicated Zero-Copy Worker
    if (
      (plan.useParallelGop || plan.useZeroCopyVideoFrame) &&
      codecCap.backend === 'webcodecs' &&
      allTypesKnownInCatalog
    ) {
      const poseTable = await precomputedPosesPromise;
      const usedAnimWorker = Boolean(animationWorker);
      animationWorker?.terminate();
      animationWorker = null;
      await waitWithPauseAndCancel();

      const parallelResult = await tryRunParallelGopPipeline({
        settings,
        controls,
        plan,
        perfMode,
        width,
        height,
        totalFrames,
        bitrate,
        offlineShadows,
        msaaEnabled: effectiveSamples > 0,
        shadowMapSize: profile.shadowMapSize,
        anisotropy: profile.anisotropy,
        offlineCfg,
        codecCap,
        allElementSummaries,
        manifestExtrasById,
        targetSummary,
        poseTable,
        usedAnimWorker,
        startWallMs,
        prepStartMs,
        updatePeakHeap,
        waitWithPauseAndCancel,
        onProgress,
      });

      if (parallelResult) {
        return parallelResult;
      }
      // Re-run pose promise cleanly from already computed poseTable if Tier 1 fell back
      precomputedPosesPromise = Promise.resolve(poseTable);
    }

    // TIER 2 or TIER 3: Determine whether Zero-Copy OffscreenCanvas -> VideoFrame is active
    const useZeroCopy =
      plan.useZeroCopyVideoFrame &&
      codecCap.backend === 'webcodecs' &&
      sysCaps.offscreenWebgl2Supported &&
      sysCaps.videoFrameSupported;

    currentReadbackMode = useZeroCopy
      ? 'zero-copy-videoframe'
      : plan.usePboAsync
        ? 'pbo-async'
        : 'sync-fallback';

    const useEncoderWorker = plan.useEncoderWorker && codecCap.backend === 'webcodecs';
    const encoderMode: RenderJobTelemetry['encoderMode'] = useEncoderWorker
      ? 'worker-webcodecs'
      : codecCap.backend === 'webcodecs'
        ? 'main-webcodecs'
        : 'mediarecorder';

    activeWorkerCount =
      (animationWorker ? 1 : 0) + (useEncoderWorker ? 1 : 0);

    // Launch VideoEncoderWorker concurrently while building scene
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
              | {
                  type: 'frameAck';
                  frameIndex: number;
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
            } else if (msg.type === 'recycle' || msg.type === 'frameAck') {
              if (msg.type === 'recycle') {
                bufferPool?.release(msg.buffer);
              }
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

    // Choose WebGLRenderer: dedicated OffscreenCanvas WebGL2 for Zero-Copy, else shared liveRenderer
    let activeRenderer = liveRenderer;
    if (useZeroCopy) {
      offscreenCanvas = new OffscreenCanvas(width, height);
      onOffscreenContextLost = (ev: Event) => {
        ev.preventDefault();
        pipelineError = new RenderPhaseError(
          'Frame Rendering',
          'OffscreenCanvas WebGL2 context was lost during rendering.',
          {
            jobId: controls.jobId,
            frameIndex: activeFrameIndex,
            timestampSeconds: activeTimestampSeconds,
            elementId: settings.targetId,
            filename: settings.filename,
          }
        );
      };
      offscreenCanvas.addEventListener('webglcontextlost', onOffscreenContextLost);
      offscreenRenderer = new THREE.WebGLRenderer({
        canvas: offscreenCanvas as unknown as HTMLCanvasElement,
        alpha: false,
        antialias: effectiveSamples > 0,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      offscreenRenderer.setPixelRatio(1);
      offscreenRenderer.setSize(width, height, false);
      offscreenRenderer.outputColorSpace = THREE.SRGBColorSpace;
      offscreenRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      offscreenRenderer.toneMappingExposure = offlineCfg.rendering.toneMappingExposure;
      offscreenRenderer.shadowMap.enabled = offlineShadows;
      offscreenRenderer.shadowMap.type = THREE.PCFShadowMap;
      offscreenRenderer.shadowMap.autoUpdate = false;
      activeRenderer = offscreenRenderer;
    }

    // 3. Build isolated offline Three.js scene
    const offlineScene = new THREE.Scene();
    offlineScene.background = new THREE.Color(offlineCfg.environment.skyHorizonColor);
    const fog = new THREE.FogExp2(
      new THREE.Color(offlineCfg.atmosphere.fogColor).getHex(),
      offlineCfg.atmosphere.fogDensity
    );
    offlineScene.fog = offlineCfg.atmosphere.fogEnabled ? fog : null;

    if (
      !useZeroCopy &&
      settings.lightingMode === 'live' &&
      liveCfg.rendering.syncOfflineLightingWithWorld
    ) {
      offlineScene.environment = worldScene.getEnvironmentTexture();
    } else {
      ownedOfflineEnvTex = createOutdoorSkyEnvironment(activeRenderer, offlineCfg.environment);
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

    const aniso = Math.min(profile.anisotropy, activeRenderer.capabilities.getMaxAnisotropy());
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

    contactShadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    contactShadowGeo.rotateX(-Math.PI / 2);
    contactShadowTex = createSoftShadowTexture();
    contactShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    for (const manifest of manifests) {
      const statusRes = WorldAPI.getElementStatus(manifest.id);
      if (!statusRes.ok || !statusRes.data || !statusRes.data.active) continue;
      const summary = statusRes.data;
      const isTargetDirector =
        manifest.id === settings.targetId && Boolean(summary.interaction?.isCameraDirector);

      const manifestForFactory: ElementManifest = {
        ...manifest,
        variant: summary.variant,
        settings: { ...summary.settings },
      };

      const inst = manifestForFactory.implementation(manifestForFactory);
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
        Boolean(summary.interaction?.isCameraDirector) && manifest.id !== settings.targetId;
      const isAnimated =
        !isInactiveDirector && (Boolean(summary.animation?.hasAnimation) || isTargetDirector);
      offlineElements.push({
        manifest: manifestForFactory,
        summary,
        instance: inst,
        wrapper,
        isAnimated,
        isDirector: isTargetDirector,
        isInactiveDirector,
        legacyStepTime: -1,
      });
    }

    offlineScene.updateMatrixWorld(true);
    freezeObjectMatrices(offlineTerrain.group);
    freezeObjectMatrices(offlineRoads.group);
    freezeObjectMatrices(offlineDistricts.group);
    for (const el of offlineElements) {
      if (!el.isAnimated) {
        freezeObjectMatrices(el.wrapper);
      }
    }

    // Legacy PBO/Sync staging setup ONLY when Zero-Copy VideoFrame is unavailable
    const frameByteLength = width * height * 4;
    let useUnsignedSceneRT = true;
    let postScene: THREE.Scene | null = null;
    let postCamera: THREE.OrthographicCamera | null = null;

    const dispatchToEncoder = (
      frameIndex: number,
      timestampSeconds: number,
      buffer: ArrayBuffer
    ): void => {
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

    const submitCompletedReadback = (completed: PboCompletedFrame): void => {
      readbackMs += completed.readbackLatencyMs;
      adaptiveCtrl.recordSample({
        readbackLatencyMs: completed.readbackLatencyMs,
        encodeQueueSize: encoderQueueSize,
        heapUsedRatio: updatePeakHeap(),
      });

      // postScene already flips Y on GPU, so bypass FrameProcessorWorker IPC overhead cleanly
      orderingGate.push(completed.frameIndex, {
        timestampSeconds: completed.timestampSeconds,
        buffer: completed.buffer,
      });
    };

    if (!useZeroCopy) {
      useUnsignedSceneRT = plan.singlePassUnsignedTarget && effectiveSamples === 0;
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
      postScene = new THREE.Scene();
      postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      postScene.add(new THREE.Mesh(postQuadGeo, postMat));

      bufferPool = new ArrayBufferPool(
        frameByteLength,
        plan.bufferPoolSize,
        Math.min(3, plan.bufferPoolSize)
      );

      const gl = liveRenderer.getContext();
      if (
        plan.usePboAsync &&
        typeof WebGL2RenderingContext !== 'undefined' &&
        gl instanceof WebGL2RenderingContext
      ) {
        pboRing = new WebGL2PboReadbackRing(gl, width, height, plan.pboRingSize, bufferPool);
      }
    }

    const [poseTable] = await Promise.all([precomputedPosesPromise, encoderReadyPromise]);
    animationWorker?.terminate();
    animationWorker = null;

    if (!sysCaps.isSoftwareGl) {
      activeRenderer.compile(offlineScene, offlineCamera);
    }

    prepMs = performance.now() - prepStartMs;

    const initialEnv = createEnvironmentForTime(
      settings.lightingMode,
      offlineCfg.lighting.nightEmissiveFactor
    );
    let lastStaticNightFactor = -1;

    const dynamicElements = offlineElements.filter((e) => e.isAnimated);
    const staticElements = offlineElements.filter((e) => !e.isAnimated);
    const hasDynamicNonDirector = dynamicElements.some((e) => !e.isDirector);
    const frameDurationUs = getFrameDurationMicroseconds(settings.fps);

    let lastYieldMs = performance.now();

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      await waitWithPauseAndCancel();

      while (adaptiveCtrl.shouldThrottleSubmission(inFlightFrames, encoderQueueSize)) {
        await fastYield();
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
          : createEnvironmentForTime(
              settings.lightingMode,
              offlineCfg.lighting.nightEmissiveFactor
            );

      offlineRiver.update(t, env.nightFactor);
      if (Math.abs(env.nightFactor - lastStaticNightFactor) > 1e-4) {
        lastStaticNightFactor = env.nightFactor;
        offlineRoads.updateNight(env.nightFactor);
        for (const el of staticElements) {
          if (el.isInactiveDirector) continue;
          evaluateElementDeterministic(el, t, env);
        }
      }
      offlineDistricts.update(t, env.nightFactor);

      for (const el of dynamicElements) {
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

      // B. Render + Zero-Copy Capture or PBO Readback
      currentPhase = 'Frame Rendering';
      const renderStart = performance.now();

      if (useZeroCopy && offscreenRenderer && offscreenCanvas && encoderWorker) {
        if (offlineShadows) {
          if (
            frameIdx === 0 ||
            (hasDynamicNonDirector &&
              plan.shadowRefreshInterval > 0 &&
              frameIdx % plan.shadowRefreshInterval === 0)
          ) {
            offscreenRenderer.shadowMap.needsUpdate = true;
          }
        }
        offscreenRenderer.render(offlineScene, offlineCamera);
        renderMs += performance.now() - renderStart;
        renderedCount += 1;
        processedCount += 1;

        const ptsUs = getFramePtsMicroseconds(frameIdx, settings.fps);
        const videoFrame = new VideoFrame(offscreenCanvas, {
          timestamp: ptsUs,
          duration: frameDurationUs,
        });
        inFlightFrames += 1;
        encoderWorker.postMessage(
          {
            type: 'encodeVideoFrame',
            frameIndex: frameIdx,
            timestampSeconds: t,
            frame: videoFrame,
          },
          [videoFrame]
        );
      } else {
        const prevTarget = liveRenderer.getRenderTarget();
        const prevPixelRatio = liveRenderer.getPixelRatio();
        const prevShadowsEnabled = liveRenderer.shadowMap.enabled;
        const prevShadowAutoUpdate = liveRenderer.shadowMap.autoUpdate;
        const prevExposure = liveRenderer.toneMappingExposure;

        let completedFrame: PboCompletedFrame | null = null;
        let syncFallbackBuffer: ArrayBuffer | null = null;

        try {
          liveRenderer.setPixelRatio(1);
          liveRenderer.shadowMap.enabled = offlineShadows;
          liveRenderer.shadowMap.autoUpdate = false;
          if (
            offlineShadows &&
            (frameIdx === 0 ||
              (hasDynamicNonDirector &&
                plan.shadowRefreshInterval > 0 &&
                frameIdx % plan.shadowRefreshInterval === 0))
          ) {
            liveRenderer.shadowMap.needsUpdate = true;
          }
          liveRenderer.toneMappingExposure = offlineCfg.rendering.toneMappingExposure;

          liveRenderer.setRenderTarget(sceneRT);
          liveRenderer.clear();
          liveRenderer.render(offlineScene, offlineCamera);

          liveRenderer.setRenderTarget(outputRT);
          liveRenderer.render(postScene!, postCamera!);
          renderMs += performance.now() - renderStart;
          renderedCount += 1;
          inFlightFrames += 1;

          currentPhase = 'Frame Processing';
          if (pboRing) {
            completedFrame = await pboRing.enqueueReadback(
              frameIdx,
              t,
              controls.isCancelled,
              () => {
                liveRenderer.setRenderTarget(outputRT);
              }
            );
          } else if (bufferPool && outputRT) {
            const rbStart = performance.now();
            let buf = bufferPool.tryAcquire();
            while (!buf) {
              await fastYield();
              await waitWithPauseAndCancel();
              buf = bufferPool.tryAcquire();
            }
            const view = new Uint8Array(buf, 0, frameByteLength);
            liveRenderer.readRenderTargetPixels(outputRT, 0, 0, width, height, view);
            syncFallbackBuffer = buf;
            completedFrame = {
              frameIndex: frameIdx,
              timestampSeconds: t,
              buffer: syncFallbackBuffer,
              readbackLatencyMs: performance.now() - rbStart,
            };
          }
        } finally {
          liveRenderer.setRenderTarget(prevTarget);
          liveRenderer.setPixelRatio(prevPixelRatio);
          liveRenderer.shadowMap.enabled = prevShadowsEnabled;
          liveRenderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
          liveRenderer.toneMappingExposure = prevExposure;
        }

        if (completedFrame) {
          submitCompletedReadback(completedFrame);
        }
      }

      emitProgress(encodedCount > 0 ? 'Encoding' : 'Frame Rendering');

      // Periodic responsive yield (~every 25ms) without blocking every frame on timer overhead
      const nowMs = performance.now();
      if (nowMs - lastYieldMs >= 25) {
        lastYieldMs = nowMs;
        await fastYield();
      }
    }

    if (pboRing) {
      currentPhase = 'Frame Processing';
      const remaining = await pboRing.drainAll(controls.isCancelled);
      for (const frame of remaining) {
        await waitWithPauseAndCancel();
        submitCompletedReadback(frame);
        emitProgress('Frame Processing');
      }
    }

    currentPhase = 'Encoding';
    while (encodedCount < totalFrames) {
      await waitWithPauseAndCancel();
      emitProgress('Encoding');
      await new Promise<void>((r) => setTimeout(r, 8));
    }

    currentPhase = 'Finalization';
    emitProgress('Finalization', true);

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
      readbackMode: currentReadbackMode,
      encoderMode,
      workerCount: activeWorkerCount,
      pipelineDepth: useZeroCopy ? plan.encoderQueueLimit : plan.pboRingSize,
      performanceMode: perfMode,
      singlePass: useZeroCopy || useUnsignedSceneRT,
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
    contactShadowGeo?.dispose();
    contactShadowTex?.dispose();
    contactShadowMat?.dispose();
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

    if (offscreenCanvas && onOffscreenContextLost) {
      try {
        offscreenCanvas.removeEventListener('webglcontextlost', onOffscreenContextLost);
      } catch {
        // Ignore listener removal error
      }
    }
    onOffscreenContextLost = null;

    if (offscreenRenderer) {
      try {
        const gl = offscreenRenderer.getContext();
        offscreenRenderer.dispose();
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Guard OffscreenCanvas WebGL release
      }
      offscreenRenderer = null;
    }
    offscreenCanvas = null;
  }
}
