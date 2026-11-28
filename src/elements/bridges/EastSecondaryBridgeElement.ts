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

const EAST_BRIDGE_SPEC = BRIDGE_ZONES.find((b) => b.id === 'bridge-east')!;

function createEastRoadTexture(): THREE.Texture {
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
    ctx.fillStyle = '#454952';
    ctx.fillRect(0, 0, 128, 256);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(10, 0, 3, 256);
    ctx.fillRect(115, 0, 3, 256);
    ctx.fillStyle = '#e2e8f0';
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

export function createEastSecondaryBridgeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lampMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const len = ctx.placement.footprint.depth || EAST_BRIDGE_SPEC.deckLength;
      const w = ctx.placement.footprint.width || EAST_BRIDGE_SPEC.deckWidth;
      const roadW = w - 2.4;

      const roadTex = tracker.trackTex(createEastRoadTexture());
      const deckMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: roadTex, roughness: 0.84 })
      );
      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: ctx.settings.color || '#b5a894', roughness: 0.86 })
      );
      const girderMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: ctx.settings.accentColor || '#57534e', roughness: 0.45, metalness: 0.65 })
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
      const archRise = 1.9;

      const deckYAt = (z: number) => {
        const t = Math.max(0, Math.min(1, (z + len / 2) / len));
        return 0.22 + Math.sin(t * Math.PI) * archRise;
      };

      const segGeo = tracker.trackGeo(new THREE.BoxGeometry(roadW, 0.55, segLen + 0.3));
      const walkGeo = tracker.trackGeo(new THREE.BoxGeometry(1.2, 0.78, segLen + 0.28));
      const girderGeo = tracker.trackGeo(new THREE.BoxGeometry(0.45, 1.35, segLen + 0.28));
      const railGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.95, segLen + 0.26));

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

          const girder = new THREE.Mesh(girderGeo, girderMat);
          girder.position.set(side * (w / 2 - 0.25), y - 0.78, z);
          girder.rotation.x = -slope;

          const rail = new THREE.Mesh(railGeo, stoneMat);
          rail.position.set(side * (w / 2 - 0.16), y + 0.68, z);
          rail.rotation.x = -slope;
          bridgeGroup.add(walk, girder, rail);
        }
      }

      // Limestone Abutments & 3 Riverbed Masonry Piers
      const abutGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.4, 4.4, 4.4));
      for (const endZ of [-len / 2 + 2.0, len / 2 - 2.0]) {
        const abut = new THREE.Mesh(abutGeo, stoneMat);
        abut.position.set(0, -2.2, endZ);
        bridgeGroup.add(abut);
      }

      const pierGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.1, 8.6, 3.2));
      const pierCutwaterGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.1, 1.4, 8.4, 6));
      for (const pz of [-len * 0.28, 0, len * 0.28]) {
        const py = deckYAt(pz);
        const pier = new THREE.Mesh(pierGeo, stoneMat);
        pier.position.set(0, py - 4.8, pz);
        bridgeGroup.add(pier);

        for (const side of [-1, 1]) {
          const cutwater = new THREE.Mesh(pierCutwaterGeo, stoneMat);
          cutwater.position.set(side * (w / 2 + 0.6), py - 4.7, pz);
          bridgeGroup.add(cutwater);
        }
      }

      // Promenade Pedestal Lamps along both railings
      const plinthGeo = tracker.trackGeo(new THREE.BoxGeometry(0.65, 1.4, 0.65));
      const postGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 2.2, 8));
      const globeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.28, 10, 10));
      for (const lz of [-len * 0.36, -len * 0.12, len * 0.12, len * 0.36]) {
        const by = deckYAt(lz) + 0.25;
        for (const side of [-1, 1]) {
          const lx = side * (w / 2 - 0.22);
          const plinth = new THREE.Mesh(plinthGeo, stoneMat);
          plinth.position.set(lx, by + 0.7, lz);
          const post = new THREE.Mesh(postGeo, girderMat);
          post.position.set(lx, by + 2.5, lz);
          const globe = new THREE.Mesh(globeGeo, lampMat);
          globe.position.set(lx, by + 3.7, lz);
          bridgeGroup.add(plinth, post, globe);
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

const eastSecondaryBridgeDefinition: ElementModuleDefinition = {
  id: 'bridge-east-secondary',
  type: 'east-secondary-bridge',
  label: 'East Corniche Girder Bridge',
  description: '2-lane stone-pier & steel girder secondary crossing linking Academy and Cafe Corniche.',
  role: 'bridge',
  infrastructureSlot: 'bridge-east',
  region: 'south',
  neighborhood: 'south-cafes',
  defaultVariant: 'girder-promenade',
  variants: ['girder-promenade'],
  defaultFootprint: {
    width: EAST_BRIDGE_SPEC.deckWidth,
    depth: EAST_BRIDGE_SPEC.deckLength,
  },
  defaultColor: '#b5a894',
  defaultAccentColor: '#57534e',
  create: createEastSecondaryBridgeElement,
};

export default eastSecondaryBridgeDefinition;
