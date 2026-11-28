import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { CHECKPOINT_SLOTS } from '../../data/worldConfig';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

export function createGuardSoldierElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let headPivot: THREE.Group | null = null;
  let upperBodyPivot: THREE.Group | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const uniformHex = ctx.settings.color || '#4a5542';
      const gearHex = ctx.settings.accentColor || '#2c3329';
      const isAlertPose = ctx.variant === 'patrol-ready';

      const uniformMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: uniformHex, roughness: 0.85, metalness: 0.05 })
      );
      const gearMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: gearHex, roughness: 0.72, metalness: 0.15 })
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

      // 2. Upper body pivot (pelvis/belt + armored vest + arms + rifle + helmeted head)
      upperBodyPivot = new THREE.Group();
      upperBodyPivot.position.set(0, 0.9, 0);

      const belt = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.26)), gearMat);
      belt.position.y = 0.04;
      const torso = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.46, 0.52, 0.28)), uniformMat);
      torso.position.y = 0.34;
      const vest = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.49, 0.42, 0.33)), gearMat);
      vest.position.y = 0.36;
      upperBodyPivot.add(belt, torso, vest);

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
          arm.position.set(sx, 0.32, side === 1 ? 0.1 : 0);
          arm.rotation.x = side === 1 ? -0.35 : 0;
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
        rifleGroup.position.set(0.28, 0.22, 0.15);
        rifleGroup.rotation.set(1.05, 0, 0);
      }
      upperBodyPivot.add(rifleGroup);

      // Head + ballistic helmet + visor band
      headPivot = new THREE.Group();
      headPivot.position.set(0, 0.65, 0);
      const neck = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8)), skinMat);
      neck.position.y = 0.03;
      const head = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.135, 10, 10)), skinMat);
      head.position.y = 0.16;
      const helmet = new THREE.Mesh(
        tracker.trackGeo(new THREE.SphereGeometry(0.158, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)),
        gearMat
      );
      helmet.position.y = 0.18;
      const goggles = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.06, 0.12)), visorMat);
      goggles.position.set(0, 0.2, 0.12);
      headPivot.add(neck, head, helmet, goggles);
      upperBodyPivot.add(headPivot);

      soldier.add(upperBodyPivot);

      // Slight uniform visual clarity at aerial/mid distances (1.15x soldier scale = crisp ~2.1m heroic readable figure)
      soldier.scale.setScalar(1.15);
      enableCastReceiveShadows(soldier);
      root.add(soldier);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_dt: number, elapsed: number, _env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      const phase = manifest.id.charCodeAt(manifest.id.length - 1) * 1.1;
      if (headPivot) {
        headPivot.rotation.y = Math.sin(elapsed * 0.75 + phase) * 0.28;
      }
      if (upperBodyPivot) {
        upperBodyPivot.rotation.z = Math.sin(elapsed * 1.4 + phase) * 0.025;
      }
    },

    dispose(): void {
      headPivot = null;
      upperBodyPivot = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 22 };
    },
  };
}

const soldierSlots = CHECKPOINT_SLOTS.filter((s) => s.roleKind === 'soldier');

const guardSoldierDefinition: ElementModuleDefinition = {
  type: 'guard-soldier',
  label: 'Checkpoint Guard Soldier',
  description: 'Articulated checkpoint guard soldier with ballistic vest, helmet, goggles, and rifle.',
  role: 'checkpoint',
  defaultVariant: 'patrol-ready',
  variants: ['patrol-ready', 'watch-post'],
  defaultFootprint: { width: 1.4, depth: 1.4 },
  defaultColor: '#4a5542',
  defaultAccentColor: '#2c3329',
  instances: soldierSlots.map((slot, idx) => ({
    id: slot.slotId,
    name: `${slot.bridgeId.replace('bridge-', '').toUpperCase()} ${slot.side.toUpperCase()} Guard ${idx % 2 === 0 ? 'Alpha' : 'Bravo'}`,
    region: slot.region,
    neighborhood: slot.neighborhood,
    role: 'checkpoint',
    infrastructureSlot: slot.slotId,
    variant: idx % 2 === 0 ? 'patrol-ready' : 'watch-post',
    color: idx % 2 === 0 ? '#4a5542' : '#55604c',
    accentColor: '#2c3329',
    footprint: { width: slot.width, depth: slot.depth },
    source: `Standing guard soldier at ${slot.bridgeId} (${slot.side} checkpoint)`,
  })),
  create: createGuardSoldierElement,
};

export default guardSoldierDefinition;
