/**
 * src/elements/destroyedHumvee/DestroyedHumveeElement.js
 * Destroyed Military Humvee (HMMWV) 3D Element Plugin for Twin-Bank World Engine
 * Preserves full 3D geometry, charred CARC PBR textures, fire/smoke/ember particle system,
 * flickering fire lights, and debris without altering design, accuracy, or quality.
 */

import * as THREE from 'three';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

const tracker = new ElementResourceTracker();

let root = null;
let humveeGroup = null;
let fireLights = [];
let fireParticles = [];
let smokeParticles = [];
let emberParticles = [];
let emberSystem = null;
let totalElapsed = 0;

function trackGeo(geo) {
  return tracker.trackGeo(geo);
}

function trackMat(mat) {
  return tracker.trackMat(mat);
}

function trackTex(tex) {
  return tracker.trackTex(tex);
}

// ==========================================
// 1. توليد الخامات الإجرائية عالية الدقة (PBR Procedural Textures)
// ==========================================
function createCharredCamoTextures() {
  if (typeof document === 'undefined') {
    const map = trackTex(
      new THREE.DataTexture(new Uint8Array([142, 127, 102, 255]), 1, 1, THREE.RGBAFormat)
    );
    map.needsUpdate = true;

    const roughnessMap = trackTex(
      new THREE.DataTexture(new Uint8Array([184, 184, 184, 255]), 1, 1, THREE.RGBAFormat)
    );
    roughnessMap.needsUpdate = true;

    const bumpMap = trackTex(
      new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat)
    );
    bumpMap.needsUpdate = true;

    return { map, roughnessMap, bumpMap };
  }

  const size = 1024;
  const diffCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  diffCanvas.width = roughCanvas.width = bumpCanvas.width = size;
  diffCanvas.height = roughCanvas.height = bumpCanvas.height = size;

  const dCtx = diffCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  // قاعدة الطلاء العسكري الصحراوي (CARC Tan)
  dCtx.fillStyle = '#8e7f66';
  dCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#b8b8b8'; // خشونة متوسطة للطلاء العسكري المطفي
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // حبيبات الطلاء العسكري الخشن (CARC Stipple)
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 115 + Math.floor(Math.random() * 26);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  // بقع تمويه عسكرية متعددة الطبقات
  const camoColors = ['#59503f', '#3d3930', '#756853', '#2e2b24'];
  for (let i = 0; i < 85; i++) {
    dCtx.fillStyle = camoColors[Math.floor(Math.random() * camoColors.length)];
    dCtx.beginPath();
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 35 + Math.random() * 115;
    dCtx.ellipse(
      x,
      y,
      r,
      r * (0.45 + Math.random() * 0.75),
      Math.random() * Math.PI,
      0,
      Math.PI * 2
    );
    dCtx.fill();
  }

  // بقع الصدأ الحراري وتقشر الطلاء الناتج عن الحريق
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 8 + Math.random() * 38;
    const rustGrad = dCtx.createRadialGradient(x, y, 1, x, y, rad);
    rustGrad.addColorStop(0, 'rgba(92, 42, 18, 0.85)');
    rustGrad.addColorStop(0.6, 'rgba(64, 30, 16, 0.45)');
    rustGrad.addColorStop(1, 'rgba(64, 30, 16, 0)');
    dCtx.fillStyle = rustGrad;
    dCtx.beginPath();
    dCtx.arc(x, y, rad, 0, Math.PI * 2);
    dCtx.fill();

    // زيادة الخشونة في مناطق الصدأ
    rCtx.fillStyle = 'rgba(245, 245, 245, 0.65)';
    rCtx.beginPath();
    rCtx.arc(x, y, rad * 0.8, 0, Math.PI * 2);
    rCtx.fill();
  }

  // آثار السخام الأسود الكثيف والاحتراق
  for (let i = 0; i < 360; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const radius = 12 + Math.random() * 80;
    const grad = dCtx.createRadialGradient(x, y, 2, x, y, radius);
    grad.addColorStop(0, 'rgba(12, 11, 10, 0.94)');
    grad.addColorStop(0.55, 'rgba(28, 24, 21, 0.6)');
    grad.addColorStop(1, 'rgba(12, 11, 10, 0)');
    dCtx.fillStyle = grad;
    dCtx.beginPath();
    dCtx.arc(x, y, radius, 0, Math.PI * 2);
    dCtx.fill();

    rCtx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    rCtx.beginPath();
    rCtx.arc(x, y, radius * 0.7, 0, Math.PI * 2);
    rCtx.fill();
  }

  // خدوش معدنية لامعة وثقوب شظايا مع حواف بارزة
  for (let i = 0; i < 240; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    if (Math.random() > 0.45) {
      // ثقب شظية
      const holeR = 2 + Math.random() * 5.5;
      dCtx.fillStyle = '#0d0d0e';
      dCtx.beginPath();
      dCtx.arc(x, y, holeR, 0, Math.PI * 2);
      dCtx.fill();

      dCtx.strokeStyle = '#a8b0b8';
      dCtx.lineWidth = 1.3;
      dCtx.stroke();

      // بروز معدني حول الثقب في خريطة الارتفاع
      bCtx.strokeStyle = '#ffffff';
      bCtx.lineWidth = 2.5;
      bCtx.beginPath();
      bCtx.arc(x, y, holeR + 1.5, 0, Math.PI * 2);
      bCtx.stroke();

      bCtx.fillStyle = '#101010';
      bCtx.beginPath();
      bCtx.arc(x, y, holeR, 0, Math.PI * 2);
      bCtx.fill();
    } else {
      // خدش معدني طويل
      const len = 12 + Math.random() * 45;
      const ang = Math.random() * Math.PI * 2;
      dCtx.strokeStyle = 'rgba(175, 182, 190, 0.75)';
      dCtx.lineWidth = 1 + Math.random() * 1.5;
      dCtx.beginPath();
      dCtx.moveTo(x, y);
      dCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      dCtx.stroke();

      // معدن مكشوف أقل خشونة
      rCtx.strokeStyle = '#404040';
      rCtx.lineWidth = 2;
      rCtx.beginPath();
      rCtx.moveTo(x, y);
      rCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      rCtx.stroke();
    }
  }

  const map = trackTex(new THREE.CanvasTexture(diffCanvas));
  const roughnessMap = trackTex(new THREE.CanvasTexture(roughCanvas));
  const bumpMap = trackTex(new THREE.CanvasTexture(bumpCanvas));
  [map, roughnessMap, bumpMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  });

  return { map, roughnessMap, bumpMap };
}

function createTireTreadTexture() {
  if (typeof document === 'undefined') {
    const tex = trackTex(
      new THREE.DataTexture(new Uint8Array([27, 28, 30, 255]), 1, 1, THREE.RGBAFormat)
    );
    tex.needsUpdate = true;
    return tex;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b1c1e';
  ctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = '#0d0e10';
  for (let y = 0; y < 512; y += 28) {
    // نقشة إطارات عسكرية خشنة Off-road
    ctx.fillRect(10, y, 210, 16);
    ctx.fillRect(280, y + 14, 210, 16);
  }
  const tex = trackTex(new THREE.CanvasTexture(canvas));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 6);
  return tex;
}

function createParticleTexture(isFire) {
  if (typeof document === 'undefined') {
    const tex = trackTex(
      new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat)
    );
    tex.needsUpdate = true;
    return tex;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (isFire) {
    // نسيج لهب عضوي ناعم متعدد الطبقات
    const grad = ctx.createRadialGradient(128, 138, 6, 128, 128, 120);
    grad.addColorStop(0, 'rgba(255, 255, 240, 0.95)');
    grad.addColorStop(0.2, 'rgba(255, 195, 75, 0.85)');
    grad.addColorStop(0.48, 'rgba(235, 85, 15, 0.52)');
    grad.addColorStop(0.75, 'rgba(140, 25, 5, 0.18)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  } else {
    // نسيج دخان سحابي ناعم وغير منتظم الحواف لزيادة الواقعية
    for (let i = 0; i < 14; i++) {
      const ox = 128 + (Math.random() - 0.5) * 58;
      const oy = 128 + (Math.random() - 0.5) * 58;
      const r = 55 + Math.random() * 48;
      const grad = ctx.createRadialGradient(ox, oy, 4, ox, oy, r);
      grad.addColorStop(0, 'rgba(42, 42, 46, 0.28)');
      grad.addColorStop(0.55, 'rgba(26, 26, 30, 0.14)');
      grad.addColorStop(1, 'rgba(15, 15, 18, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return trackTex(new THREE.CanvasTexture(canvas));
}

// ==========================================
// 2. بناء نموذج الهمفي العسكرية (HMMWV) عالي التفاصيل
// ==========================================
function buildHumvee(ctx) {
  humveeGroup = new THREE.Group();

  const camoTextures = createCharredCamoTextures();
  const tireTex = createTireTreadTexture();

  const tintColor = ctx?.settings?.color
    ? new THREE.Color(ctx.settings.color)
    : new THREE.Color(0xffffff);

  // المواد الفيزيائية المتقدمة (PBR Materials)
  const armorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: tintColor,
      map: camoTextures.map,
      roughnessMap: camoTextures.roughnessMap,
      bumpMap: camoTextures.bumpMap,
      bumpScale: 0.032,
      roughness: 0.85,
      metalness: 0.32,
    })
  );

  const charredMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161514,
      roughnessMap: camoTextures.roughnessMap,
      bumpMap: camoTextures.bumpMap,
      bumpScale: 0.045,
      roughness: 0.86,
      metalness: 0.58,
    })
  );

  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22252a,
      roughness: 0.42,
      metalness: 0.85,
    })
  );

  const rubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x141517,
      roughness: 0.92,
      metalness: 0.05,
    })
  );

  const glowingEmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x240700,
      emissive: 0xff4500,
      emissiveIntensity: 2.3,
      roughness: 0.75,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x7c9eb2,
      transparent: true,
      opacity: 0.32,
      roughness: 0.18,
      metalness: 0.15,
      side: THREE.DoubleSide,
    })
  );

  // ------------------------------------------
  // أ. الشاصي السفلي، الدفرنسات، ونظام التعليق (Chassis & Suspension)
  // ------------------------------------------
  const chassis = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.88, 0.26, 4.48)),
    charredMetalMat
  );
  chassis.position.set(0, 0.58, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  humveeGroup.add(chassis);

  // محاور العجلات والدفرنسات (Axles & Differentials)
  [1.55, -1.55].forEach((zPos, idx) => {
    const axle = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 2.16, 12)),
      darkSteelMat
    );
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, idx === 0 ? 0.48 : 0.46, zPos);
    humveeGroup.add(axle);

    const diff = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.16, 14, 14)),
      darkSteelMat
    );
    diff.position.set(0, idx === 0 ? 0.48 : 0.46, zPos);
    humveeGroup.add(diff);
  });

  // عتبات الصعود الجانبية الفولاذية (Rocker Armor / Side Steps)
  [-1.06, 1.06].forEach((xPos) => {
    const rocker = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.12, 0.14, 2.15)),
      darkSteelMat
    );
    rocker.position.set(xPos, 0.66, -0.15);
    rocker.castShadow = true;
    humveeGroup.add(rocker);
  });

  // ------------------------------------------
  // ب. العجلات الأربع الضخمة مع واقيات الطين (Military Wheels & Mudflaps)
  // ------------------------------------------
  const tireMatNormal = trackMat(
    new THREE.MeshStandardMaterial({
      map: tireTex,
      bumpMap: tireTex,
      bumpScale: 0.038,
      roughness: 0.88,
      color: 0x222325,
    })
  );

  const tireMatDamaged = trackMat(
    new THREE.MeshStandardMaterial({
      map: tireTex,
      bumpMap: tireTex,
      bumpScale: 0.038,
      roughness: 0.88,
      color: 0x101010,
    })
  );

  function createWheel(x, y, z, isDamaged = false) {
    const wheelGroup = new THREE.Group();

    const tireGeo = trackGeo(new THREE.CylinderGeometry(0.485, 0.485, 0.35, 32));
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(
      tireGeo,
      isDamaged ? tireMatDamaged : tireMatNormal
    );
    tire.castShadow = true;
    tire.receiveShadow = true;
    wheelGroup.add(tire);

    // حلقة Beadlock الخارجية للجنط العسكري
    const beadlockRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.24, 0.025, 10, 24)),
      darkSteelMat
    );
    beadlockRing.rotation.y = Math.PI / 2;
    beadlockRing.position.set(x > 0 ? 0.175 : -0.175, 0, 0);
    wheelGroup.add(beadlockRing);

    // الجنط العسكري الداخلي
    const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.36, 18));
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, armorMat);
    wheelGroup.add(rim);

    // محور العجلة المركزي (Central Hub)
    const hub = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.08, 0.09, 0.41, 14)),
      darkSteelMat
    );
    hub.rotation.z = Math.PI / 2;
    wheelGroup.add(hub);

    // مسامير الجنط
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2;
      const bolt = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.39, 6)),
        darkSteelMat
      );
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(0, Math.cos(angle) * 0.2, Math.sin(angle) * 0.2);
      wheelGroup.add(bolt);
    }

    wheelGroup.position.set(x, y, z);
    if (isDamaged) {
      wheelGroup.rotation.z = -0.11;
      wheelGroup.position.y -= 0.045;
    }
    return wheelGroup;
  }

  humveeGroup.add(createWheel(1.03, 0.48, 1.55, false)); // أمامي يسار
  humveeGroup.add(createWheel(-1.03, 0.48, 1.55, false)); // أمامي يمين
  humveeGroup.add(createWheel(1.03, 0.46, -1.55, true)); // خلفي يسار (متضرر)
  humveeGroup.add(createWheel(-1.03, 0.47, -1.55, false)); // خلفي يمين

  // واقيات الطين المطاطية خلف الإطارات (Mud Flaps)
  [1.02, -1.02].forEach((xPos) => {
    const rearFlap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.34, 0.28, 0.025)),
      rubberMat
    );
    rearFlap.position.set(xPos, 0.42, -1.96);
    rearFlap.rotation.x = 0.08;
    humveeGroup.add(rearFlap);
  });

  // ------------------------------------------
  // ج. غطاء المحرك، الشبك السباعي، والسنوركل العسكري
  // ------------------------------------------
  const hoodGroup = new THREE.Group();

  // الكبوت الرئيسي العريض المائل للأمام
  const hoodMain = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.06, 0.42, 1.46)),
    armorMat
  );
  hoodMain.position.set(0, 0.92, 1.48);
  hoodMain.rotation.x = 0.045;
  hoodMain.castShadow = true;
  hoodMain.receiveShadow = true;
  hoodGroup.add(hoodMain);

  // الرفارف الجانبية المطاطية المقوسة (Fender Flares)
  [-1.08, 1.08].forEach((xPos) => {
    const fender = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 0.24, 1.46)),
      rubberMat
    );
    fender.position.set(xPos, 0.87, 1.48);
    fender.castShadow = true;
    hoodGroup.add(fender);
  });

  // شبك التهوية العلوي على الكبوت (Hood Louver Grille)
  const topVent = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.96, 0.04, 0.56)),
    charredMetalMat
  );
  topVent.position.set(0, 1.14, 1.55);
  topVent.rotation.x = 0.045;
  hoodGroup.add(topVent);

  for (let i = -4; i <= 4; i++) {
    const slat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.9, 0.022, 0.026)),
      darkSteelMat
    );
    slat.position.set(0, 1.16, 1.55 + i * 0.056);
    slat.rotation.x = 0.045;
    hoodGroup.add(slat);
  }

  // الواجهة الأمامية: الشبك السباعي الشهير للهمفي (7-Slot Grille)
  const frontPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.06, 0.42, 0.08)),
    armorMat
  );
  frontPanel.position.set(0, 0.89, 2.21);
  hoodGroup.add(frontPanel);

  for (let i = -3; i <= 3; i++) {
    const slot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.075, 0.26, 0.1)),
      charredMetalMat
    );
    slot.position.set(i * 0.13, 0.89, 2.22);
    hoodGroup.add(slot);
  }

  // المصابيح الأمامية الدائرية الغائرة مع إشارات الانعطاف
  const headlightGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 22));
  headlightGeo.rotateX(Math.PI / 2);
  const lensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x383e42,
      roughness: 0.25,
      metalness: 0.75,
    })
  );
  const amberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b3a08,
      roughness: 0.35,
    })
  );

  [-0.68, 0.68].forEach((xPos) => {
    const bezel = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.115, 0.018, 8, 20)),
      darkSteelMat
    );
    bezel.position.set(xPos, 0.9, 2.25);
    hoodGroup.add(bezel);

    const light = new THREE.Mesh(headlightGeo, lensMat);
    light.position.set(xPos, 0.9, 2.22);
    hoodGroup.add(light);

    // إشارات الانعطاف الجانبية
    const blinker = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.09, 0.06, 0.04)),
      amberMat
    );
    blinker.position.set(xPos * 1.28, 0.91, 2.24);
    hoodGroup.add(blinker);
  });

  // الصدام الأمامي الفولاذي الثقيل + الونش + حلقات السحب (D-Rings)
  const frontBumper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.16, 0.18, 0.22)),
    darkSteelMat
  );
  frontBumper.position.set(0, 0.62, 2.28);
  frontBumper.castShadow = true;
  hoodGroup.add(frontBumper);

  const winch = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.38, 16)),
    charredMetalMat
  );
  winch.rotation.z = Math.PI / 2;
  winch.position.set(0, 0.66, 2.34);
  hoodGroup.add(winch);

  [-0.78, 0.78].forEach((xPos) => {
    // حلقات السحب على الصدام الأمامي
    const bumperRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.05, 0.014, 8, 16)),
      darkSteelMat
    );
    bumperRing.position.set(xPos, 0.64, 2.4);
    hoodGroup.add(bumperRing);

    // حلقات التثبيت على الكبوت
    const shackle = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.045, 0.012, 8, 16)),
      darkSteelMat
    );
    shackle.position.set(xPos, 1.13, 2.02);
    hoodGroup.add(shackle);
  });

  // أنبوب سحب الهواء المرتفع (Military Snorkel) على الجانب الأيمن
  const snorkelPipe = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.85, 14)),
    darkSteelMat
  );
  snorkelPipe.position.set(-1.07, 1.38, 0.78);
  snorkelPipe.rotation.x = -0.18;
  hoodGroup.add(snorkelPipe);

  const snorkelCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.065, 0.12, 16)),
    charredMetalMat
  );
  snorkelCap.position.set(-1.07, 1.8, 0.7);
  hoodGroup.add(snorkelCap);

  humveeGroup.add(hoodGroup);

  // ------------------------------------------
  // د. المقصورة المدرعة، الزجاج المنقسم، والمساحات
  // ------------------------------------------
  const cabinGroup = new THREE.Group();

  // أرضية المقصورة
  const cabinFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.06, 0.15, 2.95)),
    charredMetalMat
  );
  cabinFloor.position.set(0, 0.72, -0.72);
  cabinGroup.add(cabinFloor);

  // إطار الزجاج الأمامي المائل للخلف (Split Windshield)
  const windshieldFrame = new THREE.Group();
  windshieldFrame.position.set(0, 1.38, 0.72);
  windshieldFrame.rotation.x = -0.24;

  const wsTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.04, 0.09, 0.09)),
    armorMat
  );
  wsTop.position.set(0, 0.28, 0);
  windshieldFrame.add(wsTop);

  const wsBottom = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.04, 0.08, 0.09)),
    armorMat
  );
  wsBottom.position.set(0, -0.26, 0);
  windshieldFrame.add(wsBottom);

  // الأعمدة الجانبية والعمود الأوسط الفاصل للزجاج
  [-0.98, 0, 0.98].forEach((xPos) => {
    const pillar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.56, 0.09)),
      armorMat
    );
    pillar.position.set(xPos, 0, 0);
    windshieldFrame.add(pillar);
  });

  // مساحات الزجاج الأمامي (Windshield Wipers)
  [-0.48, 0.48].forEach((xPos) => {
    const wiper = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.38, 0.015, 0.02)),
      darkSteelMat
    );
    wiper.position.set(xPos, -0.18, 0.05);
    wiper.rotation.z = 0.22;
    windshieldFrame.add(wiper);
  });

  // زجاج مهشم جزئياً
  const leftGlass = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.88, 0.46)),
    glassMat
  );
  leftGlass.position.set(0.49, 0, 0);
  windshieldFrame.add(leftGlass);

  // زجاج أيمن محطم
  const brokenGlassGeo = trackGeo(new THREE.BufferGeometry());
  const vertices = new Float32Array([
    -0.92, -0.22, 0,
    -0.06, -0.22, 0,
    -0.92, 0.15, 0,
    -0.92, 0.15, 0,
    -0.06, -0.22, 0,
    -0.55, 0.02, 0,
  ]);
  brokenGlassGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  brokenGlassGeo.computeVertexNormals();
  const rightBrokenGlass = new THREE.Mesh(brokenGlassGeo, glassMat);
  windshieldFrame.add(rightBrokenGlass);

  cabinGroup.add(windshieldFrame);

  // السقف المدرع مع الحواف الممزقة والمنهارة في الخلف
  const frontRoof = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.06, 0.08, 1.55)),
    armorMat
  );
  frontRoof.position.set(0, 1.66, -0.12);
  frontRoof.castShadow = true;
  cabinGroup.add(frontRoof);

  const tornRoofLeft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.55, 0.07, 1.15)),
    charredMetalMat
  );
  tornRoofLeft.position.set(0.75, 1.56, -1.35);
  tornRoofLeft.rotation.set(0.18, 0.05, -0.15);
  cabinGroup.add(tornRoofLeft);

  const tornRoofRight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.48, 0.07, 0.95)),
    charredMetalMat
  );
  tornRoofRight.position.set(-0.78, 1.48, -1.3);
  tornRoofRight.rotation.set(0.28, -0.08, 0.25);
  cabinGroup.add(tornRoofRight);

  // الأعمدة الجانبية للمقصورة (B-Pillars & C-Pillars)
  [-0.99, 0.99].forEach((xPos) => {
    const bPillar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.09, 0.92, 0.14)),
      armorMat
    );
    bPillar.position.set(xPos, 1.2, -0.35);
    cabinGroup.add(bPillar);

    const cPillar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.85, 0.18)),
      charredMetalMat
    );
    cPillar.position.set(xPos, 1.15, -1.15);
    cPillar.rotation.x = 0.12;
    cabinGroup.add(cPillar);
  });

  // المقاعد الداخلية المحترقة، لوحة القيادة، وعجلة القيادة
  const dashboard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.92, 0.24, 0.34)),
    charredMetalMat
  );
  dashboard.position.set(0, 1.05, 0.62);
  cabinGroup.add(dashboard);

  [-0.52, 0.52].forEach((xPos) => {
    const seatBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.46, 0.14, 0.48)),
      charredMetalMat
    );
    seatBase.position.set(xPos, 0.86, 0.12);
    cabinGroup.add(seatBase);

    const seatBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.44, 0.58, 0.12)),
      charredMetalMat
    );
    seatBack.position.set(xPos, 1.16, -0.1);
    seatBack.rotation.x = -0.18;
    cabinGroup.add(seatBack);
  });

  const steeringWheel = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.16, 0.02, 8, 20)),
    darkSteelMat
  );
  steeringWheel.position.set(0.52, 1.18, 0.52);
  steeringWheel.rotation.x = -0.6;
  cabinGroup.add(steeringWheel);

  // ------------------------------------------
  // هـ. الأبواب المدرعة (أبواب مفتوحة ومخلوعة مع مسامير التدريع والمرايا)
  // ------------------------------------------
  function createArmoredDoor(isFront, isLeft, openAngle, damageTilt) {
    const doorPivot = new THREE.Group();
    const doorW = isFront ? 0.88 : 0.78;
    const sideSign = isLeft ? 1 : -1;

    // الجزء السفلي المدرع من الباب (X-Door Armor Panel)
    const lowerDoor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.09, 0.52, doorW)),
      armorMat
    );
    lowerDoor.position.set(0, 0.26, -doorW / 2);
    lowerDoor.castShadow = true;
    doorPivot.add(lowerDoor);

    // لوح التدريع الإضافي المبرشم على الباب (Up-Armored Applique)
    const armorPlate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.025, 0.38, doorW - 0.14)),
      armorMat
    );
    armorPlate.position.set(sideSign * 0.05, 0.26, -doorW / 2);
    doorPivot.add(armorPlate);

    // مقبض الباب العسكري
    const handle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.03, 0.05, 0.11)),
      darkSteelMat
    );
    handle.position.set(sideSign * 0.065, 0.42, -doorW + 0.14);
    doorPivot.add(handle);

    // إطار النافذة العلوي المدرع
    const winFrameTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.07, doorW)),
      armorMat
    );
    winFrameTop.position.set(0, 0.86, -doorW / 2);
    doorPivot.add(winFrameTop);

    const winFrameFront = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.36, 0.08)),
      armorMat
    );
    winFrameFront.position.set(0, 0.68, -0.04);
    doorPivot.add(winFrameFront);

    const winFrameBack = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.36, 0.08)),
      armorMat
    );
    winFrameBack.position.set(0, 0.68, -doorW + 0.04);
    doorPivot.add(winFrameBack);

    // مرآة جانبية للأبواب الأمامية
    if (isFront) {
      const mirrorArm = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 0.02, 0.02)),
        darkSteelMat
      );
      mirrorArm.position.set(sideSign * 0.09, 0.56, -0.1);
      doorPivot.add(mirrorArm);

      const mirrorHead = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.04, 0.16, 0.09)),
        charredMetalMat
      );
      mirrorHead.position.set(sideSign * 0.16, 0.61, -0.1);
      doorPivot.add(mirrorHead);
    }

    doorPivot.rotation.y = isLeft ? -openAngle : openAngle;
    doorPivot.rotation.z = damageTilt;
    return doorPivot;
  }

  const flDoor = createArmoredDoor(true, true, 0.85, 0.04);
  flDoor.position.set(1.02, 0.76, 0.62);
  cabinGroup.add(flDoor);

  const frDoor = createArmoredDoor(true, false, 0.95, -0.06);
  frDoor.position.set(-1.02, 0.76, 0.62);
  cabinGroup.add(frDoor);

  const rrDoor = createArmoredDoor(false, false, 0.12, -0.03);
  rrDoor.position.set(-1.02, 0.76, -0.35);
  cabinGroup.add(rrDoor);

  const rlDoor = createArmoredDoor(false, true, 0.42, 0.18);
  rlDoor.position.set(1.02, 0.74, -0.35);
  cabinGroup.add(rlDoor);

  humveeGroup.add(cabinGroup);

  // ------------------------------------------
  // و. الجزء الخلفي المائل (Slantback) المدمر والمحترق
  // ------------------------------------------
  const rearGroup = new THREE.Group();

  const rearSideLeft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.46, 1.05)),
    armorMat
  );
  rearSideLeft.position.set(0.98, 0.98, -1.68);
  rearGroup.add(rearSideLeft);

  const rearSideRight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.46, 1.05)),
    charredMetalMat
  );
  rearSideRight.position.set(-0.98, 0.96, -1.68);
  rearGroup.add(rearSideRight);

  // الباب الخلفي الممزق (Tailgate)
  const tailgateLeft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.55, 0.48, 0.08)),
    armorMat
  );
  tailgateLeft.position.set(0.72, 0.96, -2.2);
  rearGroup.add(tailgateLeft);

  const tailgateRight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.52, 0.45, 0.08)),
    charredMetalMat
  );
  tailgateRight.position.set(-0.74, 0.94, -2.18);
  tailgateRight.rotation.y = 0.12;
  rearGroup.add(tailgateRight);

  // الصدام الخلفي الفولاذي مع الأضواء الدائرية وحلقات السحب (Shackles)
  const rearBumper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.12, 0.18, 0.18)),
    darkSteelMat
  );
  rearBumper.position.set(0, 0.64, -2.24);
  rearGroup.add(rearBumper);

  const tailLightMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7a1212, roughness: 0.4 })
  );
  [-0.86, 0.86].forEach((xPos) => {
    const tLight = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16)),
      tailLightMat
    );
    tLight.rotation.x = Math.PI / 2;
    tLight.position.set(xPos, 0.86, -2.24);
    rearGroup.add(tLight);

    const rearRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.05, 0.014, 8, 16)),
      darkSteelMat
    );
    rearRing.position.set(xPos * 0.85, 0.64, -2.35);
    rearGroup.add(rearRing);
  });

  // حطام داخلي متفحم ومتوهج بالجمر داخل الصندوق الخلفي المنهار
  for (let i = 0; i < 32; i++) {
    const debrisW = 0.14 + Math.random() * 0.45;
    const debrisH = 0.05 + Math.random() * 0.24;
    const debrisD = 0.14 + Math.random() * 0.45;
    const isGlowing = Math.random() > 0.65;

    const debrisMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(debrisW, debrisH, debrisD)),
      isGlowing ? glowingEmberMat : charredMetalMat
    );
    debrisMesh.position.set(
      (Math.random() - 0.5) * 1.45,
      0.85 + Math.random() * 0.55,
      -1.15 - Math.random() * 0.95
    );
    debrisMesh.rotation.set(
      Math.random() * 2,
      Math.random() * 2,
      Math.random() * 2
    );
    rearGroup.add(debrisMesh);
  }

  humveeGroup.add(rearGroup);

  // ------------------------------------------
  // ز. البرج الدوار والرشاش الثقيل M2 Browning .50 Cal
  // ------------------------------------------
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0, 1.71, -0.15);

  // حلقة البرج المدرعة (Turret Ring)
  const turretRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.46, 0.045, 12, 32)),
    armorMat
  );
  turretRing.rotation.x = Math.PI / 2;
  turretGroup.add(turretRing);

  // درع الرامي المدرع (Gunner Shield)
  const shieldFront = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.05)),
    armorMat
  );
  shieldFront.position.set(0, 0.22, 0.42);
  shieldFront.rotation.x = -0.15;
  turretGroup.add(shieldFront);

  const shieldLeft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.32, 0.42)),
    armorMat
  );
  shieldLeft.position.set(0.3, 0.21, 0.22);
  shieldLeft.rotation.y = 0.25;
  turretGroup.add(shieldLeft);

  const shieldRight = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.32, 0.42)),
    armorMat
  );
  shieldRight.position.set(-0.3, 0.21, 0.22);
  shieldRight.rotation.y = -0.25;
  turretGroup.add(shieldRight);

  // جسم الرشاش الثقيل M2 Browning
  const gunReceiver = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.16, 0.68)),
    darkSteelMat
  );
  gunReceiver.position.set(0, 0.34, 0.32);
  turretGroup.add(gunReceiver);

  // غلاف التبريد المثقب (Barrel Shroud)
  const barrelShroud = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.32, 16)),
    charredMetalMat
  );
  barrelShroud.rotation.x = Math.PI / 2;
  barrelShroud.position.set(0, 0.35, 0.78);
  turretGroup.add(barrelShroud);

  // سبطانة الرشاش الطويلة (Heavy Barrel)
  const barrel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.72, 16)),
    darkSteelMat
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.35, 1.15);
  turretGroup.add(barrel);

  // صندوق الذخيرة الجانبي (Ammo Box)
  const ammoBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.22, 0.26)),
    armorMat
  );
  ammoBox.position.set(0.18, 0.31, 0.34);
  turretGroup.add(ammoBox);

  // توجيه البرج للأمام مع انحراف بسيط
  turretGroup.rotation.y = 0.08;
  humveeGroup.add(turretGroup);

  // ------------------------------------------
  // ح. حطام وشظايا متناثرة حول السيارة على الأرض
  // ------------------------------------------
  for (let i = 0; i < 65; i++) {
    const angle = Math.random() * Math.PI * 2;
    const distX = 1.15 + Math.random() * 0.75;
    const distZ = 2.15 + Math.random() * 0.85;

    const chunk = new THREE.Mesh(
      trackGeo(new THREE.DodecahedronGeometry(0.05 + Math.random() * 0.12, 0)),
      Math.random() > 0.4 ? charredMetalMat : armorMat
    );
    chunk.position.set(
      Math.cos(angle) * distX,
      0.05 + Math.random() * 0.08,
      Math.sin(angle) * distZ
    );
    chunk.scale.set(
      1 + Math.random(),
      0.4 + Math.random() * 0.5,
      1 + Math.random()
    );
    chunk.rotation.set(
      Math.random() * 3,
      Math.random() * 3,
      Math.random() * 3
    );
    chunk.castShadow = true;
    chunk.receiveShadow = true;
    humveeGroup.add(chunk);
  }

  root.add(humveeGroup);
}

// ==========================================
// 3. نظام محاكاة الحريق، الدخان، والشرر (Particle System)
// ==========================================
function resetFireParticle(sprite, emitter, randomHeight = false) {
  const r = Math.random() * emitter.spread;
  const theta = Math.random() * Math.PI * 2;
  sprite.position.set(
    emitter.pos.x + Math.cos(theta) * r,
    emitter.pos.y + (randomHeight ? Math.random() * 0.65 : 0),
    emitter.pos.z + Math.sin(theta) * r
  );
  const s = (0.42 + Math.random() * 0.48) * emitter.intensity;
  sprite.scale.set(s, s * 1.45, 1);
  sprite.material.color.setHex(0xfff2cc);
  sprite.material.opacity = 0.78 * emitter.intensity;
  sprite.material.rotation = Math.random() * Math.PI * 2;
}

function resetSmokeParticle(sprite, emitter, randomHeight = false) {
  const r = Math.random() * emitter.spread * 0.95;
  const theta = Math.random() * Math.PI * 2;
  const hOffset = randomHeight ? Math.random() * 3.6 : 0.25;
  sprite.position.set(
    emitter.pos.x + Math.cos(theta) * r + hOffset * 0.22,
    emitter.pos.y + hOffset,
    emitter.pos.z + Math.sin(theta) * r - hOffset * 0.18
  );
  const s = (0.65 + hOffset * 0.6) * emitter.intensity;
  sprite.scale.set(s, s, 1);
  sprite.material.rotation = Math.random() * Math.PI * 2;
}

function initFireAndSmoke() {
  const fireTex = createParticleTexture(true);
  const smokeTex = createParticleTexture(false);

  // نقاط انبعاث الحريق والدخان (الجزء الخلفي المنهار + المحرك الأمامي)
  const fireEmitters = [
    { pos: new THREE.Vector3(-0.25, 1.38, -1.45), spread: 0.65, intensity: 1.35 },
    { pos: new THREE.Vector3(0.15, 1.32, -1.65), spread: 0.55, intensity: 1.15 },
    { pos: new THREE.Vector3(-0.45, 1.25, -1.15), spread: 0.45, intensity: 1.0 },
    { pos: new THREE.Vector3(0.35, 1.16, 1.45), spread: 0.35, intensity: 0.7 },
  ];

  // إنشاء جزيئات اللهب (Fire Sprites) - أبطأ وأكثر نعومة وواقعية
  for (let i = 0; i < 125; i++) {
    const emitter = fireEmitters[i % fireEmitters.length];
    const mat = trackMat(
      new THREE.SpriteMaterial({
        map: fireTex,
        color: 0xffffff,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.75,
      })
    );
    const sprite = new THREE.Sprite(mat);
    resetFireParticle(sprite, emitter, true);
    root.add(sprite);
    fireParticles.push({
      sprite,
      emitter,
      age: Math.random() * 1.8,
      maxAge: 1.45 + Math.random() * 1.15,
      swayOffset: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.45,
    });
  }

  // إنشاء جزيئات الدخان الكثيف المتصاعد (Smoke Plume)
  for (let i = 0; i < 165; i++) {
    const emitter = fireEmitters[i % fireEmitters.length];
    const mat = trackMat(
      new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0x38383d,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    const sprite = new THREE.Sprite(mat);
    resetSmokeParticle(sprite, emitter, true);
    root.add(sprite);
    smokeParticles.push({
      sprite,
      emitter,
      age: Math.random() * 6.5,
      maxAge: 5.5 + Math.random() * 3.0,
      rotSpeed: (Math.random() - 0.5) * 0.35,
    });
  }

  // إنشاء جزيئات الشرر المتطاير (Glowing Embers)
  const emberGeo = trackGeo(new THREE.BufferGeometry());
  const emberCount = 80;
  const positions = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 1.5;
    positions[i * 3 + 1] = 1.2 + Math.random() * 2.5;
    positions[i * 3 + 2] = -1.4 + (Math.random() - 0.5) * 1.5;
    emberParticles.push({
      vx: (Math.random() - 0.5) * 0.6,
      vy: 0.8 + Math.random() * 1.5,
      vz: (Math.random() - 0.5) * 0.6,
      life: Math.random(),
    });
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const emberMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xff7711,
      size: 0.045,
      transparent: true,
      blending: THREE.AdditiveBlending,
    })
  );
  emberSystem = new THREE.Points(emberGeo, emberMat);
  emberSystem.name = 'embers';
  root.add(emberSystem);

  // أضواء ديناميكية متذبذبة تحاكي وهج النار على المعدن والأرض
  const rearFireLight = new THREE.PointLight(0xff5500, 4.5, 7.5);
  rearFireLight.position.set(-0.25, 1.75, -1.45);
  rearFireLight.castShadow = true;
  root.add(rearFireLight);
  fireLights.push({ light: rearFireLight, baseIntensity: 4.5, offset: 0 });

  const frontFireLight = new THREE.PointLight(0xff6611, 1.8, 4.5);
  frontFireLight.position.set(0.35, 1.45, 1.45);
  root.add(frontFireLight);
  fireLights.push({ light: frontFireLight, baseIntensity: 1.8, offset: 2.5 });
}

function updateParticles(dt, elapsed) {
  // تحديث جزيئات اللهب بحركة بطيئة وواقعية وتدرج حراري للألوان
  for (let i = 0; i < fireParticles.length; i++) {
    const p = fireParticles[i];
    p.age += dt;
    if (p.age >= p.maxAge) {
      p.age = 0;
      resetFireParticle(p.sprite, p.emitter);
    } else {
      const progress = p.age / p.maxAge;
      p.sprite.position.y += dt * (0.48 + (1 - progress) * 0.22);
      p.sprite.position.x +=
        Math.sin(elapsed * 2.2 + p.swayOffset) * dt * 0.14 + dt * 0.06;
      p.sprite.position.z +=
        Math.cos(elapsed * 1.9 + p.swayOffset) * dt * 0.12 - dt * 0.05;
      p.sprite.material.rotation += p.rotSpeed * dt;

      if (progress < 0.25) {
        p.sprite.material.color.setRGB(1.0, 0.92, 0.72);
      } else if (progress < 0.65) {
        const t = (progress - 0.25) / 0.4;
        p.sprite.material.color.setRGB(1.0, 0.92 - t * 0.48, 0.72 - t * 0.65);
      } else {
        const t = (progress - 0.65) / 0.35;
        p.sprite.material.color.setRGB(1.0 - t * 0.35, 0.44 - t * 0.32, 0.07);
      }

      const pulse = 1 + Math.sin(elapsed * 4.5 + p.swayOffset) * 0.08;
      const scale =
        (1 - progress * 0.58) * 0.78 * p.emitter.intensity * pulse;
      p.sprite.scale.set(scale, scale * 1.48, 1);

      const fadeIn = Math.min(progress * 5, 1);
      const fadeOut = Math.pow(1 - progress, 1.35);
      p.sprite.material.opacity = fadeIn * fadeOut * 0.78 * p.emitter.intensity;
    }
  }

  // تحديث جزيئات الدخان المتصاعد ببطء مع حركة رياح هادئة
  for (let i = 0; i < smokeParticles.length; i++) {
    const p = smokeParticles[i];
    p.age += dt;
    if (p.age >= p.maxAge) {
      p.age = 0;
      resetSmokeParticle(p.sprite, p.emitter);
    } else {
      const progress = p.age / p.maxAge;
      p.sprite.position.y += dt * (0.52 + progress * 0.18);
      p.sprite.position.x += dt * 0.22;
      p.sprite.position.z -= dt * 0.16;

      const growth = (0.75 + progress * 2.2) * p.emitter.intensity;
      p.sprite.scale.set(growth, growth, 1);
      p.sprite.material.rotation += p.rotSpeed * dt;

      if (progress < 0.22) {
        const glow = 1 - progress / 0.22;
        p.sprite.material.color.setRGB(
          0.22 + glow * 0.35,
          0.18 + glow * 0.12,
          0.18
        );
      } else {
        p.sprite.material.color.setRGB(0.2, 0.2, 0.22);
      }

      const fadeIn = Math.min(progress * 3.5, 1);
      const fadeOut = Math.pow(1 - progress, 1.2);
      p.sprite.material.opacity = fadeIn * fadeOut * 0.52 * p.emitter.intensity;
    }
  }

  // تحديث الشرر المتطاير ببطء وواقعية
  if (emberSystem) {
    const posAttr = emberSystem.geometry.attributes.position;
    for (let i = 0; i < emberParticles.length; i++) {
      const ep = emberParticles[i];
      ep.life += dt * 0.42;
      if (ep.life >= 1) {
        ep.life = 0;
        posAttr.setXYZ(
          i,
          -0.25 + (Math.random() - 0.5) * 1.1,
          1.35,
          -1.45 + (Math.random() - 0.5) * 1.1
        );
      } else {
        posAttr.setXYZ(
          i,
          posAttr.getX(i) + (ep.vx * 0.45 + 0.16) * dt,
          posAttr.getY(i) + ep.vy * 0.48 * dt,
          posAttr.getZ(i) + (ep.vz * 0.45 - 0.12) * dt
        );
      }
    }
    posAttr.needsUpdate = true;
  }

  // تذبذب هادئ وواقعي لإضاءة الحريق على هيكل السيارة
  for (let i = 0; i < fireLights.length; i++) {
    const fl = fireLights[i];
    const flicker =
      Math.sin(elapsed * 7.5 + fl.offset) * 0.32 +
      Math.cos(elapsed * 12.0 + fl.offset) * 0.22;
    fl.light.intensity = Math.max(0.8, fl.baseIntensity + flicker);
  }
}

export default {
  id: 'destroyed-humvee-001',
  type: 'destroyed-humvee',
  name: 'Destroyed Military Humvee',
  label: 'Destroyed Military Humvee',
  role: 'urban',
  region: 'north',
  neighborhood: 'north-castle',
  defaultFootprint: { width: 3.4, depth: 5.8 },
  animation: {
    hasAnimation: true,
    ambientMotion: true,
    visibilityPolicy: 'cull-when-offscreen',
    boundingRadius: 4.5,
  },

  build(ctx) {
    tracker.reset();
    fireLights = [];
    fireParticles = [];
    smokeParticles = [];
    emberParticles = [];
    emberSystem = null;
    humveeGroup = null;
    totalElapsed = 0;

    root = new THREE.Group();
    root.name = `element-${ctx?.id || 'destroyed-humvee-001'}`;

    buildHumvee(ctx);
    enableCastReceiveShadows(humveeGroup);
    initFireAndSmoke();

    return root;
  },

  update(deltaSeconds, elapsedSeconds) {
    if (tracker.isDisposed() || !root) return;
    const dt = Math.min(Math.max(deltaSeconds || 0, 0), 0.1);
    if (dt <= 0) return;

    totalElapsed =
      typeof elapsedSeconds === 'number' && elapsedSeconds > 0
        ? elapsedSeconds
        : totalElapsed + dt;

    updateParticles(dt, totalElapsed);
  },

  dispose() {
    fireLights = [];
    fireParticles = [];
    smokeParticles = [];
    emberParticles = [];
    emberSystem = null;
    humveeGroup = null;
    totalElapsed = 0;
    tracker.disposeAll();
    root?.clear();
    root = null;
  },
};e('position', new THREE.BufferAttribute(positions, 3));
            const emberMat = new THREE.PointsMaterial({
                color: 0xff7711,
                size: 0.045,
                transparent: true,
                blending: THREE.AdditiveBlending
            });
            const emberSystem = new THREE.Points(emberGeo, emberMat);
            emberSystem.name = 'embers';
            scene.add(emberSystem);

            // أضواء ديناميكية متذبذبة تحاكي وهج النار على المعدن والأرض
            const rearFireLight = new THREE.PointLight(0xff5500, 4.5, 7.5);
            rearFireLight.position.set(-0.25, 1.75, -1.45);
            rearFireLight.castShadow = true;
            scene.add(rearFireLight);
            fireLights.push({ light: rearFireLight, baseIntensity: 4.5, offset: 0 });

            const frontFireLight = new THREE.PointLight(0xff6611, 1.8, 4.5);
            frontFireLight.position.set(0.35, 1.45, 1.45);
            scene.add(frontFireLight);
            fireLights.push({ light: frontFireLight, baseIntensity: 1.8, offset: 2.5 });
        }

        function resetFireParticle(sprite, emitter, randomHeight = false) {
            const r = Math.random() * emitter.spread;
            const theta = Math.random() * Math.PI * 2;
            sprite.position.set(
                emitter.pos.x + Math.cos(theta) * r,
                emitter.pos.y + (randomHeight ? Math.random() * 0.65 : 0),
                emitter.pos.z + Math.sin(theta) * r
            );
            const s = (0.42 + Math.random() * 0.48) * emitter.intensity;
            sprite.scale.set(s, s * 1.45, 1);
            sprite.material.color.setHex(0xfff2cc);
            sprite.material.opacity = 0.78 * emitter.intensity;
            sprite.material.rotation = Math.random() * Math.PI * 2;
        }

        function resetSmokeParticle(sprite, emitter, randomHeight = false) {
            const r = Math.random() * emitter.spread * 0.95;
            const theta = Math.random() * Math.PI * 2;
            const hOffset = randomHeight ? Math.random() * 3.6 : 0.25;
            sprite.position.set(
                emitter.pos.x + Math.cos(theta) * r + hOffset * 0.22,
                emitter.pos.y + hOffset,
                emitter.pos.z + Math.sin(theta) * r - hOffset * 0.18
            );
            const s = (0.65 + hOffset * 0.6) * emitter.intensity;
            sprite.scale.set(s, s, 1);
            sprite.material.rotation = Math.random() * Math.PI * 2;
        }

        function updateParticles(dt) {
            const elapsed = clock.getElapsedTime();

            // تحديث جزيئات اللهب بحركة بطيئة وواقعية وتدرج حراري للألوان
            fireParticles.forEach(p => {
                p.age += dt;
                if (p.age >= p.maxAge) {
                    p.age = 0;
                    resetFireParticle(p.sprite, p.emitter);
                } else {
                    const progress = p.age / p.maxAge;
                    // سرعة صعود أبطأ وأكثر نعومة
                    p.sprite.position.y += dt * (0.48 + (1 - progress) * 0.22);
                    p.sprite.position.x += Math.sin(elapsed * 2.2 + p.swayOffset) * dt * 0.14 + dt * 0.06;
                    p.sprite.position.z += Math.cos(elapsed * 1.9 + p.swayOffset) * dt * 0.12 - dt * 0.05;
                    p.sprite.material.rotation += p.rotSpeed * dt;

                    // تدرج لوني واقعي للنار: أبيض مصفر في الأسفل -> برتقالي -> أحمر داكن في القمة
                    if (progress < 0.25) {
                        p.sprite.material.color.setRGB(1.0, 0.92, 0.72);
                    } else if (progress < 0.65) {
                        const t = (progress - 0.25) / 0.4;
                        p.sprite.material.color.setRGB(1.0, 0.92 - t * 0.48, 0.72 - t * 0.65);
                    } else {
                        const t = (progress - 0.65) / 0.35;
                        p.sprite.material.color.setRGB(1.0 - t * 0.35, 0.44 - t * 0.32, 0.07);
                    }

                    const pulse = 1 + Math.sin(elapsed * 4.5 + p.swayOffset) * 0.08;
                    const scale = (1 - progress * 0.58) * 0.78 * p.emitter.intensity * pulse;
                    p.sprite.scale.set(scale, scale * 1.48, 1);

                    const fadeIn = Math.min(progress * 5, 1);
                    const fadeOut = Math.pow(1 - progress, 1.35);
                    p.sprite.material.opacity = fadeIn * fadeOut * 0.78 * p.emitter.intensity;
                }
            });

            // تحديث جزيئات الدخان المتصاعد ببطء مع حركة رياح هادئة
            smokeParticles.forEach(p => {
                p.age += dt;
                if (p.age >= p.maxAge) {
                    p.age = 0;
                    resetSmokeParticle(p.sprite, p.emitter);
                } else {
                    const progress = p.age / p.maxAge;
                    p.sprite.position.y += dt * (0.52 + progress * 0.18);
                    p.sprite.position.x += dt * 0.22;
                    p.sprite.position.z -= dt * 0.16;

                    const growth = (0.75 + progress * 2.2) * p.emitter.intensity;
                    p.sprite.scale.set(growth, growth, 1);
                    p.sprite.material.rotation += p.rotSpeed * dt;

                    // تلوين الدخان القريب من النار بوهج برتقالي خافت ثم تحوله لرمادي داكن
                    if (progress < 0.22) {
                        const glow = 1 - (progress / 0.22);
                        p.sprite.material.color.setRGB(0.22 + glow * 0.35, 0.18 + glow * 0.12, 0.18);
                    } else {
                        p.sprite.material.color.setRGB(0.20, 0.20, 0.22);
                    }

                    const fadeIn = Math.min(progress * 3.5, 1);
                    const fadeOut = Math.pow(1 - progress, 1.2);
                    p.sprite.material.opacity = fadeIn * fadeOut * 0.52 * p.emitter.intensity;
                }
            });

            // تحديث الشرر المتطاير ببطء وواقعية
            const embers = scene.getObjectByName('embers');
            if (embers) {
                const posAttr = embers.geometry.attributes.position;
                for (let i = 0; i < emberParticles.length; i++) {
                    const ep = emberParticles[i];
                    ep.life += dt * 0.42;
                    if (ep.life >= 1) {
                        ep.life = 0;
                        posAttr.setXYZ(
                            i,
                            -0.25 + (Math.random() - 0.5) * 1.1,
                            1.35,
                            -1.45 + (Math.random() - 0.5) * 1.1
                        );
                    } else {
                        posAttr.setXYZ(
                            i,
                            posAttr.getX(i) + (ep.vx * 0.45 + 0.16) * dt,
                            posAttr.getY(i) + (ep.vy * 0.48) * dt,
                            posAttr.getZ(i) + (ep.vz * 0.45 - 0.12) * dt
                        );
                    }
                }
                posAttr.needsUpdate = true;
            }

            // تذبذب هادئ وواقعي لإضاءة الحريق على هيكل السيارة
            fireLights.forEach(fl => {
                const flicker = Math.sin(elapsed * 7.5 + fl.offset) * 0.32 + Math.cos(elapsed * 12.0 + fl.offset) * 0.22;
                fl.light.intensity = Math.max(0.8, fl.baseIntensity + flicker);
            });
        }

        // ==========================================
        // 4. تهيئة المشهد، الإضاءة، والكاميرا
        // ==========================================
        function init() {
            const container = document.getElementById('canvas-container');

            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x16181d);
            scene.fog = new THREE.FogExp2(0x16181d, 0.042);

            camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100);
            camera.position.copy(targetCamPos);

            renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
            renderer.setSize(window.innerWidth, window.innerHeight);
            renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.15;
            container.appendChild(renderer.domElement);

            // أدوات التحكم التفاعلية (OrbitControls)
            controls = new THREE.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.dampingFactor = 0.06;
            controls.maxPolarAngle = Math.PI / 2 - 0.02; // منع الكاميرا من النزول تحت الأرض
            controls.minDistance = 2.6;
            controls.maxDistance = 14;
            controls.target.copy(targetLookAt);

            controls.addEventListener('start', () => {
                isTransitioning = false;
            });

            // إضاءة الاستوديو الدرامية المطابقة للصورة المرجعية
            const hemiLight = new THREE.HemisphereLight(0x8899aa, 0x22201e, 0.85);
            scene.add(hemiLight);

            const dirLight = new THREE.DirectionalLight(0xdce6f2, 1.45);
            dirLight.position.set(5, 9, 6);
            dirLight.castShadow = true;
            dirLight.shadow.mapSize.width = 2048;
            dirLight.shadow.mapSize.height = 2048;
            dirLight.shadow.camera.near = 1;
            dirLight.shadow.camera.far = 25;
            const d = 4.5;
            dirLight.shadow.camera.left = -d;
            dirLight.shadow.camera.right = d;
            dirLight.shadow.camera.top = d;
            dirLight.shadow.camera.bottom = -d;
            dirLight.shadow.bias = -0.0005;
            scene.add(dirLight);

            // إضاءة خلفية لإبراز حواف الدخان والهيكل (Rim Light)
            const rimLight = new THREE.DirectionalLight(0x667788, 0.75);
            rimLight.position.set(-5, 4, -6);
            scene.add(rimLight);

            // أرضية الأسفلت المحترقة
            const groundGeo = new THREE.PlaneGeometry(35, 35);
            const groundMat = new THREE.MeshStandardMaterial({
                map: createGroundTexture(),
                roughness: 0.9,
                metalness: 0.1
            });
            const ground = new THREE.Mesh(groundGeo, groundMat);
            ground.rotation.x = -Math.PI / 2;
            ground.receiveShadow = true;
            scene.add(ground);

            // بناء الهامر وتفعيل الحريق
            buildHumvee();
            initFireAndSmoke();

            window.addEventListener('resize', onWindowResize);
        }

        // ==========================================
        // 5. التبديل السلس بين زوايا الصورة المرجعية
        // ==========================================
        function setCameraView(view, btnElement) {
            document.querySelectorAll('.cam-btn').forEach(b => b.classList.remove('active'));
            if (btnElement) btnElement.classList.add('active');

            isTransitioning = true;
            targetLookAt.set(0, 0.95, 0);

            switch (view) {
                case 'top': // السطح
                    targetCamPos.set(0.01, 7.2, 0.01);
                    targetLookAt.set(0, 0.8, 0);
                    break;
                case 'right': // اليمين
                    targetCamPos.set(-6.4, 1.35, 0);
                    break;
                case 'left': // اليسار
                    targetCamPos.set(6.4, 1.35, 0);
                    break;
                case 'front': // الوسط (أمام)
                    targetCamPos.set(0, 1.35, 6.2);
                    break;
                case 'back': // الخلف
                    targetCamPos.set(0, 1.45, -6.2);
                    break;
                default: // حر
                    targetCamPos.set(5.2, 2.8, 5.5);
                    break;
            }
        }

        function onWindowResize() {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }

        // ==========================================
        // 6. حلقة التحريك الرئيسية (Animation Loop)
        // ==========================================
        function animate() {
            requestAnimationFrame(animate);

            const dt = Math.min(clock.getDelta(), 0.1);

            if (isTransitioning) {
                camera.position.lerp(targetCamPos, 0.06);
                controls.target.lerp(targetLookAt, 0.06);
                if (camera.position.distanceTo(targetCamPos) < 0.03) {
                    isTransitioning = false;
                }
            }

            updateParticles(dt);
            controls.update();
            renderer.render(scene, camera);
        }

        window.onload = function () {
            init();
            animate();
        };e = 14;
            controls.target.copy(targetLookAt);

            controls.addEventListener('start', () => {
                isTransitioning = false;
            });

            // إضاءة الاستوديو الدرامية المطابقة للصورة المرجعية
            const hemiLight = new THREE.HemisphereLight(0x8899aa, 0x22201e, 0.85);
            scene.add(hemiLight);

            const dirLight = new THREE.DirectionalLight(0xdce6f2, 1.45);
            dirLight.position.set(5, 9, 6);
            dirLight.castShadow = true;
            dirLight.shadow.mapSize.width = 2048;
            dirLight.shadow.mapSize.height = 2048;
            dirLight.shadow.camera.near = 1;
            dirLight.shadow.camera.far = 25;
            const d = 4.5;
            dirLight.shadow.camera.left = -d;
            dirLight.shadow.camera.right = d;
            dirLight.shadow.camera.top = d;
            dirLight.shadow.camera.bottom = -d;
            dirLight.shadow.bias = -0.0005;
            scene.add(dirLight);

            // إضاءة خلفية لإبراز حواف الدخان والهيكل (Rim Light)
            const rimLight = new THREE.DirectionalLight(0x667788, 0.75);
            rimLight.position.set(-5, 4, -6);
            scene.add(rimLight);

            // أرضية الأسفلت المحترقة
            const groundGeo = new THREE.PlaneGeometry(35, 35);
            const groundMat = new THREE.MeshStandardMaterial({
                map: createGroundTexture(),
                roughness: 0.9,
                metalness: 0.1
            });
            const ground = new THREE.Mesh(groundGeo, groundMat);
            ground.rotation.x = -Math.PI / 2;
            ground.receiveShadow = true;
            scene.add(ground);

            // بناء الهامر وتفعيل الحريق
            buildHumvee();
            initFireAndSmoke();

            window.addEventListener('resize', onWindowResize);
        }

        // ==========================================
        // 5. التبديل السلس بين زوايا الصورة المرجعية
        // ==========================================
        function setCameraView(view, btnElement) {
            document.querySelectorAll('.cam-btn').forEach(b => b.classList.remove('active'));
            if (btnElement) btnElement.classList.add('active');

            isTransitioning = true;
            targetLookAt.set(0, 0.95, 0);

            switch (view) {
                case 'top': // السطح
                    targetCamPos.set(0.01, 7.2, 0.01);
                    targetLookAt.set(0, 0.8, 0);
                    break;
                case 'right': // اليمين
                    targetCamPos.set(-6.4, 1.35, 0);
                    break;
                case 'left': // اليسار
                    targetCamPos.set(6.4, 1.35, 0);
                    break;
                case 'front': // الوسط (أمام)
                    targetCamPos.set(0, 1.35, 6.2);
                    break;
                case 'back': // الخلف
                    targetCamPos.set(0, 1.45, -6.2);
                    break;
                default: // حر
                    targetCamPos.set(5.2, 2.8, 5.5);
                    break;
            }
        }

        function onWindowResize() {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }

        // ==========================================
        // 6. حلقة التحريك الرئيسية (Animation Loop)
        // ==========================================
        function animate() {
            requestAnimationFrame(animate);

            const dt = Math.min(clock.getDelta(), 0.1);

            if (isTransitioning) {
                camera.position.lerp(targetCamPos, 0.06);
                controls.target.lerp(targetLookAt, 0.06);
                if (camera.position.distanceTo(targetCamPos) < 0.03) {
                    isTransitioning = false;
                }
            }

            updateParticles(dt);
            controls.update();
            renderer.render(scene, camera);
        }

        window.onload = function () {
            init();
            animate();
        };
    </script>
</body>
</html>