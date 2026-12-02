import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { BRIDGE_ZONES } from '../../data/worldConfig';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';
import { createCanvas2D, getCanvas2DContext } from '../../world/canvasUtils';

const MAIN_BRIDGE_SPEC = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;

function createBridgeAsphaltTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    const data = new Uint8Array([44, 50, 59, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  if (ctx) {
    ctx.fillStyle = '#2c323b';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i++) {
      const px = ((Math.sin(i * 19.31) * 43758.5) % 1 + 1) % 1 * 256;
      const py = ((Math.sin(i * 47.17) * 21893.7) % 1 + 1) % 1 * 256;
      const v = 38 + (i % 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(px, py, 2, 2);
    }
    // Crisp 4-lane markings matching arterial edge lines + lane dashes + double yellow center
    ctx.fillStyle = '#d9e2ec';
    ctx.fillRect(9, 0, 4, 256);
    ctx.fillRect(243, 0, 4, 256);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(123, 0, 3, 256);
    ctx.fillRect(130, 0, 3, 256);
    ctx.fillStyle = '#cbd5e1';
    for (let y = 12; y < 256; y += 64) {
      ctx.fillRect(68, y, 3, 34);
      ctx.fillRect(185, y, 3, 34);
    }
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds one continuous, Z-fight-free 3D arched ribbon strip with top surface + side walls
 * so deck, sidewalks, and parapets connect smoothly to approach roads without segment seams.
 */
function buildContinuousBridgeStrip(
  centerX: number,
  width: number,
  thickness: number,
  zStart: number,
  zEnd: number,
  steps: number,
  topYFn: (z: number) => number,
  uvScaleZ = 0.08
): THREE.BufferGeometry {
  const hw = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = zStart + (zEnd - zStart) * t;
    const topY = topYFn(z);
    const botY = topY - thickness;
    const v = (z - zStart) * uvScaleZ;

    // 4 profile vertices per slice: left-bottom(0), left-top(1), right-top(2), right-bottom(3)
    positions.push(
      centerX - hw, botY, z,
      centerX - hw, topY, z,
      centerX + hw, topY, z,
      centerX + hw, botY, z
    );
    uvs.push(0, v, 0, v, 1, v, 1, v);
  }

  for (let i = 0; i < steps; i++) {
    const b = i * 4;
    const n = (i + 1) * 4;
    // Left wall (0-1) outward -X
    indices.push(b, n, b + 1, n, n + 1, b + 1);
    // Top face (1-2) outward +Y
    indices.push(b + 1, n + 1, b + 2, n + 1, n + 2, b + 2);
    // Right wall (2-3) outward +X
    indices.push(b + 2, n + 2, b + 3, n + 2, n + 3, b + 3);
    // Bottom face (3-0) outward -Y (closed soffit so under-bridge views never see backfaces)
    indices.push(b, b + 3, n, b + 3, n + 3, n);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createMainCentralBridgeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lampMat: THREE.MeshStandardMaterial | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let ledMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;
  let animTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const len = ctx.placement.footprint.depth || MAIN_BRIDGE_SPEC.deckLength;
      const w = ctx.placement.footprint.width || MAIN_BRIDGE_SPEC.deckWidth;
      const roadwayW = w - 3.4;

      const asphaltTex = tracker.trackTex(createBridgeAsphaltTexture());
      const deckMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          map: asphaltTex,
          roughness: 0.84,
          metalness: 0.03,
          envMapIntensity: 0.22,
        })
      );
      const concreteMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#939b91',
          roughness: 0.88,
          metalness: 0.03,
          envMapIntensity: 0.2,
        })
      );
      // Pylon - lighter, smoother, more premium concrete
      const pylonMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: ctx.settings.color || '#e8eae6',
          roughness: 0.48,
          metalness: 0.08,
          envMapIntensity: 0.35,
        })
      );
      const pylonAccentMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: ctx.settings.accentColor || '#2f3d4c',
          roughness: 0.35,
          metalness: 0.55,
        })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: ctx.settings.accentColor || '#2f3d4c',
          roughness: 0.42,
          metalness: 0.7,
        })
      );
      const polishedSteelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#d7dde3',
          roughness: 0.22,
          metalness: 0.95,
          envMapIntensity: 0.9,
        })
      );
      const cableMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.28, metalness: 0.85 })
      );
      lampMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef08a',
          emissive: '#f59e0b',
          emissiveIntensity: 0.45,
          roughness: 0.2,
        })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fca5a5',
          emissive: '#ef4444',
          emissiveIntensity: 0.6,
          roughness: 0.2,
        })
      );
      ledMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef3c7',
          emissive: '#fbbf24',
          emissiveIntensity: 0.25,
          roughness: 0.3,
        })
      );

      const bridgeGroup = new THREE.Group();

      // Level flat horizontal bridge profile at y = 0.24 (no center arch hump or slope)
      const deckYAt = (_z: number) => 0.24;

      // 1. Continuous 4-lane asphalt wearing course + solid concrete structural soffit beneath
      const steps = 24;
      const roadGeo = tracker.trackGeo(
        buildContinuousBridgeStrip(0, roadwayW, 0.22, -len / 2 - 0.15, len / 2 + 0.15, steps, deckYAt, 0.08)
      );
      const roadMesh = new THREE.Mesh(roadGeo, deckMat);
      roadMesh.castShadow = true;
      roadMesh.receiveShadow = true;
      bridgeGroup.add(roadMesh);

      const soffitGeo = tracker.trackGeo(
        buildContinuousBridgeStrip(
          0,
          roadwayW + 0.06,
          0.56,
          -len / 2 - 0.15,
          len / 2 + 0.15,
          steps,
          (z) => deckYAt(z) - 0.2,
          0.08
        )
      );
      const soffitMesh = new THREE.Mesh(soffitGeo, concreteMat);
      soffitMesh.castShadow = true;
      soffitMesh.receiveShadow = true;
      bridgeGroup.add(soffitMesh);

      // Central steel box spine tucked cleanly flush beneath concrete soffit
      const spineGeo = tracker.trackGeo(
        buildContinuousBridgeStrip(0, 1.5, 0.36, -len / 2, len / 2, steps, (z) => deckYAt(z) - 0.74, 0.08)
      );
      const spineMesh = new THREE.Mesh(spineGeo, steelMat);
      bridgeGroup.add(spineMesh);

      // Transverse concrete cross-girders beneath deck soffit for authentic bridge underside depth
      const crossGirderGeo = tracker.trackGeo(new THREE.BoxGeometry(roadwayW - 0.6, 0.24, 0.46));
      for (let gz = -len / 2 + 8; gz <= len / 2 - 8; gz += 9) {
        const cg = new THREE.Mesh(crossGirderGeo, concreteMat);
        cg.position.set(0, deckYAt(gz) - 0.84, gz);
        cg.castShadow = true;
        cg.receiveShadow = true;
        bridgeGroup.add(cg);
      }

      const medianGeo = tracker.trackGeo(
        buildContinuousBridgeStrip(
          0,
          0.56,
          0.34,
          -len / 2 + 4.5,
          len / 2 - 4.5,
          20,
          (z) => {
            const distFromEnd = len / 2 - 4.5 - Math.abs(z);
            const taper = Math.min(1, Math.max(0, distFromEnd / 3.5));
            return deckYAt(z) + 0.3 * taper;
          },
          0.08
        )
      );
      const medianMesh = new THREE.Mesh(medianGeo, concreteMat);
      medianMesh.castShadow = true;
      medianMesh.receiveShadow = true;
      bridgeGroup.add(medianMesh);

      // Sidewalks + parapet base - same positions, plus new elegant balustrade on top
      const balusterGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 1.12, 6));
      const topRailGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 1, 8));

      for (const side of [-1, 1] as const) {
        const walkGeo = tracker.trackGeo(
          buildContinuousBridgeStrip(
            side * (roadwayW / 2 + 0.85),
            1.7,
            0.92,
            -len / 2 - 0.15,
            len / 2 + 0.15,
            steps,
            (z) => deckYAt(z) + 0.26,
            0.08
          )
        );
        const walkMesh = new THREE.Mesh(walkGeo, concreteMat);
        walkMesh.castShadow = true;
        walkMesh.receiveShadow = true;

        const railGeo = tracker.trackGeo(
          buildContinuousBridgeStrip(
            side * (w / 2 - 0.18),
            0.3,
            1.02,
            -len / 2,
            len / 2,
            steps,
            (z) => deckYAt(z) + 1.24,
            0.08
          )
        );
        const railMesh = new THREE.Mesh(railGeo, steelMat);
        railMesh.castShadow = true;
        bridgeGroup.add(walkMesh, railMesh);

        // LED strip on outer edge of parapet - glows at night
        const ledStripGeo = tracker.trackGeo(
          buildContinuousBridgeStrip(
            side * (w / 2 + 0.02),
            0.08,
            0.07,
            -len / 2,
            len / 2,
            steps,
            (z) => deckYAt(z) + 1.3,
            0.08
          )
        );
        const ledStrip = new THREE.Mesh(ledStripGeo, ledMat!);
        bridgeGroup.add(ledStrip);

        // Polished top handrail - continuous, same builder so no seams
        const handRailGeo = tracker.trackGeo(
          buildContinuousBridgeStrip(
            side * (w / 2 - 0.18),
            0.16,
            0.12,
            -len / 2,
            len / 2,
            steps,
            (z) => deckYAt(z) + 2.46,
            0.08
          )
        );
        const handRail = new THREE.Mesh(handRailGeo, polishedSteelMat);
        handRail.castShadow = true;
        bridgeGroup.add(handRail);

        // Balusters every 2.2m between parapet and handrail
        for (let bz = -len / 2 + 1.1; bz < len / 2; bz += 2.2) {
          const bal = new THREE.Mesh(balusterGeo, polishedSteelMat);
          bal.position.set(side * (w / 2 - 0.18), deckYAt(bz) + 1.85, bz);
          bridgeGroup.add(bal);
        }
      }

      // Flush dark steel expansion joints + flared river-bank wingwalls - UNTOUCHED
      const jointGeo = tracker.trackGeo(new THREE.BoxGeometry(roadwayW + 0.1, 0.04, 0.36));
      const wingWallGeo = tracker.trackGeo(new THREE.BoxGeometry(0.85, 1.45, 4.6));
      for (const endSign of [-1, 1] as const) {
        const joint = new THREE.Mesh(jointGeo, steelMat);
        joint.position.set(0, 0.23, endSign * (len / 2 - 0.05));
        bridgeGroup.add(joint);

        for (const side of [-1, 1] as const) {
          const wing = new THREE.Mesh(wingWallGeo, concreteMat);
          wing.position.set(side * (w / 2 + 0.85), 0.12, endSign * (len / 2 + 1.8));
          wing.rotation.y = endSign * side * 0.32;
          wing.castShadow = true;
          wing.receiveShadow = true;
          bridgeGroup.add(wing);
        }
      }

      // 2. Abutments + Piers + New A-Frame Pylons
      const abutGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 2.2, 4.8, 5.6));
      for (const endZ of [-len / 2 + 2.2, len / 2 - 2.2]) {
        const abut = new THREE.Mesh(abutGeo, concreteMat);
        abut.position.set(0, -2.38, endZ);
        abut.receiveShadow = true;
        bridgeGroup.add(abut);
      }

      const pierOffsets = [-len * 0.22, len * 0.22];
      const pierGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.6, 9.5, 4.0));
      const pierCapGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 2.4, 0.8, 4.8));
      const pierPlinthGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 2.8, 0.9, 5.2));
      const cableGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1, 6));
      const beaconGeo = tracker.trackGeo(new THREE.SphereGeometry(0.42, 8, 6));
      const crownGeo = tracker.trackGeo(new THREE.ConeGeometry(0.95, 1.3, 4));
      crownGeo.rotateY(Math.PI / 4);
      const medallionGeo = tracker.trackGeo(new THREE.CircleGeometry(1.05, 18));
      const anchorGeo = tracker.trackGeo(new THREE.SphereGeometry(0.22, 6, 5));

      // Tapered square pylon leg - reused geometry, scaled per leg
      const legGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.62, 1.08, 1, 4));
      legGeo.rotateY(Math.PI / 4);
      const pedestalGeo = tracker.trackGeo(new THREE.BoxGeometry(2.6, 1.1, 3.1));
      const collarGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.22, 1.22, 0.35, 4));
      collarGeo.rotateY(Math.PI / 4);
      const archGeo = tracker.trackGeo(new THREE.TorusGeometry((w / 2 - 0.9) * 0.62, 0.32, 6, 20, Math.PI));

      const makeCable = (a: THREE.Vector3, b: THREE.Vector3) => {
        const dir = b.clone().sub(a);
        const cableLen = dir.length();
        const cable = new THREE.Mesh(cableGeo, cableMat);
        cable.position.copy(a).add(b).multiplyScalar(0.5);
        cable.scale.set(1, cableLen, 1);
        cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        return cable;
      };

      for (const pz of pierOffsets) {
        const py = deckYAt(pz);
        const pier = new THREE.Mesh(pierGeo, concreteMat);
        pier.position.set(0, py - 5.1, pz);
        pier.castShadow = true;
        pier.receiveShadow = true;
        const cap = new THREE.Mesh(pierCapGeo, concreteMat);
        cap.position.set(0, py - 0.55, pz);
        const plinth = new THREE.Mesh(pierPlinthGeo, concreteMat);
        plinth.position.set(0, py - 9.7, pz);
        bridgeGroup.add(pier, cap, plinth);

        // Decorative arch portal between the two legs
        const arch = new THREE.Mesh(archGeo, pylonMat);
        arch.position.set(0, py + 12.8, pz);
        arch.castShadow = true;
        bridgeGroup.add(arch);

        for (const side of [-1, 1]) {
          const px = side * (w / 2 - 0.9);
          const base = new THREE.Vector3(px, py, pz);
          const top = new THREE.Vector3(px * 0.28, py + 22.2, pz);
          const dir = top.clone().sub(base);
          const legLen = dir.length();

          const pedestal = new THREE.Mesh(pedestalGeo, concreteMat);
          pedestal.position.set(px, py + 0.35, pz);
          pedestal.castShadow = true;
          pedestal.receiveShadow = true;
          bridgeGroup.add(pedestal);

          // Inclined tapered leg - A-Frame
          const leg = new THREE.Mesh(legGeo, pylonMat);
          leg.position.copy(base).add(top).multiplyScalar(0.5);
          leg.scale.set(1, legLen, 1);
          leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
          leg.castShadow = true;
          leg.receiveShadow = true;
          bridgeGroup.add(leg);

          // Two collars along the leg for rhythm
          for (const t of [0.32, 0.68]) {
            const collarPos = base.clone().lerp(top, t);
            const collar = new THREE.Mesh(collarGeo, pylonAccentMat);
            collar.position.copy(collarPos);
            collar.scale.set(1, 1, 1);
            collar.quaternion.copy(leg.quaternion);
            bridgeGroup.add(collar);
          }

          // Crown + beacon
          const crown = new THREE.Mesh(crownGeo, pylonAccentMat);
          crown.position.set(top.x, top.y + 0.7, top.z);
          crown.castShadow = true;
          bridgeGroup.add(crown);

          const beacon = new THREE.Mesh(beaconGeo, beaconMat!);
          beacon.position.set(top.x, top.y + 1.9, top.z);
          bridgeGroup.add(beacon);

          // Fan cables - denser, more elegant
          const anchorTop = new THREE.Vector3(top.x, top.y - 0.8, top.z);
          for (const dz of [-24, -18, -12, -6, 6, 12, 18, 24]) {
            const targetZ = pz + dz;
            if (Math.abs(targetZ) > len * 0.46) continue;
            const targetY = deckYAt(targetZ) + 0.4;
            const anchorDeck = new THREE.Vector3(px, targetY, targetZ);
            bridgeGroup.add(makeCable(anchorTop, anchorDeck));
            const anchorDot = new THREE.Mesh(anchorGeo, pylonAccentMat);
            anchorDot.position.copy(anchorDeck);
            bridgeGroup.add(anchorDot);
          }
        }

        // Cross beams - widths follow the A-Frame taper
        const topBeamW = (w / 2 - 0.9) * 0.28 * 2 + 2.4;
        const midBeamW = (w / 2 - 0.9) * 0.58 * 2 + 2.2;
        const crossTopGeo = tracker.trackGeo(new THREE.BoxGeometry(topBeamW, 1.1, 1.7));
        const crossMidGeo = tracker.trackGeo(new THREE.BoxGeometry(midBeamW, 1.0, 1.6));

        const crossBeamTop = new THREE.Mesh(crossTopGeo, pylonMat);
        crossBeamTop.position.set(0, py + 21.4, pz);
        crossBeamTop.castShadow = true;
        const crossBeamMid = new THREE.Mesh(crossMidGeo, pylonAccentMat);
        crossBeamMid.position.set(0, py + 14.4, pz);
        crossBeamMid.castShadow = true;
        bridgeGroup.add(crossBeamTop, crossBeamMid);

        // Medallions on both faces
        for (const fz of [-1, 1]) {
          const med = new THREE.Mesh(medallionGeo, pylonAccentMat);
          med.position.set(0, py + 21.4, pz + fz * 0.88);
          if (fz < 0) med.rotation.y = Math.PI;
          bridgeGroup.add(med);
        }
      }

      // 3. Modern Boulevard Lamps - curved arm + LED head
      const poleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.07, 0.13, 4.6, 8));
      const headGeo = tracker.trackGeo(new THREE.BoxGeometry(0.95, 0.14, 0.26));
      const headGlowGeo = tracker.trackGeo(new THREE.BoxGeometry(0.85, 0.05, 0.18));
      for (const lz of [-len * 0.38, -len * 0.14, 0, len * 0.14, len * 0.38]) {
        const by = deckYAt(lz) + 0.25;
        for (const side of [-1, 1]) {
          const lx = side * (w / 2 - 0.55);
          const pole = new THREE.Mesh(poleGeo, steelMat);
          pole.position.set(lx, by + 2.3, lz);
          pole.castShadow = true;

          const armStart = new THREE.Vector3(lx, by + 4.55, lz);
          const armEnd = new THREE.Vector3(lx - side * 0.95, by + 4.25, lz);
          const armDir = armEnd.clone().sub(armStart);
          const arm = new THREE.Mesh(cableGeo, steelMat);
          arm.position.copy(armStart).add(armEnd).multiplyScalar(0.5);
          arm.scale.set(1, armDir.length(), 1);
          arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir.normalize());

          const head = new THREE.Mesh(headGeo, steelMat);
          head.position.copy(armEnd);
          const glow = new THREE.Mesh(headGlowGeo, lampMat!);
          glow.position.set(armEnd.x, armEnd.y - 0.09, armEnd.z);

          bridgeGroup.add(pole, arm, head, glow);
        }
      }

      mergeStaticMeshesByMaterial(bridgeGroup, { tracker });
      root.add(bridgeGroup);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;

      return root;
    },

    update(dt: number, _elapsed: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      animTime += dt;
      this.evaluateAt?.(animTime, env);
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      const t = Math.max(0, timeSeconds);
      animTime = t;
      if (lampMat) {
        lampMat.emissiveIntensity = 0.3 + env.nightFactor * 2.2;
      }
      if (ledMat) {
        ledMat.emissiveIntensity = 0.15 + env.nightFactor * 2.6;
      }
      if (beaconMat) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
        beaconMat.emissiveIntensity = 0.35 + pulse * (0.9 + env.nightFactor * 1.4);
      }
    },

    dispose(): void {
      lampMat = null;
      beaconMat = null;
      ledMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 32 };
    },
  };
}

const mainCentralBridgeDefinition: ElementModuleDefinition = {
  id: 'bridge-main-central',
  type: 'main-central-bridge',
  label: 'Main Central Cable Bridge',
  description: '4-lane cable-stayed arterial crossing linking North and South main boulevards.',
  role: 'bridge',
  infrastructureSlot: 'bridge-center',
  region: 'north',
  neighborhood: 'north-castle',
  defaultVariant: 'cable-stayed',
  variants: ['cable-stayed'],
  defaultFootprint: {
    width: MAIN_BRIDGE_SPEC.deckWidth,
    depth: MAIN_BRIDGE_SPEC.deckLength,
  },
  defaultColor: '#ced4cd',
  defaultAccentColor: '#2f3d4c',
  animation: {
    riseOnMount: false,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'throttle-offscreen',
    importance: 'high',
    boundingRadius: 85,
    offscreenUpdateInterval: 0.75,
    durationSeconds: 6,
  },
  create: createMainCentralBridgeElement,
};

export default mainCentralBridgeDefinition;
