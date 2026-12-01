import * as THREE from 'three';
import { ElementContext } from '../../../api/APIContract';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { ElementResourceTracker, enableCastReceiveShadows } from '../materialUtils';
import { NightInfantryPoseState, NightVehicleKind, NightVehiclePoseState } from './NightBattleTimeline';
import { createM1a2AbramsElement } from '../../m1a2Abrams/M1a2AbramsElement.js';
import { createStrykerDragoonElement } from '../../strykerDragoon/StrykerDragoonElement.js';
import { createM777HowitzerElement } from '../../m777Howitzer/M777HowitzerElement.js';

interface RealElementManifest {
  id: string;
  type: string;
  settings: Record<string, unknown>;
  animation: {
    hasAnimation: boolean;
    ambientMotion: boolean;
    speed: number;
    durationSeconds: number;
  };
}

interface RealElementRuntime {
  id: string;
  build: (ctx: Record<string, unknown>) => THREE.Group;
  update?: (deltaSeconds: number, elapsedSeconds: number, env: Record<string, unknown>) => void;
  evaluateAt?: (timeSeconds: number, env: Record<string, unknown>) => void;
  onInteract?: (action: unknown) => void;
  dispose?: () => void;
}

interface RealElementAdapter {
  manifest: RealElementManifest;
  instance: RealElementRuntime;
  lastTimeSec: number;
  lastFiredShot: number;
}

export interface VehiclePoseEvalContext {
  timeSeconds: number;
  deltaSeconds: number;
  isSeeking: boolean;
  nightFactor: number;
}

export interface NightVehicleRig {
  id: string;
  kind: NightVehicleKind;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  missilePodPivot?: THREE.Group;
  stowedMissileMesh?: THREE.Object3D;
  podLaunchFlash?: THREE.Group;
  headlightBeamGroup?: THREE.Group;
  headlightBeamMats?: THREE.MeshBasicMaterial[];
  adapter: RealElementAdapter;
  dispose: () => void;
}

export interface NightInfantryRig {
  id: string;
  root: THREE.Group;
  pelvisPivot: THREE.Group;
  upperBodyPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  weaponArmsPivot: THREE.Group;
  riflePivot: THREE.Group;
  muzzleFlashMesh: THREE.Mesh;
}

export interface SharedNightAssetResources {
  camoUniformNorthTex: THREE.Texture;
  camoUniformSouthTex: THREE.Texture;
  headlightBeamTex: THREE.Texture;
  headlightSplashTex: THREE.Texture;
  radialFlashTex: THREE.Texture;
  tireMat: THREE.MeshStandardMaterial;
  steelMat: THREE.MeshStandardMaterial;
  podMat: THREE.MeshStandardMaterial;
  flashCoreMat: THREE.MeshBasicMaterial;
  flashOuterMat: THREE.MeshBasicMaterial;
  sharedGeos: {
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
    headlightCone: THREE.BufferGeometry;
    headlightSplash: THREE.BufferGeometry;
  };
}

function makeSolidDataTex(r: number, g: number, b: number, tracker: ElementResourceTracker): THREE.Texture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function makeUniformTex(
  baseHex: string,
  spotA: string,
  spotB: string,
  tracker: ElementResourceTracker
): THREE.Texture {
  const canvas = createCanvas2D(128, 128);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidDataTex(82, 88, 68, tracker);
  }
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 22; i++) {
    const px = (((Math.sin(i * 19.7 + 1.1) * 43758.5) % 1) + 1) % 1 * 128;
    const py = (((Math.sin(i * 37.3 + 2.3) * 19843.3) % 1) + 1) % 1 * 128;
    ctx.fillStyle = i % 2 === 0 ? spotA : spotB;
    ctx.beginPath();
    ctx.ellipse(px, py, 10 + (i % 10), 6 + (i % 8), i * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function makeHeadlightBeamTex(tracker: ElementResourceTracker): THREE.Texture {
  const w = 64;
  const h = 128;
  const canvas = createCanvas2D(w, h);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidDataTex(255, 242, 198, tracker);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, 'rgba(255, 248, 224, 0.85)');
  grad.addColorStop(0.35, 'rgba(255, 240, 196, 0.28)');
  grad.addColorStop(0.8, 'rgba(255, 232, 172, 0.05)');
  grad.addColorStop(1.0, 'rgba(255, 226, 150, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function makeHeadlightSplashTex(tracker: ElementResourceTracker): THREE.Texture {
  const size = 128;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidDataTex(255, 245, 210, tracker);
  }
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 246, 214, 0.72)');
  grad.addColorStop(0.45, 'rgba(255, 236, 180, 0.28)');
  grad.addColorStop(1, 'rgba(255, 226, 150, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

export function createSharedNightAssetResources(tracker: ElementResourceTracker): SharedNightAssetResources {
  const rifleBarrel = tracker.trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.38, 6));
  rifleBarrel.rotateX(Math.PI / 2);

  const muzzleCone = tracker.trackGeo(new THREE.ConeGeometry(0.11, 0.34, 8));
  muzzleCone.rotateX(Math.PI / 2);

  const flashCone = tracker.trackGeo(new THREE.ConeGeometry(0.42, 1.65, 10));
  flashCone.rotateX(Math.PI / 2);

  const headlightCone = tracker.trackGeo(new THREE.ConeGeometry(1.55, 12.0, 16, 1, true));
  headlightCone.translate(0, -6.0, 0);
  headlightCone.rotateX(-Math.PI / 2);

  const headlightSplash = tracker.trackGeo(new THREE.PlaneGeometry(5.6, 12.8));
  headlightSplash.rotateX(-Math.PI / 2);

  const radialFlashTex = makeHeadlightSplashTex(tracker);
  const flashPlaneGeo = tracker.trackGeo(new THREE.PlaneGeometry(1.55, 1.55));

  return {
    camoUniformNorthTex: makeUniformTex('#4f6046', '#33402c', '#697a5c', tracker),
    camoUniformSouthTex: makeUniformTex('#8d7c5c', '#64553c', '#a99771', tracker),
    headlightBeamTex: makeHeadlightBeamTex(tracker),
    headlightSplashTex: radialFlashTex,
    radialFlashTex,
    tireMat: tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.92, metalness: 0.05 })),
    steelMat: tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#2b323b', roughness: 0.42, metalness: 0.72 })),
    podMat: tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#454e3c', roughness: 0.65, metalness: 0.32 })),
    flashCoreMat: tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: radialFlashTex,
        color: '#fff6d0',
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    ),
    flashOuterMat: tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: radialFlashTex,
        color: '#ff8a24',
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    ),
    sharedGeos: {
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
      flashSphere: tracker.trackGeo(new THREE.SphereGeometry(0.18, 10, 8)),
      flashCone: flashPlaneGeo,
      headlightCone,
      headlightSplash,
    },
  };
}

/**
 * Multi-part tactical ATGM / thermal missile (+Z forward):
 * IR optical seeker lens -> tapered ogive radome -> fuselage + warhead collar + cable spine
 * -> forward guidance canards -> aft cruciform delta stabilizer fins -> flared thruster bell & burning throat.
 */
export function buildTacticalThermalMissileGroup(
  tracker: ElementResourceTracker,
  options: { activeEngine: boolean; scale?: number }
): THREE.Group {
  const missile = new THREE.Group();
  const s = options.scale ?? 1.0;

  const hullMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#aeb5a4',
      roughness: 0.46,
      metalness: 0.44,
    })
  );
  const radomeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5b6352',
      roughness: 0.52,
      metalness: 0.28,
    })
  );
  const gunmetalMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#22272f',
      roughness: 0.32,
      metalness: 0.78,
    })
  );
  const warheadBandMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d99b1e',
      emissive: options.activeEngine ? '#ff6a00' : '#000000',
      emissiveIntensity: options.activeEngine ? 0.18 : 0,
      roughness: 0.42,
      metalness: 0.35,
    })
  );
  const seekerGlassMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#3a0d04',
      emissive: '#ff4800',
      emissiveIntensity: options.activeEngine ? 0.95 : 0.32,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    })
  );

  // 1. IR Optical Seeker Glass Dome + Metallic Retaining Bezel (nose tip along +Z)
  const seekerGeo = tracker.trackGeo(new THREE.SphereGeometry(0.056, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52));
  seekerGeo.rotateX(Math.PI / 2);
  const seeker = new THREE.Mesh(seekerGeo, seekerGlassMat);
  seeker.position.z = 0.84;

  const bezelGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.066, 0.04, 14));
  bezelGeo.rotateX(Math.PI / 2);
  const bezel = new THREE.Mesh(bezelGeo, gunmetalMat);
  bezel.position.z = 0.82;

  // 2. Smooth Tapered Ogive Radome (Lathe profile bottom-to-top along Y, rotated onto +Z)
  const ogivePts = [
    new THREE.Vector2(0.105, 0.0),
    new THREE.Vector2(0.098, 0.10),
    new THREE.Vector2(0.082, 0.22),
    new THREE.Vector2(0.058, 0.32),
  ];
  const ogiveGeo = tracker.trackGeo(new THREE.LatheGeometry(ogivePts, 16));
  ogiveGeo.rotateX(Math.PI / 2);
  const ogive = new THREE.Mesh(ogiveGeo, radomeMat);
  ogive.position.z = 0.50;

  // 3. Main Cylindrical Airframe + Gunmetal Collar Rings + Warhead Band + Top Cable Spine
  const bodyGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 1.12, 16));
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, hullMat);
  body.position.z = -0.06;

  const bandGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.108, 0.108, 0.075, 16));
  bandGeo.rotateX(Math.PI / 2);
  const warheadBand = new THREE.Mesh(bandGeo, warheadBandMat);
  warheadBand.position.z = 0.31;

  const collarGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.111, 0.111, 0.05, 16));
  collarGeo.rotateX(Math.PI / 2);
  for (const cz of [0.49, 0.02, -0.58]) {
    const collar = new THREE.Mesh(collarGeo, gunmetalMat);
    collar.position.z = cz;
    missile.add(collar);
  }

  const spineGeo = tracker.trackGeo(new THREE.BoxGeometry(0.028, 0.024, 0.96));
  const spine = new THREE.Mesh(spineGeo, gunmetalMat);
  spine.position.set(0, 0.108, -0.05);

  // 4. Four Forward Swept Guidance Canards (X-cruciform at 45 deg)
  const canardShape = new THREE.Shape();
  canardShape.moveTo(0, 0);
  canardShape.lineTo(0.13, 0);
  canardShape.lineTo(0.03, 0.095);
  canardShape.lineTo(0, 0.095);
  canardShape.closePath();
  const canardGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(canardShape, { depth: 0.012, bevelEnabled: false })
  );
  canardGeo.rotateY(-Math.PI / 2);
  canardGeo.translate(0.006, 0.095, -0.06);

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(canardGeo, gunmetalMat);
    fin.position.z = 0.41;
    fin.rotation.z = Math.PI / 4 + (i * Math.PI) / 2;
    missile.add(fin);
  }

  // 5. Four Aft Cruciform Delta Stabilizer Tail Fins
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(0.28, 0);
  tailShape.lineTo(0.12, 0.165);
  tailShape.lineTo(0, 0.165);
  tailShape.closePath();
  const tailGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(tailShape, { depth: 0.016, bevelEnabled: false })
  );
  tailGeo.rotateY(-Math.PI / 2);
  tailGeo.translate(0.008, 0.095, -0.14);

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(tailGeo, gunmetalMat);
    fin.position.z = -0.45;
    fin.rotation.z = Math.PI / 4 + (i * Math.PI) / 2;
    missile.add(fin);
  }

  // 6. Flared Titanium Thruster Bell Nozzle + Incandescent Motor Throat
  const nozzleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.068, 0.104, 0.19, 16, 1, false));
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeo, gunmetalMat);
  nozzle.position.z = -0.71;

  const throatMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: options.activeEngine ? '#fff6cf' : '#14161a',
      fog: false,
    })
  );
  const throatGeo = tracker.trackGeo(new THREE.SphereGeometry(0.068, 12, 8));
  const throat = new THREE.Mesh(throatGeo, throatMat);
  throat.position.z = -0.76;
  throat.scale.set(1, 1, 0.65);

  missile.add(seeker, bezel, ogive, body, warheadBand, spine, nozzle, throat);
  missile.scale.setScalar(s);
  return missile;
}

function createHeadlightBeamRig(
  emitterZ: number,
  emitterY: number,
  halfWidthX: number,
  shared: SharedNightAssetResources,
  tracker: ElementResourceTracker
): { group: THREE.Group; mats: THREE.MeshBasicMaterial[] } {
  const group = new THREE.Group();
  const coneMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: shared.headlightBeamTex,
      color: '#fff2cc',
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const splashMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: shared.headlightSplashTex,
      color: '#fff0c4',
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  for (const side of [-1, 1]) {
    const beam = new THREE.Mesh(shared.sharedGeos.headlightCone, coneMat);
    beam.position.set(side * halfWidthX, emitterY, emitterZ);
    beam.rotation.x = 0.14;
    beam.castShadow = false;
    beam.receiveShadow = false;
    group.add(beam);

    const splash = new THREE.Mesh(shared.sharedGeos.headlightSplash, splashMat);
    splash.position.set(side * halfWidthX * 1.15, 0.09, emitterZ + 6.0);
    splash.castShadow = false;
    splash.receiveShadow = false;
    group.add(splash);
  }

  return { group, mats: [coneMat, splashMat] };
}

function createChildElementContext(
  elemManifest: RealElementManifest,
  faction: 'north' | 'south',
  parentCtx?: ElementContext
): Record<string, unknown> {
  return {
    id: elemManifest.id,
    type: elemManifest.type,
    name: elemManifest.id,
    variant: 'standard',
    placement: {
      slotId: parentCtx?.placement.slotId ?? 'night-battle-stage',
      region: faction === 'south' ? 'south' : 'north',
      neighborhood: parentCtx?.placement.neighborhood ?? 'north-castle',
      position: { x: 0, y: 0, z: 0 },
      rotationY: 0,
      footprint: { width: 4.5, depth: 8.5 },
    },
    settings: elemManifest.settings,
    metadata: { createdBy: 'night-battle-01' },
    animation: elemManifest.animation,
    getGroundHeight: parentCtx?.getGroundHeight ?? (() => 0),
    reportError: parentCtx?.reportError ?? (() => {}),
    env: { isNight: true, nightFactor: 1.0 },
  };
}

function instantiateRealVehicle(
  rigId: string,
  elemType: string,
  factory: (manifest: unknown) => RealElementRuntime,
  settings: Record<string, unknown>,
  faction: 'north' | 'south',
  parentCtx?: ElementContext
): { adapter: RealElementAdapter; group: THREE.Group } {
  const elemManifest: RealElementManifest = {
    id: `nb-${rigId}-${elemType}`,
    type: elemType,
    settings: { ...settings },
    animation: {
      hasAnimation: true,
      ambientMotion: false,
      speed: 1,
      durationSeconds: 4.5,
    },
  };
  const instance = factory(elemManifest);
  const childCtx = createChildElementContext(elemManifest, faction, parentCtx);
  const group = instance.build(childCtx);
  return {
    adapter: {
      manifest: elemManifest,
      instance,
      lastTimeSec: -1,
      lastFiredShot: -Infinity,
    },
    group,
  };
}

export function buildNightVehicleRig(
  id: string,
  kind: NightVehicleKind,
  faction: 'north' | 'south',
  shared: SharedNightAssetResources,
  tracker: ElementResourceTracker,
  parentCtx?: ElementContext
): NightVehicleRig {
  const root = new THREE.Group();
  root.name = `nb-vehicle-${id}`;
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  let adapter: RealElementAdapter;
  let missilePodPivot: THREE.Group | undefined;
  let stowedMissileMesh: THREE.Object3D | undefined;
  let podLaunchFlash: THREE.Group | undefined;

  if (kind === 'abrams' || kind === 'abrams-missile') {
    const built = instantiateRealVehicle(
      id,
      'm1a2-abrams',
      createM1a2AbramsElement as unknown as (m: unknown) => RealElementRuntime,
      { turretDeg: 0, elevDeg: 4, lightsOn: true, autoFire: false },
      faction,
      parentCtx
    );
    adapter = built.adapter;
    bodyPivot.add(built.group);

    if (kind === 'abrams-missile') {
      // Turret-mounted ATGM missile launcher pod synced to turret rotation
      missilePodPivot = new THREE.Group();
      missilePodPivot.position.set(0, 1.38, -0.05);

      const podMount = new THREE.Group();
      podMount.position.set(-0.82, 1.46, 0.55);
      podMount.rotation.x = -0.22; // tilted upward ~12.6 deg for launch

      const bracket = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.42, 0.24)),
        shared.steelMat
      );
      bracket.position.set(0, -0.24, -0.1);

      const tubeGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.155, 0.155, 1.55, 14));
      tubeGeo.rotateX(Math.PI / 2);
      const tube = new THREE.Mesh(tubeGeo, shared.podMat);

      const collarGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.175, 0.175, 0.16, 14));
      collarGeo.rotateX(Math.PI / 2);
      const collarF = new THREE.Mesh(collarGeo, shared.steelMat);
      collarF.position.z = 0.72;
      const collarB = new THREE.Mesh(collarGeo, shared.steelMat);
      collarB.position.z = -0.72;

      stowedMissileMesh = buildTacticalThermalMissileGroup(tracker, { activeEngine: false, scale: 1.05 });
      stowedMissileMesh.position.z = 0.42;

      podLaunchFlash = new THREE.Group();
      podLaunchFlash.position.z = 0.88;
      const core = new THREE.Mesh(shared.sharedGeos.flashSphere, shared.flashCoreMat);
      core.scale.set(0.85, 0.85, 1.5);
      const flareA = new THREE.Mesh(shared.sharedGeos.flashCone, shared.flashOuterMat);
      flareA.position.z = 0.35;
      flareA.rotation.y = Math.PI / 4;
      const flareB = new THREE.Mesh(shared.sharedGeos.flashCone, shared.flashOuterMat);
      flareB.position.z = 0.35;
      flareB.rotation.y = -Math.PI / 4;
      podLaunchFlash.add(core, flareA, flareB);
      podLaunchFlash.visible = false;

      podMount.add(bracket, tube, collarF, collarB, stowedMissileMesh, podLaunchFlash);
      enableCastReceiveShadows(podMount);
      podLaunchFlash.traverse((c) => {
        if (c instanceof THREE.Mesh) {
          c.castShadow = false;
          c.receiveShadow = false;
        }
      });

      missilePodPivot.add(podMount);
      bodyPivot.add(missilePodPivot);
    }
  } else if (kind === 'dragoon') {
    const built = instantiateRealVehicle(
      id,
      'stryker-dragoon',
      createStrykerDragoonElement as unknown as (m: unknown) => RealElementRuntime,
      { turretDeg: 0, elevDeg: 2, steerDeg: 0, wheelRollRad: 0, lightsOn: true, autoFire: false, burstMode: true },
      faction,
      parentCtx
    );
    adapter = built.adapter;
    bodyPivot.add(built.group);
  } else {
    const built = instantiateRealVehicle(
      id,
      'm777-howitzer',
      createM777HowitzerElement as unknown as (m: unknown) => RealElementRuntime,
      { elevationDeg: 41.2, traverseDeg: 0, autoFire: false, silentAudio: true },
      faction,
      parentCtx
    );
    adapter = built.adapter;
    bodyPivot.add(built.group);
  }

  let headlightBeamGroup: THREE.Group | undefined;
  let headlightBeamMats: THREE.MeshBasicMaterial[] | undefined;
  if (kind === 'abrams' || kind === 'abrams-missile' || kind === 'dragoon') {
    const spec =
      kind === 'dragoon'
        ? { z: 3.34, y: 1.38, halfX: 0.88 }
        : { z: 3.72, y: 1.12, halfX: 0.96 };
    const beams = createHeadlightBeamRig(spec.z, spec.y, spec.halfX, shared, tracker);
    headlightBeamGroup = beams.group;
    headlightBeamMats = beams.mats;
    bodyPivot.add(headlightBeamGroup);
  }

  return {
    id,
    kind,
    root,
    bodyPivot,
    missilePodPivot,
    stowedMissileMesh,
    podLaunchFlash,
    headlightBeamGroup,
    headlightBeamMats,
    adapter,
    dispose: () => {
      adapter.instance.dispose?.();
    },
  };
}

function syncAdapterSettings(adapter: RealElementAdapter, kind: NightVehicleKind, state: NightVehiclePoseState): void {
  const s = adapter.manifest.settings;
  if (kind === 'abrams' || kind === 'abrams-missile') {
    s.turretDeg = THREE.MathUtils.radToDeg(-state.turretYaw);
    s.elevDeg = THREE.MathUtils.radToDeg(state.barrelElev);
    s.lightsOn = true;
    s.autoFire = false;
  } else if (kind === 'dragoon') {
    s.turretDeg = THREE.MathUtils.radToDeg(-state.turretYaw);
    s.elevDeg = THREE.MathUtils.radToDeg(state.barrelElev);
    s.steerDeg = THREE.MathUtils.radToDeg(-state.steerAngle);
    s.wheelRollRad = state.wheelRollRad;
    s.lightsOn = true;
    s.autoFire = false;
    s.burstMode = true;
  } else if (kind === 'howitzer') {
    s.elevationDeg = THREE.MathUtils.radToDeg(state.barrelElev);
    s.traverseDeg = THREE.MathUtils.radToDeg(state.turretYaw);
    s.autoFire = false;
    s.silentAudio = true;
  }
}

function stepAdapter(
  adapter: RealElementAdapter,
  kind: NightVehicleKind,
  state: NightVehiclePoseState,
  evalCtx: VehiclePoseEvalContext
): void {
  const t = evalCtx.timeSeconds;
  const env = { isNight: true, nightFactor: evalCtx.nightFactor };
  syncAdapterSettings(adapter, kind, state);

  if (t < adapter.lastTimeSec - 0.001) {
    adapter.lastFiredShot = -Infinity;
  }

  let activeShotTime = -Infinity;
  for (let i = 0; i < state.shotTimestamps.length; i++) {
    const ft = state.shotTimestamps[i];
    if (t >= ft && t - ft < 0.75 && ft > activeShotTime) {
      activeShotTime = ft;
    }
  }

  const jumpDt = adapter.lastTimeSec < 0 ? 1 : Math.abs(t - adapter.lastTimeSec);
  const needsSeekSync = evalCtx.isSeeking || jumpDt > 0.16 || t < adapter.lastTimeSec;

  if (activeShotTime > -Infinity && adapter.lastFiredShot !== activeShotTime) {
    adapter.lastFiredShot = activeShotTime;
    adapter.instance.evaluateAt?.(activeShotTime, env);
    if (kind === 'abrams' || kind === 'abrams-missile') {
      adapter.instance.onInteract?.('fire');
    } else if (kind === 'dragoon') {
      adapter.instance.onInteract?.('burst');
    } else if (kind === 'howitzer') {
      adapter.instance.onInteract?.({ type: 'fire', audio: false });
    }
    const postShot = Math.min(0.75, Math.max(0, t - activeShotTime));
    const subStep = 0.035;
    let simT = activeShotTime;
    while (simT < activeShotTime + postShot) {
      simT = Math.min(activeShotTime + postShot, simT + subStep);
      adapter.instance.evaluateAt?.(simT, env);
    }
    adapter.instance.evaluateAt?.(t, env);
  } else if (needsSeekSync) {
    if (adapter.instance.evaluateAt) {
      adapter.instance.evaluateAt(t, env);
    } else {
      adapter.instance.update?.(0.033, t, env);
    }
  } else {
    const dt = Math.max(0, Math.min(0.1, evalCtx.deltaSeconds));
    if (adapter.instance.update) {
      adapter.instance.update(dt, t, env);
    } else {
      adapter.instance.evaluateAt?.(t, env);
    }
  }

  adapter.lastTimeSec = t;
}

export function applyNightVehiclePose(
  rig: NightVehicleRig,
  state: NightVehiclePoseState,
  evalCtx: VehiclePoseEvalContext
): void {
  rig.root.visible = state.visible;
  if (!rig.root.visible) return;

  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;
  rig.bodyPivot.rotation.x = state.pitch;
  rig.bodyPivot.rotation.z = state.roll;

  stepAdapter(rig.adapter, rig.kind, state, evalCtx);

  if (rig.missilePodPivot) {
    rig.missilePodPivot.rotation.y = state.turretYaw;
  }
  if (rig.stowedMissileMesh) {
    rig.stowedMissileMesh.visible = !state.missileFired;
  }
  if (rig.podLaunchFlash) {
    const showPodFlash = state.missileFired && state.muzzleFlash > 0.06;
    rig.podLaunchFlash.visible = showPodFlash;
    if (showPodFlash) {
      rig.podLaunchFlash.scale.setScalar(0.85 + state.muzzleFlash * 1.1);
    }
  }

  if (rig.headlightBeamGroup && rig.headlightBeamMats) {
    const beamStrength = evalCtx.nightFactor;
    rig.headlightBeamGroup.visible = beamStrength > 0.08;
    if (rig.headlightBeamGroup.visible) {
      rig.headlightBeamMats[0].opacity = 0.18 * beamStrength;
      rig.headlightBeamMats[1].opacity = 0.42 * beamStrength;
    }
  }
}

export function buildNightInfantryRig(
  id: string,
  faction: 'north' | 'south',
  shared: SharedNightAssetResources,
  tracker: ElementResourceTracker
): NightInfantryRig {
  const root = new THREE.Group();
  root.name = `nb-soldier-${id}`;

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

  const weaponArmsPivot = new THREE.Group();
  weaponArmsPivot.position.set(0, 0.36, 0.04);

  const armL = new THREE.Mesh(shared.sharedGeos.arm, uniformMat);
  armL.position.set(-0.24, -0.10, 0.10);
  armL.rotation.x = -0.82;
  armL.rotation.z = -0.2;
  const armR = new THREE.Mesh(shared.sharedGeos.arm, uniformMat);
  armR.position.set(0.24, -0.10, 0.10);
  armR.rotation.x = -0.82;
  armR.rotation.z = 0.2;

  upperBodyPivot.add(torso, vest, head, helmet, weaponArmsPivot);

  const riflePivot = new THREE.Group();
  riflePivot.position.set(0.06, -0.12, 0.20);
  const rifleBody = new THREE.Mesh(shared.sharedGeos.rifleBody, shared.steelMat);
  const rifleBarrel = new THREE.Mesh(shared.sharedGeos.rifleBarrel, shared.steelMat);
  rifleBarrel.position.set(0, 0.02, 0.36);

  const muzzleFlashMesh = new THREE.Mesh(shared.sharedGeos.muzzleCone, shared.flashOuterMat);
  muzzleFlashMesh.position.set(0, 0.02, 0.65);
  muzzleFlashMesh.visible = false;
  muzzleFlashMesh.castShadow = false;
  riflePivot.add(rifleBody, rifleBarrel, muzzleFlashMesh);
  weaponArmsPivot.add(armL, armR, riflePivot);

  enableCastReceiveShadows(root);
  muzzleFlashMesh.castShadow = false;

  return {
    id,
    root,
    pelvisPivot,
    upperBodyPivot,
    leftLegPivot,
    rightLegPivot,
    weaponArmsPivot,
    riflePivot,
    muzzleFlashMesh,
  };
}

export function applyNightInfantryPose(rig: NightInfantryRig, state: NightInfantryPoseState): void {
  rig.root.visible = state.visible;
  if (!rig.root.visible) return;

  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;

  const crouchDrop = state.kneelAmount * 0.34;
  rig.pelvisPivot.position.y = 0.82 - crouchDrop;

  if (state.kneelAmount > 0.1) {
    rig.leftLegPivot.rotation.x = -0.55 * state.kneelAmount;
    rig.rightLegPivot.rotation.x = 0.65 * state.kneelAmount;
  } else {
    rig.leftLegPivot.rotation.x = 0;
    rig.rightLegPivot.rotation.x = 0;
  }

  rig.upperBodyPivot.rotation.x = state.stance === 'firing' || state.stance === 'aiming' ? 0.08 : 0.02;
  rig.weaponArmsPivot.rotation.x = -state.aimPitch;
  rig.riflePivot.rotation.x = -state.aimPitch * 0.25;
  rig.muzzleFlashMesh.visible = state.muzzleFlash > 0.08;
  if (rig.muzzleFlashMesh.visible) {
    rig.muzzleFlashMesh.scale.setScalar(0.9 + state.muzzleFlash * 1.1);
  }
}
