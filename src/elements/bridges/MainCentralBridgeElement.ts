import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { BRIDGE_ZONES } from '../../data/worldConfig';
import { ElementResourceTracker } from '../shared/materialUtils';

const MAIN_BRIDGE_SPEC = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;

function createBridgeAsphaltTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([44, 50, 59, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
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
  const tex = new THREE.CanvasTexture(canvas);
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
    // Left wall (0-1)
    indices.push(b, b + 1, n, b + 1, n + 1, n);
    // Top face (1-2) facing +Y
    indices.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
    // Right wall (2-3)
    indices.push(b + 2, b + 3, n + 2, b + 3, n + 3, n + 2);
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
          side: THREE.DoubleSide,
        })
      );
      const concreteMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#939b91',
          roughness: 0.88,
          metalness: 0.03,
          envMapIntensity: 0.2,
          side: THREE.DoubleSide,
        })
      );
      const pylonMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: ctx.settings.color || '#ced4cd', roughness: 0.65, metalness: 0.14 })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: ctx.settings.accentColor || '#2f3d4c',
          roughness: 0.42,
          metalness: 0.7,
          side: THREE.DoubleSide,
        })
      );
      const cableMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.35, metalness: 0.8 })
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

      const bridgeGroup = new THREE.Group();

      // Smooth cosine-bell profile with flat horizontal approach ends at y = 0.24
      const apronLen = 6.5;
      const spanStart = -len / 2 + apronLen;
      const spanLen = len - apronLen * 2;
      const archRise = 3.2;

      const deckYAt = (z: number) => {
        if (Math.abs(z) >= len / 2 - apronLen) return 0.24;
        const u = (z - spanStart) / spanLen;
        return 0.24 + 0.5 * (1 - Math.cos(u * Math.PI * 2)) * archRise;
      };

      // 1. Continuous 4-lane asphalt ribbon, raised concrete median, sidewalks, and steel parapets
      const steps = 36;
      const roadGeo = tracker.trackGeo(
        buildContinuousBridgeStrip(0, roadwayW, 0.75, -len / 2 - 0.15, len / 2 + 0.15, steps, deckYAt, 0.08)
      );
      const roadMesh = new THREE.Mesh(roadGeo, deckMat);
      roadMesh.castShadow = true;
      roadMesh.receiveShadow = true;
      bridgeGroup.add(roadMesh);

      const medianGeo = tracker.trackGeo(
        buildContinuousBridgeStrip(
          0,
          0.56,
          0.34,
          -len / 2 + 4.5,
          len / 2 - 4.5,
          28,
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
      }

      // Flush dark steel expansion joints + flared river-bank wingwalls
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

      // 2. Heavy Abutment Foundations + Riverbed Piers + Twin Cable-Stayed Pylons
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
      const pylonLegGeo = tracker.trackGeo(new THREE.BoxGeometry(1.45, 23.5, 2.2));
      const pylonCrossGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 0.6, 1.4, 1.8));
      const cableGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1, 6));
      const beaconGeo = tracker.trackGeo(new THREE.SphereGeometry(0.42, 10, 10));

      for (const pz of pierOffsets) {
        const py = deckYAt(pz);
        const pier = new THREE.Mesh(pierGeo, concreteMat);
        pier.position.set(0, py - 5.1, pz);
        pier.castShadow = true;
        pier.receiveShadow = true;
        const cap = new THREE.Mesh(pierCapGeo, concreteMat);
        cap.position.set(0, py - 0.55, pz);
        bridgeGroup.add(pier, cap);

        for (const side of [-1, 1]) {
          const px = side * (w / 2 - 0.9);
          const leg = new THREE.Mesh(pylonLegGeo, pylonMat);
          leg.position.set(px, py + 11.4, pz);
          leg.castShadow = true;
          leg.receiveShadow = true;
          const beacon = new THREE.Mesh(beaconGeo, beaconMat);
          beacon.position.set(px, py + 23.4, pz);
          bridgeGroup.add(leg, beacon);

          const anchorTop = new THREE.Vector3(px, py + 20.6, pz);
          for (const dz of [-18, -12, 12, 18]) {
            const targetZ = pz + dz;
            if (Math.abs(targetZ) > len * 0.46) continue;
            const targetY = deckYAt(targetZ) + 0.4;
            const anchorDeck = new THREE.Vector3(px, targetY, targetZ);
            const mid = anchorTop.clone().add(anchorDeck).multiplyScalar(0.5);
            const cableLen = anchorTop.distanceTo(anchorDeck);
            const cable = new THREE.Mesh(cableGeo, cableMat);
            cable.position.copy(mid);
            cable.scale.set(1, cableLen, 1);
            cable.quaternion.setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              anchorDeck.clone().sub(anchorTop).normalize()
            );
            bridgeGroup.add(cable);
          }
        }

        const crossBeamTop = new THREE.Mesh(pylonCrossGeo, pylonMat);
        crossBeamTop.position.set(0, py + 21.6, pz);
        crossBeamTop.castShadow = true;
        const crossBeamMid = new THREE.Mesh(pylonCrossGeo, steelMat);
        crossBeamMid.position.set(0, py + 14.6, pz);
        crossBeamMid.castShadow = true;
        bridgeGroup.add(crossBeamTop, crossBeamMid);
      }

      // 3. Bridge Boulevard Lamps
      const poleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 4.2, 8));
      const globeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.32, 10, 10));
      for (const lz of [-len * 0.38, -len * 0.14, 0, len * 0.14, len * 0.38]) {
        const by = deckYAt(lz) + 0.25;
        for (const side of [-1, 1]) {
          const lx = side * (w / 2 - 0.55);
          const pole = new THREE.Mesh(poleGeo, steelMat);
          pole.position.set(lx, by + 2.1, lz);
          const globe = new THREE.Mesh(globeGeo, lampMat);
          globe.position.set(lx, by + 4.35, lz);
          bridgeGroup.add(pole, globe);
        }
      }

      root.add(bridgeGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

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
      if (beaconMat) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
        beaconMat.emissiveIntensity = 0.35 + pulse * (0.9 + env.nightFactor * 1.4);
      }
    },

    dispose(): void {
      lampMat = null;
      beaconMat = null;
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
