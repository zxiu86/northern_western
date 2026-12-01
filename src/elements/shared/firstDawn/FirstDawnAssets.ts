import * as THREE from 'three';
import { ElementContext } from '../../../api/APIContract';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { ElementResourceTracker, enableCastReceiveShadows } from '../materialUtils';
import { InfantryPoseState, VehicleKind, VehiclePoseState } from './FirstDawnTimeline';
import { createM1a2AbramsElement } from '../../M1a2AbramsElement.js';
import { createStrykerDragoonElement } from '../../StrykerDragoonElement.js';
import { createM1070HetsElement } from '../../M1070HetsElement.js';
import { createM777HowitzerElement } from '../../M777HowitzerElement.js';
import { createDestroyedHumveeElement } from '../../DestroyedHumveeElement.js';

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

interface MaterialOpacitySnapshot {
  mat: THREE.Material;
  baseTransparent: boolean;
  baseOpacity: number;
  baseDepthWrite: boolean;
}

export interface VehiclePoseEvalContext {
  timeSeconds: number;
  deltaSeconds: number;
  isSeeking: boolean;
  nightFactor: number;
}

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
  headlightBeamGroup?: THREE.Group;
  headlightBeamMats?: THREE.MeshBasicMaterial[];
  primaryAdapter?: RealElementAdapter;
  secondaryAdapter?: RealElementAdapter;
  opacitySnapshots: MaterialOpacitySnapshot[];
  fadeMaterials: THREE.Material[];
  dispose: () => void;
}

export interface InfantryRig {
  id: string;
  root: THREE.Group;
  pelvisPivot: THREE.Group;
  upperBodyPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  weaponArmsPivot: THREE.Group;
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
  headlightBeamTex: THREE.Texture;
  headlightSplashTex: THREE.Texture;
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

function makeHeadlightBeamTex(tracker: ElementResourceTracker): THREE.Texture {
  const w = 64;
  const h = 128;
  const canvas = createCanvas2D(w, h);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidDataTex(255, 242, 198, tracker);
  }
  // UV v=1 is cone apex (lens), v=0 is cone base (far end) -> canvas y=0 maps near top (v=1)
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

  // Subtle volumetric headlight cone extending forward & downward toward ground along +Z
  const headlightCone = tracker.trackGeo(new THREE.ConeGeometry(1.55, 11.5, 16, 1, true));
  headlightCone.translate(0, -5.75, 0);
  headlightCone.rotateX(-Math.PI / 2);

  const headlightSplash = tracker.trackGeo(new THREE.PlaneGeometry(5.6, 12.5));
  headlightSplash.rotateX(-Math.PI / 2);

  return {
    carcOliveTex: makeProceduralCamoTex('#627350', 'rgba(72,84,56,0.52)', 'rgba(116,130,94,0.42)', tracker),
    carcDesertTex: makeProceduralCamoTex('#a69472', 'rgba(130,112,82,0.48)', 'rgba(186,168,132,0.38)', tracker),
    charredTex: makeProceduralCamoTex('#24201c', 'rgba(65,36,20,0.65)', 'rgba(16,15,14,0.85)', tracker, true),
    camoUniformNorthTex: makeProceduralCamoTex('#55664c', '#35422e', '#718264', tracker),
    camoUniformSouthTex: makeProceduralCamoTex('#968562', '#6c5d42', '#b3a17a', tracker),
    headlightBeamTex: makeHeadlightBeamTex(tracker),
    headlightSplashTex: makeHeadlightSplashTex(tracker),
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
      headlightCone,
      headlightSplash,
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

function createHeadlightBeamRig(
  emitterZ: number,
  emitterY: number,
  halfWidthX: number,
  shared: SharedAssetResources,
  tracker: ElementResourceTracker
): { group: THREE.Group; mats: THREE.MeshBasicMaterial[] } {
  const group = new THREE.Group();
  const coneMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: shared.headlightBeamTex,
      color: '#fff2cc',
      transparent: true,
      opacity: 0.14,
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
      opacity: 0.42,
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
  faction: 'north' | 'south' | 'neutral',
  parentCtx?: ElementContext
): Record<string, unknown> {
  return {
    id: elemManifest.id,
    type: elemManifest.type,
    name: elemManifest.id,
    variant: 'standard',
    placement: {
      slotId: parentCtx?.placement.slotId ?? 'first-dawn-stage',
      region: faction === 'south' ? 'south' : 'north',
      neighborhood: parentCtx?.placement.neighborhood ?? 'north-castle',
      position: { x: 0, y: 0, z: 0 },
      rotationY: 0,
      footprint: { width: 4.5, depth: 8.5 },
    },
    settings: elemManifest.settings,
    metadata: { createdBy: 'first-dawn-01' },
    animation: elemManifest.animation,
    getGroundHeight: parentCtx?.getGroundHeight ?? (() => 0),
    reportError: parentCtx?.reportError ?? (() => {}),
    env: { isNight: true, nightFactor: 1.0 },
  };
}

function collectOpacitySnapshots(object: THREE.Object3D): MaterialOpacitySnapshot[] {
  const seen = new Set<THREE.Material>();
  const list: MaterialOpacitySnapshot[] = [];
  object.traverse((obj) => {
    if (obj instanceof THREE.Sprite || obj instanceof THREE.Points) return;
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m || seen.has(m)) continue;
        seen.add(m);
        // Keep transparent VFX, lights, smoke particles, or glass intact; only fade structural meshes
        if (m.blending === THREE.AdditiveBlending || (m.transparent && !m.depthWrite)) continue;
        list.push({
          mat: m,
          baseTransparent: m.transparent,
          baseOpacity: m.opacity,
          baseDepthWrite: m.depthWrite,
        });
      }
    }
  });
  return list;
}

function instantiateRealVehicle(
  rigId: string,
  elemType: string,
  factory: (manifest: unknown) => RealElementRuntime,
  settings: Record<string, unknown>,
  faction: 'north' | 'south' | 'neutral',
  parentCtx?: ElementContext
): { adapter: RealElementAdapter; group: THREE.Group } {
  const elemManifest: RealElementManifest = {
    id: `fd-${rigId}-${elemType}`,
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

function buildHeadlightDimsByKind(kind: VehicleKind): { z: number; y: number; halfX: number } | null {
  switch (kind) {
    case 'abrams':
      return { z: 3.72, y: 1.12, halfX: 0.96 };
    case 'dragoon':
      return { z: 3.34, y: 1.38, halfX: 0.88 };
    case 'm1070':
      return { z: 4.55, y: 1.24, halfX: 0.94 };
    case 'himars':
      return { z: 3.05, y: 1.24, halfX: 0.9 };
    default:
      return null;
  }
}

export function buildVehicleRig(
  id: string,
  kind: VehicleKind,
  faction: 'north' | 'south' | 'neutral',
  shared: SharedAssetResources,
  tracker: ElementResourceTracker,
  parentCtx?: ElementContext
): VehicleRig {
  const root = new THREE.Group();
  root.name = `fd-vehicle-${id}`;
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const allWheels: THREE.Object3D[] = [];
  const steerablePivots: THREE.Group[] = [];
  const fadeMaterials: THREE.Material[] = [];
  let opacitySnapshots: MaterialOpacitySnapshot[] = [];

  let turretPivot: THREE.Group | undefined;
  let gunPivot: THREE.Group | undefined;
  let barrelRecoilGroup: THREE.Group | undefined;
  let rampPivot: THREE.Group | undefined;
  let muzzleFlashGroup: THREE.Group | undefined;
  let rocketCaps: THREE.Mesh[] | undefined;
  let intactGroup: THREE.Group | undefined;
  let wreckedGroup: THREE.Group | undefined;
  let emberMat: THREE.MeshStandardMaterial | undefined;
  let primaryAdapter: RealElementAdapter | undefined;
  let secondaryAdapter: RealElementAdapter | undefined;

  if (kind === 'abrams') {
    const built = instantiateRealVehicle(
      id,
      'm1a2-abrams',
      createM1a2AbramsElement as unknown as (m: unknown) => RealElementRuntime,
      { turretDeg: 0, elevDeg: 0, lightsOn: true, autoFire: false },
      faction,
      parentCtx
    );
    primaryAdapter = built.adapter;
    bodyPivot.add(built.group);
    opacitySnapshots = collectOpacitySnapshots(built.group);
  } else if (kind === 'dragoon') {
    const built = instantiateRealVehicle(
      id,
      'stryker-dragoon',
      createStrykerDragoonElement as unknown as (m: unknown) => RealElementRuntime,
      { turretDeg: 0, elevDeg: 0, steerDeg: 0, wheelRollRad: 0, lightsOn: true, autoFire: false, burstMode: true },
      faction,
      parentCtx
    );
    primaryAdapter = built.adapter;
    bodyPivot.add(built.group);
    opacitySnapshots = collectOpacitySnapshots(built.group);
  } else if (kind === 'm1070') {
    const built = instantiateRealVehicle(
      id,
      'm1070-hets',
      createM1070HetsElement as unknown as (m: unknown) => RealElementRuntime,
      { wheelRollRad: 0, steerDeg: 0, rampAngleRad: 0, lightsOn: true },
      faction,
      parentCtx
    );
    primaryAdapter = built.adapter;
    bodyPivot.add(built.group);
    opacitySnapshots = collectOpacitySnapshots(built.group);
  } else if (kind === 'paladin') {
    // Artillery Battery Slot -> Real Detailed M777 155mm Howitzer Element
    const built = instantiateRealVehicle(
      id,
      'm777-howitzer',
      createM777HowitzerElement as unknown as (m: unknown) => RealElementRuntime,
      { elevationDeg: 22, traverseDeg: 0, autoFire: false, silentAudio: true },
      faction,
      parentCtx
    );
    primaryAdapter = built.adapter;
    bodyPivot.add(built.group);
    opacitySnapshots = collectOpacitySnapshots(built.group);
  } else if (kind === 'humvee-burned') {
    const built = instantiateRealVehicle(
      id,
      'destroyed-humvee',
      createDestroyedHumveeElement as unknown as (m: unknown) => RealElementRuntime,
      {},
      faction,
      parentCtx
    );
    primaryAdapter = built.adapter;
    bodyPivot.add(built.group);
    opacitySnapshots = collectOpacitySnapshots(built.group);
  } else if (kind === 'target-truck') {
    // Intact M1070 Transporter -> Swaps to Burned Destroyed Humvee Wreckage on Artillery Hit (t >= 79s)
    const intactBuilt = instantiateRealVehicle(
      `${id}-intact`,
      'm1070-hets',
      createM1070HetsElement as unknown as (m: unknown) => RealElementRuntime,
      { wheelRollRad: 0, steerDeg: 0, rampAngleRad: 0, lightsOn: true },
      faction,
      parentCtx
    );
    intactGroup = intactBuilt.group;
    primaryAdapter = intactBuilt.adapter;

    const wreckedBuilt = instantiateRealVehicle(
      `${id}-wrecked`,
      'destroyed-humvee',
      createDestroyedHumveeElement as unknown as (m: unknown) => RealElementRuntime,
      {},
      'neutral',
      parentCtx
    );
    wreckedGroup = wreckedBuilt.group;
    wreckedGroup.visible = false;
    secondaryAdapter = wreckedBuilt.adapter;

    bodyPivot.add(intactGroup, wreckedGroup);
    opacitySnapshots = [
      ...collectOpacitySnapshots(intactGroup),
      ...collectOpacitySnapshots(wreckedGroup),
    ];
  } else {
    // 'himars': M142 HIMARS 6x6 MLRS
    const { armorMat, trimMat } = makeBodyMats(faction, shared, tracker);
    fadeMaterials.push(armorMat, trimMat);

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

    enableCastReceiveShadows(bodyPivot);
    muzzleFlashGroup.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.castShadow = false;
        c.receiveShadow = false;
      }
    });
    opacitySnapshots = collectOpacitySnapshots(bodyPivot);
  }

  let headlightBeamGroup: THREE.Group | undefined;
  let headlightBeamMats: THREE.MeshBasicMaterial[] | undefined;
  const beamSpec = buildHeadlightDimsByKind(kind);
  if (beamSpec) {
    const beams = createHeadlightBeamRig(beamSpec.z, beamSpec.y, beamSpec.halfX, shared, tracker);
    headlightBeamGroup = beams.group;
    headlightBeamMats = beams.mats;
    bodyPivot.add(headlightBeamGroup);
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
    headlightBeamGroup,
    headlightBeamMats,
    primaryAdapter,
    secondaryAdapter,
    opacitySnapshots,
    fadeMaterials,
    dispose: () => {
      primaryAdapter?.instance.dispose?.();
      secondaryAdapter?.instance.dispose?.();
      primaryAdapter = undefined;
      secondaryAdapter = undefined;
    },
  };
}

function syncAdapterSettings(adapter: RealElementAdapter, kind: VehicleKind, state: VehiclePoseState): void {
  const s = adapter.manifest.settings;
  if (kind === 'abrams') {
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
  } else if (kind === 'm1070' || kind === 'target-truck') {
    s.wheelRollRad = state.wheelRollRad;
    s.steerDeg = THREE.MathUtils.radToDeg(-state.steerAngle);
    s.rampAngleRad = -state.rampAngleRad;
    s.lightsOn = true;
  } else if (kind === 'paladin') {
    s.elevationDeg = THREE.MathUtils.radToDeg(state.barrelElev);
    s.traverseDeg = THREE.MathUtils.radToDeg(state.turretYaw);
    s.autoFire = false;
    s.silentAudio = true;
  }
}

function stepAdapter(
  adapter: RealElementAdapter,
  kind: VehicleKind,
  state: VehiclePoseState,
  evalCtx: VehiclePoseEvalContext
): void {
  const t = evalCtx.timeSeconds;
  const env = { isNight: evalCtx.nightFactor > 0.3, nightFactor: evalCtx.nightFactor };
  syncAdapterSettings(adapter, kind, state);

  if (t < adapter.lastTimeSec - 0.001) {
    adapter.lastFiredShot = -Infinity;
  }

  // Locate most recent scheduled shot inside active recoil/tracer window
  let activeShotTime = -Infinity;
  for (let i = 0; i < state.shotTimestamps.length; i++) {
    const ft = state.shotTimestamps[i];
    if (t >= ft && t - ft < 0.95 && ft > activeShotTime) {
      activeShotTime = ft;
    }
  }

  const jumpDt = adapter.lastTimeSec < 0 ? 1 : Math.abs(t - adapter.lastTimeSec);
  const needsSeekSync = evalCtx.isSeeking || jumpDt > 0.16 || t < adapter.lastTimeSec;

  if (activeShotTime > -Infinity && adapter.lastFiredShot !== activeShotTime) {
    adapter.lastFiredShot = activeShotTime;
    // Align internal clock cleanly to shot timestamp, fire, then catch up to `t`
    adapter.instance.evaluateAt?.(activeShotTime, env);
    if (kind === 'abrams') {
      adapter.instance.onInteract?.('fire');
    } else if (kind === 'dragoon') {
      adapter.instance.onInteract?.('burst');
    } else if (kind === 'paladin') {
      adapter.instance.onInteract?.({ type: 'fire', audio: false });
    }
    const postShot = Math.min(0.95, Math.max(0, t - activeShotTime));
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

export function applyVehiclePose(
  rig: VehicleRig,
  state: VehiclePoseState,
  emberStrength: number,
  evalCtx: VehiclePoseEvalContext
): void {
  rig.root.visible = state.visible && state.opacity > 0.01;
  if (!rig.root.visible) return;

  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;
  rig.bodyPivot.rotation.x = state.pitch;
  rig.bodyPivot.rotation.z = state.roll;

  // Real root vehicle instances
  if (rig.kind === 'target-truck' && rig.intactGroup && rig.wreckedGroup) {
    const isWrecked = state.turretYaw >= 0.5;
    rig.intactGroup.visible = !isWrecked;
    rig.wreckedGroup.visible = isWrecked;
    if (!isWrecked && rig.primaryAdapter) {
      stepAdapter(rig.primaryAdapter, 'm1070', state, evalCtx);
    } else if (isWrecked && rig.secondaryAdapter) {
      stepAdapter(rig.secondaryAdapter, 'humvee-burned', state, evalCtx);
    }
  } else if (rig.primaryAdapter) {
    stepAdapter(rig.primaryAdapter, rig.kind, state, evalCtx);
  } else {
    // Procedural rig controls (e.g. M142 HIMARS MLRS)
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
    if (rig.emberMat) {
      rig.emberMat.emissiveIntensity = 0.6 + emberStrength * 1.9;
    }
  }

  // Night headlight volumetric beams (turned off when target-truck is wrecked)
  if (rig.headlightBeamGroup && rig.headlightBeamMats) {
    const targetIntact = rig.kind !== 'target-truck' || state.turretYaw < 0.5;
    const beamStrength = targetIntact ? evalCtx.nightFactor * state.opacity : 0;
    rig.headlightBeamGroup.visible = beamStrength > 0.08;
    if (rig.headlightBeamGroup.visible) {
      rig.headlightBeamMats[0].opacity = 0.16 * beamStrength;
      rig.headlightBeamMats[1].opacity = 0.38 * beamStrength;
    }
  }

  // Smooth fade-in / fade-out preserving original transparent states for smoke/glass/embers
  const isFading = state.opacity < 0.985;
  for (let i = 0; i < rig.opacitySnapshots.length; i++) {
    const snap = rig.opacitySnapshots[i];
    const m = snap.mat;
    if (!isFading) {
      if (
        m.transparent !== snap.baseTransparent ||
        Math.abs(m.opacity - snap.baseOpacity) > 0.01 ||
        m.depthWrite !== snap.baseDepthWrite
      ) {
        m.transparent = snap.baseTransparent;
        m.opacity = snap.baseOpacity;
        m.depthWrite = snap.baseDepthWrite;
        m.needsUpdate = true;
      }
    } else {
      const targetOp = snap.baseOpacity * state.opacity;
      if (!m.transparent || Math.abs(m.opacity - targetOp) > 0.01) {
        m.transparent = true;
        m.opacity = targetOp;
        m.depthWrite = snap.baseDepthWrite && state.opacity > 0.6;
        m.needsUpdate = true;
      }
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
  muzzleFlashMesh.position.set(0, 0.02, 0.64);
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

  rig.upperBodyPivot.rotation.x = state.stance === 'firing' || state.stance === 'aiming' ? 0.08 : 0.02;
  rig.weaponArmsPivot.rotation.x = -state.aimPitch;
  rig.riflePivot.rotation.x = -state.aimPitch * 0.25;
  rig.muzzleFlashMesh.visible = state.muzzleFlash > 0.08;
  if (rig.muzzleFlashMesh.visible) {
    rig.muzzleFlashMesh.scale.setScalar(0.85 + state.muzzleFlash * 0.95);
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
