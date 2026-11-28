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
  enableCastReceiveShadows,
} from '../shared/materialUtils';

const WEST_BRIDGE_SPEC = BRIDGE_ZONES.find((b) => b.id === 'bridge-west')!;

function createTwoLaneTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([68, 72, 80, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#414650';
    ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(10, 0, 3, 256);
    ctx.fillRect(115, 0, 3, 256);
    ctx.fillStyle = '#fbbf24';
    for (let y = 14; y < 256; y += 64) {
      ctx.fillRect(62, y, 4, 34);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 9);
  tex.needsUpdate = true;
  return tex;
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
      const roadW = w - 2.4;

      const roadTex = tracker.trackTex(createTwoLaneTexture());
      const deckMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: roadTex, roughness: 0.84 })
      );
      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#9c9284', roughness: 0.86, metalness: 0.04 })
      );
      const steelArchMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: ctx.settings.accentColor || '#3b5266', roughness: 0.42, metalness: 0.68 })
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
      const segments = 10;
      const segLen = len / segments;
      const archRise = 2.1;

      const deckYAt = (z: number) => {
        const t = Math.max(0, Math.min(1, (z + len / 2) / len));
        return 0.22 + Math.sin(t * Math.PI) * archRise;
      };

      const segGeo = tracker.trackGeo(new THREE.BoxGeometry(roadW, 0.55, segLen + 0.3));
      const walkGeo = tracker.trackGeo(new THREE.BoxGeometry(1.2, 0.78, segLen + 0.28));
      const railGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.9, segLen + 0.26));

      for (let i = 0; i < segments; i++) {
        const t = (i + 0.5) / segments;
        const z = -len / 2 + t * len;
        const y = deckYAt(z);
        const slope = Math.cos(t * Math.PI) * (archRise * Math.PI / len);

        const deck = new THREE.Mesh(segGeo, deckMat);
        deck.position.set(0, y - 0.28, z);
        deck.rotation.x = -slope;
        bridgeGroup.add(deck);

        for (const side of [-1, 1]) {
          const walk = new THREE.Mesh(walkGeo, stoneMat);
          walk.position.set(side * (roadW / 2 + 0.6), y - 0.1, z);
          walk.rotation.x = -slope;
          const rail = new THREE.Mesh(railGeo, steelArchMat);
          rail.position.set(side * (w / 2 - 0.14), y + 0.65, z);
          rail.rotation.x = -slope;
          bridgeGroup.add(walk, rail);
        }
      }

      // Abutments & river piers anchored into riverbed
      const abutGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.4, 4.4, 4.4));
      for (const endZ of [-len / 2 + 2.0, len / 2 - 2.0]) {
        const abut = new THREE.Mesh(abutGeo, stoneMat);
        abut.position.set(0, -2.2, endZ);
        bridgeGroup.add(abut);
      }

      const pierGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.0, 8.6, 3.0));
      for (const pz of [-len * 0.26, len * 0.26]) {
        const pier = new THREE.Mesh(pierGeo, stoneMat);
        pier.position.set(0, deckYAt(pz) - 4.5, pz);
        bridgeGroup.add(pier);
      }

      // Steel through-arch ribs + vertical hangers across center river span
      const ribSegs = 12;
      const spanLen = len * 0.56;
      const archHeight = 10.5;
      const ribSegGeo = tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.72, spanLen / ribSegs + 0.35));
      const hangerGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1, 6));
      const braceGeo = tracker.trackGeo(new THREE.BoxGeometry(w - 0.6, 0.45, 0.55));

      for (let i = 0; i < ribSegs; i++) {
        const t0 = i / ribSegs;
        const t1 = (i + 1) / ribSegs;
        const tm = (t0 + t1) * 0.5;
        const z = -spanLen / 2 + tm * spanLen;
        const ribY = deckYAt(z) + Math.sin(tm * Math.PI) * archHeight;
        const ribSlope = Math.cos(tm * Math.PI) * (archHeight * Math.PI / spanLen);

        for (const side of [-1, 1]) {
          const rx = side * (w / 2 - 0.45);
          const rib = new THREE.Mesh(ribSegGeo, steelArchMat);
          rib.position.set(rx, ribY, z);
          rib.rotation.x = -ribSlope;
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
          bridgeGroup.add(brace);
        }
      }

      // Bridge lamps
      const poleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 8));
      const globeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.28, 10, 10));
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

      enableCastReceiveShadows(bridgeGroup);
      root.add(bridgeGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_dt: number, _elapsed: number, env: EnvironmentUpdateState): void {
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
      return { meshCount, triangleEstimate: meshCount * 26 };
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
  defaultColor: '#9c9284',
  defaultAccentColor: '#3b5266',
  create: createWestSecondaryBridgeElement,
};

export default westSecondaryBridgeDefinition;
