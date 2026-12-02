import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  EnvironmentUpdateState,
} from '../../../api/APIContract';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { createLowPolyHouseElement } from '../../house/LowPolyHouseElement.js';
import { createGuardSoldierElement } from '../../military/GuardSoldierElement';
import {
  ElementResourceTracker,
  createPlasterBumpTexture,
  createSignTexture,
  createSoftShadowTexture,
  enableCastReceiveShadows,
} from '../materialUtils';
import {
  TwinPoleArmGesture,
  TwinPoleBuildingState,
  TwinPoleCarState,
  TwinPoleCheckpointCarState,
  TwinPoleGuardState,
  TwinPoleInvestorState,
  TwinPoleSmokePuffState,
} from './TwinPoleTimeline';

export interface TwinPoleSharedResources {
  softShadowTex: THREE.Texture;
  plasterBump: THREE.Texture;
  charcoalPinstripeTex: THREE.Texture;
  navyWoolTex: THREE.Texture;
  obsidianWoolTex: THREE.Texture;
  camelCashmereTex: THREE.Texture;
  leatherTex: THREE.Texture;
  leatherBumpTex: THREE.Texture;
  policeSignTex: THREE.Texture;
}

function makeFallbackTexture(r: number, g: number, b: number, linear = false): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates an ornate black mask texture with randomized glowing blue (North)
 * or crimson-red (South) filigree patterns so every masked investor looks distinct.
 */
function createPatternedMaskTexture(pole: 'north' | 'south', seed: number): THREE.Texture {
  const palette =
    pole === 'north'
      ? ['#38bdf8', '#0284c7', '#7dd3fc', '#60a5fa']
      : ['#ef4444', '#dc2626', '#fca5a5', '#f97316'];

  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    return makeFallbackTexture(
      pole === 'north' ? 18 : 42,
      pole === 'north' ? 52 : 12,
      pole === 'north' ? 92 : 18
    );
  }

  if (ctx) {
    const rng = seededRand(seed);
    ctx.fillStyle = '#030407';
    ctx.fillRect(0, 0, size, size);

    // Subtle matte carbon micro-weave over black shell (~88% dark obsidian black)
    ctx.fillStyle = 'rgba(255,255,255,0.024)';
    for (let y = 0; y < size; y += 4) {
      for (let x = y % 8; x < size; x += 8) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // Fine ornate filigree flourishes localized across front face hemisphere (u ≈ 0.27..0.73)
    for (let i = 0; i < 11; i++) {
      const col = palette[Math.floor(rng() * palette.length)];
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.0 + rng() * 1.15;
      ctx.beginPath();
      const sx = 68 + rng() * 120;
      const sy = 44 + rng() * 160;
      const cx1 = sx + (rng() - 0.5) * 68;
      const cy1 = sy + (rng() - 0.5) * 64;
      const cx2 = sx + (rng() - 0.5) * 72;
      const cy2 = sy + (rng() - 0.5) * 68;
      const ex = 68 + rng() * 120;
      const ey = 44 + rng() * 160;
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(cx1, cy1, cx2, cy2, ex, ey);
      ctx.stroke();

      if (rng() > 0.35) {
        ctx.beginPath();
        ctx.moveTo(size - sx, sy);
        ctx.bezierCurveTo(size - cx1, cy1, size - cx2, cy2, size - ex, ey);
        ctx.stroke();
      }
    }

    // Delicate geometric micro-dots & filigree nodes
    for (let j = 0; j < 14; j++) {
      const col = palette[Math.floor(rng() * palette.length)];
      ctx.fillStyle = col;
      const px = 72 + rng() * 112;
      const py = 50 + rng() * 148;
      const r = 0.9 + rng() * 1.3;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp brow & jaw accent veins around front hemisphere
    ctx.strokeStyle = palette[0];
    ctx.lineWidth = 1.85;
    ctx.beginPath();
    ctx.moveTo(76, 98);
    ctx.quadraticCurveTo(102, 85, 128, 108);
    ctx.quadraticCurveTo(154, 85, 180, 98);
    ctx.stroke();

    ctx.strokeStyle = palette[2];
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(92, 152);
    ctx.quadraticCurveTo(128, 174, 164, 152);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createLuxuryFabricTexture(
  baseHex: string,
  weaveHex: string,
  stripeHex: string | null,
  fallbackRgb: [number, number, number]
): THREE.Texture {
  const canvas = createCanvas2D(128, 128);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    return makeFallbackTexture(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2]);
  }
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);

    ctx.fillStyle = weaveHex;
    for (let y = 0; y < 128; y += 2) {
      for (let x = y % 4; x < 128; x += 4) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    if (stripeHex) {
      ctx.fillStyle = stripeHex;
      for (let x = 6; x < 128; x += 16) {
        ctx.fillRect(x, 0, 1, 128);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createLeatherTexture(
  baseHex: string,
  fallbackRgb: [number, number, number],
  linear = false
): THREE.Texture {
  const canvas = createCanvas2D(128, 128);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas) {
    return makeFallbackTexture(fallbackRgb[0], fallbackRgb[1], fallbackRgb[2], linear);
  }
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const px = Math.floor((((Math.sin(i * 17.3) * 43758.5) % 1 + 1) % 1) * 126);
      const py = Math.floor((((Math.sin(i * 39.7) * 21893.7) % 1 + 1) % 1) * 126);
      ctx.fillStyle = linear ? '#969696' : i % 2 === 0 ? '#18181b' : '#27272a';
      ctx.fillRect(px, py, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createTwinPoleSharedResources(
  tracker: ElementResourceTracker
): TwinPoleSharedResources {
  return {
    softShadowTex: tracker.trackTex(createSoftShadowTexture()),
    plasterBump: tracker.trackTex(createPlasterBumpTexture()),
    charcoalPinstripeTex: tracker.trackTex(
      createLuxuryFabricTexture('#1e222b', '#262b36', '#6b7280', [30, 34, 43])
    ),
    navyWoolTex: tracker.trackTex(
      createLuxuryFabricTexture('#13223b', '#1b2f52', null, [19, 34, 59])
    ),
    obsidianWoolTex: tracker.trackTex(
      createLuxuryFabricTexture('#141418', '#212128', '#3f3f46', [20, 20, 24])
    ),
    camelCashmereTex: tracker.trackTex(
      createLuxuryFabricTexture('#b8956a', '#c9a67c', null, [184, 149, 106])
    ),
    leatherTex: tracker.trackTex(createLeatherTexture('#101114', [16, 17, 20], false)),
    leatherBumpTex: tracker.trackTex(createLeatherTexture('#787878', [120, 120, 120], true)),
    policeSignTex: tracker.trackTex(
      createSignTexture('مركز الشرطة', 'POLICE HEADQUARTERS', '#0f172a', '#e0f2fe', '#38bdf8')
    ),
  };
}

interface ArticulatedHandRig {
  wrist: THREE.Group;
  pointIndex: THREE.Mesh;
  curledRestFingers: THREE.Group;
}

export interface LuxuryInvestorRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftHand: ArticulatedHandRig;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightHand: ArticulatedHandRig;
  cigarEmberMat: THREE.MeshStandardMaterial | null;
  smokeAnchor: THREE.Object3D;
}

const SUIT_CONFIG: Record<
  TwinPoleInvestorState['suitStyle'],
  {
    texKey: keyof Pick<
      TwinPoleSharedResources,
      'charcoalPinstripeTex' | 'navyWoolTex' | 'obsidianWoolTex' | 'camelCashmereTex'
    >;
    vestHex: string;
    lapelTrimHex: string;
    tieHex: string;
    pocketHex: string;
    trouserHex: string;
    gloveHex: string;
  }
> = {
  'charcoal-pinstripe': {
    texKey: 'charcoalPinstripeTex',
    vestHex: '#151922',
    lapelTrimHex: '#11151d',
    tieHex: '#1d4ed8',
    pocketHex: '#bae6fd',
    trouserHex: '#181c24',
    gloveHex: '#18181b',
  },
  'midnight-navy': {
    texKey: 'navyWoolTex',
    vestHex: '#0d182b',
    lapelTrimHex: '#091220',
    tieHex: '#0284c7',
    pocketHex: '#e0f2fe',
    trouserHex: '#101d33',
    gloveHex: '#111827',
  },
  'obsidian-gold': {
    texKey: 'obsidianWoolTex',
    vestHex: '#1c1917',
    lapelTrimHex: '#0a0a0c',
    tieHex: '#b91c1c',
    pocketHex: '#fecaca',
    trouserHex: '#121216',
    gloveHex: '#18181b',
  },
  'camel-cashmere': {
    texKey: 'camelCashmereTex',
    vestHex: '#2f2925',
    lapelTrimHex: '#8d6e4c',
    tieHex: '#991b1b',
    pocketHex: '#fee2e2',
    trouserHex: '#262423',
    gloveHex: '#1f2937',
  },
};

export function buildLuxuryInvestorRig(
  spec: TwinPoleInvestorState,
  shared: TwinPoleSharedResources,
  tracker: ElementResourceTracker
): LuxuryInvestorRig {
  const cfg = SUIT_CONFIG[spec.suitStyle];
  const root = new THREE.Group();
  root.name = `investor-${spec.id}`;

  const shadowMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: shared.softShadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    })
  );
  const contactDisc = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(1.18, 1.18)),
    shadowMat
  );
  contactDisc.rotation.x = -Math.PI / 2;
  contactDisc.position.y = 0.018;
  root.add(contactDisc);

  const suitMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: shared[cfg.texKey],
      bumpMap: shared.plasterBump,
      bumpScale: 0.005,
      roughness: 0.72,
      metalness: 0.04,
      sheen: 0.48,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color('#cbd5e1'),
    })
  );
  const vestMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: cfg.vestHex,
      bumpMap: shared.plasterBump,
      bumpScale: 0.004,
      roughness: 0.62,
      metalness: 0.06,
      sheen: 0.45,
      sheenRoughness: 0.48,
    })
  );
  const lapelTrimMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: cfg.lapelTrimHex,
      roughness: 0.38,
      metalness: 0.12,
      sheen: 0.72,
      sheenRoughness: 0.35,
    })
  );
  const trouserMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.trouserHex,
      bumpMap: shared.plasterBump,
      bumpScale: 0.004,
      roughness: 0.76,
      metalness: 0.03,
    })
  );
  const shirtMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.52, metalness: 0.02 })
  );
  const tieMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: cfg.tieHex,
      roughness: 0.25,
      metalness: 0.08,
      sheen: 0.9,
      sheenRoughness: 0.28,
    })
  );
  const pocketMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.pocketHex, roughness: 0.35 })
  );
  // Sleek fitted black dress gloves matching dark masked syndicate persona
  const gloveMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.gloveHex,
      bumpMap: shared.leatherBumpTex,
      bumpScale: 0.004,
      roughness: 0.42,
      metalness: 0.14,
    })
  );
  const cowlMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#05060a',
      bumpMap: shared.plasterBump,
      bumpScale: 0.004,
      roughness: 0.7,
      metalness: 0.06,
    })
  );
  const maskTex = tracker.trackTex(createPatternedMaskTexture(spec.pole, spec.maskPatternSeed));
  const maskMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: maskTex,
      emissive: '#ffffff',
      emissiveMap: maskTex,
      emissiveIntensity: 0.92,
      roughness: 0.34,
      metalness: 0.24,
      clearcoat: 0.45,
      clearcoatRoughness: 0.24,
    })
  );
  const shoeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#0c0c0e', roughness: 0.18, metalness: 0.28 })
  );
  const goldMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#e5b84b', roughness: 0.18, metalness: 0.92 })
  );
  const leatherMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: shared.leatherTex,
      bumpMap: shared.leatherBumpTex,
      bumpScale: 0.008,
      roughness: 0.36,
      metalness: 0.18,
    })
  );

  // Full athletic human legs & tailored creased dress trousers matching Guard stance (±0.13m, y=0..0.90)
  const buildLeg = (sideSign: number) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(sideSign * 0.13, 0, 0);

    // Polished Oxford dress shoe (flush at y = 0)
    const shoeHeel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.125, 0.062, 0.15)),
      shoeMat
    );
    shoeHeel.position.set(0, 0.031, -0.025);
    const shoeBridge = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.128, 0.072, 0.195)),
      shoeMat
    );
    shoeBridge.position.set(0, 0.036, 0.075);
    const shoeToe = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(0.064, 14, 10)),
      shoeMat
    );
    shoeToe.scale.set(0.96, 0.56, 1.38);
    shoeToe.position.set(0, 0.033, 0.18);

    // Tailored trouser leg matching soldier leg bulk + crisp front press crease
    const calf = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.084, 0.066, 0.44, 16)),
      trouserMat
    );
    calf.position.set(0, 0.275, 0);

    const knee = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(0.085, 14, 12)),
      trouserMat
    );
    knee.position.set(0, 0.495, 0.005);

    const thigh = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.106, 0.084, 0.44, 16)),
      trouserMat
    );
    thigh.position.set(0, 0.70, 0);

    const frontCrease = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.014, 0.78, 0.02)),
      trouserMat
    );
    frontCrease.position.set(0, 0.48, 0.082);

    legGroup.add(shoeHeel, shoeBridge, shoeToe, calf, knee, thigh, frontCrease);
    return legGroup;
  };
  root.add(buildLeg(-1), buildLeg(1));

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 0.90, 0);
  root.add(bodyPivot);

  // Tailored 3-piece suit lower blazer skirt & hips matching soldier chest/vest width (~0.56w x 0.36d)
  const hips = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.205, 0.236, 0.24, 20)),
    suitMat
  );
  hips.scale.set(1.18, 1.0, 0.78);
  hips.position.y = 0.03;
  bodyPivot.add(hips);

  const chest = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.246, 0.198, 0.49, 22)),
    suitMat
  );
  chest.scale.set(1.18, 1.0, 0.78);
  chest.position.y = 0.34;
  bodyPivot.add(chest);

  // Sculpted broad athletic shoulder yoke & deltoid caps matching Guard span (±0.295 + 0.088 = ±0.383m)
  const shoulderYoke = new THREE.Mesh(
    tracker.trackGeo(new THREE.CapsuleGeometry(0.086, 0.42, 8, 12)),
    suitMat
  );
  shoulderYoke.rotation.z = Math.PI / 2;
  shoulderYoke.scale.set(1.0, 0.90, 1.38);
  shoulderYoke.position.set(0, 0.53, 0);
  bodyPivot.add(shoulderYoke);

  const deltoidGeo = tracker.trackGeo(new THREE.SphereGeometry(0.088, 14, 12));
  const deltoidL = new THREE.Mesh(deltoidGeo, suitMat);
  deltoidL.scale.set(1.0, 0.95, 0.96);
  deltoidL.position.set(0.292, 0.525, 0);
  const deltoidR = new THREE.Mesh(deltoidGeo, suitMat);
  deltoidR.scale.set(1.0, 0.95, 0.96);
  deltoidR.position.set(-0.292, 0.525, 0);
  bodyPivot.add(deltoidL, deltoidR);

  // Structured open blazer front panels framing the tailored waistcoat
  const frontPanelGeo = tracker.trackGeo(new THREE.BoxGeometry(0.145, 0.45, 0.048));
  const frontPanelL = new THREE.Mesh(frontPanelGeo, suitMat);
  frontPanelL.position.set(0.115, 0.255, 0.155);
  frontPanelL.rotation.y = 0.12;
  frontPanelL.rotation.z = 0.06;
  const frontPanelR = new THREE.Mesh(frontPanelGeo, suitMat);
  frontPanelR.position.set(-0.115, 0.255, 0.155);
  frontPanelR.rotation.y = -0.12;
  frontPanelR.rotation.z = -0.06;
  bodyPivot.add(frontPanelL, frontPanelR);

  // Inner tailored waistcoat / vest + 4 gold vest buttons
  const waistcoat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.195, 0.30, 0.038)),
    vestMat
  );
  waistcoat.position.set(0, 0.285, 0.148);
  bodyPivot.add(waistcoat);

  const vestBtnGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 8));
  vestBtnGeo.rotateX(Math.PI / 2);
  for (const vy of [0.32, 0.27, 0.22, 0.17]) {
    const vb = new THREE.Mesh(vestBtnGeo, goldMat);
    vb.position.set(0, vy, 0.171);
    bodyPivot.add(vb);
  }

  // Leather dress belt + brushed gold buckle
  const belt = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.042, 0.04)),
    leatherMat
  );
  belt.position.set(0, 0.055, 0.155);
  const beltBuckle = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.058, 0.048, 0.018)),
    goldMat
  );
  beltBuckle.position.set(0, 0.055, 0.174);
  bodyPivot.add(belt, beltBuckle);

  // Crisp tailored dress shirt V-front & spread collar
  const shirtFront = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.135, 0.26, 0.036)),
    shirtMat
  );
  shirtFront.position.set(0, 0.455, 0.154);
  const collar = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.082, 0.09, 0.065, 14)),
    shirtMat
  );
  collar.position.set(0, 0.60, 0.01);
  const collarWingGeo = tracker.trackGeo(new THREE.BoxGeometry(0.055, 0.042, 0.018));
  const collarWingL = new THREE.Mesh(collarWingGeo, shirtMat);
  collarWingL.position.set(0.042, 0.568, 0.165);
  collarWingL.rotation.z = -0.35;
  const collarWingR = new THREE.Mesh(collarWingGeo, shirtMat);
  collarWingR.position.set(-0.042, 0.568, 0.165);
  collarWingR.rotation.z = 0.35;
  bodyPivot.add(shirtFront, collar, collarWingL, collarWingR);

  // Silk necktie with Windsor knot, tapered blade & gold tie clasp
  const tie = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.054, 0.265, 0.02)), tieMat);
  tie.position.set(0, 0.405, 0.172);
  const tieKnot = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.064, 0.058, 0.032)),
    tieMat
  );
  tieKnot.position.set(0, 0.542, 0.174);
  const tiePin = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.056, 0.011, 0.01)),
    goldMat
  );
  tiePin.position.set(0, 0.415, 0.184);
  bodyPivot.add(tie, tieKnot, tiePin);

  // 3D Sculpted notched peak lapels, blazer collar wrap, flap pockets & silk pocket square
  const blazerCollarWrap = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.112, 0.118, 0.058, 16, 1, false, Math.PI * 0.25, Math.PI * 1.5)),
    lapelTrimMat
  );
  blazerCollarWrap.position.set(0, 0.585, -0.002);
  bodyPivot.add(blazerCollarWrap);

  const lapelGeo = tracker.trackGeo(new THREE.BoxGeometry(0.068, 0.29, 0.026));
  const lapelL = new THREE.Mesh(lapelGeo, lapelTrimMat);
  lapelL.position.set(0.088, 0.445, 0.168);
  lapelL.rotation.z = 0.24;
  lapelL.rotation.y = 0.1;
  const lapelR = new THREE.Mesh(lapelGeo, lapelTrimMat);
  lapelR.position.set(-0.088, 0.445, 0.168);
  lapelR.rotation.z = -0.24;
  lapelR.rotation.y = -0.1;

  const peakGeo = tracker.trackGeo(new THREE.BoxGeometry(0.048, 0.075, 0.024));
  const peakL = new THREE.Mesh(peakGeo, lapelTrimMat);
  peakL.position.set(0.116, 0.528, 0.162);
  peakL.rotation.z = -0.52;
  const peakR = new THREE.Mesh(peakGeo, lapelTrimMat);
  peakR.position.set(-0.116, 0.528, 0.162);
  peakR.rotation.z = 0.52;

  const btnGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.014, 10));
  btnGeo.rotateX(Math.PI / 2);
  const btn1 = new THREE.Mesh(btnGeo, goldMat);
  btn1.position.set(0, 0.20, 0.177);
  const btn2 = new THREE.Mesh(btnGeo, goldMat);
  btn2.position.set(0, 0.105, 0.175);

  const weltPocket = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.076, 0.016, 0.014)),
    lapelTrimMat
  );
  weltPocket.position.set(0.142, 0.422, 0.172);
  weltPocket.rotation.z = -0.12;
  const pocketSquare = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.062, 0.032, 0.016)),
    pocketMat
  );
  pocketSquare.position.set(0.142, 0.436, 0.174);
  pocketSquare.rotation.z = -0.14;

  const sidePocketGeo = tracker.trackGeo(new THREE.BoxGeometry(0.10, 0.022, 0.016));
  const sidePocketL = new THREE.Mesh(sidePocketGeo, lapelTrimMat);
  sidePocketL.position.set(0.168, 0.095, 0.168);
  const sidePocketR = new THREE.Mesh(sidePocketGeo, lapelTrimMat);
  sidePocketR.position.set(-0.168, 0.095, 0.168);

  bodyPivot.add(
    lapelL,
    lapelR,
    peakL,
    peakR,
    btn1,
    btn2,
    weltPocket,
    pocketSquare,
    sidePocketL,
    sidePocketR
  );

  // Faceless Head — full black cowl + sculpted ornate patterned black mask matching Guard height (~2.16m world)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.635, 0.005);
  bodyPivot.add(headPivot);

  const neckCowl = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.068, 0.080, 0.11, 16)),
    cowlMat
  );
  neckCowl.position.y = 0.04;

  const hoodBack = new THREE.Mesh(
    tracker.trackGeo(new THREE.SphereGeometry(0.136, 20, 18)),
    cowlMat
  );
  hoodBack.scale.set(0.94, 1.14, 1.0);
  hoodBack.position.set(0, 0.182, -0.006);

  // Contoured black front face-mask shell mapped with fine glowing blue/red filigree patterns
  const frontMask = new THREE.Mesh(
    tracker.trackGeo(new THREE.SphereGeometry(0.130, 22, 18)),
    maskMat
  );
  frontMask.scale.set(0.88, 1.09, 0.95);
  frontMask.position.set(0, 0.178, 0.014);
  frontMask.rotation.y = -Math.PI / 2; // Center UV u=0.5 directly forward (+Z)

  const maskRidge = new THREE.Mesh(
    tracker.trackGeo(new THREE.CapsuleGeometry(0.010, 0.102, 6, 8)),
    cowlMat
  );
  maskRidge.position.set(0, 0.172, 0.126);

  headPivot.add(neckCowl, hoodBack, frontMask, maskRidge);

  // Articulated 2-segment human arms matching soldier limb fullness + tailored French cuffs
  const buildArm = (sideSign: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideSign * 0.295, 0.52, 0);

    const upperArm = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.070, 0.058, 0.30, 14)),
      suitMat
    );
    upperArm.position.y = -0.145;
    shoulder.add(upperArm);

    const elbowJoint = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(0.058, 12, 10)),
      suitMat
    );
    elbowJoint.position.y = -0.29;
    shoulder.add(elbowJoint);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.057, 0.044, 0.26, 14)),
      suitMat
    );
    forearm.position.y = -0.125;
    const cuff = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.044, 0.043, 0.028, 12)),
      shirtMat
    );
    cuff.position.y = -0.258;
    const cufflink = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(0.009, 8, 6)),
      goldMat
    );
    cufflink.position.set(sideSign * 0.043, -0.258, -0.008);
    elbow.add(forearm, cuff, cufflink);

    // Wrist & Realistic Articulated Hand
    const wrist = new THREE.Group();
    wrist.position.set(0, -0.275, 0);
    elbow.add(wrist);

    const palm = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.038, 0.084, 0.080)),
      gloveMat
    );
    palm.position.set(0, -0.044, 0.007);
    wrist.add(palm);

    const thumb = new THREE.Mesh(
      tracker.trackGeo(new THREE.CapsuleGeometry(0.010, 0.038, 4, 6)),
      gloveMat
    );
    thumb.position.set(-sideSign * 0.014, -0.038, 0.044);
    thumb.rotation.x = 0.55;
    wrist.add(thumb);

    // Extended pointing index finger (shown cleanly when handMode === 'point')
    const pointIndex = new THREE.Mesh(
      tracker.trackGeo(new THREE.CapsuleGeometry(0.0095, 0.066, 4, 6)),
      gloveMat
    );
    pointIndex.position.set(0, -0.110, 0.026);
    pointIndex.rotation.x = 0.16;
    wrist.add(pointIndex);

    // Three supporting curled/open fingers for authentic human hand silhouette
    const curledRestFingers = new THREE.Group();
    const fingerGeo = tracker.trackGeo(new THREE.CapsuleGeometry(0.0088, 0.048, 4, 6));
    for (let f = 0; f < 3; f++) {
      const fMesh = new THREE.Mesh(fingerGeo, gloveMat);
      fMesh.position.set(sideSign * 0.004, -0.094 + f * 0.002, 0.007 - f * 0.018);
      curledRestFingers.add(fMesh);
    }
    wrist.add(curledRestFingers);

    // Luxury gold watch on left wrist
    if (sideSign > 0) {
      const watch = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.049, 0.049, 0.020, 14)),
        goldMat
      );
      watch.position.y = -0.240;
      elbow.add(watch);
    }

    return {
      shoulder,
      elbow,
      hand: { wrist, pointIndex, curledRestFingers },
    };
  };

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);
  bodyPivot.add(leftArm.shoulder, rightArm.shoulder);

  // Briefcase in right hand for 2 investors
  if (spec.hasBriefcase) {
    const caseGroup = new THREE.Group();
    caseGroup.position.set(-0.02, -0.355, 0.01);
    caseGroup.rotation.y = Math.PI / 2;

    const caseBody = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.46, 0.32, 0.12)),
      leatherMat
    );
    caseBody.position.y = -0.16;
    const handle = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(0.058, 0.012, 8, 14, Math.PI)),
      leatherMat
    );
    handle.position.y = 0.0;
    const claspGeo = tracker.trackGeo(new THREE.BoxGeometry(0.034, 0.026, 0.126));
    const claspL = new THREE.Mesh(claspGeo, goldMat);
    claspL.position.set(-0.115, -0.025, 0);
    const claspR = new THREE.Mesh(claspGeo, goldMat);
    claspR.position.set(0.115, -0.025, 0);

    const cornerGeo = tracker.trackGeo(new THREE.BoxGeometry(0.048, 0.048, 0.124));
    const c1 = new THREE.Mesh(cornerGeo, goldMat);
    c1.position.set(-0.21, -0.30, 0);
    const c2 = new THREE.Mesh(cornerGeo, goldMat);
    c2.position.set(0.21, -0.30, 0);

    caseGroup.add(caseBody, handle, claspL, claspR, c1, c2);
    rightArm.elbow.add(caseGroup);
  }

  // Cuban cigar in right hand + mouth smoke anchor
  let cigarEmberMat: THREE.MeshStandardMaterial | null = null;
  if (spec.hasCigar) {
    const cigarGroup = new THREE.Group();
    cigarGroup.position.set(0.018, -0.308, 0.052);
    cigarGroup.rotation.set(Math.PI * 0.42, 0.25, 0.1);

    const tobaccoMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({ color: '#5c3317', roughness: 0.84, metalness: 0.03 })
    );
    const cigarBody = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.013, 0.012, 0.155, 10)),
      tobaccoMat
    );
    const band = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.0138, 0.0138, 0.022, 10)),
      goldMat
    );
    band.position.y = -0.025;
    const ash = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.012, 0.013, 0.018, 10)),
      tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.95 }))
    );
    ash.position.y = 0.082;
    cigarEmberMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#f97316',
        emissiveIntensity: 0.8,
        roughness: 0.35,
      })
    );
    const emberTip = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(0.0135, 8, 8)),
      cigarEmberMat
    );
    emberTip.position.y = 0.092;

    cigarGroup.add(cigarBody, band, ash, emberTip);
    rightArm.elbow.add(cigarGroup);
  }

  const smokeAnchor = new THREE.Object3D();
  smokeAnchor.position.set(0, 0.76, 0.16);
  bodyPivot.add(smokeAnchor);

  // Exact same world scale (1.15x) & stature as GuardSoldierElement (~2.16m tall, ~0.88m shoulder span)
  root.scale.setScalar(1.15);
  enableCastReceiveShadows(root);

  return {
    root,
    bodyPivot,
    headPivot,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftHand: leftArm.hand,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightHand: rightArm.hand,
    cigarEmberMat,
    smokeAnchor,
  };
}

function applyArmGesture(
  shoulder: THREE.Group,
  elbow: THREE.Group,
  hand: ArticulatedHandRig,
  g: TwinPoleArmGesture
): void {
  shoulder.rotation.set(g.shoulderPitch, g.shoulderYaw, g.shoulderRoll);
  elbow.rotation.set(g.elbowPitch, 0, 0);
  hand.wrist.rotation.set(g.wristPitch, 0, 0);

  if (g.handMode === 'point') {
    hand.pointIndex.rotation.x = 0.15;
    hand.curledRestFingers.rotation.x = 1.25;
    hand.curledRestFingers.position.y = 0.025;
    hand.curledRestFingers.position.z = 0.025;
  } else {
    hand.pointIndex.rotation.x = 0.32;
    hand.curledRestFingers.rotation.x = 0.28;
    hand.curledRestFingers.position.set(0, 0, 0);
  }
}

export function applyLuxuryInvestorPose(
  rig: LuxuryInvestorRig,
  state: TwinPoleInvestorState
): void {
  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;

  const breath = Math.sin(state.subtleBreathPhase);
  rig.bodyPivot.position.y = 0.90 + breath * 0.005;
  rig.headPivot.rotation.set(state.headPitch, state.headYaw, 0);

  applyArmGesture(rig.leftShoulder, rig.leftElbow, rig.leftHand, state.leftGesture);

  if (state.hasCigar) {
    const r = state.cigarRaise;
    rig.rightShoulder.rotation.set(
      THREE.MathUtils.lerp(-0.07, -1.08, r),
      THREE.MathUtils.lerp(0, -0.22, r),
      THREE.MathUtils.lerp(-0.10, 0.24, r)
    );
    rig.rightElbow.rotation.set(
      THREE.MathUtils.lerp(-0.18, -1.62, r),
      0,
      THREE.MathUtils.lerp(0, 0.28, r)
    );
    if (rig.cigarEmberMat) {
      rig.cigarEmberMat.emissiveIntensity = state.cigarEmberGlow;
    }
  } else if (state.hasBriefcase) {
    rig.rightShoulder.rotation.set(-0.05, 0, -0.14);
    rig.rightElbow.rotation.set(-0.08, 0, 0);
  } else {
    applyArmGesture(rig.rightShoulder, rig.rightElbow, rig.rightHand, state.rightGesture);
  }
}

export interface BridgeGuardRig {
  root: THREE.Group;
  instance: ElementInstance;
}

export function buildBridgeGuardRig(
  guard: TwinPoleGuardState,
  parentCtx: ElementContext
): BridgeGuardRig {
  const settings = {
    color: guard.pole === 'north' ? '#3f4f3c' : '#4a5743',
    accentColor: '#1f2937',
  };
  const metadata = {
    createdAt: new Date().toISOString(),
    source: 'TwinPoleOpeningElement',
  };
  const animation = {
    riseOnMount: false,
    ambientMotion: true,
    hasAnimation: true,
    durationSeconds: 8,
  };
  const manifest: ElementManifest = {
    id: `${parentCtx.id}-${guard.id}`,
    type: 'guard-soldier',
    name: guard.id,
    region: guard.pole,
    neighborhood: guard.pole === 'north' ? 'north-castle' : 'south-cafes',
    role: 'checkpoint',
    variant: guard.variant,
    footprint: { width: 1.4, depth: 1.4 },
    settings,
    metadata,
    animation,
    interaction: { selectable: false, isCameraDirector: false },
    implementation: createGuardSoldierElement,
  };
  const ctx: ElementContext = {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    variant: guard.variant,
    placement: {
      slotId: guard.id,
      region: guard.pole,
      neighborhood: manifest.neighborhood,
      position: { ...guard.position },
      rotationY: guard.yaw,
      footprint: { width: 1.4, depth: 1.4 },
    },
    settings,
    metadata,
    animation,
    getGroundHeight: parentCtx.getGroundHeight,
    reportError: parentCtx.reportError,
  };

  const instance = createGuardSoldierElement(manifest);
  const built = instance.build(ctx) as THREE.Group;
  built.position.set(guard.position.x, guard.position.y, guard.position.z);
  built.rotation.y = guard.yaw;
  return { root: built, instance };
}

export function applyBridgeGuardPose(
  rig: BridgeGuardRig,
  state: TwinPoleGuardState,
  env: EnvironmentUpdateState
): void {
  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;
  rig.instance.evaluateAt?.(state.breathPhase, env);
}

export interface LuxuryCarRig {
  root: THREE.Group;
  wheels: THREE.Group[];
}

export function buildLuxuryCarRig(
  car: Pick<TwinPoleCarState, 'id' | 'paintHex' | 'position' | 'yaw'>,
  shared: TwinPoleSharedResources,
  tracker: ElementResourceTracker
): LuxuryCarRig {
  const root = new THREE.Group();
  root.name = `luxury-car-${car.id}`;
  root.position.set(car.position.x, car.position.y, car.position.z);
  root.rotation.y = car.yaw;

  const shadowMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: shared.softShadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    })
  );
  const contactDisc = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(3.2, 5.4)), shadowMat);
  contactDisc.rotation.x = -Math.PI / 2;
  contactDisc.position.y = 0.02;
  root.add(contactDisc);

  const paintMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: car.paintHex,
      roughness: 0.22,
      metalness: 0.72,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.05,
    })
  );
  const glassMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
      envMapIntensity: 1.1,
    })
  );
  const chromeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.14, metalness: 0.96 })
  );
  const darkTrimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.65, metalness: 0.15 })
  );
  const tireMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#141519', roughness: 0.88, metalness: 0.04 })
  );
  const headlightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f0f9ff',
      emissive: '#bae6fd',
      emissiveIntensity: 1.25,
      roughness: 0.15,
    })
  );
  const taillightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#dc2626',
      emissive: '#ef4444',
      emissiveIntensity: 1.1,
      roughness: 0.2,
    })
  );

  const makeSideExtrude = (
    shape: THREE.Shape,
    depth: number,
    bevelThickness: number,
    bevelSize: number
  ) => {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevelThickness > 0,
      bevelThickness,
      bevelSize,
      bevelSegments: 3,
      curveSegments: 14,
    });
    geo.translate(0, 0, -depth / 2);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();
    return tracker.trackGeo(geo);
  };

  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.22, 0.27);
  bodyShape.lineTo(-1.88, 0.26);
  bodyShape.absarc(-1.44, 0.34, 0.415, Math.PI * 0.96, Math.PI * 0.04, true);
  bodyShape.lineTo(1.02, 0.24);
  bodyShape.absarc(1.44, 0.34, 0.415, Math.PI * 0.96, Math.PI * 0.04, true);
  bodyShape.lineTo(2.24, 0.25);
  bodyShape.quadraticCurveTo(2.36, 0.32, 2.34, 0.56);
  bodyShape.quadraticCurveTo(2.31, 0.75, 2.15, 0.80);
  bodyShape.quadraticCurveTo(1.52, 0.86, 0.96, 0.90);
  bodyShape.lineTo(-1.55, 0.92);
  bodyShape.quadraticCurveTo(-2.14, 0.89, -2.30, 0.78);
  bodyShape.quadraticCurveTo(-2.36, 0.56, -2.22, 0.27);

  const outerBodyMesh = new THREE.Mesh(
    makeSideExtrude(bodyShape, 1.82, 0.06, 0.045),
    paintMat
  );

  const innerChassis = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.36, 0.52, 4.35)),
    darkTrimMat
  );
  innerChassis.position.set(0, 0.50, 0);

  const glassShape = new THREE.Shape();
  glassShape.moveTo(-1.60, 0.86);
  glassShape.quadraticCurveTo(-1.22, 1.18, -0.76, 1.33);
  glassShape.quadraticCurveTo(-0.20, 1.39, 0.38, 1.34);
  glassShape.quadraticCurveTo(0.76, 1.14, 1.06, 0.86);
  glassShape.closePath();

  const cabinGlassMesh = new THREE.Mesh(
    makeSideExtrude(glassShape, 1.46, 0.045, 0.035),
    glassMat
  );

  const roofShape = new THREE.Shape();
  roofShape.moveTo(-1.62, 0.87);
  roofShape.quadraticCurveTo(-1.20, 1.22, -0.76, 1.365);
  roofShape.quadraticCurveTo(-0.20, 1.425, 0.40, 1.375);
  roofShape.quadraticCurveTo(0.78, 1.17, 1.06, 0.88);
  roofShape.lineTo(0.94, 0.88);
  roofShape.quadraticCurveTo(0.68, 1.14, 0.35, 1.32);
  roofShape.quadraticCurveTo(-0.20, 1.365, -0.74, 1.31);
  roofShape.quadraticCurveTo(-1.14, 1.16, -1.48, 0.87);
  roofShape.closePath();

  const roofRailGeo = makeSideExtrude(roofShape, 0.085, 0.02, 0.015);
  const roofRailL = new THREE.Mesh(roofRailGeo, paintMat);
  roofRailL.position.x = 0.72;
  const roofRailR = new THREE.Mesh(roofRailGeo, paintMat);
  roofRailR.position.x = -0.72;

  const roofCap = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.32, 0.06, 1.30)),
    paintMat
  );
  roofCap.position.set(0, 1.368, -0.22);

  const bPillar = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.56, 0.44, 0.11)),
    darkTrimMat
  );
  bPillar.position.set(0, 1.12, -0.18);

  const hoodCrease = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.16, 0.035, 1.22)),
    paintMat
  );
  hoodCrease.position.set(0, 0.87, 1.56);
  hoodCrease.rotation.x = 0.06;

  const beltGeo = tracker.trackGeo(new THREE.BoxGeometry(0.03, 0.032, 2.45));
  const beltL = new THREE.Mesh(beltGeo, chromeMat);
  beltL.position.set(0.94, 0.895, -0.25);
  const beltR = beltL.clone();
  beltR.position.x = -0.94;

  const rockerTrimGeo = tracker.trackGeo(new THREE.BoxGeometry(0.03, 0.045, 2.15));
  const rockerL = new THREE.Mesh(rockerTrimGeo, chromeMat);
  rockerL.position.set(0.94, 0.27, 0);
  const rockerR = rockerL.clone();
  rockerR.position.x = -0.94;

  const handleGeo = tracker.trackGeo(new THREE.BoxGeometry(0.04, 0.032, 0.22));
  for (const hx of [0.955, -0.955]) {
    for (const hz of [0.18, -0.58]) {
      const h = new THREE.Mesh(handleGeo, chromeMat);
      h.position.set(hx, 0.77, hz);
      root.add(h);
    }
  }

  const mirrorGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.085, 0.13));
  const mirrorL = new THREE.Mesh(mirrorGeo, paintMat);
  mirrorL.position.set(1.01, 0.94, 0.62);
  const mirrorR = new THREE.Mesh(mirrorGeo, paintMat);
  mirrorR.position.set(-1.01, 0.94, 0.62);

  const grilleFrame = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.96, 0.29, 0.09)),
    chromeMat
  );
  grilleFrame.position.set(0, 0.51, 2.34);
  const grilleCore = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.88, 0.23, 0.10)),
    darkTrimMat
  );
  grilleCore.position.set(0, 0.51, 2.342);
  const slatGeo = tracker.trackGeo(new THREE.BoxGeometry(0.022, 0.22, 0.108));
  for (let s = -0.34; s <= 0.34; s += 0.113) {
    const slat = new THREE.Mesh(slatGeo, chromeMat);
    slat.position.set(s, 0.51, 2.345);
    root.add(slat);
  }

  const hlGeo = tracker.trackGeo(new THREE.BoxGeometry(0.38, 0.095, 0.11));
  const hlL = new THREE.Mesh(hlGeo, headlightMat);
  hlL.position.set(0.69, 0.63, 2.31);
  hlL.rotation.y = 0.14;
  const hlR = new THREE.Mesh(hlGeo, headlightMat);
  hlR.position.set(-0.69, 0.63, 2.31);
  hlR.rotation.y = -0.14;

  const tailBar = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.74, 0.07, 0.08)),
    taillightMat
  );
  tailBar.position.set(0, 0.72, -2.33);

  const exhaustGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10));
  exhaustGeo.rotateX(Math.PI / 2);
  const exL = new THREE.Mesh(exhaustGeo, chromeMat);
  exL.position.set(0.58, 0.27, -2.32);
  const exR = new THREE.Mesh(exhaustGeo, chromeMat);
  exR.position.set(-0.58, 0.27, -2.32);

  root.add(
    outerBodyMesh,
    innerChassis,
    cabinGlassMesh,
    roofRailL,
    roofRailR,
    roofCap,
    bPillar,
    hoodCrease,
    beltL,
    beltR,
    rockerL,
    rockerR,
    mirrorL,
    mirrorR,
    grilleFrame,
    grilleCore,
    hlL,
    hlR,
    tailBar,
    exL,
    exR
  );

  const tireGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 20));
  tireGeo.rotateZ(Math.PI / 2);
  const rimWellGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.225, 0.225, 0.264, 18));
  rimWellGeo.rotateZ(Math.PI / 2);
  const rimLipGeo = tracker.trackGeo(new THREE.TorusGeometry(0.222, 0.02, 8, 20));
  rimLipGeo.rotateY(Math.PI / 2);
  const spokeGeo = tracker.trackGeo(new THREE.BoxGeometry(0.276, 0.42, 0.036));
  const hubGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.285, 10));
  hubGeo.rotateZ(Math.PI / 2);

  const wheelCoords: Array<[number, number]> = [
    [0.83, 1.44],
    [-0.83, 1.44],
    [0.83, -1.44],
    [-0.83, -1.44],
  ];
  const wheels: THREE.Group[] = [];
  for (const [wx, wz] of wheelCoords) {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(wx, 0.34, wz);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const rimWell = new THREE.Mesh(rimWellGeo, darkTrimMat);
    const rimLipOuter = new THREE.Mesh(rimLipGeo, chromeMat);
    rimLipOuter.position.x = wx >= 0 ? 0.125 : -0.125;
    const hub = new THREE.Mesh(hubGeo, chromeMat);
    wheelGroup.add(tire, rimWell, rimLipOuter, hub);
    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(spokeGeo, chromeMat);
      spoke.rotation.x = (k * Math.PI) / 3;
      wheelGroup.add(spoke);
    }
    wheels.push(wheelGroup);
    root.add(wheelGroup);
  }

  enableCastReceiveShadows(root);
  return { root, wheels };
}

export function applyCheckpointCarPose(
  rig: LuxuryCarRig,
  state: TwinPoleCheckpointCarState
): void {
  rig.root.visible = state.visible;
  if (!state.visible) return;
  rig.root.position.set(state.position.x, state.position.y, state.position.z);
  rig.root.rotation.y = state.yaw;
  for (const w of rig.wheels) {
    w.rotation.x = state.wheelSpinRad;
  }
}

export interface SmokePlumeRig {
  group: THREE.Group;
  puffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }>;
}

export function buildSmokePlumeRig(tracker: ElementResourceTracker): SmokePlumeRig {
  const group = new THREE.Group();
  group.name = 'cigar-smoke-plume';
  const sphereGeo = tracker.trackGeo(new THREE.SphereGeometry(1, 10, 8));
  const puffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial }> = [];

  for (let i = 0; i < 5; i++) {
    const mat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        roughness: 0.95,
        metalness: 0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    puffs.push({ mesh, mat });
  }

  return { group, puffs };
}

export function applySmokePlumePose(
  rig: SmokePlumeRig,
  anchorWorldPos: THREE.Vector3,
  puffStates: TwinPoleSmokePuffState[]
): void {
  rig.group.position.copy(anchorWorldPos);
  for (let i = 0; i < rig.puffs.length; i++) {
    const st = puffStates[i];
    const p = rig.puffs[i];
    if (!st || !st.visible || st.opacity <= 0.01) {
      p.mesh.visible = false;
      continue;
    }
    p.mesh.visible = true;
    p.mesh.position.set(st.offsetFromCigar.x, st.offsetFromCigar.y, st.offsetFromCigar.z);
    p.mesh.scale.setScalar(st.scale);
    p.mat.opacity = st.opacity;
  }
}

export interface HologramStyleHandle {
  bodyMats: THREE.MeshPhysicalMaterial[];
  lineMats: THREE.LineBasicMaterial[];
}

/**
 * Converts a solid building hierarchy into a translucent glowing blue holographic blueprint
 * complete with cyan wireframe structural edges.
 */
function convertToBlueHologram(
  rootObj: THREE.Object3D,
  tracker: ElementResourceTracker
): HologramStyleHandle {
  const holoBodyMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.12,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const holoAccentMat = tracker.trackMat(
    new THREE.MeshPhysicalMaterial({
      color: '#7dd3fc',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.15,
      roughness: 0.18,
      metalness: 0.15,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const edgeLineMat = tracker.trackMat(
    new THREE.LineBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.78,
    })
  );

  const meshes: THREE.Mesh[] = [];
  rootObj.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshes.push(obj);
    } else if (obj instanceof THREE.PointLight) {
      obj.color.set('#38bdf8');
      obj.intensity *= 0.8;
    }
  });

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const isWindowOrGlass =
      origMat &&
      'emissiveIntensity' in origMat &&
      Number((origMat as THREE.MeshStandardMaterial).emissiveIntensity || 0) > 0.2;

    if (origMat && 'map' in origMat && (origMat as THREE.MeshStandardMaterial).map === null) {
      mesh.material = isWindowOrGlass ? holoAccentMat : holoBodyMat;
    } else if (origMat && 'map' in origMat && (origMat as THREE.MeshStandardMaterial).map) {
      // Preserve crisp signage/stone texture details while turning material translucent sky-blue hologram
      const texMat = tracker.trackMat(
        new THREE.MeshPhysicalMaterial({
          color: '#7dd3fc',
          map: (origMat as THREE.MeshStandardMaterial).map,
          emissive: '#0284c7',
          emissiveIntensity: 0.9,
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.material = texMat;
    } else {
      mesh.material = holoBodyMat;
    }

    // Add holographic blueprint wireframe edges on major architectural silhouettes
    const bbox = mesh.geometry.boundingBox;
    if (!bbox) mesh.geometry.computeBoundingBox();
    const sizeVec = new THREE.Vector3();
    mesh.geometry.boundingBox?.getSize(sizeVec);
    if (Math.max(sizeVec.x, sizeVec.y, sizeVec.z) >= 0.45) {
      const edgesGeo = tracker.trackGeo(new THREE.EdgesGeometry(mesh.geometry, 26));
      const edges = new THREE.LineSegments(edgesGeo, edgeLineMat);
      mesh.add(edges);
    }
  }

  return {
    bodyMats: [holoBodyMat, holoAccentMat],
    lineMats: [edgeLineMat],
  };
}

function updateHologramOpacity(
  handle: HologramStyleHandle,
  baseOpacity: number,
  pulse: number
): void {
  const op = THREE.MathUtils.clamp(baseOpacity, 0, 0.72);
  for (let i = 0; i < handle.bodyMats.length; i++) {
    const m = handle.bodyMats[i];
    m.opacity = i === 0 ? op : Math.min(0.75, op * 1.22);
    m.emissiveIntensity = 0.72 + pulse * 0.45;
  }
  for (const lm of handle.lineMats) {
    lm.opacity = Math.min(0.9, op * 1.65);
  }
}

export interface PoliceStationRig {
  root: THREE.Group;
  beaconBlueMat: THREE.MeshStandardMaterial;
  beaconRedMat: THREE.MeshStandardMaterial;
  windowMat: THREE.MeshStandardMaterial;
  hologram: HologramStyleHandle;
}

export function buildPoliceStationRig(
  shared: TwinPoleSharedResources,
  tracker: ElementResourceTracker
): PoliceStationRig {
  const root = new THREE.Group();
  root.name = 'twin-pole-police-station';

  const stoneMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  const navyTrimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1e3a5f',
      roughness: 0.45,
      metalness: 0.25,
    })
  );
  const plinthMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#64748b',
      roughness: 0.92,
    })
  );
  const darkRoofMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.78, metalness: 0.15 })
  );
  const steelMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.32, metalness: 0.82 })
  );
  const signMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: shared.policeSignTex,
      emissive: '#38bdf8',
      emissiveIntensity: 0.45,
      roughness: 0.35,
    })
  );
  const windowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 0.65,
      roughness: 0.14,
      metalness: 0.45,
    })
  );
  const beaconBlueMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 1.1,
      roughness: 0.2,
    })
  );
  const beaconRedMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.1,
      roughness: 0.2,
    })
  );

  const skirt = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(14.2, 3.2, 11.2)),
    plinthMat
  );
  skirt.position.set(0, -1.6, 0);

  const plaza = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(14.8, 0.36, 11.8)),
    plinthMat
  );
  plaza.position.set(0, 0.18, 0);

  const mainBody = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(12.2, 5.4, 8.6)),
    stoneMat
  );
  mainBody.position.set(0, 0.36 + 2.7, -0.4);

  const band = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(12.45, 0.45, 8.85)),
    navyTrimMat
  );
  band.position.set(0, 3.15, -0.4);
  const cornice = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(12.6, 0.42, 9.0)),
    navyTrimMat
  );
  cornice.position.set(0, 5.82, -0.4);

  const porticoRoof = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.2, 0.48, 2.5)),
    navyTrimMat
  );
  porticoRoof.position.set(0, 3.35, 4.75);
  const colGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 2.95, 12));
  const colL = new THREE.Mesh(colGeo, stoneMat);
  colL.position.set(-2.1, 1.85, 5.65);
  const colR = new THREE.Mesh(colGeo, stoneMat);
  colR.position.set(2.1, 1.85, 5.65);

  const steps = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.4, 0.26, 1.6)),
    plinthMat
  );
  steps.position.set(0, 0.42, 4.9);
  const doors = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.6, 2.4, 0.16)),
    windowMat
  );
  doors.position.set(0, 1.65, 3.92);

  const winGeo = tracker.trackGeo(new THREE.BoxGeometry(1.55, 1.15, 0.14));
  for (const wx of [-4.4, -2.5, 2.5, 4.4]) {
    const w1 = new THREE.Mesh(winGeo, windowMat);
    w1.position.set(wx, 1.9, 3.92);
    const w2 = new THREE.Mesh(winGeo, windowMat);
    w2.position.set(wx, 4.35, 3.92);
    root.add(w1, w2);
  }
  const sideWinGeo = tracker.trackGeo(new THREE.BoxGeometry(0.14, 1.15, 1.65));
  for (const wz of [-2.4, 0.0, 2.2]) {
    const wL = new THREE.Mesh(sideWinGeo, windowMat);
    wL.position.set(-6.12, 4.35, wz);
    const wR = new THREE.Mesh(sideWinGeo, windowMat);
    wR.position.set(6.12, 4.35, wz);
    root.add(wL, wR);
  }

  const signFrame = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.4, 1.5, 0.28)),
    navyTrimMat
  );
  signFrame.position.set(0, 6.75, 3.95);
  const signFace = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.0, 1.25, 0.06)),
    signMat
  );
  signFace.position.set(0, 6.75, 4.10);

  const roofDeck = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(11.6, 0.25, 8.0)),
    darkRoofMat
  );
  roofDeck.position.set(0, 6.08, -0.4);

  const beaconLeft = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.65, 0.28, 0.34)),
    beaconBlueMat
  );
  beaconLeft.position.set(-3.8, 6.32, 3.3);
  const beaconRight = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.65, 0.28, 0.34)),
    beaconRedMat
  );
  beaconRight.position.set(3.8, 6.32, 3.3);

  const commBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.8, 0.75, 1.8)),
    stoneMat
  );
  commBase.position.set(-3.2, 6.55, -2.0);
  const mast = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.07, 0.13, 3.4, 8)),
    steelMat
  );
  mast.position.set(-3.2, 8.5, -2.0);
  const dish = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.65, 0.16, 0.28, 12)),
    steelMat
  );
  dish.rotation.x = Math.PI * 0.32;
  dish.position.set(-2.6, 7.65, -1.6);

  const bollardGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.78, 8));
  for (const bx of [-5.2, -3.5, 3.5, 5.2]) {
    const b = new THREE.Mesh(bollardGeo, steelMat);
    b.position.set(bx, 0.72, 5.85);
    root.add(b);
  }

  root.add(
    skirt,
    plaza,
    mainBody,
    band,
    cornice,
    porticoRoof,
    colL,
    colR,
    steps,
    doors,
    signFrame,
    signFace,
    roofDeck,
    beaconLeft,
    beaconRight,
    commBase,
    mast,
    dish
  );

  // Convert full Police Station into glowing translucent sky-blue hologram!
  const hologram = convertToBlueHologram(root, tracker);
  root.visible = false;

  return { root, beaconBlueMat, beaconRedMat, windowMat, hologram };
}

export function applyPoliceStationPose(
  rig: PoliceStationRig,
  state: TwinPoleBuildingState,
  env: EnvironmentUpdateState
): void {
  rig.root.visible = state.visible;
  if (!state.visible) return;
  rig.root.position.set(state.position.x, state.position.y + state.offsetY, state.position.z);
  rig.root.rotation.y = state.yaw;
  updateHologramOpacity(
    rig.hologram,
    state.hologramOpacity + env.nightFactor * 0.08,
    state.hologramPulse
  );
}

export interface AdjacentHouseRig {
  wrapper: THREE.Group;
  instance: ElementInstance;
  hologram: HologramStyleHandle;
}

export function buildAdjacentHouseRig(
  parentCtx: ElementContext,
  tracker: ElementResourceTracker
): AdjacentHouseRig {
  const houseSettings = {
    color: '#38bdf8',
    accentColor: '#0284c7',
  };
  const houseMetadata = {
    createdAt: new Date().toISOString(),
    source: 'TwinPoleOpeningElement',
  };
  const houseAnimation = {
    riseOnMount: false,
    ambientMotion: false,
    hasAnimation: false,
    durationSeconds: 1.6,
  };

  const houseManifest: ElementManifest = {
    id: `${parentCtx.id}-adjacent-lowpoly-house`,
    type: 'house',
    name: 'Twin-Pole Hologram House',
    region: 'north',
    neighborhood: 'north-castle',
    role: 'urban',
    variant: 'standard',
    footprint: { width: 15.4, depth: 11.8 },
    settings: houseSettings,
    metadata: houseMetadata,
    animation: houseAnimation,
    interaction: {
      selectable: false,
      isCameraDirector: false,
    },
    implementation: createLowPolyHouseElement,
  };

  const houseCtx: ElementContext = {
    id: houseManifest.id,
    type: houseManifest.type,
    name: houseManifest.name,
    variant: 'standard',
    placement: {
      slotId: 'north-castle-house-demo',
      region: 'north',
      neighborhood: 'north-castle',
      position: { x: -84, y: parentCtx.getGroundHeight(-84, -177), z: -177 },
      rotationY: 0,
      footprint: { width: 15.4, depth: 11.8 },
    },
    settings: houseSettings,
    metadata: houseMetadata,
    animation: houseAnimation,
    getGroundHeight: parentCtx.getGroundHeight,
    reportError: parentCtx.reportError,
  };

  const instance = createLowPolyHouseElement(houseManifest);
  const built = instance.build(houseCtx) as THREE.Object3D;

  const wrapper = new THREE.Group();
  wrapper.name = 'twin-pole-adjacent-house';
  wrapper.add(built);

  // Underground skirt beneath LowPolyHouse lot so emergence/submersion is solid from all angles
  const skirtMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(15.2, 2.6, 11.6)),
    tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#0284c7' }))
  );
  skirtMesh.position.set(0, -1.3, 0.8);
  wrapper.add(skirtMesh);

  // Convert full LowPolyHouseElement model into glowing translucent blue hologram!
  const hologram = convertToBlueHologram(wrapper, tracker);
  wrapper.visible = false;

  return { wrapper, instance, hologram };
}

export function applyAdjacentHousePose(
  rig: AdjacentHouseRig,
  state: TwinPoleBuildingState,
  env: EnvironmentUpdateState
): void {
  rig.wrapper.visible = state.visible;
  if (!state.visible) return;
  rig.wrapper.position.set(state.position.x, state.position.y + state.offsetY, state.position.z);
  rig.wrapper.rotation.y = state.yaw;
  rig.instance.evaluateAt?.(state.localAnimSeconds, env);
  updateHologramOpacity(
    rig.hologram,
    state.hologramOpacity + env.nightFactor * 0.08,
    state.hologramPulse
  );
}
