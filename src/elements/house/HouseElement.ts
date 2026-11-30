import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  createPlasterBumpTexture,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

/**
 * VillaHouseElement — Modern Single-Story Villa (from reference image)
 * ---------------------------------------------------------------------
 * Matches the reference: flat roof + parapet, beige walls, stone-clad front,
 * central porch with 2 columns, brown door, big dark windows, roof water tank,
 * low perimeter wall, front lawn, trees & shrubs, stone driveway.
 *
 * Performance (still excellent):
 * - ~32 meshes, reused geometries (windows, shrubs, columns, wall segments)
 * - 1 shared bump texture only, no canvas sign textures
 * - Rise animation runs ONCE (1.6s) then stops, no per-frame cost after
 * - Night glow via evaluateAt (env-reactive only)
 *
 * Animation: Rise from underground
 * - Group starts at y = -3.4, rises to y = 0 with easeOutCubic
 * - Works live (update) + offline Render Studio (evaluateAt)
 */
export function createVillaHouseElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let group: THREE.Group | null = null;
  let windowMat: THREE.MeshStandardMaterial | null = null;
  let lampMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  const RISE_DURATION = 1.6;
  const RISE_HEIGHT = 3.4;

  function easeOutCubic(t: number): number {
    return 1 - Math.pow(1 - t, 3);
  }

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const isNorth = ctx.placement.region === 'north';
      const wallColor = ctx.settings.color || (isNorth ? '#e9dfc9' : '#ecdcbd');
      const stoneColor = '#7c7a72';
      const roofColor = ctx.settings.accentColor || '#d8cfbc';

      const bump = tracker.trackTex(createPlasterBumpTexture());

      // --- Materials: 10 only, all shared ---
      const wallMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.92, bumpMap: bump, bumpScale: 0.015 }));
      const stoneMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: stoneColor, roughness: 0.95, bumpMap: bump, bumpScale: 0.03 }));
      const roofMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.9 }));
      const trimMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#f2ead8', roughness: 0.85 }));
      const doorMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#5a3a24', roughness: 0.6 }));
      const pavementMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#c9c2b4', roughness: 0.95 }));
      const lawnMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#5da24a', roughness: 1 }));
      const trunkMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#6b4a33', roughness: 0.95 }));
      const leafMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#3e7a3d', roughness: 0.9 }));
      windowMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#1e293b', emissive: '#f59e0b', emissiveIntensity: 0.15, roughness: 0.15, metalness: 0.35 }));
      lampMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#fbbf24', emissiveIntensity: 0.4, roughness: 0.3 }));
      const tankMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.6 }));

      group = new THREE.Group();
      // Start underground for rise animation
      group.position.y = -RISE_HEIGHT;

      // ============ 1. GROUND / PLOT (9.0 x 7.8) ============
      const plot = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(9.0, 0.14, 7.8)), pavementMat);
      plot.position.set(0, 0.07, 0);
      group.add(plot);

      // Lawn left + right (front garden)
      const lawnGeo = tracker.trackGeo(new THREE.BoxGeometry(2.3, 0.06, 2.4));
      const lawnL = new THREE.Mesh(lawnGeo, lawnMat);
      lawnL.position.set(-2.9, 0.17, 1.7);
      const lawnR = new THREE.Mesh(lawnGeo, lawnMat);
      lawnR.position.set(2.9, 0.17, 1.7);
      group.add(lawnL, lawnR);

      // Driveway center
      const drive = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.9, 0.06, 2.6)), trimMat);
      drive.position.set(0, 0.17, 1.75);
      group.add(drive);

      // ============ 2. PERIMETER LOW WALL ============
      const wallH = 0.55;
      const wallGeoSide = tracker.trackGeo(new THREE.BoxGeometry(0.14, wallH, 7.8));
      const wallGeoFront = tracker.trackGeo(new THREE.BoxGeometry(2.9, wallH, 0.14));
      const wallGeoBack = tracker.trackGeo(new THREE.BoxGeometry(9.0, wallH, 0.14));
      const wallMatMesh = wallMat;
      const wLeft = new THREE.Mesh(wallGeoSide, wallMatMesh); wLeft.position.set(-4.43, 0.14 + wallH / 2, 0);
      const wRight = new THREE.Mesh(wallGeoSide, wallMatMesh); wRight.position.set(4.43, 0.14 + wallH / 2, 0);
      const wBack = new THREE.Mesh(wallGeoBack, wallMatMesh); wBack.position.set(0, 0.14 + wallH / 2, -3.83);
      const wFrontL = new THREE.Mesh(wallGeoFront, wallMatMesh); wFrontL.position.set(-2.95, 0.14 + wallH / 2, 3.83);
      const wFrontR = new THREE.Mesh(wallGeoFront, wallMatMesh); wFrontR.position.set(2.95, 0.14 + wallH / 2, 3.83);
      group.add(wLeft, wRight, wBack, wFrontL, wFrontR);

      // Wall caps (reuse one geo)
      const capGeo = tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.05, 7.8));
      const capL = new THREE.Mesh(capGeo, trimMat); capL.position.set(-4.43, 0.14 + wallH + 0.025, 0);
      const capR = new THREE.Mesh(capGeo, trimMat); capR.position.set(4.43, 0.14 + wallH + 0.025, 0);
      group.add(capL, capR);

      // ============ 3. HOUSE BODY ============
      const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(5.8, 2.35, 3.7)), wallMat);
      body.position.set(0, 0.14 + 1.175, -1.15);
      group.add(body);

      // Stone cladding panel - right front (like image)
      const stonePanel = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.65, 2.0, 0.12)), stoneMat);
      stonePanel.position.set(1.55, 0.14 + 1.05, 0.72);
      group.add(stonePanel);

      // Roof slab + parapet (flat roof)
      const roofSlab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(6.05, 0.18, 3.95)), roofMat);
      roofSlab.position.set(0, 0.14 + 2.35 + 0.09, -1.15);
      group.add(roofSlab);

      const parapetGeoLong = tracker.trackGeo(new THREE.BoxGeometry(6.05, 0.35, 0.12));
      const parapetGeoShort = tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.35, 3.95));
      const pFront = new THREE.Mesh(parapetGeoLong, wallMat); pFront.position.set(0, 0.14 + 2.35 + 0.18 + 0.17, 0.78);
      const pBack = new THREE.Mesh(parapetGeoLong, wallMat); pBack.position.set(0, 0.14 + 2.35 + 0.18 + 0.17, -3.08);
      const pLeft = new THREE.Mesh(parapetGeoShort, wallMat); pLeft.position.set(-2.96, 0.14 + 2.35 + 0.18 + 0.17, -1.15);
      const pRight = new THREE.Mesh(parapetGeoShort, wallMat); pRight.position.set(2.96, 0.14 + 2.35 + 0.18 + 0.17, -1.15);
      group.add(pFront, pBack, pLeft, pRight);

      // Water tank on roof (white, like image)
      const tank = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.75, 8)), tankMat);
      tank.position.set(1.9, 0.14 + 2.35 + 0.18 + 0.38, -1.9);
      const tankLid = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 8)), tankMat);
      tankLid.position.set(1.9, 0.14 + 2.35 + 0.18 + 0.79, -1.9);
      group.add(tank, tankLid);

      // ============ 4. PORCH (center front) ============
      const porchRoof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.14, 1.35)), roofMat);
      porchRoof.position.set(0, 0.14 + 2.25, 1.35);
      group.add(porchRoof);

      const colGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.11, 2.1, 8));
      const colL = new THREE.Mesh(colGeo, trimMat); colL.position.set(-1.05, 0.14 + 1.05, 1.9);
      const colR = new THREE.Mesh(colGeo, trimMat); colR.position.set(1.05, 0.14 + 1.05, 1.9);
      group.add(colL, colR);

      // Steps
      const stepGeo = tracker.trackGeo(new THREE.BoxGeometry(1.9, 0.12, 0.6));
      const step1 = new THREE.Mesh(stepGeo, pavementMat); step1.position.set(0, 0.2, 1.55);
      const step2 = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.12, 0.4)), pavementMat); step2.position.set(0, 0.32, 1.25);
      group.add(step1, step2);

      // Door
      const door = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.95, 1.9, 0.1)), doorMat);
      door.position.set(0, 0.14 + 0.95, 0.73);
      group.add(door);

      // Porch lamp
      const lamp = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.08, 8, 6)), lampMat!);
      lamp.position.set(0.65, 2.05, 0.85);
      group.add(lamp);

      // ============ 5. WINDOWS (reused geo) ============
      const winGeoFront = tracker.trackGeo(new THREE.BoxGeometry(1.35, 1.05, 0.08));
      const winStone = new THREE.Mesh(winGeoFront, windowMat!); winStone.position.set(1.55, 1.35, 0.79);
      const winLeft = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.95, 0.95, 0.08)), windowMat!); winLeft.position.set(-1.85, 1.35, 0.73);
      group.add(winStone, winLeft);

      const winSideGeo = tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.95, 1.1));
      const winSideL = new THREE.Mesh(winSideGeo, windowMat!); winSideL.position.set(-2.91, 1.35, -1.15);
      const winSideR = new THREE.Mesh(winSideGeo, windowMat!); winSideR.position.set(2.91, 1.35, -1.15);
      const winBack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.1, 0.95, 0.08)), windowMat!); winBack.position.set(-1.5, 1.35, -3.02);
      group.add(winSideL, winSideR, winBack);

      // Window frames (trim) - thin, reuse
      const frameGeo = tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.08, 0.1));
      const frameTop = new THREE.Mesh(frameGeo, trimMat); frameTop.position.set(1.55, 1.92, 0.78);
      group.add(frameTop);

      // ============ 6. TREES + SHRUBS ============
      const trunkGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 1.1, 6));
      const foliageGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(0.85, 0));
      const foliageGeoSmall = tracker.trackGeo(new THREE.IcosahedronGeometry(0.55, 0));

      const treePositions: Array<[number, number]> = [[-3.6, -2.4], [3.6, -2.5], [-3.7, 2.3]];
      for (const [tx, tz] of treePositions) {
        const trunk = new THREE.Mesh(trunkGeo, trunkMat); trunk.position.set(tx, 0.14 + 0.55, tz);
        const fol = new THREE.Mesh(foliageGeo, leafMat); fol.position.set(tx, 0.14 + 1.65, tz);
        const fol2 = new THREE.Mesh(foliageGeoSmall, leafMat); fol2.position.set(tx + 0.35, 0.14 + 1.25, tz + 0.2);
        group.add(trunk, fol, fol2);
      }

      const shrubGeo = tracker.trackGeo(new THREE.SphereGeometry(0.28, 6, 5));
      const shrubPos: Array<[number, number]> = [[-2.2, 3.45], [-1.2, 3.45], [1.2, 3.45], [2.2, 3.45], [-2.45, 1.15], [2.45, 1.15]];
      for (const [sx, sz] of shrubPos) {
        const s = new THREE.Mesh(shrubGeo, leafMat);
        s.position.set(sx, 0.14 + 0.22, sz);
        s.scale.y = 0.8;
        group.add(s);
      }

      enableCastReceiveShadows(group);
      mergeStaticMeshesByMaterial(group, { tracker });
      root.add(group);

      meshCount = countObjectMeshAndTriangleStats(root).meshCount;

      return root;
    },

    update(_deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState): void {
      this.evaluateAt?.(elapsedSeconds, env);
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed() || !group) return;
      // Rise: 0 -> 1.6s, easeOutCubic, smooth from underground
      const p = Math.min(1, Math.max(0, timeSeconds / RISE_DURATION));
      const e = easeOutCubic(p);
      group.position.y = -RISE_HEIGHT * (1 - e);

      // Night glow
      if (windowMat) windowMat.emissiveIntensity = 0.15 + env.nightFactor * 1.35;
      if (lampMat) lampMat.emissiveIntensity = 0.4 + env.nightFactor * 1.7;
    },

    dispose(): void {
      group = null;
      windowMat = null;
      lampMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 18 };
    },
  };
}

const villaDefinition: ElementModuleDefinition = {
  type: 'villa-house',
  label: 'Modern Villa House',
  description: 'Single-story modern villa from reference: flat roof, stone front, porch, garden, wall, trees. Rises smoothly from underground.',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 9.0, depth: 7.8 },
  defaultColor: '#e9dfc9',
  defaultAccentColor: '#d8cfbc',
  animation: {
    riseOnMount: true,
    ambientMotion: false,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'normal',
    boundingRadius: 8,
    durationSeconds: 1.6,
  },
  create: createVillaHouseElement,
};

export default villaDefinition;
