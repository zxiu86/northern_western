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

function createArmorCamoTexture(baseHex: string, accentHex: string): THREE.Texture {
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([70, 82, 62, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    // Subtle woodland tactical NATO camo patches
    ctx.fillStyle = accentHex;
    for (let i = 0; i < 18; i++) {
      const px = ((Math.sin(i * 23.1) * 43758.5) % 1 + 1) % 1 * size;
      const py = ((Math.sin(i * 61.7) * 19843.3) % 1 + 1) % 1 * size;
      ctx.beginPath();
      ctx.ellipse(px, py, 24 + (i % 16), 14 + (i % 12), i * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Panel seam lines & rivets
    ctx.strokeStyle = 'rgba(20, 26, 20, 0.32)';
    ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, size - 24, size - 24);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createArmoredVehicleElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let turretPivot: THREE.Group | null = null;
  let headlightMat: THREE.MeshStandardMaterial | null = null;
  let taillightMat: THREE.MeshStandardMaterial | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;
  let triangleEstimate = 0;
  let localTime = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const armorHex = ctx.settings.color || WORLD_PALETTE.security.armorOliveDrab;
      const trimHex = ctx.settings.accentColor || WORLD_PALETTE.security.armorDarkTrim;

      const armorTex = tracker.trackTex(createArmorCamoTexture(armorHex, trimHex));
      const armorMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          map: armorTex,
          roughness: 0.72,
          metalness: 0.22,
          envMapIntensity: 0.28,
        })
      );
      const darkArmorMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.68, metalness: 0.32 })
      );
      const padMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: WORLD_PALETTE.security.checkpointConcrete, roughness: 0.92, metalness: 0.02 })
      );
      const rubberMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1b1f24', roughness: 0.92, metalness: 0.06 })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.4, metalness: 0.72 })
      );
      const slitMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#16202e', roughness: 0.22, metalness: 0.6 })
      );
      headlightMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef9c3',
          emissive: '#fef08a',
          emissiveIntensity: 0.55,
          roughness: 0.2,
        })
      );
      taillightMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fca5a5',
          emissive: '#dc2626',
          emissiveIntensity: 0.45,
          roughness: 0.25,
        })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fdba74',
          emissive: '#f97316',
          emissiveIntensity: 0.5,
          roughness: 0.2,
        })
      );

      const apc = new THREE.Group();

      // 0. Prepared reinforced shoulder parking apron grounded at y = 0
      const padH = 0.08;
      const shoulderPad = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(3.8, padH, 6.7)), padMat);
      shoulderPad.position.set(0, padH * 0.5, 0);
      apc.add(shoulderPad);

      // 1. Six heavy off-road tires grounded cleanly onto shoulder apron (y = padH)
      const wheelRadius = 0.52;
      const tireGeo = tracker.trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.44, 12));
      tireGeo.rotateZ(Math.PI / 2);
      const hubGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.26, 0.26, 0.48, 8));
      hubGeo.rotateZ(Math.PI / 2);
      const axleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 2.38, 8));
      axleGeo.rotateZ(Math.PI / 2);

      for (const wz of [-1.75, 0, 1.75]) {
        const axle = new THREE.Mesh(axleGeo, steelMat);
        axle.position.set(0, padH + wheelRadius, wz);
        apc.add(axle);

        for (const side of [-1, 1]) {
          const wx = side * 1.14;
          const tire = new THREE.Mesh(tireGeo, rubberMat);
          tire.position.set(wx, padH + wheelRadius, wz);
          const hub = new THREE.Mesh(hubGeo, darkArmorMat);
          hub.position.set(wx, padH + wheelRadius, wz);
          apc.add(tire, hub);
        }
      }

      // 2. Armored V-hull chassis + sloped troop compartment + fender mudguards
      const lowerHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.12, 0.64, 5.15)), darkArmorMat);
      lowerHull.position.set(0, padH + 0.92, 0);
      apc.add(lowerHull);

      const upperHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.88, 4.7)), armorMat);
      upperHull.position.set(0, padH + 1.62, -0.18);
      apc.add(upperHull);

      const glacis = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.26, 0.65, 1.25)), armorMat);
      glacis.position.set(0, padH + 1.44, 2.15);
      glacis.rotation.x = 0.48;
      apc.add(glacis);

      const bumper = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.5, 0.34, 0.34)), steelMat);
      bumper.position.set(0, padH + 0.96, 2.68);
      apc.add(bumper);

      const visor = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.75, 0.28, 0.16)), slitMat);
      visor.position.set(0, padH + 1.78, 2.1);
      apc.add(visor);

      const skirtGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.48, 4.35));
      const binGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.4, 1.25));
      for (const side of [-1, 1]) {
        const skirt = new THREE.Mesh(skirtGeo, darkArmorMat);
        skirt.position.set(side * 1.24, padH + 1.22, -0.15);
        const bin = new THREE.Mesh(binGeo, darkArmorMat);
        bin.position.set(side * 1.25, padH + 1.66, -0.95);
        apc.add(skirt, bin);
      }

      // Rear armored boarding ramp + spare tire mounted on rear door
      const rearRamp = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.68, 1.12, 0.2)), darkArmorMat);
      rearRamp.position.set(0, padH + 1.38, -2.56);
      const spareTire = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12)), rubberMat);
      spareTire.rotation.x = Math.PI / 2;
      spareTire.position.set(-0.35, padH + 1.42, -2.74);
      apc.add(rearRamp, spareTire);

      // Headlights & Taillights
      const lightGeo = tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.12));
      for (const side of [-1, 1]) {
        const hl = new THREE.Mesh(lightGeo, headlightMat);
        hl.position.set(side * 0.85, padH + 1.18, 2.66);
        const tl = new THREE.Mesh(lightGeo, taillightMat);
        tl.position.set(side * 0.88, padH + 1.22, -2.6);
        apc.add(hl, tl);
      }

      // 3. Roof remote turret cupola + smoke dischargers + optic + barrel + whip antenna
      turretPivot = new THREE.Group();
      turretPivot.position.set(0, padH + 2.08, 0.15);

      const turretRing = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.68, 0.76, 0.22, 10)), darkArmorMat);
      turretRing.position.y = 0.11;
      const turretBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.98, 0.44, 1.18)), armorMat);
      turretBody.position.y = 0.42;
      const optic = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.24, 0.28)), slitMat);
      optic.position.set(0.32, 0.56, 0.35);

      const smokeGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 6));
      for (const side of [-1, 1]) {
        const smoke = new THREE.Mesh(smokeGeo, steelMat);
        smoke.rotation.x = 0.65;
        smoke.rotation.z = side * -0.25;
        smoke.position.set(side * 0.52, 0.44, 0.25);
        turretPivot.add(smoke);
      }

      const barrel = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.075, 1.9, 8)), steelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.44, 1.42);

      const antenna = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.015, 0.025, 1.75, 6)), steelMat);
      antenna.position.set(-0.85, padH + 0.78, -1.55);

      const beacon = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.11, 6, 5)), beaconMat);
      beacon.position.set(0, 0.74, -0.35);

      turretPivot.add(turretRing, turretBody, optic, barrel, beacon);
      apc.add(turretPivot, antenna);

      enableCastReceiveShadows(apc);
      mergeStaticMeshesByMaterial(apc, { tracker, skipObjects: new Set([turretPivot]) });
      mergeStaticMeshesByMaterial(turretPivot, { tracker });
      root.add(apc);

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
      if (turretPivot) {
        const phase = manifest.id.length * 0.9;
        turretPivot.rotation.y = Math.sin(t * 0.42 + phase) * 0.24;
      }
      if (headlightMat) {
        headlightMat.emissiveIntensity = 0.35 + env.nightFactor * 1.9;
      }
      if (taillightMat) {
        taillightMat.emissiveIntensity = 0.3 + env.nightFactor * 1.3;
      }
      if (beaconMat) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 4.5 + manifest.id.length);
        beaconMat.emissiveIntensity = 0.25 + pulse * (0.7 + env.nightFactor * 1.1);
      }
    },

    dispose(): void {
      turretPivot = null;
      headlightMat = null;
      taillightMat = null;
      beaconMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

const vehicleSlots = CHECKPOINT_SLOTS.filter((s) => s.roleKind === 'vehicle');

const armoredVehicleDefinition: ElementModuleDefinition = {
  type: 'armored-vehicle',
  label: 'Armored Tactical APC',
  description: '6x6 woodland-camo armored security vehicle with concrete pull-out pad, remote turret, smoke launchers, and night headlights.',
  role: 'checkpoint',
  defaultVariant: 'olive-drab',
  variants: ['olive-drab', 'forest-camo'],
  defaultFootprint: { width: 4.0, depth: 7.0 },
  defaultColor: WORLD_PALETTE.security.armorOliveDrab,
  defaultAccentColor: WORLD_PALETTE.security.armorDarkTrim,
  instances: vehicleSlots.map((slot, idx) => ({
    id: slot.slotId,
    name: `${slot.bridgeId.replace('bridge-', '').toUpperCase()} ${slot.side.toUpperCase()} Armored APC`,
    region: slot.region,
    role: 'checkpoint',
    infrastructureSlot: slot.slotId,
    variant: idx % 2 === 0 ? 'olive-drab' : 'forest-camo',
    color: idx % 2 === 0 ? WORLD_PALETTE.security.armorOliveDrab : '#43503b',
    accentColor: idx % 2 === 0 ? WORLD_PALETTE.security.armorDarkTrim : '#262d22',
    footprint: { width: slot.width, depth: slot.depth },
    source: `Armored patrol vehicle stationed at ${slot.bridgeId} (${slot.side} checkpoint)`,
  })),
  animation: {
    riseOnMount: false,
    ambientMotion: true,
    hasAnimation: true,
    visibilityPolicy: 'cull-when-offscreen',
    importance: 'normal',
    boundingRadius: 8,
    durationSeconds: 10,
  },
  create: createArmoredVehicleElement,
};

export default armoredVehicleDefinition;
