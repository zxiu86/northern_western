import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
} from '../../api/APIContract';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

/**
 * TreeElement — Self-Contained Organic Tree Plugin
 * ---------------------------------------------------------------------------
 * Auto-discovered by Assist from `src/elements/`.
 * Supports `palm`, `cypress`, and `oak` variants with multi-part tapered
 * trunk, stone pit collar, layered canopy, wind sway, and complete GPU cleanup.
 */
export function createTreeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let crownGroup: THREE.Group | null = null;
  let meshCount = 0;
  let triangleEstimate = 0;
  let localTime = 0;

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
      const foliageColor =
        ctx.settings.color || (variant === 'palm' ? '#4a8f4d' : variant === 'cypress' ? '#365f44' : '#4b7f48');
      const leafMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: foliageColor, roughness: 0.78, metalness: 0.03 })
      );
      const stoneMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#8a857b', roughness: 0.9 }));

      const group = new THREE.Group();

      const collar = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.68, 0.78, 0.16, 8)), stoneMat);
      collar.position.y = 0.08;
      group.add(collar);

      crownGroup = new THREE.Group();

      if (variant === 'palm') {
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
        const clusterMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.6 }));
        const dates = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.22, 6, 5)), clusterMat);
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
          const cone = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(t.r, t.h, 7)), leafMat);
          cone.position.y = t.y;
          crownGroup.add(cone);
        }
      } else {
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
          const puff = new THREE.Mesh(tracker.trackGeo(new THREE.DodecahedronGeometry(p.r, 0)), leafMat);
          puff.position.set(p.x, p.y, p.z);
          crownGroup.add(puff);
        }
      }

      group.add(crownGroup);
      group.scale.setScalar(sizeScale);
      enableCastReceiveShadows(group);
      mergeStaticMeshesByMaterial(group, { tracker, skipObjects: new Set([crownGroup]) });
      mergeStaticMeshesByMaterial(crownGroup, { tracker });
      root.add(group);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    update(deltaSeconds: number): void {
      if (tracker.isDisposed() || !crownGroup) return;
      localTime += deltaSeconds;
      this.evaluateAt?.(localTime, { isNight: false, nightFactor: 0 });
    },

    evaluateAt(timeSeconds: number): void {
      if (tracker.isDisposed() || !crownGroup) return;
      const t = Math.max(0, timeSeconds);
      localTime = t;
      const phase = (manifest.id.charCodeAt(0) || 1) * 0.7;
      crownGroup.rotation.z = Math.sin(t * 1.3 + phase) * 0.035;
      crownGroup.rotation.x = Math.cos(t * 0.9 + phase) * 0.02;
    },

    dispose(): void {
      crownGroup = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const treeDefinition: ElementModuleDefinition = {
  type: 'tree',
  label: 'Urban Tree',
  description: 'Organic palm, cypress, or oak tree with stone pit collar and gentle wind sway.',
  defaultVariant: 'standard',
  variants: ['standard', 'palm', 'cypress', 'oak'],
  defaultFootprint: { width: 2.8, depth: 2.8 },
  defaultColor: '#4a8f4d',
  defaultAccentColor: '#5b402c',
  instances: [
    {
      id: 'tree-south-palms-01',
      name: 'Oasis Date Palm I',
      region: 'south',
      neighborhood: 'south-palms',
      variant: 'palm',
      size: 'large',
      footprint: { width: 3.4, depth: 3.4 },
      source: 'Palm Oasis avenue tree',
    },
    {
      id: 'tree-south-palms-02',
      name: 'Oasis Date Palm II',
      region: 'south',
      neighborhood: 'south-palms',
      variant: 'palm',
      size: 'medium',
      source: 'Palm Oasis avenue tree',
    },
    {
      id: 'tree-north-quiet-01',
      name: 'Quiet Cedar Cypress I',
      region: 'north',
      neighborhood: 'north-quiet',
      variant: 'cypress',
      size: 'large',
      footprint: { width: 3.4, depth: 3.4 },
      source: 'Quiet Gardens grove',
    },
    {
      id: 'tree-north-quiet-02',
      name: 'Quiet Heritage Oak',
      region: 'north',
      neighborhood: 'north-quiet',
      variant: 'oak',
      size: 'medium',
      source: 'Quiet Gardens courtyard oak',
    },
    {
      id: 'tree-north-school-01',
      name: 'Academy Courtyard Oak',
      region: 'north',
      neighborhood: 'north-school',
      variant: 'oak',
      size: 'large',
      footprint: { width: 3.4, depth: 3.4 },
      source: 'Academy District shade tree',
    },
    {
      id: 'tree-south-cafes-01',
      name: 'Corniche Date Palm I',
      region: 'south',
      neighborhood: 'south-cafes',
      variant: 'palm',
      size: 'large',
      footprint: { width: 3.4, depth: 3.4 },
      source: 'Cafe Corniche waterfront palm',
    },
    {
      id: 'tree-south-cafes-02',
      name: 'Corniche Date Palm II',
      region: 'south',
      neighborhood: 'south-cafes',
      variant: 'palm',
      size: 'medium',
      source: 'Cafe Corniche patio palm',
    },
    {
      id: 'tree-north-castle-01',
      name: 'Citadel Cypress',
      region: 'north',
      neighborhood: 'north-castle',
      variant: 'cypress',
      size: 'large',
      footprint: { width: 3.4, depth: 3.4 },
      source: 'Castle Quarter courtyard cypress',
    },
    {
      id: 'tree-south-artists-01',
      name: 'Atelier Olive Oak',
      region: 'south',
      neighborhood: 'south-artists',
      variant: 'oak',
      size: 'medium',
      source: 'Artists Quarter shade tree',
    },
  ],
  animation: {
    riseOnMount: true,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'low',
    boundingRadius: 6,
    durationSeconds: 8,
  },
  create: createTreeElement,
};

export default treeDefinition;
