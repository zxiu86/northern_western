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
  createPlasterBumpTexture,
  createSignTexture,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

/**
 * HouseElement — Follower & Residential Architecture Plugin
 * ---------------------------------------------------------------------------
 * Auto-discovered by Assist from `src/elements/`.
 * Supports North (gabled slate/limestone) & South (terracotta courtyard)
 * variants, follower nameplate plaques, glowing night windows, and full disposal.
 */
export function createHouseElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let windowMat: THREE.MeshStandardMaterial | null = null;
  let porchLampMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const sizeScale = ctx.settings.size === 'large' ? 1.14 : ctx.settings.size === 'small' ? 0.86 : 1.0;
      const isNorth = ctx.placement.region === 'north';
      const wallColor = ctx.settings.color || (isNorth ? '#d8cfc2' : '#e4c9a8');
      const roofColor = ctx.settings.accentColor || (isNorth ? '#4a5568' : '#b4533c');

      const bumpMap = tracker.trackTex(createPlasterBumpTexture());

      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#78736a', roughness: 0.9, metalness: 0.04, bumpMap, bumpScale: 0.025 })
      );
      const wallMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.82, metalness: 0.02, bumpMap, bumpScale: 0.02 })
      );
      const roofMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.72, metalness: 0.06 })
      );
      const trimMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#5b3c26', roughness: 0.62, metalness: 0.05 })
      );
      windowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef3c7',
          emissive: '#f59e0b',
          emissiveIntensity: 0.25,
          roughness: 0.2,
          metalness: 0.1,
        })
      );
      porchLampMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde68a',
          emissive: '#fbbf24',
          emissiveIntensity: 0.45,
          roughness: 0.25,
        })
      );

      const group = new THREE.Group();

      const plinth = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.8, 0.28, 3.6)), stoneMat);
      plinth.position.set(0, 0.14, 0);
      group.add(plinth);

      const bodyHeight = ctx.settings.size === 'large' ? 2.6 : 2.15;
      const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.4, bodyHeight, 3.1)), wallMat);
      body.position.set(0, 0.28 + bodyHeight / 2, -0.1);
      group.add(body);

      if (isNorth) {
        const roofCone = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(2.75, 1.35, 4)), roofMat);
        roofCone.rotation.y = Math.PI / 4;
        roofCone.position.set(0, 0.28 + bodyHeight + 0.67, -0.1);
        group.add(roofCone);
      } else {
        const roofSlab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.65, 0.24, 3.35)), roofMat);
        roofSlab.position.set(0, 0.28 + bodyHeight + 0.12, -0.1);
        const upperParapet = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.75, 0.22, 3.45)), wallMat);
        upperParapet.position.set(0, 0.28 + bodyHeight + 0.3, -0.1);
        const terraceShade = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.8, 0.08, 1.5)), trimMat);
        terraceShade.position.set(-0.5, 0.28 + bodyHeight + 0.85, -0.2);
        group.add(roofSlab, upperParapet, terraceShade);
      }

      const chimney = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.38, 0.95, 0.38)), stoneMat);
      chimney.position.set(1.05, 0.28 + bodyHeight + 0.48, -0.75);
      group.add(chimney);

      const porchStep = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.14, 0.75)), stoneMat);
      porchStep.position.set(0, 0.35, 1.65);
      group.add(porchStep);

      const doorFrame = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.95, 1.55, 0.12)), trimMat);
      doorFrame.position.set(0, 1.05, 1.46);
      const doorLeaf = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.75, 1.42, 0.15)), roofMat);
      doorLeaf.position.set(0, 1.0, 1.47);
      group.add(doorFrame, doorLeaf);

      const porchLamp = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.1, 8, 8)), porchLampMat);
      porchLamp.position.set(0.62, 1.75, 1.54);
      group.add(porchLamp);

      const frontWinGeo = tracker.trackGeo(new THREE.BoxGeometry(0.68, 0.72, 0.08));
      const winL = new THREE.Mesh(frontWinGeo, windowMat);
      winL.position.set(-1.05, 1.45, 1.45);
      const winR = new THREE.Mesh(frontWinGeo, windowMat);
      winR.position.set(1.05, 1.45, 1.45);
      group.add(winL, winR);

      const sideWinGeo = tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.72, 0.85));
      const sideWinL = new THREE.Mesh(sideWinGeo, windowMat);
      sideWinL.position.set(-1.71, 1.45, -0.1);
      const sideWinR = new THREE.Mesh(sideWinGeo, windowMat);
      sideWinR.position.set(1.71, 1.45, -0.1);
      group.add(sideWinL, sideWinR);

      const residentLabel = (ctx.metadata.followerName as string) || ctx.name;
      const plaqueTex = tracker.trackTex(
        createSignTexture(residentLabel, ctx.placement.neighborhood.toUpperCase(), '#1e293b', '#f8fafc', '#d4a373')
      );
      const plaqueMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.45 })
      );
      const plaque = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(1.15, 0.34)), plaqueMat);
      plaque.position.set(0, 2.08, 1.47);
      group.add(plaque);

      const planter = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.75, 0.28, 0.32)), stoneMat);
      planter.position.set(-1.08, 0.42, 1.62);
      const shrub = new THREE.Mesh(
        tracker.trackGeo(new THREE.DodecahedronGeometry(0.24, 0)),
        tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#4d7c4f', roughness: 0.88 }))
      );
      shrub.position.set(-1.08, 0.65, 1.62);
      group.add(planter, shrub);

      group.scale.setScalar(sizeScale);
      enableCastReceiveShadows(group);
      root.add(group);

      meshCount = 0;
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_deltaSeconds: number, _elapsedSeconds: number, env: EnvironmentUpdateState): void {
      this.evaluateAt?.(0, env);
    },

    evaluateAt(_timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      if (windowMat) {
        windowMat.emissiveIntensity = 0.22 + env.nightFactor * 1.25;
      }
      if (porchLampMat) {
        porchLampMat.emissiveIntensity = 0.35 + env.nightFactor * 1.6;
      }
    },

    dispose(): void {
      windowMat = null;
      porchLampMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 24 };
    },
  };
}

const houseDefinition: ElementModuleDefinition = {
  type: 'house',
  label: 'Residence House',
  description:
    'Regional home (North gabled stone or South terracotta terrace) with glowing windows and resident nameplate.',
  defaultVariant: 'standard',
  variants: ['standard', 'courtyard', 'villa'],
  defaultFootprint: { width: 5.2, depth: 5.0 },
  defaultColor: '#dccab4',
  defaultAccentColor: '#b4533c',
  animation: {
    riseOnMount: true,
    ambientMotion: false,
    hasAnimation: false,
    visibilityPolicy: 'throttle-offscreen',
    importance: 'low',
    boundingRadius: 6,
  },
  create: createHouseElement,
};

export default houseDefinition;
