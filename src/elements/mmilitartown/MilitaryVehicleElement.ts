// src/elements/military/MilitaryVehicleElement.ts
// Twin-Bank - Vehicles SEPARATE from Base. Each vehicle knows its programmed slot.
// No DOM. Pure Three.js. Wheels are Children of vehicle Group (fix for floating wheels bug).
// Vehicle does NOT create its own slot - it reads slot from settings.slotPos (set by Assist / Convoy).
// If slotPos missing, it builds at local origin and Core places it via ctx.placement.
import * as THREE from 'three';
import type { ElementContext, ElementInstance, ElementManifest, ElementModuleDefinition, ElementSeedBlueprint } from '../../api/APIContract';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

type VType = 'hummer' | 'apc' | 'tank';
const WHEEL_R: Record<VType, number> = { hummer: 0.045, apc: 0.045, tank: 0.035 };

function stdMat(tracker: ElementResourceTracker, color: string, rough = 0.85, metal = 0) {
  return tracker.trackMat(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
}

export function createMilitaryVehicleElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;
  let wheels: THREE.Mesh[] = [];
  let frontWheels: THREE.Mesh[] = [];
  let body: THREE.Group | null = null;
  let speed = 0; let distance = 0;
  let meshCount = 0; let triangleEstimate = 0;

  const type = (manifest as any).vehicleType as VType || 'hummer';
  const slotPos = (manifest as any).slotPos as { x: number; z: number; rotY?: number } | undefined;
  const slotId = (manifest as any).slotId as string | undefined;

  return {
    id: manifest.id,
    build(ctx: ElementContext): THREE.Group {
      const g = new THREE.Group();
      g.name = `vehicle-${manifest.id}`;
      // Place at programmed slot if provided (from Base slots)
      if (slotPos) { g.position.set(slotPos.x, 0, slotPos.z); g.rotation.y = slotPos.rotY ?? 0; }
      g.userData = { vehicleType: type, slotId, isMilitaryVehicle: true };

      const camo = stdMat(tracker, '#4a5230', 0.85);
      const camo2 = stdMat(tracker, '#3a4228', 0.85);
      const dark = stdMat(tracker, '#2a2d26', 0.9);
      const glass = stdMat(tracker, '#1e2a33', 0.2, 0.7);
      const steel = stdMat(tracker, '#4a4d52', 0.6, 0.4);
      const tireMat = stdMat(tracker, '#1a1a1a', 0.95);
      const hubMat = stdMat(tracker, '#555555', 0.6, 0.4);

      wheels = []; frontWheels = [];

      const addWheel = (x: number, y: number, z: number, r: number, isFront: boolean) => {
        const w = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(r, r, 0.025, 12)), tireMat);
        w.rotation.z = Math.PI / 2; // axle along X
        // Pivot group for steering (front wheels)
        if (isFront) {
          const pivot = new THREE.Group(); pivot.position.set(x, y, z); pivot.add(w); w.position.set(0, 0, 0);
          g.add(pivot); frontWheels.push(w); (w as any).steerPivot = pivot; wheels.push(w);
        } else { w.position.set(x, y, z); g.add(w); wheels.push(w); }
        const hub = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(r * 0.45, r * 0.45, 0.028, 8)), hubMat);
        hub.rotation.z = Math.PI / 2; hub.position.set(x, y, z); g.add(hub);
        return w;
      };

      if (type === 'hummer') {
        // Body 0.48 x 0.18 x 0.20 local (4.8m x 1.8m x 2.0m)
        const lower = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.20, 0.10, 0.48)), camo); lower.position.y = 0.10; g.add(lower);
        const cab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.09, 0.28)), camo2); cab.position.set(0, 0.19, -0.02); g.add(cab);
        const windshield = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.06, 0.02)), glass); windshield.position.set(0, 0.19, -0.17); windshield.rotation.x = -0.3; g.add(windshield);
        const grille = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.06, 0.02)), dark); grille.position.set(0, 0.09, 0.25); g.add(grille);
        const rack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.02, 0.30)), steel); rack.position.set(0, 0.245, 0.02); g.add(rack);
        const antenna = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.003, 0.003, 0.20, 4)), steel); antenna.position.set(0.07, 0.34, -0.12); g.add(antenna);
        // 4 wheels, front = +Z (south, facing gate)
        addWheel(-0.11, 0.045, 0.15, 0.045, true); addWheel(0.11, 0.045, 0.15, 0.045, true);
        addWheel(-0.11, 0.045, -0.15, 0.045, false); addWheel(0.11, 0.045, -0.15, 0.045, false);
        // Spare
        const spare = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12)), tireMat); spare.rotation.x = Math.PI / 2; spare.position.set(0, 0.12, -0.26); g.add(spare);
      } else if (type === 'apc') {
        const hull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.18, 0.75)), camo); hull.position.y = 0.14; g.add(hull);
        const nose = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.26, 0.10, 0.12)), camo2); nose.position.set(0, 0.11, 0.40); nose.rotation.x = 0.4; g.add(nose);
        const turret = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 10)), camo2); turret.position.set(0, 0.26, 0.02); g.add(turret);
        const gun = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 6)), steel); gun.rotation.x = Math.PI / 2; gun.position.set(0, 0.28, 0.14); g.add(gun);
        // 8 wheels
        for (const z of [0.26, 0.09, -0.09, -0.26]) { addWheel(-0.15, 0.045, z, 0.045, z > 0); addWheel(0.15, 0.045, z, 0.045, z > 0); }
      } else { // tank
        // Tracks
        for (const side of [-1, 1]) {
          const track = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.10, 0.65)), dark); track.position.set(side * 0.16, 0.05, 0); g.add(track);
          const cover = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.02, 0.65)), camo2); cover.position.set(side * 0.16, 0.11, 0); g.add(cover);
          // 5 road wheels per side, inside track - Children of vehicle, never floating
          for (let i = 0; i < 5; i++) { const z = -0.24 + i * 0.12; const w = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 10)), hubMat); w.rotation.z = Math.PI / 2; w.position.set(side * 0.16, 0.035, z); g.add(w); wheels.push(w); }
        }
        const hull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.10, 0.60)), camo); hull.position.y = 0.15; g.add(hull);
        const turret = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.09, 0.32)), camo2); turret.position.set(0, 0.245, -0.04); g.add(turret);
        const barrel = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.45, 8)), steel); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.26, 0.34); g.add(barrel);
        const mg = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 6)), steel); mg.rotation.x = Math.PI / 2; mg.position.set(0.08, 0.31, 0.05); g.add(mg);
      }

      body = g; root.add(g);
      enableCastReceiveShadows(root);
      const skip = new Set<THREE.Object3D>();
      for (const w of wheels) {
        skip.add(w);
        const pivot = (w as any).steerPivot as THREE.Object3D | undefined;
        if (pivot) skip.add(pivot);
      }
      mergeStaticMeshesByMaterial(g, { tracker, skipObjects: skip });
      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;
      // Expose API for ConvoyAnimationElement: setSpeed, setSteer, getWheels
      (g as any).setDrive = (s: number, steer: number) => { speed = s; (g as any).steer = steer; };
      (g as any).getSpeed = () => speed;
      return root;
    },
    update(delta: number, _elapsed: number) {
      if (tracker.isDisposed() || !body) return;
      // Physics: wheel rotation from actual distance. If speed==0, no rotation.
      const r = WHEEL_R[type];
      const rot = (speed * delta) / r;
      for (const w of wheels) { w.rotation.x += rot; }
      // Steering: front wheels yaw
      const steer = (body as any).steer ?? 0;
      for (const w of frontWheels) { const p = (w as any).steerPivot as THREE.Group; if (p) p.rotation.y += (steer - p.rotation.y) * Math.min(1, delta * 6); }
      // Suspension: tiny vertical bob while moving, heavier for tank
      if (speed > 0.01) {
        distance += speed * delta;
        const amp = type === 'tank' ? 0.004 : 0.003;
        body.position.y = Math.sin(distance * 18) * amp;
        // Pitch on accel/brake is handled by Convoy (it lerps rotation.x), we only bob here
      } else { body.position.y += (0 - body.position.y) * Math.min(1, delta * 8); }
    },
    dispose() { wheels = []; frontWheels = []; body = null; tracker.disposeAll(); root.clear(); },
    getStats() { return { meshCount, triangleEstimate }; },
    // For Convoy: allows external animation to drive this vehicle
    setDrive(s: number, steer: number) { speed = s; if (body) (body as any).steer = steer; },
  } as ElementInstance;
}

const def: ElementModuleDefinition = {
  type: 'military-vehicle',
  label: 'Military Vehicle (Hummer / APC / Tank)',
  description: 'Separate vehicle element. Knows its programmed hangar slot. Animation is owned by ConvoyAnimationElement.',
  defaultVariant: 'standard',
  variants: ['hummer', 'apc', 'tank'],
  defaultFootprint: { width: 1.2, depth: 1.2 },
  defaultColor: '#4a5230',
  instances: [
    { id: 'vehicle-6-hummer-right', name: 'Hummer 6 Right', region: 'north', neighborhood: 'north-castle', size: 'medium', vehicleType: 'hummer', slotId: 'slot-6', slotPos: { x: -4.6, z: 0.85 } },
    { id: 'vehicle-3-hummer-left', name: 'Hummer 3 Left', region: 'north', neighborhood: 'north-castle', size: 'medium', vehicleType: 'hummer', slotId: 'slot-3', slotPos: { x: -5.4, z: 0.85 } },
    { id: 'vehicle-5-apc-right', name: 'APC 5 Right', region: 'north', neighborhood: 'north-castle', size: 'medium', vehicleType: 'apc', slotId: 'slot-5', slotPos: { x: -4.6, z: 0.0 } },
    { id: 'vehicle-2-apc-left', name: 'APC 2 Left', region: 'north', neighborhood: 'north-castle', size: 'medium', vehicleType: 'apc', slotId: 'slot-2', slotPos: { x: -5.4, z: 0.0 } },
    { id: 'vehicle-4-tank-right', name: 'Tank 4 Right', region: 'north', neighborhood: 'north-castle', size: 'medium', vehicleType: 'tank', slotId: 'slot-4', slotPos: { x: -4.6, z: -0.85 } },
    { id: 'vehicle-1-tank-left', name: 'Tank 1 Left', region: 'north', neighborhood: 'north-castle', size: 'medium', vehicleType: 'tank', slotId: 'slot-1', slotPos: { x: -5.4, z: -0.85 } },
  ] as unknown as ElementSeedBlueprint[],
  create: createMilitaryVehicleElement,
  animation: { hasAnimation: true, ambientMotion: true, visibilityPolicy: 'cull-when-offscreen', durationSeconds: 0 },
};
export default def;
