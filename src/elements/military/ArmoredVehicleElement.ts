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

export function createArmoredVehicleElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let turretPivot: THREE.Group | null = null;
  let headlightMat: THREE.MeshStandardMaterial | null = null;
  let taillightMat: THREE.MeshStandardMaterial | null = null;
  let beaconMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const armorHex = ctx.settings.color || '#4f5845';
      const trimHex = ctx.settings.accentColor || '#2f362b';

      const armorMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: armorHex, roughness: 0.68, metalness: 0.25 })
      );
      const darkArmorMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.62, metalness: 0.35 })
      );
      const rubberMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1b1f24', roughness: 0.92, metalness: 0.06 })
      );
      const steelMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.4, metalness: 0.72 })
      );
      const slitMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.2, metalness: 0.6 })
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

      // 1. Six heavy off-road tires grounded cleanly at y = 0 (radius = 0.52)
      const wheelRadius = 0.52;
      const tireGeo = tracker.trackGeo(new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.42, 16));
      tireGeo.rotateZ(Math.PI / 2);
      const hubGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.26, 0.26, 0.46, 10));
      hubGeo.rotateZ(Math.PI / 2);
      const axleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 2.35, 8));
      axleGeo.rotateZ(Math.PI / 2);

      for (const wz of [-1.75, 0, 1.75]) {
        const axle = new THREE.Mesh(axleGeo, steelMat);
        axle.position.set(0, wheelRadius, wz);
        apc.add(axle);

        for (const side of [-1, 1]) {
          const wx = side * 1.12;
          const tire = new THREE.Mesh(tireGeo, rubberMat);
          tire.position.set(wx, wheelRadius, wz);
          const hub = new THREE.Mesh(hubGeo, darkArmorMat);
          hub.position.set(wx, wheelRadius, wz);
          apc.add(tire, hub);
        }
      }

      // 2. Armored V-hull chassis + sloped troop compartment
      const lowerHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.1, 0.62, 5.1)), darkArmorMat);
      lowerHull.position.set(0, 0.92, 0);
      apc.add(lowerHull);

      const upperHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.38, 0.86, 4.65)), armorMat);
      upperHull.position.set(0, 1.62, -0.18);
      apc.add(upperHull);

      // Sloped armored nose glacis & heavy front bullbar
      const glacis = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.26, 0.65, 1.25)), armorMat);
      glacis.position.set(0, 1.44, 2.15);
      glacis.rotation.x = 0.48;
      apc.add(glacis);

      const bumper = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.48, 0.34, 0.32)), steelMat);
      bumper.position.set(0, 0.96, 2.66);
      apc.add(bumper);

      // Armored cab windshield slits + side armor skirts & stowage bins
      const visor = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.75, 0.28, 0.16)), slitMat);
      visor.position.set(0, 1.78, 2.08);
      apc.add(visor);

      const skirtGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.48, 4.3));
      const binGeo = tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.38, 1.25));
      for (const side of [-1, 1]) {
        const skirt = new THREE.Mesh(skirtGeo, darkArmorMat);
        skirt.position.set(side * 1.22, 1.22, -0.15);
        const bin = new THREE.Mesh(binGeo, darkArmorMat);
        bin.position.set(side * 1.24, 1.65, -0.95);
        apc.add(skirt, bin);
      }

      // Rear armored boarding ramp
      const rearRamp = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.65, 1.1, 0.2)), darkArmorMat);
      rearRamp.position.set(0, 1.38, -2.55);
      apc.add(rearRamp);

      // Headlights & Taillights
      const lightGeo = tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.12));
      for (const side of [-1, 1]) {
        const hl = new THREE.Mesh(lightGeo, headlightMat);
        hl.position.set(side * 0.85, 1.18, 2.64);
        const tl = new THREE.Mesh(lightGeo, taillightMat);
        tl.position.set(side * 0.88, 1.22, -2.58);
        apc.add(hl, tl);
      }

      // 3. Roof remote turret cupola + optic + barrel + whip antenna
      turretPivot = new THREE.Group();
      turretPivot.position.set(0, 2.06, 0.15);

      const turretRing = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.68, 0.76, 0.22, 12)), darkArmorMat);
      turretRing.position.y = 0.11;
      const turretBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.95, 0.44, 1.15)), armorMat);
      turretBody.position.y = 0.42;
      const optic = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.24, 0.28)), slitMat);
      optic.position.set(0.32, 0.56, 0.35);

      const barrel = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.075, 1.85, 8)), steelMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.44, 1.38);

      const antenna = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.015, 0.025, 1.65, 6)), steelMat);
      antenna.position.set(-0.85, 0.75, -1.55);

      const beacon = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), beaconMat);
      beacon.position.set(0, 0.74, -0.35);

      turretPivot.add(turretRing, turretBody, optic, barrel, beacon);
      apc.add(turretPivot, antenna);

      enableCastReceiveShadows(apc);
      root.add(apc);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_dt: number, elapsed: number, env: EnvironmentUpdateState): void {
      if (tracker.isDisposed()) return;
      if (turretPivot) {
        // Subtle autonomous watch scan unique per instance ID phase
        const phase = manifest.id.length * 0.9;
        turretPivot.rotation.y = Math.sin(elapsed * 0.42 + phase) * 0.24;
      }
      if (headlightMat) {
        headlightMat.emissiveIntensity = 0.35 + env.nightFactor * 1.9;
      }
      if (taillightMat) {
        taillightMat.emissiveIntensity = 0.3 + env.nightFactor * 1.3;
      }
      if (beaconMat) {
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.5 + manifest.id.length);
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
      return { meshCount, triangleEstimate: meshCount * 24 };
    },
  };
}

const vehicleSlots = CHECKPOINT_SLOTS.filter((s) => s.roleKind === 'vehicle');

const armoredVehicleDefinition: ElementModuleDefinition = {
  type: 'armored-vehicle',
  label: 'Armored Tactical APC',
  description: '6x6 armored security vehicle with sloped V-hull, roof turret, optics, and night headlights.',
  role: 'checkpoint',
  defaultVariant: 'olive-drab',
  variants: ['olive-drab', 'desert-tan'],
  defaultFootprint: { width: 3.6, depth: 6.4 },
  defaultColor: '#4f5845',
  defaultAccentColor: '#2f362b',
  instances: vehicleSlots.map((slot, idx) => ({
    id: slot.slotId,
    name: `${slot.bridgeId.replace('bridge-', '').toUpperCase()} ${slot.side.toUpperCase()} Armored APC`,
    region: slot.region,
    neighborhood: slot.neighborhood,
    role: 'checkpoint',
    infrastructureSlot: slot.slotId,
    variant: idx % 2 === 0 ? 'olive-drab' : 'desert-tan',
    color: idx % 2 === 0 ? '#4f5845' : '#8a7e63',
    accentColor: idx % 2 === 0 ? '#2f362b' : '#574f3d',
    footprint: { width: slot.width, depth: slot.depth },
    source: `Armored patrol vehicle stationed at ${slot.bridgeId} (${slot.side} checkpoint)`,
  })),
  create: createArmoredVehicleElement,
};

export default armoredVehicleDefinition;
