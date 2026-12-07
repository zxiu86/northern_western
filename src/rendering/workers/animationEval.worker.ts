import { ElementSummary, PlacementAssignment, WorldPosition } from '../../api/APIContract';
import { CinematicTourSpline } from '../../elements/shared/CinematicTourPlanner';
import { evaluateNightBattleTimeline } from '../../elements/shared/nightBattle/NightBattleTimeline';
import { evaluateRiverCityFilmTimeline } from '../../elements/shared/riverCityFilm/RiverCityFilmTimeline';
import { evaluateTwinPoleTimeline } from '../../elements/shared/twinPole/TwinPoleTimeline';
import type { HouseGroupLayoutConfig } from '../../world/HouseGateSolver';
import {
  computeElementShowcaseCamera,
  computeGroupShowcaseCamera,
  getFrameTimestampSeconds,
} from '../RenderTimeline';

interface WorkerScope {
  onmessage: ((ev: MessageEvent<AnimationEvalRequest>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as WorkerScope;

export interface AnimationEvalInitMessage {
  type: 'init';
  targetKind?: 'element' | 'group';
  groupCentroid?: WorldPosition;
  groupBoundingRadius?: number;
  isCameraDirector: boolean;
  directorType?: string;
  viewportAspect?: number;
  houseGroupLayout?: HouseGroupLayoutConfig | null;
  elements: ElementSummary[];
  targetPlacement: PlacementAssignment;
  targetBoundingRadius: number;
  directorSpeed: number;
  tourDurationSeconds: number;
  durationSeconds: number;
  startOffsetSeconds: number;
  fps: number;
  totalFrames: number;
}

export type AnimationEvalRequest = AnimationEvalInitMessage | { type: 'dispose' };

const STRIDE = 7; // posX, posY, posZ, targetX, targetY, targetZ, fov

workerSelf.onmessage = (ev: MessageEvent<AnimationEvalRequest>) => {
  const msg = ev.data;
  if (msg.type === 'dispose') {
    return;
  }

  try {
    const startMs = performance.now();
    const poses = new Float64Array(msg.totalFrames * STRIDE);
    const viewportAspect = msg.viewportAspect && msg.viewportAspect > 0 ? msg.viewportAspect : 16 / 9;

    if (msg.isCameraDirector && msg.directorType === 'twin-pole-opening') {
      for (let i = 0; i < msg.totalFrames; i++) {
        const t = getFrameTimestampSeconds(i, msg.fps, msg.startOffsetSeconds);
        const state = evaluateTwinPoleTimeline(t);
        const base = i * STRIDE;
        poses[base] = state.camera.position.x;
        poses[base + 1] = state.camera.position.y;
        poses[base + 2] = state.camera.position.z;
        poses[base + 3] = state.camera.target.x;
        poses[base + 4] = state.camera.target.y;
        poses[base + 5] = state.camera.target.z;
        poses[base + 6] = state.camera.fov ?? 46;
      }
    } else if (msg.isCameraDirector && msg.directorType === 'river-city-film') {
      for (let i = 0; i < msg.totalFrames; i++) {
        const t = getFrameTimestampSeconds(i, msg.fps, msg.startOffsetSeconds);
        const state = evaluateRiverCityFilmTimeline(
          t,
          viewportAspect,
          msg.houseGroupLayout ?? null
        );
        const base = i * STRIDE;
        poses[base] = state.camera.position.x;
        poses[base + 1] = state.camera.position.y;
        poses[base + 2] = state.camera.position.z;
        poses[base + 3] = state.camera.target.x;
        poses[base + 4] = state.camera.target.y;
        poses[base + 5] = state.camera.target.z;
        poses[base + 6] = state.camera.fov ?? 46;
      }
    } else if (msg.isCameraDirector && msg.directorType === 'night-battle-cinematic') {
      for (let i = 0; i < msg.totalFrames; i++) {
        const t = getFrameTimestampSeconds(i, msg.fps, msg.startOffsetSeconds);
        const state = evaluateNightBattleTimeline(t);
        const base = i * STRIDE;
        poses[base] = state.camera.position.x;
        poses[base + 1] = state.camera.position.y;
        poses[base + 2] = state.camera.position.z;
        poses[base + 3] = state.camera.target.x;
        poses[base + 4] = state.camera.target.y;
        poses[base + 5] = state.camera.target.z;
        poses[base + 6] = state.camera.fov ?? 46;
      }
    } else if (msg.isCameraDirector) {
      const spline = new CinematicTourSpline(msg.elements);
      const speed = msg.directorSpeed || 1;
      const tourDur = Math.max(0.1, msg.tourDurationSeconds || 68);
      for (let i = 0; i < msg.totalFrames; i++) {
        const t = getFrameTimestampSeconds(i, msg.fps, msg.startOffsetSeconds);
        const sample = spline.sampleAtTime(t * speed, tourDur);
        const base = i * STRIDE;
        poses[base] = sample.position.x;
        poses[base + 1] = sample.position.y;
        poses[base + 2] = sample.position.z;
        poses[base + 3] = sample.target.x;
        poses[base + 4] = sample.target.y;
        poses[base + 5] = sample.target.z;
        poses[base + 6] = sample.fov;
      }
    } else if (msg.targetKind === 'group' && msg.groupCentroid) {
      const radius = msg.groupBoundingRadius ?? 22;
      for (let i = 0; i < msg.totalFrames; i++) {
        const t = getFrameTimestampSeconds(i, msg.fps, msg.startOffsetSeconds);
        const pose = computeGroupShowcaseCamera(
          msg.groupCentroid,
          radius,
          t - msg.startOffsetSeconds,
          msg.durationSeconds
        );
        const base = i * STRIDE;
        poses[base] = pose.position.x;
        poses[base + 1] = pose.position.y;
        poses[base + 2] = pose.position.z;
        poses[base + 3] = pose.target.x;
        poses[base + 4] = pose.target.y;
        poses[base + 5] = pose.target.z;
        poses[base + 6] = pose.fov ?? 45;
      }
    } else {
      for (let i = 0; i < msg.totalFrames; i++) {
        const t = getFrameTimestampSeconds(i, msg.fps, msg.startOffsetSeconds);
        const pose = computeElementShowcaseCamera(
          msg.targetPlacement,
          t - msg.startOffsetSeconds,
          msg.durationSeconds,
          msg.targetBoundingRadius
        );
        const base = i * STRIDE;
        poses[base] = pose.position.x;
        poses[base + 1] = pose.position.y;
        poses[base + 2] = pose.position.z;
        poses[base + 3] = pose.target.x;
        poses[base + 4] = pose.target.y;
        poses[base + 5] = pose.target.z;
        poses[base + 6] = pose.fov ?? 42;
      }
    }

    workerSelf.postMessage(
      {
        type: 'ready',
        posesBuffer: poses.buffer,
        stride: STRIDE,
        totalFrames: msg.totalFrames,
        evalTimeMs: performance.now() - startMs,
      },
      [poses.buffer]
    );
  } catch (err) {
    workerSelf.postMessage({
      type: 'error',
      workerName: 'AnimationEvalWorker',
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
  }
};
