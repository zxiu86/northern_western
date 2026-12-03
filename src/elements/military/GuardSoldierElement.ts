import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { CHECKPOINT_SLOTS } from '../../data/worldConfig';
import { WORLD_PALETTE } from '../../config/WorldPalette';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';
import { createCanvas2D, getCanvas2DContext } from '../../world/canvasUtils';

function createUniformCamoTexture(baseHex: string, gearHex: string): THREE.Texture {
  const size = 128;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([68, 82, 62, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = gearHex;
    for (let i = 0; i < 20; i++) {
      const px = ((Math.sin(i * 19.7) * 43758.5) % 1 + 1) % 1 * size;
      const py = ((Math.sin(i * 43.3) * 19843.3) % 1 + 1) % 1 * size;
      ctx.beginPath();
      ctx.ellipse(px, py, 14 + (i % 8), 8 + (i % 6), i * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createGuardSoldierElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let headPivot: THREE.Group | null = null;
  let upperBodyPivot: THREE.Group | null = null;
  let meshCount = 0;
  let triangleEstimate = 0;
  let localTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const uniformHex = ctx.settings.color || WORLD_PALETTE.security.soldierUniform;
      const gearHex = ctx.settings.accentColor || WORLD_PALETTE.security.soldierGear;
      const isAlertPose = ctx.variant === 'patrol-ready';

      const camoTex = tracker.trackTex(createUniformCamoTexture(uniformHex, gearHex));
      const uniformMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: camoTex, roughness: 0.86, metalness: 0.04 })
      );
      const gearMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: gearHex, roughness: 0.72, metalness: 0.16 })
      );
      const bootMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.82 })
      );
      const skinMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#d4a37f', roughness: 0.75 })
      );
      const rifleMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1e242b', roughness: 0.42, metalness: 0.72 })
      );
      const visorMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.25, metalness: 0.65 })
      );

      const soldier = new THREE.Group();

      // 1. Boots (bottom flush at y = 0.00) + trouser legs
      const bootGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.28));
      const legGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.095, 0.08, 0.74, 8));
      for (const side of [-1, 1]) {
        const lx = side * 0.13;
        const boot = new THREE.Mesh(bootGeo, bootMat);
        boot.position.set(lx, 0.08, 0.04);
        const leg = new THREE.Mesh(legGeo, uniformMat);
        leg.position.set(lx, 0.53, 0);
        soldier.add(boot, leg);
      }

      // 2. Upper body pivot (belt + armored vest + magazine pouches + radio + arms + rifle + helmeted head)
      upperBodyPivot = new THREE.Group();
      upperBodyPivot.position.set(0, 0.9, 0);

      const belt = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.26)), gearMat);
      belt.position.y = 0.04;
      const torso = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.46, 0.52, 0.28)), uniformMat);
      torso.position.y = 0.34;
      const vest = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.5, 0.42, 0.34)), gearMat);
      vest.position.y = 0.36;
      const pouches = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.16, 0.1)), gearMat);
      pouches.position.set(0, 0.22, 0.18);
      const radioPack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.32, 0.12)), gearMat);
      radioPack.position.set(0, 0.38, -0.2);
      const radioWhip = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.008, 0.012, 0.45, 6)), rifleMat);
      radioWhip.position.set(-0.08, 0.72, -0.22);
      upperBodyPivot.add(belt, torso, vest, pouches, radioPack, radioWhip);

      // Shoulders & articulated arms
      const shoulderGeo = tracker.trackGeo(new THREE.SphereGeometry(0.095, 8, 8));
      const armGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.065, 0.055, 0.48, 8));
      for (const side of [-1, 1]) {
        const sx = side * 0.29;
        const shoulder = new THREE.Mesh(shoulderGeo, uniformMat);
        shoulder.position.set(sx, 0.54, 0);
        const arm = new THREE.Mesh(armGeo, uniformMat);
        if (isAlertPose) {
          arm.position.set(sx * 0.85, 0.34, 0.18);
          arm.rotation.x = -0.85;
          arm.rotation.z = side * 0.22;
        } else {
          arm.position.set(sx, 0.32, side === 1 ? 0.14 : -0.02);
          arm.rotation.x = side === 1 ? -0.45 : 0.08;
        }
        upperBodyPivot.add(shoulder, arm);
      }

      // Tactical carbine rifle
      const rifleGroup = new THREE.Group();
      const body = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.07, 0.12, 0.52)), rifleMat);
      const barrel = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.36, 6)), rifleMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, 0.4);
      rifleGroup.add(body, barrel);

      if (isAlertPose) {
        rifleGroup.position.set(0.05, 0.28, 0.28);
        rifleGroup.rotation.set(0.15, -0.75, 0);
      } else {
        rifleGroup.position.set(0.28, 0.24, 0.16);
        rifleGroup.rotation.set(1.08, 0, 0);
      }
      upperBodyPivot.add(rifleGroup);

      // Head + ballistic helmet + visor band
      headPivot = new THREE.Group();
      headPivot.position.set(0, 0.65, 0);
      const neck = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8)), skinMat);
      neck.position.y = 0.03;
      const head = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.135, 8, 6)), skinMat);
      head.position.y = 0.16;
      const helmet = new THREE.Mesh(
        tracker.trackGeo(new THREE.SphereGeometry(0.158, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
        gearMat
      );
      helmet.position.y = 0.18;
      const goggles = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.06, 0.12)), visorMat);
      goggles.position.set(0, 0.2, 0.12);
      headPivot.add(neck, head, helmet, goggles);
      upperBodyPivot.add(headPivot);

      soldier.add(upperBodyPivot);

      // Clear ~2.1m heroic readable checkpoint guard silhouette
      soldier.scale.setScalar(1.15);
      enableCastReceiveShadows(soldier);
      mergeStaticMeshesByMaterial(headPivot, { tracker });
      mergeStaticMeshesByMaterial(upperBodyPivot, { tracker, skipObjects: new Set([headPivot]) });
      mergeStaticMeshesByMaterial(soldier, { tracker, skipObjects: new Set([upperBodyPivot]) });
      root.add(soldier);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    update(dt: number): void {
      if (tracker.isDisposed()) return;
      localTime += dt;
      this.evaluateAt?.(localTime, { isNight: false, nightFactor: 0 });
    },

    evaluateAt(timeSeconds: number): void {
      if (tracker.isDisposed()) return;
      const t = Math.max(0, timeSeconds);
      localTime = t;
      const phase = manifest.id.charCodeAt(manifest.id.length - 1) * 1.1;
      if (headPivot) {
        headPivot.rotation.y = Math.sin(t * 0.75 + phase) * 0.28;
      }
      if (upperBodyPivot) {
        upperBodyPivot.rotation.z = Math.sin(t * 1.4 + phase) * 0.025;
      }
    },

    dispose(): void {
      headPivot = null;
      upperBodyPivot = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const soldierSlots = CHECKPOINT_SLOTS.filter((s) => s.roleKind === 'soldier');

const guardSoldierDefinition: ElementModuleDefinition = {
  type: 'guard-soldier',
  label: 'Checkpoint Guard Soldier',
  description: 'Articulated checkpoint guard soldier with woodland camo uniform, ballistic vest, tactical pouches, radio, and rifle.',
  role: 'checkpoint',
  defaultVariant: 'patrol-ready',
  variants: ['patrol-ready', 'watch-post'],
  defaultFootprint: { width: 1.4, depth: 1.4 },
  defaultColor: WORLD_PALETTE.security.soldierUniform,
  defaultAccentColor: WORLD_PALETTE.security.soldierGear,
  instances: soldierSlots.map((slot, idx) => ({
    id: slot.slotId,
    name: `${slot.bridgeId.replace('bridge-', '').toUpperCase()} ${slot.side.toUpperCase()} Guard ${idx % 2 === 0 ? 'Alpha' : 'Bravo'}`,
    region: slot.region,
    role: 'checkpoint',
    infrastructureSlot: slot.slotId,
    variant: idx % 2 === 0 ? 'patrol-ready' : 'watch-post',
    color: idx % 2 === 0 ? WORLD_PALETTE.security.soldierUniform : WORLD_PALETTE.security.armorOliveDrab,
    accentColor: WORLD_PALETTE.security.soldierGear,
    footprint: { width: slot.width, depth: slot.depth },
    source: `Standing guard soldier at ${slot.bridgeId} (${slot.side} checkpoint)`,
  })),
  animation: {
    riseOnMount: false,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'low',
    boundingRadius: 4,
    durationSeconds: 8,
  },
  create: createGuardSoldierElement,
};

export default guardSoldierDefinition;
