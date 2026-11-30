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
  createSignTexture,
  createStripedAwningTexture,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

/**
 * ShopElement — Self-Contained Market & Boutique Shop Plugin
 * ---------------------------------------------------------------------------
 * Auto-discovered by Assist from `src/elements/`.
 * Owns its metadata, seed instances, Three.js geometry, striped awning,
 * display stall, animations, and complete GPU cleanup.
 */
export function createShopElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let windowMat: THREE.MeshStandardMaterial | null = null;
  let lanternMat: THREE.MeshStandardMaterial | null = null;
  let lanternGroup: THREE.Group | null = null;
  let meshCount = 0;
  let triangleEstimate = 0;
  let localTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const wallHex = ctx.settings.color || '#d2b89a';
      const awningHex = ctx.settings.accentColor || '#b45309';

      const awningTex = tracker.trackTex(createStripedAwningTexture(awningHex, '#fffbeb'));
      const signTex = tracker.trackTex(
        createSignTexture(ctx.name, 'MARKET BOUTIQUE', '#1e293b', '#fef3c7', '#fb923c')
      );

      const baseMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#646059', roughness: 0.9 }));
      const wallMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: wallHex, roughness: 0.82 }));
      const woodMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.65 }));
      const awningMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: awningTex, roughness: 0.72, side: THREE.DoubleSide })
      );
      const signMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', map: signTex, roughness: 0.45 }));
      windowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#f59e0b', emissiveIntensity: 0.3, roughness: 0.25 })
      );
      lanternMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fbbf24', emissiveIntensity: 0.5, roughness: 0.2 })
      );

      const group = new THREE.Group();

      const plinth = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.6, 0.24, 3.6)), baseMat);
      plinth.position.set(0, 0.12, 0.1);
      group.add(plinth);

      const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.2, 2.35, 2.5)), wallMat);
      body.position.set(0, 1.4, -0.35);
      group.add(body);

      const roof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.55, 0.22, 2.85)), woodMat);
      roof.position.set(0, 2.68, -0.35);
      group.add(roof);

      const shopWin = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.45, 1.05, 0.1)), windowMat);
      shopWin.position.set(0.55, 1.42, 0.92);
      const door = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.8, 1.75, 0.12)), woodMat);
      door.position.set(-0.92, 1.12, 0.92);
      group.add(shopWin, door);

      const awning = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.35, 0.08, 1.05)), awningMat);
      awning.position.set(0, 2.18, 1.38);
      awning.rotation.x = 0.25;
      group.add(awning);

      const signBack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.2, 0.64, 0.12)), woodMat);
      signBack.position.set(0, 3.12, 0.95);
      const signFace = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.05, 0.54)), signMat);
      signFace.position.set(0, 3.12, 1.02);
      group.add(signBack, signFace);

      const stallTable = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.65, 0.65)), woodMat);
      stallTable.position.set(0.55, 0.56, 1.35);
      group.add(stallTable);

      const goodsColors = ['#dc2626', '#eab308', '#0284c7', '#16a34a'];
      const jarGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8));
      goodsColors.forEach((col, i) => {
        const jar = new THREE.Mesh(
          jarGeo,
          tracker.trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 }))
        );
        jar.position.set(0.08 + i * 0.31, 1.01, 1.35);
        group.add(jar);
      });

      lanternGroup = new THREE.Group();
      lanternGroup.position.set(-1.35, 2.02, 1.45);
      const cord = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 6)), woodMat);
      cord.position.y = -0.12;
      const bulb = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.11, 6, 5)), lanternMat);
      bulb.position.y = -0.28;
      lanternGroup.add(cord, bulb);
      group.add(lanternGroup);

      enableCastReceiveShadows(group);
      mergeStaticMeshesByMaterial(group, { tracker, skipObjects: new Set([lanternGroup]) });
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
      if (lanternGroup) {
        lanternGroup.rotation.z = Math.sin(t * 1.7) * 0.08;
      }
      if (windowMat) windowMat.emissiveIntensity = 0.25 + env.nightFactor * 1.2;
      if (lanternMat) lanternMat.emissiveIntensity = 0.4 + env.nightFactor * 1.6;
    },

    dispose(): void {
      windowMat = null;
      lanternMat = null;
      lanternGroup = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const shopDefinition: ElementModuleDefinition = {
  type: 'shop',
  label: 'Market Shop',
  description:
    'Boutique bazaar stall with striped awning, display counter, colorful goods, and painted signboard.',
  defaultVariant: 'bazaar',
  variants: ['bazaar', 'studio', 'bakery'],
  defaultFootprint: { width: 4.8, depth: 4.6 },
  defaultColor: '#d2b89a',
  defaultAccentColor: '#b45309',
  instances: [
    {
      id: 'shop-north-001',
      name: 'Saffron & Silk',
      region: 'north',
      neighborhood: 'north-market',
      variant: 'bazaar',
      color: '#dec5a4',
      accentColor: '#b45309',
      source: 'Market Square spice boutique',
    },
    {
      id: 'shop-north-002',
      name: 'Academy Books',
      region: 'north',
      neighborhood: 'north-school',
      variant: 'studio',
      color: '#cbd5e1',
      accentColor: '#334155',
      source: 'Academy District bookshop',
    },
    {
      id: 'shop-south-001',
      name: 'Atelier Azure',
      region: 'south',
      neighborhood: 'south-artists',
      variant: 'studio',
      color: '#e6d3bd',
      accentColor: '#1d4ed8',
      source: 'Artists Quarter gallery shop',
    },
    {
      id: 'shop-south-002',
      name: 'Harbor Chandlery',
      region: 'south',
      neighborhood: 'south-port',
      variant: 'bazaar',
      color: '#cbd5e1',
      accentColor: '#0369a1',
      source: 'Harbor Port maritime outfitter',
    },
    {
      id: 'shop-north-003',
      name: 'Citadel Brassworks',
      region: 'north',
      neighborhood: 'north-castle',
      variant: 'bazaar',
      color: '#d6c7b2',
      accentColor: '#92400e',
      source: 'Castle Quarter artisan shop',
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
  create: createShopElement,
};

export default shopDefinition;
