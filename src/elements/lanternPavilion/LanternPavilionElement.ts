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
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

/**
 * LanternPavilionElement — Self-Contained Pavilion Plugin
 * ---------------------------------------------------------------------------
 * Auto-discovered by Assist from `src/elements/`.
 * Zero edits to Core, WorldAPI, or Assist required to add or remove this file.
 */
export function createLanternPavilionElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lanternPivot: THREE.Group | null = null;
  let coreCrystalMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;
  let triangleEstimate = 0;
  let localTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const stoneColor = ctx.settings.color || '#a8a29e';
      const roofColor = ctx.settings.accentColor || '#1e3a5f';

      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: stoneColor, roughness: 0.88, metalness: 0.04 })
      );
      const bronzeMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#b48a3e', roughness: 0.28, metalness: 0.82 })
      );
      const roofMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.55, metalness: 0.15 })
      );
      coreCrystalMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde047',
          emissive: '#f59e0b',
          emissiveIntensity: 0.65,
          roughness: 0.15,
        })
      );

      const group = new THREE.Group();

      const step1 = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(2.15, 2.35, 0.24, 8)), stoneMat);
      step1.position.y = 0.12;
      const step2 = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(1.8, 1.95, 0.22, 8)), stoneMat);
      step2.position.y = 0.35;
      group.add(step1, step2);

      const colGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 2.35, 8));
      const capGeo = tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.18, 0.42));
      const corners = [
        [-1.12, -1.12],
        [1.12, -1.12],
        [-1.12, 1.12],
        [1.12, 1.12],
      ];
      for (const [cx, cz] of corners) {
        const col = new THREE.Mesh(colGeo, stoneMat);
        col.position.set(cx, 1.62, cz);
        const cap = new THREE.Mesh(capGeo, bronzeMat);
        cap.position.set(cx, 2.82, cz);
        group.add(col, cap);
      }

      const roofBase = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(2.35, 0.95, 8)), roofMat);
      roofBase.position.y = 3.35;
      const roofUpper = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(1.25, 0.75, 8)), roofMat);
      roofUpper.position.y = 3.95;
      const finial = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.18, 8, 6)), bronzeMat);
      finial.position.y = 4.42;
      group.add(roofBase, roofUpper, finial);

      lanternPivot = new THREE.Group();
      lanternPivot.position.y = 2.85;
      const chain = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.65, 6)), bronzeMat);
      chain.position.y = -0.32;
      const frame = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.26, 0.52, 6)), bronzeMat);
      frame.position.y = -0.82;
      const globe = new THREE.Mesh(tracker.trackGeo(new THREE.OctahedronGeometry(0.24, 0)), coreCrystalMat);
      globe.position.y = -0.82;
      lanternPivot.add(chain, frame, globe);
      group.add(lanternPivot);

      enableCastReceiveShadows(group);
      mergeStaticMeshesByMaterial(group, { tracker, skipObjects: new Set([lanternPivot]) });
      mergeStaticMeshesByMaterial(lanternPivot, { tracker });
      root.add(group);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    update(deltaSeconds: number, _elapsedSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      localTime += deltaSeconds;
      this.evaluateAt?.(localTime, env);
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      const t = Math.max(0, timeSeconds);
      localTime = t;
      if (lanternPivot) {
        lanternPivot.rotation.z = Math.sin(t * 1.4) * 0.07;
        lanternPivot.rotation.y = t * 0.35;
      }
      if (coreCrystalMat) {
        coreCrystalMat.emissiveIntensity = 0.55 + env.nightFactor * 1.9;
      }
    },

    dispose(): void {
      lanternPivot = null;
      coreCrystalMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const pavilionDefinition: ElementModuleDefinition = {
  type: 'lantern-pavilion',
  label: 'Lantern Pavilion',
  description: 'Octagonal stone pavilion with tiered canopy and suspended glowing brass lantern.',
  defaultVariant: 'heritage',
  variants: ['heritage', 'night-beacon'],
  defaultFootprint: { width: 5.2, depth: 5.2 },
  defaultColor: '#a8a29e',
  defaultAccentColor: '#1e3a5f',
  instances: [
    {
      id: 'pavilion-south-001',
      name: 'Crescent Lantern Pavilion',
      region: 'south',
      neighborhood: 'south-palms',
      variant: 'heritage',
      color: '#b6afa4',
      accentColor: '#1e3a5f',
      source: 'Auto-discovered South Palms pavilion',
    },
    {
      id: 'pavilion-north-001',
      name: 'Castle Watch Pavilion',
      region: 'north',
      neighborhood: 'north-castle',
      variant: 'night-beacon',
      color: '#a8a29e',
      accentColor: '#4c1d95',
      source: 'North Castle courtyard lantern pavilion',
    },
  ],
  animation: {
    riseOnMount: true,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'normal',
    boundingRadius: 7,
    durationSeconds: 8,
  },
  create: createLanternPavilionElement,
};

export default pavilionDefinition;
