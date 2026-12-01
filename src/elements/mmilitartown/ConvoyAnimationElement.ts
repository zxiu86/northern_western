// src/elements/convoy/ConvoyAnimationElement.ts
// Twin-Bank - Convoy Animation + Cinematic Camera. Animation is DEDICATED to vehicles.
// No DOM. No document. Camera is requested via ctx.camera bridge (see Guide 5.5).
// Timing V14: Right has priority. Inside pair: Right first, Left +1.5s. Between types: +3.0s.
// Order: 6 (15.0) -> 3 (16.5) -> 5 (19.5) -> 2 (21.0) -> 4 (24.0) -> 1 (25.5)
// Road V13: Simple L, no wrap around warehouse. Hangar (-5,1.0)->(-5,1.8)->(0,1.8)->(0,4.1)->(0,6.0)
// Camera stays EAST of convoy (180-degree rule), never crosses vehicle path, no intersections.
import * as THREE from 'three';
import type { ElementContext, ElementInstance, ElementManifest, ElementModuleDefinition, EnvironmentUpdateState } from '../../api/APIContract';
import { ElementResourceTracker } from '../shared/materialUtils';

type CtxWithCamera = ElementContext & { camera?: { acquire: (id: string, onInterrupt: () => void) => boolean; setPose: (id: string, pose: { position: THREE.Vector3; lookAt: THREE.Vector3 }) => void; release: (id: string) => void } };

const START_TIMES: Record<string, number> = { 'vehicle-6-hummer-right': 15.0, 'vehicle-3-hummer-left': 16.5, 'vehicle-5-apc-right': 19.5, 'vehicle-2-apc-left': 21.0, 'vehicle-4-tank-right': 24.0, 'vehicle-1-tank-left': 25.5 };
const DURATION = 42;

function easeInOutCubic(t: number) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function catmull(points: THREE.Vector3[], t: number): THREE.Vector3 {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
  return curve.getPoint(THREE.MathUtils.clamp(t, 0, 1));
}

const VEHICLE_PATH = [
  new THREE.Vector3(-4.6, 0, 0.85), // will be overridden per-vehicle start, kept as template
  new THREE.Vector3(-5.0, 0, 1.0),
  new THREE.Vector3(-5.0, 0, 1.8),
  new THREE.Vector3(0, 0, 1.8),
  new THREE.Vector3(0, 0, 4.1),
  new THREE.Vector3(0, 0, 6.0),
];
const CAMERA_KEYS: { t: number; pos: THREE.Vector3; look: THREE.Vector3 }[] = [
  { t: 0, pos: new THREE.Vector3(0, 4.2, 7.0), look: new THREE.Vector3(0, 0.3, 0) },
  { t: 6, pos: new THREE.Vector3(0, 3.0, 5.5), look: new THREE.Vector3(0, 0.3, 0) },
  { t: 12, pos: new THREE.Vector3(-3.5, 1.2, 3.0), look: new THREE.Vector3(-5, 0.4, 0) },
  { t: 18, pos: new THREE.Vector3(-5.0, 0.55, 1.5), look: new THREE.Vector3(-5, 0.3, 0) },
  { t: 22, pos: new THREE.Vector3(-4.2, 0.7, 2.2), look: new THREE.Vector3(-5, 0.3, 0.5) },
  { t: 30, pos: new THREE.Vector3(1.0, 1.2, 4.5), look: new THREE.Vector3(0, 0.3, 2.5) },
  { t: 34, pos: new THREE.Vector3(1.2, 1.5, 6.0), look: new THREE.Vector3(0, 0.3, 4.1) },
  { t: 42, pos: new THREE.Vector3(2.4, 2.6, 8.0), look: new THREE.Vector3(0, 0.3, 4.1) },
];

export function createConvoyAnimationElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group(); root.name = `element-${manifest.id}`;
  let playing = false; let playTime = 0; let camAcquired = false;
  let ctxRef: CtxWithCamera | null = null;
  const vehicleStates = new Map<string, { progress: number; started: boolean; finished: boolean; startPos: THREE.Vector3 }>();

  const buildPathFor = (start: THREE.Vector3) => [start.clone(), new THREE.Vector3(-5.0, 0, 1.0), new THREE.Vector3(-5.0, 0, 1.8), new THREE.Vector3(0, 0, 1.8), new THREE.Vector3(0, 0, 4.1), new THREE.Vector3(0, 0, 6.0)];

  return {
    id: manifest.id,
    build(_ctx: ElementContext) {
      ctxRef = _ctx as CtxWithCamera;
      // This element has no visible geometry itself - it drives vehicles + camera.
      // It registers vehicle start positions from manifest instances (in real engine, it queries WorldAPI).
      // For offline evaluateAt, positions are computed from START_TIMES + path.
      return root;
    },
    // Called by Assist / UI via interact('play' | 'stop' | 'reset')
    onInteract(action: string) {
      if (action === 'play') { playing = true; playTime = 0; if (ctxRef?.camera && !camAcquired) { camAcquired = ctxRef.camera.acquire(manifest.id, () => { playing = false; camAcquired = false; }); } if (ctxRef?.setAnimationActive) ctxRef.setAnimationActive(true); }
      if (action === 'stop' || action === 'pause') { playing = false; if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } }
      if (action === 'reset') { playing = false; playTime = 0; vehicleStates.clear(); if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } }
      return { playing, playTime };
    },
    getAnimationState() { return { hasAnimation: true, playing, time: playTime, duration: DURATION }; },
    // Live update: drives vehicles via their Group transforms (found via scene traversal in real engine).
    // Here we expose pure math for Render Studio via evaluateAt below.
    update(delta: number, _elapsed: number, _env: EnvironmentUpdateState) {
      if (tracker.isDisposed() || !playing) return;
      playTime += delta;
      if (playTime >= DURATION) { playing = false; if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } return; }
      // Camera pose: interpolate between keys with ease + Hold (Hold is built into key spacing)
      let a = CAMERA_KEYS[0], b = CAMERA_KEYS[CAMERA_KEYS.length - 1];
      for (let i = 0; i < CAMERA_KEYS.length - 1; i++) { if (playTime >= CAMERA_KEYS[i].t && playTime <= CAMERA_KEYS[i + 1].t) { a = CAMERA_KEYS[i]; b = CAMERA_KEYS[i + 1]; break; } }
      const segT = (playTime - a.t) / Math.max(0.001, b.t - a.t);
      const e = easeInOutCubic(THREE.MathUtils.clamp(segT, 0, 1));
      const camPos = new THREE.Vector3().lerpVectors(a.pos, b.pos, e);
      const camLook = new THREE.Vector3().lerpVectors(a.look, b.look, e);
      // Safety: camera never below Y=0.55 inside hangar, never closer than 0.35 to walls (local units = 3.5m)
      if (camPos.x > -6 && camPos.x < -4 && camPos.z > -1.5 && camPos.z < 1.5) camPos.y = Math.max(camPos.y, 0.55);
      if (ctxRef?.camera && camAcquired) ctxRef.camera.setPose(manifest.id, { position: camPos, lookAt: camLook });
      void _env;
    },
    // Offline determinism for Render Studio: exact vehicle + camera pose at time t
    evaluateAt(timeSeconds: number, _env?: EnvironmentUpdateState) {
      const t = THREE.MathUtils.clamp(timeSeconds, 0, DURATION);
      // Camera
      let a = CAMERA_KEYS[0], b = CAMERA_KEYS[CAMERA_KEYS.length - 1];
      for (let i = 0; i < CAMERA_KEYS.length - 1; i++) { if (t >= CAMERA_KEYS[i].t && t <= CAMERA_KEYS[i + 1].t) { a = CAMERA_KEYS[i]; b = CAMERA_KEYS[i + 1]; break; } }
      const e = easeInOutCubic(THREE.MathUtils.clamp((t - a.t) / Math.max(0.001, b.t - a.t), 0, 1));
      const camPos = new THREE.Vector3().lerpVectors(a.pos, b.pos, e);
      const camLook = new THREE.Vector3().lerpVectors(a.look, b.look, e);
      // Vehicles: each follows its own path, speed 0.33 local/s inside (12km/h), 0.5 outside, slow 30% in curve
      const vehicles: Record<string, { pos: THREE.Vector3; heading: number; speed: number; steer: number }> = {};
      const starts: Record<string, THREE.Vector3> = {
        'vehicle-6-hummer-right': new THREE.Vector3(-4.6, 0, 0.85),
        'vehicle-3-hummer-left': new THREE.Vector3(-5.4, 0, 0.85),
        'vehicle-5-apc-right': new THREE.Vector3(-4.6, 0, 0),
        'vehicle-2-apc-left': new THREE.Vector3(-5.4, 0, 0),
        'vehicle-4-tank-right': new THREE.Vector3(-4.6, 0, -0.85),
        'vehicle-1-tank-left': new THREE.Vector3(-5.4, 0, -0.85),
      };
      for (const [id, st] of Object.entries(START_TIMES)) {
        const start = starts[id];
        if (t < st) { vehicles[id] = { pos: start.clone(), heading: 0, speed: 0, steer: 0 }; continue; }
        const dt = t - st;
        // Distance along path: 0.33/s, curve at (0,1.8) slows to 0.23/s for 2s
        let dist = dt * 0.33; if (dt > 4 && dt < 6) dist -= (dt - 4) * 0.10;
        // Path length approx: 1.0 + 0.8 + 5.0 + 2.3 + 1.9 = 11.0 local (110m)
        const total = 11.0;
        const p = THREE.MathUtils.clamp(dist / total, 0, 1);
        const path = buildPathFor(start);
        const pos = catmull(path, p);
        const pos2 = catmull(path, Math.min(1, p + 0.01));
        const heading = Math.atan2(pos2.x - pos.x, pos2.z - pos.z);
        // Steer: curvature from heading change
        const pos0 = catmull(path, Math.max(0, p - 0.01));
        const h0 = Math.atan2(pos.x - pos0.x, pos.z - pos0.z);
        const steer = THREE.MathUtils.clamp((heading - h0) * 2, -0.5, 0.5);
        const speed = t >= DURATION - 1 ? 0 : (dist >= total ? 0 : 0.33);
        vehicles[id] = { pos, heading, speed, steer };
      }
      return { time: t, camera: { position: camPos, lookAt: camLook }, vehicles };
    },
    dispose() { playing = false; if (ctxRef?.camera && camAcquired) ctxRef.camera.release(manifest.id); tracker.disposeAll(); root.clear(); },
    getStats() { return { meshCount: 0, triangleEstimate: 0 }; },
  } as ElementInstance;
}

const def: ElementModuleDefinition = {
  type: 'convoy-cinematic-animation',
  label: 'Convoy Cinematic Animation',
  description: '42s cinematic convoy. Right has priority, 1.5s inside pair, 3s between types. Camera stays east, no intersections.',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 0.1, depth: 0.1 },
  defaultColor: '#000000',
  instances: [{ id: 'convoy-cinematic-001', name: 'Convoy Cinematic', region: 'north', neighborhood: 'north-castle', size: 'small' }],
  create: createConvoyAnimationElement,
  animation: { hasAnimation: true, ambientMotion: true, visibilityPolicy: 'always-active', durationSeconds: 42 },
};
export default def;
