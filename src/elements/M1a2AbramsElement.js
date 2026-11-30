// src/elements/m1a2Abrams/M1a2AbramsElement.js
import * as THREE from 'three';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

function createFallbackTexture(hexColor) {
  const data = new Uint8Array([
    parseInt(hexColor.slice(1, 3), 16),
    parseInt(hexColor.slice(3, 5), 16),
    parseInt(hexColor.slice(5, 7), 16),
    255,
  ]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

function createCarcTexture(tracker, baseHex, variance) {
  if (typeof document === 'undefined') {
    return tracker.trackTex(createFallbackTexture(baseHex));
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  const img = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * variance;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  // Subtle weathering streaks & chipping
  ctx.fillStyle = 'rgba(25, 24, 18, 0.06)';
  for (let i = 0; i < 32; i++) {
    ctx.fillRect(
      Math.random() * 256,
      Math.random() * 256,
      2 + Math.random() * 5,
      10 + Math.random() * 40
    );
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.encoding = THREE.sRGBEncoding;
  return tracker.trackTex(tex);
}

function createBumpTexture(tracker, baseGray, variance) {
  if (typeof document === 'undefined') {
    return tracker.trackTex(createFallbackTexture('#808080'));
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = `rgb(${baseGray},${baseGray},${baseGray})`;
  ctx.fillRect(0, 0, 256, 256);
  const img = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * variance;
    const v = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(35,35,35,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 248);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tracker.trackTex(tex);
}

function createGrilleTexture(tracker) {
  if (typeof document === 'undefined') {
    return tracker.trackTex(createFallbackTexture('#141614'));
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#141614';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#4c5338';
  ctx.lineWidth = 5;
  for (let y = 0; y < 256; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#2d3223';
  ctx.lineWidth = 3;
  for (let x = 0; x < 256; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.encoding = THREE.sRGBEncoding;
  return tracker.trackTex(tex);
}

export function createM1a2AbramsElement(manifest) {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let abrams = null;
  let chassisGroup = null;
  let turretGroup = null;
  let gunPivot = null;
  let barrelRecoilGroup = null;
  let muzzleOrigin = null;
  let muzzleLight = null;
  let flashGroup = null;
  let flashCoreMat = null;
  let flashOuterMat = null;
  let shockMat = null;
  let shockRing = null;
  let tracerMesh = null;
  let smokePool = [];
  let headlightMeshes = [];
  let taillightMeshes = [];
  let matRef = null;
  let meshCount = 0;

  const fireState = {
    recoil: 0,
    pitch: 0,
    pitchVel: 0,
    roll: 0,
    rollVel: 0,
    flashLife: 0,
    tracerActive: false,
    tracerPos: new THREE.Vector3(),
    tracerDir: new THREE.Vector3(),
    tracerLife: 0,
  };

  let lastEvaluatedTime = 0;
  const CYCLE_DURATION = manifest.animation?.durationSeconds ?? 4.5;
  const AUTO_FIRE_OFFSET = 0.4;

  function spawnPuff(pos, vel, scale0, grow, maxLife, opacity) {
    for (let i = 0; i < smokePool.length; i++) {
      const p = smokePool[i];
      if (p.life <= 0) {
        p.life = 1.0;
        p.maxLife = maxLife;
        p.scale0 = scale0;
        p.grow = grow;
        p.mesh.position.copy(pos);
        p.mesh.scale.setScalar(scale0);
        p.vel.copy(vel);
        p.mesh.material.opacity = opacity;
        p.mesh.visible = true;
        break;
      }
    }
  }

  function fire120mm(atTime) {
    fireState.recoil = 0.36;
    fireState.flashLife = 1.0;

    const tAngle = turretGroup ? turretGroup.rotation.y : 0;
    fireState.pitchVel = -0.14 * Math.cos(tAngle);
    fireState.rollVel = 0.09 * Math.sin(tAngle);

    const rand = (k) => {
      const x = Math.sin((atTime * 19.37 + k) * 91.3458 + 13.71) * 43758.5453;
      return x - Math.floor(x);
    };

    if (muzzleOrigin && tracerMesh && flashGroup && shockRing && muzzleLight) {
      abrams?.updateMatrixWorld(true);
      const mPos = new THREE.Vector3();
      muzzleOrigin.getWorldPosition(mPos);
      const mQuat = new THREE.Quaternion();
      muzzleOrigin.getWorldQuaternion(mQuat);
      const mDir = new THREE.Vector3(0, 0, 1).applyQuaternion(mQuat).normalize();

      fireState.tracerActive = true;
      fireState.tracerLife = 0.65;
      fireState.tracerPos.copy(mPos);
      fireState.tracerDir.copy(mDir);
      tracerMesh.position.copy(mPos);
      tracerMesh.quaternion.copy(mQuat);
      tracerMesh.rotateX(Math.PI / 2);
      tracerMesh.visible = true;

      for (let i = 0; i < 7; i++) {
        const v = mDir.clone().multiplyScalar(2.4 + rand(i * 4 + 1) * 2.2);
        v.x += (rand(i * 4 + 2) - 0.5) * 1.4;
        v.y += 0.4 + rand(i * 4 + 3) * 0.8;
        v.z += (rand(i * 4 + 4) - 0.5) * 1.4;
        spawnPuff(
          mPos,
          v,
          0.7 + rand(i * 7 + 1) * 0.4,
          3.2,
          1.3 + rand(i * 7 + 2) * 0.5,
          0.52
        );
      }

      const groundCenter = new THREE.Vector3(mPos.x * 0.85, 0.12, mPos.z * 0.85);
      for (let d = 0; d < 12; d++) {
        const ang = rand(100 + d * 5 + 1) * Math.PI * 2;
        const r = 0.4 + rand(100 + d * 5 + 2) * 1.8;
        const dPos = new THREE.Vector3(
          groundCenter.x + Math.cos(ang) * r,
          0.08 + rand(100 + d * 5 + 3) * 0.14,
          groundCenter.z + Math.sin(ang) * r
        );
        const dVel = new THREE.Vector3(
          Math.cos(ang) * (1.8 + rand(100 + d * 5 + 4) * 2.2),
          0.55 + rand(100 + d * 5 + 5) * 0.85,
          Math.sin(ang) * (1.8 + rand(200 + d * 5 + 1) * 2.2)
        );
        spawnPuff(
          dPos,
          dVel,
          0.85 + rand(200 + d * 5 + 2) * 0.5,
          3.8,
          1.5 + rand(200 + d * 5 + 3) * 0.7,
          0.38
        );
      }

      flashGroup.rotation.z = rand(500) * Math.PI * 2;
      flashGroup.scale.setScalar(1.0 + rand(501) * 0.35);
      shockRing.scale.setScalar(0.5);
      flashGroup.visible = true;
      muzzleLight.intensity = 34.0;
    }
  }

  function stepSimulation(deltaSeconds, elapsedSeconds, env) {
    if (tracker.isDisposed() || !abrams) return;

    const turretDeg = manifest.settings?.turretDeg ?? 0;
    const elevDeg = manifest.settings?.elevDeg ?? 0;
    const lightsOn = manifest.settings?.lightsOn ?? true;
    const autoFire = manifest.settings?.autoFire ?? false;

    const dt = Math.max(0, Math.min(0.05, deltaSeconds));

    if (autoFire && dt > 0) {
      const prevCycle = Math.floor((elapsedSeconds - dt - AUTO_FIRE_OFFSET) / CYCLE_DURATION);
      const currCycle = Math.floor((elapsedSeconds - AUTO_FIRE_OFFSET) / CYCLE_DURATION);
      if (currCycle > prevCycle && elapsedSeconds >= AUTO_FIRE_OFFSET) {
        fire120mm(elapsedSeconds);
      }
    }

    if (dt > 0) {
      if (fireState.recoil > 0.0005) {
        fireState.recoil *= Math.pow(0.0015, dt);
      } else {
        fireState.recoil = 0;
      }

      if (
        Math.abs(fireState.pitch) > 0.0002 ||
        Math.abs(fireState.pitchVel) > 0.0002 ||
        Math.abs(fireState.roll) > 0.0002 ||
        Math.abs(fireState.rollVel) > 0.0002
      ) {
        const k = 28.0;
        const damp = 6.8;
        const ax = -k * fireState.pitch - damp * fireState.pitchVel;
        const az = -k * fireState.roll - damp * fireState.rollVel;
        fireState.pitchVel += ax * dt;
        fireState.pitch += fireState.pitchVel * dt;
        fireState.rollVel += az * dt;
        fireState.roll += fireState.rollVel * dt;
      } else {
        fireState.pitch = 0;
        fireState.pitchVel = 0;
        fireState.roll = 0;
        fireState.rollVel = 0;
      }

      if (fireState.flashLife > 0) {
        fireState.flashLife = Math.max(0, fireState.flashLife - dt * 9.0);
      }

      if (fireState.tracerActive) {
        fireState.tracerLife -= dt;
        fireState.tracerPos.addScaledVector(fireState.tracerDir, 95 * dt);
        if (fireState.tracerLife <= 0) {
          fireState.tracerActive = false;
        }
      }

      for (let i = 0; i < smokePool.length; i++) {
        const p = smokePool[i];
        if (p.life > 0) {
          p.life -= dt / p.maxLife;
          if (p.life <= 0) {
            p.life = 0;
            p.mesh.visible = false;
          } else {
            p.mesh.position.addScaledVector(p.vel, dt);
            p.vel.multiplyScalar(Math.pow(0.22, dt));
            const prog = 1 - p.life;
            p.mesh.scale.setScalar(p.scale0 + prog * p.grow);
            p.mesh.material.opacity = 0.44 * p.life * p.life;
          }
        }
      }
    }

    if (barrelRecoilGroup) {
      barrelRecoilGroup.position.z = -fireState.recoil;
    }

    if (chassisGroup) {
      chassisGroup.rotation.x = fireState.pitch;
      chassisGroup.rotation.z = fireState.roll;
    }

    if (turretGroup) {
      turretGroup.rotation.y = THREE.MathUtils.degToRad(-turretDeg);
      turretGroup.rotation.x = fireState.pitch * 0.95;
      turretGroup.rotation.z = fireState.roll * 0.95;
    }

    if (gunPivot) {
      gunPivot.rotation.x = THREE.MathUtils.degToRad(-elevDeg);
    }

    if (
      flashGroup &&
      muzzleLight &&
      flashCoreMat &&
      flashOuterMat &&
      shockMat &&
      shockRing
    ) {
      if (fireState.flashLife > 0.01) {
        const f = fireState.flashLife;
        flashGroup.visible = true;
        muzzleLight.intensity = 34.0 * f * f;
        flashCoreMat.opacity = 0.95 * f;
        flashOuterMat.opacity = 0.85 * f;
        shockMat.opacity = 0.7 * f;
        shockRing.scale.setScalar(0.5 + (1 - f) * 4.5);
      } else {
        flashGroup.visible = false;
        muzzleLight.intensity = 0;
      }
    }

    if (tracerMesh) {
      if (fireState.tracerActive) {
        tracerMesh.visible = true;
        tracerMesh.position.copy(fireState.tracerPos);
      } else {
        tracerMesh.visible = false;
      }
    }

    if (matRef) {
      const effectiveLightsOn =
        lightsOn ||
        (env && typeof env.nightFactor === 'number' && env.nightFactor > 0.5);
      headlightMeshes.forEach((m) => {
        m.material = effectiveLightsOn ? matRef.headlightOn : matRef.headlightOff;
      });
      taillightMeshes.forEach((m) => {
        m.material = effectiveLightsOn ? matRef.taillightOn : matRef.taillightOff;
      });
    }

    lastEvaluatedTime = elapsedSeconds;
  }

  return {
    id: manifest.id,

    build(ctx) {
      smokePool = [];
      headlightMeshes = [];
      taillightMeshes = [];

      const carcMap = createCarcTexture(tracker, '#4c5436', 18);
      const carcDarkMap = createCarcTexture(tracker, '#383f28', 14);
      const carcBump = createBumpTexture(tracker, 128, 26);
      const rubberMap = createCarcTexture(tracker, '#16181a', 8);
      const packMap = createCarcTexture(tracker, '#3b422c', 16);

      const MAT = {
        oliveHull: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: carcMap,
            bumpMap: carcBump,
            bumpScale: 0.012,
            color: 0xffffff,
            roughness: 0.68,
            metalness: 0.18,
          })
        ),
        oliveArmor: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: carcMap,
            bumpMap: carcBump,
            bumpScale: 0.015,
            color: 0xf2f4eb,
            roughness: 0.64,
            metalness: 0.2,
          })
        ),
        oliveDark: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: carcDarkMap,
            bumpMap: carcBump,
            bumpScale: 0.01,
            color: 0xffffff,
            roughness: 0.74,
            metalness: 0.24,
          })
        ),
        steelDark: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x242729,
            roughness: 0.44,
            metalness: 0.78,
          })
        ),
        shackleSteel: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x9ca2a6,
            roughness: 0.35,
            metalness: 0.86,
          })
        ),
        rubber: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: rubberMap,
            color: 0xffffff,
            roughness: 0.94,
            metalness: 0.02,
          })
        ),
        grille: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: createGrilleTexture(tracker),
            roughness: 0.65,
            metalness: 0.55,
          })
        ),
        opticBlue: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x1d5f94,
            emissive: 0x0a2540,
            emissiveIntensity: 0.55,
            roughness: 0.12,
            metalness: 0.9,
          })
        ),
        packCanvas: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: packMap,
            color: 0xffffff,
            roughness: 0.92,
            metalness: 0.02,
          })
        ),
        brassBelt: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xb89642,
            roughness: 0.35,
            metalness: 0.8,
          })
        ),
        boreBlack: tracker.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x050505,
          })
        ),
        headlightOn: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xfff8e6,
            emissive: 0xfff2cc,
            emissiveIntensity: 2.2,
            roughness: 0.15,
            metalness: 0.2,
          })
        ),
        headlightOff: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xcfd6dc,
            emissive: 0x000000,
            roughness: 0.2,
            metalness: 0.6,
          })
        ),
        taillightOn: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0xff2a1f,
            emissive: 0xe61910,
            emissiveIntensity: 2.4,
            roughness: 0.2,
            metalness: 0.2,
          })
        ),
        taillightOff: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x5c1410,
            emissive: 0x000000,
            roughness: 0.3,
            metalness: 0.3,
          })
        ),
      };
      matRef = MAT;

      function createTowShackle() {
        const g = new THREE.Group();
        const lug = new THREE.Mesh(
          tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.14, 0.13)),
          MAT.oliveDark
        );
        g.add(lug);
        const pin = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10)),
          MAT.shackleSteel
        );
        pin.rotation.z = Math.PI / 2;
        pin.position.set(0, -0.02, 0.05);
        g.add(pin);
        const bow = new THREE.Mesh(
          tracker.trackGeo(
            new THREE.TorusGeometry(0.072, 0.022, 10, 18, Math.PI * 1.35)
          ),
          MAT.shackleSteel
        );
        bow.rotation.y = Math.PI / 2;
        bow.rotation.z = -Math.PI * 0.675;
        bow.position.set(0, -0.09, 0.06);
        g.add(bow);
        return g;
      }

      abrams = new THREE.Group();
      chassisGroup = new THREE.Group();
      abrams.add(chassisGroup);

      // 3A. LOWER TUB & UPPER GLACIS HULL
      const hullShape = new THREE.Shape();
      hullShape.moveTo(-3.65, 0.48);
      hullShape.lineTo(2.92, 0.46);
      hullShape.lineTo(3.86, 0.96);
      hullShape.lineTo(1.85, 1.34);
      hullShape.lineTo(-3.92, 1.44);
      hullShape.lineTo(-3.95, 0.72);
      hullShape.closePath();

      const hullCoreGeo = tracker.trackGeo(
        new THREE.ExtrudeGeometry(hullShape, {
          depth: 2.28,
          bevelEnabled: true,
          bevelThickness: 0.025,
          bevelSize: 0.025,
          bevelSegments: 2,
        })
      );
      hullCoreGeo.translate(0, 0, -1.14);
      hullCoreGeo.rotateY(-Math.PI / 2);
      const hullCore = new THREE.Mesh(hullCoreGeo, MAT.oliveHull);
      chassisGroup.add(hullCore);

      const sponsonShape = new THREE.Shape();
      sponsonShape.moveTo(-3.92, 0.96);
      sponsonShape.lineTo(3.84, 0.96);
      sponsonShape.lineTo(3.65, 1.24);
      sponsonShape.lineTo(1.85, 1.34);
      sponsonShape.lineTo(-3.92, 1.44);
      sponsonShape.closePath();

      const sponsonGeo = tracker.trackGeo(
        new THREE.ExtrudeGeometry(sponsonShape, {
          depth: 0.68,
          bevelEnabled: true,
          bevelThickness: 0.02,
          bevelSize: 0.02,
          bevelSegments: 2,
        })
      );
      sponsonGeo.translate(0, 0, -0.34);
      sponsonGeo.rotateY(-Math.PI / 2);

      [-1, 1].forEach((side) => {
        const wing = new THREE.Mesh(sponsonGeo, MAT.oliveHull);
        wing.position.set(side * 1.45, 0, 0);
        chassisGroup.add(wing);
      });

      const driverStation = new THREE.Group();
      driverStation.position.set(0, 1.33, 2.02);
      const driverHatch = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.68, 0.07, 0.56)),
        MAT.oliveArmor
      );
      driverStation.add(driverHatch);

      const periHoodGeo = tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.07, 0.12));
      const periGlassGeo = tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.04, 0.02));
      [-0.19, 0, 0.19].forEach((px) => {
        const peri = new THREE.Mesh(periHoodGeo, MAT.oliveDark);
        peri.position.set(px, 0.05, 0.2);
        const glass = new THREE.Mesh(periGlassGeo, MAT.opticBlue);
        glass.position.set(0, 0, 0.058);
        peri.add(glass);
        driverStation.add(peri);
      });
      chassisGroup.add(driverStation);

      const capGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 12));
      const liftEyeGeo = tracker.trackGeo(new THREE.TorusGeometry(0.045, 0.014, 8, 14));
      liftEyeGeo.rotateY(Math.PI / 2);

      [-0.85, 0.85].forEach((gx) => {
        const cap = new THREE.Mesh(capGeo, MAT.oliveDark);
        cap.position.set(gx, 1.24, 2.55);
        chassisGroup.add(cap);

        const liftEye = new THREE.Mesh(liftEyeGeo, MAT.oliveDark);
        liftEye.position.set(gx * 1.48, 1.24, 3.35);
        chassisGroup.add(liftEye);
      });

      const glacisRib = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(1.15, 0.03, 0.65)),
        MAT.oliveDark
      );
      glacisRib.rotation.x = 0.19;
      glacisRib.position.set(0, 1.19, 2.75);
      chassisGroup.add(glacisRib);

      [-0.76, 0.76].forEach((sx) => {
        const shackle = createTowShackle();
        shackle.position.set(sx, 0.74, 3.44);
        shackle.rotation.x = -0.35;
        chassisGroup.add(shackle);
      });

      const hlBoxGeo = tracker.trackGeo(new THREE.BoxGeometry(0.38, 0.16, 0.14));
      const hlGuardGeo = tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.016, 0.12));

      [-1, 1].forEach((side) => {
        const hlGroup = new THREE.Group();
        hlGroup.position.set(side * 1.38, 1.12, 3.68);
        const box = new THREE.Mesh(hlBoxGeo, MAT.oliveDark);
        hlGroup.add(box);

        [-0.09, 0.09].forEach((lx, idx) => {
          const r = idx === 0 ? 0.055 : 0.045;
          const rimGeo = tracker.trackGeo(
            new THREE.CylinderGeometry(r + 0.01, r + 0.01, 0.04, 14)
          );
          rimGeo.rotateX(Math.PI / 2);
          const rim = new THREE.Mesh(rimGeo, MAT.steelDark);
          rim.position.set(lx, 0, 0.065);
          hlGroup.add(rim);

          const lensGeo = tracker.trackGeo(new THREE.CylinderGeometry(r, r, 0.045, 14));
          lensGeo.rotateX(Math.PI / 2);
          const lens = new THREE.Mesh(lensGeo, MAT.headlightOn);
          lens.position.set(lx, 0, 0.07);
          hlGroup.add(lens);
          headlightMeshes.push(lens);
        });

        const gTop = new THREE.Mesh(hlGuardGeo, MAT.steelDark);
        gTop.position.set(0, 0.09, 0.05);
        hlGroup.add(gTop);
        const gBot = new THREE.Mesh(hlGuardGeo, MAT.steelDark);
        gBot.position.set(0, -0.09, 0.05);
        hlGroup.add(gBot);
        chassisGroup.add(hlGroup);
      });

      const deckGrilleFrameGeo = tracker.trackGeo(
        new THREE.BoxGeometry(1.36, 0.045, 1.48)
      );
      const deckGrilleMeshGeo = tracker.trackGeo(
        new THREE.BoxGeometry(1.26, 0.05, 1.38)
      );
      [-0.78, 0.78].forEach((gx) => {
        const gFrame = new THREE.Mesh(deckGrilleFrameGeo, MAT.oliveDark);
        gFrame.position.set(gx, 1.44, -2.75);
        const gMesh = new THREE.Mesh(deckGrilleMeshGeo, MAT.grille);
        gFrame.add(gMesh);
        chassisGroup.add(gFrame);
      });

      [-1.08, 0, 1.08].forEach((rx, idx) => {
        const w = idx === 1 ? 1.12 : 0.92;
        const rFrame = new THREE.Mesh(
          tracker.trackGeo(new THREE.BoxGeometry(w, 0.44, 0.06)),
          MAT.oliveDark
        );
        rFrame.position.set(rx, 0.98, -3.95);
        const rMesh = new THREE.Mesh(
          tracker.trackGeo(new THREE.BoxGeometry(w - 0.08, 0.36, 0.07)),
          MAT.grille
        );
        rFrame.add(rMesh);
        chassisGroup.add(rFrame);
      });

      [-0.76, 0.76].forEach((sx) => {
        const shackle = createTowShackle();
        shackle.position.set(sx, 0.62, -3.92);
        shackle.rotation.y = Math.PI;
        chassisGroup.add(shackle);
      });

      const tlBoxGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.13, 0.08));
      const tlLampGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.04, 14));
      tlLampGeo.rotateX(Math.PI / 2);

      [-1, 1].forEach((side) => {
        const tlBox = new THREE.Mesh(tlBoxGeo, MAT.steelDark);
        tlBox.position.set(side * 1.48, 1.24, -3.94);
        chassisGroup.add(tlBox);
        const tlLamp = new THREE.Mesh(tlLampGeo, MAT.taillightOn);
        tlLamp.position.set(side * 1.48, 1.24, -3.97);
        chassisGroup.add(tlLamp);
        taillightMeshes.push(tlLamp);
      });

      // 3B. 7 ROAD WHEELS PER SIDE, TRACKS & BALLISTIC SIDE SKIRTS
      const roadWheelZ = [2.42, 1.56, 0.7, -0.16, -1.02, -1.88, -2.74];
      const sharedRoadTireGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.36, 0.36, 0.54, 24)
      );
      sharedRoadTireGeo.rotateZ(Math.PI / 2);

      const sharedRoadRimGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.25, 0.25, 0.56, 20)
      );
      sharedRoadRimGeo.rotateZ(Math.PI / 2);

      const sharedRoadHubGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.1, 0.11, 0.6, 12)
      );
      sharedRoadHubGeo.rotateZ(Math.PI / 2);

      const sharedBoltGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6)
      );
      sharedBoltGeo.rotateZ(Math.PI / 2);

      const trackPadGeo = tracker.trackGeo(new THREE.BoxGeometry(0.62, 0.065, 0.17));
      const idlerRimGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.29, 0.29, 0.5, 20)
      );
      idlerRimGeo.rotateZ(Math.PI / 2);
      const idlerHubGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.11, 0.11, 0.55, 12)
      );
      idlerHubGeo.rotateZ(Math.PI / 2);

      const spRimGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.31, 0.31, 0.52, 16)
      );
      spRimGeo.rotateZ(Math.PI / 2);
      const spHubGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.14, 0.14, 0.58, 12)
      );
      spHubGeo.rotateZ(Math.PI / 2);

      const skirtPanelGeo = tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.58, 0.84));
      const skirtHingeGeo = tracker.trackGeo(new THREE.BoxGeometry(0.13, 0.09, 0.2));
      const skirtRibGeo = tracker.trackGeo(new THREE.BoxGeometry(0.115, 0.56, 0.03));
      const skirtHandleGeo = tracker.trackGeo(new THREE.BoxGeometry(0.04, 0.025, 0.14));
      const fSkirtGeo = tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.42, 0.78));
      const rSkirtGeo = tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.46, 0.74));

      [-1, 1].forEach((side) => {
        const tx = side * 1.42;

        roadWheelZ.forEach((wz) => {
          const rw = new THREE.Group();
          rw.position.set(tx, 0.4, wz);
          rw.add(new THREE.Mesh(sharedRoadTireGeo, MAT.rubber));
          rw.add(new THREE.Mesh(sharedRoadRimGeo, MAT.oliveDark));
          rw.add(new THREE.Mesh(sharedRoadHubGeo, MAT.oliveHull));
          for (let b = 0; b < 10; b++) {
            const ba = (b / 10) * Math.PI * 2;
            const bolt = new THREE.Mesh(sharedBoltGeo, MAT.oliveArmor);
            bolt.position.set(
              side * 0.285,
              Math.sin(ba) * 0.2,
              Math.cos(ba) * 0.2
            );
            rw.add(bolt);
          }
          chassisGroup.add(rw);
        });

        const idler = new THREE.Group();
        idler.position.set(tx, 0.78, 3.42);
        idler.add(new THREE.Mesh(idlerRimGeo, MAT.oliveDark));
        idler.add(new THREE.Mesh(idlerHubGeo, MAT.oliveHull));
        chassisGroup.add(idler);

        const sprocket = new THREE.Group();
        sprocket.position.set(tx, 0.78, -3.52);
        sprocket.add(new THREE.Mesh(spRimGeo, MAT.steelDark));
        sprocket.add(new THREE.Mesh(spHubGeo, MAT.oliveDark));
        chassisGroup.add(sprocket);

        for (let z = -2.85; z <= 2.55; z += 0.2) {
          const pad = new THREE.Mesh(trackPadGeo, MAT.rubber);
          pad.position.set(tx, 0.035, z);
          chassisGroup.add(pad);
        }
        for (let z = -3.45; z <= 3.35; z += 0.22) {
          const pad = new THREE.Mesh(trackPadGeo, MAT.rubber);
          pad.position.set(tx, 1.07, z);
          chassisGroup.add(pad);
        }
        for (let t = 0; t <= 1; t += 0.16) {
          const pad = new THREE.Mesh(trackPadGeo, MAT.rubber);
          pad.position.set(tx, 0.05 + t * 0.72, 2.55 + t * 1.12);
          pad.rotation.x = -0.58;
          chassisGroup.add(pad);
        }
        for (let t = 0; t <= 1; t += 0.16) {
          const pad = new THREE.Mesh(trackPadGeo, MAT.rubber);
          pad.position.set(tx, 0.05 + t * 0.72, -2.85 - t * 0.92);
          pad.rotation.x = 0.65;
          chassisGroup.add(pad);
        }
        for (let a = -0.8; a <= 1.2; a += 0.4) {
          const fPad = new THREE.Mesh(trackPadGeo, MAT.rubber);
          fPad.position.set(tx, 0.78 + Math.sin(a) * 0.31, 3.42 + Math.cos(a) * 0.31);
          fPad.rotation.x = Math.PI / 2 - a;
          chassisGroup.add(fPad);

          const rPad = new THREE.Mesh(trackPadGeo, MAT.rubber);
          rPad.position.set(tx, 0.78 + Math.sin(a) * 0.33, -3.52 - Math.cos(a) * 0.33);
          rPad.rotation.x = -Math.PI / 2 + a;
          chassisGroup.add(rPad);
        }

        for (let p = 0; p < 7; p++) {
          const pz = 2.55 - p * 0.88;
          const skirt = new THREE.Mesh(skirtPanelGeo, MAT.oliveArmor);
          skirt.position.set(side * 1.8, 0.76, pz);
          const hinge = new THREE.Mesh(skirtHingeGeo, MAT.oliveDark);
          hinge.position.set(0, 0.26, 0);
          skirt.add(hinge);
          const rib = new THREE.Mesh(skirtRibGeo, MAT.oliveDark);
          rib.position.set(0, 0, 0.41);
          skirt.add(rib);
          const handle = new THREE.Mesh(skirtHandleGeo, MAT.steelDark);
          handle.position.set(side * 0.06, -0.16, 0);
          skirt.add(handle);
          chassisGroup.add(skirt);
        }

        const fSkirt = new THREE.Mesh(fSkirtGeo, MAT.oliveDark);
        fSkirt.position.set(side * 1.79, 0.84, 3.4);
        chassisGroup.add(fSkirt);

        const rSkirt = new THREE.Mesh(rSkirtGeo, MAT.oliveDark);
        rSkirt.position.set(side * 1.79, 0.82, -3.55);
        chassisGroup.add(rSkirt);
      });

      // 3C. M1A2 ABRAMS WEDGE TURRET & 120mm M256 SMOOTHBORE CANNON
      turretGroup = new THREE.Group();
      turretGroup.position.set(0, 1.38, -0.05);
      abrams.add(turretGroup);

      const turretRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.18, 1.24, 0.08, 32)),
        MAT.oliveDark
      );
      turretRing.position.y = 0.04;
      turretGroup.add(turretRing);

      const turretPlan = new THREE.Shape();
      turretPlan.moveTo(0.45, 2.05);
      turretPlan.lineTo(1.56, 0.85);
      turretPlan.lineTo(1.48, -1.95);
      turretPlan.lineTo(-1.48, -1.95);
      turretPlan.lineTo(-1.56, 0.85);
      turretPlan.lineTo(-0.45, 2.05);
      turretPlan.closePath();

      const turretBodyGeo = tracker.trackGeo(
        new THREE.ExtrudeGeometry(turretPlan, {
          depth: 0.34,
          bevelEnabled: true,
          bevelThickness: 0.22,
          bevelSize: 0.2,
          bevelSegments: 1,
        })
      );
      turretBodyGeo.rotateX(Math.PI / 2);
      turretBodyGeo.translate(0, 0.6, 0);
      const turretBody = new THREE.Mesh(turretBodyGeo, MAT.oliveHull);
      turretGroup.add(turretBody);

      const mantletCollar = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.94, 0.54, 0.36)),
        MAT.oliveArmor
      );
      mantletCollar.position.set(0, 0.44, 1.98);
      turretGroup.add(mantletCollar);

      const dustBootGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.22, 0.26, 0.24, 18)
      );
      dustBootGeo.rotateX(Math.PI / 2);
      const dustBoot = new THREE.Mesh(dustBootGeo, MAT.rubber);
      dustBoot.position.set(0, 0.44, 2.18);
      turretGroup.add(dustBoot);

      const sideArmorGeo = tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.44, 1.45));
      const cipGeo = tracker.trackGeo(new THREE.BoxGeometry(0.05, 0.34, 0.46));
      const sBracketGeo = tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.14, 0.08));
      const smokeTubeGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.042, 0.042, 0.26, 12)
      );
      smokeTubeGeo.rotateX(Math.PI / 2);
      const smokeCapGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12)
      );
      smokeCapGeo.rotateX(Math.PI / 2);
      const tEyeGeo = tracker.trackGeo(new THREE.TorusGeometry(0.048, 0.015, 8, 12));

      [-1, 1].forEach((side) => {
        const sideArmor = new THREE.Mesh(sideArmorGeo, MAT.oliveArmor);
        sideArmor.position.set(side * 1.59, 0.46, -0.05);
        turretGroup.add(sideArmor);

        const cip = new THREE.Mesh(cipGeo, MAT.grille);
        cip.position.set(side * 1.62, 0.46, 0.22);
        turretGroup.add(cip);

        const smokeBank = new THREE.Group();
        smokeBank.position.set(side * 1.62, 0.46, 0.72);
        smokeBank.rotation.y = side * 0.4;
        smokeBank.rotation.x = -0.32;
        const sBracket = new THREE.Mesh(sBracketGeo, MAT.oliveDark);
        sBracket.position.z = -0.08;
        smokeBank.add(sBracket);
        for (let t = 0; t < 4; t++) {
          const tube = new THREE.Mesh(smokeTubeGeo, MAT.oliveDark);
          tube.position.set((t - 1.5) * 0.088, (t % 2) * 0.032, 0);
          smokeBank.add(tube);
          const cap = new THREE.Mesh(smokeCapGeo, MAT.rubber);
          cap.position.set((t - 1.5) * 0.088, (t % 2) * 0.032, 0.13);
          smokeBank.add(cap);
        }
        turretGroup.add(smokeBank);

        const tEye = new THREE.Mesh(tEyeGeo, MAT.oliveDark);
        tEye.position.set(side * 1.22, 0.36, 1.52);
        tEye.rotation.y = side * 0.6;
        turretGroup.add(tEye);
      });

      const blowOffGeo = tracker.trackGeo(new THREE.BoxGeometry(1.12, 0.045, 1.15));
      const blowOffLatchGeo = tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.03, 0.06));
      [-0.65, 0.65].forEach((bx) => {
        const blowOff = new THREE.Mesh(blowOffGeo, MAT.oliveDark);
        blowOff.position.set(bx, 0.82, -1.25);
        turretGroup.add(blowOff);
        [-0.35, 0.35].forEach((hz) => {
          const latch = new THREE.Mesh(blowOffLatchGeo, MAT.steelDark);
          latch.position.set(bx, 0.85, -1.25 + hz);
          turretGroup.add(latch);
        });
      });

      const roofGrille1 = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.04, 0.56)),
        MAT.grille
      );
      roofGrille1.position.set(-0.08, 0.83, -0.45);
      turretGroup.add(roofGrille1);

      const bftDome = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 16)),
        MAT.oliveArmor
      );
      bftDome.position.set(0.22, 0.86, -0.52);
      turretGroup.add(bftDome);

      const cwMast = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.018, 0.024, 0.44, 8)),
        MAT.steelDark
      );
      cwMast.position.set(0.95, 1.03, -1.55);
      turretGroup.add(cwMast);
      const cwHead = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.09, 10)),
        MAT.oliveDark
      );
      cwHead.position.set(0.95, 1.26, -1.55);
      turretGroup.add(cwHead);

      // CITV
      const citv = new THREE.Group();
      citv.position.set(0.68, 0.9, 0.85);
      const citvBase = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.19, 0.22, 0.16, 18)),
        MAT.oliveDark
      );
      citv.add(citvBase);
      const citvHead = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.3, 0.24, 0.32)),
        MAT.oliveArmor
      );
      citvHead.position.y = 0.17;
      const citvBezel = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.15, 0.04)),
        MAT.steelDark
      );
      citvBezel.position.set(0, 0.01, 0.155);
      citvHead.add(citvBezel);
      const citvGlass = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.19, 0.11, 0.025)),
        MAT.opticBlue
      );
      citvGlass.position.set(0, 0.01, 0.17);
      citvHead.add(citvGlass);
      const citvVisor = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.035, 0.1)),
        MAT.oliveDark
      );
      citvVisor.position.set(0, 0.12, 0.17);
      citvHead.add(citvVisor);
      citv.add(citvHead);
      turretGroup.add(citv);

      // GPS
      const gpsGroup = new THREE.Group();
      gpsGroup.position.set(-0.64, 0.9, 0.88);
      const gpsBox = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.28, 0.44)),
        MAT.oliveArmor
      );
      gpsGroup.add(gpsBox);
      const gpsBezel = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.04)),
        MAT.steelDark
      );
      gpsBezel.position.set(0, 0, 0.215);
      gpsGroup.add(gpsBezel);
      const gpsGlassL = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.15, 0.13, 0.025)),
        MAT.opticBlue
      );
      gpsGlassL.position.set(0.07, 0, 0.23);
      gpsGroup.add(gpsGlassL);
      const gpsGlassRGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.055, 0.055, 0.025, 14)
      );
      gpsGlassRGeo.rotateX(Math.PI / 2);
      const gpsGlassR = new THREE.Mesh(gpsGlassRGeo, MAT.opticBlue);
      gpsGlassR.position.set(-0.09, 0, 0.23);
      gpsGroup.add(gpsGlassR);

      const gpsDoorGeo = tracker.trackGeo(new THREE.BoxGeometry(0.03, 0.24, 0.12));
      [-0.22, 0.22].forEach((dx) => {
        const door = new THREE.Mesh(gpsDoorGeo, MAT.oliveDark);
        door.position.set(dx, 0, 0.24);
        door.rotation.y = dx > 0 ? -0.35 : 0.35;
        gpsGroup.add(door);
      });
      turretGroup.add(gpsGroup);

      // Commander's Cupola & M2HB
      const cmdCupola = new THREE.Group();
      cmdCupola.position.set(-0.66, 0.84, -0.08);
      const cmdRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.38, 0.41, 0.18, 18)),
        MAT.oliveDark
      );
      cmdCupola.add(cmdRing);

      const pBlockGeo = tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.06));
      const pGlassGeo = tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.035, 0.015));
      for (let v = 0; v < 6; v++) {
        const va = (v / 6) * Math.PI * 2;
        const pBlock = new THREE.Mesh(pBlockGeo, MAT.steelDark);
        pBlock.position.set(Math.sin(va) * 0.37, 0.03, Math.cos(va) * 0.37);
        pBlock.rotation.y = va;
        const pGlass = new THREE.Mesh(pGlassGeo, MAT.opticBlue);
        pGlass.position.z = 0.028;
        pBlock.add(pGlass);
        cmdCupola.add(pBlock);
      }

      const cmdHatch = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 18)),
        MAT.oliveArmor
      );
      cmdHatch.position.y = 0.1;
      cmdCupola.add(cmdHatch);

      const m2Mount = new THREE.Group();
      m2Mount.position.set(0, 0.14, 0.14);
      const pintlePost = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 0.2, 10)),
        MAT.oliveDark
      );
      pintlePost.position.y = 0.08;
      m2Mount.add(pintlePost);

      const cradleYoke = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.22)),
        MAT.oliveDark
      );
      cradleYoke.position.set(0, 0.17, 0.02);
      m2Mount.add(cradleYoke);

      const m2Receiver = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.13, 0.54)),
        MAT.steelDark
      );
      m2Receiver.position.set(0, 0.22, 0.1);
      m2Mount.add(m2Receiver);

      const m2TopCover = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.095, 0.03, 0.38)),
        MAT.oliveDark
      );
      m2TopCover.position.set(0, 0.295, 0.12);
      m2Mount.add(m2TopCover);

      const gripGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8));
      [-0.045, 0.045].forEach((gx) => {
        const grip = new THREE.Mesh(gripGeo, MAT.rubber);
        grip.position.set(gx, 0.21, -0.2);
        m2Mount.add(grip);
      });

      const m2JacketGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.036, 0.038, 0.32, 12)
      );
      m2JacketGeo.rotateX(Math.PI / 2);
      const m2Jacket = new THREE.Mesh(m2JacketGeo, MAT.grille);
      m2Jacket.position.set(0, 0.23, 0.52);
      m2Mount.add(m2Jacket);

      const m2BarrelGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.016, 0.022, 0.62, 10)
      );
      m2BarrelGeo.rotateX(Math.PI / 2);
      const m2Barrel = new THREE.Mesh(m2BarrelGeo, MAT.steelDark);
      m2Barrel.position.set(0, 0.23, 0.96);
      m2Mount.add(m2Barrel);

      const m2AmmoBox = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.2, 0.26)),
        MAT.oliveArmor
      );
      m2AmmoBox.position.set(-0.17, 0.19, 0.12);
      m2Mount.add(m2AmmoBox);

      const ammoBelt = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.09, 0.025, 0.12)),
        MAT.brassBelt
      );
      ammoBelt.position.set(-0.08, 0.24, 0.12);
      ammoBelt.rotation.z = -0.35;
      m2Mount.add(ammoBelt);

      cmdCupola.add(m2Mount);
      turretGroup.add(cmdCupola);

      // Loader's Hatch & M240
      const loaderHatch = new THREE.Group();
      loaderHatch.position.set(0.68, 0.82, -0.1);
      const lRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.35, 0.13, 18)),
        MAT.oliveDark
      );
      loaderHatch.add(lRing);
      const lLid = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 18)),
        MAT.oliveArmor
      );
      lLid.position.y = 0.075;
      loaderHatch.add(lLid);

      const m240Post = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.18, 8)),
        MAT.steelDark
      );
      m240Post.position.set(0, 0.16, 0.22);
      loaderHatch.add(m240Post);

      const m240Receiver = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.075, 0.1, 0.44)),
        MAT.steelDark
      );
      m240Receiver.position.set(0, 0.25, 0.24);
      loaderHatch.add(m240Receiver);

      const m240Stock = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.055, 0.09, 0.22)),
        MAT.rubber
      );
      m240Stock.position.set(0, 0.23, -0.08);
      loaderHatch.add(m240Stock);

      const m240BarrelGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.012, 0.015, 0.56, 8)
      );
      m240BarrelGeo.rotateX(Math.PI / 2);
      const m240Barrel = new THREE.Mesh(m240BarrelGeo, MAT.steelDark);
      m240Barrel.position.set(0, 0.26, 0.72);
      loaderHatch.add(m240Barrel);

      const m240GasTubeGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.01, 0.01, 0.32, 8)
      );
      m240GasTubeGeo.rotateX(Math.PI / 2);
      const m240GasTube = new THREE.Mesh(m240GasTubeGeo, MAT.steelDark);
      m240GasTube.position.set(0, 0.23, 0.58);
      loaderHatch.add(m240GasTube);

      const m240Ammo = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.14, 0.18)),
        MAT.packCanvas
      );
      m240Ammo.position.set(0.11, 0.23, 0.24);
      loaderHatch.add(m240Ammo);

      turretGroup.add(loaderHatch);

      // Turret Bustle Wire Stowage Racks (Left, Right & Rear) + Rucksacks
      const sBarGeo = tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.025, 2.05));
      const sVGeo = tracker.trackGeo(new THREE.BoxGeometry(0.02, 0.44, 0.02));
      const hCaseGeo = tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.36, 0.44));
      const bagGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.17, 0.38, 12));
      const bagStrapGeo = tracker.trackGeo(new THREE.BoxGeometry(0.28, 0.39, 0.03));

      [-1, 1].forEach((side) => {
        const sRack = new THREE.Group();
        sRack.position.set(side * 1.78, 0.48, -0.82);
        const topB = new THREE.Mesh(sBarGeo, MAT.steelDark);
        topB.position.y = 0.22;
        sRack.add(topB);
        const botB = new THREE.Mesh(sBarGeo, MAT.steelDark);
        botB.position.y = -0.2;
        sRack.add(botB);
        for (let z = -0.95; z <= 0.98; z += 0.32) {
          const v = new THREE.Mesh(sVGeo, MAT.steelDark);
          v.position.set(side * 0.09, 0.01, z);
          sRack.add(v);
        }
        [-0.58, 0.02, 0.6].forEach((pz, idx) => {
          const itemGroup = new THREE.Group();
          itemGroup.position.set(side * 0.02, 0.01, pz);
          if (idx === 0) {
            const hCase = new THREE.Mesh(hCaseGeo, MAT.steelDark);
            itemGroup.add(hCase);
          } else {
            const bag = new THREE.Mesh(bagGeo, MAT.packCanvas);
            bag.scale.set(0.82, 1.05, 1.32);
            itemGroup.add(bag);
            [-0.1, 0.1].forEach((sz) => {
              const strap = new THREE.Mesh(bagStrapGeo, MAT.steelDark);
              strap.position.z = sz;
              itemGroup.add(strap);
            });
          }
          sRack.add(itemGroup);
        });
        turretGroup.add(sRack);
      });

      const rearRack = new THREE.Group();
      rearRack.position.set(0, 0.48, -2.14);
      const rBarGeo = tracker.trackGeo(new THREE.BoxGeometry(2.96, 0.028, 0.32));
      const rTop = new THREE.Mesh(rBarGeo, MAT.steelDark);
      rTop.position.y = 0.22;
      rearRack.add(rTop);
      const rBot = new THREE.Mesh(rBarGeo, MAT.steelDark);
      rBot.position.y = -0.2;
      rearRack.add(rBot);
      const rVGeo = tracker.trackGeo(new THREE.BoxGeometry(0.022, 0.44, 0.022));
      for (let x = -1.4; x <= 1.42; x += 0.35) {
        const v = new THREE.Mesh(rVGeo, MAT.steelDark);
        v.position.set(x, 0.01, -0.15);
        rearRack.add(v);
      }
      const rBoxGeo = tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.34, 0.24));
      [-0.85, 0, 0.85].forEach((rx) => {
        const box = new THREE.Mesh(rBoxGeo, MAT.packCanvas);
        box.position.set(rx, 0.01, -0.02);
        rearRack.add(box);
      });
      turretGroup.add(rearRack);

      const tAntBaseGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.035, 0.045, 0.12, 10)
      );
      const tAntWhipGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.005, 0.011, 1.35, 6)
      );
      [-1.18, 1.18].forEach((ax) => {
        const base = new THREE.Mesh(tAntBaseGeo, MAT.steelDark);
        base.position.set(ax, 0.82, -1.85);
        turretGroup.add(base);
        const whip = new THREE.Mesh(tAntWhipGeo, MAT.steelDark);
        whip.position.set(ax, 1.54, -1.85);
        turretGroup.add(whip);
      });

      // 120mm M256 Smoothbore Gun Elevation Assembly & Recoil Group
      gunPivot = new THREE.Group();
      gunPivot.position.set(0, 0.44, 1.72);
      turretGroup.add(gunPivot);

      const mantlet = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.76, 0.44, 0.58)),
        MAT.oliveDark
      );
      mantlet.position.set(0, 0, 0.12);
      gunPivot.add(mantlet);

      barrelRecoilGroup = new THREE.Group();
      gunPivot.add(barrelRecoilGroup);

      const barrelBaseGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.125, 0.145, 1.15, 20)
      );
      barrelBaseGeo.rotateX(Math.PI / 2);
      const barrelBase = new THREE.Mesh(barrelBaseGeo, MAT.oliveHull);
      barrelBase.position.set(0, 0, 0.85);
      barrelRecoilGroup.add(barrelBase);

      const boreEvacGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.165, 0.165, 0.72, 22)
      );
      boreEvacGeo.rotateX(Math.PI / 2);
      const boreEvac = new THREE.Mesh(boreEvacGeo, MAT.oliveArmor);
      boreEvac.position.set(0, 0, 1.76);
      barrelRecoilGroup.add(boreEvac);

      const barrelFwdGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.095, 0.115, 2.25, 20)
      );
      barrelFwdGeo.rotateX(Math.PI / 2);
      const barrelFwd = new THREE.Mesh(barrelFwdGeo, MAT.oliveHull);
      barrelFwd.position.set(0, 0, 3.22);
      barrelRecoilGroup.add(barrelFwd);

      const bandGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.112, 0.112, 0.045, 20)
      );
      bandGeo.rotateX(Math.PI / 2);
      [2.38, 3.15, 3.85].forEach((bz) => {
        const band = new THREE.Mesh(bandGeo, MAT.oliveDark);
        band.position.set(0, 0, bz);
        barrelRecoilGroup.add(band);
      });

      const coaxPortGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.022, 0.025, 0.35, 10)
      );
      coaxPortGeo.rotateX(Math.PI / 2);
      const coaxPort = new THREE.Mesh(coaxPortGeo, MAT.steelDark);
      coaxPort.position.set(-0.28, 0.02, 0.45);
      gunPivot.add(coaxPort);

      const muzzleRingGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.115, 0.105, 0.14, 20)
      );
      muzzleRingGeo.rotateX(Math.PI / 2);
      const muzzleRing = new THREE.Mesh(muzzleRingGeo, MAT.oliveDark);
      muzzleRing.position.set(0, 0, 4.36);
      barrelRecoilGroup.add(muzzleRing);

      const mrsKnob = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.045, 0.09, 0.055)),
        MAT.steelDark
      );
      mrsKnob.position.set(0, 0.13, 4.35);
      barrelRecoilGroup.add(mrsKnob);

      const boreHoleGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.062, 0.062, 0.05, 16)
      );
      boreHoleGeo.rotateX(Math.PI / 2);
      const boreHole = new THREE.Mesh(boreHoleGeo, MAT.boreBlack);
      boreHole.position.set(0, 0, 4.42);
      barrelRecoilGroup.add(boreHole);

      // 3D. 120mm MUZZLE FLASH, SHOCKWAVE, TRACER & GROUND DUST
      muzzleOrigin = new THREE.Object3D();
      muzzleOrigin.position.set(0, 0, 4.48);
      barrelRecoilGroup.add(muzzleOrigin);

      muzzleLight = new THREE.PointLight(0xff9b28, 0, 36, 1.4);
      muzzleLight.position.set(0, 0, 4.65);
      gunPivot.add(muzzleLight);

      flashGroup = new THREE.Group();
      flashGroup.position.set(0, 0, 4.5);
      flashGroup.visible = false;

      flashCoreMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfff8db,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flashOuterMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff7814,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );

      const flashCore = new THREE.Mesh(
        tracker.trackGeo(new THREE.SphereGeometry(0.32, 12, 12)),
        flashCoreMat
      );
      flashCore.scale.set(1, 1, 2.4);
      flashGroup.add(flashCore);

      const flashConeGeo = tracker.trackGeo(new THREE.ConeGeometry(0.55, 2.1, 14));
      flashConeGeo.rotateX(Math.PI / 2);
      const flashCone = new THREE.Mesh(flashConeGeo, flashOuterMat);
      flashCone.position.z = 0.95;
      flashGroup.add(flashCone);

      shockMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffd194,
          transparent: true,
          opacity: 0.7,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      shockRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.RingGeometry(0.25, 0.42, 24)),
        shockMat
      );
      shockRing.position.z = 0.25;
      flashGroup.add(shockRing);
      gunPivot.add(flashGroup);

      const tracerMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffd561,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.98,
        })
      );
      const tracerGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.032, 0.032, 2.2, 8)
      );
      tracerMesh = new THREE.Mesh(tracerGeo, tracerMat);
      tracerMesh.visible = false;
      root.add(tracerMesh);

      const puffGeo = tracker.trackGeo(new THREE.SphereGeometry(0.24, 10, 10));
      for (let i = 0; i < 24; i++) {
        const sMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: i < 10 ? 0x8e918a : 0x7a705d,
            roughness: 1,
            metalness: 0,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          })
        );
        const sm = new THREE.Mesh(puffGeo, sMat);
        sm.visible = false;
        root.add(sm);
        smokePool.push({
          mesh: sm,
          vel: new THREE.Vector3(),
          life: 0,
          maxLife: 1,
          scale0: 0.7,
          grow: 2.5,
        });
      }

      enableCastReceiveShadows(abrams);
      if (flashGroup) {
        flashGroup.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            c.castShadow = false;
            c.receiveShadow = false;
          }
        });
      }
      if (tracerMesh) {
        tracerMesh.castShadow = false;
        tracerMesh.receiveShadow = false;
      }
      smokePool.forEach((p) => {
        p.mesh.castShadow = false;
        p.mesh.receiveShadow = false;
      });

      root.add(abrams);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      stepSimulation(0, 0, ctx?.env);
      return root;
    },

    update(deltaSeconds, elapsedSeconds, env) {
      if (tracker.isDisposed()) return;
      stepSimulation(deltaSeconds, elapsedSeconds, env);
    },

    evaluateAt(timeSeconds, env) {
      if (tracker.isDisposed()) return;
      const dt = Math.max(0, timeSeconds - lastEvaluatedTime);
      stepSimulation(dt, timeSeconds, env);
    },

    onInteract(action) {
      if (tracker.isDisposed()) return;
      if (action === 'fire' || action === 'shoot' || !action) {
        fire120mm(lastEvaluatedTime);
        stepSimulation(0, lastEvaluatedTime);
      }
    },

    dispose() {
      abrams = null;
      chassisGroup = null;
      turretGroup = null;
      gunPivot = null;
      barrelRecoilGroup = null;
      muzzleOrigin = null;
      muzzleLight = null;
      flashGroup = null;
      flashCoreMat = null;
      flashOuterMat = null;
      shockMat = null;
      shockRing = null;
      tracerMesh = null;
      smokePool = [];
      headlightMeshes = [];
      taillightMeshes = [];
      matRef = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 36 };
    },
  };
}

const m1a2AbramsDefinition = {
  type: 'm1a2-abrams',
  label: 'M1A2 Abrams Main Battle Tank',
  description:
    'Main battle tank with composite wedge turret, 120mm M256 smoothbore cannon, tracks, and firing VFX.',
  role: 'urban',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 3.8, depth: 8.2 },
  animation: {
    hasAnimation: true,
    ambientMotion: false,
    durationSeconds: 4.5,
    visibilityPolicy: 'cull-when-offscreen',
  },
  instances: [
    {
      id: 'm1a2-abrams-01',
      name: 'M1A2 Abrams',
      region: 'north',
      neighborhood: 'north-castle',
      settings: {
        turretDeg: 0,
        elevDeg: 0,
        lightsOn: true,
        autoFire: false,
      },
    },
  ],
  create: createM1a2AbramsElement,
};

export default m1a2AbramsDefinition;
.stop(now + 0.46);

          // Explosive shockwave blast
          const bufSize = Math.floor(audioCtx.sampleRate * 0.45);
          const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < bufSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.25));
          }
          const noise = audioCtx.createBufferSource();
          noise.buffer = buf;
          const filter = audioCtx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1400, now);
          filter.frequency.exponentialRampToValueAtTime(140, now + 0.42);
          const nGain = audioCtx.createGain();
          nGain.gain.setValueAtTime(0.68, now);
          nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
          noise.connect(filter).connect(nGain).connect(audioCtx.destination);
          noise.start(now);
        } catch (err) {}
      }

      const fireState = {
        recoil: 0,
        pitch: 0,
        pitchVel: 0,
        roll: 0,
        rollVel: 0,
        flashLife: 0,
        tracerActive: false,
        tracerPos: new THREE.Vector3(),
        tracerDir: new THREE.Vector3(),
        tracerLife: 0
      };

      function spawnPuff(pos, vel, scale0, grow, maxLife, opacity) {
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life <= 0) {
            p.life = 1.0;
            p.maxLife = maxLife;
            p.scale0 = scale0;
            p.grow = grow;
            p.mesh.position.copy(pos);
            p.mesh.scale.setScalar(scale0);
            p.vel.copy(vel);
            p.mesh.material.opacity = opacity;
            p.mesh.visible = true;
            break;
          }
        }
      }

      function fire120mm() {
        fireState.recoil = 0.36;
        fireState.flashLife = 1.0;

        // Strong recoil impulse along turret facing angle!
        const tAngle = turretGroup.rotation.y;
        fireState.pitchVel = -0.14 * Math.cos(tAngle);
        fireState.rollVel = 0.09 * Math.sin(tAngle);

        muzzleOrigin.updateWorldMatrix(true, false);
        const mPos = new THREE.Vector3();
        muzzleOrigin.getWorldPosition(mPos);
        const mQuat = new THREE.Quaternion();
        muzzleOrigin.getWorldQuaternion(mQuat);
        const mDir = new THREE.Vector3(0, 0, 1).applyQuaternion(mQuat).normalize();

        // APFSDS Tracer
        fireState.tracerActive = true;
        fireState.tracerLife = 0.65;
        fireState.tracerPos.copy(mPos);
        fireState.tracerDir.copy(mDir);
        tracerMesh.position.copy(mPos);
        tracerMesh.quaternion.copy(mQuat);
        tracerMesh.rotateX(Math.PI / 2);
        tracerMesh.visible = true;

        // Muzzle Smoke Puffs
        for (let i = 0; i < 7; i++) {
          const v = mDir.clone().multiplyScalar(2.4 + Math.random() * 2.2);
          v.x += (Math.random() - 0.5) * 1.4;
          v.y += 0.4 + Math.random() * 0.8;
          v.z += (Math.random() - 0.5) * 1.4;
          spawnPuff(mPos, v, 0.7 + Math.random() * 0.4, 3.2, 1.3 + Math.random() * 0.5, 0.52);
        }

        // Ground Overpressure Dust Clouds beneath muzzle & front hull!
        const groundCenter = new THREE.Vector3(mPos.x * 0.85, 0.12, mPos.z * 0.85);
        for (let d = 0; d < 12; d++) {
          const ang = Math.random() * Math.PI * 2;
          const r = 0.4 + Math.random() * 1.8;
          const dPos = new THREE.Vector3(
            groundCenter.x + Math.cos(ang) * r,
            0.08 + Math.random() * 0.14,
            groundCenter.z + Math.sin(ang) * r
          );
          const dVel = new THREE.Vector3(
            Math.cos(ang) * (1.8 + Math.random() * 2.2),
            0.55 + Math.random() * 0.85,
            Math.sin(ang) * (1.8 + Math.random() * 2.2)
          );
          spawnPuff(dPos, dVel, 0.85 + Math.random() * 0.5, 3.8, 1.5 + Math.random() * 0.7, 0.38);
        }

        flashGroup.rotation.z = Math.random() * Math.PI * 2;
        flashGroup.scale.setScalar(1.0 + Math.random() * 0.35);
        shockRing.scale.setScalar(0.5);
        flashGroup.visible = true;
        muzzleLight.intensity = 34.0;

        play120mmBoom();
        requestRender(110);
      }

      document.getElementById('fireBtn').addEventListener('click', fire120mm);
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          fire120mm();
        }
      });

      // =========================================================
      // 6. SMART RENDER LOOP & RESIZE
      // =========================================================
      let framesToRender = 6;
      function requestRender(frames) {
        framesToRender = Math.max(framesToRender, frames || 4);
      }
      ['pointerdown', 'pointermove', 'wheel'].forEach((evt) => {
        renderer.domElement.addEventListener(evt, () => requestRender(30));
      });
      document.querySelectorAll('input, button').forEach((el) => {
        el.addEventListener('input', () => requestRender(15));
        el.addEventListener('click', () => requestRender(45));
      });
      window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        requestRender(5);
      });

      let lastTime = performance.now();
      function animate(now) {
        requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        let active = false;

        // 120mm Barrel Recoil Return
        if (fireState.recoil > 0.0005) {
          fireState.recoil *= Math.pow(0.0015, dt);
          barrelRecoilGroup.position.z = -fireState.recoil;
          active = true;
        } else {
          barrelRecoilGroup.position.z = 0;
        }

        // Heavy Torsion-Bar Suspension Rocking (Pitch & Roll)
        if (
          Math.abs(fireState.pitch) > 0.0002 || Math.abs(fireState.pitchVel) > 0.0002 ||
          Math.abs(fireState.roll) > 0.0002 || Math.abs(fireState.rollVel) > 0.0002
        ) {
          const k = 28.0, damp = 6.8;
          const ax = -k * fireState.pitch - damp * fireState.pitchVel;
          const az = -k * fireState.roll - damp * fireState.rollVel;
          fireState.pitchVel += ax * dt;
          fireState.pitch += fireState.pitchVel * dt;
          fireState.rollVel += az * dt;
          fireState.roll += fireState.rollVel * dt;

          chassisGroup.rotation.x = fireState.pitch;
          chassisGroup.rotation.z = fireState.roll;
          turretGroup.rotation.x = fireState.pitch * 0.95;
          turretGroup.rotation.z = fireState.roll * 0.95;
          active = true;
        } else {
          chassisGroup.rotation.x = chassisGroup.rotation.z = 0;
          turretGroup.rotation.x = turretGroup.rotation.z = 0;
        }

        // Muzzle Flash, Shockwave & Dynamic Light Decay
        if (fireState.flashLife > 0) {
          fireState.flashLife = Math.max(0, fireState.flashLife - dt * 9.0);
          const f = fireState.flashLife;
          muzzleLight.intensity = 34.0 * f * f;
          flashCoreMat.opacity = 0.95 * f;
          flashOuterMat.opacity = 0.85 * f;
          shockMat.opacity = 0.7 * f;
          shockRing.scale.setScalar(0.5 + (1 - f) * 4.5);
          if (f <= 0.01) {
            flashGroup.visible = false;
            muzzleLight.intensity = 0;
          }
          active = true;
        }

        // Tracer Projectile
        if (fireState.tracerActive) {
          fireState.tracerLife -= dt;
          fireState.tracerPos.addScaledVector(fireState.tracerDir, 95 * dt);
          tracerMesh.position.copy(fireState.tracerPos);
          if (fireState.tracerLife <= 0) {
            fireState.tracerActive = false;
            tracerMesh.visible = false;
          }
          active = true;
        }

        // Expanding Muzzle Smoke & Ground Dust
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life > 0) {
            p.life -= dt / p.maxLife;
            if (p.life <= 0) {
              p.life = 0;
              p.mesh.visible = false;
            } else {
              p.mesh.position.addScaledVector(p.vel, dt);
              p.vel.multiplyScalar(Math.pow(0.22, dt));
              const prog = 1 - p.life;
              p.mesh.scale.setScalar(p.scale0 + prog * p.grow);
              p.mesh.material.opacity = 0.44 * p.life * p.life;
            }
            active = true;
          }
        }

        if (camAnim) {
          camAnim.t += 0.06;
          const ease = 1 - Math.pow(1 - Math.min(1, camAnim.t), 3);
          camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
          controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
          controls.syncFromCamera();
          if (camAnim.t >= 1) camAnim = null;
          active = true;
        }
        if (controls.autoRotate || controls.dragging || controls.panning) {
          active = true;
        }
        if (active || framesToRender > 0) {
          if (framesToRender > 0) framesToRender--;
          controls.update();
          renderer.render(scene, camera);
        }
      }
      controls.update();
      renderer.render(scene, camera);
      animate(performance.now());
    })();    }

      function fire120mm() {
        fireState.recoil = 0.36;
        fireState.flashLife = 1.0;

        // Strong recoil impulse along turret facing angle!
        const tAngle = turretGroup.rotation.y;
        fireState.pitchVel = -0.14 * Math.cos(tAngle);
        fireState.rollVel = 0.09 * Math.sin(tAngle);

        muzzleOrigin.updateWorldMatrix(true, false);
        const mPos = new THREE.Vector3();
        muzzleOrigin.getWorldPosition(mPos);
        const mQuat = new THREE.Quaternion();
        muzzleOrigin.getWorldQuaternion(mQuat);
        const mDir = new THREE.Vector3(0, 0, 1).applyQuaternion(mQuat).normalize();

        // APFSDS Tracer
        fireState.tracerActive = true;
        fireState.tracerLife = 0.65;
        fireState.tracerPos.copy(mPos);
        fireState.tracerDir.copy(mDir);
        tracerMesh.position.copy(mPos);
        tracerMesh.quaternion.copy(mQuat);
        tracerMesh.rotateX(Math.PI / 2);
        tracerMesh.visible = true;

        // Muzzle Smoke Puffs
        for (let i = 0; i < 7; i++) {
          const v = mDir.clone().multiplyScalar(2.4 + Math.random() * 2.2);
          v.x += (Math.random() - 0.5) * 1.4;
          v.y += 0.4 + Math.random() * 0.8;
          v.z += (Math.random() - 0.5) * 1.4;
          spawnPuff(mPos, v, 0.7 + Math.random() * 0.4, 3.2, 1.3 + Math.random() * 0.5, 0.52);
        }

        // Ground Overpressure Dust Clouds beneath muzzle & front hull!
        const groundCenter = new THREE.Vector3(mPos.x * 0.85, 0.12, mPos.z * 0.85);
        for (let d = 0; d < 12; d++) {
          const ang = Math.random() * Math.PI * 2;
          const r = 0.4 + Math.random() * 1.8;
          const dPos = new THREE.Vector3(
            groundCenter.x + Math.cos(ang) * r,
            0.08 + Math.random() * 0.14,
            groundCenter.z + Math.sin(ang) * r
          );
          const dVel = new THREE.Vector3(
            Math.cos(ang) * (1.8 + Math.random() * 2.2),
            0.55 + Math.random() * 0.85,
            Math.sin(ang) * (1.8 + Math.random() * 2.2)
          );
          spawnPuff(dPos, dVel, 0.85 + Math.random() * 0.5, 3.8, 1.5 + Math.random() * 0.7, 0.38);
        }

        flashGroup.rotation.z = Math.random() * Math.PI * 2;
        flashGroup.scale.setScalar(1.0 + Math.random() * 0.35);
        shockRing.scale.setScalar(0.5);
        flashGroup.visible = true;
        muzzleLight.intensity = 34.0;

        play120mmBoom();
        requestRender(110);
      }

      document.getElementById('fireBtn').addEventListener('click', fire120mm);
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          fire120mm();
        }
      });

      // =========================================================
      // 6. SMART RENDER LOOP & RESIZE
      // =========================================================
      let framesToRender = 6;
      function requestRender(frames) {
        framesToRender = Math.max(framesToRender, frames || 4);
      }
      ['pointerdown', 'pointermove', 'wheel'].forEach((evt) => {
        renderer.domElement.addEventListener(evt, () => requestRender(30));
      });
      document.querySelectorAll('input, button').forEach((el) => {
        el.addEventListener('input', () => requestRender(15));
        el.addEventListener('click', () => requestRender(45));
      });
      window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        requestRender(5);
      });

      let lastTime = performance.now();
      function animate(now) {
        requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        let active = false;

        // 120mm Barrel Recoil Return
        if (fireState.recoil > 0.0005) {
          fireState.recoil *= Math.pow(0.0015, dt);
          barrelRecoilGroup.position.z = -fireState.recoil;
          active = true;
        } else {
          barrelRecoilGroup.position.z = 0;
        }

        // Heavy Torsion-Bar Suspension Rocking (Pitch & Roll)
        if (
          Math.abs(fireState.pitch) > 0.0002 || Math.abs(fireState.pitchVel) > 0.0002 ||
          Math.abs(fireState.roll) > 0.0002 || Math.abs(fireState.rollVel) > 0.0002
        ) {
          const k = 28.0, damp = 6.8;
          const ax = -k * fireState.pitch - damp * fireState.pitchVel;
          const az = -k * fireState.roll - damp * fireState.rollVel;
          fireState.pitchVel += ax * dt;
          fireState.pitch += fireState.pitchVel * dt;
          fireState.rollVel += az * dt;
          fireState.roll += fireState.rollVel * dt;

          chassisGroup.rotation.x = fireState.pitch;
          chassisGroup.rotation.z = fireState.roll;
          turretGroup.rotation.x = fireState.pitch * 0.95;
          turretGroup.rotation.z = fireState.roll * 0.95;
          active = true;
        } else {
          chassisGroup.rotation.x = chassisGroup.rotation.z = 0;
          turretGroup.rotation.x = turretGroup.rotation.z = 0;
        }

        // Muzzle Flash, Shockwave & Dynamic Light Decay
        if (fireState.flashLife > 0) {
          fireState.flashLife = Math.max(0, fireState.flashLife - dt * 9.0);
          const f = fireState.flashLife;
          muzzleLight.intensity = 34.0 * f * f;
          flashCoreMat.opacity = 0.95 * f;
          flashOuterMat.opacity = 0.85 * f;
          shockMat.opacity = 0.7 * f;
          shockRing.scale.setScalar(0.5 + (1 - f) * 4.5);
          if (f <= 0.01) {
            flashGroup.visible = false;
            muzzleLight.intensity = 0;
          }
          active = true;
        }

        // Tracer Projectile
        if (fireState.tracerActive) {
          fireState.tracerLife -= dt;
          fireState.tracerPos.addScaledVector(fireState.tracerDir, 95 * dt);
          tracerMesh.position.copy(fireState.tracerPos);
          if (fireState.tracerLife <= 0) {
            fireState.tracerActive = false;
            tracerMesh.visible = false;
          }
          active = true;
        }

        // Expanding Muzzle Smoke & Ground Dust
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life > 0) {
            p.life -= dt / p.maxLife;
            if (p.life <= 0) {
              p.life = 0;
              p.mesh.visible = false;
            } else {
              p.mesh.position.addScaledVector(p.vel, dt);
              p.vel.multiplyScalar(Math.pow(0.22, dt));
              const prog = 1 - p.life;
              p.mesh.scale.setScalar(p.scale0 + prog * p.grow);
              p.mesh.material.opacity = 0.44 * p.life * p.life;
            }
            active = true;
          }
        }

        if (camAnim) {
          camAnim.t += 0.06;
          const ease = 1 - Math.pow(1 - Math.min(1, camAnim.t), 3);
          camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, ease);
          controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, ease);
          controls.syncFromCamera();
          if (camAnim.t >= 1) camAnim = null;
          active = true;
        }
        if (controls.autoRotate || controls.dragging || controls.panning) {
          active = true;
        }
        if (active || framesToRender > 0) {
          if (framesToRender > 0) framesToRender--;
          controls.update();
          renderer.render(scene, camera);
        }
      }
      controls.update();
      renderer.render(scene, camera);
      animate(performance.now());
    })();
  </script>
</body>
</html>