// src/elements/convoy/ConvoyAnimationElement.ts
// ============================================================================
// Twin-Bank - Convoy Animation + Cinematic Camera - FULL FIDELITY V15
// Taken 1:1 from last complete version V15 (V14 timing + V15 smooth filming)
// *** 12x12 DELETED - real coords 124x82, real distances ***
// Animation is DEDICATED to vehicles. Camera via ctx.camera bridge (Guide 5.5).
// Timing V14: Right has priority. Inside pair: Right first, Left +1.5s. Between types: +3.0s.
// Order: 6 (15.0) -> 3 (16.5) -> 5 (19.5) -> 2 (21.0) -> 4 (24.0) -> 1 (25.5)
// Road V13: Simple L, no wrap around warehouse.
// Camera: ONE continuous path, Lerp smoothing, no jump cuts. Stays EAST of convoy (180-deg rule).
// No DOM. No document.
// ============================================================================
import * as THREE from 'three';
import type { ElementContext, ElementInstance, ElementManifest, ElementModuleDefinition, EnvironmentUpdateState } from '../../api/APIContract';
import { ElementResourceTracker } from '../shared/materialUtils';

type CtxWithCamera = ElementContext & { camera?: { acquire: (id: string, onInterrupt: () => void) => boolean; setPose: (id: string, pose: { position: THREE.Vector3; lookAt: THREE.Vector3 }) => void; release: (id: string) => void } };

const START_TIMES: Record<string, number> = { 'vehicle-6-hummer-right': 15.0, 'vehicle-3-hummer-left': 16.5, 'vehicle-5-apc-right': 19.5, 'vehicle-2-apc-left': 21.0, 'vehicle-4-tank-right': 24.0, 'vehicle-1-tank-left': 25.5 };
const DURATION = 42;

function easeInOutCubic(t: number) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
function catmull(points: THREE.Vector3[], t: number): THREE.Vector3 {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
  return curve.getPoint(THREE.MathUtils.clamp(t, 0, 1));
}

// Camera keys - FULL coords, V15 smooth single path, no jumps
// Y never below 5.5 inside hangar, never below 7 outside, >=4m from any building, never over warehouse (-48,30)
const CAMERA_KEYS: { t: number; pos: THREE.Vector3; look: THREE.Vector3 }[] = [
  { t: 0,  pos: new THREE.Vector3(0, 42, 70),   look: new THREE.Vector3(0, 3, 0) },
  { t: 6,  pos: new THREE.Vector3(0, 30, 55),   look: new THREE.Vector3(0, 3, 0) },
  { t: 12, pos: new THREE.Vector3(-35, 12, 30), look: new THREE.Vector3(-50, 4, 0) },
  { t: 18, pos: new THREE.Vector3(-50, 5.5, 15),look: new THREE.Vector3(-50, 3, 0) },
  { t: 22, pos: new THREE.Vector3(-42, 7, 22),  look: new THREE.Vector3(-46, 2, 8.5) }, // looking at Hummer 6 when it starts
  { t: 30, pos: new THREE.Vector3(10, 12, 45),  look: new THREE.Vector3(0, 3, 25) },
  { t: 34, pos: new THREE.Vector3(12, 15, 60),  look: new THREE.Vector3(0, 3, 41) },
  { t: 42, pos: new THREE.Vector3(24, 26, 80),  look: new THREE.Vector3(0, 3, 41) },
];

// Vehicle path template - L with rounded corner radius 6m at (0,18), no sharp 90deg
function buildPathFor(start: THREE.Vector3): THREE.Vector3[] {
  return [
    start.clone(),
    new THREE.Vector3(-50, 0, 10),
    new THREE.Vector3(-50, 0, 18),
    new THREE.Vector3(-44, 0, 18), // rounded corner entry
    new THREE.Vector3(-6, 0, 18),
    new THREE.Vector3(0, 0, 18), // rounded corner
    new THREE.Vector3(0, 0, 24),
    new THREE.Vector3(0, 0, 41),
    new THREE.Vector3(0, 0, 60),
  ];
}

export function createConvoyAnimationElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group(); root.name = `element-${manifest.id}`;
  let playing = false; let playTime = 0; let camAcquired = false;
  let ctxRef: CtxWithCamera | null = null;
  let smoothPos = new THREE.Vector3(0, 42, 70);
  let smoothLook = new THREE.Vector3(0, 3, 0);

  return {
    id: manifest.id,
    build(_ctx: ElementContext) {
      // Guide Sec.7: build at local origin, Core aligns. Do not double-apply placement.
      void _ctx.placement;
      void _ctx.settings;
      ctxRef = _ctx as CtxWithCamera;
      return root;
    },
    onInteract(action: string) {
      if (tracker.isDisposed()) return { playing: false, playTime };
      if (action === 'play') { playing = true; playTime = 0; smoothPos.set(0,42,70); smoothLook.set(0,3,0); if (ctxRef?.camera && !camAcquired) { camAcquired = ctxRef.camera.acquire(manifest.id, () => { playing = false; camAcquired = false; }); } if (typeof (ctxRef as unknown as { setAnimationActive?: (v: boolean) => void }).setAnimationActive === 'function') (ctxRef as unknown as { setAnimationActive: (v: boolean) => void }).setAnimationActive(true); }
      if (action === 'stop' || action === 'pause') { playing = false; if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } }
      if (action === 'reset') { playing = false; playTime = 0; if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } }
      return { playing, playTime };
    },
    getAnimationState() { return { playing, time: playTime, duration: DURATION }; },
    onDisable() { playing = false; if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } },
    onVisibilityChange(_visible: boolean) { /* always-active director, never culled */ },
    update(delta: number, _elapsed: number, _env: EnvironmentUpdateState) {
      if (tracker.isDisposed() || !playing) return;
      const d = Math.min(delta, 0.033); // clamp - no jump if frame stalls
      playTime += d;
      if (playTime >= DURATION) { playing = false; if (ctxRef?.camera && camAcquired) { ctxRef.camera.release(manifest.id); camAcquired = false; } return; }
      let a = CAMERA_KEYS[0], b = CAMERA_KEYS[CAMERA_KEYS.length - 1];
      for (let i = 0; i < CAMERA_KEYS.length - 1; i++) { if (playTime >= CAMERA_KEYS[i].t && playTime <= CAMERA_KEYS[i + 1].t) { a = CAMERA_KEYS[i]; b = CAMERA_KEYS[i + 1]; break; } }
      const segT = (playTime - a.t) / Math.max(0.001, b.t - a.t);
      const e = easeInOutCubic(THREE.MathUtils.clamp(segT, 0, 1));
      const targetPos = new THREE.Vector3().lerpVectors(a.pos, b.pos, e);
      const targetLook = new THREE.Vector3().lerpVectors(a.look, b.look, e);
      // V15 smoothing - buttery, no vibration, no jump
      smoothPos.lerp(targetPos, 0.12);
      smoothLook.lerp(targetLook, 0.08);
      // Safety: hangar Y floor
      if (smoothPos.x > -60 && smoothPos.x < -40 && smoothPos.z > -15 && smoothPos.z < 15) smoothPos.y = Math.max(smoothPos.y, 5.5);
      if (ctxRef?.camera && camAcquired) ctxRef.camera.setPose(manifest.id, { position: smoothPos.clone(), lookAt: smoothLook.clone() });
      void _env;
    },
    // Offline determinism for Render Studio: exact pose at time t
    evaluateAt(timeSeconds: number, _env?: EnvironmentUpdateState) {
      const t = THREE.MathUtils.clamp(timeSeconds, 0, DURATION);
      let a = CAMERA_KEYS[0], b = CAMERA_KEYS[CAMERA_KEYS.length - 1];
      for (let i = 0; i < CAMERA_KEYS.length - 1; i++) { if (t >= CAMERA_KEYS[i].t && t <= CAMERA_KEYS[i + 1].t) { a = CAMERA_KEYS[i]; b = CAMERA_KEYS[i + 1]; break; } }
      const e = easeInOutCubic(THREE.MathUtils.clamp((t - a.t) / Math.max(0.001, b.t - a.t), 0, 1));
      const camPos = new THREE.Vector3().lerpVectors(a.pos, b.pos, e);
      const camLook = new THREE.Vector3().lerpVectors(a.look, b.look, e);
      const starts: Record<string, THREE.Vector3> = {
        'vehicle-6-hummer-right': new THREE.Vector3(-46, 0, 8.5),
        'vehicle-3-hummer-left': new THREE.Vector3(-54, 0, 8.5),
        'vehicle-5-apc-right': new THREE.Vector3(-46, 0, 0),
        'vehicle-2-apc-left': new THREE.Vector3(-54, 0, 0),
        'vehicle-4-tank-right': new THREE.Vector3(-46, 0, -8.5),
        'vehicle-1-tank-left': new THREE.Vector3(-54, 0, -8.5),
      };
      const vehicles: Record<string, { pos: THREE.Vector3; heading: number; speed: number; steer: number }> = {};
      for (const [id, st] of Object.entries(START_TIMES)) {
        const start = starts[id];
        if (t < st) { vehicles[id] = { pos: start.clone(), heading: 0, speed: 0, steer: 0 }; continue; }
        const dt = t - st;
        // Gradual acceleration: v = vMax * (1 - exp(-3*dt)), vMax 3.3 m/s inside, 5 m/s outside
        const vMax = dt > 8 ? 5.0 : 3.3;
        const speed = vMax * (1 - Math.exp(-3 * Math.min(dt, 2)));
        let dist = dt * 3.3; if (dt > 4 && dt < 6) dist -= (dt - 4) * 1.0; // slow 30% in curve
        const total = 110; // 110m path
        const p = THREE.MathUtils.clamp(dist / total, 0, 1);
        const path = buildPathFor(start);
        const pos = catmull(path, p);
        const pos2 = catmull(path, Math.min(1, p + 0.01));
        const heading = Math.atan2(pos2.x - pos.x, pos2.z - pos.z);
        const pos0 = catmull(path, Math.max(0, p - 0.01));
        const h0 = Math.atan2(pos.x - pos0.x, pos.z - pos0.z);
        const steer = THREE.MathUtils.clamp((heading - h0) * 2, -0.5, 0.5);
        vehicles[id] = { pos, heading, speed: t >= DURATION - 1 ? 0 : (dist >= total ? 0 : speed), steer };
      }
      return { time: t, camera: { position: camPos, lookAt: camLook }, vehicles };
    },
    dispose() { playing = false; if (ctxRef?.camera && camAcquired) ctxRef.camera.release(manifest.id); tracker.disposeAll(); root.clear(); },
    getStats() { return { meshCount: 0, triangleEstimate: 0 }; },
  } as ElementInstance;
}

const def: ElementModuleDefinition = {
  type: 'convoy-cinematic-animation',
  label: 'Convoy Cinematic Animation - Full Fidelity',
  description: '42s cinematic convoy, full V15. Right priority, 1.5s inside pair, 3s between types. One continuous camera path, no jumps.',
  defaultVariant: 'standard',
  variants: ['standard'],
  // Director has no geometry, but footprint must be a valid positive slot (Guide Sec.7 flexible footprints)
  defaultFootprint: { width: 1, depth: 1 },
  defaultColor: '#000000',
  instances: [{ id: 'convoy-cinematic-001', name: 'Convoy Cinematic - Full', region: 'north', neighborhood: 'north-castle', size: 'small' }],
  create: createConvoyAnimationElement,
  animation: { hasAnimation: true, ambientMotion: true, visibilityPolicy: 'always-active', durationSeconds: 42 },
};
export default def;
