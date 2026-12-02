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

const WEST_BRIDGE_SPEC = BRIDGE_ZONES.find((b) => b.id === 'bridge-west')!;

function createTwoLaneTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([56, 63, 73, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  if (ctx) {
    ctx.fillStyle = '#383f49';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1200; i++) {
      const px = ((Math.sin(i * 19.31) * 43758.5) % 1 + 1) % 1 * 256;
      const py = ((Math.sin(i * 47.17) * 21893.7) % 1 + 1) % 1 * 256;
      const v = 48 + (i % 22);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(px, py, 2, 2);
    }
    ctx.fillStyle = '#d9e2ec';
    ctx.fillRect(9, 0, 4, 256);
    ctx.fillRect(243, 0, 4, 256);
    ctx.fillStyle = '#e2e8f0';
    for (let y = 14; y < 256; y += 64) {
      ctx.fillRect(126, y, 4, 34);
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

function buildContinuousStrip(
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
    indices.push(b, n, b + 1, n, n + 1, b + 1);
    indices.push(b + 1, n + 1, b + 2, n + 1, n + 2, b + 2);
    indices.push(b + 2, n + 2, b + 3, n + 2, n + 3, b + 3);
    indices.push(b, b + 3, n, b + 3, n + 3, n);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createWestSecondaryBridgeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lampMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const len = ctx.placement.footprint.depth || WEST_BRIDGE_SPEC.deckLength;
      const w = ctx.placement.footprint.width || WEST_BRIDGE_SPEC.deckWidth;
      const roadW = w - 2.5;

      const roadTex = tracker.trackTex(createTwoLaneTexture());
      const deckMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          map: roadTex,
          roughness: 0.86,
          envMapIntensity: 0.22,
        })
      );
      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#8d948c',
          roughness: 0.88,
          metalness: 0.03,
          envMapIntensity: 0.2,
        })
      );
      const steelArchMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: ctx.settings.accentColor || '#3b5266',
          roughness: 0.42,
          metalness: 0.68,
        })
      );
      lampMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef08a',
          emissive: '#f59e0b',
          emissiveIntensity: 0.4,
          roughness: 0.2,
        })
      );

      const bridgeGroup = new THREE.Group();
      const apronLen = 5.5;
      const spanStart = -len / 2 + apronLen;
      const spanLen = len - apronLen * 2;
      const archRise = 1.9;

      const deckYAt = (z: number) => {
        if (Math.abs(z) >= len / 2 - apronLen) return 0.21;
        const u = (z - spanStart) / spanLen;
        return 0.21 + 0.5 * (1 - Math.cos(u * Math.PI * 2)) * archRise;
      };

      const steps = 22;
      const roadGeo = tracker.trackGeo(
        buildContinuousStrip(0, roadW, 0.2, -len / 2 - 0.12, len / 2 + 0.12, steps, deckYAt, 0.08)
      );
      const roadMesh = new THREE.Mesh(roadGeo, deckMat);
      roadMesh.castShadow = true;
      roadMesh.receiveShadow = true;
      bridgeGroup.add(roadMesh);

      const soffitGeo = tracker.trackGeo(
        buildContinuousStrip(
          0,
          roadW + 0.06,
          0.46,
          -len / 2 - 0.12,
          len / 2 + 0.12,
          steps,
          (z) => deckYAt(z) - 0.18,
          0.08
        )
      );
      const soffitMesh = new THREE.Mesh(soffitGeo, stoneMat);
      soffitMesh.castShadow = true;
      soffitMesh.receiveShadow = true;
      bridgeGroup.add(soffitMesh);

      for (const side of [-1, 1] as const) {
        const walkGeo = tracker.trackGeo(
          buildContinuousStrip(
            side * (roadW / 2 + 0.625),
            1.25,
            0.78,
            -len / 2 - 0.12,
            len / 2 + 0.12,
            steps,
            (z) => deckYAt(z) + 0.22,
            0.08
          )
        );
        const walk = new THREE.Mesh(walkGeo, stoneMat);
        walk.castShadow = true;
        walk.receiveShadow = true;

        const railGeo = tracker.trackGeo(
          buildContinuousStrip(
            side * (w / 2 - 0.14),
            0.24,
            0.9,
            -len / 2,
            len / 2,
            steps,
            (z) => deckYAt(z) + 1.08,
            0.08
          )
        );
        const rail = new THREE.Mesh(railGeo, steelArchMat);
        rail.castShadow = true;
        bridgeGroup.add(walk, rail);
      }

      // Flared stone wingwalls at river abutments
      const wingGeo = tracker.trackGeo(new THREE.BoxGeometry(0.75, 1.3, 4.0));
      for (const endSign of [-1, 1] as const) {
        for (const side of [-1, 1] as const) {
          const wing = new THREE.Mesh(wingGeo, stoneMat);
          wing.position.set(side * (w / 2 + 0.75), 0.1, endSign * (len / 2 + 1.5));
          wing.rotation.y = endSign * side * 0.3;
          wing.castShadow = true;
          wing.receiveShadow = true;
          bridgeGroup.add(wing);
        }
      }

      const abutGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.6, 4.4, 4.4));
      for (const endZ of [-len / 2 + 2.0, len / 2 - 2.0]) {
        const abut = new THREE.Mesh(abutGeo, stoneMat);
        abut.position.set(0, -2.2, endZ);
        abut.receiveShadow = true;
        bridgeGroup.add(abut);
      }

      const pierGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.1, 8.6, 3.0));
      for (const pz of [-len * 0.25, len * 0.25]) {
        const pier = new THREE.Mesh(pierGeo, stoneMat);
        pier.position.set(0, deckYAt(pz) - 4.5, pz);
        pier.castShadow = true;
        pier.receiveShadow = true;
        bridgeGroup.add(pier);
      }

      const ribSegs = 12;
      const archSpanLen = len * 0.56;
      const archHeight = 10.5;
      const ribSegGeo = tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.72, archSpanLen / ribSegs + 0.35));
      const hangerGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1, 6));
      const braceGeo = tracker.trackGeo(new THREE.BoxGeometry(w - 0.6, 0.45, 0.55));

      for (let i = 0; i < ribSegs; i++) {
        const t0 = i / ribSegs;
        const t1 = (i + 1) / ribSegs;
        const tm = (t0 + t1) * 0.5;
        const z = -archSpanLen / 2 + tm * archSpanLen;
        const ribY = deckYAt(z) + Math.sin(tm * Math.PI) * archHeight;
        const ribSlope = Math.cos(tm * Math.PI) * (archHeight * Math.PI / archSpanLen);

        for (const side of [-1, 1]) {
          const rx = side * (w / 2 - 0.45);
          const rib = new THREE.Mesh(ribSegGeo, steelArchMat);
          rib.position.set(rx, ribY, z);
          rib.rotation.x = -ribSlope;
          rib.castShadow = true;
          bridgeGroup.add(rib);

          const hLen = Math.max(0.5, ribY - deckYAt(z));
          const hanger = new THREE.Mesh(hangerGeo, steelArchMat);
          hanger.position.set(rx, deckYAt(z) + hLen * 0.5, z);
          hanger.scale.set(1, hLen, 1);
          bridgeGroup.add(hanger);
        }

        if (i >= 3 && i <= ribSegs - 4) {
          const brace = new THREE.Mesh(braceGeo, steelArchMat);
          brace.position.set(0, ribY, z);
          brace.castShadow = true;
          bridgeGroup.add(brace);
        }
      }

      const poleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 6));
      const globeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.28, 8, 6));
      for (const lz of [-len * 0.35, 0, len * 0.35]) {
        const by = deckYAt(lz) + 0.25;
        for (const side of [-1, 1]) {
          const lx = side * (w / 2 - 0.45);
          const pole = new THREE.Mesh(poleGeo, steelArchMat);
          pole.position.set(lx, by + 1.8, lz);
          const globe = new THREE.Mesh(globeGeo, lampMat);
          globe.position.set(lx, by + 3.7, lz);
          bridgeGroup.add(pole, globe);
        }
      }

      mergeStaticMeshesByMaterial(bridgeGroup, { tracker });
      root.add(bridgeGroup);

      meshCount = countObjectMeshAndTriangleStats(root).meshCount;

      return root;
    },

    update(_dt: number, _elapsed: number, env: EnvironmentUpdateState): void {
      this.evaluateAt?.(0, env);
    },

    evaluateAt(_timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      if (lampMat) {
        lampMat.emissiveIntensity = 0.28 + env.nightFactor * 2.1;
      }
    },

    dispose(): void {
      lampMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 28 };
    },
  };
}

const westSecondaryBridgeDefinition: ElementModuleDefinition = {
  id: 'bridge-west-secondary',
  type: 'west-secondary-bridge',
  label: 'West Harbor Steel-Arch Bridge',
  description: '2-lane steel through-arch secondary crossing connecting Quiet Gardens and Harbor Port.',
  role: 'bridge',
  infrastructureSlot: 'bridge-west',
  region: 'south',
  neighborhood: 'south-port',
  defaultVariant: 'steel-arch',
  variants: ['steel-arch'],
  defaultFootprint: {
    width: WEST_BRIDGE_SPEC.deckWidth,
    depth: WEST_BRIDGE_SPEC.deckLength,
  },
  defaultColor: '#8d948c',
  defaultAccentColor: '#3b5266',
  animation: {
    riseOnMount: false,
    ambientMotion: false,
    hasAnimation: false,
    importance: 'high',
    boundingRadius: 72,
  },
  create: createWestSecondaryBridgeElement,
};

export default westSecondaryBridgeDefinition;
