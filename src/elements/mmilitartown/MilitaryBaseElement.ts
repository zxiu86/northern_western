// src/elements/militaryBase/MilitaryBaseElement.ts
// Twin-Bank World Engine - Element: Military Base (North / north-castle ONLY)
// No DOM. No document, no canvas, no innerHTML. Pure Three.js + ElementResourceTracker.
// Local space: 1 local unit = 10 world meters. Base ground spans 12 x 8.2 local units.
// Build at local (0,0,0), y=0, facing +Z. Core aligns to ground + slot rotationY.
import * as THREE from 'three';
import type { ElementContext, ElementInstance, ElementManifest, ElementModuleDefinition, EnvironmentUpdateState } from '../../api/APIContract';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  enableCastReceiveShadows,
  markSharedResource,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

export const BASE_VEHICLE_SLOTS = [
  // id, type, local position inside hangar, rotationY (facing +Z = south gate direction)
  // Right column (East, X=-4.6) has priority in convoy logic - see ConvoyAnimationElement
  { slotId: 'slot-6', type: 'hummer', pos: [-4.6, 0, 0.85], rotY: 0, label: '6 - Hummer Right' },
  { slotId: 'slot-3', type: 'hummer', pos: [-5.4, 0, 0.85], rotY: 0, label: '3 - Hummer Left' },
  { slotId: 'slot-5', type: 'apc',    pos: [-4.6, 0, 0.0],  rotY: 0, label: '5 - APC Right' },
  { slotId: 'slot-2', type: 'apc',    pos: [-5.4, 0, 0.0],  rotY: 0, label: '2 - APC Left' },
  { slotId: 'slot-4', type: 'tank',   pos: [-4.6, 0, -0.85], rotY: 0, label: '4 - Tank Right' },
  { slotId: 'slot-1', type: 'tank',   pos: [-5.4, 0, -0.85], rotY: 0, label: '1 - Tank Left' },
] as const;

// Convoy road: L-shape, simple, connected to main road to central square.
// Segment A: hangar south (-5.0, 1.8) -> east to (0, 1.8)
// Segment B: main road (0, 1.8) -> south to gate (0, 4.1) -> outside (0, 6.0)
// No curve around warehouse. Warehouse at (-4.8, 3.0) is 12m away from road.
export const CONVOY_ROAD_POINTS = [
  new THREE.Vector3(-5.0, 0.02, 1.0),
  new THREE.Vector3(-5.0, 0.02, 1.8),
  new THREE.Vector3(0.0, 0.02, 1.8),
  new THREE.Vector3(0.0, 0.02, 4.1),
  new THREE.Vector3(0.0, 0.02, 6.0),
];

function mat(tracker: ElementResourceTracker, color: string, roughness = 0.9, metalness = 0) {
  return tracker.trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
}

export function createMilitaryBaseElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;
  let flag: THREE.Mesh | null = null;
  let radar: THREE.Group | null = null;
  let meshCount = 0;
  const slotGroups: THREE.Group[] = [];

  return {
    id: manifest.id,
    build(ctx: ElementContext): THREE.Group {
      const S = (v: number) => v; // local units already
      const wallMat = mat(tracker, '#c8bfa5', 0.95);
      const wallDark = mat(tracker, '#8a8272', 0.95);
      const beige = mat(tracker, '#d3c6a8', 0.9);
      const roofBrown = mat(tracker, '#8a6a4a', 0.85);
      const concrete = mat(tracker, '#9a9a9a', 0.95);
      const asphalt = mat(tracker, '#3a3a3a', 0.95);
      const grass = mat(tracker, '#5a7d4a', 1);
      const silver = mat(tracker, '#b8bcc2', 0.55, 0.6);
      const steel = mat(tracker, '#4a4d52', 0.6, 0.5);
      const glass = mat(tracker, '#2a3a4a', 0.2, 0.7);
      const white = mat(tracker, '#f2f2f2', 0.8);
      const yellow = mat(tracker, '#f5c518', 0.7);
      const green = mat(tracker, '#4a5230', 0.85);

      // ---- Ground 12 x 8.2 ----
      const ground = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(12, 8.2)), grass);
      ground.rotation.x = -Math.PI / 2; ground.position.y = 0; root.add(ground);

      // ---- Perimeter wall: 4 sides, merlons via InstancedMesh ----
      const wallH = 0.45;
      const mkWall = (w: number, d: number, x: number, z: number) => {
        const m = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, wallH, d)), wallMat);
        m.position.set(x, wallH / 2, z); root.add(m); return m;
      };
      mkWall(12, 0.25, 0, -4.1); mkWall(12, 0.25, 0, 4.1);
      mkWall(0.25, 8.2, -6, 0); mkWall(0.25, 8.2, 6, 0);
      // Merlons instanced
      const merlonGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.12, 0.08));
      const merlonMat = wallDark; markSharedResource(merlonMat);
      const merlonCount = 64;
      const merlons = new THREE.InstancedMesh(merlonGeo, merlonMat, merlonCount);
      const dummy = new THREE.Object3D(); let mi = 0;
      for (let i = 0; i < 16 && mi < merlonCount; i++) { dummy.position.set(-5.6 + i * 0.75, wallH + 0.06, -4.1); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      for (let i = 0; i < 16 && mi < merlonCount; i++) { dummy.position.set(-5.6 + i * 0.75, wallH + 0.06, 4.1); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      for (let i = 0; i < 16 && mi < merlonCount; i++) { dummy.position.set(-6, wallH + 0.06, -3.8 + i * 0.52); dummy.rotation.y = Math.PI / 2; dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      for (let i = 0; i < 16 && mi < merlonCount; i++) { dummy.position.set(6, wallH + 0.06, -3.8 + i * 0.52); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      merlons.instanceMatrix.needsUpdate = true; root.add(merlons);

      // ---- 4 Corner Towers ----
      const towerPos = [[-5.7, -3.8], [5.7, -3.8], [-5.7, 3.8], [5.7, 3.8]];
      for (const [tx, tz] of towerPos) {
        const t = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.7, 0.9, 0.7)), wallMat);
        t.position.set(tx, 0.45, tz); root.add(t);
        const cap = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.55, 0.35, 4)), roofBrown);
        cap.position.set(tx, 1.07, tz); cap.rotation.y = Math.PI / 4; root.add(cap);
      }

      // ---- South Gate (main, at 0, 4.1) ----
      const gateL = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.25, 0.9, 0.25)), wallMat); gateL.position.set(-0.6, 0.45, 4.1); root.add(gateL);
      const gateR = gateL.clone(); gateR.position.set(0.6, 0.45, 4.1); root.add(gateR);
      const gateTop = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.45, 0.15, 0.3)), wallDark); gateTop.position.set(0, 0.95, 4.1); root.add(gateTop);

      // ---- HQ / Command (0, -2.9) - 2 floors, radar on roof ----
      const hq = new THREE.Group(); hq.position.set(0, 0, -2.9); root.add(hq);
      const hqBase = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.05, 1.6)), wallDark); hqBase.position.y = 0.025; hq.add(hqBase);
      const hqBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.2, 0.73, 1.4)), beige); hqBody.position.y = 0.39; hq.add(hqBody);
      const hqRoof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.35, 0.08, 1.55)), roofBrown); hqRoof.position.y = 0.79; hq.add(hqRoof);
      // Windows instanced - 8 front
      const winGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.16, 0.02));
      const winMat = glass;
      for (let i = 0; i < 4; i++) {
        const w1 = new THREE.Mesh(winGeo, winMat); w1.position.set(-0.75 + i * 0.5, 0.28, 0.71); hq.add(w1);
        const w2 = new THREE.Mesh(winGeo, winMat); w2.position.set(-0.75 + i * 0.5, 0.55, 0.71); hq.add(w2);
      }
      // Radar mast + rotating dish
      const mast = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6)), steel); mast.position.y = 1.05; hq.add(mast);
      radar = new THREE.Group(); radar.position.y = 1.32; hq.add(radar);
      const dish = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.7, 0.08, 0.12)), white); radar.add(dish);
      const dish2 = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.08, 0.5)), white); radar.add(dish2);

      // ---- Central Square (0,0) - clean, 4 lamps only, flag ----
      const sq = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 0.04, 18)), concrete); sq.position.set(0, 0.02, 0); root.add(sq);
      const sqRing = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(1.1, 0.03, 5, 20)), yellow); sqRing.rotation.x = Math.PI / 2; sqRing.position.set(0, 0.045, 0); root.add(sqRing);
      const pole = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6)), steel); pole.position.set(0, 0.45, 0); root.add(pole);
      const flagGeo = tracker.trackGeo(new THREE.PlaneGeometry(0.45, 0.28, 8, 4));
      const flagMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.7, side: THREE.DoubleSide }));
      flag = new THREE.Mesh(flagGeo, flagMat); flag.position.set(0.24, 0.78, 0); root.add(flag);
      // 4 lamps only, symmetrical
      const postLampMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#fff7cc', emissive: '#ffec99', emissiveIntensity: 0.6 }));
      for (const [lx, lz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) {
        const lp = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 6)), steel); lp.position.set(lx, 0.27, lz); root.add(lp);
        const lb = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.05, 6, 5)), postLampMat); lb.position.set(lx, 0.56, lz); root.add(lb);
      }

      // ---- Barracks West (-2.3, 0) & East (+2.3, 0) - identical, light detail ----
      for (const bx of [-2.3, 2.3]) {
        const b = new THREE.Group(); b.position.set(bx, 0, 0); root.add(b);
        const bb = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.4, 0.05, 2.6)), wallDark); bb.position.y = 0.025; b.add(bb);
        const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.3, 0.73, 2.4)), beige); body.position.y = 0.39; b.add(body);
        const roof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.45, 0.12, 2.55)), roofBrown); roof.position.y = 0.79; b.add(roof);
        for (let i = 0; i < 4; i++) {
          const w = new THREE.Mesh(winGeo, winMat); w.position.set(bx < 0 ? 0.66 : -0.66, 0.28, -0.85 + i * 0.56); w.rotation.y = Math.PI / 2; root.add(w);
          const w2 = new THREE.Mesh(winGeo, winMat); w2.position.set(bx < 0 ? 0.66 : -0.66, 0.55, -0.85 + i * 0.56); w2.rotation.y = Math.PI / 2; root.add(w2);
        }
      }

      // ---- Hangar West (-5.0, 0) - RAISED roof 0.85, open both doors, 6 lamps ----
      const hangar = new THREE.Group(); hangar.position.set(-5.0, 0, 0); hangar.name = 'hangar'; root.add(hangar);
      // Side walls
      const hw1 = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.65, 3.0)), silver); hw1.position.set(-0.9, 0.325, 0); hangar.add(hw1);
      const hw2 = hw1.clone(); hw2.position.set(0.9, 0.325, 0); hangar.add(hw2);
      // Arched roof: half-cylinder, raised
      const roofGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.95, 0.95, 3.0, 12, 1, true, 0, Math.PI));
      const roof = new THREE.Mesh(roofGeo, silver); roof.rotation.x = Math.PI / 2; roof.rotation.z = Math.PI / 2; roof.position.y = 0.65; hangar.add(roof);
      // 5 steel arches
      for (let i = 0; i < 5; i++) {
        const arch = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(0.92, 0.02, 5, 12, Math.PI)), steel);
        arch.position.set(0, 0.65, -1.2 + i * 0.6); hangar.add(arch);
      }
      // Open sliding doors - pushed to sides, never blocking
      for (const side of [-1, 1]) {
        const door = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.8, 0.5, 0.04)), steel);
        door.position.set(side * 1.05, 0.25, 1.55); hangar.add(door);
        const door2 = door.clone(); door2.position.set(side * 1.05, 0.25, -1.55); hangar.add(door2);
      }
      // Floor + parking markings
      const hFloor = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.7, 0.03, 2.9)), concrete); hFloor.position.y = 0.015; hangar.add(hFloor);
      // 6 ceiling lamps (hanging)
      const ceilingBulbMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#fff7cc', emissive: '#ffec99', emissiveIntensity: 1.2 }));
      for (let i = 0; i < 6; i++) {
        const z = -1.2 + i * 0.48;
        const wire = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 4)), steel); wire.position.set(0, 0.72, z); hangar.add(wire);
        const shade = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.06, 0.05, 6)), steel); shade.position.set(0, 0.63, z); hangar.add(shade);
        const bulb = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.025, 5, 4)), ceilingBulbMat); bulb.position.set(0, 0.60, z); hangar.add(bulb);
      }

      // ---- VEHICLE SLOTS ONLY - empty Groups, vehicles attach from their own code ----
      // Base does NOT create vehicles. It only reserves slots. Vehicle elements read these slots.
      for (const s of BASE_VEHICLE_SLOTS) {
        const g = new THREE.Group();
        g.name = s.slotId;
        g.position.set(s.pos[0] + 5.0, 0, s.pos[2]); // local inside hangar group (hangar at -5,0)
        g.rotation.y = s.rotY;
        g.userData = { slotId: s.slotId, type: s.type, label: s.label, isVehicleSlot: true };
        // Slot marking: thin yellow outline on floor, no vehicle geometry here
        const mark = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(0.85, 1.1)), tracker.trackMat(new THREE.MeshBasicMaterial({ color: '#f5c518', transparent: true, opacity: 0.25, side: THREE.DoubleSide })));
        mark.rotation.x = -Math.PI / 2; mark.position.y = 0.035; g.add(mark);
        hangar.add(g); slotGroups.push(g);
      }

      // ---- Main Road + L-Road to Hangar (V13 simple L, no wrap around warehouse) ----
      // Main road: (0,0) -> (0,4.1) gate
      const mainRoad = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.8, 0.02, 4.2)), asphalt); mainRoad.position.set(0, 0.01, 2.05); root.add(mainRoad);
      // East-West link: (-5, 1.8) -> (0, 1.8)
      const linkRoad = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(5.0, 0.02, 0.8)), asphalt); linkRoad.position.set(-2.5, 0.01, 1.8); root.add(linkRoad);
      // Centre dashed yellow: small boxes instanced
      const dashGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.005, 0.06));
      const dashMat = yellow;
      for (let i = 0; i < 10; i++) { const d = new THREE.Mesh(dashGeo, dashMat); d.position.set(-4.8 + i * 0.5, 0.025, 1.8); root.add(d); }
      for (let i = 0; i < 8; i++) { const d = new THREE.Mesh(dashGeo, dashMat); d.position.set(0, 0.025, 0.2 + i * 0.5); d.rotation.y = Math.PI / 2; root.add(d); }

      // ---- Helipad (4.8, 2.8) - separated from garage, no overlap ----
      const pad = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.8, 0.8, 0.03, 18)), concrete); pad.position.set(4.8, 0.015, 2.8); root.add(pad);
      const hRing = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(0.68, 0.02, 5, 18)), yellow); hRing.rotation.x = Math.PI / 2; hRing.position.set(4.8, 0.035, 2.8); root.add(hRing);
      const hBar1 = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.005, 0.4)), white); hBar1.position.set(4.65, 0.035, 2.8); root.add(hBar1);
      const hBar2 = hBar1.clone(); hBar2.position.set(4.95, 0.035, 2.8); root.add(hBar2);
      const hBarM = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.005, 0.08)), white); hBarM.position.set(4.8, 0.035, 2.8); root.add(hBarM);

      // ---- HQ Garage (2.0, -2.4) - transport only, no weapons - building only, vehicles separate ----
      const hqGar = new THREE.Group(); hqGar.position.set(2.0, 0, -2.4); root.add(hqGar);
      const hgBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.4, 0.55, 0.8)), beige); hgBody.position.y = 0.27; hqGar.add(hgBody);
      const hgRoof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.06, 0.9)), wallDark); hgRoof.position.y = 0.58; hqGar.add(hgRoof);
      // 3 empty slots for transport vehicles (truck, pickup, van) - same pattern as hangar
      for (let i = 0; i < 3; i++) {
        const g = new THREE.Group(); g.name = `hq-slot-${i}`; g.position.set(-0.4 + i * 0.4, 0, 0.2); g.userData = { isVehicleSlot: true, type: 'transport' }; hqGar.add(g);
      }

      // ---- Fuel Tanks East (4.5, -1.5) - 8 tanks, 2x4, containment ----
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
        const tx = 3.6 + c * 0.6, tz = -2.0 + r * 0.7;
        const tank = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8)), white); tank.position.set(tx, 0.25, tz); root.add(tank);
        const dome = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.2, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2)), white); dome.position.set(tx, 0.5, tz); root.add(dome);
      }
      const cont = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.6, 0.08, 1.8)), wallDark); cont.position.set(4.5, 0.04, -1.65); root.add(cont);

      // ---- Visitors Parking South-East (3.8, 3.2) - NOT in front of gate ----
      const vp = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.02, 1.0)), asphalt); vp.position.set(3.8, 0.01, 3.2); root.add(vp);
      // 6 visitor car slots (empty groups, cars are separate elements if needed)
      for (let i = 0; i < 6; i++) {
        const g = new THREE.Group(); g.name = `visitor-slot-${i}`; g.position.set(3.0 + (i % 3) * 0.7, 0, 3.0 + Math.floor(i / 3) * 0.5); g.userData = { isVehicleSlot: true, type: 'civil' }; root.add(g);
      }

      // ---- 3 Warehouses + service buildings ----
      const mkWarehouse = (x: number, z: number, w: number, d: number) => {
        const g = new THREE.Group(); g.position.set(x, 0, z); root.add(g);
        const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, 0.45, d)), wallDark); body.position.y = 0.225; g.add(body);
        const rf = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w + 0.1, 0.06, d + 0.1)), steel); rf.position.y = 0.48; g.add(rf);
        return g;
      };
      mkWarehouse(4.5, -3.2, 1.0, 0.7);
      mkWarehouse(-4.8, 3.0, 0.8, 0.6);
      mkWarehouse(-4.5, -3.2, 0.8, 0.6);
      // Water tower
      const wt = new THREE.Group(); wt.position.set(3.5, 0, -3.5); root.add(wt);
      for (const [ox, oz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) {
        const leg = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 5)), steel); leg.position.set(ox, 0.3, oz); wt.add(leg);
      }
      const wtTank = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 8)), white); wtTank.position.y = 0.75; wt.add(wtTank);

      enableCastReceiveShadows(root);
      const skipObjects = new Set<THREE.Object3D>();
      if (radar) skipObjects.add(radar);
      if (flag) skipObjects.add(flag);
      mergeStaticMeshesByMaterial(root, { tracker, skipObjects });

      meshCount = countObjectMeshAndTriangleStats(root).meshCount;
      return root;
    },
    update(_d: number, elapsed: number, env: EnvironmentUpdateState) {
      if (tracker.isDisposed()) return;
      if (radar) radar.rotation.y = elapsed * 0.6;
      if (flag) {
        const pos = (flag.geometry as THREE.BufferGeometry).attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          pos.setZ(i, Math.sin(x * 6 + elapsed * 4) * 0.03 * (x + 0.22));
        }
        pos.needsUpdate = true;
        // night dim
        (flag.material as THREE.MeshStandardMaterial).color.setScalar(1);
      }
      void env;
    },
    dispose() { flag = null; radar = null; slotGroups.length = 0; tracker.disposeAll(); root.clear(); },
    getStats() { return { meshCount, triangleEstimate: meshCount * 24 }; },
    // Exposed for vehicle elements: slots are inside hangar group, world transform handled by Core
    getVehicleSlots() { return BASE_VEHICLE_SLOTS; },
  } as ElementInstance;
}

const def: ElementModuleDefinition = {
  type: 'military-base-north-castle',
  label: 'Military Base - North Castle',
  description: 'Full military base for north-castle only. Hangar contains only empty vehicle slots; vehicles are separate elements.',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 12, depth: 12 },
  defaultColor: '#d3c6a8',
  instances: [{ id: 'military-base-north-castle-001', name: 'North Castle Base', region: 'north', neighborhood: 'north-castle', size: 'large' }],
  create: createMilitaryBaseElement,
  animation: { hasAnimation: true, ambientMotion: true, visibilityPolicy: 'cull-when-offscreen', durationSeconds: 0 },
};
export default def;
