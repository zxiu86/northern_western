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
  createSignTexture,
  createStripedAwningTexture,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../shared/materialUtils';

export function createCheckpointPostElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let windowGlowMat: THREE.MeshStandardMaterial | null = null;
  let floodBulbMat: THREE.MeshStandardMaterial | null = null;
  let strobeMat: THREE.MeshStandardMaterial | null = null;
  let boomPivot: THREE.Group | null = null;
  let meshCount = 0;
  let triangleEstimate = 0;
  let localTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const slotInfo = CHECKPOINT_SLOTS.find((s) => s.slotId === manifest.id);
      const isMain = Boolean(slotInfo?.isMainBridge || manifest.id.includes('bridge-center'));
      const halfRoadOffset = isMain ? 11.6 : 9.35; // Distance from post center (+X shoulder) to road centerline (-X)
      const boothColor = ctx.settings.color || WORLD_PALETTE.security.soldierUniform;
      const accentColor = ctx.settings.accentColor || WORLD_PALETTE.security.checkpointBarrierRed;

      const concreteMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: WORLD_PALETTE.security.checkpointConcrete, roughness: 0.9, metalness: 0.04 })
      );
      const boothMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: boothColor, roughness: 0.78, metalness: 0.14 })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: WORLD_PALETTE.security.gateSteel, roughness: 0.42, metalness: 0.72 })
      );
      const hescoMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#6b705c', roughness: 0.92 })
      );
      const coneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#d96226', roughness: 0.6 })
      );
      const stripeTex = tracker.trackTex(
        createStripedAwningTexture(accentColor, WORLD_PALETTE.security.checkpointBarrierWhite)
      );
      const boomMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: stripeTex, roughness: 0.55 })
      );
      const signTex = tracker.trackTex(
        createSignTexture(
          isMain ? 'MAIN CHECKPOINT' : 'CHECKPOINT',
          'BRIDGE SECURITY ZONE',
          '#1b241b',
          '#f8fafc',
          '#f59e0b'
        )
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
      strobeMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fca5a5',
          emissive: '#ef4444',
          emissiveIntensity: 0.6,
          roughness: 0.2,
        })
      );

      const postGroup = new THREE.Group();

      // 1. Concrete security apron grounded cleanly at y = 0 along shoulder (leaves roadway unobstructed)
      const padW = isMain ? 5.6 : 4.8;
      const padD = isMain ? 7.8 : 6.6;
      const pad = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(padW, 0.16, padD)), concreteMat);
      pad.position.set(0.35, 0.08, 0);
      postGroup.add(pad);

      // 2. Fortified Armored Guardhouse + Elevated Watch Cupola (on shoulder side +X)
      const boothBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.3, 2.55, 2.7)), boothMat);
      boothBody.position.set(0.95, 1.43, -0.35);
      postGroup.add(boothBody);

      const boothSkirt = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.5, 1.15, 2.9)), steelMat);
      boothSkirt.position.set(0.95, 0.72, -0.35);
      postGroup.add(boothSkirt);

      const boothRoof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.8, 0.24, 3.15)), steelMat);
      boothRoof.position.set(0.88, 2.82, -0.35);
      postGroup.add(boothRoof);

      const cupola = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.65, 0.78, 0.7, 8)), steelMat);
      cupola.position.set(0.95, 3.25, -0.35);
      postGroup.add(cupola);

      const frontWindow = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.55, 0.84, 0.1)), windowGlowMat);
      frontWindow.position.set(0.95, 1.95, 1.0);
      const roadWindow = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.84, 1.75)), windowGlowMat);
      roadWindow.position.set(-0.2, 1.95, -0.35);
      postGroup.add(frontWindow, roadWindow);

      // 3. Staggered Heavy Concrete Jersey Barriers & Hesco Gabion Emplacement along shoulder curb
      const jerseyGeo = tracker.trackGeo(new THREE.BoxGeometry(0.68, 0.96, 2.25));
      for (const [bx, bz, yaw] of [
        [-2.05, -2.15, 0.14],
        [-2.35, 0.15, 0.0],
        [-2.05, 2.35, -0.14],
      ] as const) {
        const j = new THREE.Mesh(jerseyGeo, concreteMat);
        j.position.set(bx, 0.48, bz);
        j.rotation.y = yaw;
        postGroup.add(j);
      }

      const hescoGeo = tracker.trackGeo(new THREE.BoxGeometry(0.9, 1.15, 0.9));
      for (const [hx, hz] of [
        [-0.55, 2.45],
        [0.45, 2.45],
        [1.45, 2.45],
        [-0.55, -2.65],
        [0.45, -2.65],
      ] as const) {
        const hesco = new THREE.Mesh(hescoGeo, hescoMat);
        hesco.position.set(hx, 0.65, hz);
        postGroup.add(hesco);
      }

      // Warning cones along inspection apron edge
      const coneGeo = tracker.trackGeo(new THREE.ConeGeometry(0.2, 0.68, 8));
      for (const cz of [-2.8, -1.2, 1.2, 2.8]) {
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(-2.95, 0.34, cz);
        postGroup.add(cone);
      }

      // 4. Heavy Counterweighted Striped Boom Gate Pedestal (arm raised -0.38 rad so lanes remain passable)
      const gateBox = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.62, 1.25, 0.62)), steelMat);
      gateBox.position.set(-2.75, 0.625, 0.3);
      postGroup.add(gateBox);

      boomPivot = new THREE.Group();
      boomPivot.position.set(-2.75, 1.08, 0.3);
      boomPivot.rotation.z = -0.38;
      const boomLen = isMain ? 5.2 : 4.2;
      const boomArm = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(boomLen, 0.16, 0.14)), boomMat);
      boomArm.position.set(-boomLen * 0.5, 0, 0);
      const counterweight = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.75, 0.28, 0.24)), steelMat);
      counterweight.position.set(0.42, 0, 0);
      boomPivot.add(boomArm, counterweight);
      postGroup.add(boomPivot);

      // 5. Overhead Steel Security Canopy & Median Island (Main Bridge gets full shoulder-lane inspection canopy)
      if (isMain) {
        const colGeo = tracker.trackGeo(new THREE.BoxGeometry(0.36, 4.9, 0.36));
        for (const cz of [-2.2, 2.2]) {
          const col = new THREE.Mesh(colGeo, steelMat);
          col.position.set(-1.35, 2.45, cz);
          postGroup.add(col);
        }
        const canopyDeck = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.45, 5.2)), steelMat);
        canopyDeck.position.set(-4.1, 4.95, 0);
        postGroup.add(canopyDeck);

        const canopySign = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.8, 0.9, 0.16)), signMat);
        canopySign.position.set(-4.6, 5.05, 2.65);
        postGroup.add(canopySign);

        const strobeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.18, 6, 5));
        const strobeL = new THREE.Mesh(strobeGeo, strobeMat);
        strobeL.position.set(-7.4, 5.25, 2.45);
        const strobeR = new THREE.Mesh(strobeGeo, strobeMat);
        strobeR.position.set(-1.4, 5.25, 2.45);
        postGroup.add(strobeL, strobeR);

        // Centerline median divider island & steel bollards between opposing 4-lane traffic
        const medianDivider = new THREE.Mesh(
          tracker.trackGeo(new THREE.BoxGeometry(0.72, 0.55, 6.2)),
          concreteMat
        );
        medianDivider.position.set(-halfRoadOffset, 0.275, 0);
        postGroup.add(medianDivider);

        const bollardGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.95, 8));
        for (const bz of [-2.4, 0, 2.4]) {
          const bollard = new THREE.Mesh(bollardGeo, coneMat);
          bollard.position.set(-halfRoadOffset, 0.72, bz);
          postGroup.add(bollard);
        }
      } else {
        const signPost = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.11, 3.4, 8)), steelMat);
        signPost.position.set(-0.35, 1.7, 2.75);
        const signBoard = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.1, 0.72, 0.14)), signMat);
        signBoard.position.set(-0.35, 3.05, 2.75);
        postGroup.add(signPost, signBoard);
      }

      // 6. Floodlight Tower + Surveillance Camera Mast
      const mast = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.1, 0.13, 5.1, 8)), steelMat);
      mast.position.set(2.05, 2.55, -2.05);
      const floodHead = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.75, 0.32, 0.4)), steelMat);
      floodHead.position.set(1.85, 5.15, -1.9);
      const floodLens = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.65, 0.22, 0.12)), floodBulbMat);
      floodLens.position.set(1.85, 5.1, -1.68);
      const beaconTop = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.14, 6, 5)), strobeMat);
      beaconTop.position.set(2.05, 5.38, -2.05);
      postGroup.add(mast, floodHead, floodLens, beaconTop);

      enableCastReceiveShadows(postGroup);
      mergeStaticMeshesByMaterial(postGroup, { tracker, skipObjects: new Set([boomPivot]) });
      root.add(postGroup);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    update(dt: number, _elapsed: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      localTime += dt;
      this.evaluateAt?.(localTime, env);
    },

    evaluateAt(timeSeconds: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      const t = Math.max(0, timeSeconds);
      localTime = t;
      if (windowGlowMat) {
        windowGlowMat.emissiveIntensity = 0.3 + env.nightFactor * 1.4;
      }
      if (floodBulbMat) {
        floodBulbMat.emissiveIntensity = 0.35 + env.nightFactor * 2.2;
      }
      if (strobeMat) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 4.8 + manifest.id.length);
        strobeMat.emissiveIntensity = 0.25 + pulse * (0.9 + env.nightFactor * 1.4);
      }
      if (boomPivot) {
        boomPivot.rotation.z = -0.38 + Math.sin(t * 0.85) * 0.035;
      }
    },

    dispose(): void {
      windowGlowMat = null;
      floodBulbMat = null;
      strobeMat = null;
      boomPivot = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const postSlots = CHECKPOINT_SLOTS.filter((s) => s.roleKind === 'post');

const checkpointPostDefinition: ElementModuleDefinition = {
  type: 'checkpoint-post',
  label: 'Bridge Checkpoint Post',
  description: 'Fortified military inspection post with armored booth, Hesco bunkers, Jersey chicanes, boom gate, and floodlight.',
  role: 'checkpoint',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 5.6, depth: 7.8 },
  defaultColor: WORLD_PALETTE.security.soldierUniform,
  defaultAccentColor: WORLD_PALETTE.security.checkpointBarrierRed,
  instances: postSlots.map((slot) => ({
    id: slot.slotId,
    name: `${slot.bridgeId.replace('bridge-', '').toUpperCase()} ${slot.side.toUpperCase()} Checkpoint Post`,
    region: slot.region,
    role: 'checkpoint',
    infrastructureSlot: slot.slotId,
    color: WORLD_PALETTE.security.soldierUniform,
    accentColor: WORLD_PALETTE.security.checkpointBarrierRed,
    footprint: { width: slot.width, depth: slot.depth },
    source: `Bridge security post at ${slot.bridgeId} (${slot.side} approach)`,
  })),
  animation: {
    riseOnMount: false,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'normal',
    boundingRadius: 10,
    durationSeconds: 8,
  },
  create: createCheckpointPostElement,
};

export default checkpointPostDefinition;
