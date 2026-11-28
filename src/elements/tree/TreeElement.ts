import * as THREE from 'three';
import { ElementContext, ElementInstance, ElementManifest } from '../../api/APIContract';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';

/**
 * TreeElement — Self-Contained Organic Tree Plugin
 * ---------------------------------------------------------------------------
 * Supports `palm`, `cypress`, and `oak` variants (auto-adapting to region if
 * unspecified) with multi-part tapered trunk, roots/planter ring, layered
 * canopy clusters, gentle wind sway, and complete GPU cleanup.
 */
export function createTreeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let crownGroup: THREE.Group | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const sizeScale = ctx.settings.size === 'large' ? 1.22 : ctx.settings.size === 'small' ? 0.82 : 1.0;
      const variant =
        ctx.variant && ctx.variant !== 'standard'
          ? ctx.variant
          : ctx.placement.region === 'south'
            ? 'palm'
            : 'cypress';

      const barkMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: variant === 'palm' ? '#7c5c42' : '#5b402c', roughness: 0.92, metalness: 0.02 })
      );
      const foliageColor = ctx.settings.color || (variant === 'palm' ? '#4a8f4d' : variant === 'cypress' ? '#365f44' : '#4b7f48');
      const leafMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: foliageColor, roughness: 0.78, metalness: 0.03 })
      );
      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#8a857b', roughness: 0.9 })
      );

      const group = new THREE.Group();

      // Ground tree-pit stone collar (bottom at y = 0)
      const collar = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.68, 0.78, 0.16, 10)), stoneMat);
      collar.position.y = 0.08;
      group.add(collar);

      crownGroup = new THREE.Group();

      if (variant === 'palm') {
        // Segmented slightly curved palm trunk
        const trunkSegGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 0.95, 8));
        let curY = 0.55;
        let curX = 0;
        for (let i = 0; i < 4; i++) {
          const seg = new THREE.Mesh(trunkSegGeo, barkMat);
          seg.position.set(curX, curY, 0);
          seg.rotation.z = -0.06 * i;
          seg.scale.set(1 - i * 0.09, 1, 1 - i * 0.09);
          group.add(seg);
          curY += 0.88;
          curX += 0.07 * i;
        }

        // Crown at top of trunk
        crownGroup.position.set(curX, curY - 0.15, 0);
        const frondGeo = tracker.trackGeo(new THREE.ConeGeometry(0.28, 1.85, 5));
        const frondCount = 7;
        for (let i = 0; i < frondCount; i++) {
          const angle = (i / frondCount) * Math.PI * 2;
          const frondPivot = new THREE.Group();
          frondPivot.rotation.y = angle;
          const frond = new THREE.Mesh(frondGeo, leafMat);
          frond.rotation.z = -Math.PI * 0.36;
          frond.position.set(0.85, -0.08, 0);
          frondPivot.add(frond);
          crownGroup.add(frondPivot);
        }
        // Date cluster accent
        const clusterMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.6 }));
        const dates = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.22, 8, 8)), clusterMat);
        dates.position.y = -0.22;
        crownGroup.add(dates);
      } else if (variant === 'cypress') {
        const trunk = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.26, 1.4, 8)), barkMat);
        trunk.position.y = 0.7;
        group.add(trunk);

        crownGroup.position.y = 1.25;
        const tiers = [
          { r: 0.78, h: 1.5, y: 0.75 },
          { r: 0.62, h: 1.4, y: 1.75 },
          { r: 0.4, h: 1.2, y: 2.65 },
        ];
        for (const t of tiers) {
          const cone = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(t.r, t.h, 9)), leafMat);
          cone.position.y = t.y;
          crownGroup.add(cone);
        }
      } else {
        // Broadleaf oak
        const trunk = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.3, 1.8, 8)), barkMat);
        trunk.position.y = 0.9;
        group.add(trunk);

        crownGroup.position.y = 2.25;
        const puffs = [
          { x: 0, y: 0.35, z: 0, r: 0.95 },
          { x: 0.62, y: 0.05, z: 0.32, r: 0.68 },
          { x: -0.58, y: 0.1, z: -0.35, r: 0.7 },
          { x: 0.15, y: 0.75, z: -0.25, r: 0.65 },
        ];
        for (const p of puffs) {
          const puff = new THREE.Mesh(tracker.trackGeo(new THREE.DodecahedronGeometry(p.r, 1)), leafMat);
          puff.position.set(p.x, p.y, p.z);
          crownGroup.add(puff);
        }
      }

      group.add(crownGroup);
      group.scale.setScalar(sizeScale);
      enableCastReceiveShadows(group);
      root.add(group);

      meshCount = 0;
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_deltaSeconds: number, elapsedSeconds: number): void {
      if (!crownGroup) return;
      const phase = (manifest.id.charCodeAt(0) || 1) * 0.7;
      crownGroup.rotation.z = Math.sin(elapsedSeconds * 1.3 + phase) * 0.035;
      crownGroup.rotation.x = Math.cos(elapsedSeconds * 0.9 + phase) * 0.02;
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
