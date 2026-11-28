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

const MAIN_BRIDGE_SPEC = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;

function createBridgeAsphaltTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([64, 68, 76, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3b4048';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1200; i++) {
      const v = 50 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    // 4-lane markings: outer white edge lines + inner lane dashes + double yellow center
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(18, 0, 4, 256);
    ctx.fillRect(234, 0, 4, 256);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(123, 0, 3, 256);
    ctx.fillRect(130, 0, 3, 256);
    ctx.fillStyle = '#cbd5e1';
    for (let y = 12; y < 256; y += 64) {
      ctx.fillRect(72, y, 3, 34);
      ctx.fillRect(181, y, 3, 34);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 8);
  tex.needsUpdate = true;
  return tex;
}

export function createMainCentralBridgeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lampMat: THREE.MeshStandardMaterial | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const len = ctx.placement.footprint.depth || MAIN_BRIDGE_SPEC.deckLength;
      const w = ctx.placement.footprint.width || MAIN_BRIDGE_SPEC.deckWidth;
      const roadwayW = w - 3.4;

      const asphaltTex = tracker.trackTex(createBridgeAsphaltTexture());
      const deckMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: asphaltTex, roughness: 0.82, metalness: 0.05 })
      );
      const concreteMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#b4aca0', roughness: 0.85, metalness: 0.04 })
      );
      const pylonMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: ctx.settings.color || '#d6d0c4', roughness: 0.65, metalness: 0.15 })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: ctx.settings.accentColor || '#334155', roughness: 0.38, metalness: 0.72 })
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

      // 1. Gently arched 4-lane deck + sidewalks + parapets (meets y=0.18 at z = ±len/2)
      const segments = 12;
      const segLen = len / segments;
      const archRise = 3.8;
      const deckSegGeo = tracker.trackGeo(new THREE.BoxGeometry(roadwayW, 0.7, segLen + 0.35));
      const sidewalkGeo = tracker.trackGeo(new THREE.BoxGeometry(1.7, 0.95, segLen + 0.32));
      const railGeo = tracker.trackGeo(new THREE.BoxGeometry(0.32, 1.05, segLen + 0.3));
      const medianGeo = tracker.trackGeo(new THREE.BoxGeometry(0.65, 0.45, segLen + 0.28));

      const deckYAt = (z: number) => {
        const t = Math.max(0, Math.min(1, (z + len / 2) / len));
        return 0.25 + Math.sin(t * Math.PI) * archRise;
      };

      for (let i = 0; i < segments; i++) {
        const t = (i + 0.5) / segments;
        const z = -len / 2 + t * len;
        const y = deckYAt(z);
        const slope = Math.cos(t * Math.PI) * (archRise * Math.PI / len);

        const roadSeg = new THREE.Mesh(deckSegGeo, deckMat);
        roadSeg.position.set(0, y - 0.35, z);
        roadSeg.rotation.x = -slope;
        bridgeGroup.add(roadSeg);

        const median = new THREE.Mesh(medianGeo, concreteMat);
        median.position.set(0, y + 0.18, z);
        median.rotation.x = -slope;
        bridgeGroup.add(median);

        for (const side of [-1, 1]) {
          const walk = new THREE.Mesh(sidewalkGeo, concreteMat);
          walk.position.set(side * (roadwayW / 2 + 0.85), y - 0.15, z);
          walk.rotation.x = -slope;
          bridgeGroup.add(walk);

          const parapet = new THREE.Mesh(railGeo, steelMat);
          parapet.position.set(side * (w / 2 - 0.18), y + 0.8, z);
          parapet.rotation.x = -slope;
          bridgeGroup.add(parapet);
        }
      }

      // 2. Heavy Abutment Foundations + Riverbed Piers extending cleanly underwater
      const abutGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.8, 4.8, 5.2));
      for (const endZ of [-len / 2 + 2.2, len / 2 - 2.2]) {
        const abut = new THREE.Mesh(abutGeo, concreteMat);
        abut.position.set(0, -2.38, endZ);
        bridgeGroup.add(abut);
      }

      const pierOffsets = [-len * 0.23, len * 0.23];
      const pierGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 1.4, 9.5, 4.0));
      const pierCapGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 2.2, 0.8, 4.8));
      const pylonLegGeo = tracker.trackGeo(new THREE.BoxGeometry(1.4, 23.0, 2.2));
      const pylonCrossGeo = tracker.trackGeo(new THREE.BoxGeometry(w + 0.6, 1.4, 1.8));
      const cableGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1, 6));
      const beaconGeo = tracker.trackGeo(new THREE.SphereGeometry(0.42, 10, 10));

      for (const pz of pierOffsets) {
        const py = deckYAt(pz);
        const pier = new THREE.Mesh(pierGeo, concreteMat);
        pier.position.set(0, py - 5.1, pz);
        const cap = new THREE.Mesh(pierCapGeo, concreteMat);
        cap.position.set(0, py - 0.55, pz);
        bridgeGroup.add(pier, cap);

        // Twin architectural cable-stayed pylons
        for (const side of [-1, 1]) {
          const px = side * (w / 2 - 0.9);
          const leg = new THREE.Mesh(pylonLegGeo, pylonMat);
          leg.position.set(px, py + 11.2, pz);
          const beacon = new THREE.Mesh(beaconGeo, beaconMat);
          beacon.position.set(px, py + 23.1, pz);
          bridgeGroup.add(leg, beacon);

          // Fan 4 stay cables fore & aft on each side
          const anchorTop = new THREE.Vector3(px, py + 20.5, pz);
          for (const dz of [-18, -12, 12, 18]) {
            const targetZ = pz + dz;
            if (Math.abs(targetZ) > len * 0.48) continue;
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
        crossBeamTop.position.set(0, py + 21.4, pz);
        const crossBeamMid = new THREE.Mesh(pylonCrossGeo, steelMat);
        crossBeamMid.position.set(0, py + 14.5, pz);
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

      enableCastReceiveShadows(bridgeGroup);
      root.add(bridgeGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_dt: number, elapsed: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      if (lampMat) {
        lampMat.emissiveIntensity = 0.3 + env.nightFactor * 2.2;
      }
      if (beaconMat) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2);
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
      return { meshCount, triangleEstimate: meshCount * 28 };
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
  defaultColor: '#d6d0c4',
  defaultAccentColor: '#334155',
  create: createMainCentralBridgeElement,
};

export default mainCentralBridgeDefinition;
