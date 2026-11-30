/**
 * src/elements/m777Howitzer/M777HowitzerElement.js
 * M777 155mm Howitzer Element Plugin for Twin-Bank World Engine
 * Preserves full 3D geometry, PBR canvas textures, hydraulic recoil physics,
 * muzzle flash, shockwaves, smoke/dust particles, debris, and Web Audio synthesis.
 */

import * as THREE from 'three';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

const tracker = new ElementResourceTracker();

let root = null;
let howitzerRoot = null;
let upperCarriage = null;
let elevatingGroup = null;
let recoilingGroup = null;
let leftWheel = null;
let rightWheel = null;
let muzzleLight = null;
let muzzleFlashGroup = null;

let particles = [];
let shockwaves = [];
let debris = [];

const textures = {};
let audioCtx = null;
let hasFiredOnce = false;
let lastNightFactor = 0;

const state = {
  elevation: 22 * (Math.PI / 180),
  traverse: 0,
  isFiring: false,
  recoilOffset: 0,
  recoilVelocity: 0,
  chassisPitch: 0,
  chassisPitchVel: 0,
  chassisRecoil: 0,
  chassisRecoilVel: 0,
  cameraShake: 0,
  flashIntensity: 0,
};

function trackGeo(geo) {
  return tracker.trackGeo(geo);
}

function trackMat(mat) {
  return tracker.trackMat(mat);
}

function trackTex(tex) {
  return tracker.trackTex(tex);
}

function initAudio() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return null;
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Synthesizes a massive, earth-shaking 155mm Howitzer firing sound
 */
function playArtillerySound() {
  const ctx = initAudio();
  if (!ctx) return;
  const now = ctx.currentTime;

  // 1. Sub-bass chest punch (Pressure wave)
  const subOsc = ctx.createOscillator();
  const subGain = ctx.createGain();
  subOsc.type = 'sine';
  subOsc.frequency.setValueAtTime(115, now);
  subOsc.frequency.exponentialRampToValueAtTime(22, now + 0.65);

  subGain.gain.setValueAtTime(1.4, now);
  subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);

  subOsc.connect(subGain);
  subGain.connect(ctx.destination);
  subOsc.start(now);
  subOsc.stop(now + 1.15);

  // 2. Crisp supersonic crack & propellant blast (Filtered White/Pink Noise)
  const bufferSize = Math.floor(ctx.sampleRate * 2.5);
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.45));
  }

  const noiseSource = ctx.createBufferSource();
  noiseSource.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3800, now);
  filter.frequency.exponentialRampToValueAtTime(140, now + 1.8);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(1.5, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.005, now + 2.4);

  noiseSource.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noiseSource.start(now);

  // 3. Metallic breech clank & hydraulic hiss (delayed slightly)
  const clankTimeout = setTimeout(() => {
    if (!audioCtx || tracker.isDisposed()) return;
    const t = audioCtx.currentTime;
    const clankOsc = audioCtx.createOscillator();
    const clankGain = ctx.createGain();
    clankOsc.type = 'triangle';
    clankOsc.frequency.setValueAtTime(420, t);
    clankOsc.frequency.exponentialRampToValueAtTime(95, t + 0.18);
    clankGain.gain.setValueAtTime(0.35, t);
    clankGain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    clankOsc.connect(clankGain);
    clankGain.connect(audioCtx.destination);
    clankOsc.start(t);
    clankOsc.stop(t + 0.22);
  }, 180);
  tracker.trackTimeout(clankTimeout);
}

/**
 * Generates High-Detail Procedural PBR Textures (Olive Drab Metal, Scratches, Tire Tread, Smoke)
 */
function createProceduralTextures() {
  if (typeof document === 'undefined') {
    textures.oliveMap = trackTex(new THREE.DataTexture(new Uint8Array([86, 93, 70, 255]), 1, 1, THREE.RGBAFormat));
    textures.oliveMap.needsUpdate = true;

    textures.roughnessMap = trackTex(new THREE.DataTexture(new Uint8Array([136, 136, 136, 255]), 1, 1, THREE.RGBAFormat));
    textures.roughnessMap.needsUpdate = true;

    textures.tireBump = trackTex(new THREE.DataTexture(new Uint8Array([38, 40, 42, 255]), 1, 1, THREE.RGBAFormat));
    textures.tireBump.needsUpdate = true;

    textures.smokeSprite = trackTex(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat));
    textures.smokeSprite.needsUpdate = true;
    return;
  }

  // 1. Military Olive Drab / CARC Green Weathered Metal Texture
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 512;
  metalCanvas.height = 512;
  const mCtx = metalCanvas.getContext('2d');

  mCtx.fillStyle = '#565d46';
  mCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = Math.random() * 14 + 2;
    mCtx.fillStyle =
      Math.random() > 0.5 ? 'rgba(35, 39, 28, 0.08)' : 'rgba(130, 128, 105, 0.07)';
    mCtx.beginPath();
    mCtx.arc(x, y, r, 0, Math.PI * 2);
    mCtx.fill();
  }

  mCtx.strokeStyle = 'rgba(175, 178, 162, 0.14)';
  mCtx.lineWidth = 1;
  for (let i = 0; i < 250; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    mCtx.beginPath();
    mCtx.moveTo(x, y);
    mCtx.lineTo(x + (Math.random() - 0.5) * 25, y + (Math.random() - 0.5) * 25);
    mCtx.stroke();
  }

  textures.oliveMap = trackTex(new THREE.CanvasTexture(metalCanvas));
  textures.oliveMap.wrapS = THREE.RepeatWrapping;
  textures.oliveMap.wrapT = THREE.RepeatWrapping;

  // Roughness map for realistic specular variation
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rCtx = roughCanvas.getContext('2d');
  rCtx.fillStyle = '#888888';
  rCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1000; i++) {
    const v = Math.floor(110 + Math.random() * 80);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(Math.random() * 256, Math.random() * 256, 6, 6);
  }
  textures.roughnessMap = trackTex(new THREE.CanvasTexture(roughCanvas));
  textures.roughnessMap.wrapS = THREE.RepeatWrapping;
  textures.roughnessMap.wrapT = THREE.RepeatWrapping;

  // 2. Heavy Off-Road Military Tire Tread Bump/Color Map
  const tireCanvas = document.createElement('canvas');
  tireCanvas.width = 512;
  tireCanvas.height = 512;
  const tCtx = tireCanvas.getContext('2d');
  tCtx.fillStyle = '#202224';
  tCtx.fillRect(0, 0, 512, 512);

  tCtx.fillStyle = '#383b3e';
  const rows = 16;
  const rowH = 512 / rows;
  for (let i = 0; i < rows; i++) {
    const y = i * rowH;
    tCtx.beginPath();
    tCtx.moveTo(20, y + 4);
    tCtx.lineTo(235, y + 14);
    tCtx.lineTo(235, y + rowH - 4);
    tCtx.lineTo(20, y + rowH - 12);
    tCtx.closePath();
    tCtx.fill();

    tCtx.beginPath();
    tCtx.moveTo(492, y + 12);
    tCtx.lineTo(277, y + 4);
    tCtx.lineTo(277, y + rowH - 12);
    tCtx.lineTo(492, y + rowH - 4);
    tCtx.closePath();
    tCtx.fill();
  }

  tCtx.fillStyle = 'rgba(135, 122, 102, 0.22)';
  for (let i = 0; i < 600; i++) {
    tCtx.fillRect(Math.random() * 512, Math.random() * 512, 4, 4);
  }
  textures.tireBump = trackTex(new THREE.CanvasTexture(tireCanvas));
  textures.tireBump.wrapS = THREE.RepeatWrapping;
  textures.tireBump.wrapT = THREE.RepeatWrapping;
  textures.tireBump.repeat.set(1, 2);

  // 3. Soft Smoke / Dust Particle Sprite Texture
  const smokeCanvas = document.createElement('canvas');
  smokeCanvas.width = 128;
  smokeCanvas.height = 128;
  const sCtx = smokeCanvas.getContext('2d');
  const grad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.4, 'rgba(235, 230, 220, 0.65)');
  grad.addColorStop(0.75, 'rgba(180, 175, 165, 0.2)');
  grad.addColorStop(1, 'rgba(150, 145, 135, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  textures.smokeSprite = trackTex(new THREE.CanvasTexture(smokeCanvas));
}

/**
 * Shared Materials Palette matching the Reference Image
 */
function getMaterials(ctx) {
  const accentHex = ctx?.settings?.accentColor || ctx?.settings?.color;
  const olivePrimaryMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.oliveMap,
      roughnessMap: textures.roughnessMap,
      color: accentHex ? new THREE.Color(accentHex) : 0x6b7356,
      roughness: 0.58,
      metalness: 0.42,
    })
  );

  return {
    olivePrimary: olivePrimaryMat,
    oliveDark: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.oliveMap,
        color: 0x454b37,
        roughness: 0.62,
        metalness: 0.48,
      })
    ),
    oliveLight: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.oliveMap,
        color: 0x7c8565,
        roughness: 0.52,
        metalness: 0.38,
      })
    ),
    gunmetal: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2a2d30,
        roughness: 0.35,
        metalness: 0.85,
      })
    ),
    chromePiston: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8dee6,
        roughness: 0.14,
        metalness: 0.96,
      })
    ),
    brass: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb59449,
        roughness: 0.3,
        metalness: 0.82,
      })
    ),
    rubberTire: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.tireBump,
        bumpMap: textures.tireBump,
        bumpScale: 0.045,
        color: 0x26282a,
        roughness: 0.85,
        metalness: 0.08,
      })
    ),
    opticGlass: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0a2538,
        emissive: 0x051824,
        roughness: 0.1,
        metalness: 0.9,
      })
    ),
    boreBlack: trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x050505,
      })
    ),
    flashMat: trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffdd77,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
  };
}

/**
 * Helper to create bolted plates, hydraulic cylinders, and mechanical brackets
 */
function createCylinderBetween(p1, p2, rTop, rBot, mat, radialSegments = 16) {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const geom = trackGeo(new THREE.CylinderGeometry(rTop, rBot, len, radialSegments));
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Updates Barrel Elevation & Upper Carriage Traverse Angles
 */
function updateArtilleryOrientation() {
  if (!upperCarriage || !elevatingGroup) return;
  upperCarriage.rotation.y = state.traverse;
  // Negative X rotation pitches the +Z barrel upward
  elevatingGroup.rotation.x = -state.elevation;
}

/**
 * Builds the Exact M777 155mm Howitzer Geometry based on the 5-view Reference Image
 * Coordinate System:
 * +Z = Forward (Direction of Barrel / Muzzle)
 * -Z = Rear (Spades / Breech)
 * +Y = Up (resting on local y = 0)
 * +X = Left side of gun (Right when viewed from front)
 */
function buildM777Howitzer(ctx) {
  const mats = getMaterials(ctx);
  howitzerRoot = new THREE.Group();
  root.add(howitzerRoot);

  // =========================================================================
  // 1. LOWER CARRIAGE, WHEELS, FORWARD STABILIZERS & REAR SPLIT TRAILS
  // =========================================================================
  const lowerCarriage = new THREE.Group();
  howitzerRoot.add(lowerCarriage);

  // Central Body / Titanium Saddle Base (Ground clearance ~0.42m)
  const centerBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.15, 0.38, 1.45)),
    mats.oliveDark
  );
  centerBase.position.set(0, 0.56, 0.15);
  centerBase.castShadow = true;
  centerBase.receiveShadow = true;
  lowerCarriage.add(centerBase);

  // Bottom Central Firing Jack / Baseplate (touches ground under center)
  const centerPad = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.42, 0.48, 0.12, 16)),
    mats.oliveDark
  );
  centerPad.position.set(0, 0.06, 0.1);
  centerPad.castShadow = true;
  lowerCarriage.add(centerPad);

  const centerJackColumn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.36, 16)),
    mats.gunmetal
  );
  centerJackColumn.position.set(0, 0.24, 0.1);
  lowerCarriage.add(centerJackColumn);

  // Main Turntable Ring (Azimuth Bearing)
  const turretRing = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.62, 0.66, 0.16, 32)),
    mats.gunmetal
  );
  turretRing.position.set(0, 0.82, 0.15);
  lowerCarriage.add(turretRing);

  // --- WHEELS & SUSPENSION ARMS (Front-Mid Position matching Reference) ---
  function createWheelAssembly(side) {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(side * 1.18, 0.54, 0.42);

    const tireGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.34, 36));
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, mats.rubberTire);
    tire.castShadow = true;
    tire.receiveShadow = true;
    wheelGroup.add(tire);

    const wallGeo = trackGeo(new THREE.TorusGeometry(0.43, 0.11, 14, 36));
    wallGeo.rotateY(Math.PI / 2);
    const wallOuter = new THREE.Mesh(wallGeo, mats.rubberTire);
    wallOuter.position.x = side * 0.11;
    wheelGroup.add(wallOuter);

    const rimGeo = trackGeo(new THREE.CylinderGeometry(0.30, 0.30, 0.36, 24));
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, mats.olivePrimary);
    wheelGroup.add(rim);

    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.41, 18));
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, mats.oliveDark);
    wheelGroup.add(hub);

    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const nut = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6)),
        mats.gunmetal
      );
      nut.rotation.z = Math.PI / 2;
      nut.position.set(side * 0.19, Math.sin(ang) * 0.21, Math.cos(ang) * 0.21);
      wheelGroup.add(nut);
    }

    const suspArm = createCylinderBetween(
      new THREE.Vector3(side * 0.55, 0.58, 0.32),
      new THREE.Vector3(side * 1.02, 0.54, 0.42),
      0.09,
      0.11,
      mats.oliveDark,
      12
    );
    lowerCarriage.add(suspArm);

    const suspPiston = createCylinderBetween(
      new THREE.Vector3(side * 0.58, 0.85, 0.35),
      new THREE.Vector3(side * 0.98, 0.62, 0.42),
      0.045,
      0.035,
      mats.chromePiston,
      12
    );
    lowerCarriage.add(suspPiston);

    lowerCarriage.add(wheelGroup);
    return wheelGroup;
  }

  leftWheel = createWheelAssembly(1);
  rightWheel = createWheelAssembly(-1);

  // --- FORWARD STABILIZER LEGS (2 Front Outriggers angled forward-outward) ---
  function createFrontOutrigger(side) {
    const group = new THREE.Group();
    const startPt = new THREE.Vector3(side * 0.52, 0.62, 0.82);
    const endPt = new THREE.Vector3(side * 1.68, 0.14, 2.05);

    const arm = createCylinderBetween(startPt, endPt, 0.11, 0.13, mats.olivePrimary, 4);
    arm.rotation.y += Math.PI / 4;
    group.add(arm);

    const hydCyl = createCylinderBetween(
      new THREE.Vector3(side * 0.55, 0.82, 0.85),
      new THREE.Vector3(side * 1.15, 0.46, 1.48),
      0.06,
      0.06,
      mats.oliveDark,
      12
    );
    group.add(hydCyl);

    const hydRod = createCylinderBetween(
      new THREE.Vector3(side * 1.15, 0.46, 1.48),
      new THREE.Vector3(side * 1.56, 0.24, 1.92),
      0.035,
      0.035,
      mats.chromePiston,
      12
    );
    group.add(hydRod);

    const padGroup = new THREE.Group();
    padGroup.position.copy(endPt);
    padGroup.position.y = 0.07;

    const basePlate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.46, 0.08, 0.52)),
      mats.oliveDark
    );
    basePlate.castShadow = true;
    basePlate.receiveShadow = true;
    padGroup.add(basePlate);

    const clevis = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.18, 0.28)),
      mats.olivePrimary
    );
    clevis.position.y = 0.11;
    padGroup.add(clevis);

    group.add(padGroup);
    lowerCarriage.add(group);
  }

  createFrontOutrigger(1);
  createFrontOutrigger(-1);

  // --- REAR SPLIT TRAILS & SPADES (2 Long Rear Legs splayed wide as in Top View) ---
  function createRearTrail(side) {
    const trailGroup = new THREE.Group();
    const hingePt = new THREE.Vector3(side * 0.48, 0.64, -0.45);
    const spadePt = new THREE.Vector3(side * 2.05, 0.16, -3.35);
    const midPt = new THREE.Vector3(side * 1.28, 0.40, -1.92);

    const upperTrail = createCylinderBetween(hingePt, midPt, 0.15, 0.17, mats.olivePrimary, 4);
    trailGroup.add(upperTrail);

    const lowerTrail = createCylinderBetween(midPt, spadePt, 0.12, 0.15, mats.olivePrimary, 4);
    trailGroup.add(lowerTrail);

    const bracket1 = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.26, 0.45)),
      mats.oliveDark
    );
    bracket1.position.copy(midPt);
    bracket1.lookAt(spadePt);
    trailGroup.add(bracket1);

    const sideSpadeMount = new THREE.Group();
    sideSpadeMount.position.set(side * 1.68, 0.34, -2.55);
    sideSpadeMount.rotation.y = side * -0.48;

    const spadeBlade = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.34, 0.72)),
      mats.oliveLight
    );
    spadeBlade.castShadow = true;
    sideSpadeMount.add(spadeBlade);

    const spadeRib = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.32, 0.12, 0.65)),
      mats.oliveDark
    );
    spadeRib.position.y = 0.12;
    sideSpadeMount.add(spadeRib);
    trailGroup.add(sideSpadeMount);

    const rearSpadeGroup = new THREE.Group();
    rearSpadeGroup.position.set(spadePt.x, 0.12, spadePt.z);
    rearSpadeGroup.rotation.y = side * -0.45;

    const mainSpadePlate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.58, 0.12, 0.62)),
      mats.oliveDark
    );
    mainSpadePlate.castShadow = true;
    rearSpadeGroup.add(mainSpadePlate);

    const anchorFin = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.54, 0.22, 0.08)),
      mats.gunmetal
    );
    anchorFin.position.set(0, -0.04, -0.22);
    rearSpadeGroup.add(anchorFin);

    const rearHook = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.26, 0.26, 0.38)),
      mats.olivePrimary
    );
    rearHook.position.set(0, 0.16, 0.05);
    rearSpadeGroup.add(rearHook);

    trailGroup.add(rearSpadeGroup);

    const trailDamper = createCylinderBetween(
      new THREE.Vector3(side * 0.45, 0.82, -0.48),
      new THREE.Vector3(side * 1.15, 0.50, -1.68),
      0.055,
      0.055,
      mats.oliveDark,
      12
    );
    trailGroup.add(trailDamper);

    lowerCarriage.add(trailGroup);
  }

  createRearTrail(1);
  createRearTrail(-1);

  // =========================================================================
  // 2. UPPER CARRIAGE (TRAVERSING CRADLE, OPTICS, CONTROL BOXES & TRUNNIONS)
  // =========================================================================
  upperCarriage = new THREE.Group();
  upperCarriage.position.set(0, 0.90, 0.15);
  howitzerRoot.add(upperCarriage);

  [-1, 1].forEach((side) => {
    const cheek = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.72, 1.15)),
      mats.olivePrimary
    );
    cheek.position.set(side * 0.46, 0.36, -0.05);
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    upperCarriage.add(cheek);

    const trunnionCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.28, 20)),
      mats.oliveDark
    );
    trunnionCap.rotation.z = Math.PI / 2;
    trunnionCap.position.set(side * 0.48, 0.58, 0.12);
    upperCarriage.add(trunnionCap);

    const eqCyl = createCylinderBetween(
      new THREE.Vector3(side * 0.56, 0.15, 0.48),
      new THREE.Vector3(side * 0.56, 0.65, 0.18),
      0.075,
      0.075,
      mats.oliveDark,
      16
    );
    upperCarriage.add(eqCyl);
  });

  // --- DIGITAL FIRE CONTROL SYSTEM (DFCS) BOXES & OPTICAL SIGHTS ---
  const leftDFCSBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.38, 0.44)),
    mats.olivePrimary
  );
  leftDFCSBox.position.set(0.76, 0.44, -0.25);
  leftDFCSBox.castShadow = true;
  upperCarriage.add(leftDFCSBox);

  const leftSightPost = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 0.48, 12)),
    mats.gunmetal
  );
  leftSightPost.position.set(0.78, 0.82, -0.15);
  upperCarriage.add(leftSightPost);

  const panoTelescope = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.07, 0.08, 0.26, 16)),
    mats.oliveDark
  );
  panoTelescope.position.set(0.78, 1.05, -0.15);
  upperCarriage.add(panoTelescope);

  const panoLens = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16)),
    mats.opticGlass
  );
  panoLens.rotation.x = Math.PI / 2;
  panoLens.position.set(0.78, 1.07, -0.02);
  upperCarriage.add(panoLens);

  const rightDFCSBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.40, 0.48)),
    mats.olivePrimary
  );
  rightDFCSBox.position.set(-0.78, 0.46, -0.22);
  rightDFCSBox.castShadow = true;
  upperCarriage.add(rightDFCSBox);

  const gpsMast = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.025, 0.035, 0.55, 10)),
    mats.gunmetal
  );
  gpsMast.position.set(-0.82, 0.88, -0.28);
  upperCarriage.add(gpsMast);

  const gpsDome = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 20)),
    mats.oliveLight
  );
  gpsDome.position.set(-0.82, 1.16, -0.28);
  upperCarriage.add(gpsDome);

  const whipAntenna = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.006, 0.012, 0.95, 8)),
    mats.gunmetal
  );
  whipAntenna.position.set(-0.92, 1.12, -0.38);
  upperCarriage.add(whipAntenna);

  [-1, 1].forEach((side) => {
    const wheelTorus = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.11, 0.016, 10, 24)),
      mats.gunmetal
    );
    wheelTorus.rotation.y = Math.PI / 2;
    wheelTorus.position.set(side * 0.68, 0.25, 0.15);
    upperCarriage.add(wheelTorus);
  });

  // =========================================================================
  // 3. ELEVATING CRADLE & MUZZLE VELOCITY RADAR (TOP-MOUNTED)
  // =========================================================================
  elevatingGroup = new THREE.Group();
  elevatingGroup.position.set(0, 0.58, 0.12);
  upperCarriage.add(elevatingGroup);

  const cradleBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.66, 0.36, 1.85)),
    mats.oliveDark
  );
  cradleBody.position.set(0, 0, 0.35);
  cradleBody.castShadow = true;
  elevatingGroup.add(cradleBody);

  [-1, 1].forEach((side) => {
    const outerTube = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 1.95, 18)),
      mats.olivePrimary
    );
    outerTube.rotation.x = Math.PI / 2;
    outerTube.position.set(side * 0.28, -0.14, 0.45);
    outerTube.castShadow = true;
    elevatingGroup.add(outerTube);

    const upperRecuperator = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 1.75, 18)),
      mats.olivePrimary
    );
    upperRecuperator.rotation.x = Math.PI / 2;
    upperRecuperator.position.set(side * 0.24, 0.22, 0.38);
    upperRecuperator.castShadow = true;
    elevatingGroup.add(upperRecuperator);
  });

  const mvrMount = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.24, 0.22)),
    mats.oliveDark
  );
  mvrMount.position.set(0, 0.34, 0.55);
  elevatingGroup.add(mvrMount);

  const mvrSensorHead = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.22, 0.16, 0.28)),
    mats.oliveLight
  );
  mvrSensorHead.position.set(0, 0.48, 0.58);
  mvrSensorHead.castShadow = true;
  elevatingGroup.add(mvrSensorHead);

  const mvrFrontFace = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.12, 0.02)),
    mats.gunmetal
  );
  mvrFrontFace.position.set(0, 0.48, 0.725);
  elevatingGroup.add(mvrFrontFace);

  // =========================================================================
  // 4. RECOILING ASSEMBLY (155MM 39-CALIBER BARREL, DOUBLE-BAFFLE MUZZLE BRAKE,
  //    BREECH MECHANISM & CHROME RECOIL PISTON RODS)
  // =========================================================================
  recoilingGroup = new THREE.Group();
  elevatingGroup.add(recoilingGroup);

  const breechChamber = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.195, 0.205, 1.35, 32)),
    mats.olivePrimary
  );
  breechChamber.rotation.x = Math.PI / 2;
  breechChamber.position.set(0, 0.04, 0.15);
  breechChamber.castShadow = true;
  recoilingGroup.add(breechChamber);

  const midBarrel1 = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.155, 0.19, 1.55, 32)),
    mats.olivePrimary
  );
  midBarrel1.rotation.x = Math.PI / 2;
  midBarrel1.position.set(0, 0.04, 1.58);
  midBarrel1.castShadow = true;
  recoilingGroup.add(midBarrel1);

  const barrelCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.172, 0.172, 0.18, 32)),
    mats.oliveDark
  );
  barrelCollar.rotation.x = Math.PI / 2;
  barrelCollar.position.set(0, 0.04, 2.35);
  recoilingGroup.add(barrelCollar);

  const forwardBarrel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.128, 0.152, 2.35, 32)),
    mats.olivePrimary
  );
  forwardBarrel.rotation.x = Math.PI / 2;
  forwardBarrel.position.set(0, 0.04, 3.52);
  forwardBarrel.castShadow = true;
  recoilingGroup.add(forwardBarrel);

  const boreOpening = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.082, 0.082, 0.8, 24)),
    mats.boreBlack
  );
  boreOpening.rotation.x = Math.PI / 2;
  boreOpening.position.set(0, 0.04, 4.95);
  recoilingGroup.add(boreOpening);

  const brakeGroup = new THREE.Group();
  brakeGroup.position.set(0, 0.04, 4.72);
  recoilingGroup.add(brakeGroup);

  const brakeCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.155, 0.145, 0.14, 24)),
    mats.oliveDark
  );
  brakeCollar.rotation.x = Math.PI / 2;
  brakeCollar.position.z = 0.05;
  brakeGroup.add(brakeCollar);

  const topBrakePlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.055, 0.68)),
    mats.olivePrimary
  );
  topBrakePlate.position.set(0, 0.135, 0.42);
  topBrakePlate.castShadow = true;
  brakeGroup.add(topBrakePlate);

  const botBrakePlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.055, 0.68)),
    mats.olivePrimary
  );
  botBrakePlate.position.set(0, -0.135, 0.42);
  botBrakePlate.castShadow = true;
  brakeGroup.add(botBrakePlate);

  [0.14, 0.42, 0.70].forEach((zPos, idx) => {
    const baffleWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.36, 0.31, 0.09)),
      idx === 2 ? mats.oliveLight : mats.olivePrimary
    );
    baffleWall.position.set(0, 0, zPos);
    baffleWall.castShadow = true;
    brakeGroup.add(baffleWall);

    const baffleRing = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.11, 20)),
      mats.gunmetal
    );
    baffleRing.rotation.x = Math.PI / 2;
    baffleRing.position.set(0, 0, zPos);
    brakeGroup.add(baffleRing);
  });

  [-1, 1].forEach((side) => {
    const lug = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.06, 0.08, 0.12)),
      mats.oliveDark
    );
    lug.position.set(side * 0.19, 0, 0.70);
    brakeGroup.add(lug);
  });

  const breechRing = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.48, 0.46, 0.42)),
    mats.oliveDark
  );
  breechRing.position.set(0, 0.04, -0.68);
  breechRing.castShadow = true;
  recoilingGroup.add(breechRing);

  const breechDoor = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.18, 24)),
    mats.gunmetal
  );
  breechDoor.rotation.x = Math.PI / 2;
  breechDoor.position.set(0, 0.04, -0.94);
  recoilingGroup.add(breechDoor);

  const breechLever = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.38, 0.08)),
    mats.oliveLight
  );
  breechLever.position.set(0.26, 0.12, -0.88);
  breechLever.rotation.z = -0.35;
  recoilingGroup.add(breechLever);

  [-1, 1].forEach((side) => {
    const lowerRod = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 1.65, 16)),
      mats.chromePiston
    );
    lowerRod.rotation.x = Math.PI / 2;
    lowerRod.position.set(side * 0.28, -0.14, 0.15);
    recoilingGroup.add(lowerRod);

    const upperRod = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 1.55, 16)),
      mats.chromePiston
    );
    upperRod.rotation.x = Math.PI / 2;
    upperRod.position.set(side * 0.24, 0.22, 0.10);
    recoilingGroup.add(upperRod);
  });

  // --- MUZZLE FLASH GROUP (Attached to Muzzle Tip) ---
  muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.position.set(0, 0.04, 5.52);
  muzzleFlashGroup.visible = false;
  recoilingGroup.add(muzzleFlashGroup);

  const fwdCone = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.55, 2.4, 16, 1, true)),
    mats.flashMat
  );
  fwdCone.rotation.x = Math.PI / 2;
  fwdCone.position.z = 1.1;
  muzzleFlashGroup.add(fwdCone);

  [-1, 1].forEach((side) => {
    const sideJet1 = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.36, 1.55, 14, 1, true)),
      mats.flashMat
    );
    sideJet1.rotation.z = -side * (Math.PI / 2.3);
    sideJet1.position.set(side * 0.72, 0, -0.25);
    muzzleFlashGroup.add(sideJet1);

    const sideJet2 = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.32, 1.35, 14, 1, true)),
      mats.flashMat
    );
    sideJet2.rotation.z = -side * (Math.PI / 2.3);
    sideJet2.position.set(side * 0.65, 0, -0.52);
    muzzleFlashGroup.add(sideJet2);
  });

  muzzleLight = new THREE.PointLight(0xff9922, 0, 28);
  muzzleLight.position.set(0, 0.1, 5.8);
  recoilingGroup.add(muzzleLight);

  updateArtilleryOrientation();
}

/**
 * Spawns Volumetric Smoke, Ground Blast Dust & Shockwave Rings on Firing
 */
function spawnFiringEffects() {
  if (!root || !muzzleFlashGroup || tracker.isDisposed()) return;
  root.updateMatrixWorld(true);

  const muzzleWorldPos = new THREE.Vector3();
  const muzzleDir = new THREE.Vector3(0, 0, 1);
  muzzleFlashGroup.getWorldPosition(muzzleWorldPos);
  muzzleFlashGroup.getWorldDirection(muzzleDir);

  const rightVec = new THREE.Vector3()
    .crossVectors(muzzleDir, new THREE.Vector3(0, 1, 0))
    .normalize();

  // 1. Expanding Supersonic Shockwave Ring at Muzzle
  const shockGeo = trackGeo(new THREE.RingGeometry(0.15, 0.45, 32));
  const shockMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffe8c2,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const shockMesh = new THREE.Mesh(shockGeo, shockMat);
  shockMesh.position.copy(muzzleWorldPos);
  shockMesh.lookAt(muzzleWorldPos.clone().add(muzzleDir));
  root.add(shockMesh);
  shockwaves.push({
    mesh: shockMesh,
    age: 0,
    maxAge: 0.45,
    growthRate: 18.0,
  });

  // 2. Dense Gunsmoke Puffs from Muzzle & Side Brake Vents
  for (let i = 0; i < 42; i++) {
    const pMat = trackMat(
      new THREE.SpriteMaterial({
        map: textures.smokeSprite,
        color: i < 12 ? 0xd8d2c5 : 0x8c8880,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    const sprite = new THREE.Sprite(pMat);
    sprite.position.copy(muzzleWorldPos);

    const vel = new THREE.Vector3();
    if (i < 16) {
      vel.copy(muzzleDir).multiplyScalar(8 + Math.random() * 14);
      vel.x += (Math.random() - 0.5) * 3.5;
      vel.y += (Math.random() - 0.5) * 3.5;
      vel.z += (Math.random() - 0.5) * 3.5;
    } else {
      const sideSign = i % 2 === 0 ? 1 : -1;
      vel.copy(rightVec).multiplyScalar(sideSign * (9 + Math.random() * 13));
      vel.addScaledVector(muzzleDir, -2.5 + Math.random() * 4);
      vel.y += (Math.random() - 0.3) * 3.2;
    }

    const startScale = 0.65 + Math.random() * 0.6;
    sprite.scale.set(startScale, startScale, 1);
    root.add(sprite);

    particles.push({
      sprite,
      vel,
      drag: 0.91,
      buoyancy: 0.65 + Math.random() * 0.5,
      growth: 2.2 + Math.random() * 1.8,
      age: 0,
      maxAge: 2.6 + Math.random() * 1.4,
      initialOpacity: 0.68,
    });
  }

  // 3. Massive Ground Dust Cloud kicked up under the Muzzle & Spades by Overpressure!
  const groundBlastOrigin = new THREE.Vector3(
    muzzleWorldPos.x,
    0.12,
    muzzleWorldPos.z * 0.85
  );
  for (let i = 0; i < 65; i++) {
    const dMat = trackMat(
      new THREE.SpriteMaterial({
        map: textures.smokeSprite,
        color: 0x9c8b70,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      })
    );
    const sprite = new THREE.Sprite(dMat);
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * 1.6;
    sprite.position.set(
      groundBlastOrigin.x + Math.cos(angle) * radius,
      0.15 + Math.random() * 0.3,
      groundBlastOrigin.z + Math.sin(angle) * radius
    );

    const radialSpeed = 4.5 + Math.random() * 9.5;
    const vel = new THREE.Vector3(
      Math.cos(angle) * radialSpeed,
      0.8 + Math.random() * 2.8,
      Math.sin(angle) * radialSpeed
    );

    const startScale = 0.9 + Math.random() * 0.8;
    sprite.scale.set(startScale, startScale, 1);
    root.add(sprite);

    particles.push({
      sprite,
      vel,
      drag: 0.93,
      buoyancy: 0.45 + Math.random() * 0.4,
      growth: 2.8 + Math.random() * 2.2,
      age: 0,
      maxAge: 3.4 + Math.random() * 1.6,
      initialOpacity: 0.55,
    });
  }

  // 4. Soil & Gravel Clods flying up around the Rear Spades & Wheels
  const spadeLocations = [
    new THREE.Vector3(2.05, 0.15, -3.35),
    new THREE.Vector3(-2.05, 0.15, -3.35),
    new THREE.Vector3(1.18, 0.1, 0.42),
    new THREE.Vector3(-1.18, 0.1, 0.42),
  ];

  const clodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4a4235, roughness: 0.9 })
  );

  spadeLocations.forEach((loc) => {
    for (let k = 0; k < 10; k++) {
      const clodGeo = trackGeo(
        new THREE.DodecahedronGeometry(0.03 + Math.random() * 0.045, 0)
      );
      const clod = new THREE.Mesh(clodGeo, clodMat);
      clod.position.copy(loc);
      clod.position.x += (Math.random() - 0.5) * 0.5;
      clod.position.z += (Math.random() - 0.5) * 0.5;
      clod.castShadow = true;
      root.add(clod);

      debris.push({
        mesh: clod,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3.5,
          2.5 + Math.random() * 3.5,
          -1.0 - Math.random() * 2.5
        ),
        rotVel: new THREE.Vector3(
          Math.random() * 10,
          Math.random() * 10,
          Math.random() * 10
        ),
        age: 0,
        maxAge: 1.5,
      });
    }
  });
}

function triggerFireSequence(withAudio = true) {
  if (tracker.isDisposed() || !muzzleFlashGroup || !muzzleLight) return;
  state.isFiring = true;

  if (withAudio) {
    playArtillerySound();
  }

  state.recoilVelocity = 16.5;
  state.chassisPitchVel = -1.65;
  state.chassisRecoilVel = -2.4;

  state.flashIntensity = 1.0;
  state.cameraShake = 0.42;
  muzzleFlashGroup.visible = true;
  muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
  muzzleLight.intensity = 18;

  spawnFiringEffects();

  const resetTimer = setTimeout(() => {
    state.isFiring = false;
  }, 2200);
  tracker.trackTimeout(resetTimer);
}

function clearTransientEffects() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    root?.remove(p.sprite);
    p.sprite.material?.dispose();
  }
  particles = [];

  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const s = shockwaves[i];
    root?.remove(s.mesh);
    s.mesh.geometry?.dispose();
    s.mesh.material?.dispose();
  }
  shockwaves = [];

  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    root?.remove(d.mesh);
    d.mesh.geometry?.dispose();
  }
  debris = [];
}

function stepPhysics(dt) {
  // 1. Barrel Hydraulic Recoil & Recuperator Return Spring-Damper Physics
  if (state.recoilOffset > 0 || state.recoilVelocity !== 0) {
    state.recoilOffset += state.recoilVelocity * dt;

    if (state.recoilOffset >= 0.86) {
      state.recoilOffset = 0.86;
      state.recoilVelocity = -1.65;
    } else if (state.recoilOffset > 0 && state.recoilVelocity < 0) {
      state.recoilVelocity = -Math.max(0.25, state.recoilOffset * 2.1);
    }

    if (state.recoilOffset <= 0 && state.recoilVelocity < 0) {
      state.recoilOffset = 0;
      state.recoilVelocity = 0;
    }

    if (recoilingGroup) {
      recoilingGroup.position.z = -state.recoilOffset;
    }
  }

  // 2. Chassis Pitch & Earth-Digging Recoil Physics
  if (
    Math.abs(state.chassisPitch) > 0.0001 ||
    Math.abs(state.chassisPitchVel) > 0.0001
  ) {
    const springK = 65.0;
    const damping = 9.5;
    const accel = -springK * state.chassisPitch - damping * state.chassisPitchVel;
    state.chassisPitchVel += accel * dt;
    state.chassisPitch += state.chassisPitchVel * dt;
  }

  if (
    Math.abs(state.chassisRecoil) > 0.0001 ||
    Math.abs(state.chassisRecoilVel) > 0.0001
  ) {
    const springK = 38.0;
    const damping = 8.5;
    const accel = -springK * state.chassisRecoil - damping * state.chassisRecoilVel;
    state.chassisRecoilVel += accel * dt;
    state.chassisRecoil += state.chassisRecoilVel * dt;
  }

  if (howitzerRoot) {
    howitzerRoot.rotation.x = state.chassisPitch;
    howitzerRoot.position.z = state.chassisRecoil;
    if (state.cameraShake > 0.02) {
      howitzerRoot.position.x = (Math.random() - 0.5) * state.cameraShake * 0.08;
      howitzerRoot.position.y = Math.abs(
        (Math.random() - 0.5) * state.cameraShake * 0.05
      );
    } else {
      howitzerRoot.position.x = 0;
      howitzerRoot.position.y = 0;
    }
  }

  if (leftWheel && rightWheel) {
    const wheelRot = state.chassisRecoil / 0.54;
    leftWheel.rotation.x = wheelRot;
    rightWheel.rotation.x = wheelRot;
  }

  // 3. Muzzle Flash Fadeout
  if (state.flashIntensity > 0) {
    state.flashIntensity -= dt * 14.0;
    if (state.flashIntensity <= 0) {
      state.flashIntensity = 0;
      if (muzzleFlashGroup) muzzleFlashGroup.visible = false;
      if (muzzleLight) muzzleLight.intensity = 0;
    } else {
      if (muzzleFlashGroup) {
        muzzleFlashGroup.scale.setScalar(0.8 + state.flashIntensity * 0.5);
      }
      if (muzzleLight) {
        muzzleLight.intensity = state.flashIntensity * 22;
      }
    }
  }

  if (state.cameraShake > 0) {
    state.cameraShake *= 0.86;
    if (state.cameraShake < 0.003) state.cameraShake = 0;
  }

  // 4. Update Smoke & Ground Dust Particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.age += dt;
    if (p.age >= p.maxAge) {
      root?.remove(p.sprite);
      p.sprite.material?.dispose();
      particles.splice(i, 1);
      continue;
    }

    p.vel.multiplyScalar(p.drag);
    p.vel.y += p.buoyancy * dt;
    p.sprite.position.addScaledVector(p.vel, dt);

    if (p.sprite.position.y < 0.15) {
      p.sprite.position.y = 0.15;
      p.vel.y *= -0.2;
    }

    const newScale = p.sprite.scale.x + p.growth * dt;
    p.sprite.scale.set(newScale, newScale, 1);

    const lifeRatio = p.age / p.maxAge;
    p.sprite.material.opacity =
      p.initialOpacity * Math.pow(1 - lifeRatio, 1.6);
  }

  // 5. Update Supersonic Shockwaves
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const s = shockwaves[i];
    s.age += dt;
    if (s.age >= s.maxAge) {
      root?.remove(s.mesh);
      s.mesh.geometry?.dispose();
      s.mesh.material?.dispose();
      shockwaves.splice(i, 1);
      continue;
    }
    const scale = 1 + s.age * s.growthRate;
    s.mesh.scale.set(scale, scale, 1);
    s.mesh.material.opacity = 0.75 * (1 - s.age / s.maxAge);
  }

  // 6. Update Flying Soil Clods / Debris
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.age += dt;
    if (d.age >= d.maxAge) {
      root?.remove(d.mesh);
      d.mesh.geometry?.dispose();
      debris.splice(i, 1);
      continue;
    }
    d.vel.y -= 9.81 * dt;
    d.mesh.position.addScaledVector(d.vel, dt);
    d.mesh.rotation.x += d.rotVel.x * dt;
    d.mesh.rotation.y += d.rotVel.y * dt;

    if (d.mesh.position.y < 0.03) {
      d.mesh.position.y = 0.03;
      d.vel.y *= -0.35;
      d.vel.x *= 0.6;
      d.vel.z *= 0.6;
    }
  }
}

export default {
  id: 'm777-howitzer-001',
  type: 'm777-howitzer',
  name: 'M777 155mm Howitzer',
  label: 'M777 155mm Howitzer',
  role: 'urban',
  region: 'north',
  neighborhood: 'north-castle',
  defaultFootprint: { width: 5.2, depth: 8.8 },
  animation: {
    hasAnimation: true,
    ambientMotion: false,
    visibilityPolicy: 'cull-when-offscreen',
    boundingRadius: 5.5,
  },

  build(ctx) {
    tracker.reset();
    clearTransientEffects();
    hasFiredOnce = false;
    lastNightFactor = 0;

    state.elevation =
      typeof ctx?.settings?.elevationDeg === 'number'
        ? ctx.settings.elevationDeg * (Math.PI / 180)
        : 22 * (Math.PI / 180);
    state.traverse =
      typeof ctx?.settings?.traverseDeg === 'number'
        ? ctx.settings.traverseDeg * (Math.PI / 180)
        : 0;
    state.isFiring = false;
    state.recoilOffset = 0;
    state.recoilVelocity = 0;
    state.chassisPitch = 0;
    state.chassisPitchVel = 0;
    state.chassisRecoil = 0;
    state.chassisRecoilVel = 0;
    state.cameraShake = 0;
    state.flashIntensity = 0;

    root = new THREE.Group();
    root.name = `element-${ctx?.id || 'm777-howitzer-001'}`;

    createProceduralTextures();
    buildM777Howitzer(ctx);
    enableCastReceiveShadows(root);

    return root;
  },

  update(deltaSeconds, elapsedSeconds, env) {
    if (tracker.isDisposed() || !root) return;
    const dt = Math.min(Math.max(deltaSeconds || 0, 0), 0.05);

    if (typeof env?.nightFactor === 'number') {
      lastNightFactor = env.nightFactor;
      if (muzzleLight && state.flashIntensity <= 0) {
        muzzleLight.intensity = env.nightFactor * 0.4;
      }
    }

    if (!hasFiredOnce && elapsedSeconds >= 0.35) {
      hasFiredOnce = true;
      triggerFireSequence(true);
    }

    if (dt > 0) {
      stepPhysics(dt);
    }
  },

  onInteract(action) {
    if (tracker.isDisposed()) return;
    if (typeof action === 'object' && action !== null) {
      if (typeof action.elevationDeg === 'number') {
        state.elevation = action.elevationDeg * (Math.PI / 180);
        updateArtilleryOrientation();
      }
      if (typeof action.traverseDeg === 'number') {
        state.traverse = action.traverseDeg * (Math.PI / 180);
        updateArtilleryOrientation();
      }
      if (action.type === 'fire' || action.action === 'fire' || action.fire) {
        hasFiredOnce = true;
        triggerFireSequence(true);
      }
      return;
    }

    if (!action || action === 'fire' || action === 'trigger') {
      hasFiredOnce = true;
      triggerFireSequence(true);
    }
  },

  dispose() {
    clearTransientEffects();
    howitzerRoot = null;
    upperCarriage = null;
    elevatingGroup = null;
    recoilingGroup = null;
    leftWheel = null;
    rightWheel = null;
    muzzleLight = null;
    muzzleFlashGroup = null;
    hasFiredOnce = false;
    lastNightFactor = 0;
    tracker.disposeAll();
    root?.clear();
    root = null;
  },
};ocity = -1.65; // Controlled hydraulic return
        } else if (state.recoilOffset > 0 && state.recoilVelocity < 0) {
            // Smooth deceleration near battery lock
            state.recoilVelocity = -Math.max(0.25, state.recoilOffset * 2.1);
        }

        if (state.recoilOffset <= 0 && state.recoilVelocity < 0) {
            state.recoilOffset = 0;
            state.recoilVelocity = 0;
        }

        if (recoilingGroup) {
            recoilingGroup.position.z = -state.recoilOffset;
        }
    }

    // 2. Chassis Pitch & Earth-Digging Recoil Physics
    if (Math.abs(state.chassisPitch) > 0.0001 || Math.abs(state.chassisPitchVel) > 0.0001) {
        const springK = 65.0;
        const damping = 9.5;
        const accel = -springK * state.chassisPitch - damping * state.chassisPitchVel;
        state.chassisPitchVel += accel * dt;
        state.chassisPitch += state.chassisPitchVel * dt;
    }

    if (Math.abs(state.chassisRecoil) > 0.0001 || Math.abs(state.chassisRecoilVel) > 0.0001) {
        const springK = 38.0;
        const damping = 8.5;
        const accel = -springK * state.chassisRecoil - damping * state.chassisRecoilVel;
        state.chassisRecoilVel += accel * dt;
        state.chassisRecoil += state.chassisRecoilVel * dt;
    }

    if (howitzerRoot) {
        howitzerRoot.rotation.x = state.chassisPitch;
        howitzerRoot.position.z = state.chassisRecoil;
        // High-frequency structural vibration during recoil
        if (state.cameraShake > 0.02) {
            howitzerRoot.position.x = (Math.random() - 0.5) * state.cameraShake * 0.08;
            howitzerRoot.position.y = Math.abs((Math.random() - 0.5) * state.cameraShake * 0.05);
        } else {
            howitzerRoot.position.x = 0;
            howitzerRoot.position.y = 0;
        }
    }

    // Spin wheels subtly with chassis recoil movement
    if (leftWheel && rightWheel) {
        const wheelRot = state.chassisRecoil / 0.54;
        leftWheel.rotation.x = wheelRot;
        rightWheel.rotation.x = wheelRot;
    }

    // 3. Muzzle Flash Fadeout
    if (state.flashIntensity > 0) {
        state.flashIntensity -= dt * 14.0;
        if (state.flashIntensity <= 0) {
            state.flashIntensity = 0;
            muzzleFlashGroup.visible = false;
            muzzleLight.intensity = 0;
        } else {
            muzzleFlashGroup.scale.setScalar(0.8 + state.flashIntensity * 0.5);
            muzzleLight.intensity = state.flashIntensity * 22;
        }
    }

    // 4. Camera Smooth Preset Interpolation & Blast Shake
    if (targetCamPos && targetLookAt) {
        camera.position.lerp(targetCamPos, 0.08);
        controls.target.lerp(targetLookAt, 0.08);
        if (camera.position.distanceTo(targetCamPos) < 0.05) {
            targetCamPos = null;
        }
    }

    if (state.cameraShake > 0) {
        camera.position.x += (Math.random() - 0.5) * state.cameraShake;
        camera.position.y += (Math.random() - 0.5) * state.cameraShake;
        camera.position.z += (Math.random() - 0.5) * state.cameraShake;
        state.cameraShake *= 0.86;
        if (state.cameraShake < 0.003) state.cameraShake = 0;
    }

    // 5. Update Smoke & Ground Dust Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.maxAge) {
            scene.remove(p.sprite);
            p.sprite.material.dispose();
            particles.splice(i, 1);
            continue;
        }

        p.vel.multiplyScalar(p.drag);
        p.vel.y += p.buoyancy * dt;
        p.sprite.position.addScaledVector(p.vel, dt);

        // Prevent dust from sinking below ground
        if (p.sprite.position.y < 0.15) {
            p.sprite.position.y = 0.15;
            p.vel.y *= -0.2;
        }

        const newScale = p.sprite.scale.x + p.growth * dt;
        p.sprite.scale.set(newScale, newScale, 1);

        const lifeRatio = p.age / p.maxAge;
        p.sprite.material.opacity = p.initialOpacity * Math.pow(1 - lifeRatio, 1.6);
    }

    // 6. Update Supersonic Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
        const s = shockwaves[i];
        s.age += dt;
        if (s.age >= s.maxAge) {
            scene.remove(s.mesh);
            s.mesh.geometry.dispose();
            s.mesh.material.dispose();
            shockwaves.splice(i, 1);
            continue;
        }
        const scale = 1 + s.age * s.growthRate;
        s.mesh.scale.set(scale, scale, 1);
        s.mesh.material.opacity = 0.75 * (1 - s.age / s.maxAge);
    }

    // 7. Update Flying Soil Clods / Debris
    for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.age += dt;
        if (d.age >= d.maxAge) {
            scene.remove(d.mesh);
            d.mesh.geometry.dispose();
            d.mesh.material.dispose();
            debris.splice(i, 1);
            continue;
        }
        d.vel.y -= 9.81 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.rotVel.x * dt;
        d.mesh.rotation.y += d.rotVel.y * dt;

        if (d.mesh.position.y < 0.03) {
            d.mesh.position.y = 0.03;
            d.vel.y *= -0.35;
            d.vel.x *= 0.6;
            d.vel.z *= 0.6;
        }
    }

    controls.update();
    renderer.render(scene, camera);
}

/**
 * Initialization on Window Load
 */
window.onload = function () {
    const container = document.getElementById('canvas-container');

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 150);
    camera.position.set(6.2, 3.4, 5.8);

    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.02; // Prevent camera going underground
    controls.minDistance = 2.5;
    controls.maxDistance = 22;
    controls.target.set(0, 1.1, 0.2);

    // Cancel automatic preset lerp if user manually drags camera
    controls.addEventListener('start', () => {
        targetCamPos = null;
    });

    createProceduralTextures();
    buildEnvironment();
    buildM777Howitzer();

    // Bind UI Sliders
    const elevSlider = document.getElementById('elev-slider');
    const elevVal = document.getElementById('elev-val');
    elevSlider.addEventListener('input', (e) => {
        const deg = parseFloat(e.target.value);
        elevVal.textContent = `${deg}°`;
        state.elevation = deg * (Math.PI / 180);
        updateArtilleryOrientation();
    });

    const travSlider = document.getElementById('trav-slider');
    const travVal = document.getElementById('trav-val');
    travSlider.addEventListener('input', (e) => {
        const deg = parseFloat(e.target.value);
        travVal.textContent = `${deg}°`;
        state.traverse = deg * (Math.PI / 180);
        updateArtilleryOrientation();
    });

    // Keyboard Shortcut (Spacebar to Fire)
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space') {
            e.preventDefault();
            fireHowitzer();
        }
    });

    // Window Resize Handler
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Hide Loader & Start Simulation
    setTimeout(() => {
        const loader = document.getElementById('loader');
        loader.style.opacity = '0';
        setTimeout(() => loader.remove(), 500);
    }, 300);

    animate();
};elocity < 0) {
            // Smooth deceleration near battery lock
            state.recoilVelocity = -Math.max(0.25, state.recoilOffset * 2.1);
        }

        if (state.recoilOffset <= 0 && state.recoilVelocity < 0) {
            state.recoilOffset = 0;
            state.recoilVelocity = 0;
        }

        if (recoilingGroup) {
            recoilingGroup.position.z = -state.recoilOffset;
        }
    }

    // 2. Chassis Pitch & Earth-Digging Recoil Physics
    if (Math.abs(state.chassisPitch) > 0.0001 || Math.abs(state.chassisPitchVel) > 0.0001) {
        const springK = 65.0;
        const damping = 9.5;
        const accel = -springK * state.chassisPitch - damping * state.chassisPitchVel;
        state.chassisPitchVel += accel * dt;
        state.chassisPitch += state.chassisPitchVel * dt;
    }

    if (Math.abs(state.chassisRecoil) > 0.0001 || Math.abs(state.chassisRecoilVel) > 0.0001) {
        const springK = 38.0;
        const damping = 8.5;
        const accel = -springK * state.chassisRecoil - damping * state.chassisRecoilVel;
        state.chassisRecoilVel += accel * dt;
        state.chassisRecoil += state.chassisRecoilVel * dt;
    }

    if (howitzerRoot) {
        howitzerRoot.rotation.x = state.chassisPitch;
        howitzerRoot.position.z = state.chassisRecoil;
        // High-frequency structural vibration during recoil
        if (state.cameraShake > 0.02) {
            howitzerRoot.position.x = (Math.random() - 0.5) * state.cameraShake * 0.08;
            howitzerRoot.position.y = Math.abs((Math.random() - 0.5) * state.cameraShake * 0.05);
        } else {
            howitzerRoot.position.x = 0;
            howitzerRoot.position.y = 0;
        }
    }

    // Spin wheels subtly with chassis recoil movement
    if (leftWheel && rightWheel) {
        const wheelRot = state.chassisRecoil / 0.54;
        leftWheel.rotation.x = wheelRot;
        rightWheel.rotation.x = wheelRot;
    }

    // 3. Muzzle Flash Fadeout
    if (state.flashIntensity > 0) {
        state.flashIntensity -= dt * 14.0;
        if (state.flashIntensity <= 0) {
            state.flashIntensity = 0;
            muzzleFlashGroup.visible = false;
            muzzleLight.intensity = 0;
        } else {
            muzzleFlashGroup.scale.setScalar(0.8 + state.flashIntensity * 0.5);
            muzzleLight.intensity = state.flashIntensity * 22;
        }
    }

    // 4. Camera Smooth Preset Interpolation & Blast Shake
    if (targetCamPos && targetLookAt) {
        camera.position.lerp(targetCamPos, 0.08);
        controls.target.lerp(targetLookAt, 0.08);
        if (camera.position.distanceTo(targetCamPos) < 0.05) {
            targetCamPos = null;
        }
    }

    if (state.cameraShake > 0) {
        camera.position.x += (Math.random() - 0.5) * state.cameraShake;
        camera.position.y += (Math.random() - 0.5) * state.cameraShake;
        camera.position.z += (Math.random() - 0.5) * state.cameraShake;
        state.cameraShake *= 0.86;
        if (state.cameraShake < 0.003) state.cameraShake = 0;
    }

    // 5. Update Smoke & Ground Dust Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.maxAge) {
            scene.remove(p.sprite);
            p.sprite.material.dispose();
            particles.splice(i, 1);
            continue;
        }

        p.vel.multiplyScalar(p.drag);
        p.vel.y += p.buoyancy * dt;
        p.sprite.position.addScaledVector(p.vel, dt);

        // Prevent dust from sinking below ground
        if (p.sprite.position.y < 0.15) {
            p.sprite.position.y = 0.15;
            p.vel.y *= -0.2;
        }

        const newScale = p.sprite.scale.x + p.growth * dt;
        p.sprite.scale.set(newScale, newScale, 1);

        const lifeRatio = p.age / p.maxAge;
        p.sprite.material.opacity = p.initialOpacity * Math.pow(1 - lifeRatio, 1.6);
    }

    // 6. Update Supersonic Shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
        const s = shockwaves[i];
        s.age += dt;
        if (s.age >= s.maxAge) {
            scene.remove(s.mesh);
            s.mesh.geometry.dispose();
            s.mesh.material.dispose();
            shockwaves.splice(i, 1);
            continue;
        }
        const scale = 1 + s.age * s.growthRate;
        s.mesh.scale.set(scale, scale, 1);
        s.mesh.material.opacity = 0.75 * (1 - s.age / s.maxAge);
    }

    // 7. Update Flying Soil Clods / Debris
    for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.age += dt;
        if (d.age >= d.maxAge) {
            scene.remove(d.mesh);
            d.mesh.geometry.dispose();
            d.mesh.material.dispose();
            debris.splice(i, 1);
            continue;
        }
        d.vel.y -= 9.81 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.rotVel.x * dt;
        d.mesh.rotation.y += d.rotVel.y * dt;

        if (d.mesh.position.y < 0.03) {
            d.mesh.position.y = 0.03;
            d.vel.y *= -0.35;
            d.vel.x *= 0.6;
            d.vel.z *= 0.6;
        }
    }

    controls.update();
    renderer.render(scene, camera);
}

/**
 * Initialization on Window Load
 */
window.onload = function () {
    const container = document.getElementById('canvas-container');

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 150);
    camera.position.set(6.2, 3.4, 5.8);

    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.02; // Prevent camera going underground
    controls.minDistance = 2.5;
    controls.maxDistance = 22;
    controls.target.set(0, 1.1, 0.2);

    // Cancel automatic preset lerp if user manually drags camera
    controls.addEventListener('start', () => {
        targetCamPos = null;
    });

    createProceduralTextures();
    buildEnvironment();
    buildM777Howitzer();

    // Bind UI Sliders
    const elevSlider = document.getElementById('elev-slider');
    const elevVal = document.getElementById('elev-val');
    elevSlider.addEventListener('input', (e) => {
        const deg = parseFloat(e.target.value);
        elevVal.textContent = `${deg}°`;
        state.elevation = deg * (Math.PI / 180);
        updateArtilleryOrientation();
    });

    const travSlider = document.getElementById('trav-slider');
    const travVal = document.getElementById('trav-val');
    travSlider.addEventListener('input', (e) => {
        const deg = parseFloat(e.target.value);
        travVal.textContent = `${deg}°`;
        state.traverse = deg * (Math.PI / 180);
        updateArtilleryOrientation();
    });

    // Keyboard Shortcut (Spacebar to Fire)
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space') {
            e.preventDefault();
            fireHowitzer();
        }
    });

    // Window Resize Handler
    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Hide Loader & Start Simulation
    setTimeout(() => {
        const loader = document.getElementById('loader');
        loader.style.opacity = '0';
        setTimeout(() => loader.remove(), 500);
    }, 300);

    animate();
};
</script>
</body>
</html>