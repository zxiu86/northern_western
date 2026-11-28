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
  createSignTexture,
  createStripedAwningTexture,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

export function createCheckpointPostElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let windowGlowMat: THREE.MeshStandardMaterial | null = null;
  let floodBulbMat: THREE.MeshStandardMaterial | null = null;
  let boomPivot: THREE.Group | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const boothColor = ctx.settings.color || '#575c4e';
      const accentColor = ctx.settings.accentColor || '#b91c1c';

      const concreteMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#8f8b83', roughness: 0.9, metalness: 0.04 })
      );
      const boothMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: boothColor, roughness: 0.78, metalness: 0.12 })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#27303f', roughness: 0.4, metalness: 0.7 })
      );
      const sandbagMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#a89674', roughness: 0.94 })
      );
      const stripeTex = tracker.trackTex(createStripedAwningTexture(accentColor, '#f8fafc'));
      const boomMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: stripeTex, roughness: 0.55 })
      );
      const signTex = tracker.trackTex(
        createSignTexture('CHECKPOINT', 'BRIDGE SECURITY', '#1c241b', '#f8fafc', '#f59e0b')
      );
      const signMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: signTex, roughness: 0.45 })
      );

      windowGlowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde68a',
          emissive: '#f59e0b',
          emissiveIntensity: 0.35,
          roughness: 0.3,
        })
      );
      floodBulbMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef9c3',
          emissive: '#fde047',
          emissiveIntensity: 0.5,
          roughness: 0.2,
        })
      );

      const postGroup = new THREE.Group();

      // 1. Grounded concrete pad flush at y = 0
      const pad = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.4, 0.16, 4.8)), concreteMat);
      pad.position.set(0.3, 0.08, 0);
      postGroup.add(pad);

      // 2. Armored guard booth (shoulder side +X, clear of roadway)
      const boothBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.1, 2.35, 2.3)), boothMat);
      boothBody.position.set(0.75, 1.33, -0.35);
      postGroup.add(boothBody);

      const boothRoof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.55, 0.22, 2.75)), steelMat);
      boothRoof.position.set(0.68, 2.6, -0.35);
      postGroup.add(boothRoof);

      const frontWindow = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.45, 0.82, 0.1)), windowGlowMat);
      frontWindow.position.set(0.75, 1.75, 0.8);
      const roadWindow = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.82, 1.5)), windowGlowMat);
      roadWindow.position.set(-0.3, 1.75, -0.35);
      postGroup.add(frontWindow, roadWindow);

      // 3. Protective Jersey barriers & sandbag bunker wall along shoulder
      const jerseyGeo = tracker.trackGeo(new THREE.BoxGeometry(0.62, 0.88, 2.1));
      for (const bz of [-1.45, 1.35]) {
        const j = new THREE.Mesh(jerseyGeo, concreteMat);
        j.position.set(-1.35, 0.44, bz);
        postGroup.add(j);
      }
      const sandbagGeo = tracker.trackGeo(new THREE.BoxGeometry(0.65, 0.3, 0.42));
      for (let row = 0; row < 2; row++) {
        for (let k = 0; k < 3; k++) {
          const sb = new THREE.Mesh(sandbagGeo, sandbagMat);
          sb.position.set(-0.6 + k * 0.55, 0.28 + row * 0.28, 1.85);
          postGroup.add(sb);
        }
      }

      // 4. Barrier gate pedestal + partially raised boom arm (extends toward road shoulder, leaves lanes open)
      const gateBox = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.55, 1.15, 0.55)), steelMat);
      gateBox.position.set(-1.65, 0.575, 0.1);
      postGroup.add(gateBox);

      boomPivot = new THREE.Group();
      boomPivot.position.set(-1.65, 1.0, 0.1);
      boomPivot.rotation.z = -0.34; // Partially raised so approach lanes stay clear & passable
      const boomArm = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.8, 0.14, 0.12)), boomMat);
      boomArm.position.set(-1.9, 0, 0);
      const boomTip = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.22, 0.16)), steelMat);
      boomTip.position.set(-3.75, 0, 0);
      boomPivot.add(boomArm, boomTip);
      postGroup.add(boomPivot);

      // 5. Checkpoint sign board + floodlight mast
      const signPost = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 8)), steelMat);
      signPost.position.set(-0.25, 1.6, 2.15);
      const signBoard = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.75, 0.62, 0.12)), signMat);
      signBoard.position.set(-0.25, 2.75, 2.15);
      postGroup.add(signPost, signBoard);

      const mast = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.12, 4.4, 8)), steelMat);
      mast.position.set(-1.4, 2.2, -1.7);
      const floodHead = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.65, 0.3, 0.35)), steelMat);
      floodHead.position.set(-1.4, 4.45, -1.55);
      const floodLens = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.22, 0.1)), floodBulbMat);
      floodLens.position.set(-1.4, 4.42, -1.36);
      postGroup.add(mast, floodHead, floodLens);

      enableCastReceiveShadows(postGroup);
      root.add(postGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_dt: number, elapsed: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      if (windowGlowMat) {
        windowGlowMat.emissiveIntensity = 0.3 + env.nightFactor * 1.4;
      }
      if (floodBulbMat) {
        floodBulbMat.emissiveIntensity = 0.35 + env.nightFactor * 2.2;
      }
      if (boomPivot) {
        boomPivot.rotation.z = -0.36 + Math.sin(elapsed * 0.9) * 0.04;
      }
    },

    dispose(): void {
      windowGlowMat = null;
      floodBulbMat = null;
      boomPivot = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 24 };
    },
  };
}

const postSlots = CHECKPOINT_SLOTS.filter((s) => s.roleKind === 'post');

const checkpointPostDefinition: ElementModuleDefinition = {
  type: 'checkpoint-post',
  label: 'Bridge Checkpoint Post',
  description: 'Military inspection post with armored booth, concrete barriers, striped boom gate, and floodlight.',
  role: 'checkpoint',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 4.8, depth: 5.4 },
  defaultColor: '#575c4e',
  defaultAccentColor: '#b91c1c',
  instances: postSlots.map((slot) => ({
    id: slot.slotId,
    name: `${slot.bridgeId.replace('bridge-', '').toUpperCase()} ${slot.side.toUpperCase()} Checkpoint Post`,
    region: slot.region,
    neighborhood: slot.neighborhood,
    role: 'checkpoint',
    infrastructureSlot: slot.slotId,
    color: '#575c4e',
    accentColor: '#b91c1c',
    footprint: { width: slot.width, depth: slot.depth },
    source: `Bridge security post at ${slot.bridgeId} (${slot.side} approach)`,
  })),
  create: createCheckpointPostElement,
};

export default checkpointPostDefinition;
