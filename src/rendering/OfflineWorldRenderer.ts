import * as THREE from 'three';
import {
  CameraPose,
  ElementCameraBridge,
  ElementContext,
  ElementGroupSummary,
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
  cloneWorldConfig,
} from '../config/WorldConfigDefaults';
import { WorldConfig } from '../config/WorldConfigTypes';
import { Core } from '../kernel/Core';
import { MontageRasterizer } from '../montage/MontageRasterizer';
import { MontageRegistry } from '../montage/MontageRegistry';
import { MontageDescriptor } from '../montage/MontageTypes';
import { createDistricts } from '../world/Districts';
import { createRiver } from '../world/River';
import { createRoads } from '../world/Roads';
import { createTerrain } from '../world/Terrain';
import {
  WorldScene,
  computeSunPositionFromAngles,
  createOutdoorSkyEnvironment,
  createSkyBackgroundTexture,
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
  GopFrameRange,
  buildCheckpointGopRanges,
  computeRemainingGopPlan,
} from './RenderCheckpointPlanner';
import {
  RenderCancelledError,
  RenderCheckpointSegment,
  RenderExecutionControls,
  RenderPhaseError,
} from './RenderQueueManager';
import {
  QUALITY_PROFILES,
  calculateTargetBitrate,
  calculateTotalFrames,
  computeElementShowcaseCamera,
  computeGroupShowcaseCamera,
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
import { StreamingVideoMuxer } from './StreamMuxer';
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

async function waitUntilTabVisible(isCancelled: () => boolean): Promise<void> {
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return;
  await new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const cleanup = () => {
      document.removeEventListener('visibilitychange', onVis);
      if (timer !== null) clearInterval(timer);
    };
    const onVis = () => {
      if (document.visibilityState !== 'hidden' || isCancelled()) {
        cleanup();
        resolve();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    timer = setInterval(() => {
      if (document.visibilityState !== 'hidden' || isCancelled()) {
        cleanup();
        resolve();
      }
    }, 250);
  });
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
  isMobile: boolean;
  isSoftwareGl: boolean;
  offlineCfg: WorldConfig;
  codecCap: CodecCapabilityResult;
  allElementSummaries: ElementSummary[];
  manifestExtrasById: Record<string, Record<string, unknown>>;
  targetSummary: ElementSummary;
  groupSummary: ElementGroupSummary | null;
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
    isMobile,
    isSoftwareGl,
    offlineCfg,
    codecCap,
    allElementSummaries,
    manifestExtrasById,
    targetSummary,
    groupSummary,
    poseTable,
    usedAnimWorker,
    startWallMs,
    prepStartMs,
    updatePeakHeap,
    waitWithPauseAndCancel,
    onProgress,
  } = params;

  const effectiveGopSize = plan.gopFrames;
  const gopRanges = buildCheckpointGopRanges(totalFrames, effectiveGopSize);
  const gopKeyframeInterval = Math.max(1, Math.round(settings.fps * 2));

  // Hydrate any persisted GOP segments from IndexedDB if resuming after reload
  const initialCheckpoints = controls.getInitialCheckpoints
    ? await controls.getInitialCheckpoints().catch(() => [] as RenderCheckpointSegment[])
    : [];
  const gopPlan = computeRemainingGopPlan(gopRanges, initialCheckpoints);

  const checkpointByStart = new Map<number, RenderCheckpointSegment>();
  for (const seg of initialCheckpoints) {
    if (gopPlan.completedMap.has(seg.startFrame)) {
      checkpointByStart.set(seg.startFrame, seg);
    }
  }
  const completedStarts = new Set<number>(checkpointByStart.keys());

  let checkpointSavedFrames = gopPlan.savedFrames;
  let renderedCount = gopPlan.savedFrames;
  let encodedCount = 0;
  let encodedBytes = gopPlan.savedBytes;
  let workerEvalMs = 0;
  let workerRenderMs = 0;
  let workerEncodeMs = 0;
  let lastProgressEmitMs = 0;
  let recoveredFromReset = initialCheckpoints.length > 0;
  let activeMsaa = msaaEnabled;
  let maxWorkerCountUsed = Math.max(1, Math.min(plan.renderWorkerCount, Math.max(1, gopPlan.remainingRanges.length)));
  let activeWorkerCount = maxWorkerCountUsed + (usedAnimWorker ? 1 : 0);

  const emitParallelProgress = (phase: RenderPhase, force = false): void => {
    const now = performance.now();
    if (!force && now - lastProgressEmitMs < 65) return;
    lastProgressEmitMs = now;
    const completed = Math.min(totalFrames, Math.max(encodedCount, renderedCount, checkpointSavedFrames));
    const elapsedMs = now - startWallMs;
    const metrics = computeProgressMetrics(completed, totalFrames, elapsedMs);
    onProgress({
      phase,
      currentFrame: completed,
      renderedFrame: Math.max(renderedCount, checkpointSavedFrames),
      processedFrame: Math.max(renderedCount, checkpointSavedFrames),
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
      readbackMode: maxWorkerCountUsed >= 2 ? 'parallel-gop' : 'zero-copy-videoframe',
      checkpointSavedFrames,
      wakeLockActive: controls.isWakeLockActive?.(),
      recoveredFromReset,
    });
  };

  // Streaming paged muxer avoids huge contiguous ArrayBuffer reallocations at 1080p/1440p/4K
  const muxer = new StreamingVideoMuxer({
    capability: codecCap,
    width,
    height,
    fps: settings.fps,
    expectedVideoChunks: totalFrames,
  });

  const completedGops = new Map<number, RenderCheckpointSegment>(checkpointByStart);
  checkpointByStart.clear();
  let nextMuxStartFrame = 0;
  let firstMuxedChunkEmitted = false;

  const flushSequentialGops = () => {
    while (completedGops.has(nextMuxStartFrame)) {
      const gop = completedGops.get(nextMuxStartFrame)!;
      completedGops.delete(nextMuxStartFrame);

      for (const ch of gop.chunks) {
        const payload = new Uint8Array(ch.data);
        const meta: EncodedVideoChunkMetadata | undefined =
          ch.decoderConfig && !firstMuxedChunkEmitted
            ? { decoderConfig: ch.decoderConfig }
            : ch.decoderConfig && codecCap.format === 'mp4' && ch.frameType === 'key'
              ? { decoderConfig: ch.decoderConfig }
              : undefined;
        muxer.addVideoChunkRaw(payload, ch.frameType, ch.timestamp, ch.duration, meta);
        firstMuxedChunkEmitted = true;
      }

      encodedCount += gop.endFrame - nextMuxStartFrame;
      nextMuxStartFrame = gop.endFrame;
    }
  };

  // Flush any restored contiguous GOP prefix immediately so its memory can be reclaimed
  flushSequentialGops();

  const activeWorkers: Worker[] = [];
  const terminateWorkers = (list: Worker[]) => {
    for (const w of list) {
      try {
        w.postMessage({ type: 'abort' });
        w.postMessage({ type: 'dispose' });
        w.terminate();
      } catch {
        // Ignore worker termination error
      }
    }
    list.length = 0;
  };

  try {
    let pendingRanges: GopFrameRange[] = gopRanges.filter((r) => !completedStarts.has(r.startFrame));
    const maxRecoveryAttempts = 3;
    let prepMs = performance.now() - prepStartMs;

    if (pendingRanges.length > 0) {
      let attempt = 0;
      let maxParallelRetryWorkers = Math.min(plan.renderWorkerCount, pendingRanges.length);
      while (pendingRanges.length > 0) {
        await waitWithPauseAndCancel();
        await waitUntilTabVisible(controls.isCancelled);
        await waitWithPauseAndCancel();

        const desiredWorkers =
          attempt === 0
            ? Math.min(plan.renderWorkerCount, pendingRanges.length)
            : Math.min(maxParallelRetryWorkers, pendingRanges.length);
        maxWorkerCountUsed = Math.max(1, desiredWorkers);
        activeWorkerCount = maxWorkerCountUsed + (usedAnimWorker ? 1 : 0);

        const spawned: Worker[] = [];
        let initFailedWithRecoverable = false;
        try {
          const initBatchSize = Math.min(
            desiredWorkers,
            width * height >= 4_000_000 || isMobile ? 2 : 4
          );
          for (let batchStart = 0; batchStart < desiredWorkers; batchStart += initBatchSize) {
            if (controls.isCancelled()) {
              throw new RenderCancelledError();
            }
            const batchPromises: Array<Promise<void>> = [];
            const batchEnd = Math.min(desiredWorkers, batchStart + initBatchSize);
            for (let i = batchStart; i < batchEnd; i++) {
              const w = new Worker(new URL('./workers/renderEncode.worker.ts', import.meta.url), {
                type: 'module',
              });
              spawned.push(w);
              activeWorkers.push(w);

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
                      msaaEnabled: activeMsaa,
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
                      targetKind: settings.targetKind ?? 'element',
                      targetGroupId: settings.targetGroupId,
                      groupCentroid: groupSummary?.centroid,
                      groupBoundingRadius: groupSummary?.boundingRadius,
                      isCameraDirector: settings.isCameraDirector,
                      durationSeconds: settings.durationSeconds,
                      startOffsetSeconds: settings.startOffsetSeconds,
                      lightingMode: settings.lightingMode,
                      gopKeyframeInterval,
                      encoderQueueLimit: plan.encoderQueueLimit,
                      isMobile,
                      isSoftwareGl,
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
          terminateWorkers(spawned);
          if (initErr instanceof RenderCancelledError || controls.isCancelled()) {
            throw new RenderCancelledError();
          }
          if (desiredWorkers > 2 && attempt < maxRecoveryAttempts) {
            maxParallelRetryWorkers = Math.max(2, Math.floor(desiredWorkers / 2));
            initFailedWithRecoverable = true;
          } else if (desiredWorkers <= 2 && initialCheckpoints.length === 0) {
            console.warn(
              '[OfflineRender] Worker GOP initialization fell back to single-context pipeline:',
              initErr
            );
            muxer.dispose();
            return null;
          } else {
            initFailedWithRecoverable = attempt < maxRecoveryAttempts;
            if (!initFailedWithRecoverable) {
              throw initErr;
            }
          }
        }

        if (initFailedWithRecoverable) {
          attempt += 1;
          recoveredFromReset = true;
          activeMsaa = false;
          continue;
        }

        prepMs = performance.now() - prepStartMs;
        emitParallelProgress('Frame Rendering', true);

        const attemptOutcome: { error: { err: Error; recoverable: boolean } | null } = {
          error: null,
        };
        let nextRangeIdx = 0;
        let finishedInAttempt = 0;
        const targetGopsInAttempt = pendingRanges.length;

        await new Promise<void>((resolveAttempt) => {
          let settled = false;
          let cancelPollTimer: ReturnType<typeof setInterval> | null = null;

          const stopCancelPoll = () => {
            if (cancelPollTimer !== null) {
              clearInterval(cancelPollTimer);
              cancelPollTimer = null;
            }
          };

          const finishAttempt = (err: Error | null, recoverable = false) => {
            if (settled) return;
            settled = true;
            stopCancelPoll();
            if (err) {
              attemptOutcome.error = { err, recoverable };
              for (const w of spawned) {
                try {
                  w.postMessage({ type: 'abort' });
                } catch {
                  // Ignore abort error
                }
              }
            }
            resolveAttempt();
          };

          cancelPollTimer = setInterval(() => {
            if (!settled && controls.isCancelled()) {
              finishAttempt(new RenderCancelledError(), false);
            }
          }, 40);

          const dispatchNext = async (w: Worker) => {
            try {
              await waitWithPauseAndCancel();
              await waitUntilTabVisible(controls.isCancelled);
              await waitWithPauseAndCancel();
            } catch (err) {
              finishAttempt(err instanceof Error ? err : new Error(String(err)), false);
              return;
            }

            if (settled || nextRangeIdx >= targetGopsInAttempt) return;
            const gop = pendingRanges[nextRangeIdx];
            const taskId = nextRangeIdx;
            nextRangeIdx += 1;
            w.postMessage({
              type: 'renderGop',
              taskId,
              startFrame: gop.startFrame,
              endFrame: gop.endFrame,
            });
          };

          for (let i = 0; i < spawned.length; i++) {
            const w = spawned[i];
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
                    contextLost?: boolean;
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

                const segment: RenderCheckpointSegment = {
                  startFrame: msg.startFrame,
                  endFrame: msg.endFrame,
                  encodedBytes: msg.encodedBytes,
                  chunks: msg.chunks,
                };

                completedStarts.add(msg.startFrame);
                checkpointSavedFrames += msg.endFrame - msg.startFrame;
                completedGops.set(msg.startFrame, segment);

                // Persist checkpoint before flushing/evicting from map
                if (controls.onGopCheckpoint) {
                  void Promise.resolve(controls.onGopCheckpoint(segment)).catch(() => {});
                }

                flushSequentialGops();
                finishedInAttempt += 1;
                emitParallelProgress('Encoding', true);

                if (finishedInAttempt >= targetGopsInAttempt) {
                  finishAttempt(null, false);
                } else {
                  void dispatchNext(w);
                }
              } else if (msg.type === 'error') {
                const isHidden =
                  typeof document !== 'undefined' && document.visibilityState === 'hidden';
                const recoverable = Boolean(msg.contextLost || isHidden);
                finishAttempt(
                  new RenderPhaseError(msg.phase ?? 'Frame Rendering', msg.message, {
                    jobId: controls.jobId,
                    workerName: msg.workerName ?? `RenderEncodeWorker-${i + 1}`,
                    frameIndex: msg.frameIndex,
                    elementId: settings.targetId,
                    filename: settings.filename,
                    stack: msg.stack,
                  }),
                  recoverable
                );
              }
            };

            w.onerror = (ev) => {
              const isHidden =
                typeof document !== 'undefined' && document.visibilityState === 'hidden';
              finishAttempt(
                new RenderPhaseError(
                  'Frame Rendering',
                  ev.message || `RenderEncodeWorker-${i + 1} crashed.`,
                  {
                    jobId: controls.jobId,
                    workerName: `RenderEncodeWorker-${i + 1}`,
                    elementId: settings.targetId,
                    filename: settings.filename,
                  }
                ),
                Boolean(isHidden || attempt < maxRecoveryAttempts)
              );
            };

            void dispatchNext(w);
          }
        });

        terminateWorkers(spawned);

        if (!attemptOutcome.error) {
          pendingRanges = [];
          break;
        }

        const { err, recoverable } = attemptOutcome.error;
        if (err instanceof RenderCancelledError || controls.isCancelled()) {
          throw new RenderCancelledError();
        }
        if (recoverable && attempt < maxRecoveryAttempts) {
          attempt += 1;
          recoveredFromReset = true;
          activeMsaa = false;
          renderedCount = checkpointSavedFrames;
          pendingRanges = gopRanges.filter((r) => !completedStarts.has(r.startFrame));
          emitParallelProgress('Preparation', true);
          continue;
        }
        throw err;
      }
    }

    await waitWithPauseAndCancel();
    flushSequentialGops();
    emitParallelProgress('Finalization', true);

    const finStart = performance.now();
    const { blob, byteSize } = muxer.finalize(codecCap.mimeType);
    const finalizeMs = performance.now() - finStart;
    muxer.dispose();

    const blobUrl = URL.createObjectURL(blob);
    const filename = sanitizeFilename(settings.filename, settings.format);
    const totalMs = performance.now() - startWallMs;
    updatePeakHeap();
    const peakHeapMB = (() => {
      const h = getHeapSnapshot();
      return h.usedBytes > 0 ? +(h.usedBytes / (1024 * 1024)).toFixed(2) : null;
    })();

    const telemetry: RenderJobTelemetry = {
      prepMs: Math.round(prepMs),
      evalMs: Math.round(workerEvalMs / Math.max(1, maxWorkerCountUsed)),
      renderMs: Math.round(workerRenderMs / Math.max(1, maxWorkerCountUsed)),
      readbackMs: 0,
      processingMs: 0,
      encodeMs: Math.round(workerEncodeMs / Math.max(1, maxWorkerCountUsed)),
      finalizeMs: Math.round(finalizeMs),
      totalMs: Math.round(totalMs),
      avgFrameMs: +(totalMs / Math.max(1, totalFrames)).toFixed(2),
      effectiveFps: +(totalFrames / Math.max(0.001, totalMs / 1000)).toFixed(2),
      peakHeapMB,
      readbackMode: maxWorkerCountUsed >= 2 ? 'parallel-gop' : 'zero-copy-videoframe',
      encoderMode: maxWorkerCountUsed >= 2 ? 'parallel-workers-webcodecs' : 'worker-webcodecs',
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
      byteSize,
      createdAt: new Date().toISOString(),
      telemetry,
    };
  } catch (err) {
    muxer.dispose();
    throw err;
  } finally {
    terminateWorkers(activeWorkers);
  }
}

export async function renderAnimationJob(
  worldScene: WorldScene | null,
  settings: RenderSettings,
  controls: RenderExecutionControls,
  onProgress: (progress: RenderJobProgress) => void,
  fallbackWorldConfig?: WorldConfig
): Promise<RenderJobResult> {
  const startWallMs = performance.now();
  const totalFrames = calculateTotalFrames(settings.durationSeconds, settings.fps);
  const perfMode: PerformanceMode = settings.performanceMode ?? 'performance';

  let ownedFallbackRenderer: THREE.WebGLRenderer | null = null;
  const createStandaloneRenderer = (w: number, h: number): THREE.WebGLRenderer => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const r = new THREE.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    return r;
  };
  const disposeStandaloneRenderer = () => {
    if (!ownedFallbackRenderer) return;
    try {
      const gl = ownedFallbackRenderer.getContext();
      ownedFallbackRenderer.dispose();
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore standalone renderer cleanup error
    }
    ownedFallbackRenderer = null;
  };

  let liveRenderer: THREE.WebGLRenderer;
  let detectedSoftwareGl = false;
  if (worldScene) {
    liveRenderer = worldScene.renderer;
    detectedSoftwareGl = worldScene.isSoftwareGl;
  } else {
    ownedFallbackRenderer = createStandaloneRenderer(64, 64);
    liveRenderer = ownedFallbackRenderer;
    try {
      const gl = liveRenderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
      detectedSoftwareGl = /SwiftShader|llvmpipe|Software|Subzero/i.test(rendererStr);
    } catch {
      detectedSoftwareGl = false;
    }
  }

  const sysCaps = detectSystemCapabilities(liveRenderer, detectedSoftwareGl);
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
    isMobile: sysCaps.isMobile,
    deviceMemoryGB: sysCaps.deviceMemoryGB,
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
      wakeLockActive: controls.isWakeLockActive?.(),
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
  let ownedOfflineSkyBgTex: THREE.Texture | null = null;
  let montageRasterizer: MontageRasterizer | null = null;
  let montageCompositeCanvas: OffscreenCanvas | null = null;
  let montageCompositeCtx: OffscreenCanvasRenderingContext2D | null = null;
  let montageOverlayTex: THREE.CanvasTexture | null = null;
  let montageOverlayGeo: THREE.PlaneGeometry | null = null;
  let montageOverlayMat: THREE.MeshBasicMaterial | null = null;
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
    worldScene?.setOfflineRenderBusy(true);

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

    // Resolve active HTML/CSS/JS Montage Layer (unless explicitly disabled via montageId: null)
    let resolvedMontage: MontageDescriptor | null = null;
    if (settings.montageId !== null) {
      if (settings.montageId) {
        resolvedMontage = MontageRegistry.getMontageById(settings.montageId);
        if (!resolvedMontage) {
          await MontageRegistry.refresh();
          resolvedMontage = MontageRegistry.getMontageById(settings.montageId);
        }
      } else {
        if (MontageRegistry.getSnapshot().lastUpdatedAt === 0) {
          await MontageRegistry.refresh();
        }
        resolvedMontage = MontageRegistry.getActiveMontage();
      }
    }
    const hasActiveMontage = Boolean(resolvedMontage);

    const allElementSummaries = WorldAPI.listElements();
    const isGroupTarget = settings.targetKind === 'group' && Boolean(settings.targetGroupId);
    const groupSummary: ElementGroupSummary | null =
      isGroupTarget && settings.targetGroupId
        ? WorldAPI.listGroups().find((g) => g.groupId === settings.targetGroupId) ?? null
        : null;

    if (isGroupTarget && (!groupSummary || groupSummary.activeCount === 0)) {
      throw new RenderPhaseError(
        'Preparation',
        `Target group "${settings.targetName}" (${settings.targetGroupId}) has no active elements.`,
        { jobId: controls.jobId, elementId: settings.targetId, filename: settings.filename }
      );
    }

    const targetSummary = isGroupTarget && groupSummary
      ? allElementSummaries.find((s) => s.active && s.groupId === groupSummary.groupId) ?? null
      : allElementSummaries.find((s) => s.id === settings.targetId && s.active) ?? null;

    if (!targetSummary) {
      throw new RenderPhaseError(
        'Preparation',
        `Target animation "${settings.targetName}" (${settings.targetId}) is no longer active.`,
        { jobId: controls.jobId, elementId: settings.targetId, filename: settings.filename }
      );
    }

    const liveCfg = worldScene
      ? worldScene.getWorldConfig()
      : cloneWorldConfig(fallbackWorldConfig ?? DEFAULT_WORLD_CONFIG);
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
            : Math.min(profile.msaaSamples, plan.recommendedMsaaSamples);
    const effectiveSamples = Math.min(requestedSamples, sysCaps.maxSamples);

    const manifests = WorldAPI.listManifests();
    const manifestExtrasById = extractManifestExtras(manifests);

    // 1. Launch AnimationEvalWorker for standard showcase, CinematicCamera, or NightBattle;
    // for any custom Camera Director plugin, bake poses directly from its ElementInstance without altering protocols.
    let precomputedPosesPromise: Promise<PrecomputedPoseTable | null> = Promise.resolve(null);
    const isCustomDirector =
      !isGroupTarget &&
      settings.isCameraDirector &&
      targetSummary.type !== 'cinematic-camera' &&
      targetSummary.type !== 'night-battle-cinematic' &&
      targetSummary.type !== 'twin-pole-opening' &&
      targetSummary.type !== 'river-city-film';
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
            aspect: width / height,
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
                  aspect: width / height,
                };
                return true;
              },
              getPose: () => ({
                position: { ...directorPose.position },
                target: { ...directorPose.target },
                fov: directorPose.fov,
                aspect: width / height,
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
          const evalEnv = {
            ...createEnvironmentForTime(
              settings.lightingMode,
              offlineCfg.lighting.nightEmissiveFactor
            ),
            viewportAspect: width / height,
          };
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
            targetKind: settings.targetKind ?? 'element',
            groupCentroid: groupSummary?.centroid,
            groupBoundingRadius: groupSummary?.boundingRadius,
            isCameraDirector: !isGroupTarget && settings.isCameraDirector,
            directorType: targetSummary.type,
            viewportAspect: width / Math.max(1, height),
            houseGroupLayout: targetSummary.settings?.houseGroupLayout ?? null,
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
    // Bypass worker-only Tier 1 when an HTML/CSS/JS montage overlay is active so DOM rasterization composites in one pass
    if (
      !hasActiveMontage &&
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
        isMobile: Boolean(sysCaps.isMobile),
        isSoftwareGl: sysCaps.isSoftwareGl,
        offlineCfg,
        codecCap,
        allElementSummaries,
        manifestExtrasById,
        targetSummary,
        groupSummary,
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
    let encoderFinalizeResolve: ((res: { blob: Blob; byteSize: number; finalizeMs: number }) => void) | null = null;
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
              | {
                  type: 'queueDrain';
                  encodedBytes: number;
                  encodeQueueSize: number;
                }
              | { type: 'finalized'; blob: Blob; byteSize: number; finalizeMs: number }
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
            } else if (msg.type === 'queueDrain') {
              encodedBytes = msg.encodedBytes;
              encoderQueueSize = msg.encodeQueueSize;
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
                blob: msg.blob,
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
            totalFrames,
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
        totalFrames,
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

      if (resolvedMontage) {
        montageCompositeCanvas = new OffscreenCanvas(width, height);
        montageCompositeCtx = montageCompositeCanvas.getContext('2d');
      }
    }

    if (resolvedMontage) {
      montageRasterizer = await MontageRasterizer.create(resolvedMontage, width, height);
    }

    if (!useZeroCopy && ownedFallbackRenderer) {
      ownedFallbackRenderer.setSize(width, height, false);
    }

    // 3. Build isolated offline Three.js scene
    const offlineScene = new THREE.Scene();
    ownedOfflineSkyBgTex = createSkyBackgroundTexture(
      offlineCfg.environment,
      offlineCfg.lighting.sunAzimuthDeg,
      offlineCfg.lighting.sunElevationDeg,
      offlineCfg.lighting.sunColor
    );
    offlineScene.background = ownedOfflineSkyBgTex;
    const fog = new THREE.FogExp2(
      new THREE.Color(offlineCfg.atmosphere.fogColor).getHex(),
      offlineCfg.atmosphere.fogDensity
    );
    offlineScene.fog = offlineCfg.atmosphere.fogEnabled ? fog : null;

    if (
      worldScene &&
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
      1520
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
    sunLight.shadow.camera.near = 40;
    sunLight.shadow.camera.far = 3600;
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
      Math.max(340, sunPos.y * 0.55),
      -sunPos.z * 0.72 + bal * 420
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
    offlineRiver = createRiver(aniso, {
      lightweightWater: Boolean(sysCaps.isMobile),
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
      castTreeShadows: !sysCaps.isMobile && offlineShadows,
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
        aspect: width / height,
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
      const isInactiveDirector =
        Boolean(summary.interaction?.isCameraDirector) &&
        (isGroupTarget || manifest.id !== settings.targetId);
      if (isInactiveDirector) continue;
      const isTargetDirector =
        !isGroupTarget &&
        manifest.id === settings.targetId &&
        Boolean(summary.interaction?.isCameraDirector);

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

      const isAnimated = isGroupTarget
        ? summary.groupId === settings.targetGroupId
        : Boolean(summary.animation?.hasAnimation) || isTargetDirector;
      offlineElements.push({
        manifest: manifestForFactory,
        summary,
        instance: inst,
        wrapper,
        isAnimated,
        isDirector: isTargetDirector,
        isInactiveDirector: false,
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

      if (montageRasterizer) {
        const initMontageCanvas = await montageRasterizer.renderFrameToCanvas(
          settings.startOffsetSeconds,
          targetSummary.animation?.durationSeconds ?? settings.startOffsetSeconds + settings.durationSeconds
        );
        montageOverlayTex = new THREE.CanvasTexture(initMontageCanvas);
        montageOverlayTex.flipY = false;
        montageOverlayTex.colorSpace = THREE.NoColorSpace;
        montageOverlayTex.minFilter = THREE.LinearFilter;
        montageOverlayTex.magFilter = THREE.LinearFilter;
        montageOverlayGeo = new THREE.PlaneGeometry(2, 2);
        montageOverlayMat = new THREE.MeshBasicMaterial({
          map: montageOverlayTex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        });
        const overlayMesh = new THREE.Mesh(montageOverlayGeo, montageOverlayMat);
        overlayMesh.renderOrder = 10;
        postScene.add(overlayMesh);
      }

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

      while (
        inFlightFrames > 0 &&
        adaptiveCtrl.shouldThrottleSubmission(inFlightFrames, encoderQueueSize)
      ) {
        emitProgress(encodedCount > 0 ? 'Encoding' : 'Frame Rendering');
        await new Promise<void>((r) => setTimeout(r, 12));
        await waitWithPauseAndCancel();
      }

      activeFrameIndex = frameIdx;
      const t = getFrameTimestampSeconds(frameIdx, settings.fps, settings.startOffsetSeconds);
      activeTimestampSeconds = t;

      // A. Animation Evaluation
      currentPhase = 'Animation Evaluation';
      const evalStart = performance.now();
      const env = {
        ...(settings.lightingMode === 'live'
          ? initialEnv
          : createEnvironmentForTime(
              settings.lightingMode,
              offlineCfg.lighting.nightEmissiveFactor
            )),
        viewportAspect: width / height,
      };

      offlineRiver.update(t, env.nightFactor);
      if (Math.abs(env.nightFactor - lastStaticNightFactor) > 1e-4) {
        lastStaticNightFactor = env.nightFactor;
        offlineRoads.updateNight(env.nightFactor);
        for (const el of staticElements) {
          if (el.isInactiveDirector) continue;
          if (isGroupTarget && el.summary.animation?.hasAnimation) continue;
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
        const activePose: CameraPose = !isGroupTarget && settings.isCameraDirector
          ? directorPose
          : isGroupTarget && groupSummary
            ? computeGroupShowcaseCamera(
                groupSummary.centroid,
                groupSummary.boundingRadius,
                t - settings.startOffsetSeconds,
                settings.durationSeconds
              )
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

      const activeTierShadows =
        offlineShadows && (!sunLight || sunLight.intensity >= 0.05);

      const montageTotalDuration =
        targetSummary.animation?.durationSeconds ??
        settings.startOffsetSeconds + settings.durationSeconds;

      if (useZeroCopy && offscreenRenderer && offscreenCanvas && encoderWorker) {
        let preRenderedMontageCanvas: HTMLCanvasElement | null = null;
        if (montageRasterizer && montageCompositeCanvas && montageCompositeCtx) {
          preRenderedMontageCanvas = await montageRasterizer.renderFrameToCanvas(
            t,
            montageTotalDuration
          );
        }

        offscreenRenderer.shadowMap.enabled = activeTierShadows;
        if (activeTierShadows) {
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

        let frameSource: OffscreenCanvas = offscreenCanvas;
        if (preRenderedMontageCanvas && montageCompositeCanvas && montageCompositeCtx) {
          montageCompositeCtx.clearRect(0, 0, width, height);
          montageCompositeCtx.drawImage(offscreenCanvas, 0, 0, width, height);
          montageCompositeCtx.drawImage(preRenderedMontageCanvas, 0, 0, width, height);
          frameSource = montageCompositeCanvas;
        }

        renderMs += performance.now() - renderStart;
        renderedCount += 1;
        processedCount += 1;

        const ptsUs = getFramePtsMicroseconds(frameIdx, settings.fps);
        const videoFrame = new VideoFrame(frameSource, {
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
          if (montageRasterizer && montageOverlayTex) {
            await montageRasterizer.renderFrameToCanvas(t, montageTotalDuration);
            montageOverlayTex.needsUpdate = true;
          }

          liveRenderer.setPixelRatio(1);
          liveRenderer.shadowMap.enabled = activeTierShadows;
          liveRenderer.shadowMap.autoUpdate = false;
          if (
            activeTierShadows &&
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
      const fin = await new Promise<{ blob: Blob; byteSize: number; finalizeMs: number }>(
        (resolve, reject) => {
          encoderFinalizeResolve = resolve;
          encoderFinalizeReject = reject;
          encoderWorker!.postMessage({ type: 'finalize' });
        }
      );
      finalizeMs = fin.finalizeMs;
      byteSize = fin.byteSize;
      blob = fin.blob;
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
    worldScene?.setOfflineRenderBusy(false);
    disposeStandaloneRenderer();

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
    ownedOfflineSkyBgTex?.dispose();
    sunLight?.shadow.map?.dispose();
    sceneRT?.dispose();
    outputRT?.dispose();
    postQuadGeo?.dispose();
    postMat?.dispose();
    montageOverlayTex?.dispose();
    montageOverlayGeo?.dispose();
    montageOverlayMat?.dispose();
    montageRasterizer?.dispose();
    montageCompositeCtx = null;
    montageCompositeCanvas = null;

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
