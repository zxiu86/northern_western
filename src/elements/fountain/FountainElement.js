import * as THREE from 'three';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

/**
 * FountainElement — Self-Contained JavaScript + Three.js Element
 * ---------------------------------------------------------------------------
 * Demonstrates adding a complete JavaScript element in `src/elements/` with
 * zero edits to Core, WorldAPI, or Assist. Automatically discovered on build.
 */
export default {
  id: 'fountain-south-001',
  type: 'courtyard-fountain',
  name: 'Oasis Courtyard Fountain',
  label: 'Courtyard Fountain',
  description: 'Tiered limestone plaza fountain with shimmering water basin, brass spout, and gentle water pulse.',
  region: 'south',
  neighborhood: 'south-palms',
  defaultFootprint: { width: 4.4, depth: 4.4 },
  defaultColor: '#cbd5e1',
  defaultAccentColor: '#0ea5e9',
  variants: ['plaza', 'oasis'],
  animation: {
    riseOnMount: true,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'normal',
    boundingRadius: 6,
    durationSeconds: 6,
  },

  create(manifest) {
    const tracker = new ElementResourceTracker();
    const root = new THREE.Group();
    root.name = `element-${manifest.id}`;

    let waterJet = null;
    let waterMat = null;
    let lampMat = null;
    let meshCount = 0;
    let triangleEstimate = 0;
    let localTime = 0;

    return {
      id: manifest.id,

      build(ctx) {
        const stoneHex = ctx.settings.color || '#cbd5e1';
        const waterHex = ctx.settings.accentColor || '#0ea5e9';
        const scale = ctx.settings.size === 'large' ? 1.15 : ctx.settings.size === 'small' ? 0.85 : 1.0;

        const stoneMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({ color: stoneHex, roughness: 0.86, metalness: 0.05 })
        );
        const brassMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({ color: '#c89b3c', roughness: 0.28, metalness: 0.82 })
        );
        waterMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: waterHex,
            emissive: '#0284c7',
            emissiveIntensity: 0.25,
            roughness: 0.14,
            metalness: 0.15,
            transparent: true,
            opacity: 0.86,
          })
        );
        lampMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: '#fef08a',
            emissive: '#f59e0b',
            emissiveIntensity: 0.4,
            roughness: 0.2,
          })
        );

        const group = new THREE.Group();

        // Outer octagonal basin rim (rests at y = 0)
        const baseStep = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(1.95, 2.1, 0.22, 8)),
          stoneMat
        );
        baseStep.position.y = 0.11;

        const basinWall = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(1.68, 1.78, 0.45, 10)),
          stoneMat
        );
        basinWall.position.y = 0.44;

        const waterPool = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(1.52, 1.52, 0.08, 12)),
          waterMat
        );
        waterPool.position.y = 0.64;

        const pedestal = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 1.15, 8)),
          stoneMat
        );
        pedestal.position.y = 0.95;

        const upperBowl = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.82, 0.36, 0.28, 10)),
          stoneMat
        );
        upperBowl.position.y = 1.56;

        const spout = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 0.45, 8)),
          brassMat
        );
        spout.position.y = 1.88;

        waterJet = new THREE.Mesh(
          tracker.trackGeo(new THREE.ConeGeometry(0.26, 0.65, 8)),
          waterMat
        );
        waterJet.position.y = 2.25;

        // Corner accent bollards
        const lampGeo = tracker.trackGeo(new THREE.SphereGeometry(0.11, 6, 5));
        for (let i = 0; i < 4; i++) {
          const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const bx = Math.cos(angle) * 1.72;
          const bz = Math.sin(angle) * 1.72;
          const lamp = new THREE.Mesh(lampGeo, lampMat);
          lamp.position.set(bx, 0.74, bz);
          group.add(lamp);
        }

        group.add(baseStep, basinWall, waterPool, pedestal, upperBowl, spout, waterJet);
        group.scale.setScalar(scale);
        enableCastReceiveShadows(group);
        mergeStaticMeshesByMaterial(group, { tracker, skipObjects: new Set([waterJet]) });
        root.add(group);

        const stats = countObjectMeshAndTriangleStats(root);
        meshCount = stats.meshCount;
        triangleEstimate = stats.triangleEstimate;

        return root;
      },

      update(deltaSeconds, _elapsedSeconds, env) {
        if (tracker.isDisposed()) return;
        localTime += deltaSeconds;
        this.evaluateAt(localTime, env);
      },

      evaluateAt(timeSeconds, env) {
        if (tracker.isDisposed()) return;
        const t = Math.max(0, timeSeconds);
        localTime = t;
        if (waterJet) {
          const pulse = 0.9 + Math.sin(t * 4.2) * 0.14;
          waterJet.scale.set(1, pulse, 1);
          waterJet.rotation.y = t * 0.8;
        }
        if (waterMat) {
          waterMat.emissiveIntensity = 0.2 + env.nightFactor * 0.55;
        }
        if (lampMat) {
          lampMat.emissiveIntensity = 0.35 + env.nightFactor * 1.7;
        }
      },

      dispose() {
        waterJet = null;
        waterMat = null;
        lampMat = null;
        tracker.disposeAll();
        root.clear();
      },

      getStats() {
        return { meshCount, triangleEstimate };
      },
    };
  },
};
