import * as THREE from 'three';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { ElementResourceTracker, enableCastReceiveShadows } from '../materialUtils';
import { InfantryPoseState, VehicleKind, VehiclePoseState } from './FirstDawnTimeline';

export interface VehicleRig {
  id: string;
  kind: VehicleKind;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  turretPivot?: THREE.Group;
  gunPivot?: THREE.Group;
  barrelRecoilGroup?: THREE.Group;
  rampPivot?: THREE.Group;
  muzzleFlashGroup?: THREE.Group;
  rocketCaps?: THREE.Mesh[];
  allWheels: THREE.Object3D[];
  steerablePivots: THREE.Group[];
  intactGroup?: THREE.Group;
  wreckedGroup?: THREE.Group;
  emberMat?: THREE.MeshStandardMaterial;
  fadeMaterials: THREE.Material[];
}

export interface InfantryRig {
  id: string;
  root: THREE.Group;
  pelvisPivot: THREE.Group;
  upperBodyPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  riflePivot: THREE.Group;
  muzzleFlashMesh: THREE.Mesh;
  fadeMaterials: THREE.Material[];
}

export interface SharedAssetResources {
  carcOliveTex: THREE.Texture;
  carcDesertTex: THREE.Texture;
  charredTex: THREE.Texture;
  camoUniformNorthTex: THREE.Texture;
  camoUniformSouthTex: THREE.Texture;
  tireMat: THREE.MeshStandardMaterial;
  steelMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  flashCoreMat: THREE.MeshBasicMaterial;
  flashOuterMat: THREE.MeshBasicMaterial;
  sharedGeos: {
    wheelHeavy: THREE.BufferGeometry;
    wheelMed: THREE.BufferGeometry;
    wheelRoad: THREE.BufferGeometry;
    hub: THREE.BufferGeometry;
    boot: THREE.BufferGeometry;
    leg: THREE.BufferGeometry;
    torso: THREE.BufferGeometry;
    vest: THREE.BufferGeometry;
    head: THREE.BufferGeometry;
    helmet: THREE.BufferGeometry;
    arm: THREE.BufferGeometry;
    rifleBody: THREE.BufferGeometry;
    rifleBarrel: THREE.BufferGeometry;
    muzzleCone: THREE.BufferGeometry;
    flashSphere: THREE.BufferGeometry;
    flashCone: THREE.BufferGeometry;
  };
}

function makeSolidDataTex(r: number, g: number, b: number, tracker: ElementResourceTracker): THREE.Texture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function makeProceduralCamoTex(
  baseHex: string,
  spotA: string,
  spotB: string,
  tracker: ElementResourceTracker,
  charred = false
): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidDataTex(charred ? 28 : 82, charred ? 26 : 88, charred ? 24 : 68, tracker);
  }

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 36; i++) {
    const px = (((Math.sin(i * 17.3 + 1.1) * 43758.5) % 1) + 1) % 1 * 256;
    const py = (((Math.sin(i * 41.9 + 2.7) * 19843.3) % 1) + 1) % 1 * 256;
    ctx.fillStyle = i % 2 === 0 ? spotA : spotB;
    ctx.beginPath();
    ctx.ellipse(px, py, 18 + (i % 20), 10 + (i % 14), i * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  if (charred) {
    for (let i = 0; i < 42; i++) {
      const px = (((Math.sin(i * 29.7) * 23456.7) % 1) + 1) % 1 * 256;
      const py = (((Math.sin(i * 53.1) * 34567.8) % 1) + 1) % 1 * 256;
      const r = 12 + (i % 26);
      const grad = ctx.createRadialGradient(px, py, 2, px, py, r);
      grad.addColorStop(0, 'rgba(10, 9, 9, 0.92)');
      grad.addColorStop(1, 'rgba(10, 9, 9, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'rgba(18, 20, 16, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, 244, 244);
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

export function createSharedAssetResources(tracker: ElementResourceTracker): SharedAssetResources {
  const wheelHeavy = tracker.trackGeo(new THREE.CylinderGeometry(0.72, 0.72, 0.42, 14));
  wheelHeavy.rotateZ(Math.PI / 2);

  const wheelMed = tracker.trackGeo(new THREE.CylinderGeometry(0.56, 0.56, 0.38, 14));
  wheelMed.rotateZ(Math.PI / 2);

  const wheelRoad = tracker.trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.34, 12));
  wheelRoad.rotateZ(Math.PI / 2);

  const hub = tracker.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.44, 8));
  hub.rotateZ(Math.PI / 2);

  const rifleBarrel = tracker.trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.38, 6));
  rifleBarrel.rotateX(Math.PI / 2);

  const muzzleCone = tracker.trackGeo(new THREE.ConeGeometry(0.09, 0.28, 8));
  muzzleCone.rotateX(Math.PI / 2);

  const flashCone = tracker.trackGeo(new THREE.ConeGeometry(0.45, 1.75, 10));
  flashCone.rotateX(Math.PI / 2);

  return {
    carcOliveTex: makeProceduralCamoTex('#627350', 'rgba(72,84,56,0.52)', 'rgba(116,130,94,0.42)', tracker),
    carcDesertTex: makeProceduralCamoTex('#a69472', 'rgba(130,112,82,0.48)', 'rgba(186,168,132,0.38)', tracker),
    charredTex: makeProceduralCamoTex('#24201c', 'rgba(65,36,20,0.65)', 'rgba(16,15,14,0.85)', tracker, true),
    camoUniformNorthTex: makeProceduralCamoTex('#55664c', '#35422e', '#718264', tracker),
    camoUniformSouthTex: makeProceduralCamoTex('#968562', '#6c5d42', '#b3a17a', tracker),
    tireMat: tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.92, metalness: 0.05 })),
    steelMat: tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.42, metalness: 0.72 })),
    glassMat: tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#15222e', roughness: 0.18, metalness: 0.65 })),
    flashCoreMat: tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fff6cc',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
    flashOuterMat: tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ff7d1a',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
    sharedGeos: {
      wheelHeavy,
      wheelMed,
      wheelRoad,
      hub,
      boot: tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.24)),
      leg: tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.068, 0.68, 7)),
      torso: tracker.trackGeo(new THREE.BoxGeometry(0.4, 0.48, 0.24)),
      vest: tracker.trackGeo(new THREE.BoxGeometry(0.44, 0.38, 0.29)),
      head: tracker.trackGeo(new THREE.SphereGeometry(0.12, 8, 6)),
      helmet: tracker.trackGeo(new THREE.SphereGeometry(0.142, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      arm: tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.048, 0.44, 7)),
      rifleBody: tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.1, 0.46)),
      rifleBarrel,
      muzzleCone,
      flashSphere: tracker.trackGeo(new THREE.SphereGeometry(0.28, 10, 8)),
      flashCone,
    },
  };
}

function makeBodyMats(
  faction: 'north' | 'south' | 'neutral',
  shared: SharedAssetResources,
  tracker: ElementResourceTracker
) {
  const tex =
    faction === 'north'
      ? shared.carcOliveTex
      : faction === 'south'
      ? shared.carcDesertTex
      : shared.charredTex;
  const armorMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: tex,
      roughness: 0.72,
      metalness: 0.2,
      envMapIntensity: 0.25,
    })
  );
  const trimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: faction === 'north' ? '#2c3525' : faction === 'south' ? '#63553d' : '#1b1918',
      roughness: 0.68,
      metalness: 0.32,
    })
  );
  return { armorMat, trimMat };
}

function addAxleWheels(
  parent: THREE.Group,
  zOffsets: number[],
  halfTrackX: number,
  wheelRadius: number,
  wheelGeo: THREE.BufferGeometry,
  shared: SharedAssetResources,
  trimMat: THREE.Material,
  steerableCountFront: number,
  allWheels: THREE.Object3D[],
  steerablePivots: THREE.Group[]
): void {
  for (let i = 0; i < zOffsets.length; i++) {
    const wz = zOffsets[i];
    const isSteerable = i < steerableCountFront;
    for (const side of [-1, 1]) {
      const wx = side * halfTrackX;
      const wheelPivot = new THREE.Group();
      wheelPivot.position.set(wx, wheelRadius, wz);
      const tire = new THREE.Mesh(wheelGeo, shared.tireMat);
      const hub = new THREE.Mesh(shared.sharedGeos.hub, trimMat);
      const rollGroup = new THREE.Group();
      rollGroup.add(tire, hub);
      wheelPivot.add(rollGroup);
      parent.add(wheelPivot);
      allWheels.push(rollGroup);
      if (isSteerable) steerablePivots.push(wheelPivot);
    }
  }
}

function createMuzzleFlashRig(shared: SharedAssetResources, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(shared.sharedGeos.flashSphere, shared.flashCoreMat);
  core.scale.set(scale, scale, scale * 2.2);
  const cone = new THREE.Mesh(shared.sharedGeos.flashCone, shared.flashOuterMat);
  cone.scale.setScalar(scale);
  cone.position.z = 0.85 * scale;
  g.add(core, cone);
  g.visible = false;
  return g;
}

export function buildVehicleRig(
  id: string,
  kind: VehicleKind,
  faction: 'north' | 'south' | 'neutral',
  shared: SharedAssetResources,
  tracker: ElementResourceTracker
): VehicleRig {
  const root = new THREE.Group();
  root.name = `fd-vehicle-${id}`;
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const allWheels: THREE.Object3D[] = [];
  const steerablePivots: THREE.Group[] = [];
  const { armorMat, trimMat } = makeBodyMats(faction, shared, tracker);
  const fadeMaterials: THREE.Material[] = [armorMat, trimMat];

  let turretPivot: THREE.Group | undefined;
  let gunPivot: THREE.Group | undefined;
  let barrelRecoilGroup: THREE.Group | undefined;
  let rampPivot: THREE.Group | undefined;
  let muzzleFlashGroup: THREE.Group | undefined;
  let rocketCaps: THREE.Mesh[] | undefined;
  let intactGroup: THREE.Group | undefined;
  let wreckedGroup: THREE.Group | undefined;
  let emberMat: THREE.MeshStandardMaterial | undefined;

  if (kind === 'dragoon') {
    // M1296 Stryker Dragoon (8x8 + MCT-30 turret + 30mm cannon)
    addAxleWheels(bodyPivot, [2.15, 0.72, -0.72, -2.15], 1.26, 0.56, shared.sharedGeos.wheelMed, shared, trimMat, 2, allWheels, steerablePivots);

    const lowerHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.26, 0.72, 6.2)), trimMat);
    lowerHull.position.set(0, 0.96, 0);
    const upperHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.48, 0.78, 5.75)), armorMat);
    upperHull.position.set(0, 1.58, -0.15);
    const glacis = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.36, 0.54, 1.4)), armorMat);
    glacis.position.set(0, 1.46, 2.75);
    glacis.rotation.x = 0.45;
    const visor = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.22, 0.14)), shared.glassMat);
    visor.position.set(0, 1.72, 2.65);
    bodyPivot.add(lowerHull, upperHull, glacis, visor);

    turretPivot = new THREE.Group();
    turretPivot.position.set(0, 1.98, 0.1);
    const turret = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.36, 0.62, 1.85)), armorMat);
    turret.position.y = 0.32;
    const optic = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.24, 0.32)), shared.glassMat);
    optic.position.set(0.46, 0.52, 0.55);
    turretPivot.add(turret, optic);

    gunPivot = new THREE.Group();
    gunPivot.position.set(0, 0.38, 0.85);
    barrelRecoilGroup = new THREE.Group();
    const cannon = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.075, 2.35, 10)), shared.steelMat);
    cannon.rotation.x = Math.PI / 2;
    cannon.position.z = 1.15;
    barrelRecoilGroup.add(cannon);
    muzzleFlashGroup = createMuzzleFlashRig(shared, 0.62);
    muzzleFlashGroup.position.z = 2.4;
    barrelRecoilGroup.add(muzzleFlashGroup);
    gunPivot.add(barrelRecoilGroup);
    turretPivot.add(gunPivot);
    bodyPivot.add(turretPivot);
  } else if (kind === 'abrams') {
    // M1A1 Abrams MBT (tracks + road wheels + wedge turret + 120mm gun)
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.66, 0.78, 7.2)), shared.tireMat);
      track.position.set(side * 1.38, 0.42, 0);
      const skirt = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.58, 7.0)), trimMat);
      skirt.position.set(side * 1.74, 0.85, 0);
      bodyPivot.add(track, skirt);
      for (let w = 0; w < 6; w++) {
        const rw = new THREE.Mesh(shared.sharedGeos.wheelRoad, trimMat);
        rw.position.set(side * 1.38, 0.38, -2.55 + w * 1.02);
        bodyPivot.add(rw);
        allWheels.push(rw);
      }
    }
    const hull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.65, 0.82, 7.1)), armorMat);
    hull.position.set(0, 1.02, 0);
    const frontSlope = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.58, 0.44, 1.65)), armorMat);
    frontSlope.position.set(0, 1.18, 3.05);
    frontSlope.rotation.x = 0.36;
    const engineDeck = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.2, 2.2)), trimMat);
    engineDeck.position.set(0, 1.48, -2.1);
    bodyPivot.add(hull, frontSlope, engineDeck);

    turretPivot = new THREE.Group();
    turretPivot.position.set(0, 1.44, 0.25);
    const turretMain = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.52, 0.78, 2.85)), armorMat);
    turretMain.position.set(0, 0.39, -0.2);
    const turretCheek = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.35, 0.68, 1.35)), armorMat);
    turretCheek.position.set(0, 0.36, 1.32);
    turretCheek.rotation.x = -0.24;
    const bustle = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.2, 0.62, 1.1)), trimMat);
    bustle.position.set(0, 0.45, -1.9);
    turretPivot.add(turretMain, turretCheek, bustle);

    gunPivot = new THREE.Group();
    gunPivot.position.set(0, 0.42, 1.65);
    barrelRecoilGroup = new THREE.Group();
    const gunTube = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.085, 0.11, 4.35, 12)), armorMat);
    gunTube.rotation.x = Math.PI / 2;
    gunTube.position.z = 2.15;
    const fumeExtractor = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.65, 12)), trimMat);
    fumeExtractor.rotation.x = Math.PI / 2;
    fumeExtractor.position.z = 1.65;
    barrelRecoilGroup.add(gunTube, fumeExtractor);
    muzzleFlashGroup = createMuzzleFlashRig(shared, 1.15);
    muzzleFlashGroup.position.z = 4.4;
    barrelRecoilGroup.add(muzzleFlashGroup);
    gunPivot.add(barrelRecoilGroup);
    turretPivot.add(gunPivot);
    bodyPivot.add(turretPivot);
  } else if (kind === 'paladin') {
    // M109 Paladin 155mm Self-Propelled Howitzer
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.62, 0.78, 6.4)), shared.tireMat);
      track.position.set(side * 1.28, 0.42, 0);
      bodyPivot.add(track);
      for (let w = 0; w < 6; w++) {
        const rw = new THREE.Mesh(shared.sharedGeos.wheelRoad, trimMat);
        rw.position.set(side * 1.28, 0.38, -2.35 + w * 0.94);
        bodyPivot.add(rw);
        allWheels.push(rw);
      }
      // Rear recoil spades planted cleanly on ground behind chassis
      const spade = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.45, 0.68, 0.24)), shared.steelMat);
      spade.position.set(side * 0.95, 0.34, -3.35);
      spade.rotation.x = -0.35;
      bodyPivot.add(spade);
    }
    const hull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.5, 0.95, 6.2)), armorMat);
    hull.position.set(0, 1.08, 0);
    const driverCab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.15, 0.56, 1.45)), trimMat);
    driverCab.position.set(-0.55, 1.62, 1.95);
    bodyPivot.add(hull, driverCab);

    turretPivot = new THREE.Group();
    turretPivot.position.set(0, 1.56, -0.75);
    const spgTurret = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.42, 1.38, 3.05)), armorMat);
    spgTurret.position.set(0, 0.7, -0.2);
    const bustleRack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.2, 0.85, 0.7)), trimMat);
    bustleRack.position.set(0, 0.82, -1.95);
    turretPivot.add(spgTurret, bustleRack);

    gunPivot = new THREE.Group();
    gunPivot.position.set(0, 0.78, 1.15);
    barrelRecoilGroup = new THREE.Group();
    const gunTube = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 5.2, 14)), armorMat);
    gunTube.rotation.x = Math.PI / 2;
    gunTube.position.z = 2.6;
    const evac = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.8, 12)), trimMat);
    evac.rotation.x = Math.PI / 2;
    evac.position.z = 2.05;
    const muzzleBrake = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.24, 0.42)), shared.steelMat);
    muzzleBrake.position.z = 5.22;
    barrelRecoilGroup.add(gunTube, evac, muzzleBrake);
    muzzleFlashGroup = createMuzzleFlashRig(shared, 1.55);
    muzzleFlashGroup.position.z = 5.48;
    barrelRecoilGroup.add(muzzleFlashGroup);
    gunPivot.add(barrelRecoilGroup);
    turretPivot.add(gunPivot);
    bodyPivot.add(turretPivot);
  } else if (kind === 'himars') {
    // M142 HIMARS 6x6 MLRS
    addAxleWheels(bodyPivot, [2.1, -1.15, -2.45], 1.18, 0.56, shared.sharedGeos.wheelMed, shared, trimMat, 1, allWheels, steerablePivots);
    const frame = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.1, 0.42, 6.4)), shared.steelMat);
    frame.position.set(0, 0.82, -0.1);
    const cab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.38, 1.38, 2.15)), armorMat);
    cab.position.set(0, 1.68, 1.95);
    const windshield = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.05, 0.54, 0.12)), shared.glassMat);
    windshield.position.set(0, 1.88, 3.02);
    bodyPivot.add(frame, cab, windshield);

    turretPivot = new THREE.Group();
    turretPivot.position.set(0, 1.05, -1.55);
    const turntable = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.95, 1.05, 0.28, 12)), trimMat);
    turretPivot.add(turntable);

    gunPivot = new THREE.Group();
    gunPivot.position.set(0, 0.55, -0.2);
    const podBox = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.75, 1.12, 3.55)), armorMat);
    podBox.position.set(0, 0.42, 0.3);
    gunPivot.add(podBox);

    rocketCaps = [];
    const capGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 10));
    capGeo.rotateX(Math.PI / 2);
    const capMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#d1d5db', roughness: 0.45, metalness: 0.5 }));
    fadeMaterials.push(capMat);
    for (let r = 0; r < 6; r++) {
      const col = r % 3;
      const row = Math.floor(r / 3);
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set((col - 1) * 0.42, 0.25 + row * 0.36, 2.08);
      gunPivot.add(cap);
      rocketCaps.push(cap);
    }

    muzzleFlashGroup = createMuzzleFlashRig(shared, 1.35);
    muzzleFlashGroup.position.set(0, 0.45, -1.85);
    muzzleFlashGroup.rotation.y = Math.PI;
    gunPivot.add(muzzleFlashGroup);

    turretPivot.add(gunPivot);
    bodyPivot.add(turretPivot);
  } else if (kind === 'm1070') {
    // M1070 Heavy Troop Carrier Truck with lowering rear ramp
    addAxleWheels(bodyPivot, [3.35, 1.65, -1.35, -3.15], 1.36, 0.72, shared.sharedGeos.wheelHeavy, shared, trimMat, 2, allWheels, steerablePivots);

    const chassis = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.45, 0.46, 8.8)), shared.steelMat);
    chassis.position.set(0, 0.96, 0);
    const cab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.68, 1.68, 2.85)), armorMat);
    cab.position.set(0, 1.98, 2.75);
    const hood = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.42, 0.98, 1.35)), armorMat);
    hood.position.set(0, 1.66, 4.35);
    const windshield = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.28, 0.62, 0.14)), shared.glassMat);
    windshield.position.set(0, 2.18, 4.18);
    bodyPivot.add(chassis, cab, hood, windshield);

    // Covered Troop Cargo Bay (open rear portal so dismounting soldiers visibly walk inside -> outside)
    const bedFloor = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.76, 0.22, 5.45)), trimMat);
    bedFloor.position.set(0, 1.24, -1.55);
    const leftWall = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.16, 1.75, 5.45)), trimMat);
    leftWall.position.set(-1.32, 2.18, -1.55);
    const rightWall = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.16, 1.75, 5.45)), trimMat);
    rightWall.position.set(1.32, 2.18, -1.55);
    const frontBulkhead = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.76, 1.75, 0.18)), trimMat);
    frontBulkhead.position.set(0, 2.18, 1.12);
    const tarpRoof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.84, 0.28, 5.52)), armorMat);
    tarpRoof.position.set(0, 3.12, -1.55);
    bodyPivot.add(bedFloor, leftWall, rightWall, frontBulkhead, tarpRoof);

    // Rear Lowering Ramp hinged at rear sill (y = 1.24, z = -4.28)
    rampPivot = new THREE.Group();
    rampPivot.position.set(0, 1.24, -4.28);
    const rampSlab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.42, 1.56, 0.16)), trimMat);
    rampSlab.position.set(0, 0.78, 0);
    rampPivot.add(rampSlab);
    bodyPivot.add(rampPivot);
  } else if (kind === 'humvee-burned') {
    // Burned & Destroyed Military Humvee (Scene 12 aftermath highlight)
    addAxleWheels(bodyPivot, [1.58, -1.52], 1.02, 0.42, shared.sharedGeos.wheelRoad, shared, trimMat, 1, allWheels, steerablePivots);
    // Tilt front-left wheel outward/collapsed
    if (steerablePivots[0]) {
      steerablePivots[0].rotation.z = 0.34;
      steerablePivots[0].rotation.y = -0.35;
      steerablePivots[0].position.y = 0.28;
    }

    const bodyLower = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.14, 0.74, 4.55)), armorMat);
    bodyLower.position.set(0, 0.86, 0);
    const cab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.98, 0.72, 2.45)), armorMat);
    cab.position.set(0, 1.56, -0.22);
    cab.rotation.z = 0.04;
    const hood = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.95, 0.22, 1.55)), trimMat);
    hood.position.set(0.05, 1.32, 1.52);
    hood.rotation.x = -0.14;
    hood.rotation.z = -0.05;
    const shatteredFrame = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.86, 0.46, 0.12)), shared.steelMat);
    shatteredFrame.position.set(0, 1.52, 0.96);
    shatteredFrame.rotation.x = 0.35;
    const turretRing = new THREE.Mesh(tracker.trackGeo(new THREE.TorusGeometry(0.42, 0.08, 6, 12)), shared.steelMat);
    turretRing.rotation.x = Math.PI / 2;
    turretRing.position.set(0, 1.94, -0.25);

    emberMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2b1206',
        emissive: '#ff5200',
        emissiveIntensity: 1.4,
        roughness: 0.9,
      })
    );
    fadeMaterials.push(emberMat);
    const emberCore = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.15, 0.16, 1.25)), emberMat);
    emberCore.position.set(0, 1.26, -0.35);

    bodyPivot.add(bodyLower, cab, hood, shatteredFrame, turretRing, emberCore);
  } else {
    // 'target-truck' (Bridge-approach temporary target: intact -> scorched wreck after Scene 09 impact)
    intactGroup = new THREE.Group();
    addAxleWheels(intactGroup, [1.9, -1.6], 1.12, 0.52, shared.sharedGeos.wheelMed, shared, trimMat, 1, allWheels, steerablePivots);
    const cab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.2, 1.45, 1.9)), armorMat);
    cab.position.set(0, 1.55, 1.7);
    const cargo = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.35, 1.65, 3.8)), trimMat);
    cargo.position.set(0, 1.72, -1.0);
    intactGroup.add(cab, cargo);

    wreckedGroup = new THREE.Group();
    const charredMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', map: shared.charredTex, roughness: 0.94, metalness: 0.1 })
    );
    fadeMaterials.push(charredMat);
    const wHull = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.32, 0.95, 5.4)), charredMat);
    wHull.position.set(0, 0.72, 0);
    const wCab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.15, 0.82, 1.7)), charredMat);
    wCab.position.set(0, 1.22, 1.65);
    wCab.rotation.z = 0.12;
    wreckedGroup.add(wHull, wCab);
    wreckedGroup.visible = false;

    bodyPivot.add(intactGroup, wreckedGroup);
  }

  enableCastReceiveShadows(bodyPivot);
  if (muzzleFlashGroup) {
    muzzleFlashGroup.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = false;
        c.receiveShadow = false;
      }
    });
  }

  return {
    id,
    kind,
    root,
    bodyPivot,
    turretPivot,
    gunPivot,
    barrelRecoilGroup,
    rampPivot,
    muzzleFlashGroup,
    rocketCaps,
    allWheels,
    steerablePivots,
    intactGroup,
    wreckedGroup,
    emberMat,
    fadeMaterials,
  };
}

export function applyVehiclePose(rig: VehicleRig, state: VehiclePoseState, emberStrength: number): void {
  rig.root.visible = state.visible && state.opacity > 0.01;
  if (!rig.root.visible) return;

  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;
  rig.bodyPivot.rotation.x = state.pitch;
  rig.bodyPivot.rotation.z = state.roll;

  for (let i = 0; i < rig.allWheels.length; i++) {
    rig.allWheels[i].rotation.x = state.wheelRollRad;
  }
  for (let i = 0; i < rig.steerablePivots.length; i++) {
    rig.steerablePivots[i].rotation.y = state.steerAngle;
  }

  if (rig.turretPivot) {
    rig.turretPivot.rotation.y = state.turretYaw;
  }
  if (rig.gunPivot) {
    rig.gunPivot.rotation.x = -state.barrelElev;
  }
  if (rig.barrelRecoilGroup) {
    rig.barrelRecoilGroup.position.z = -state.barrelRecoil;
  }
  if (rig.rampPivot) {
    rig.rampPivot.rotation.x = -state.rampAngleRad;
  }
  if (rig.muzzleFlashGroup) {
    rig.muzzleFlashGroup.visible = state.muzzleFlash > 0.02;
    if (rig.muzzleFlashGroup.visible) {
      rig.muzzleFlashGroup.scale.setScalar(0.65 + state.muzzleFlash * 0.7);
    }
  }
  if (rig.rocketCaps) {
    for (let i = 0; i < rig.rocketCaps.length; i++) {
      rig.rocketCaps[i].visible = i >= state.rocketLaunchedCount;
    }
  }
  if (rig.intactGroup && rig.wreckedGroup) {
    const isWrecked = state.turretYaw >= 0.5;
    rig.intactGroup.visible = !isWrecked;
    rig.wreckedGroup.visible = isWrecked;
  }
  if (rig.emberMat) {
    rig.emberMat.emissiveIntensity = 0.6 + emberStrength * 1.9;
  }

  const isFading = state.opacity < 0.985;
  for (let i = 0; i < rig.fadeMaterials.length; i++) {
    const m = rig.fadeMaterials[i];
    if (m.transparent !== isFading || Math.abs(m.opacity - state.opacity) > 0.01) {
      m.transparent = isFading;
      m.opacity = state.opacity;
      m.depthWrite = state.opacity > 0.6;
      m.needsUpdate = true;
    }
  }
}

export function buildInfantryRig(
  id: string,
  faction: 'north' | 'south',
  shared: SharedAssetResources,
  tracker: ElementResourceTracker
): InfantryRig {
  const root = new THREE.Group();
  root.name = `fd-soldier-${id}`;

  const uniformMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: faction === 'north' ? shared.camoUniformNorthTex : shared.camoUniformSouthTex,
      roughness: 0.85,
      metalness: 0.04,
    })
  );
  const gearMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: faction === 'north' ? '#263024' : '#584b36',
      roughness: 0.72,
      metalness: 0.16,
    })
  );
  const skinMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#cfa07d', roughness: 0.75 }));
  const fadeMaterials: THREE.Material[] = [uniformMat, gearMat, skinMat];

  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.set(0, 0.82, 0);
  root.add(pelvisPivot);

  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.11, 0, 0);
  const lLeg = new THREE.Mesh(shared.sharedGeos.leg, uniformMat);
  lLeg.position.y = -0.34;
  const lBoot = new THREE.Mesh(shared.sharedGeos.boot, shared.tireMat);
  lBoot.position.set(0, -0.75, 0.03);
  leftLegPivot.add(lLeg, lBoot);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.11, 0, 0);
  const rLeg = new THREE.Mesh(shared.sharedGeos.leg, uniformMat);
  rLeg.position.y = -0.34;
  const rBoot = new THREE.Mesh(shared.sharedGeos.boot, shared.tireMat);
  rBoot.position.set(0, -0.75, 0.03);
  rightLegPivot.add(rLeg, rBoot);

  pelvisPivot.add(leftLegPivot, rightLegPivot);

  const upperBodyPivot = new THREE.Group();
  pelvisPivot.add(upperBodyPivot);

  const torso = new THREE.Mesh(shared.sharedGeos.torso, uniformMat);
  torso.position.y = 0.25;
  const vest = new THREE.Mesh(shared.sharedGeos.vest, gearMat);
  vest.position.y = 0.27;
  const head = new THREE.Mesh(shared.sharedGeos.head, skinMat);
  head.position.y = 0.62;
  const helmet = new THREE.Mesh(shared.sharedGeos.helmet, gearMat);
  helmet.position.y = 0.64;

  const armL = new THREE.Mesh(shared.sharedGeos.arm, uniformMat);
  armL.position.set(-0.24, 0.26, 0.14);
  armL.rotation.x = -0.82;
  armL.rotation.z = -0.2;
  const armR = new THREE.Mesh(shared.sharedGeos.arm, uniformMat);
  armR.position.set(0.24, 0.26, 0.14);
  armR.rotation.x = -0.82;
  armR.rotation.z = 0.2;

  upperBodyPivot.add(torso, vest, head, helmet, armL, armR);

  const riflePivot = new THREE.Group();
  riflePivot.position.set(0.06, 0.24, 0.24);
  const rifleBody = new THREE.Mesh(shared.sharedGeos.rifleBody, shared.steelMat);
  const rifleBarrel = new THREE.Mesh(shared.sharedGeos.rifleBarrel, shared.steelMat);
  rifleBarrel.position.set(0, 0.02, 0.36);

  const muzzleFlashMesh = new THREE.Mesh(shared.sharedGeos.muzzleCone, shared.flashOuterMat);
  muzzleFlashMesh.position.set(0, 0.02, 0.62);
  muzzleFlashMesh.visible = false;
  muzzleFlashMesh.castShadow = false;
  riflePivot.add(rifleBody, rifleBarrel, muzzleFlashMesh);
  upperBodyPivot.add(riflePivot);

  enableCastReceiveShadows(root);
  muzzleFlashMesh.castShadow = false;

  return {
    id,
    root,
    pelvisPivot,
    upperBodyPivot,
    leftLegPivot,
    rightLegPivot,
    riflePivot,
    muzzleFlashMesh,
    fadeMaterials,
  };
}

export function applyInfantryPose(rig: InfantryRig, state: InfantryPoseState): void {
  rig.root.visible = state.visible && state.opacity > 0.01;
  if (!rig.root.visible) return;

  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;

  const strideSwing =
    state.stance === 'moving' || state.stance === 'dismounting'
      ? Math.sin(state.stridePhase) * 0.58
      : 0;
  const crouchDrop = state.kneelAmount * 0.34;
  rig.pelvisPivot.position.y = 0.82 - crouchDrop + Math.abs(strideSwing) * 0.03;

  if (state.kneelAmount > 0.1) {
    rig.leftLegPivot.rotation.x = -0.55 * state.kneelAmount;
    rig.rightLegPivot.rotation.x = 0.65 * state.kneelAmount;
  } else {
    rig.leftLegPivot.rotation.x = strideSwing;
    rig.rightLegPivot.rotation.x = -strideSwing;
  }

  rig.upperBodyPivot.rotation.x = state.stance === 'firing' || state.stance === 'aiming' ? 0.1 : 0.02;
  rig.riflePivot.rotation.x = -state.aimPitch;
  rig.muzzleFlashMesh.visible = state.muzzleFlash > 0.08;
  if (rig.muzzleFlashMesh.visible) {
    rig.muzzleFlashMesh.scale.setScalar(0.75 + state.muzzleFlash * 0.8);
  }

  const isFading = state.opacity < 0.985;
  for (let i = 0; i < rig.fadeMaterials.length; i++) {
    const m = rig.fadeMaterials[i];
    if (m.transparent !== isFading || Math.abs(m.opacity - state.opacity) > 0.01) {
      m.transparent = isFading;
      m.opacity = state.opacity;
      m.depthWrite = state.opacity > 0.6;
      m.needsUpdate = true;
    }
  }
}
