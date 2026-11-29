// src/elements/military/MilitaryVehicleElement.ts
// ============================================================================
// Twin-Bank - Vehicles SEPARATE from Base - FULL FIDELITY V15
// Taken 1:1 from last complete version V15, adapted to Element contract.
// *** 12x12 DELETED - real vehicle sizes in meters, no downscaling ***
// Each vehicle knows its programmed hangar slot (from Base slots).
// Animation is OWNED by ConvoyAnimationElement, not by vehicle.
// No DOM. Pure Three.js. Wheels are Children of vehicle Group (floating wheels fix).
// ============================================================================
import * as THREE from 'three';
import type { ElementContext, ElementInstance, ElementManifest, ElementModuleDefinition } from '../../api/APIContract';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';

type VType = 'hummer' | 'apc' | 'tank';
const WHEEL_R: Record<VType, number> = { hummer: 0.45, apc: 0.45, tank: 0.35 };

function M(tracker: ElementResourceTracker, color: string, rough = 0.85, metal = 0) {
  return tracker.trackMat(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
}
function box(tracker: ElementResourceTracker, w: number, h: number, d: number, mat: THREE.Material) {
  return new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
}

export function createMilitaryVehicleElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;
  let wheels: THREE.Mesh[] = [];
  let frontWheels: THREE.Mesh[] = [];
  let body: THREE.Group | null = null;
  let speed = 0; let distance = 0;
  let meshCount = 0;

  // Guide Sec.3 Style B: custom params come via settings, NOT via extra manifest top-level fields.
  // create() reads manifest.settings (Assist Hub / instances[].settings). build() re-reads ctx.settings (authoritative).
  // Fallback to legacy top-level fields only for backward compat, never as primary source.
  const manifestSettings = ((manifest as unknown as { settings?: Record<string, unknown> }).settings ?? {}) as Record<string, unknown>;
  const typeFromManifest = (manifestSettings.vehicleType as VType) || ((manifest as unknown as { vehicleType?: VType }).vehicleType) || 'hummer';
  const slotPosFromManifest = (manifestSettings.slotPos as { x: number; z: number; rotY?: number } | undefined) || ((manifest as unknown as { slotPos?: { x: number; z: number; rotY?: number } }).slotPos);
  const slotIdFromManifest = (manifestSettings.slotId as string | undefined) || ((manifest as unknown as { slotId?: string }).slotId);
  const type = typeFromManifest;
  const slotPos = slotPosFromManifest;
  const slotId = slotIdFromManifest;

  return {
    id: manifest.id,
    build(ctx: ElementContext): THREE.Group {
      // Authoritative params: ctx.settings (Guide Sec.3 - like ctx.settings.color in GardenTree example)
      const s = (ctx.settings ?? {}) as Record<string, unknown>;
      const effType = (s.vehicleType as VType) || type;
      const effSlotPos = (s.slotPos as { x: number; z: number; rotY?: number } | undefined) || slotPos;
      const effSlotId = (s.slotId as string | undefined) || slotId;
      // Respect placement: build at local origin, Core aligns. Do not double-apply.
      void ctx.placement;
      const g = new THREE.Group();
      g.name = `vehicle-${manifest.id}`;
      // Place at PROGRAMMED slot if provided - from Base slots, full coords
      if (effSlotPos) { g.position.set(effSlotPos.x, 0, effSlotPos.z); g.rotation.y = effSlotPos.rotY ?? 0; }
      g.userData = { vehicleType: effType, slotId: effSlotId, isMilitaryVehicle: true };

      const camo = M(tracker, '#4a5230', 0.85);
      const camo2 = M(tracker, '#3a4228', 0.85);
      const camo3 = M(tracker, '#5a5a3a', 0.85);
      const dark = M(tracker, '#2a2d26', 0.9);
      const glass = M(tracker, '#1e2a33', 0.2, 0.7);
      const steel = M(tracker, '#4a4d52', 0.6, 0.4);
      const tireMat = M(tracker, '#1a1a1a', 0.95);
      const hubMat = M(tracker, '#555555', 0.6, 0.4);
      const lightMat = M(tracker, '#fff7cc', 0.3, 0.2);
      const redMat = M(tracker, '#a02020', 0.7);

      wheels = []; frontWheels = [];

      const addWheel = (x: number, y: number, z: number, r: number, isFront: boolean) => {
        const w = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(r, r, 0.25, 14)), tireMat);
        w.rotation.z = Math.PI / 2;
        if (isFront) {
          const pivot = new THREE.Group(); pivot.position.set(x, y, z); pivot.add(w); w.position.set(0,0,0);
          g.add(pivot); frontWheels.push(w); w.userData.steerPivot = pivot; wheels.push(w);
        } else { w.position.set(x, y, z); g.add(w); wheels.push(w); }
        const hub = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(r*0.45, r*0.45, 0.28, 8)), hubMat);
        hub.rotation.z = Math.PI/2; hub.position.set(x, y, z); g.add(hub);
        return w;
      };

      if (effType === 'hummer') {
        // FULL: 4.8m x 2.0m x 1.9m, V6 spec - 2 Hummers
        const lower = box(tracker, 2.0, 1.0, 4.8, camo); lower.position.y = 1.0; g.add(lower);
        // Hood slope
        const hood = box(tracker, 1.8, 0.5, 1.2, camo2); hood.position.set(0, 1.35, 1.8); hood.rotation.x = 0.15; g.add(hood);
        const cab = box(tracker, 1.8, 0.9, 2.8, camo2); cab.position.set(0, 1.95, -0.2); g.add(cab);
        // Roof
        const roof = box(tracker, 1.85, 0.12, 2.9, camo); roof.position.set(0, 2.45, -0.2); g.add(roof);
        // Windows - 4 sides
        const wsF = box(tracker, 1.6, 0.6, 0.08, glass); wsF.position.set(0, 2.0, 1.25); wsF.rotation.x = -0.25; g.add(wsF);
        const wsR = box(tracker, 1.6, 0.6, 0.08, glass); wsR.position.set(0, 2.0, -1.65); g.add(wsR);
        for (const sx of [-1,1]) {
          const ws = box(tracker, 0.08, 0.6, 2.4, glass); ws.position.set(sx*0.95, 2.0, -0.2); g.add(ws);
        }
        // Grille + headlights
        const grille = box(tracker, 1.6, 0.6, 0.08, dark); grille.position.set(0, 0.95, 2.45); g.add(grille);
        for (const sx of [-1,1]) {
          const hl = box(tracker, 0.4, 0.3, 0.05, lightMat); hl.position.set(sx*0.6, 1.15, 2.48); g.add(hl);
          const tl = box(tracker, 0.35, 0.25, 0.05, redMat); tl.position.set(sx*0.6, 1.1, -2.45); g.add(tl);
        }
        // Bumpers
        const bf = box(tracker, 2.1, 0.35, 0.3, dark); bf.position.set(0, 0.6, 2.5); g.add(bf);
        const br = bf.clone(); br.position.set(0, 0.6, -2.5); g.add(br);
        // Roof rack + antenna + spare
        const rack = box(tracker, 1.6, 0.08, 3.0, steel); rack.position.set(0, 2.55, 0.2); g.add(rack);
        const antenna = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 2.0, 4)), steel); antenna.position.set(0.7, 3.5, -1.2); g.add(antenna);
        const spare = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.2, 12)), tireMat); spare.rotation.x = Math.PI/2; spare.position.set(0, 1.2, -2.6); g.add(spare);
        // Mirrors
        for (const sx of [-1,1]) { const mir = box(tracker, 0.15, 0.25, 0.1, dark); mir.position.set(sx*1.05, 2.15, 1.1); g.add(mir); }
        // 4 wheels - front = +Z (south, facing gate), radius 0.45, y=0.45 exactly on ground
        addWheel(-1.1, 0.45, 1.5, 0.45, true); addWheel(1.1, 0.45, 1.5, 0.45, true);
        addWheel(-1.1, 0.45, -1.5, 0.45, false); addWheel(1.1, 0.45, -1.5, 0.45, false);
        // Mud flaps
        for (const [mx,mz] of [[-1.1,-1.9],[1.1,-1.9]] as [number,number][]) { const flap = box(tracker, 0.5, 0.4, 0.05, dark); flap.position.set(mx, 0.3, mz); g.add(flap); }
      } else if (effType === 'apc') {
        // FULL: 7.5m x 2.8m x 2.6m, 8 wheels, V6 spec - 2 APCs
        const hull = box(tracker, 2.8, 1.8, 7.5, camo); hull.position.y = 1.4; g.add(hull);
        const nose = box(tracker, 2.6, 1.0, 1.2, camo2); nose.position.set(0, 1.1, 4.0); nose.rotation.x = 0.4; g.add(nose);
        const upper = box(tracker, 2.6, 0.7, 6.5, camo2); upper.position.set(0, 2.65, -0.2); g.add(upper);
        // Turret + gun
        const turret = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.9, 0.9, 0.6, 10)), camo2); turret.position.set(0, 3.3, 0.2); g.add(turret);
        const gun = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1.8, 6)), steel); gun.rotation.x = Math.PI/2; gun.position.set(0, 3.45, 1.4); g.add(gun);
        const mg = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6)), steel); mg.rotation.x = Math.PI/2; mg.position.set(0.5, 3.6, 0.6); g.add(mg);
        // Hatches
        for (const hx of [-0.6, 0.6]) { const hatch = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.4, 0.4, 0.12, 8)), camo3); hatch.position.set(hx, 3.05, -1.5); g.add(hatch); }
        // Windows / vision blocks
        const vis = box(tracker, 1.2, 0.4, 0.08, glass); vis.position.set(0, 2.2, 3.9); vis.rotation.x = 0.4; g.add(vis);
        // Side doors
        for (const sx of [-1,1]) { const door = box(tracker, 0.08, 1.2, 1.0, camo2); door.position.set(sx*1.45, 1.5, 0.5); g.add(door); }
        // Headlights + taillights
        for (const sx of [-1,1]) { const hl = box(tracker, 0.35, 0.25, 0.05, lightMat); hl.position.set(sx*0.9, 1.6, 4.6); g.add(hl); const tl = box(tracker, 0.35, 0.25, 0.05, redMat); tl.position.set(sx*0.9, 1.6, -3.8); g.add(tl); }
        // 8 wheels - first 2 axles steer, radius 0.45
        for (const z of [2.6, 0.9, -0.9, -2.6]) { addWheel(-1.5, 0.45, z, 0.45, z > 0); addWheel(1.5, 0.45, z, 0.45, z > 0); }
      } else {
        // TANK FULL: 6.5m hull, tracks 0.8 wide, turret, 4.5m barrel, V6 spec - 2 Tanks
        for (const side of [-1, 1]) {
          const track = box(tracker, 0.8, 1.0, 6.5, dark); track.position.set(side*1.6, 0.5, 0); g.add(track);
          const cover = box(tracker, 0.8, 0.25, 6.5, camo2); cover.position.set(side*1.6, 1.1, 0); g.add(cover);
          // 5 road wheels per side, INSIDE track - Children, never floating
          for (let i=0;i<5;i++){ const z=-2.4+i*1.2; const w=new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.35,0.35,0.9,10)), hubMat); w.rotation.z=Math.PI/2; w.position.set(side*1.6, 0.35, z); g.add(w); wheels.push(w); }
          // Return rollers
          for (let i=0;i<3;i++){ const z=-1.6+i*1.6; const r=new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.15,0.15,0.9,8)), steel); r.rotation.z=Math.PI/2; r.position.set(side*1.6, 0.95, z); g.add(r); }
        }
        const hull = box(tracker, 2.8, 1.0, 6.0, camo); hull.position.y = 1.5; g.add(hull);
        const glacis = box(tracker, 2.8, 0.7, 1.2, camo2); glacis.position.set(0, 1.3, 3.4); glacis.rotation.x = 0.5; g.add(glacis);
        const turret = box(tracker, 2.8, 0.9, 3.2, camo2); turret.position.set(0, 2.45, -0.4); g.add(turret);
        const turretTop = box(tracker, 2.4, 0.25, 2.8, camo3); turretTop.position.set(0, 3.0, -0.4); g.add(turretTop);
        // Barrel 4.5m - Y=2.6, NO clash with hangar lamps (lamps Y=6.0)
        const barrel = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 4.5, 8)), steel); barrel.rotation.x = Math.PI/2; barrel.position.set(0, 2.6, 3.4); g.add(barrel);
        const muzzle = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 8)), steel); muzzle.rotation.x = Math.PI/2; muzzle.position.set(0, 2.6, 5.6); g.add(muzzle);
        const mg2 = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 1.5, 6)), steel); mg2.rotation.x = Math.PI/2; mg2.position.set(0.8, 3.15, 0.5); g.add(mg2);
        const hatch = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 0.15, 8)), camo3); hatch.position.set(-0.6, 3.15, -0.6); g.add(hatch);
        const antenna2 = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 4)), steel); antenna2.position.set(0.9, 4.0, -1.2); g.add(antenna2);
        // Headlights on glacis
        for (const sx of [-1,1]) { const hl = box(tracker, 0.35, 0.25, 0.05, lightMat); hl.position.set(sx*0.9, 1.7, 3.95); hl.rotation.x = 0.5; g.add(hl); }
      }

      body = g; root.add(g);
      enableCastReceiveShadows(root);
      meshCount = 0; root.traverse((o) => { if (o instanceof THREE.Mesh) meshCount++; });
      g.userData.setDrive = (s: number, steer: number) => { speed = s; g.userData.steer = steer; };
      g.userData.getSpeed = () => speed;
      return root;
    },
    update(delta: number, _elapsed: number) {
      if (tracker.isDisposed() || !body) return;
      const r = WHEEL_R[type];
      const rot = (speed * delta) / r;
      for (const w of wheels) { w.rotation.x += rot; }
      const steer = (body.userData.steer as number | undefined) ?? 0;
      for (const w of frontWheels) { const p = w.userData.steerPivot as THREE.Group; if (p) p.rotation.y += (steer - p.rotation.y) * Math.min(1, delta * 6); }
      if (speed > 0.01) {
        distance += speed * delta;
        const amp = type === 'tank' ? 0.04 : 0.03;
        body.position.y = Math.sin(distance * 1.8) * amp;
      } else { body.position.y += (0 - body.position.y) * Math.min(1, delta * 8); }
    },
    dispose() { wheels = []; frontWheels = []; body = null; tracker.disposeAll(); root.clear(); },
    getStats() { return { meshCount, triangleEstimate: meshCount * 22 }; },
    onVisibilityChange(_visible: boolean) { /* WorldManager culling handles pause */ },
    // NOTE: Drive API is NOT on ElementInstance (not in contract). It lives on Group userData: group.userData.setDrive(speed, steer) - see build().
  } as ElementInstance;
}

const def: ElementModuleDefinition = {
  type: 'military-vehicle',
  label: 'Military Vehicle (Hummer / APC / Tank) - Full Fidelity',
  description: 'Separate vehicle element, full V15 fidelity. Knows its programmed hangar slot. Animation owned by ConvoyAnimationElement.',
  defaultVariant: 'standard',
  variants: ['hummer', 'apc', 'tank'],
  // 12x12 DELETED - real vehicle footprints
  defaultFootprint: { width: 3.2, depth: 8.0 },
  defaultColor: '#4a5230',
  instances: [
    { id: 'vehicle-6-hummer-right', name: 'Hummer 6 Right', region: 'north', neighborhood: 'north-castle', size: 'medium', settings: { vehicleType: 'hummer', slotId: 'slot-6', slotPos: { x: -46, z: 8.5 } } },
    { id: 'vehicle-3-hummer-left', name: 'Hummer 3 Left', region: 'north', neighborhood: 'north-castle', size: 'medium', settings: { vehicleType: 'hummer', slotId: 'slot-3', slotPos: { x: -54, z: 8.5 } } },
    { id: 'vehicle-5-apc-right', name: 'APC 5 Right', region: 'north', neighborhood: 'north-castle', size: 'medium', settings: { vehicleType: 'apc', slotId: 'slot-5', slotPos: { x: -46, z: 0 } } },
    { id: 'vehicle-2-apc-left', name: 'APC 2 Left', region: 'north', neighborhood: 'north-castle', size: 'medium', settings: { vehicleType: 'apc', slotId: 'slot-2', slotPos: { x: -54, z: 0 } } },
    { id: 'vehicle-4-tank-right', name: 'Tank 4 Right', region: 'north', neighborhood: 'north-castle', size: 'medium', settings: { vehicleType: 'tank', slotId: 'slot-4', slotPos: { x: -46, z: -8.5 } } },
    { id: 'vehicle-1-tank-left', name: 'Tank 1 Left', region: 'north', neighborhood: 'north-castle', size: 'medium', settings: { vehicleType: 'tank', slotId: 'slot-1', slotPos: { x: -54, z: -8.5 } } },
  ],
  create: createMilitaryVehicleElement,
  animation: { hasAnimation: true, ambientMotion: true, visibilityPolicy: 'cull-when-offscreen', durationSeconds: 0 },
};
export default def;
