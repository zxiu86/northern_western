import * as THREE from 'three';
import { ElementContext, ElementInstance, ElementManifest, EnvironmentUpdateState } from '../../api/APIContract';
import {
  ElementResourceTracker,
  createSignTexture,
  createStripedAwningTexture,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

/**
 * ShopElement — Self-Contained Market & Boutique Shop Plugin
 * ---------------------------------------------------------------------------
 * Features stone base, timber framing, rolled fabric awning, exterior display
 * table with colorful spice/craft goods, painted signboard, and warm lantern.
 */
export function createShopElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let windowMat: THREE.MeshStandardMaterial | null = null;
  let lanternMat: THREE.MeshStandardMaterial | null = null;
  let lanternGroup: THREE.Group | null = null;
  let meshCount = 0;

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
      const awningMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', map: awningTex, roughness: 0.72, side: THREE.DoubleSide }));
      const signMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#ffffff', map: signTex, roughness: 0.45 }));
      windowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#f59e0b', emissiveIntensity: 0.3, roughness: 0.25 })
      );
      lanternMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fbbf24', emissiveIntensity: 0.5, roughness: 0.2 })
      );

      const group = new THREE.Group();

      // 1. Stone floor plinth (bottom at y = 0)
      const plinth = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.6, 0.24, 3.6)), baseMat);
      plinth.position.set(0, 0.12, 0.1);
      group.add(plinth);

      // 2. Main shop walls
      const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.2, 2.35, 2.5)), wallMat);
      body.position.set(0, 1.4, -0.35);
      group.add(body);

      // Flat roof with timber overhang
      const roof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.55, 0.22, 2.85)), woodMat);
      roof.position.set(0, 2.68, -0.35);
      group.add(roof);

      // 3. Shop front window & arched door
      const shopWin = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.45, 1.05, 0.1)), windowMat);
      shopWin.position.set(0.55, 1.42, 0.92);
      const door = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.8, 1.75, 0.12)), woodMat);
      door.position.set(-0.92, 1.12, 0.92);
      group.add(shopWin, door);

      // 4. Striped awning + wooden support posts
      const awning = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.35, 0.08, 1.05)), awningMat);
      awning.position.set(0, 2.18, 1.38);
      awning.rotation.x = 0.25;
      group.add(awning);

      // 5. Signboard on roof facade
      const signBack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.2, 0.64, 0.12)), woodMat);
      signBack.position.set(0, 3.12, 0.95);
      const signFace = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.05, 0.54)), signMat);
      signFace.position.set(0, 3.12, 1.02);
      group.add(signBack, signFace);

      // 6. Outdoor display stall + colorful merchandise crates/jars
      const stallTable = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.65, 0.65)), woodMat);
      stallTable.position.set(0.55, 0.56, 1.35);
      group.add(stallTable);

      const goodsColors = ['#dc2626', '#eab308', '#0284c7', '#16a34a'];
      goodsColors.forEach((col, i) => {
        const jar = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8)),
          tracker.trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 }))
        );
        jar.position.set(0.08 + i * 0.31, 1.01, 1.35);
        group.add(jar);
      });

      // 7. Hanging lantern
      lanternGroup = new THREE.Group();
      lanternGroup.position.set(-1.35, 2.02, 1.45);
      const cord = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 6)), woodMat);
      cord.position.y = -0.12;
      const bulb = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), lanternMat);
      bulb.position.y = -0.28;
      lanternGroup.add(cord, bulb);
      group.add(lanternGroup);

      enableCastReceiveShadows(group);
      root.add(group);

      meshCount = 0;
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState): void {
      if (lanternGroup) {
        lanternGroup.rotation.z = Math.sin(elapsedSeconds * 1.7) * 0.08;
      }
      if (windowMat) windowMat.emissiveIntensity = 0.25 + env.nightFactor * 1.2;
      if (lanternMat) lanternMat.emissiveIntensity = 0.4 + env.nightFactor * 1.6;
    },

    dispose(): void {
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 22 };
    },
  };
}
