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
  enableCastReceiveShadows,
} from '../shared/materialUtils';

export function createLanternFountainElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lanternOrb: THREE.Mesh | null = null;
  let lanternMat: THREE.MeshStandardMaterial | null = null;
  let waterRing: THREE.Mesh | null = null;
  let meshCount = 0;
  let localTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const basinColor = ctx.settings.color || '#9ca3af';
      const accentColor = ctx.settings.accentColor || '#f59e0b';
      const scale =
        ctx.settings.size === 'large' ? 1.15 : ctx.settings.size === 'small' ? 0.85 : 1.0;

      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: basinColor, roughness: 0.85 })
      );
      const waterMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          roughness: 0.2,
          metalness: 0.1,
        })
      );
      lanternMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef08a',
          emissive: accentColor,
          emissiveIntensity: 0.4,
          roughness: 0.3,
        })
      );

      const group = new THREE.Group();

      // حوض النافورة (القاعدة عند y = 0)
      const basin = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.3, 1.45, 0.45, 16)),
        stoneMat
      );
      basin.position.y = 0.225;

      // سطح الماء
      waterRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 0.1, 16)),
        waterMat
      );
      waterRing.position.y = 0.42;

      // العمود الوسطي
      const pillar = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 1.4, 12)),
        stoneMat
      );
      pillar.position.y = 1.1;

      // الفانوس العلوي (واجهته باتجاه +Z)
      lanternOrb = new THREE.Mesh(
        tracker.trackGeo(new THREE.SphereGeometry(0.28, 14, 14)),
        lanternMat
      );
      lanternOrb.position.set(0, 1.95, 0.15);

      group.add(basin, waterRing, pillar, lanternOrb);
      group.scale.setScalar(scale);

      enableCastReceiveShadows(group);
      root.add(group);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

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

      if (lanternOrb) {
        lanternOrb.position.y = 1.95 + Math.sin(t * 2.2) * 0.05;
      }
      if (waterRing) {
        const pulse = 1 + Math.sin(t * 3.0) * 0.02;
        waterRing.scale.set(pulse, 1, pulse);
      }
      if (lanternMat) {
        lanternMat.emissiveIntensity = 0.35 + env.nightFactor * 1.75;
      }
    },

    dispose(): void {
      lanternOrb = null;
      lanternMat = null;
      waterRing = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 28 };
    },
  };
}

const lanternFountainDefinition: ElementModuleDefinition = {
  type: 'lantern-fountain',
  label: 'Lantern Fountain',
  description: 'Stone fountain with animated water ripples and night-glowing lantern orb.',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 3.2, depth: 3.2 },
  defaultColor: '#9ca3af',
  defaultAccentColor: '#f59e0b',
  instances: [
    {
      id: 'lantern-fountain-south-01',
      name: 'Corniche Lantern Fountain',
      region: 'south',
      neighborhood: 'south-cafes',
      size: 'medium',
    },
  ],
  animation: {
    riseOnMount: true,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'normal',
    boundingRadius: 6,
    durationSeconds: 6,
  },
  create: createLanternFountainElement,
};

export default lanternFountainDefinition;
