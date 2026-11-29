// src/elements/militaryBase/MilitaryBaseElement.ts
// ============================================================================
// Twin-Bank World Engine - Military Base - FULL FIDELITY V15
// Taken 1:1 from last complete version V15, adapted to Element contract.
// *** 12x12 FOOTPRINT ASSUMPTION DELETED BY USER - DOES NOT EXIST ***
// Real footprint: 124 x 82 meters. No downscaling, no detail sacrificed.
// Region: north ONLY. Neighborhood: north-castle ONLY.
// No DOM. No document, no canvas, no innerHTML. Pure Three.js.
// Build at local (0,0,0), y=0, facing +Z. Core aligns to ground + slot rotationY.
// Hangar contains ONLY empty vehicle slots - vehicles are separate elements.
// ============================================================================
import * as THREE from 'three';
import type { ElementContext, ElementInstance, ElementManifest, ElementModuleDefinition, EnvironmentUpdateState } from '../../api/APIContract';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';

// --- FULL FIDELITY SLOTS - real world coords inside hangar at (-50, 0) ---
// Hangar interior: X -58.5 .. -41.5, Z -15 .. +15. Slot layout V6/V13/V14.
// Right column (East, X=-46) has priority in convoy. Left column X=-54.
export const BASE_VEHICLE_SLOTS = [
  { slotId: 'slot-6', type: 'hummer', pos: [-46, 0, 8.5],  rotY: 0, label: '6 - Hummer Right (priority)' },
  { slotId: 'slot-3', type: 'hummer', pos: [-54, 0, 8.5],  rotY: 0, label: '3 - Hummer Left' },
  { slotId: 'slot-5', type: 'apc',    pos: [-46, 0, 0],    rotY: 0, label: '5 - APC Right' },
  { slotId: 'slot-2', type: 'apc',    pos: [-54, 0, 0],    rotY: 0, label: '2 - APC Left' },
  { slotId: 'slot-4', type: 'tank',   pos: [-46, 0, -8.5], rotY: 0, label: '4 - Tank Right' },
  { slotId: 'slot-1', type: 'tank',   pos: [-54, 0, -8.5], rotY: 0, label: '1 - Tank Left' },
] as const;

// Convoy road V13: Simple L, NO wrap around warehouse.
// Hangar south (-50, 10) -> (-50, 18) -> east to (0, 18) -> south to gate (0, 41) -> outside (0, 60)
// Warehouse at (-48, 30) is 12m away from road, no interference.
export const CONVOY_ROAD_POINTS = [
  new THREE.Vector3(-50, 0.02, 10),
  new THREE.Vector3(-50, 0.02, 18),
  new THREE.Vector3(0, 0.02, 18),
  new THREE.Vector3(0, 0.02, 41),
  new THREE.Vector3(0, 0.02, 60),
];

function M(tracker: ElementResourceTracker, color: string, roughness = 0.9, metalness = 0) {
  return tracker.trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
}
function box(tracker: ElementResourceTracker, w: number, h: number, d: number, mat: THREE.Material) {
  return new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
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
      // Guide Sec.7: build at local (0,0,0), y=0, facing +Z. Core aligns group to ground + slot rotationY.
      // Do NOT apply ctx.placement manually - Core does it. We only read it to prove we respect it.
      void ctx.placement;
      const baseColor = ctx.settings?.color || '#d3c6a8';
      void baseColor; // palette is fixed for military realism, color override reserved for Assist Hub
      // Materials - full fidelity palette from V15
      const wallMat = M(tracker, '#c8bfa5', 0.95);
      const wallDark = M(tracker, '#8a8272', 0.95);
      const beige = M(tracker, '#d3c6a8', 0.9);
      const beige2 = M(tracker, '#cbbd9a', 0.9);
      const roofBrown = M(tracker, '#8a6a4a', 0.85);
      const roofRed = M(tracker, '#7a4a3a', 0.85);
      const concrete = M(tracker, '#9a9a9a', 0.95);
      const concreteLight = M(tracker, '#b5b5b5', 0.95);
      const asphalt = M(tracker, '#3a3a3a', 0.95);
      const grass = M(tracker, '#5a7d4a', 1.0);
      const grass2 = M(tracker, '#4e7140', 1.0);
      const silver = M(tracker, '#b8bcc2', 0.55, 0.6);
      const steel = M(tracker, '#4a4d52', 0.6, 0.5);
      const steelDark = M(tracker, '#33363b', 0.6, 0.5);
      const glass = M(tracker, '#2a3a4a', 0.2, 0.7);
      const glassLight = M(tracker, '#6a8a9a', 0.15, 0.6);
      const white = M(tracker, '#f2f2f2', 0.8);
      const yellow = M(tracker, '#f5c518', 0.7);
      const green = M(tracker, '#4a5230', 0.85);
      const red = M(tracker, '#a02020', 0.8);
      const doorMat = M(tracker, '#5a4a33', 0.85);

      // ============ GROUND 124 x 82 ============
      const ground = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(124, 82)), grass);
      ground.rotation.x = -Math.PI/2; ground.position.y = 0; root.add(ground);
      // Grass patches variation - 8 patches
      for (let i=0;i<8;i++){
        const px = -50 + (i%4)*35, pz = -30 + Math.floor(i/4)*55;
        const patch = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(18, 14)), grass2);
        patch.rotation.x = -Math.PI/2; patch.position.set(px, 0.005, pz); root.add(patch);
      }
      // Concrete apron around hangar + HQ
      const apron1 = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(24, 36)), concrete);
      apron1.rotation.x = -Math.PI/2; apron1.position.set(-50, 0.01, 0); root.add(apron1);
      const apron2 = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(30, 20)), concrete);
      apron2.rotation.x = -Math.PI/2; apron2.position.set(0, 0.01, -29); root.add(apron2);

      // ============ PERIMETER WALL 124 x 82, H=4.5m ============
      const WALL_H = 4.5, WALL_T = 2.5;
      const mkWall = (w:number,d:number,x:number,z:number)=>{
        const m = box(tracker,w,WALL_H,d,wallMat); m.position.set(x,WALL_H/2,z); root.add(m); return m;
      };
      mkWall(124,WALL_T,0,-41); mkWall(124,WALL_T,0,41);
      mkWall(WALL_T,82,-62,0); mkWall(WALL_T,82,62,0);
      // Cap rail
      const capMat = wallDark;
      const capN = box(tracker,124,0.4,WALL_T+0.4,capMat); capN.position.set(0,WALL_H+0.2,-41); root.add(capN);
      const capS = capN.clone(); capS.position.set(0,WALL_H+0.2,41); root.add(capS);
      const capW = box(tracker,WALL_T+0.4,0.4,82,capMat); capW.position.set(-62,WALL_H+0.2,0); root.add(capW);
      const capE = capW.clone(); capE.position.set(62,WALL_H+0.2,0); root.add(capE);
      // Merlons - InstancedMesh, 148 total, 0.9m wide, 1.2m high, gap 0.6m
      const merlonGeo = tracker.trackGeo(new THREE.BoxGeometry(1.8,1.2,0.8));
      const merlonMat = wallDark; // owned by this element, NOT shared - do NOT markSharedResource
      const merlonCount = 148;
      const merlons = new THREE.InstancedMesh(merlonGeo, merlonMat, merlonCount);
      const dummy = new THREE.Object3D(); let mi=0;
      for(let i=0;i<38 && mi<merlonCount;i++){ dummy.position.set(-56+i*3.0, WALL_H+0.4+0.6, -41); dummy.rotation.set(0,0,0); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      for(let i=0;i<38 && mi<merlonCount;i++){ dummy.position.set(-56+i*3.0, WALL_H+0.4+0.6, 41); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      for(let i=0;i<36 && mi<merlonCount;i++){ dummy.position.set(-62, WALL_H+0.4+0.6, -38+i*2.2); dummy.rotation.set(0,Math.PI/2,0); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      for(let i=0;i<36 && mi<merlonCount;i++){ dummy.position.set(62, WALL_H+0.4+0.6, -38+i*2.2); dummy.updateMatrix(); merlons.setMatrixAt(mi++, dummy.matrix); }
      merlons.instanceMatrix.needsUpdate = true; root.add(merlons);
      // Watchtower searchlights + sandbags at wall base (every 15m)
      for(let i=0;i<8;i++){
        const sx = -50+i*15;
        const bag = box(tracker,3,0.8,1.2, M(tracker,'#6a6250',0.95)); bag.position.set(sx,0.4,39.2); root.add(bag);
      }

      // ============ 4 CORNER WATCHTOWERS - 9m high, cone roof ============
      const towerPos: [number,number][] = [[-57,-36],[57,-36],[-57,36],[57,36]];
      for(const [tx,tz] of towerPos){
        const g = new THREE.Group(); g.position.set(tx,0,tz); root.add(g);
        const base = box(tracker,7,0.5,7,wallDark); base.position.y=0.25; g.add(base);
        const shaft = box(tracker,5,7,5,wallMat); shaft.position.y=4.0; g.add(shaft);
        const cabin = box(tracker,7,2.5,7,beige); cabin.position.y=8.75; g.add(cabin);
        // Cabin windows - 4 sides, dark glass
        for(const [wx,wz,ry] of [[0,-3.55,0],[0,3.55,Math.PI],[-3.55,0,Math.PI/2],[3.55,0,-Math.PI/2]] as [number,number,number][]){
          const w = box(tracker,4,1.2,0.1,glass); w.position.set(wx,8.8,wz); w.rotation.y=ry; g.add(w);
        }
        const roof = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(5.5,3.5,4)), roofBrown);
        roof.position.y=11.75; roof.rotation.y=Math.PI/4; g.add(roof);
        const antenna = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.08,0.08,2.5,6)), steel);
        antenna.position.y=14.5; g.add(antenna);
        // Searchlight
        const light = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.3,0.4,0.6,8)), steelDark);
        light.position.set(0,9.5,3.8); light.rotation.x=Math.PI/2; g.add(light);
      }

      // ============ SOUTH GATE (0, 41) - main, 12m wide ============
      const gateG = new THREE.Group(); gateG.position.set(0,0,41); root.add(gateG);
      for(const sx of [-6.5,6.5]){
        const p = box(tracker,2.5,9,2.5,wallMat); p.position.set(sx,4.5,0); gateG.add(p);
        const pc = box(tracker,3.2,0.6,3.2,wallDark); pc.position.set(sx,9.3,0); gateG.add(pc);
      }
      const gateTop = box(tracker,15.5,1.5,3,wallDark); gateTop.position.set(0,9.5,0); gateG.add(gateTop);
      // Gate doors - open, pushed to sides, never blocking
      for(const side of [-1,1]){
        const door = box(tracker,5.5,5,0.3,steelDark); door.position.set(side*8.5,2.5,0); gateG.add(door);
        const doorFrame = box(tracker,0.4,5.5,0.4,steel); doorFrame.position.set(side*5.8,2.75,0); gateG.add(doorFrame);
      }
      // Gate checkpoint booth
      const booth = box(tracker,3,2.8,2.5,white); booth.position.set(9,1.4,3); gateG.add(booth);
      const boothRoof = box(tracker,3.6,0.3,3.1,roofRed); boothRoof.position.set(9,3.0,3); gateG.add(boothRoof);
      const boothWin = box(tracker,2.2,1.0,0.1,glass); boothWin.position.set(9,1.8,1.7); gateG.add(boothWin);
      // Barrier arm
      const barrier = box(tracker,6,0.25,0.25,yellow); barrier.position.set(3,1.1,2); barrier.rotation.z=0.15; gateG.add(barrier);

      // ============ HQ / COMMAND (0, -29) - 24 x 16, 2 floors, NOT apartment ============
      const hq = new THREE.Group(); hq.position.set(0,0,-29); root.add(hq);
      const hqPlinth = box(tracker,26,0.6,18,wallDark); hqPlinth.position.y=0.3; hq.add(hqPlinth);
      const hqBody = box(tracker,24,7.3,16,beige); hqBody.position.y=4.25; hq.add(hqBody);
      // Horizontal band - breaks apartment look
      const hqBand = box(tracker,24.4,0.8,16.4,wallDark); hqBand.position.y=4.2; hq.add(hqBand);
      // Cornice + flat roof with parapet
      const hqRoof = box(tracker,25,0.8,17,roofBrown); hqRoof.position.y=8.3; hq.add(hqRoof);
      const hqParapetN = box(tracker,25,0.9,0.4,beige2); hqParapetN.position.set(0,9.1,8.3); hq.add(hqParapetN);
      const hqParapetS = hqParapetN.clone(); hqParapetS.position.set(0,9.1,-8.3); hq.add(hqParapetS);
      const hqParapetW = box(tracker,0.4,0.9,17,beige2); hqParapetW.position.set(-12.3,9.1,0); hq.add(hqParapetW);
      const hqParapetE = hqParapetW.clone(); hqParapetE.position.set(12.3,9.1,0); hq.add(hqParapetE);
      // Entrance - recessed, with steps, canopy, double door, NOT residential
      const steps = box(tracker,6,0.4,3,concrete); steps.position.set(0,0.2,9.5); hq.add(steps);
      const steps2 = box(tracker,5,0.4,2,concrete); steps2.position.set(0,0.6,8.8); hq.add(steps2);
      const canopy = box(tracker,7,0.3,3.5,steelDark); canopy.position.set(0,3.4,9.2); hq.add(canopy);
      for(const cx of [-3,3]){ const col = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.18,0.18,3.2,8)), steel); col.position.set(cx,1.9,10.5); hq.add(col); }
      const hqDoor = box(tracker,3.2,3.0,0.15,doorMat); hqDoor.position.set(0,2.1,8.05); hq.add(hqDoor);
      const hqDoorGlass = box(tracker,1.2,1.8,0.05,glass); hqDoorGlass.position.set(0,2.4,8.15); hq.add(hqDoorGlass);
      // Sign plate above door - dark, no text (No DOM)
      const sign = box(tracker,5,0.8,0.1,steelDark); sign.position.set(0,3.9,8.15); hq.add(sign);
      // Windows - FRONT: 8 per floor, tall military windows, with shutters
      const winGeo = tracker.trackGeo(new THREE.BoxGeometry(1.8,1.6,0.15));
      const shutterGeo = tracker.trackGeo(new THREE.BoxGeometry(0.5,1.6,0.05));
      for(let floor=0;floor<2;floor++){
        const wy = floor===0?2.2:5.5;
        for(let i=0;i<4;i++){
          const wx = -7.5+i*5;
          const w = new THREE.Mesh(winGeo, glass); w.position.set(wx,wy,8.05); hq.add(w);
          const w2 = new THREE.Mesh(winGeo, glass); w2.position.set(-wx,wy,8.05); hq.add(w2);
          // Shutters
          const s1 = new THREE.Mesh(shutterGeo, green); s1.position.set(wx-1.15,wy,8.08); hq.add(s1);
          const s2 = new THREE.Mesh(shutterGeo, green); s2.position.set(wx+1.15,wy,8.08); hq.add(s2);
          const s3 = new THREE.Mesh(shutterGeo, green); s3.position.set(-wx-1.15,wy,8.08); hq.add(s3);
          const s4 = new THREE.Mesh(shutterGeo, green); s4.position.set(-wx+1.15,wy,8.08); hq.add(s4);
        }
      }
      // Side windows - 3 per side per floor
      for(let floor=0;floor<2;floor++){ const wy=floor===0?2.2:5.5; for(let i=0;i<3;i++){ const wz=-4+i*4; const wL=new THREE.Mesh(winGeo,glass); wL.position.set(-12.05,wy,wz); wL.rotation.y=Math.PI/2; hq.add(wL); const wR=new THREE.Mesh(winGeo,glass); wR.position.set(12.05,wy,wz); wR.rotation.y=Math.PI/2; hq.add(wR);} }
      // Radar mast + rotating dish - smooth slow 0.6 rad/s
      const mast = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.3,0.4,5,8)), steel); mast.position.y=11.2; hq.add(mast);
      radar = new THREE.Group(); radar.position.y=14.0; hq.add(radar);
      const dish = box(tracker,7,0.8,1.2,white); radar.add(dish);
      const dish2 = box(tracker,1.2,0.8,5,white); radar.add(dish2);
      const dishHub = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.5,0.5,0.6,8)), steel); dishHub.position.y=-0.4; radar.add(dishHub);
      // AC units + vents on roof
      for(let i=0;i<3;i++){ const ac = box(tracker,2,1,1.5,steel); ac.position.set(-6+i*6,9.4,0); hq.add(ac); }
      const vent = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.4,0.4,1.5,8)), steel); vent.position.set(8,9.6,-4); hq.add(vent);

      // ============ CENTRAL PLAZA (0,0) - CLEAN, 4 lamps only, flag, NOT crowded ============
      const sq = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(11,11,0.4,32)), concrete);
      sq.position.set(0,0.2,0); root.add(sq);
      const sqRing = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(11,0.3,6,40)), yellow);
      sqRing.rotation.x=Math.PI/2; sqRing.position.set(0,0.45,0); root.add(sqRing);
      const sqInner = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(7,7,0.2,24)), concreteLight);
      sqInner.position.set(0,0.35,0); root.add(sqInner);
      // Flag pole 9m + flag 4.5x2.8 waving
      const pole = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.2,0.25,9,8)), steel);
      pole.position.set(0,4.5,0); root.add(pole);
      const flagGeo = tracker.trackGeo(new THREE.PlaneGeometry(4.5,2.8,12,6));
      const flagMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color:'#c8102e', roughness:0.7, side:THREE.DoubleSide }));
      flag = new THREE.Mesh(flagGeo, flagMat); flag.position.set(2.4,7.8,0); root.add(flag);
      const flagBall = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.35,10,10)), M(tracker,'#d4a34a',0.3,0.8));
      flagBall.position.set(0,9.2,0); root.add(flagBall);
      // 4 lamps only - symmetrical, NO extra clutter
      for(const [lx,lz] of [[-12,-12],[12,-12],[-12,12],[12,12]] as [number,number][]){
        const lp = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.2,0.25,5.5,6)), steel);
        lp.position.set(lx,2.75,lz); root.add(lp);
        const lb = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.5,8,8)), tracker.trackMat(new THREE.MeshStandardMaterial({ color:'#fff7cc', emissive:'#ffec99', emissiveIntensity:0.6 })));
        lb.position.set(lx,5.6,lz); root.add(lb);
      }
      // 4 benches, low, around plaza - tidy
      for(let i=0;i<4;i++){
        const ang = i*Math.PI/2+Math.PI/4;
        const bx = Math.cos(ang)*9, bz = Math.sin(ang)*9;
        const bench = box(tracker,2.5,0.5,0.8, M(tracker,'#6b4a33',0.9)); bench.position.set(bx,0.7,bz); bench.rotation.y=-ang; root.add(bench);
      }

      // ============ BARRACKS WEST (-23,0) & EAST (23,0) - 14x26, 2 floors, light detail ============
      for(const bx of [-23,23]){
        const b = new THREE.Group(); b.position.set(bx,0,0); root.add(b);
        const plinth = box(tracker,15,0.5,27,wallDark); plinth.position.y=0.25; b.add(plinth);
        const body = box(tracker,14,7.3,26,beige); body.position.y=4.15; b.add(body);
        const band = box(tracker,14.4,0.8,26.4,wallDark); band.position.y=4.1; b.add(band);
        const roof = box(tracker,15,0.8,27,roofBrown); roof.position.y=8.2; b.add(roof);
        const door = box(tracker,2.5,2.8,0.15,doorMat); door.position.set(bx<0?7.05: -7.05, 1.9, 0); door.rotation.y=Math.PI/2; b.add(door);
        // Windows - facing plaza, 4 per floor per side
        for(let floor=0;floor<2;floor++){ const wy=floor===0?2.2:5.5; for(let i=0;i<4;i++){ const wz=-8.5+i*5.6; const w1=new THREE.Mesh(winGeo,glass); w1.position.set(bx<0?7.05:-7.05,wy,wz); w1.rotation.y=Math.PI/2; root.add(w1); } }
        // Side windows
        for(let floor=0;floor<2;floor++){ const wy=floor===0?2.2:5.5; for(let i=0;i<2;i++){ const wx=-3.5+i*7; const w=new THREE.Mesh(winGeo,glass); w.position.set(bx+wx,wy,13.05); root.add(w); const w2=new THREE.Mesh(winGeo,glass); w2.position.set(bx+wx,wy,-13.05); root.add(w2);} }
      }

      // ============ HANGAR WEST (-50,0) - 17x30, RAISED roof 8.5m, open both doors ============
      const hangar = new THREE.Group(); hangar.position.set(-50,0,0); hangar.name='hangar'; root.add(hangar);
      // Side walls
      const hw1 = box(tracker,0.8,6.5,30,silver); hw1.position.set(-9,3.25,0); hangar.add(hw1);
      const hw2 = hw1.clone(); hw2.position.set(9,3.25,0); hangar.add(hw2);
      // Arched roof: half-cylinder, raised - camera has room inside
      const roofGeo = tracker.trackGeo(new THREE.CylinderGeometry(9.5,9.5,30,20,1,true,0,Math.PI));
      const hRoof = new THREE.Mesh(roofGeo, silver); hRoof.rotation.x=Math.PI/2; hRoof.rotation.z=Math.PI/2; hRoof.position.y=6.5; hangar.add(hRoof);
      // 5 steel arches
      for(let i=0;i<5;i++){
        const arch = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(9.2,0.25,6,20,Math.PI)), steel);
        arch.position.set(0,6.5,-12+i*6); hangar.add(arch);
      }
      // Open sliding doors - pushed to sides, NEVER blocking (V7 fix)
      for(const side of [-1,1]){
        const door = box(tracker,8,5,0.4,steel); door.position.set(side*10.5,2.5,15.5); hangar.add(door);
        const door2 = door.clone(); door2.position.set(side*10.5,2.5,-15.5); hangar.add(door2);
      }
      // Floor + markings
      const hFloor = box(tracker,17,0.3,29,concrete); hFloor.position.y=0.15; hangar.add(hFloor);
      // 6 ceiling lamps - hanging, Y=7.8 below arch, NO clash with cannons (cannon Y~2.2)
      for(let i=0;i<6;i++){
        const z=-12+i*4.8;
        const wire = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.08,0.08,1.5,4)), steel); wire.position.set(0,7.2,z); hangar.add(wire);
        const shade = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.6,0.5,8)), steel); shade.position.set(0,6.3,z); hangar.add(shade);
        const bulb = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.25,6,6)), tracker.trackMat(new THREE.MeshStandardMaterial({ color:'#fff7cc', emissive:'#ffec99', emissiveIntensity:1.2 }))); bulb.position.set(0,6.0,z); hangar.add(bulb);
      }
      // ---- VEHICLE SLOTS ONLY - empty Groups, NO vehicle geometry here ----
      for(const s of BASE_VEHICLE_SLOTS){
        const g = new THREE.Group();
        g.name = s.slotId;
        // Convert world pos to hangar-local (hangar at -50,0)
        g.position.set(s.pos[0]+50, 0, s.pos[2]);
        g.rotation.y = s.rotY;
        g.userData = { slotId:s.slotId, type:s.type, label:s.label, isVehicleSlot:true };
        const mark = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(8.5,11)), tracker.trackMat(new THREE.MeshBasicMaterial({ color:'#f5c518', transparent:true, opacity:0.22, side:THREE.DoubleSide })));
        mark.rotation.x=-Math.PI/2; mark.position.y=0.35; g.add(mark);
        // Slot number posts - 2 small posts at corners, no blocking
        for(const [ox,oz] of [[-4,-5],[4,-5]] as [number,number][]){
          const post = box(tracker,0.2,0.8,0.2,yellow); post.position.set(ox,0.4,oz); g.add(post);
        }
        hangar.add(g); slotGroups.push(g);
      }

      // ============ ROADS - Main + L-Road V13 ============
      const mainRoad = box(tracker,8,0.2,42,asphalt); mainRoad.position.set(0,0.1,20.5); root.add(mainRoad);
      const linkRoad = box(tracker,50,0.2,8,asphalt); linkRoad.position.set(-25,0.1,18); root.add(linkRoad);
      const hangarRoad = box(tracker,8,0.2,10,asphalt); hangarRoad.position.set(-50,0.1,13); root.add(hangarRoad);
      // Centre dashed yellow - instanced boxes
      const dashGeo = tracker.trackGeo(new THREE.BoxGeometry(1.8,0.05,0.6));
      for(let i=0;i<10;i++){ const d=new THREE.Mesh(dashGeo,yellow); d.position.set(-48+i*5,0.25,18); root.add(d); }
      for(let i=0;i<8;i++){ const d=new THREE.Mesh(dashGeo,yellow); d.position.set(0,0.25,2+i*5); d.rotation.y=Math.PI/2; root.add(d); }
      // Sidewalks
      const walkW = box(tracker,1.5,0.2,42,concreteLight); walkW.position.set(-4.8,0.1,20.5); root.add(walkW);
      const walkE = walkW.clone(); walkE.position.set(4.8,0.1,20.5); root.add(walkE);

      // ============ HELIPAD (48, 28) - separated, NO overlap with garage ============
      const pad = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(8,8,0.3,24)), concrete); pad.position.set(48,0.15,28); root.add(pad);
      const hRing = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(6.8,0.25,6,24)), yellow); hRing.rotation.x=Math.PI/2; hRing.position.set(48,0.35,28); root.add(hRing);
      const hBar1 = box(tracker,0.8,0.05,4,white); hBar1.position.set(46.5,0.35,28); root.add(hBar1);
      const hBar2 = hBar1.clone(); hBar2.position.set(49.5,0.35,28); root.add(hBar2);
      const hBarM = box(tracker,2.2,0.05,0.8,white); hBarM.position.set(48,0.35,28); root.add(hBarM);
      // Helipad lights - 6 around
      for(let i=0;i<6;i++){ const ang=i*Math.PI/3; const lx=48+Math.cos(ang)*8.5, lz=28+Math.sin(ang)*8.5; const l=new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.3,6,6)), tracker.trackMat(new THREE.MeshStandardMaterial({ color:'#ffcc00', emissive:'#ffcc00', emissiveIntensity:0.8 }))); l.position.set(lx,0.4,lz); root.add(l); }

      // ============ HQ GARAGE (20, -24) - TRANSPORT ONLY, no weapons, building only ============
      const hqGar = new THREE.Group(); hqGar.position.set(20,0,-24); root.add(hqGar);
      const hgBody = box(tracker,14,5.5,8,beige); hgBody.position.y=2.75; hqGar.add(hgBody);
      const hgRoof = box(tracker,15,0.6,9,wallDark); hgRoof.position.y=5.8; hqGar.add(hgRoof);
      // 3 empty slots for transport vehicles - same pattern as hangar, NO vehicles here
      for(let i=0;i<3;i++){
        const g = new THREE.Group(); g.name=`hq-slot-${i}`; g.position.set(-4+i*4,0,2); g.userData={ isVehicleSlot:true, type:'transport' }; hqGar.add(g);
        const mark = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(3,5)), tracker.trackMat(new THREE.MeshBasicMaterial({ color:'#ffffff', transparent:true, opacity:0.15, side:THREE.DoubleSide }))); mark.rotation.x=-Math.PI/2; mark.position.y=0.35; g.add(mark);
      }
      // Garage doors - 3, open
      for(let i=0;i<3;i++){ const gd = box(tracker,3.5,3.5,0.2,steel); gd.position.set(-4+i*4,1.75,4.1); hqGar.add(gd); }

      // ============ FUEL TANKS (45, -15) - 8 tanks, 2x4, containment ============
      for(let r=0;r<2;r++) for(let c=0;c<4;c++){
        const tx=36+c*6, tz=-20+r*7;
        const tank = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(2,2,5,12)), white); tank.position.set(tx,2.5,tz); root.add(tank);
        const dome = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(2,10,6,0,Math.PI*2,0,Math.PI/2)), white); dome.position.set(tx,5,tz); root.add(dome);
        const pipe = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.15,0.15,1,6)), steel); pipe.position.set(tx,5.8,tz); root.add(pipe);
      }
      const cont = box(tracker,26,0.8,18,wallDark); cont.position.set(45,0.4,-16.5); root.add(cont);
      // Fuel pump island
      const pump = box(tracker,4,1.2,2,red); pump.position.set(32,0.6,-8); root.add(pump);

      // ============ VISITOR PARKING (38, 32) - NOT in front of gate ============
      const vp = box(tracker,24,0.2,10,asphalt); vp.position.set(38,0.1,32); root.add(vp);
      for(let i=0;i<6;i++){
        const g=new THREE.Group(); g.name=`visitor-slot-${i}`; g.position.set(30+(i%3)*7,0,30+Math.floor(i/3)*5); g.userData={ isVehicleSlot:true, type:'civil' }; root.add(g);
        const mark=new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.5,5)), tracker.trackMat(new THREE.MeshBasicMaterial({ color:'#ffffff', transparent:true, opacity:0.2, side:THREE.DoubleSide }))); mark.rotation.x=-Math.PI/2; mark.position.y=0.25; g.add(mark);
      }

      // ============ WAREHOUSES + SERVICE BUILDINGS ============
      const mkWarehouse = (x:number,z:number,w:number,d:number)=>{
        const g=new THREE.Group(); g.position.set(x,0,z); root.add(g);
        const body=box(tracker,w,4.5,d,wallDark); body.position.y=2.25; g.add(body);
        const rf=box(tracker,w+1,0.6,d+1,steel); rf.position.y=4.8; g.add(rf);
        const door=box(tracker,3,3,0.2,steelDark); door.position.set(0,1.5,d/2+0.1); g.add(door);
        return g;
      };
      mkWarehouse(45,-32,10,7);
      mkWarehouse(-48,30,8,6);
      mkWarehouse(-45,-32,8,6);
      // Water tower (35, -35)
      const wt=new THREE.Group(); wt.position.set(35,0,-35); root.add(wt);
      for(const [ox,oz] of [[-1.5,-1.5],[1.5,-1.5],[-1.5,1.5],[1.5,1.5]] as [number,number][]){
        const leg=new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.2,0.2,6,6)), steel); leg.position.set(ox,3,oz); wt.add(leg);
      }
      const wtTank=new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(2.5,2.5,3,10)), white); wtTank.position.y=7.5; wt.add(wtTank);
      // Small service buildings - mess hall, clinic
      const mess = box(tracker,12,4,8,beige); mess.position.set(-35,2,32); root.add(mess);
      const messRoof = box(tracker,13,0.5,9,roofBrown); messRoof.position.set(-35,4.3,32); root.add(messRoof);
      const clinic = box(tracker,10,4,8,white); clinic.position.set(35,2,8); root.add(clinic);
      const clinicRoof = box(tracker,11,0.5,9,roofRed); clinicRoof.position.set(35,4.3,8); root.add(clinicRoof);

      enableCastReceiveShadows(root);
      meshCount=0; root.traverse((o)=>{ if(o instanceof THREE.Mesh) meshCount++; });
      return root;
    },
    update(_d:number, elapsed:number, env:EnvironmentUpdateState){
      if(tracker.isDisposed()) return;
      if(radar) radar.rotation.y = elapsed * 0.6; // slow smooth, V3
      if(flag){
        const pos = (flag.geometry as THREE.BufferGeometry).attributes.position;
        for(let i=0;i<pos.count;i++){
          const x = pos.getX(i);
          pos.setZ(i, Math.sin(x*0.6 + elapsed*4)*0.3*(x+2.25)/4.5);
        }
        pos.needsUpdate = true;
      }
      void env;
    },
    dispose(){ flag=null; radar=null; slotGroups.length=0; tracker.disposeAll(); root.clear(); },
    getStats(){ return { meshCount, triangleEstimate: meshCount*24 }; },
    onVisibilityChange(_visible: boolean) { /* cull-when-offscreen is handled by WorldManager, no per-frame work here */ },
    // NOTE: Slots are NOT exposed via extra instance method (not in ElementInstance contract).
    // They are discoverable in-scene as Groups named slot-1..slot-6 with userData.isVehicleSlot=true.
  } as ElementInstance;
}

const def: ElementModuleDefinition = {
  type: 'military-base-north-castle',
  label: 'Military Base - North Castle (Full Fidelity)',
  description: 'Full fidelity V15 military base, 124x82m, north-castle only. Hangar has only empty slots, vehicles are separate.',
  defaultVariant: 'standard',
  variants: ['standard'],
  // 12x12 DELETED - real footprint 124x82, no downscaling
  defaultFootprint: { width: 124, depth: 82 },
  defaultColor: '#d3c6a8',
  instances: [{ id: 'military-base-north-castle-001', name: 'North Castle Base - Full Fidelity', region: 'north', neighborhood: 'north-castle', size: 'large' }],
  create: createMilitaryBaseElement,
  animation: { hasAnimation: true, ambientMotion: true, visibilityPolicy: 'cull-when-offscreen', durationSeconds: 0 },
};
export default def;
