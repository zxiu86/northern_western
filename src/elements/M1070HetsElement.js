/**
 * src/elements/m1070Hets/M1070HetsElement.js
 * M1070 HETS Heavy Equipment Transporter 3D Element Plugin for Twin-Bank World Engine
 * Preserves full 3D geometry, procedural PBR textures, exhaust smoke, lights,
 * and adds rear tailgate/ramp animation lowering downward into a fast descent ramp/bridge.
 */

import * as THREE from 'three';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

const tracker = new ElementResourceTracker();

let root = null;
let truckGroup = null;
let tailgatePivot = null;
let exhaustSmokeParticles = [];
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

function createFallbackTexture(rgba = [128, 128, 128, 255]) {
  const tex = trackTex(
    new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat)
  );
  tex.needsUpdate = true;
  return tex;
}

// ----------------------------------------------------------------------------
// 1. مولد الخامات الإجرائية (Procedural Textures) للواقعية الفائقة
// ----------------------------------------------------------------------------
function createProceduralTextures() {
  if (typeof document === 'undefined') {
    return {
      paintMap: createFallbackTexture([71, 82, 60, 255]),
      roughMap: createFallbackTexture([194, 194, 194, 255]),
      paintBump: createFallbackTexture([128, 128, 128, 255]),
      tarpMap: createFallbackTexture([63, 69, 57, 255]),
      treadBump: createFallbackTexture([128, 128, 128, 255]),
      decalMap: createFallbackTexture([218, 224, 204, 255]),
    };
  }

  // 1.1 خامة الطلاء العسكري الأخضر الزيتوني مع الخدوش والغبار (Olive Drab + Weathering)
  const paintCanvas = document.createElement('canvas');
  paintCanvas.width = 1024;
  paintCanvas.height = 1024;
  const pCtx = paintCanvas.getContext('2d');

  // اللون الأساسي الأخضر الزيتوني العسكري (CARC Green 383)
  pCtx.fillStyle = '#47523c';
  pCtx.fillRect(0, 0, 1024, 1024);

  // تباين لوني وغبار خفيف
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const r = Math.random() * 18 + 2;
    pCtx.fillStyle =
      Math.random() > 0.5
        ? 'rgba(60, 70, 50, 0.08)'
        : 'rgba(95, 105, 80, 0.07)';
    pCtx.beginPath();
    pCtx.arc(x, y, r, 0, Math.PI * 2);
    pCtx.fill();
  }

  // خدوش معدنية وتقشر طلاء واقعي
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const w = Math.random() * 24 + 4;
    const h = Math.random() * 6 + 1;
    pCtx.save();
    pCtx.translate(x, y);
    pCtx.rotate(Math.random() * Math.PI);
    pCtx.fillStyle = 'rgba(55, 48, 38, 0.7)';
    pCtx.fillRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
    pCtx.fillStyle = 'rgba(135, 140, 130, 0.65)';
    pCtx.fillRect(-w / 2, -h / 2, w, h);
    pCtx.restore();
  }

  const paintMap = trackTex(new THREE.CanvasTexture(paintCanvas));
  paintMap.wrapS = paintMap.wrapT = THREE.RepeatWrapping;

  // خريطة الخشونة (Roughness Map) للطلاء
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rCtx = roughCanvas.getContext('2d');
  rCtx.fillStyle = '#c2c2c2';
  rCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 3000; i++) {
    const val = Math.floor(145 + Math.random() * 85);
    rCtx.fillStyle = `rgb(${val},${val},${val})`;
    rCtx.fillRect(Math.random() * 512, Math.random() * 512, 12, 12);
  }
  const roughMap = trackTex(new THREE.CanvasTexture(roughCanvas));
  roughMap.wrapS = roughMap.wrapT = THREE.RepeatWrapping;

  // خريطة نتوءات الطلاء والخدوش (Bump Map)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext('2d');
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) {
    bCtx.fillStyle = Math.random() > 0.3 ? '#555555' : '#9a9a9a';
    bCtx.fillRect(
      Math.random() * 512,
      Math.random() * 512,
      Math.random() * 14 + 2,
      Math.random() * 4 + 1
    );
  }
  const paintBump = trackTex(new THREE.CanvasTexture(bumpCanvas));
  paintBump.wrapS = paintBump.wrapT = THREE.RepeatWrapping;

  // 1.2 خامة قماش الغطاء الخلفي (Canvas Tarp Texture)
  const tarpCanvas = document.createElement('canvas');
  tarpCanvas.width = 1024;
  tarpCanvas.height = 1024;
  const tCtx = tarpCanvas.getContext('2d');

  tCtx.fillStyle = '#3f4539';
  tCtx.fillRect(0, 0, 1024, 1024);

  tCtx.strokeStyle = 'rgba(25, 28, 22, 0.25)';
  tCtx.lineWidth = 1;
  for (let i = 0; i < 1024; i += 3) {
    tCtx.beginPath();
    tCtx.moveTo(i, 0);
    tCtx.lineTo(i, 1024);
    tCtx.stroke();
    tCtx.beginPath();
    tCtx.moveTo(0, i);
    tCtx.lineTo(1024, i);
    tCtx.stroke();
  }

  for (let i = 0; i < 2500; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const r = Math.random() * 35 + 5;
    tCtx.fillStyle =
      Math.random() > 0.45
        ? 'rgba(85, 88, 75, 0.06)'
        : 'rgba(25, 28, 22, 0.08)';
    tCtx.beginPath();
    tCtx.arc(x, y, r, 0, Math.PI * 2);
    tCtx.fill();
  }
  const tarpMap = trackTex(new THREE.CanvasTexture(tarpCanvas));
  tarpMap.wrapS = tarpMap.wrapT = THREE.RepeatWrapping;

  // 1.3 خامة نقشة الإطار العسكري الضخم (Off-Road Tread Bump)
  const treadCanvas = document.createElement('canvas');
  treadCanvas.width = 512;
  treadCanvas.height = 1024;
  const trCtx = treadCanvas.getContext('2d');
  trCtx.fillStyle = '#1d1e20';
  trCtx.fillRect(0, 0, 512, 1024);

  const rows = 28;
  const rowH = 1024 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    trCtx.fillStyle = '#36383b';
    trCtx.beginPath();
    trCtx.moveTo(20, y + 4);
    trCtx.lineTo(235, y + 14);
    trCtx.lineTo(220, y + rowH - 4);
    trCtx.lineTo(20, y + rowH - 10);
    trCtx.closePath();
    trCtx.fill();

    const yOff = y + rowH * 0.5;
    trCtx.beginPath();
    trCtx.moveTo(492, yOff + 4);
    trCtx.lineTo(277, yOff + 14);
    trCtx.lineTo(292, yOff + rowH - 4);
    trCtx.lineTo(492, yOff + rowH - 10);
    trCtx.closePath();
    trCtx.fill();
  }
  const treadBump = trackTex(new THREE.CanvasTexture(treadCanvas));
  treadBump.wrapS = treadBump.wrapT = THREE.RepeatWrapping;

  // 1.4 خامة الشارة العسكرية والبيانات الفنية على الأبواب (Military Stencil Decals)
  const decalCanvas = document.createElement('canvas');
  decalCanvas.width = 512;
  decalCanvas.height = 256;
  const dCtx = decalCanvas.getContext('2d');
  dCtx.clearRect(0, 0, 512, 256);
  dCtx.fillStyle = 'rgba(218, 224, 204, 0.85)';
  dCtx.font = 'bold 28px monospace';
  dCtx.fillText('U.S. ARMY', 24, 52);
  dCtx.font = 'bold 22px monospace';
  dCtx.fillText('M1070 HETS  6x6', 24, 86);
  dCtx.font = '18px monospace';
  dCtx.fillText('TP 55 PSI  MAX LOAD 70T', 24, 118);
  dCtx.beginPath();
  for (let s = 0; s < 5; s++) {
    const a1 = (s * 4 * Math.PI) / 5 - Math.PI / 2;
    const x1 = 420 + Math.cos(a1) * 42;
    const y1 = 75 + Math.sin(a1) * 42;
    if (s === 0) dCtx.moveTo(x1, y1);
    else dCtx.lineTo(x1, y1);
  }
  dCtx.closePath();
  dCtx.fill();
  const decalMap = trackTex(new THREE.CanvasTexture(decalCanvas));

  return { paintMap, roughMap, paintBump, tarpMap, treadBump, decalMap };
}

// ----------------------------------------------------------------------------
// 2. بناء الشاحنة M1070 HETS بكامل تفاصيلها الدقيقة + باب النزول السريع الخلفي
// ----------------------------------------------------------------------------
function buildM1070Truck(textures, ctx) {
  truckGroup = new THREE.Group();

  const tintColor = ctx?.settings?.color
    ? new THREE.Color(ctx.settings.color)
    : new THREE.Color(0xffffff);

  const matOlivePaint = trackMat(
    new THREE.MeshStandardMaterial({
      color: tintColor,
      map: textures.paintMap,
      roughnessMap: textures.roughMap,
      bumpMap: textures.paintBump,
      bumpScale: 0.008,
      roughness: 0.72,
      metalness: 0.26,
    })
  );

  const matDarkOlive = trackMat(
    new THREE.MeshStandardMaterial({
      color: tintColor.clone().multiplyScalar(0.82),
      map: textures.paintMap,
      bumpMap: textures.paintBump,
      bumpScale: 0.008,
      roughness: 0.74,
      metalness: 0.34,
    })
  );

  const matChassisBlack = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x181a1c,
      roughness: 0.56,
      metalness: 0.65,
    })
  );

  const matGunmetal = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3f42,
      roughness: 0.4,
      metalness: 0.8,
    })
  );

  const matExhaustRust = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2d2723,
      roughness: 0.8,
      metalness: 0.52,
    })
  );

  const matRubberTire = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1d1f21,
      bumpMap: textures.treadBump,
      bumpScale: 0.052,
      roughness: 0.86,
      metalness: 0.04,
    })
  );

  const matTarpCanvas = trackMat(
    new THREE.MeshStandardMaterial({
      color: tintColor.clone().multiplyScalar(0.9),
      map: textures.tarpMap,
      bumpMap: textures.tarpMap,
      bumpScale: 0.028,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );

  const matGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0e1419,
      metalness: 0.15,
      roughness: 0.08,
      reflectivity: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.6,
    })
  );

  const matHeadlightLens = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3d1,
      emissiveIntensity: 1.9,
      roughness: 0.15,
      metalness: 0.1,
    })
  );

  const matAmberLens = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff8c00,
      emissive: 0xff6a00,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    })
  );

  const matRedTailLens = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcc1111,
      emissive: 0xff1a1a,
      emissiveIntensity: 1.9,
      roughness: 0.25,
    })
  );

  const sharedBoltGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.036, 6));
  sharedBoltGeo.rotateZ(Math.PI / 2);
  const sharedTireGeo = trackGeo(new THREE.CylinderGeometry(0.65, 0.65, 0.4, 36, 1, false));
  sharedTireGeo.rotateZ(Math.PI / 2);
  const sharedSidewallGeo = trackGeo(new THREE.TorusGeometry(0.5, 0.15, 14, 36));
  sharedSidewallGeo.rotateY(Math.PI / 2);
  const sharedRimGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 24));
  sharedRimGeo.rotateZ(Math.PI / 2);
  const sharedBeadRingGeo = trackGeo(new THREE.TorusGeometry(0.33, 0.013, 6, 24));
  sharedBeadRingGeo.rotateY(Math.PI / 2);
  const sharedLugGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.028, 0.065));
  const allWheelBoltPositions = [];

  // ------------------------------------------------------------------------
  // أ. الشاصي الرئيسي ونظام التعليق (Chassis Frame & Axles)
  // ------------------------------------------------------------------------
  const chassisGroup = new THREE.Group();
  truckGroup.add(chassisGroup);

  const railGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.34, 8.6));
  const leftRail = new THREE.Mesh(railGeo, matChassisBlack);
  leftRail.position.set(0.46, 1.08, 0.1);
  leftRail.castShadow = true;
  leftRail.receiveShadow = true;
  chassisGroup.add(leftRail);

  const rightRail = new THREE.Mesh(railGeo, matChassisBlack);
  rightRail.position.set(-0.46, 1.08, 0.1);
  rightRail.castShadow = true;
  rightRail.receiveShadow = true;
  chassisGroup.add(rightRail);

  const crossGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.24, 0.14));
  for (let z = -3.8; z <= 4.0; z += 0.95) {
    const cross = new THREE.Mesh(crossGeo, matChassisBlack);
    cross.position.set(0, 1.08, z);
    cross.castShadow = true;
    chassisGroup.add(cross);
  }

  const axleZPositions = [2.85, -1.85, -3.35];
  const axleTubeGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.115, 2.3, 16));
  axleTubeGeo.rotateZ(Math.PI / 2);
  const diffGeo = trackGeo(new THREE.SphereGeometry(0.23, 16, 16));
  const springGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.2, 1.05));
  const shockGeo = trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.52, 10));

  axleZPositions.forEach((zPos) => {
    const axleGroup = new THREE.Group();
    axleGroup.position.set(0, 0.65, zPos);

    const tube = new THREE.Mesh(axleTubeGeo, matChassisBlack);
    tube.castShadow = true;
    axleGroup.add(tube);

    const diff = new THREE.Mesh(diffGeo, matGunmetal);
    diff.scale.set(1.1, 1.0, 1.25);
    diff.castShadow = true;
    axleGroup.add(diff);

    [-0.55, 0.55].forEach((xSide) => {
      const spring = new THREE.Mesh(springGeo, matChassisBlack);
      spring.position.set(xSide, 0.22, 0);
      axleGroup.add(spring);

      const shock = new THREE.Mesh(shockGeo, matGunmetal);
      shock.position.set(xSide * 1.18, 0.26, 0.15);
      shock.rotation.x = 0.25;
      axleGroup.add(shock);
    });

    chassisGroup.add(axleGroup);
  });

  // ------------------------------------------------------------------------
  // ب. العجلات والإطارات العسكرية الواقعية (6x Tactical Off-Road Tires)
  // ------------------------------------------------------------------------
  const hubDishGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.3, 0.1, 18));
  hubDishGeo.rotateZ(Math.PI / 2);
  const innerRingGeo = trackGeo(new THREE.TorusGeometry(0.22, 0.012, 8, 20));
  innerRingGeo.rotateY(Math.PI / 2);
  const centerHubGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.125, 0.14, 16));
  centerHubGeo.rotateZ(Math.PI / 2);
  const hubCapGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.04, 12));
  hubCapGeo.rotateZ(Math.PI / 2);
  const ctisGuardGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.22, 0.038));
  const valveGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 6));

  function createMilitaryWheel(isLeft, worldPos) {
    const wheelUnit = new THREE.Group();

    const tire = new THREE.Mesh(sharedTireGeo, matRubberTire);
    tire.castShadow = true;
    tire.receiveShadow = true;
    wheelUnit.add(tire);

    [-0.18, 0.18].forEach((xOff) => {
      const torus = new THREE.Mesh(sharedSidewallGeo, matRubberTire);
      torus.position.x = xOff;
      wheelUnit.add(torus);
    });

    for (let t = 0; t < 24; t++) {
      const ang = (t / 24) * Math.PI * 2;
      const sideSign = t % 2 === 0 ? 1 : -1;
      const lug = new THREE.Mesh(sharedLugGeo, matRubberTire);
      lug.position.set(
        sideSign * 0.095,
        Math.sin(ang) * 0.652,
        Math.cos(ang) * 0.652
      );
      lug.rotation.x = -ang;
      lug.rotation.y = sideSign * 0.24;
      wheelUnit.add(lug);
    }

    const rimOuter = new THREE.Mesh(sharedRimGeo, matDarkOlive);
    wheelUnit.add(rimOuter);

    const dir = isLeft ? 1 : -1;
    const hubDish = new THREE.Mesh(hubDishGeo, matOlivePaint);
    hubDish.position.x = dir * 0.185;
    wheelUnit.add(hubDish);

    const innerRing = new THREE.Mesh(innerRingGeo, matChassisBlack);
    innerRing.position.x = dir * 0.215;
    wheelUnit.add(innerRing);

    const centerHub = new THREE.Mesh(centerHubGeo, matGunmetal);
    centerHub.position.x = dir * 0.22;
    wheelUnit.add(centerHub);

    const hubCap = new THREE.Mesh(hubCapGeo, matOlivePaint);
    hubCap.position.x = dir * 0.285;
    wheelUnit.add(hubCap);

    const ctisGuard = new THREE.Mesh(ctisGuardGeo, matChassisBlack);
    ctisGuard.position.set(dir * 0.245, 0.05, 0);
    wheelUnit.add(ctisGuard);

    const valve = new THREE.Mesh(valveGeo, matGunmetal);
    valve.position.set(dir * 0.22, 0.31, 0);
    valve.rotation.z = dir * -0.4;
    wheelUnit.add(valve);

    if (worldPos) {
      for (let b = 0; b < 12; b++) {
        const angle = (b / 12) * Math.PI * 2;
        allWheelBoltPositions.push(
          new THREE.Vector3(
            worldPos.x + dir * 0.22,
            worldPos.y + Math.sin(angle) * 0.245,
            worldPos.z + Math.cos(angle) * 0.245
          )
        );
      }
    }

    const beadRing = new THREE.Mesh(sharedBeadRingGeo, matGunmetal);
    beadRing.position.x = dir * 0.212;
    wheelUnit.add(beadRing);

    return wheelUnit;
  }

  axleZPositions.forEach((zPos) => {
    const posL = new THREE.Vector3(1.06, 0.65, zPos);
    const wLeft = createMilitaryWheel(true, posL);
    wLeft.position.copy(posL);
    truckGroup.add(wLeft);

    const posR = new THREE.Vector3(-1.06, 0.65, zPos);
    const wRight = createMilitaryWheel(false, posR);
    wRight.position.copy(posR);
    truckGroup.add(wRight);
  });

  const instancedBolts = new THREE.InstancedMesh(
    sharedBoltGeo,
    matChassisBlack,
    allWheelBoltPositions.length
  );
  const dummyMatrix = new THREE.Matrix4();
  allWheelBoltPositions.forEach((pos, idx) => {
    dummyMatrix.setPosition(pos);
    instancedBolts.setMatrixAt(idx, dummyMatrix);
  });
  truckGroup.add(instancedBolts);

  // ------------------------------------------------------------------------
  // ج. الصدام الأمامي الضخم ومرابط السحب (Heavy Front Bumper & Shackles)
  // ------------------------------------------------------------------------
  const bumperGroup = new THREE.Group();
  bumperGroup.position.set(0, 1.18, 4.48);
  truckGroup.add(bumperGroup);

  const mainBumper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.58, 0.36, 0.26)),
    matOlivePaint
  );
  mainBumper.castShadow = true;
  mainBumper.receiveShadow = true;
  bumperGroup.add(mainBumper);

  const wingGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.34, 0.28));
  [-1.33, 1.33].forEach((xSide) => {
    const wing = new THREE.Mesh(wingGeo, matOlivePaint);
    wing.position.set(xSide, 0, -0.06);
    wing.rotation.y = xSide > 0 ? -0.35 : 0.35;
    wing.castShadow = true;
    bumperGroup.add(wing);
  });

  const winchSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.45, 0.16, 0.28)),
    matChassisBlack
  );
  bumperGroup.add(winchSlot);

  const mountBlockGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.2, 0.12));
  const shackleRingGeo = trackGeo(
    new THREE.TorusGeometry(0.09, 0.024, 10, 20, Math.PI * 1.35)
  );
  const shacklePinGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 10));
  shacklePinGeo.rotateZ(Math.PI / 2);

  [-0.72, 0.72].forEach((xShackle) => {
    const mountBlock = new THREE.Mesh(mountBlockGeo, matDarkOlive);
    mountBlock.position.set(xShackle, 0, 0.14);
    bumperGroup.add(mountBlock);

    const shackleRing = new THREE.Mesh(shackleRingGeo, matGunmetal);
    shackleRing.position.set(xShackle, -0.05, 0.2);
    shackleRing.rotation.z = Math.PI * 0.82;
    shackleRing.castShadow = true;
    bumperGroup.add(shackleRing);

    const pin = new THREE.Mesh(shacklePinGeo, matGunmetal);
    pin.position.set(xShackle, 0.01, 0.18);
    bumperGroup.add(pin);
  });

  // ------------------------------------------------------------------------
  // د. غطاء المحرك، الشبك الأمامي، والرفارف (Hood, Grille & Fenders)
  // ------------------------------------------------------------------------
  const hoodGroup = new THREE.Group();
  hoodGroup.position.set(0, 1.92, 3.25);
  truckGroup.add(hoodGroup);

  const hoodBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.96, 1.98)),
    matOlivePaint
  );
  hoodBody.castShadow = true;
  hoodBody.receiveShadow = true;
  hoodGroup.add(hoodBody);

  const hoodTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.48, 0.12, 1.98)),
    matOlivePaint
  );
  hoodTop.position.set(0, 0.51, 0);
  hoodTop.rotation.x = 0.035;
  hoodTop.castShadow = true;
  hoodGroup.add(hoodTop);

  const chamferGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.14, 1.95));
  [-0.76, 0.76].forEach((xShoulder) => {
    const chamfer = new THREE.Mesh(chamferGeo, matOlivePaint);
    chamfer.position.set(xShoulder, 0.46, 0);
    chamfer.rotation.z = xShoulder > 0 ? -0.65 : 0.65;
    hoodGroup.add(chamfer);
  });

  const grilleFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.26, 0.96, 0.12)),
    matDarkOlive
  );
  grilleFrame.position.set(0, 0.02, 0.98);
  grilleFrame.castShadow = true;
  hoodGroup.add(grilleFrame);

  const grilleBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.12, 0.84, 0.08)),
    matChassisBlack
  );
  grilleBack.position.set(0, 0.01, 1.0);
  hoodGroup.add(grilleBack);

  const radiatorCore = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.04, 0.78, 0.04)),
    matGunmetal
  );
  radiatorCore.position.set(0, 0.01, 1.015);
  hoodGroup.add(radiatorCore);

  const coolingFanGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 16));
  coolingFanGeo.rotateX(Math.PI / 2);
  const coolingFan = new THREE.Mesh(coolingFanGeo, matChassisBlack);
  coolingFan.position.set(0, 0.01, 1.022);
  hoodGroup.add(coolingFan);

  const hSlatGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.018, 0.04));
  for (let g = -0.36; g <= 0.38; g += 0.056) {
    const slat = new THREE.Mesh(hSlatGeo, matGunmetal);
    slat.position.set(0, g, 1.045);
    hoodGroup.add(slat);
  }

  const vBarGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.82, 0.045));
  [-0.36, 0, 0.36].forEach((xBar) => {
    const vBar = new THREE.Mesh(vBarGeo, matGunmetal);
    vBar.position.set(xBar, 0.01, 1.045);
    hoodGroup.add(vBar);
  });

  const badge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.045, 0.03)),
    matGunmetal
  );
  badge.position.set(0, 0.46, 1.045);
  hoodGroup.add(badge);

  const hoodHandleGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.025, 0.035));
  [-0.45, 0.45].forEach((xHandle) => {
    const hoodHandle = new THREE.Mesh(hoodHandleGeo, matChassisBlack);
    hoodHandle.position.set(xHandle, 0.56, 0.85);
    hoodGroup.add(hoodHandle);
  });

  const louverPanelGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.46, 0.72));
  const slitGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.015, 0.62));
  const latchGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.14, 0.04));

  [-0.8, 0.8].forEach((xSide) => {
    const louverPanel = new THREE.Mesh(louverPanelGeo, matDarkOlive);
    louverPanel.position.set(xSide, 0.12, 0.05);
    hoodGroup.add(louverPanel);

    for (let l = -0.18; l <= 0.18; l += 0.06) {
      const slit = new THREE.Mesh(slitGeo, matChassisBlack);
      slit.position.set(xSide, 0.12 + l, 0.05);
      hoodGroup.add(slit);
    }

    [-0.55, 0.45].forEach((zLatch) => {
      const latch = new THREE.Mesh(latchGeo, matChassisBlack);
      latch.position.set(xSide * 1.01, -0.32, zLatch);
      hoodGroup.add(latch);
    });
  });

  const topFenderGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.08, 1.75));
  const frontSlopeGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.34, 0.12));
  const rearSlopeGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.42, 0.12));
  const flareGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.08, 1.76));
  const podGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.24, 0.22));
  const bezelGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.19, 0.04));
  const mainLampGeo = trackGeo(new THREE.BoxGeometry(0.21, 0.14, 0.03));
  const turnLampGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 16));
  turnLampGeo.rotateX(Math.PI / 2);
  const sideMarkerGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.05, 0.09));
  const mirrorArmGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 8));
  const mirrorHeadGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 18));
  mirrorHeadGeo.rotateX(Math.PI / 2);

  [-1.04, 1.04].forEach((xFender) => {
    const isLeft = xFender > 0;
    const fenderGroup = new THREE.Group();
    fenderGroup.position.set(xFender, 1.62, 3.15);

    const topFender = new THREE.Mesh(topFenderGeo, matOlivePaint);
    topFender.position.set(0, 0.05, 0.12);
    topFender.castShadow = true;
    topFender.receiveShadow = true;
    fenderGroup.add(topFender);

    const frontSlope = new THREE.Mesh(frontSlopeGeo, matOlivePaint);
    frontSlope.position.set(0, -0.11, 0.96);
    frontSlope.rotation.x = -0.15;
    frontSlope.castShadow = true;
    fenderGroup.add(frontSlope);

    const rearSlope = new THREE.Mesh(rearSlopeGeo, matOlivePaint);
    rearSlope.position.set(0, -0.14, -0.72);
    rearSlope.rotation.x = 0.25;
    fenderGroup.add(rearSlope);

    const flare = new THREE.Mesh(flareGeo, matChassisBlack);
    flare.position.set(isLeft ? 0.28 : -0.28, 0.04, 0.12);
    fenderGroup.add(flare);

    const pod = new THREE.Mesh(podGeo, matDarkOlive);
    pod.position.set(0, -0.08, 0.96);
    pod.castShadow = true;
    fenderGroup.add(pod);

    const bezel = new THREE.Mesh(bezelGeo, matChassisBlack);
    bezel.position.set(0, -0.08, 1.06);
    fenderGroup.add(bezel);

    const mainLamp = new THREE.Mesh(mainLampGeo, matHeadlightLens);
    mainLamp.position.set(isLeft ? -0.07 : 0.07, -0.08, 1.075);
    fenderGroup.add(mainLamp);

    const turnLamp = new THREE.Mesh(turnLampGeo, matAmberLens);
    turnLamp.position.set(isLeft ? 0.13 : -0.13, -0.08, 1.075);
    fenderGroup.add(turnLamp);

    const sideMarker = new THREE.Mesh(sideMarkerGeo, matAmberLens);
    sideMarker.position.set(isLeft ? 0.29 : -0.29, -0.05, 0.72);
    fenderGroup.add(sideMarker);

    if (!isLeft) {
      const arm = new THREE.Mesh(mirrorArmGeo, matChassisBlack);
      arm.position.set(-0.22, 0.26, 0.78);
      arm.rotation.z = 0.25;
      fenderGroup.add(arm);

      const mirrorHead = new THREE.Mesh(mirrorHeadGeo, matChassisBlack);
      mirrorHead.position.set(-0.28, 0.48, 0.78);
      fenderGroup.add(mirrorHead);
    }

    truckGroup.add(fenderGroup);
  });

  // ------------------------------------------------------------------------
  // هـ. الكابينة المدرعة المزدوجة الزجاج (Sealed Armored Cab)
  // ------------------------------------------------------------------------
  const cabGroup = new THREE.Group();
  cabGroup.position.set(0, 2.15, 1.55);
  truckGroup.add(cabGroup);

  const firewallBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.48, 0.92, 1.62)),
    matOlivePaint
  );
  firewallBase.position.set(0, -0.28, 0.02);
  firewallBase.castShadow = true;
  firewallBase.receiveShadow = true;
  cabGroup.add(firewallBase);

  const cabUpperBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.48, 0.72, 1.54)),
    matOlivePaint
  );
  cabUpperBox.position.set(0, 0.42, -0.02);
  cabUpperBox.castShadow = true;
  cabUpperBox.receiveShadow = true;
  cabGroup.add(cabUpperBox);

  const rearBulkhead = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.5, 1.52, 0.08)),
    matDarkOlive
  );
  rearBulkhead.position.set(0, 0.02, -0.78);
  rearBulkhead.castShadow = true;
  cabGroup.add(rearBulkhead);

  const backRibGeo = trackGeo(new THREE.BoxGeometry(0.06, 1.38, 0.04));
  [-0.85, -0.42, 0, 0.42, 0.85].forEach((xRib) => {
    const backRib = new THREE.Mesh(backRibGeo, matOlivePaint);
    backRib.position.set(xRib, 0.02, -0.82);
    cabGroup.add(backRib);
  });

  const cowlPanel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.46, 0.22, 0.36)),
    matOlivePaint
  );
  cowlPanel.position.set(0, 0.14, 0.76);
  cowlPanel.rotation.x = 0.22;
  cowlPanel.castShadow = true;
  cabGroup.add(cowlPanel);

  const cowlVent = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.15, 0.03, 0.14)),
    matChassisBlack
  );
  cowlVent.position.set(0, 0.24, 0.78);
  cowlVent.rotation.x = 0.22;
  cabGroup.add(cowlVent);

  const cabRoof = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.54, 0.1, 1.64)),
    matOlivePaint
  );
  cabRoof.position.set(0, 0.79, 0.01);
  cabRoof.castShadow = true;
  cabGroup.add(cabRoof);

  const roofHatch = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.68, 0.08, 0.62)),
    matDarkOlive
  );
  roofHatch.position.set(0.32, 0.86, -0.15);
  roofHatch.castShadow = true;
  cabGroup.add(roofHatch);

  const hornTubeGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.016, 0.42, 10));
  hornTubeGeo.rotateX(Math.PI / 2);
  [-0.78, -0.66].forEach((xHorn) => {
    const hornTube = new THREE.Mesh(hornTubeGeo, matGunmetal);
    hornTube.position.set(xHorn, 0.86, 0.25);
    cabGroup.add(hornTube);
  });

  const antMount = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.04, 0.045, 0.12, 10)),
    matChassisBlack
  );
  antMount.position.set(-1.12, 0.88, -0.58);
  cabGroup.add(antMount);

  const antRod = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.005, 0.014, 1.85, 8)),
    matChassisBlack
  );
  antRod.position.set(-1.12, 1.82, -0.58);
  antRod.rotation.z = 0.04;
  cabGroup.add(antRod);

  const visor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.5, 0.15, 0.26)),
    matDarkOlive
  );
  visor.position.set(0, 0.71, 0.86);
  visor.rotation.x = 0.22;
  visor.castShadow = true;
  cabGroup.add(visor);

  const roofHousingGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.05, 0.11));
  const roofBulbGeo = trackGeo(new THREE.SphereGeometry(0.032, 10, 10));
  [-0.95, -0.48, 0, 0.48, 0.95].forEach((xRoofLight) => {
    const housing = new THREE.Mesh(roofHousingGeo, matChassisBlack);
    housing.position.set(xRoofLight, 0.85, 0.74);
    cabGroup.add(housing);

    const bulb = new THREE.Mesh(roofBulbGeo, matAmberLens);
    bulb.position.set(xRoofLight, 0.85, 0.79);
    cabGroup.add(bulb);
  });

  const windshieldMask = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.46, 0.68, 0.14)),
    matOlivePaint
  );
  windshieldMask.position.set(0, 0.44, 0.73);
  windshieldMask.rotation.x = -0.08;
  windshieldMask.castShadow = true;
  cabGroup.add(windshieldMask);

  const centerPillar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.68, 0.16)),
    matDarkOlive
  );
  centerPillar.position.set(0, 0.44, 0.74);
  centerPillar.rotation.x = -0.08;
  cabGroup.add(centerPillar);

  const winFrameGeo = trackGeo(new THREE.BoxGeometry(1.04, 0.56, 0.05));
  const glassPaneGeo = trackGeo(new THREE.PlaneGeometry(0.95, 0.47));
  const wiperArmGeo = trackGeo(new THREE.BoxGeometry(0.02, 0.42, 0.02));
  const wiperBladeGeo = trackGeo(new THREE.BoxGeometry(0.015, 0.38, 0.025));

  [-0.58, 0.58].forEach((xWin) => {
    const winFrame = new THREE.Mesh(winFrameGeo, matChassisBlack);
    winFrame.position.set(xWin, 0.44, 0.795);
    winFrame.rotation.x = -0.08;
    cabGroup.add(winFrame);

    const glassPane = new THREE.Mesh(glassPaneGeo, matGlass);
    glassPane.position.set(xWin, 0.44, 0.822);
    glassPane.rotation.x = -0.08;
    cabGroup.add(glassPane);

    const wiperArm = new THREE.Mesh(wiperArmGeo, matChassisBlack);
    wiperArm.position.set(xWin - 0.12, 0.46, 0.835);
    wiperArm.rotation.set(-0.08, 0, -0.25);
    cabGroup.add(wiperArm);

    const wiperBlade = new THREE.Mesh(wiperBladeGeo, matChassisBlack);
    wiperBlade.position.set(xWin - 0.18, 0.43, 0.835);
    wiperBlade.rotation.set(-0.08, 0, 0.05);
    cabGroup.add(wiperBlade);
  });

  const doorSealGeo = trackGeo(new THREE.BoxGeometry(0.035, 1.38, 1.18));
  const doorPanelGeo = trackGeo(new THREE.BoxGeometry(0.045, 1.34, 1.14));
  const doorSillGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.12, 1.48));
  const rainGutterGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.03, 1.22));
  const sideWinFrameGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.5, 0.88));
  const sideGlassGeo = trackGeo(new THREE.PlaneGeometry(0.8, 0.42));
  const hingeGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.09, 0.07));
  const handleRecessGeo = trackGeo(new THREE.BoxGeometry(0.02, 0.1, 0.2));
  const handleGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.045, 0.15));
  const mirrorBracketHGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 8));
  mirrorBracketHGeo.rotateZ(Math.PI / 2);
  const mirrorBracketVGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.58, 8));
  const mainMirrorGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.46, 0.2));
  const stepFrameGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.58, 0.72));
  const stepPlateGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.035, 0.66));
  const grabHandleGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.85, 8));
  const doorDecalGeo = trackGeo(new THREE.PlaneGeometry(0.68, 0.34));
  const doorDecalMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.decalMap,
      transparent: true,
      depthWrite: false,
    })
  );

  [-1.245, 1.245].forEach((xDoor) => {
    const isLeft = xDoor > 0;
    const dir = isLeft ? 1 : -1;

    const doorSeal = new THREE.Mesh(doorSealGeo, matChassisBlack);
    doorSeal.position.set(xDoor, -0.01, 0.02);
    cabGroup.add(doorSeal);

    const doorPanel = new THREE.Mesh(doorPanelGeo, matOlivePaint);
    doorPanel.position.set(xDoor + dir * 0.012, -0.01, 0.02);
    doorPanel.castShadow = true;
    doorPanel.receiveShadow = true;
    cabGroup.add(doorPanel);

    const doorSill = new THREE.Mesh(doorSillGeo, matDarkOlive);
    doorSill.position.set(xDoor, -0.71, 0.02);
    cabGroup.add(doorSill);

    const rainGutter = new THREE.Mesh(rainGutterGeo, matDarkOlive);
    rainGutter.position.set(xDoor + dir * 0.02, 0.69, 0.02);
    cabGroup.add(rainGutter);

    const sideWinFrame = new THREE.Mesh(sideWinFrameGeo, matChassisBlack);
    sideWinFrame.position.set(xDoor + dir * 0.022, 0.37, 0.04);
    cabGroup.add(sideWinFrame);

    const sideGlass = new THREE.Mesh(sideGlassGeo, matGlass);
    sideGlass.position.set(xDoor + dir * 0.049, 0.37, 0.04);
    sideGlass.rotation.y = isLeft ? Math.PI / 2 : -Math.PI / 2;
    cabGroup.add(sideGlass);

    [0.02, -0.45].forEach((yHinge) => {
      const hinge = new THREE.Mesh(hingeGeo, matGunmetal);
      hinge.position.set(xDoor + dir * 0.035, yHinge, 0.54);
      cabGroup.add(hinge);
    });

    const handleRecess = new THREE.Mesh(handleRecessGeo, matChassisBlack);
    handleRecess.position.set(xDoor + dir * 0.034, -0.14, -0.38);
    cabGroup.add(handleRecess);

    const handle = new THREE.Mesh(handleGeo, matGunmetal);
    handle.position.set(xDoor + dir * 0.044, -0.14, -0.38);
    cabGroup.add(handle);

    const mirrorBracketTop = new THREE.Mesh(mirrorBracketHGeo, matChassisBlack);
    mirrorBracketTop.position.set(xDoor + dir * 0.18, 0.58, 0.45);
    cabGroup.add(mirrorBracketTop);

    const mirrorBracketBot = new THREE.Mesh(mirrorBracketHGeo, matChassisBlack);
    mirrorBracketBot.position.set(xDoor + dir * 0.18, 0.05, 0.45);
    cabGroup.add(mirrorBracketBot);

    const mirrorVBar = new THREE.Mesh(mirrorBracketVGeo, matChassisBlack);
    mirrorVBar.position.set(xDoor + dir * 0.34, 0.31, 0.45);
    cabGroup.add(mirrorVBar);

    const mainMirror = new THREE.Mesh(mainMirrorGeo, matChassisBlack);
    mainMirror.position.set(xDoor + dir * 0.31, 0.33, 0.43);
    mainMirror.rotation.y = isLeft ? -0.25 : 0.25;
    mainMirror.castShadow = true;
    cabGroup.add(mainMirror);

    const stepFrame = new THREE.Mesh(stepFrameGeo, matChassisBlack);
    stepFrame.position.set(xDoor - dir * 0.05, -0.96, 0.12);
    stepFrame.castShadow = true;
    cabGroup.add(stepFrame);

    [-0.82, -1.12].forEach((yStep) => {
      const stepPlate = new THREE.Mesh(stepPlateGeo, matGunmetal);
      stepPlate.position.set(xDoor - dir * 0.02, yStep, 0.12);
      cabGroup.add(stepPlate);
    });

    const grabHandle = new THREE.Mesh(grabHandleGeo, matChassisBlack);
    grabHandle.position.set(xDoor + dir * 0.06, -0.15, -0.58);
    cabGroup.add(grabHandle);

    const doorDecal = new THREE.Mesh(doorDecalGeo, doorDecalMat);
    doorDecal.position.set(xDoor + dir * 0.038, -0.18, 0.06);
    doorDecal.rotation.y = isLeft ? Math.PI / 2 : -Math.PI / 2;
    cabGroup.add(doorDecal);
  });

  // ------------------------------------------------------------------------
  // و. نظام العادم العمودي الضخم وخزانات الوقود (Exhaust Stack & Fuel Tanks)
  // ------------------------------------------------------------------------
  const exhaustGroup = new THREE.Group();
  exhaustGroup.position.set(1.36, 2.35, 0.62);
  truckGroup.add(exhaustGroup);

  const exhaustPipe = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 2.75, 16)),
    matExhaustRust
  );
  exhaustPipe.position.y = 0.25;
  exhaustPipe.castShadow = true;
  exhaustGroup.add(exhaustPipe);

  const exhaustTip = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.18, 0.085, 12, 20, Math.PI * 0.45)),
    matExhaustRust
  );
  exhaustTip.position.set(0, 1.62, -0.18);
  exhaustTip.rotation.y = Math.PI / 2;
  exhaustGroup.add(exhaustTip);

  const heatShield = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 1.65, 20, 1, true)),
    matGunmetal
  );
  heatShield.position.y = 0.28;
  heatShield.castShadow = true;
  exhaustGroup.add(heatShield);

  const clampGeo = trackGeo(new THREE.TorusGeometry(0.15, 0.015, 8, 20));
  clampGeo.rotateX(Math.PI / 2);
  [-0.45, 0.28, 1.02].forEach((yClamp) => {
    const clamp = new THREE.Mesh(clampGeo, matChassisBlack);
    clamp.position.y = yClamp;
    exhaustGroup.add(clamp);
  });

  const fuelTankGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.66, 1.38));
  const strapGeo = trackGeo(new THREE.BoxGeometry(0.65, 0.69, 0.05));
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 14));
  const batteryBoxGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.52, 0.68));

  [-0.95, 0.95].forEach((xTank) => {
    const tankGroup = new THREE.Group();
    tankGroup.position.set(xTank, 1.05, -0.35);

    const fuelTank = new THREE.Mesh(fuelTankGeo, matDarkOlive);
    fuelTank.castShadow = true;
    fuelTank.receiveShadow = true;
    tankGroup.add(fuelTank);

    [-0.42, 0.42].forEach((zStrap) => {
      const strap = new THREE.Mesh(strapGeo, matChassisBlack);
      strap.position.z = zStrap;
      tankGroup.add(strap);
    });

    const cap = new THREE.Mesh(capGeo, matGunmetal);
    cap.position.set(xTank > 0 ? 0.12 : -0.12, 0.35, 0.35);
    tankGroup.add(cap);

    const batteryBox = new THREE.Mesh(batteryBoxGeo, matChassisBlack);
    batteryBox.position.set(0, 0.05, 1.12);
    batteryBox.castShadow = true;
    tankGroup.add(batteryBox);

    truckGroup.add(tankGroup);
  });

  const spareWheel = createMilitaryWheel(true, null);
  spareWheel.rotation.z = Math.PI / 2;
  spareWheel.position.set(-0.25, 2.28, 0.25);
  spareWheel.scale.set(0.95, 0.95, 0.95);
  truckGroup.add(spareWheel);

  const redHoseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.6 })
  );
  [-0.45, -0.32].forEach((xHose, hIdx) => {
    const hoseCurvePts = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      hoseCurvePts.push(
        new THREE.Vector3(
          xHose + Math.cos(t * Math.PI * 8) * 0.045,
          1.85 + t * 0.85,
          0.68 + Math.sin(t * Math.PI * 8) * 0.045
        )
      );
    }
    const hoseCurve = new THREE.CatmullRomCurve3(hoseCurvePts);
    const hoseGeo = trackGeo(new THREE.TubeGeometry(hoseCurve, 24, 0.012, 6, false));
    const hoseMesh = new THREE.Mesh(
      hoseGeo,
      hIdx === 0 ? matChassisBlack : redHoseMat
    );
    truckGroup.add(hoseMesh);
  });

  // ------------------------------------------------------------------------
  // ز. المقصورة الخلفية المربعة المطورة + باب النزول السريع الخلفي (Rear Ramp/Tailgate)
  // ------------------------------------------------------------------------
  const cargoGroup = new THREE.Group();
  cargoGroup.position.set(0, 1.62, -2.35);
  truckGroup.add(cargoGroup);

  const bedFloor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.56, 0.18, 4.78)),
    matOlivePaint
  );
  bedFloor.castShadow = true;
  bedFloor.receiveShadow = true;
  cargoGroup.add(bedFloor);

  const bedUnderRail = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.44, 0.12, 4.72)),
    matChassisBlack
  );
  bedUnderRail.position.y = -0.14;
  cargoGroup.add(bedUnderRail);

  const toolBoxGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.34, 0.88));
  const boxLatchGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.12, 0.06));
  [-1.12, 1.12].forEach((xBox) => {
    const toolBox = new THREE.Mesh(toolBoxGeo, matDarkOlive);
    toolBox.position.set(xBox, -0.24, 1.55);
    toolBox.castShadow = true;
    cargoGroup.add(toolBox);

    const boxLatch = new THREE.Mesh(boxLatchGeo, matChassisBlack);
    boxLatch.position.set(xBox + (xBox > 0 ? 0.16 : -0.16), -0.22, 1.55);
    cargoGroup.add(boxLatch);
  });

  const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.66, 4.74));
  const stakeGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.72, 0.09));
  const ropeGeo = trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.96, 6));
  const reflectorGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.05, 0.11));

  [-1.24, 1.24].forEach((xWall) => {
    const sideDir = xWall > 0 ? 1 : -1;
    const sideWall = new THREE.Mesh(sideWallGeo, matOlivePaint);
    sideWall.position.set(xWall, 0.41, 0);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    cargoGroup.add(sideWall);

    for (let zPost = -2.25; zPost <= 2.25; zPost += 0.9) {
      const stake = new THREE.Mesh(stakeGeo, matDarkOlive);
      stake.position.set(xWall + sideDir * 0.02, 0.43, zPost);
      stake.castShadow = true;
      cargoGroup.add(stake);

      if (zPost < 2.2) {
        const rope1 = new THREE.Mesh(ropeGeo, matGunmetal);
        rope1.position.set(xWall + sideDir * 0.07, 0.43, zPost + 0.45);
        rope1.rotation.x = 1.05;
        cargoGroup.add(rope1);

        const rope2 = new THREE.Mesh(ropeGeo, matGunmetal);
        rope2.position.set(xWall + sideDir * 0.07, 0.43, zPost + 0.45);
        rope2.rotation.x = -1.05;
        cargoGroup.add(rope2);
      }
    }

    [-2.05, 0, 2.05].forEach((zRef, rIdx) => {
      const refMat = rIdx === 0 ? matRedTailLens : matAmberLens;
      const reflector = new THREE.Mesh(reflectorGeo, refMat);
      reflector.position.set(xWall + sideDir * 0.045, 0.16, zRef);
      cargoGroup.add(reflector);
    });
  });

  const frontBulkhead = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.5, 0.7, 0.1)),
    matOlivePaint
  );
  frontBulkhead.position.set(0, 0.43, 2.34);
  frontBulkhead.castShadow = true;
  frontBulkhead.receiveShadow = true;
  cargoGroup.add(frontBulkhead);

  // ------------------------------------------------------------------------
  // محور حركة الباب الخلفي (Tailgate / Descent Ramp Pivot)
  // يرتكز عند الحافة السفلية الخلفية للصندوق وينزل رأسه للأسفل نحو الأرض ليكون سلم/جسر نزول سريع
  // ------------------------------------------------------------------------
  tailgatePivot = new THREE.Group();
  tailgatePivot.position.set(0, 0.08, -2.38);
  cargoGroup.add(tailgatePivot);

  const tailgateLength = 1.65;
  const tailgateMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.48, 0.11, tailgateLength)),
    matOlivePaint
  );
  // عندما يكون مغلقاً (rotation.x = 0) يرتفع للأعلى بمحاذاة مؤخرة الصندوق؛ وعندما ينزل (rotation.x > 0) ينبسط للخلف والأسفل كجسر نزول
  tailgateMesh.position.set(0, tailgateLength * 0.5, 0.04);
  tailgateMesh.castShadow = true;
  tailgateMesh.receiveShadow = true;
  tailgatePivot.add(tailgateMesh);

  // أضلاع تقوية وسكك نزول معدنية على الباب لجعله سلم/جسر نزول سريع واضح
  const ribGeo = trackGeo(new THREE.BoxGeometry(2.5, 0.05, 0.12));
  [0.32, 0.82, 1.32].forEach((distAlongDoor) => {
    const rib = new THREE.Mesh(ribGeo, matDarkOlive);
    rib.position.set(0, distAlongDoor, 0.05);
    tailgatePivot.add(rib);
  });

  const guideRailGeo = trackGeo(new THREE.BoxGeometry(0.14, tailgateLength - 0.12, 0.04));
  [-0.75, 0.75].forEach((xTrack) => {
    const guideRail = new THREE.Mesh(guideRailGeo, matGunmetal);
    guideRail.position.set(xTrack, tailgateLength * 0.5, 0.1);
    tailgatePivot.add(guideRail);
  });

  // الهيكل العلوي المربع للمقصورة الخلفية
  const boxyGeo = trackGeo(new THREE.BufferGeometry());
  const segZ = 48;
  const bWidth = 2.52;
  const bLength = 4.76;
  const bWallHeight = 0.88;
  const bChamfer = 0.18;

  const halfW = bWidth * 0.5;
  const topY = bWallHeight + bChamfer;
  const profilePts = [
    { x: halfW, y: 0.0 },
    { x: halfW, y: bWallHeight * 0.5 },
    { x: halfW, y: bWallHeight },
    { x: halfW - bChamfer, y: topY },
    { x: halfW * 0.45, y: topY + 0.02 },
    { x: 0, y: topY + 0.025 },
    { x: -halfW * 0.45, y: topY + 0.02 },
    { x: -halfW + bChamfer, y: topY },
    { x: -halfW, y: bWallHeight },
    { x: -halfW, y: bWallHeight * 0.5 },
    { x: -halfW, y: 0.0 },
  ];
  const segX = profilePts.length - 1;

  const vertices = [];
  const uvs = [];
  const indices = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ;
    const z = (v - 0.5) * bLength;
    const bowFreq = v * Math.PI * 5;
    const sagBetweenBows = Math.abs(Math.sin(bowFreq)) * 0.025;

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const pt = profilePts[ix];
      let x = pt.x;
      let y = pt.y;

      const wrinkle =
        Math.sin(z * 7.0 + y * 4.5) * 0.015 +
        Math.cos(z * 13.0 - x * 2.5) * 0.008;
      if (ix === 1 || ix === 2 || ix === segX - 1 || ix === segX - 2) {
        x += Math.sign(x) * wrinkle;
      }
      if (ix >= 3 && ix <= segX - 3) {
        y -= sagBetweenBows - wrinkle * 0.3;
      }

      vertices.push(x, y + 0.72, z);
      uvs.push(u * 2, v * 3);
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * (segX + 1) + ix;
      const b = a + 1;
      const c = (iz + 1) * (segX + 1) + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  boxyGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  boxyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  boxyGeo.setIndex(indices);
  boxyGeo.computeVertexNormals();

  const boxyCanopyMesh = new THREE.Mesh(boxyGeo, matTarpCanvas);
  boxyCanopyMesh.castShadow = true;
  boxyCanopyMesh.receiveShadow = true;
  cargoGroup.add(boxyCanopyMesh);

  const vPostGeo = trackGeo(new THREE.BoxGeometry(0.03, bWallHeight, 0.045));
  const topBeamGeo = trackGeo(
    new THREE.BoxGeometry(bWidth - bChamfer * 1.9, 0.03, 0.045)
  );
  [-2.36, -1.42, -0.47, 0.47, 1.42, 2.36].forEach((zRib) => {
    [-1.265, 1.265].forEach((xPost) => {
      const vPost = new THREE.Mesh(vPostGeo, matDarkOlive);
      vPost.position.set(xPost, 0.72 + bWallHeight * 0.5, zRib);
      cargoGroup.add(vPost);
    });

    const topBeam = new THREE.Mesh(topBeamGeo, matDarkOlive);
    topBeam.position.set(0, 0.72 + topY + 0.015, zRib);
    cargoGroup.add(topBeam);
  });

  const roofRailGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.04, 4.78));
  [-1.12, 1.12].forEach((xEdge) => {
    const roofRail = new THREE.Mesh(roofRailGeo, matChassisBlack);
    roofRail.position.set(xEdge, 0.72 + topY, 0);
    cargoGroup.add(roofRail);
  });

  const endPanelShape = new THREE.Shape();
  endPanelShape.moveTo(-halfW, 0);
  endPanelShape.lineTo(-halfW, bWallHeight);
  endPanelShape.lineTo(-halfW + bChamfer, topY);
  endPanelShape.lineTo(halfW - bChamfer, topY);
  endPanelShape.lineTo(halfW, bWallHeight);
  endPanelShape.lineTo(halfW, 0);
  endPanelShape.closePath();

  const endPanelGeo = trackGeo(new THREE.ShapeGeometry(endPanelShape));

  const rearSquareFlap = new THREE.Mesh(endPanelGeo, matTarpCanvas);
  rearSquareFlap.position.set(0, 0.72, -2.37);
  rearSquareFlap.rotation.y = Math.PI;
  rearSquareFlap.castShadow = true;
  cargoGroup.add(rearSquareFlap);

  const rearWindowFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.54, 0.34, 0.03)),
    matChassisBlack
  );
  rearWindowFrame.position.set(0, 1.34, -2.375);
  cargoGroup.add(rearWindowFrame);

  const rearWindowGlass = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.46, 0.26)),
    matGlass
  );
  rearWindowGlass.position.set(0, 1.34, -2.392);
  rearWindowGlass.rotation.y = Math.PI;
  cargoGroup.add(rearWindowGlass);

  const frontSquareFlap = new THREE.Mesh(endPanelGeo, matTarpCanvas);
  frontSquareFlap.position.set(0, 0.72, 2.37);
  frontSquareFlap.castShadow = true;
  cargoGroup.add(frontSquareFlap);

  const strapFlapGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.98, 0.025));
  const buckleGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.045, 0.035));
  [-0.78, -0.35, 0.35, 0.78].forEach((xStrap) => {
    const strap = new THREE.Mesh(strapFlapGeo, matChassisBlack);
    strap.position.set(xStrap, 1.22, -2.38);
    cargoGroup.add(strap);

    const buckle = new THREE.Mesh(buckleGeo, matGunmetal);
    buckle.position.set(xStrap, 0.85, -2.385);
    cargoGroup.add(buckle);
  });

  const topMarkerGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.045, 0.04));
  [-1.14, 1.14].forEach((xTopMarker) => {
    const topMarker = new THREE.Mesh(topMarkerGeo, matRedTailLens);
    topMarker.position.set(xTopMarker, 0.72 + bWallHeight + 0.04, -2.38);
    cargoGroup.add(topMarker);
  });

  const ladderGroup = new THREE.Group();
  ladderGroup.position.set(-0.98, 0.22, -2.41);
  const railLadderGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8));
  const rungLadderGeo = trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.28, 8));
  rungLadderGeo.rotateZ(Math.PI / 2);
  [-0.14, 0.14].forEach((lx) => {
    const rail = new THREE.Mesh(railLadderGeo, matChassisBlack);
    rail.position.x = lx;
    ladderGroup.add(rail);
  });
  [-0.22, 0, 0.22].forEach((ly) => {
    const rung = new THREE.Mesh(rungLadderGeo, matGunmetal);
    rung.position.y = ly;
    ladderGroup.add(rung);
  });
  cargoGroup.add(ladderGroup);

  // المصد الخلفي الفولاذي وخطاف السحب
  const rearBumperGroup = new THREE.Group();
  rearBumperGroup.position.set(0, 1.15, -4.68);
  truckGroup.add(rearBumperGroup);

  const rearCrossbeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.48, 0.26, 0.18)),
    matOlivePaint
  );
  rearCrossbeam.castShadow = true;
  rearBumperGroup.add(rearCrossbeam);

  const mudflapGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.54, 0.03));
  const lampBezelGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 16));
  lampBezelGeo.rotateX(Math.PI / 2);
  const redLensGeo = trackGeo(new THREE.CylinderGeometry(0.054, 0.054, 0.02, 16));
  redLensGeo.rotateX(Math.PI / 2);
  const rearShackleGeo = trackGeo(
    new THREE.TorusGeometry(0.08, 0.022, 10, 18, Math.PI * 1.35)
  );

  [-0.95, 0.95].forEach((xFlap) => {
    const mudflap = new THREE.Mesh(mudflapGeo, matChassisBlack);
    mudflap.position.set(xFlap, -0.34, 0.05);
    mudflap.castShadow = true;
    rearBumperGroup.add(mudflap);

    [-0.12, 0.12].forEach((xOffset) => {
      const lampBezel = new THREE.Mesh(lampBezelGeo, matChassisBlack);
      lampBezel.position.set(xFlap + xOffset, 0.02, -0.09);
      rearBumperGroup.add(lampBezel);

      const redLens = new THREE.Mesh(redLensGeo, matRedTailLens);
      redLens.position.set(xFlap + xOffset, 0.02, -0.11);
      rearBumperGroup.add(redLens);
    });

    const rearShackle = new THREE.Mesh(rearShackleGeo, matGunmetal);
    rearShackle.position.set(xFlap * 0.45, -0.05, -0.13);
    rearShackle.rotation.z = Math.PI * 0.82;
    rearBumperGroup.add(rearShackle);
  });

  const pintleMount = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.26, 0.22, 0.14)),
    matChassisBlack
  );
  pintleMount.position.set(0, -0.02, -0.12);
  rearBumperGroup.add(pintleMount);

  const pintleHookGeo = trackGeo(
    new THREE.TorusGeometry(0.075, 0.025, 10, 16, Math.PI * 1.4)
  );
  pintleHookGeo.rotateY(Math.PI / 2);
  const pintleHook = new THREE.Mesh(pintleHookGeo, matGunmetal);
  pintleHook.position.set(0, -0.02, -0.22);
  rearBumperGroup.add(pintleHook);

  root.add(truckGroup);
}

// ----------------------------------------------------------------------------
// 3. نظام دخان العادم الديناميكي (Diesel Exhaust Smoke System)
// ----------------------------------------------------------------------------
function createExhaustTexture() {
  if (typeof document === 'undefined') {
    return createFallbackTexture([140, 145, 150, 140]);
  }
  const smokeCanvas = document.createElement('canvas');
  smokeCanvas.width = 64;
  smokeCanvas.height = 64;
  const sCtx = smokeCanvas.getContext('2d');
  const grad = sCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(140, 145, 150, 0.55)');
  grad.addColorStop(1, 'rgba(140, 145, 150, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 64, 64);

  return trackTex(new THREE.CanvasTexture(smokeCanvas));
}

function resetSmokeParticle(p) {
  p.position.set(1.36, 4.08, 0.28);
  p.scale.set(0.5, 0.5, 0.5);
  p.material.opacity = 0.28;
}

function initExhaustParticles() {
  const smokeTex = createExhaustTexture();
  const smokeGeo = trackGeo(new THREE.PlaneGeometry(0.45, 0.45));

  for (let i = 0; i < 18; i++) {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: smokeTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.25,
        side: THREE.DoubleSide,
      })
    );
    const p = new THREE.Mesh(smokeGeo, mat);
    p.userData = {
      life: i / 18,
      speedY: 1.1 + Math.random() * 0.5,
      speedZ: -0.7 - Math.random() * 0.4,
      driftX: (Math.random() - 0.5) * 0.25,
    };
    resetSmokeParticle(p);
    root.add(p);
    exhaustSmokeParticles.push(p);
  }
}

function updateExhaustParticles(dt) {
  for (let i = 0; i < exhaustSmokeParticles.length; i++) {
    const p = exhaustSmokeParticles[i];
    p.userData.life += dt * 0.85;
    if (p.userData.life >= 1.0) {
      p.userData.life = 0;
      resetSmokeParticle(p);
    } else {
      const t = p.userData.life;
      p.position.y += p.userData.speedY * dt;
      p.position.z += p.userData.speedZ * dt;
      p.position.x += p.userData.driftX * dt;
      const s = 0.5 + t * 2.6;
      p.scale.set(s, s, s);
      p.material.opacity = (1 - t) * 0.25;
    }
  }
}

// ----------------------------------------------------------------------------
// 4. تحريك الباب الخلفي لأسفل ليكون سلم/جسر نزول سريع
// ----------------------------------------------------------------------------
function updateTailgateRamp(elapsed) {
  if (!tailgatePivot) return;
  // دورة سلسة تنزل رأس الباب للأسفل نحو مستوى الأرض (~2.15 rad) لتشكيل سلم/جسر نزول سريع
  const cycle = 0.5 - 0.5 * Math.cos(elapsed * 1.15);
  const eased = cycle * cycle * (3 - 2 * cycle);
  tailgatePivot.rotation.x = eased * 2.15;
}

export default {
  id: 'm1070-hets-001',
  type: 'm1070-hets',
  name: 'M1070 HETS Heavy Transporter',
  label: 'M1070 HETS Heavy Transporter',
  role: 'urban',
  region: 'north',
  neighborhood: 'north-castle',
  defaultFootprint: { width: 3.6, depth: 10.5 },
  animation: {
    hasAnimation: true,
    ambientMotion: true,
    visibilityPolicy: 'cull-when-offscreen',
    boundingRadius: 6.5,
  },

  build(ctx) {
    tracker.reset();
    exhaustSmokeParticles = [];
    tailgatePivot = null;
    truckGroup = null;
    totalElapsed = 0;

    root = new THREE.Group();
    root.name = `element-${ctx?.id || 'm1070-hets-001'}`;

    const textures = createProceduralTextures();
    buildM1070Truck(textures, ctx);
    enableCastReceiveShadows(truckGroup);
    initExhaustParticles();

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

    if (truckGroup) {
      truckGroup.position.y = Math.sin(totalElapsed * 42) * 0.0035;
      truckGroup.rotation.z = Math.cos(totalElapsed * 21) * 0.0012;
    }

    updateTailgateRamp(totalElapsed);
    updateExhaustParticles(dt);
  },

  dispose() {
    exhaustSmokeParticles = [];
    tailgatePivot = null;
    truckGroup = null;
    totalElapsed = 0;
    tracker.disposeAll();
    root?.clear();
    root = null;
  },
};= 20; i++) {
                    const t = i / 20;
                    hoseCurvePts.push(new THREE.Vector3(
                        xHose + Math.cos(t * Math.PI * 8) * 0.045,
                        1.85 + t * 0.85,
                        0.68 + Math.sin(t * Math.PI * 8) * 0.045
                    ));
                }
                const hoseCurve = new THREE.CatmullRomCurve3(hoseCurvePts);
                const hoseGeo = new THREE.TubeGeometry(hoseCurve, 24, 0.012, 6, false);
                const hoseMat = hIdx === 0 ? matChassisBlack : new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.6 });
                const hoseMesh = new THREE.Mesh(hoseGeo, hoseMat);
                truckGroup.add(hoseMesh);
            });

            // ------------------------------------------------------------------------
            // ز. المقصورة الخلفية المربعة المطورة (Boxy Tactical Cargo Canopy & Shelter)
            // تصميم هندسي مربع مشطوف الحواف العلوية بدون أي تقوس دائري، مع هيكل دعم خارجي
            // ------------------------------------------------------------------------
            const cargoGroup = new THREE.Group();
            cargoGroup.position.set(0, 1.62, -2.35);
            truckGroup.add(cargoGroup);

            // 1. أرضية صندوق الشحن الفولاذية الثقيلة مع إطار سفلي بارز
            const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.18, 4.78), matOlivePaint);
            bedFloor.castShadow = true;
            bedFloor.receiveShadow = true;
            cargoGroup.add(bedFloor);

            const bedUnderRail = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 4.72), matChassisBlack);
            bedUnderRail.position.y = -0.14;
            cargoGroup.add(bedUnderRail);

            // صناديق تخزين معدات سفلية تحت المقصورة الخلفية (Underbody Stowage Boxes)
            [-1.12, 1.12].forEach(xBox => {
                const toolBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.88), matDarkOlive);
                toolBox.position.set(xBox, -0.24, 1.55);
                toolBox.castShadow = true;
                cargoGroup.add(toolBox);

                const boxLatch = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.06), matChassisBlack);
                boxLatch.position.set(xBox + (xBox > 0 ? 0.16 : -0.16), -0.22, 1.55);
                cargoGroup.add(boxLatch);
            });

            // 2. الجوانب المعدنية المضلعة للصندوق (Side Drop-Panels)
            [-1.24, 1.24].forEach(xWall => {
                const sideDir = xWall > 0 ? 1 : -1;
                const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, 4.74), matOlivePaint);
                sideWall.position.set(xWall, 0.41, 0);
                sideWall.castShadow = true;
                sideWall.receiveShadow = true;
                cargoGroup.add(sideWall);

                // 6 دعامات عمودية خارجية فولاذية على كل جانب
                for (let zPost = -2.25; zPost <= 2.25; zPost += 0.9) {
                    const stake = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.09), matDarkOlive);
                    stake.position.set(xWall + sideDir * 0.02, 0.43, zPost);
                    stake.castShadow = true;
                    cargoGroup.add(stake);

                    // حبال ربط الغطاء القماشي المتقاطعة (Zig-zag Tie-down Ropes)
                    if (zPost < 2.2) {
                        const rope1 = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.96, 6), matGunmetal);
                        rope1.position.set(xWall + sideDir * 0.07, 0.43, zPost + 0.45);
                        rope1.rotation.x = 1.05;
                        cargoGroup.add(rope1);

                        const rope2 = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.96, 6), matGunmetal);
                        rope2.position.set(xWall + sideDir * 0.07, 0.43, zPost + 0.45);
                        rope2.rotation.x = -1.05;
                        cargoGroup.add(rope2);
                    }
                }

                // عواكس جانبية برتقالية وحمراء على جوانب الصندوق (Side Reflectors)
                [-2.05, 0, 2.05].forEach((zRef, rIdx) => {
                    const refMat = rIdx === 0 ? matRedTailLens : matAmberLens;
                    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.11), refMat);
                    reflector.position.set(xWall + sideDir * 0.045, 0.16, zRef);
                    cargoGroup.add(reflector);
                });
            });

            // 3. الجدار الأمامي المغلق لصندوق الشحن خلف الكابينة
            const frontBulkhead = new THREE.Mesh(new THREE.BoxGeometry(2.50, 0.70, 0.10), matOlivePaint);
            frontBulkhead.position.set(0, 0.43, 2.34);
            frontBulkhead.castShadow = true;
            frontBulkhead.receiveShadow = true;
            cargoGroup.add(frontBulkhead);

            // 4. الباب الخلفي للصندوق (Tailgate) مع مفاصل وسلاسل قفل
            const tailgate = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.66, 0.09), matOlivePaint);
            tailgate.position.set(0, 0.41, -2.34);
            tailgate.castShadow = true;
            tailgate.receiveShadow = true;
            cargoGroup.add(tailgate);

            [0.22, 0.44, 0.66].forEach(yRib => {
                const rib = new THREE.Mesh(new THREE.BoxGeometry(2.50, 0.05, 0.12), matDarkOlive);
                rib.position.set(0, yRib, -2.35);
                cargoGroup.add(rib);
            });

            // 5. الهيكل العلوي المربع للمقصورة الخلفية (Square Boxy Tactical Canopy - غير دائري!)
            // مقطع عرضي مربع بسطح علوي مستوٍ وزوايا علوية مشطوفة بزاوية 45 درجة لمظهر عسكري حديث
            const boxyGeo = new THREE.BufferGeometry();
            const segZ = 48;
            const bWidth = 2.52;
            const bLength = 4.76;
            const bWallHeight = 0.88; // ارتفاع الجدران الجانبية المستقيمة
            const bChamfer = 0.18;    // شطفة الزوايا العلوية المربعة

            // نقاط المقطع العرضي المربع (من اليمين السفلي -> اليمين العلوي -> السقف المسطح -> اليسار العلوي -> اليسار السفلي)
            const halfW = bWidth * 0.5;
            const topY = bWallHeight + bChamfer;
            const profilePts = [
                { x: halfW, y: 0.0 },
                { x: halfW, y: bWallHeight * 0.5 },
                { x: halfW, y: bWallHeight },
                { x: halfW - bChamfer, y: topY },
                { x: halfW * 0.45, y: topY + 0.02 },
                { x: 0, y: topY + 0.025 },
                { x: -halfW * 0.45, y: topY + 0.02 },
                { x: -halfW + bChamfer, y: topY },
                { x: -halfW, y: bWallHeight },
                { x: -halfW, y: bWallHeight * 0.5 },
                { x: -halfW, y: 0.0 }
            ];
            const segX = profilePts.length - 1;

            const vertices = [];
            const uvs = [];
            const indices = [];

            for (let iz = 0; iz <= segZ; iz++) {
                const v = iz / segZ;
                const z = (v - 0.5) * bLength;

                // ارتخاء طفيف جداً بين العوارض السقفية المربعة لإظهار واقعية القماش المشدود
                const bowFreq = v * Math.PI * 5;
                const sagBetweenBows = Math.abs(Math.sin(bowFreq)) * 0.025;

                for (let ix = 0; ix <= segX; ix++) {
                    const u = ix / segX;
                    const pt = profilePts[ix];
                    let x = pt.x;
                    let y = pt.y;

                    // تجاعيد شد القماش الطبيعية على الجوانب المستقيمة والسقف المسطح
                    const wrinkle = Math.sin(z * 7.0 + y * 4.5) * 0.015 + Math.cos(z * 13.0 - x * 2.5) * 0.008;
                    if (ix === 1 || ix === 2 || ix === segX - 1 || ix === segX - 2) {
                        x += Math.sign(x) * wrinkle;
                    }
                    if (ix >= 3 && ix <= segX - 3) {
                        y -= sagBetweenBows - wrinkle * 0.3;
                    }

                    vertices.push(x, y + 0.72, z);
                    uvs.push(u * 2, v * 3);
                }
            }

            for (let iz = 0; iz < segZ; iz++) {
                for (let ix = 0; ix < segX; ix++) {
                    const a = iz * (segX + 1) + ix;
                    const b = a + 1;
                    const c = (iz + 1) * (segX + 1) + ix;
                    const d = c + 1;
                    indices.push(a, c, b);
                    indices.push(b, c, d);
                }
            }

            boxyGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
            boxyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
            boxyGeo.setIndex(indices);
            boxyGeo.computeVertexNormals();

            const boxyCanopyMesh = new THREE.Mesh(boxyGeo, matTarpCanvas);
            boxyCanopyMesh.castShadow = true;
            boxyCanopyMesh.receiveShadow = true;
            cargoGroup.add(boxyCanopyMesh);

            // 6. أضلاع وحواف فولاذية خارجية مربعة حول المقصورة الخلفية (Square Structural Ribs & Corner Guards)
            [-2.36, -1.42, -0.47, 0.47, 1.42, 2.36].forEach(zRib => {
                // عمود جانبي أيمن وأيسر
                [-1.265, 1.265].forEach(xPost => {
                    const vPost = new THREE.Mesh(new THREE.BoxGeometry(0.03, bWallHeight, 0.045), matDarkOlive);
                    vPost.position.set(xPost, 0.72 + bWallHeight * 0.5, zRib);
                    cargoGroup.add(vPost);
                });

                // عارضة سقفية أفقية مربعة
                const topBeam = new THREE.Mesh(new THREE.BoxGeometry(bWidth - bChamfer * 1.9, 0.03, 0.045), matDarkOlive);
                topBeam.position.set(0, 0.72 + topY + 0.015, zRib);
                cargoGroup.add(topBeam);
            });

            // قضبان حماية علوية طولية على حواف السقف المربع (Longitudinal Roof Edge Rails)
            [-1.12, 1.12].forEach(xEdge => {
                const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 4.78), matChassisBlack);
                roofRail.position.set(xEdge, 0.72 + topY, 0);
                cargoGroup.add(roofRail);
            });

            // 7. الواجهة الأمامية والخلفية المربعة المغلقة للمقصورة الخلفية (Square Sealed End Panels)
            const endPanelShape = new THREE.Shape();
            endPanelShape.moveTo(-halfW, 0);
            endPanelShape.lineTo(-halfW, bWallHeight);
            endPanelShape.lineTo(-halfW + bChamfer, topY);
            endPanelShape.lineTo(halfW - bChamfer, topY);
            endPanelShape.lineTo(halfW, bWallHeight);
            endPanelShape.lineTo(halfW, 0);
            endPanelShape.closePath();

            const endPanelGeo = new THREE.ShapeGeometry(endPanelShape);

            // الستارة الخلفية المربعة مع نافذة تهوية صغيرة وأشرطة إبزيم معدنية
            const rearSquareFlap = new THREE.Mesh(endPanelGeo, matTarpCanvas);
            rearSquareFlap.position.set(0, 0.72, -2.37);
            rearSquareFlap.rotation.y = Math.PI;
            rearSquareFlap.castShadow = true;
            cargoGroup.add(rearSquareFlap);

            // نافذة خلفية مربعة معتمة في ستارة المقصورة الخلفية
            const rearWindowFrame = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.03), matChassisBlack);
            rearWindowFrame.position.set(0, 1.34, -2.375);
            cargoGroup.add(rearWindowFrame);

            const rearWindowGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.26), matGlass);
            rearWindowGlass.position.set(0, 1.34, -2.392);
            rearWindowGlass.rotation.y = Math.PI;
            cargoGroup.add(rearWindowGlass);

            // الستارة الأمامية المربعة المغلقة خلف الكابينة
            const frontSquareFlap = new THREE.Mesh(endPanelGeo, matTarpCanvas);
            frontSquareFlap.position.set(0, 0.72, 2.37);
            frontSquareFlap.castShadow = true;
            cargoGroup.add(frontSquareFlap);

            // أشرطة شد خلفية مع أبازيم معدنية (Heavy Tie-Down Straps & Buckles)
            [-0.78, -0.35, 0.35, 0.78].forEach(xStrap => {
                const strap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.98, 0.025), matChassisBlack);
                strap.position.set(xStrap, 1.22, -2.38);
                cargoGroup.add(strap);

                const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.045, 0.035), matGunmetal);
                buckle.position.set(xStrap, 0.85, -2.385);
                cargoGroup.add(buckle);
            });

            // مصباحا تحديد علويان أحمران في زوايا المقصورة الخلفية المربعة (Upper Rear Marker Lights)
            [-1.14, 1.14].forEach(xTopMarker => {
                const topMarker = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.045, 0.04), matRedTailLens);
                topMarker.position.set(xTopMarker, 0.72 + bWallHeight + 0.04, -2.38);
                cargoGroup.add(topMarker);
                tailLights.push(topMarker);
            });

            // سلم صعود خلفي قابل للطي على الجانب الأيمن من المؤخرة (Rear Access Ladder)
            const ladderGroup = new THREE.Group();
            ladderGroup.position.set(-0.98, 0.22, -2.41);
            [-0.14, 0.14].forEach(lx => {
                const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8), matChassisBlack);
                rail.position.x = lx;
                ladderGroup.add(rail);
            });
            [-0.22, 0, 0.22].forEach(ly => {
                const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.28, 8), matGunmetal);
                rung.rotation.z = Math.PI / 2;
                rung.position.y = ly;
                ladderGroup.add(rung);
            });
            cargoGroup.add(ladderGroup);

            // 8. المصد الخلفي الفولاذي، مصابيح الذيل المزدوجة، وخطاف السحب (Rear Bumper, Tail Lights & Pintle Hook)
            const rearBumperGroup = new THREE.Group();
            rearBumperGroup.position.set(0, 1.15, -4.68);
            truckGroup.add(rearBumperGroup);

            const rearCrossbeam = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.26, 0.18), matOlivePaint);
            rearCrossbeam.castShadow = true;
            rearBumperGroup.add(rearCrossbeam);

            // واقيات الطين الخلفية المطاطية (Mudflaps)
            [-0.95, 0.95].forEach(xFlap => {
                const mudflap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.54, 0.03), matChassisBlack);
                mudflap.position.set(xFlap, -0.34, 0.05);
                mudflap.castShadow = true;
                rearBumperGroup.add(mudflap);

                // مصابيح الذيل والمكابح الحمراء المزدوجة
                [-0.12, 0.12].forEach(xOffset => {
                    const lampBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.05, 16), matChassisBlack);
                    lampBezel.rotation.x = Math.PI / 2;
                    lampBezel.position.set(xFlap + xOffset, 0.02, -0.09);
                    rearBumperGroup.add(lampBezel);

                    const redLens = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.054, 0.02, 16), matRedTailLens);
                    redLens.rotation.x = Math.PI / 2;
                    redLens.position.set(xFlap + xOffset, 0.02, -0.11);
                    rearBumperGroup.add(redLens);
                    tailLights.push(redLens);
                });

                // مرابط السحب الخلفية (Rear Tow Shackles)
                const rearShackle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.022, 10, 18, Math.PI * 1.35), matGunmetal);
                rearShackle.position.set(xFlap * 0.45, -0.05, -0.13);
                rearShackle.rotation.z = Math.PI * 0.82;
                rearBumperGroup.add(rearShackle);
            });

            // خطاف السحب المركزي الثقيل (Heavy Pintle Hook)
            const pintleMount = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.14), matChassisBlack);
            pintleMount.position.set(0, -0.02, -0.12);
            rearBumperGroup.add(pintleMount);

            const pintleHook = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.025, 10, 16, Math.PI * 1.4), matGunmetal);
            pintleHook.position.set(0, -0.02, -0.22);
            pintleHook.rotation.y = Math.PI / 2;
            rearBumperGroup.add(pintleHook);

            // إضافة الشاحنة بالكامل إلى المشهد
            scene.add(truckGroup);
        }

        // ----------------------------------------------------------------------------
        // 4. نظام دخان العادم الديناميكي (Diesel Exhaust Smoke System)
        // ----------------------------------------------------------------------------
        function initExhaustParticles() {
            const smokeCanvas = document.createElement('canvas');
            smokeCanvas.width = 64;
            smokeCanvas.height = 64;
            const sCtx = smokeCanvas.getContext('2d');
            const grad = sCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
            grad.addColorStop(0, 'rgba(140, 145, 150, 0.55)');
            grad.addColorStop(1, 'rgba(140, 145, 150, 0)');
            sCtx.fillStyle = grad;
            sCtx.fillRect(0, 0, 64, 64);

            const smokeTex = new THREE.CanvasTexture(smokeCanvas);
            const smokeGeo = new THREE.PlaneGeometry(0.45, 0.45);

            for (let i = 0; i < 18; i++) {
                const mat = new THREE.MeshBasicMaterial({
                    map: smokeTex,
                    transparent: true,
                    depthWrite: false,
                    opacity: 0.25,
                    side: THREE.DoubleSide
                });
                const p = new THREE.Mesh(smokeGeo, mat);
                p.userData = {
                    life: i / 18,
                    speedY: 1.1 + Math.random() * 0.5,
                    speedZ: -0.7 - Math.random() * 0.4,
                    driftX: (Math.random() - 0.5) * 0.25
                };
                resetSmokeParticle(p);
                scene.add(p);
                exhaustSmokeParticles.push(p);
            }
        }

        function resetSmokeParticle(p) {
            p.position.set(1.36, 4.08, 0.28);
            p.scale.set(0.5, 0.5, 0.5);
            p.material.opacity = state.engineRunning ? 0.28 : 0;
        }

        function updateExhaustParticles(dt) {
            exhaustSmokeParticles.forEach(p => {
                if (!state.engineRunning) {
                    p.material.opacity = Math.max(0, p.material.opacity - dt * 0.5);
                    return;
                }
                p.userData.life += dt * 0.85;
                if (p.userData.life >= 1.0) {
                    p.userData.life = 0;
                    resetSmokeParticle(p);
                } else {
                    const t = p.userData.life;
                    p.position.y += p.userData.speedY * dt;
                    p.position.z += p.userData.speedZ * dt;
                    p.position.x += p.userData.driftX * dt;
                    const s = 0.5 + t * 2.6;
                    p.scale.set(s, s, s);
                    p.material.opacity = (1 - t) * 0.25;
                }
            });
        }

        // ----------------------------------------------------------------------------
        // 5. تهيئة المشهد، الإضاءة السينمائية، والأرضية العاكسة
        // ----------------------------------------------------------------------------
        function initScene() {
            const container = document.getElementById('canvas-container');

            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x13161a);
            scene.fog = new THREE.FogExp2(0x13161a, 0.018);

            camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 150);
            camera.position.set(8.2, 3.6, 8.6);

            renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
            renderer.setSize(window.innerWidth, window.innerHeight);
            renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.12;
            container.appendChild(renderer.domElement);

            // تفعيل الانعكاس البيئي الواقعي
            envTexture = createStudioEnvironment(renderer);
            scene.environment = envTexture;

            // أدوات التحكم التفاعلية بالماوس واللمس
            controls = new THREE.OrbitControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.dampingFactor = 0.06;
            controls.target.set(0, 1.65, 0.1);
            controls.minDistance = 4.2;
            controls.maxDistance = 24.0;
            controls.maxPolarAngle = Math.PI / 2 - 0.02; // منع الكاميرا من النزول تحت الأرض

            // توليد الخامات وبناء الشاحنة
            const textures = createProceduralTextures();
            buildM1070Truck(textures);
            initExhaustParticles();

            // الأرضية الأسفلتية الواقعية التي تعكس أضواء الشاحنة
            const groundGeo = new THREE.CircleGeometry(65, 64);
            groundGeo.rotateX(-Math.PI / 2);
            const groundMat = new THREE.MeshStandardMaterial({
                map: textures.groundMap,
                roughnessMap: textures.groundMap,
                roughness: 0.52,
                metalness: 0.18
            });
            groundMesh = new THREE.Mesh(groundGeo, groundMat);
            groundMesh.receiveShadow = true;
            scene.add(groundMesh);

            // حواجز خرسانية عسكرية خفيفة في الخلفية لإظهار انعكاس أضواء الشاحنة عليها
            const barrierMat = new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.85 });
            [-6.5, -3.2, 0, 3.2, 6.5].forEach(bx => {
                const barrier = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.85, 0.55), barrierMat);
                barrier.position.set(bx, 0.425, 13.5);
                barrier.castShadow = true;
                barrier.receiveShadow = true;
                scene.add(barrier);
            });

            // نظام الإضاءة الاستوديو / الخارجي
            hemiLight = new THREE.HemisphereLight(0xdbe6f5, 0x262924, 0.85);
            scene.add(hemiLight);

            dirLight = new THREE.DirectionalLight(0xfff5e6, 2.2);
            dirLight.position.set(10, 16, 12);
            dirLight.castShadow = true;
            dirLight.shadow.mapSize.width = 2048;
            dirLight.shadow.mapSize.height = 2048;
            dirLight.shadow.camera.near = 2;
            dirLight.shadow.camera.far = 45;
            const d = 9;
            dirLight.shadow.camera.left = -d;
            dirLight.shadow.camera.right = d;
            dirLight.shadow.camera.top = d;
            dirLight.shadow.camera.bottom = -d;
            dirLight.shadow.bias = -0.0004;
            scene.add(dirLight);

            // إضاءة حافة خلفية (Rim Light) لإبراز تفاصيل القماش والإطارات
            rimLight = new THREE.DirectionalLight(0x88aadd, 1.1);
            rimLight.position.set(-10, 8, -12);
            scene.add(rimLight);

            // إخفاء شاشة التحميل بعد اكتمال البناء
            const loader = document.getElementById('loader');
            if (loader) {
                setTimeout(() => {
                    loader.style.opacity = '0';
                    setTimeout(() => loader.remove(), 500);
                }, 200);
            }

            window.addEventListener('resize', onWindowResize);
        }

        // ----------------------------------------------------------------------------
        // 6. وظائف التحكم التفاعلية (الإضاءة، الكاميرا، الوضع الليلي، المحرك)
        // ----------------------------------------------------------------------------
        function toggleHeadlights() {
            state.headlightsOn = !state.headlightsOn;
            const btn = document.getElementById('btn-headlights');
            const ind = document.getElementById('ind-headlights');

            headlights.forEach(lens => {
                lens.material.emissiveIntensity = state.headlightsOn ? 1.9 : 0.0;
            });

            // التحكم في الكشافات الأمامية (أول عنصرين في headlightBeams)
            headlightBeams[0].visible = state.headlightsOn;
            headlightBeams[1].visible = state.headlightsOn;

            btn.classList.toggle('active', state.headlightsOn);
            ind.style.opacity = state.headlightsOn ? '1' : '0.25';
        }

        function toggleMarkers() {
            state.markersOn = !state.markersOn;
            const btn = document.getElementById('btn-markers');
            const ind = document.getElementById('ind-markers');

            markerLights.forEach(m => {
                m.material.emissiveIntensity = state.markersOn ? 1.8 : 0.0;
            });
            tailLights.forEach(t => {
                t.material.emissiveIntensity = state.markersOn ? 1.9 : 0.0;
            });

            btn.classList.toggle('active', state.markersOn);
            ind.style.opacity = state.markersOn ? '1' : '0.25';
        }

        function toggleNightMode() {
            state.nightMode = !state.nightMode;
            const btn = document.getElementById('btn-night');
            const ind = document.getElementById('ind-night');

            if (state.nightMode) {
                scene.background.setHex(0x05070a);
                scene.fog.color.setHex(0x05070a);
                dirLight.intensity = 0.25;
                hemiLight.intensity = 0.2;
                rimLight.intensity = 0.45;
                // إضاءة ليلية هادئة وطبيعية تضيء الأمام بوضوح دون سطوع مبالغ فيه
                headlightBeams[0].intensity = 4.6;
                headlightBeams[1].intensity = 4.6;
            } else {
                scene.background.setHex(0x13161a);
                scene.fog.color.setHex(0x13161a);
                dirLight.intensity = 2.2;
                hemiLight.intensity = 0.85;
                rimLight.intensity = 1.1;
                headlightBeams[0].intensity = 2.2;
                headlightBeams[1].intensity = 2.2;
            }

            btn.classList.toggle('active', state.nightMode);
            ind.style.boxShadow = state.nightMode ? '0 0 8px #818cf8' : 'none';
        }

        function toggleEngine() {
            state.engineRunning = !state.engineRunning;
            const btn = document.getElementById('btn-engine');
            const ind = document.getElementById('ind-engine');
            btn.classList.toggle('active', state.engineRunning);
            ind.style.opacity = state.engineRunning ? '1' : '0.25';
        }

        // الانتقال السلس بين زوايا الكاميرا المطابقة للصورة المرجعية
        let targetCamPos = null;
        let targetLookAt = null;

        function setCameraView(view) {
            document.querySelectorAll('[id^="cam-"]').forEach(b => b.classList.remove('active'));
            document.getElementById('cam-' + view).classList.add('active');

            switch (view) {
                case 'hero':
                    targetCamPos = new THREE.Vector3(8.2, 3.6, 8.6);
                    targetLookAt = new THREE.Vector3(0, 1.65, 0.1);
                    break;
                case 'front':
                    targetCamPos = new THREE.Vector3(0, 2.2, 10.5);
                    targetLookAt = new THREE.Vector3(0, 1.85, 0);
                    break;
                case 'side':
                    targetCamPos = new THREE.Vector3(11.8, 2.3, 0);
                    targetLookAt = new THREE.Vector3(0, 1.85, 0);
                    break;
                case 'rear':
                    targetCamPos = new THREE.Vector3(0, 2.3, -10.5);
                    targetLookAt = new THREE.Vector3(0, 1.85, 0);
                    break;
                case 'top':
                    targetCamPos = new THREE.Vector3(0.01, 13.5, 0);
                    targetLookAt = new THREE.Vector3(0, 1.2, 0);
                    break;
            }
        }

        function onWindowResize() {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }

        // ----------------------------------------------------------------------------
        // 7. حلقة التحريك الرئيسية (Animation Loop)
        // ----------------------------------------------------------------------------
        function animate() {
            requestAnimationFrame(animate);

            const dt = state.clock.getDelta();
            const elapsed = state.clock.getElapsedTime();

            // اهتزاز محرك الديزل الثقيل الواقعي (Idle Engine Vibration)
            if (truckGroup && state.engineRunning) {
                truckGroup.position.y = Math.sin(elapsed * 42) * 0.0035;
                truckGroup.rotation.z = Math.cos(elapsed * 21) * 0.0012;
            } else if (truckGroup) {
                truckGroup.position.y = 0;
                truckGroup.rotation.z = 0;
            }

            // تحديث دخان العادم
            updateExhaustParticles(dt);

            // تحريك الكاميرا بسلاسة عند اختيار زاوية عرض
            if (targetCamPos && targetLookAt) {
                camera.position.lerp(targetCamPos, 0.08);
                controls.target.lerp(targetLookAt, 0.08);
                if (camera.position.distanceTo(targetCamPos) < 0.05) {
                    targetCamPos = null;
                    targetLookAt = null;
                }
            }

            controls.update();
            renderer.render(scene, camera);
        }

        // بدء التشغيل عند اكتمال تحميل الصفحة
        window.onload = function () {
            try {
                initScene();
                animate();
            } catch (err) {
                console.error('Error initializing M1070 HETS 3D:', err);
                const loader = document.getElementById('loader');
                if (loader) loader.remove();
            }
        };       loader.style.opacity = '0';
                    setTimeout(() => loader.remove(), 500);
                }, 200);
            }

            window.addEventListener('resize', onWindowResize);
        }

        // ----------------------------------------------------------------------------
        // 6. وظائف التحكم التفاعلية (الإضاءة، الكاميرا، الوضع الليلي، المحرك)
        // ----------------------------------------------------------------------------
        function toggleHeadlights() {
            state.headlightsOn = !state.headlightsOn;
            const btn = document.getElementById('btn-headlights');
            const ind = document.getElementById('ind-headlights');

            headlights.forEach(lens => {
                lens.material.emissiveIntensity = state.headlightsOn ? 1.9 : 0.0;
            });

            // التحكم في الكشافات الأمامية (أول عنصرين في headlightBeams)
            headlightBeams[0].visible = state.headlightsOn;
            headlightBeams[1].visible = state.headlightsOn;

            btn.classList.toggle('active', state.headlightsOn);
            ind.style.opacity = state.headlightsOn ? '1' : '0.25';
        }

        function toggleMarkers() {
            state.markersOn = !state.markersOn;
            const btn = document.getElementById('btn-markers');
            const ind = document.getElementById('ind-markers');

            markerLights.forEach(m => {
                m.material.emissiveIntensity = state.markersOn ? 1.8 : 0.0;
            });
            tailLights.forEach(t => {
                t.material.emissiveIntensity = state.markersOn ? 1.9 : 0.0;
            });

            btn.classList.toggle('active', state.markersOn);
            ind.style.opacity = state.markersOn ? '1' : '0.25';
        }

        function toggleNightMode() {
            state.nightMode = !state.nightMode;
            const btn = document.getElementById('btn-night');
            const ind = document.getElementById('ind-night');

            if (state.nightMode) {
                scene.background.setHex(0x05070a);
                scene.fog.color.setHex(0x05070a);
                dirLight.intensity = 0.25;
                hemiLight.intensity = 0.2;
                rimLight.intensity = 0.45;
                // إضاءة ليلية هادئة وطبيعية تضيء الأمام بوضوح دون سطوع مبالغ فيه
                headlightBeams[0].intensity = 4.6;
                headlightBeams[1].intensity = 4.6;
            } else {
                scene.background.setHex(0x13161a);
                scene.fog.color.setHex(0x13161a);
                dirLight.intensity = 2.2;
                hemiLight.intensity = 0.85;
                rimLight.intensity = 1.1;
                headlightBeams[0].intensity = 2.2;
                headlightBeams[1].intensity = 2.2;
            }

            btn.classList.toggle('active', state.nightMode);
            ind.style.boxShadow = state.nightMode ? '0 0 8px #818cf8' : 'none';
        }

        function toggleEngine() {
            state.engineRunning = !state.engineRunning;
            const btn = document.getElementById('btn-engine');
            const ind = document.getElementById('ind-engine');
            btn.classList.toggle('active', state.engineRunning);
            ind.style.opacity = state.engineRunning ? '1' : '0.25';
        }

        // الانتقال السلس بين زوايا الكاميرا المطابقة للصورة المرجعية
        let targetCamPos = null;
        let targetLookAt = null;

        function setCameraView(view) {
            document.querySelectorAll('[id^="cam-"]').forEach(b => b.classList.remove('active'));
            document.getElementById('cam-' + view).classList.add('active');

            switch (view) {
                case 'hero':
                    targetCamPos = new THREE.Vector3(8.2, 3.6, 8.6);
                    targetLookAt = new THREE.Vector3(0, 1.65, 0.1);
                    break;
                case 'front':
                    targetCamPos = new THREE.Vector3(0, 2.2, 10.5);
                    targetLookAt = new THREE.Vector3(0, 1.85, 0);
                    break;
                case 'side':
                    targetCamPos = new THREE.Vector3(11.8, 2.3, 0);
                    targetLookAt = new THREE.Vector3(0, 1.85, 0);
                    break;
                case 'rear':
                    targetCamPos = new THREE.Vector3(0, 2.3, -10.5);
                    targetLookAt = new THREE.Vector3(0, 1.85, 0);
                    break;
                case 'top':
                    targetCamPos = new THREE.Vector3(0.01, 13.5, 0);
                    targetLookAt = new THREE.Vector3(0, 1.2, 0);
                    break;
            }
        }

        function onWindowResize() {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        }

        // ----------------------------------------------------------------------------
        // 7. حلقة التحريك الرئيسية (Animation Loop)
        // ----------------------------------------------------------------------------
        function animate() {
            requestAnimationFrame(animate);

            const dt = state.clock.getDelta();
            const elapsed = state.clock.getElapsedTime();

            // اهتزاز محرك الديزل الثقيل الواقعي (Idle Engine Vibration)
            if (truckGroup && state.engineRunning) {
                truckGroup.position.y = Math.sin(elapsed * 42) * 0.0035;
                truckGroup.rotation.z = Math.cos(elapsed * 21) * 0.0012;
            } else if (truckGroup) {
                truckGroup.position.y = 0;
                truckGroup.rotation.z = 0;
            }

            // تحديث دخان العادم
            updateExhaustParticles(dt);

            // تحريك الكاميرا بسلاسة عند اختيار زاوية عرض
            if (targetCamPos && targetLookAt) {
                camera.position.lerp(targetCamPos, 0.08);
                controls.target.lerp(targetLookAt, 0.08);
                if (camera.position.distanceTo(targetCamPos) < 0.05) {
                    targetCamPos = null;
                    targetLookAt = null;
                }
            }

            controls.update();
            renderer.render(scene, camera);
        }

        // بدء التشغيل عند اكتمال تحميل الصفحة
        window.onload = function () {
            try {
                initScene();
                animate();
            } catch (err) {
                console.error('Error initializing M1070 HETS 3D:', err);
                const loader = document.getElementById('loader');
                if (loader) loader.remove();
            }
        };
    </script>
</body>
</html>