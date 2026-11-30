// src/elements/strykerDragoon/StrykerDragoonElement.js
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

  // Subtle CARC matte paint grain & weathering
  const img = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * variance;
    img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  // Subtle panel dirt streaks
  ctx.fillStyle = 'rgba(20, 22, 16, 0.045)';
  for (let i = 0; i < 45; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillRect(x, y, 2 + Math.random() * 6, 18 + Math.random() * 65);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.encoding = THREE.sRGBEncoding;
  return tracker.trackTex(tex);
}

function createGrilleTexture(tracker) {
  if (typeof document === 'undefined') {
    return tracker.trackTex(createFallbackTexture('#181b18'));
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#181b18';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#485239';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x < 256; x += 24) {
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

function createTireSidewallTexture(tracker) {
  if (typeof document === 'undefined') {
    return tracker.trackTex(createFallbackTexture('#1b1d1e'));
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b1d1e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#2a2d2e';
  ctx.lineWidth = 3;
  for (let r = 135; r <= 240; r += 16) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 18) {
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 165, 256 + Math.sin(a) * 165);
    ctx.lineTo(256 + Math.cos(a) * 238, 256 + Math.sin(a) * 238);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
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
  // Subtle panel seam lines
  ctx.strokeStyle = 'rgba(40,40,40,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 248);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tracker.trackTex(tex);
}

export function createStrykerDragoonElement(manifest) {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let stryker = null;
  let hullGroup = null;
  let turretGroup = null;
  let gunPivot = null;
  let barrelRecoilGroup = null;
  let muzzleOrigin = null;
  let muzzleLight = null;
  let flashGroup = null;
  let flashCoreMat = null;
  let flashOuterMat = null;
  let tracerMesh = null;
  let smokePool = [];
  let steerablePivots = [];
  let headlightMeshes = [];
  let taillightMeshes = [];
  let matRef = null;
  let meshCount = 0;

  const fireState = {
    recoil: 0,
    chassisPitch: 0,
    chassisPitchVel: 0,
    flashLife: 0,
    tracerActive: false,
    tracerPos: new THREE.Vector3(),
    tracerDir: new THREE.Vector3(),
    tracerLife: 0,
    burstQueue: 0,
    burstTimer: 0,
    lastShotTriggerTime: -Infinity,
  };

  let lastEvaluatedTime = 0;
  const CYCLE_DURATION = manifest.animation?.durationSeconds ?? 4.0;
  const AUTO_FIRE_OFFSET = 0.4;

  function spawnSmokePuff(worldPos, forwardDir, seedOffset = 0) {
    const rand = (k) => {
      const x = Math.sin((seedOffset + k) * 91.3458 + 17.13) * 43758.5453;
      return x - Math.floor(x);
    };

    for (let i = 0; i < smokePool.length; i++) {
      const p = smokePool[i];
      if (p.life <= 0) {
        p.life = 1.0;
        p.maxLife = 0.85 + rand(i * 3 + 1) * 0.45;
        p.scale0 = 0.55 + rand(i * 3 + 2) * 0.45;
        p.mesh.position
          .copy(worldPos)
          .addScaledVector(forwardDir, 0.1 + rand(i * 3 + 3) * 0.25);
        p.mesh.scale.setScalar(p.scale0);
        p.vel.copy(forwardDir).multiplyScalar(1.8 + rand(i * 5 + 1) * 1.4);
        p.vel.x += (rand(i * 5 + 2) - 0.5) * 0.9;
        p.vel.y += 0.55 + rand(i * 5 + 3) * 0.55;
        p.vel.z += (rand(i * 5 + 4) - 0.5) * 0.9;
        p.mesh.material.opacity = 0.48;
        p.mesh.visible = true;
        break;
      }
    }
  }

  function triggerSingleShot(atTime, burstMode) {
    fireState.recoil = 0.24;
    fireState.flashLife = 1.0;
    fireState.chassisPitchVel = -0.045;
    fireState.lastShotTriggerTime = atTime;

    if (burstMode) {
      fireState.burstQueue = 2;
      fireState.burstTimer = 0.2;
    }

    if (muzzleOrigin && tracerMesh && flashGroup && muzzleLight) {
      stryker?.updateMatrixWorld(true);
      const mPos = new THREE.Vector3();
      muzzleOrigin.getWorldPosition(mPos);
      const mQuat = new THREE.Quaternion();
      muzzleOrigin.getWorldQuaternion(mQuat);
      const mDir = new THREE.Vector3(0, 0, 1).applyQuaternion(mQuat).normalize();

      fireState.tracerActive = true;
      fireState.tracerLife = 0.55;
      fireState.tracerPos.copy(mPos);
      fireState.tracerDir.copy(mDir);
      tracerMesh.position.copy(mPos);
      tracerMesh.quaternion.copy(mQuat);
      tracerMesh.rotateX(Math.PI / 2);
      tracerMesh.visible = true;

      for (let k = 0; k < 4; k++) {
        spawnSmokePuff(mPos, mDir, atTime * 13.7 + k * 7.1);
      }

      const rotSeed = Math.sin(atTime * 47.23) * 0.5 + 0.5;
      const scaleSeed = Math.sin(atTime * 19.87) * 0.5 + 0.5;
      flashGroup.rotation.z = rotSeed * Math.PI * 2;
      flashGroup.scale.setScalar(0.9 + scaleSeed * 0.35);
      flashGroup.visible = true;
      muzzleLight.intensity = 22.0;
    }
  }

  function stepSimulation(deltaSeconds, elapsedSeconds, env) {
    if (tracker.isDisposed() || !stryker) return;

    const turretDeg = manifest.settings?.turretDeg ?? 0;
    const elevDeg = manifest.settings?.elevDeg ?? 0;
    const steerDeg = manifest.settings?.steerDeg ?? 0;
    const lightsOn = manifest.settings?.lightsOn ?? true;
    const autoFire = manifest.settings?.autoFire ?? false;
    const burstMode = manifest.settings?.burstMode ?? false;

    const dt = Math.max(0, Math.min(0.05, deltaSeconds));

    if (autoFire && dt > 0) {
      const prevCycle = Math.floor((elapsedSeconds - dt - AUTO_FIRE_OFFSET) / CYCLE_DURATION);
      const currCycle = Math.floor((elapsedSeconds - AUTO_FIRE_OFFSET) / CYCLE_DURATION);
      if (currCycle > prevCycle && elapsedSeconds >= AUTO_FIRE_OFFSET) {
        triggerSingleShot(elapsedSeconds, burstMode);
      }
    }

    if (dt > 0) {
      if (fireState.burstQueue > 0) {
        fireState.burstTimer -= dt;
        if (fireState.burstTimer <= 0) {
          fireState.burstQueue--;
          fireState.burstTimer = 0.2;
          triggerSingleShot(elapsedSeconds, false);
        }
      }

      if (fireState.recoil > 0.0005) {
        fireState.recoil *= Math.pow(0.001, dt);
      } else {
        fireState.recoil = 0;
      }

      if (
        Math.abs(fireState.chassisPitch) > 0.0002 ||
        Math.abs(fireState.chassisPitchVel) > 0.0002
      ) {
        const springK = 38.0;
        const damping = 9.5;
        const accel =
          -springK * fireState.chassisPitch - damping * fireState.chassisPitchVel;
        fireState.chassisPitchVel += accel * dt;
        fireState.chassisPitch += fireState.chassisPitchVel * dt;
      } else {
        fireState.chassisPitch = 0;
        fireState.chassisPitchVel = 0;
      }

      if (fireState.flashLife > 0) {
        fireState.flashLife = Math.max(0, fireState.flashLife - dt * 11.5);
      }

      if (fireState.tracerActive) {
        fireState.tracerLife -= dt;
        fireState.tracerPos.addScaledVector(fireState.tracerDir, 72 * dt);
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
            p.vel.multiplyScalar(Math.pow(0.25, dt));
            const progress = 1 - p.life;
            p.mesh.scale.setScalar(p.scale0 + progress * 2.2);
            p.mesh.material.opacity = 0.42 * p.life * p.life;
          }
        }
      }
    }

    if (barrelRecoilGroup) {
      barrelRecoilGroup.position.z = -fireState.recoil;
    }
    if (hullGroup) {
      hullGroup.rotation.x = fireState.chassisPitch;
    }
    if (turretGroup) {
      turretGroup.rotation.y = THREE.MathUtils.degToRad(-turretDeg);
      turretGroup.rotation.x = fireState.chassisPitch * 0.9;
    }
    if (gunPivot) {
      gunPivot.rotation.x = THREE.MathUtils.degToRad(-elevDeg);
    }

    if (flashGroup && muzzleLight && flashCoreMat && flashOuterMat) {
      if (fireState.flashLife > 0.01) {
        const f = fireState.flashLife;
        flashGroup.visible = true;
        muzzleLight.intensity = 22.0 * f * f;
        flashCoreMat.opacity = 0.95 * f;
        flashOuterMat.opacity = 0.78 * f;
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

    if (steerablePivots.length > 0) {
      const rad = THREE.MathUtils.degToRad(-steerDeg);
      steerablePivots.forEach(({ pivot, axleIdx }) => {
        pivot.rotation.y = axleIdx === 0 ? rad : rad * 0.45;
      });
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
      steerablePivots = [];
      headlightMeshes = [];
      taillightMeshes = [];
      smokePool = [];

      const carcMap = createCarcTexture(tracker, '#414a31', 16);
      const carcDarkMap = createCarcTexture(tracker, '#313825', 14);
      const carcBump = createBumpTexture(tracker, 128, 24);
      const rubberMap = createCarcTexture(tracker, '#141618', 8);
      const packMap = createCarcTexture(tracker, '#353c27', 18);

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
            color: 0xeff2e8,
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
            roughness: 0.75,
            metalness: 0.24,
          })
        ),
        steelDark: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x26292b,
            roughness: 0.45,
            metalness: 0.78,
          })
        ),
        shackleSteel: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x9aa0a4,
            roughness: 0.36,
            metalness: 0.85,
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
        tireSidewall: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            map: createTireSidewallTexture(tracker),
            roughness: 0.88,
            metalness: 0.05,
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
            color: 0x1e6094,
            emissive: 0x09243d,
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
        woodHandle: tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x6f593f,
            roughness: 0.85,
            metalness: 0.05,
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

      function createArmorPlate(w, h, d, boltRows, boltCols, mat) {
        const g = new THREE.Group();
        const plate = new THREE.Mesh(
          tracker.trackGeo(new THREE.BoxGeometry(w, h, d)),
          mat || MAT.oliveArmor
        );
        g.add(plate);

        const boltGeo = tracker.trackGeo(
          new THREE.CylinderGeometry(0.011, 0.011, d + 0.012, 6)
        );
        boltGeo.rotateX(Math.PI / 2);
        const rMax = Math.max(1, boltRows - 1);
        const cMax = Math.max(1, boltCols - 1);
        for (let r = 0; r < boltRows; r++) {
          for (let c = 0; c < boltCols; c++) {
            if (r > 0 && r < boltRows - 1 && c > 0 && c < boltCols - 1) continue;
            const bx = -w * 0.42 + (w * 0.84 * c) / cMax;
            const by = -h * 0.4 + (h * 0.8 * r) / rMax;
            const bolt = new THREE.Mesh(boltGeo, MAT.oliveDark);
            bolt.position.set(bx, by, 0);
            g.add(bolt);
          }
        }
        return g;
      }

      function createTowShackle() {
        const g = new THREE.Group();
        const lug = new THREE.Mesh(
          tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.14, 0.12)),
          MAT.oliveDark
        );
        g.add(lug);

        const pin = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.15, 12)),
          MAT.shackleSteel
        );
        pin.rotation.z = Math.PI / 2;
        pin.position.set(0, -0.02, 0.045);
        g.add(pin);

        const bow = new THREE.Mesh(
          tracker.trackGeo(
            new THREE.TorusGeometry(0.068, 0.021, 10, 18, Math.PI * 1.35)
          ),
          MAT.shackleSteel
        );
        bow.rotation.y = Math.PI / 2;
        bow.rotation.z = -Math.PI * 0.675;
        bow.position.set(0, -0.085, 0.055);
        g.add(bow);

        return g;
      }

      stryker = new THREE.Group();

      // 3A. MAIN FACETED HULL
      hullGroup = new THREE.Group();
      stryker.add(hullGroup);

      const coreShape = new THREE.Shape();
      coreShape.moveTo(-2.85, 0.5);
      coreShape.lineTo(2.55, 0.48);
      coreShape.lineTo(3.45, 1.24);
      coreShape.lineTo(1.52, 2.02);
      coreShape.lineTo(-3.26, 2.02);
      coreShape.lineTo(-3.44, 1.18);
      coreShape.closePath();

      const coreGeo = tracker.trackGeo(
        new THREE.ExtrudeGeometry(coreShape, {
          depth: 1.72,
          bevelEnabled: true,
          bevelThickness: 0.03,
          bevelSize: 0.03,
          bevelSegments: 2,
        })
      );
      coreGeo.translate(0, 0, -0.86);
      coreGeo.rotateY(-Math.PI / 2);
      const coreMesh = new THREE.Mesh(coreGeo, MAT.oliveHull);
      hullGroup.add(coreMesh);

      const upperShape = new THREE.Shape();
      upperShape.moveTo(-3.32, 1.22);
      upperShape.lineTo(3.45, 1.24);
      upperShape.lineTo(1.52, 2.02);
      upperShape.lineTo(-3.26, 2.02);
      upperShape.closePath();
      const upperGeo = tracker.trackGeo(
        new THREE.ExtrudeGeometry(upperShape, {
          depth: 2.36,
          bevelEnabled: true,
          bevelThickness: 0.025,
          bevelSize: 0.025,
          bevelSegments: 2,
        })
      );
      upperGeo.translate(0, 0, -1.18);
      upperGeo.rotateY(-Math.PI / 2);
      const upperMesh = new THREE.Mesh(upperGeo, MAT.oliveHull);
      hullGroup.add(upperMesh);

      const sponsonShape = new THREE.Shape();
      sponsonShape.moveTo(-3.3, 1.22);
      sponsonShape.lineTo(3.38, 1.24);
      sponsonShape.lineTo(1.52, 2.02);
      sponsonShape.lineTo(-3.26, 2.02);
      sponsonShape.closePath();

      const sponsonGeo = tracker.trackGeo(
        new THREE.ExtrudeGeometry(sponsonShape, {
          depth: 0.14,
          bevelEnabled: true,
          bevelThickness: 0.02,
          bevelSize: 0.02,
          bevelSegments: 2,
        })
      );
      sponsonGeo.translate(0, 0, -0.07);
      sponsonGeo.rotateY(-Math.PI / 2);

      const shelfGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.07, 6.68));
      const browGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.05, 0.86));
      const mudRearGeo = tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.34, 0.03));

      [-1, 1].forEach((side) => {
        const sponson = new THREE.Mesh(sponsonGeo, MAT.oliveHull);
        sponson.position.set(side * 1.23, 0, 0);
        sponson.rotation.z = side * 0.11;
        hullGroup.add(sponson);

        const shelf = new THREE.Mesh(shelfGeo, MAT.oliveDark);
        shelf.position.set(side * 1.24, 1.23, 0.04);
        hullGroup.add(shelf);

        [2.02, 0.72, -0.72, -2.02].forEach((wz) => {
          const brow = new THREE.Mesh(browGeo, MAT.oliveDark);
          brow.position.set(side * 1.29, 1.21, wz);
          hullGroup.add(brow);
        });

        const mudRear = new THREE.Mesh(mudRearGeo, MAT.rubber);
        mudRear.position.set(side * 1.15, 0.88, -2.74);
        mudRear.rotation.x = -0.15;
        hullGroup.add(mudRear);

        const tilePositions = [
          { z: 1.4, y: 1.58, w: 0.92, h: 0.44 },
          { z: 0.0, y: 1.58, w: 1.05, h: 0.44 },
          { z: -1.4, y: 1.58, w: 0.95, h: 0.44 },
          { z: -2.62, y: 1.58, w: 0.88, h: 0.44 },
        ];
        tilePositions.forEach((tp) => {
          const plate = createArmorPlate(tp.w, tp.h, 0.04, 3, 4, MAT.oliveArmor);
          plate.rotation.y = side * (Math.PI / 2);
          plate.rotation.x = -0.14;
          plate.position.set(side * 1.36, tp.y, tp.z);
          hullGroup.add(plate);
        });
      });

      const glacisAngle = Math.atan2(2.02 - 1.24, 3.45 - 1.52);
      const glacisPlateL = createArmorPlate(0.95, 1.55, 0.04, 4, 3, MAT.oliveArmor);
      glacisPlateL.rotation.x = -Math.PI / 2 + glacisAngle;
      glacisPlateL.position.set(0.62, 1.66, 2.48);
      hullGroup.add(glacisPlateL);

      const glacisPlateR = createArmorPlate(0.95, 1.55, 0.04, 4, 3, MAT.oliveArmor);
      glacisPlateR.rotation.x = -Math.PI / 2 + glacisAngle;
      glacisPlateR.position.set(-0.62, 1.66, 2.48);
      hullGroup.add(glacisPlateR);

      const noseBar = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(2.38, 0.08, 0.1)),
        MAT.oliveDark
      );
      noseBar.position.set(0, 1.24, 3.45);
      hullGroup.add(noseBar);

      const eyeGeo = tracker.trackGeo(new THREE.TorusGeometry(0.035, 0.012, 8, 14));
      eyeGeo.rotateY(Math.PI / 2);

      [-0.78, 0.78].forEach((sx) => {
        const shackle = createTowShackle();
        shackle.position.set(sx, 0.96, 3.16);
        shackle.rotation.x = -0.25;
        hullGroup.add(shackle);

        const eye = new THREE.Mesh(eyeGeo, MAT.oliveDark);
        eye.position.set(sx * 1.12, 1.48, 2.92);
        hullGroup.add(eye);
      });

      const towCableGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.56, 10));
      towCableGeo.rotateZ(Math.PI / 2);
      const towCable = new THREE.Mesh(towCableGeo, MAT.steelDark);
      towCable.position.set(0, 1.18, 3.43);
      hullGroup.add(towCable);

      const centerHatch = createArmorPlate(0.56, 0.42, 0.035, 2, 3, MAT.oliveDark);
      centerHatch.rotation.x = -Math.PI / 2 + glacisAngle;
      centerHatch.position.set(0, 1.78, 2.18);
      hullGroup.add(centerHatch);

      // 3B. FRONT HEADLIGHTS, BRUSH GUARDS & SIDE MIRRORS
      const hlBoxGeo = tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.16, 0.16));
      const outerRimGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.04, 18));
      outerRimGeo.rotateX(Math.PI / 2);
      const outerLensGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.045, 18));
      outerLensGeo.rotateX(Math.PI / 2);
      const innerRimGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 16));
      innerRimGeo.rotateX(Math.PI / 2);
      const innerLensGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.045, 16));
      innerLensGeo.rotateX(Math.PI / 2);
      const guardHGeo = tracker.trackGeo(new THREE.BoxGeometry(0.4, 0.016, 0.14));
      const guardVGeo = tracker.trackGeo(new THREE.BoxGeometry(0.016, 0.2, 0.14));
      const armVGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 8));
      const armHGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.18, 8));
      armHGeo.rotateZ(Math.PI / 2);
      const mirrorHeadGeo = tracker.trackGeo(new THREE.BoxGeometry(0.13, 0.24, 0.05));

      [-1, 1].forEach((side) => {
        const hlGroup = new THREE.Group();
        hlGroup.position.set(side * 1.06, 1.36, 3.2);

        const box = new THREE.Mesh(hlBoxGeo, MAT.oliveDark);
        hlGroup.add(box);

        const outerRim = new THREE.Mesh(outerRimGeo, MAT.steelDark);
        outerRim.position.set(side * 0.085, 0, 0.075);
        hlGroup.add(outerRim);

        const outerLens = new THREE.Mesh(outerLensGeo, MAT.headlightOn);
        outerLens.position.set(side * 0.085, 0, 0.08);
        hlGroup.add(outerLens);
        headlightMeshes.push(outerLens);

        const innerRim = new THREE.Mesh(innerRimGeo, MAT.steelDark);
        innerRim.position.set(-side * 0.08, 0, 0.075);
        hlGroup.add(innerRim);

        const innerLens = new THREE.Mesh(innerLensGeo, MAT.headlightOn);
        innerLens.position.set(-side * 0.08, 0, 0.08);
        hlGroup.add(innerLens);
        headlightMeshes.push(innerLens);

        const guardTop = new THREE.Mesh(guardHGeo, MAT.steelDark);
        guardTop.position.set(0, 0.095, 0.06);
        hlGroup.add(guardTop);
        const guardBot = new THREE.Mesh(guardHGeo, MAT.steelDark);
        guardBot.position.set(0, -0.095, 0.06);
        hlGroup.add(guardBot);
        [-0.19, 0.19].forEach((gx) => {
          const guardSide = new THREE.Mesh(guardVGeo, MAT.steelDark);
          guardSide.position.set(gx, 0, 0.06);
          hlGroup.add(guardSide);
        });

        hullGroup.add(hlGroup);

        const mirrorGroup = new THREE.Group();
        mirrorGroup.position.set(side * 1.24, 1.56, 2.52);

        const armV = new THREE.Mesh(armVGeo, MAT.steelDark);
        armV.position.set(side * 0.12, 0.2, 0.08);
        armV.rotation.z = -side * 0.18;
        mirrorGroup.add(armV);

        const armH = new THREE.Mesh(armHGeo, MAT.steelDark);
        armH.position.set(side * 0.06, 0.02, 0.04);
        mirrorGroup.add(armH);

        const mirrorHead = new THREE.Mesh(mirrorHeadGeo, MAT.steelDark);
        mirrorHead.position.set(side * 0.15, 0.34, 0.1);
        mirrorHead.rotation.y = -side * 0.25;
        mirrorGroup.add(mirrorHead);

        hullGroup.add(mirrorGroup);
      });

      // 3C. DRIVER'S STATION (+X / LEFT), ENGINE BAY (-X / RIGHT) & ROOF DECK
      const driverStation = new THREE.Group();
      driverStation.position.set(0.56, 2.04, 1.52);

      const driverCoaming = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.72, 0.11, 0.62)),
        MAT.oliveArmor
      );
      driverStation.add(driverCoaming);

      const periHoodGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.09, 0.14));
      const periGlassGeo = tracker.trackGeo(new THREE.BoxGeometry(0.13, 0.05, 0.02));
      [-0.2, 0, 0.2].forEach((px, idx) => {
        const periHood = new THREE.Mesh(periHoodGeo, MAT.oliveDark);
        periHood.position.set(px, 0.08, 0.22);
        periHood.rotation.y = (idx - 1) * -0.18;
        const periGlass = new THREE.Mesh(periGlassGeo, MAT.opticBlue);
        periGlass.position.set(0, 0, 0.068);
        periHood.add(periGlass);
        driverStation.add(periHood);
      });

      const dvePod = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.15, 0.2)),
        MAT.oliveDark
      );
      dvePod.position.set(0.24, 0.13, 0.05);
      const dveLens = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.08, 0.02)),
        MAT.opticBlue
      );
      dveLens.position.set(0, 0.01, 0.1);
      dvePod.add(dveLens);
      driverStation.add(dvePod);
      hullGroup.add(driverStation);

      const frontEngineGrille = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.78, 0.03, 0.85)),
        MAT.grille
      );
      frontEngineGrille.rotation.x = glacisAngle;
      frontEngineGrille.position.set(-0.58, 1.84, 2.02);
      hullGroup.add(frontEngineGrille);

      const roofFrameGeo = tracker.trackGeo(new THREE.BoxGeometry(0.92, 0.05, 0.82));
      const roofMeshGeo = tracker.trackGeo(new THREE.BoxGeometry(0.82, 0.055, 0.72));
      [-1.12, -2.05].forEach((gz) => {
        const frame = new THREE.Mesh(roofFrameGeo, MAT.oliveDark);
        frame.position.set(-0.62, 2.04, gz);
        const mesh = new THREE.Mesh(roofMeshGeo, MAT.grille);
        frame.add(mesh);
        hullGroup.add(frame);
      });

      const exhaustPipeGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 1.35, 12));
      exhaustPipeGeo.rotateX(Math.PI / 2);
      const exhaustPipe = new THREE.Mesh(exhaustPipeGeo, MAT.steelDark);
      exhaustPipe.position.set(-1.3, 1.92, 0.72);
      hullGroup.add(exhaustPipe);

      const heatShield = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.04, 0.16, 1.25)),
        MAT.grille
      );
      heatShield.position.set(-1.36, 1.92, 0.72);
      hullGroup.add(heatShield);

      const rearHatchL = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.68, 0.06, 0.74)),
        MAT.oliveArmor
      );
      rearHatchL.position.set(0.58, 2.04, -1.65);
      hullGroup.add(rearHatchL);

      const cmdCupola = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.35, 0.09, 16)),
        MAT.oliveDark
      );
      cmdCupola.position.set(0.62, 2.05, -0.78);
      hullGroup.add(cmdCupola);

      // 3D. SIDE STOWAGE BASKETS, RUCKSACKS & PIONEER TOOLS
      const rackBarGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.02, 1.75));
      const vBarGeo = tracker.trackGeo(new THREE.BoxGeometry(0.018, 0.42, 0.018));
      const flapGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.1, 10));
      const strapGeo = tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.33, 0.025));
      const rearBoxGeo = tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.42, 0.34));

      [-1, 1].forEach((side) => {
        const basketGroup = new THREE.Group();
        basketGroup.position.set(side * 1.39, 1.72, -2.05);

        const topBar = new THREE.Mesh(rackBarGeo, MAT.steelDark);
        topBar.position.set(0, 0.22, 0);
        basketGroup.add(topBar);
        const botBar = new THREE.Mesh(rackBarGeo, MAT.steelDark);
        botBar.position.set(0, -0.18, 0);
        basketGroup.add(botBar);

        for (let vz = -0.82; vz <= 0.85; vz += 0.28) {
          const vBar = new THREE.Mesh(vBarGeo, MAT.steelDark);
          vBar.position.set(side * 0.085, 0.02, vz);
          basketGroup.add(vBar);
        }

        [-0.62, -0.21, 0.21, 0.62].forEach((pz, idx) => {
          const pack = new THREE.Group();
          pack.position.set(side * 0.01, 0.01, pz);
          const body = new THREE.Mesh(
            tracker.trackGeo(
              new THREE.CylinderGeometry(0.14, 0.15, 0.32 + (idx % 2) * 0.03, 10)
            ),
            MAT.packCanvas
          );
          body.scale.set(0.65, 1, 1.15);
          pack.add(body);

          const flap = new THREE.Mesh(flapGeo, MAT.oliveDark);
          flap.scale.set(0.68, 1, 1.18);
          flap.position.y = 0.12;
          pack.add(flap);

          [-0.08, 0.08].forEach((sz) => {
            const strap = new THREE.Mesh(strapGeo, MAT.steelDark);
            strap.position.z = sz;
            pack.add(strap);
          });
          basketGroup.add(pack);
        });

        hullGroup.add(basketGroup);

        const rearBox = new THREE.Mesh(rearBoxGeo, MAT.oliveDark);
        rearBox.position.set(side * 1.36, 1.68, -3.1);
        hullGroup.add(rearBox);
      });

      const shovelHandleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.35, 8));
      shovelHandleGeo.rotateX(Math.PI / 2);
      const shovelHandle = new THREE.Mesh(shovelHandleGeo, MAT.woodHandle);
      shovelHandle.position.set(1.37, 1.38, -1.95);
      hullGroup.add(shovelHandle);

      const shovelBlade = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.02, 0.18, 0.24)),
        MAT.steelDark
      );
      shovelBlade.position.set(1.37, 1.38, -2.72);
      hullGroup.add(shovelBlade);

      const pryBarGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 1.45, 8));
      pryBarGeo.rotateX(Math.PI / 2);
      const pryBar = new THREE.Mesh(pryBarGeo, MAT.steelDark);
      pryBar.position.set(1.37, 1.29, -1.88);
      hullGroup.add(pryBar);

      // 3E. REAR RAMP, PERSONNEL DOOR, TAILLIGHTS & ANTENNAS
      const rearGroup = new THREE.Group();
      hullGroup.add(rearGroup);

      const rampFrame = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(1.52, 1.24, 0.06)),
        MAT.oliveArmor
      );
      rampFrame.position.set(0, 1.34, -3.38);
      rampFrame.rotation.x = -0.12;
      rearGroup.add(rampFrame);

      const innerDoor = createArmorPlate(0.76, 1.02, 0.04, 3, 2, MAT.oliveHull);
      innerDoor.position.set(0, 1.32, -3.41);
      innerDoor.rotation.x = -0.12;
      rearGroup.add(innerDoor);

      const hingeGeo = tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.08, 0.05));
      [-0.36, 0.36].forEach((hx) => {
        [-0.3, 0.3].forEach((hy) => {
          const hinge = new THREE.Mesh(hingeGeo, MAT.oliveDark);
          hinge.position.set(hx, 1.32 + hy, -3.43);
          rearGroup.add(hinge);
        });
      });

      const latch = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.05)),
        MAT.steelDark
      );
      latch.position.set(0.24, 1.3, -3.44);
      rearGroup.add(latch);

      [-0.86, 0.86].forEach((sx) => {
        const shackle = createTowShackle();
        shackle.position.set(sx, 0.92, -3.32);
        shackle.rotation.y = Math.PI;
        rearGroup.add(shackle);
      });

      const tlHousingGeo = tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.08));
      const tlLampGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.04, 16));
      tlLampGeo.rotateX(Math.PI / 2);

      [-1, 1].forEach((side) => {
        const tlHousing = new THREE.Mesh(tlHousingGeo, MAT.steelDark);
        tlHousing.position.set(side * 0.98, 1.28, -3.41);
        rearGroup.add(tlHousing);

        [-0.075, 0.075].forEach((lx) => {
          const lamp = new THREE.Mesh(tlLampGeo, MAT.taillightOn);
          lamp.position.set(side * 0.98 + lx, 1.28, -3.44);
          rearGroup.add(lamp);
          taillightMeshes.push(lamp);
        });
      });

      const antennaCoords = [
        { x: 1.08, y: 2.04, z: -2.95, h: 1.45 },
        { x: -1.08, y: 2.04, z: -2.95, h: 1.45 },
        { x: 0.95, y: 2.04, z: -1.25, h: 1.2 },
        { x: -0.95, y: 2.04, z: -2.25, h: 1.15 },
      ];
      const antBaseGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.035, 0.045, 0.12, 10));
      antennaCoords.forEach((ac) => {
        const base = new THREE.Mesh(antBaseGeo, MAT.steelDark);
        base.position.set(ac.x, ac.y + 0.06, ac.z);
        hullGroup.add(base);
        const whip = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.005, 0.011, ac.h, 6)),
          MAT.steelDark
        );
        whip.position.set(ac.x, ac.y + 0.12 + ac.h / 2, ac.z);
        hullGroup.add(whip);
      });

      // 3F. 8x8 WHEELS, 3D TREAD LUGS & SUSPENSION
      const wheelRadius = 0.56;
      const wheelWidth = 0.36;
      const axleZ = [2.02, 0.72, -0.72, -2.02];

      const sharedTireCoreGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(
          wheelRadius - 0.032,
          wheelRadius - 0.032,
          wheelWidth - 0.06,
          36
        )
      );
      sharedTireCoreGeo.rotateZ(Math.PI / 2);

      const sharedShoulderGeo = tracker.trackGeo(
        new THREE.TorusGeometry(wheelRadius - 0.062, 0.046, 10, 36)
      );
      sharedShoulderGeo.rotateY(Math.PI / 2);

      const sharedSideGeo = tracker.trackGeo(
        new THREE.CircleGeometry(wheelRadius - 0.045, 36)
      );
      const sharedLugGeo = tracker.trackGeo(new THREE.BoxGeometry(0.135, 0.028, 0.066));
      const sharedCenterLugGeo = tracker.trackGeo(new THREE.BoxGeometry(0.085, 0.026, 0.058));

      const sharedRimOuterGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.285, 0.285, wheelWidth + 0.015, 28)
      );
      sharedRimOuterGeo.rotateZ(Math.PI / 2);

      const sharedRimDishGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.22, 0.24, wheelWidth + 0.025, 24)
      );
      sharedRimDishGeo.rotateZ(Math.PI / 2);

      const sharedBoltGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.01, 0.01, 0.026, 6)
      );
      sharedBoltGeo.rotateZ(Math.PI / 2);

      const sharedHubGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.115, 0.135, 0.085, 16)
      );
      sharedHubGeo.rotateZ(Math.PI / 2);

      const sharedCapGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.055, 0.055, 0.045, 12)
      );
      sharedCapGeo.rotateZ(Math.PI / 2);

      const valveGuardGeo = tracker.trackGeo(new THREE.BoxGeometry(0.03, 0.03, 0.16));

      function createWheel(side) {
        const wheelGroup = new THREE.Group();

        wheelGroup.add(new THREE.Mesh(sharedTireCoreGeo, MAT.rubber));
        [-1, 1].forEach((s) => {
          const shoulder = new THREE.Mesh(sharedShoulderGeo, MAT.rubber);
          shoulder.position.x = s * (wheelWidth / 2 - 0.042);
          wheelGroup.add(shoulder);
        });

        const outerSide = new THREE.Mesh(sharedSideGeo, MAT.tireSidewall);
        outerSide.rotation.y = side * (Math.PI / 2);
        outerSide.position.x = side * (wheelWidth / 2 + 0.002);
        wheelGroup.add(outerSide);

        const numLugs = 32;
        for (let i = 0; i < numLugs; i++) {
          const ang = (i / numLugs) * Math.PI * 2;
          const r = wheelRadius - 0.016;
          [-0.105, 0.105].forEach((ox, rowIdx) => {
            const lug = new THREE.Mesh(sharedLugGeo, MAT.rubber);
            const a = ang + rowIdx * (Math.PI / numLugs);
            lug.position.set(ox, Math.sin(a) * r, Math.cos(a) * r);
            lug.rotation.x = -a;
            lug.rotation.y = rowIdx === 0 ? 0.24 : -0.24;
            wheelGroup.add(lug);
          });
          if (i % 2 === 0) {
            const cLug = new THREE.Mesh(sharedCenterLugGeo, MAT.rubber);
            cLug.position.set(0, Math.sin(ang) * r, Math.cos(ang) * r);
            cLug.rotation.x = -ang;
            wheelGroup.add(cLug);
          }
        }

        wheelGroup.add(new THREE.Mesh(sharedRimOuterGeo, MAT.oliveDark));
        const dish = new THREE.Mesh(sharedRimDishGeo, MAT.oliveHull);
        dish.position.x = -side * 0.012;
        wheelGroup.add(dish);

        for (let b = 0; b < 18; b++) {
          const ba = (b / 18) * Math.PI * 2;
          const bolt = new THREE.Mesh(sharedBoltGeo, MAT.oliveArmor);
          bolt.position.set(
            side * (wheelWidth / 2 + 0.012),
            Math.sin(ba) * 0.252,
            Math.cos(ba) * 0.252
          );
          wheelGroup.add(bolt);
        }
        for (let n = 0; n < 10; n++) {
          const na = (n / 10) * Math.PI * 2;
          const nut = new THREE.Mesh(sharedBoltGeo, MAT.steelDark);
          nut.position.set(
            side * (wheelWidth / 2 + 0.018),
            Math.sin(na) * 0.155,
            Math.cos(na) * 0.155
          );
          wheelGroup.add(nut);
        }

        const hub = new THREE.Mesh(sharedHubGeo, MAT.oliveHull);
        hub.position.x = side * (wheelWidth / 2 + 0.014);
        wheelGroup.add(hub);

        const cap = new THREE.Mesh(sharedCapGeo, MAT.steelDark);
        cap.position.x = side * (wheelWidth / 2 + 0.048);
        wheelGroup.add(cap);

        const valveGuard = new THREE.Mesh(valveGuardGeo, MAT.steelDark);
        valveGuard.position.set(side * (wheelWidth / 2 + 0.042), 0, 0.08);
        wheelGroup.add(valveGuard);

        return wheelGroup;
      }

      const diffGeo = tracker.trackGeo(new THREE.SphereGeometry(0.16, 12, 12));
      const axleTubeGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 2.05, 10));
      axleTubeGeo.rotateZ(Math.PI / 2);
      const strutGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.48, 8));

      axleZ.forEach((az, axleIdx) => {
        const diff = new THREE.Mesh(diffGeo, MAT.steelDark);
        diff.position.set(0, 0.56, az);
        stryker.add(diff);

        const axleTube = new THREE.Mesh(axleTubeGeo, MAT.steelDark);
        axleTube.position.set(0, 0.56, az);
        stryker.add(axleTube);

        [-1, 1].forEach((side) => {
          const strut = new THREE.Mesh(strutGeo, MAT.steelDark);
          strut.position.set(side * 0.92, 0.8, az);
          strut.rotation.z = -side * 0.15;
          stryker.add(strut);

          const pivot = new THREE.Group();
          pivot.position.set(side * 1.13, wheelRadius, az);
          const wheel = createWheel(side);
          pivot.add(wheel);
          stryker.add(pivot);

          if (axleIdx < 2) {
            steerablePivots.push({ pivot, axleIdx });
          }
        });
      });

      // 3G. KONGSBERG PROTECTOR MCT-30 UNMANNED TURRET & 30mm XM813 BUSHMASTER II AUTOCANNON
      turretGroup = new THREE.Group();
      turretGroup.position.set(0, 2.02, 0.06);
      stryker.add(turretGroup);

      const turretRing = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.74, 0.78, 0.09, 28)),
        MAT.oliveDark
      );
      turretRing.position.y = 0.045;
      turretGroup.add(turretRing);

      const turretBase = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.96, 0.24, 1.08)),
        MAT.oliveHull
      );
      turretBase.position.set(0, 0.21, -0.05);
      turretGroup.add(turretBase);

      const bustle = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(1.06, 0.34, 0.62)),
        MAT.oliveArmor
      );
      bustle.position.set(0, 0.36, -0.46);
      turretGroup.add(bustle);

      const smokeTubeGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.19, 10));
      smokeTubeGeo.rotateX(Math.PI / 2);

      [-1, 1].forEach((side) => {
        const cheek = createArmorPlate(0.68, 0.3, 0.04, 2, 3, MAT.oliveArmor);
        cheek.rotation.y = side * (Math.PI / 2);
        cheek.position.set(side * 0.52, 0.34, 0.05);
        turretGroup.add(cheek);

        const smokeBank = new THREE.Group();
        smokeBank.position.set(side * 0.56, 0.26, 0.44);
        smokeBank.rotation.y = side * 0.32;
        smokeBank.rotation.x = -0.35;
        for (let t = 0; t < 4; t++) {
          const tube = new THREE.Mesh(smokeTubeGeo, MAT.oliveDark);
          tube.position.set((t - 1.5) * 0.068, (t % 2) * 0.02, 0);
          smokeBank.add(tube);
        }
        turretGroup.add(smokeBank);
      });

      const sightPod = new THREE.Group();
      sightPod.position.set(0.32, 0.62, 0.14);

      const sightMount = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.34, 0.22, 0.38)),
        MAT.oliveDark
      );
      sightMount.position.set(0, -0.14, -0.05);
      sightPod.add(sightMount);

      const sightHead = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.3, 0.4)),
        MAT.oliveArmor
      );
      sightPod.add(sightHead);

      const visor = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.44, 0.04, 0.12)),
        MAT.oliveDark
      );
      visor.position.set(0, 0.15, 0.22);
      sightPod.add(visor);

      const lensL = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.03)),
        MAT.opticBlue
      );
      lensL.position.set(0.1, 0.02, 0.195);
      sightPod.add(lensL);

      const lensRGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.03, 18));
      lensRGeo.rotateX(Math.PI / 2);
      const lensR = new THREE.Mesh(lensRGeo, MAT.opticBlue);
      lensR.position.set(-0.1, 0.02, 0.195);
      sightPod.add(lensR);

      turretGroup.add(sightPod);

      const gpsDome = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.09, 0.11, 0.07, 16)),
        MAT.oliveDark
      );
      gpsDome.position.set(-0.28, 0.56, -0.45);
      turretGroup.add(gpsDome);

      const turretWhip = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.004, 0.009, 0.95, 6)),
        MAT.steelDark
      );
      turretWhip.position.set(-0.42, 0.95, -0.62);
      turretGroup.add(turretWhip);

      gunPivot = new THREE.Group();
      gunPivot.position.set(-0.14, 0.44, 0.22);
      turretGroup.add(gunPivot);

      const mantlet = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.28, 0.62)),
        MAT.oliveDark
      );
      mantlet.position.set(0, 0, 0.12);
      gunPivot.add(mantlet);

      const ammoChute = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.18, 0.44)),
        MAT.oliveArmor
      );
      ammoChute.position.set(-0.24, -0.02, 0.05);
      gunPivot.add(ammoChute);

      const recoilCylGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.55, 12));
      recoilCylGeo.rotateX(Math.PI / 2);
      const recoilCyl = new THREE.Mesh(recoilCylGeo, MAT.oliveDark);
      recoilCyl.position.set(0, 0.11, 0.52);
      gunPivot.add(recoilCyl);

      barrelRecoilGroup = new THREE.Group();
      gunPivot.add(barrelRecoilGroup);

      const barrelCollarGeo = tracker.trackGeo(
        new THREE.CylinderGeometry(0.078, 0.092, 0.42, 16)
      );
      barrelCollarGeo.rotateX(Math.PI / 2);
      const barrelCollar = new THREE.Mesh(barrelCollarGeo, MAT.oliveHull);
      barrelCollar.position.set(0, 0.01, 0.56);
      barrelRecoilGroup.add(barrelCollar);

      const barrelMainGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.036, 0.048, 1.55, 16));
      barrelMainGeo.rotateX(Math.PI / 2);
      const barrelMain = new THREE.Mesh(barrelMainGeo, MAT.steelDark);
      barrelMain.position.set(0, 0.01, 1.48);
      barrelRecoilGroup.add(barrelMain);

      const clampGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.058, 0.058, 0.1, 12));
      clampGeo.rotateX(Math.PI / 2);
      const clamp = new THREE.Mesh(clampGeo, MAT.oliveDark);
      clamp.position.set(0, 0.01, 1.12);
      barrelRecoilGroup.add(clamp);

      const muzzleBrakeGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.046, 0.2, 14));
      muzzleBrakeGeo.rotateX(Math.PI / 2);
      const muzzleBrake = new THREE.Mesh(muzzleBrakeGeo, MAT.steelDark);
      muzzleBrake.position.set(0, 0.01, 2.3);
      barrelRecoilGroup.add(muzzleBrake);

      const ringGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.022, 14));
      ringGeo.rotateX(Math.PI / 2);
      [-0.04, 0.04].forEach((mz) => {
        const ring = new THREE.Mesh(ringGeo, MAT.oliveDark);
        ring.position.set(0, 0.01, 2.3 + mz);
        barrelRecoilGroup.add(ring);
      });

      const muzzleTipGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.04, 12));
      muzzleTipGeo.rotateX(Math.PI / 2);
      const muzzleTip = new THREE.Mesh(muzzleTipGeo, MAT.steelDark);
      muzzleTip.position.set(0, 0.01, 2.36);
      barrelRecoilGroup.add(muzzleTip);

      const coaxBarrelGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.016, 0.02, 0.55, 10));
      coaxBarrelGeo.rotateX(Math.PI / 2);
      const coaxBarrel = new THREE.Mesh(coaxBarrelGeo, MAT.steelDark);
      coaxBarrel.position.set(-0.14, 0.02, 0.64);
      gunPivot.add(coaxBarrel);

      // 3H. MUZZLE FLASH, DYNAMIC LIGHT, TRACER & SMOKE SYSTEM
      muzzleOrigin = new THREE.Object3D();
      muzzleOrigin.position.set(0, 0.01, 2.42);
      barrelRecoilGroup.add(muzzleOrigin);

      muzzleLight = new THREE.PointLight(0xff9d2e, 0, 26, 1.5);
      muzzleLight.position.set(0, 0.01, 2.52);
      gunPivot.add(muzzleLight);

      flashGroup = new THREE.Group();
      flashGroup.position.set(0, 0.01, 2.45);
      flashGroup.visible = false;

      flashCoreMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfff6d1,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flashOuterMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff7b1c,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );

      const flashCoreGeo = tracker.trackGeo(new THREE.SphereGeometry(0.14, 10, 10));
      const flashCore = new THREE.Mesh(flashCoreGeo, flashCoreMat);
      flashCore.scale.set(1, 1, 2.2);
      flashGroup.add(flashCore);

      const flashConeGeo = tracker.trackGeo(new THREE.ConeGeometry(0.22, 0.95, 12));
      flashConeGeo.rotateX(Math.PI / 2);
      const flashCone = new THREE.Mesh(flashConeGeo, flashOuterMat);
      flashCone.position.z = 0.45;
      flashGroup.add(flashCone);

      const ventConeGeo = tracker.trackGeo(new THREE.ConeGeometry(0.13, 0.45, 10));
      [-1, 1].forEach((vs) => {
        const ventCone = new THREE.Mesh(ventConeGeo, flashOuterMat);
        ventCone.rotation.z = -vs * (Math.PI / 2.2);
        ventCone.position.set(vs * 0.2, 0, -0.1);
        flashGroup.add(ventCone);
      });
      gunPivot.add(flashGroup);

      const tracerMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffcf54,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.95,
        })
      );
      const tracerGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.35, 8));
      tracerGeo.rotateX(Math.PI / 2);
      tracerMesh = new THREE.Mesh(tracerGeo, tracerMat);
      tracerMesh.visible = false;
      root.add(tracerMesh);

      const smokeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.18, 10, 10));
      for (let i = 0; i < 14; i++) {
        const sMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({
            color: 0x8a8e87,
            roughness: 1,
            metalness: 0,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          })
        );
        const sm = new THREE.Mesh(smokeGeo, sMat);
        sm.visible = false;
        root.add(sm);
        smokePool.push({
          mesh: sm,
          vel: new THREE.Vector3(),
          life: 0,
          maxLife: 1,
          scale0: 0.6,
        });
      }

      enableCastReceiveShadows(stryker);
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

      root.add(stryker);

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
      if (action === 'burst') {
        triggerSingleShot(lastEvaluatedTime, true);
      } else if (action === 'fire' || action === 'shoot' || !action) {
        triggerSingleShot(lastEvaluatedTime, Boolean(manifest.settings?.burstMode));
      }
      stepSimulation(0, lastEvaluatedTime);
    },

    dispose() {
      stryker = null;
      hullGroup = null;
      turretGroup = null;
      gunPivot = null;
      barrelRecoilGroup = null;
      muzzleOrigin = null;
      muzzleLight = null;
      flashGroup = null;
      flashCoreMat = null;
      flashOuterMat = null;
      tracerMesh = null;
      smokePool = [];
      steerablePivots = [];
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

const strykerDragoonDefinition = {
  type: 'stryker-dragoon',
  label: 'M1296 Stryker Dragoon',
  description:
    '8x8 armored infantry carrier with Kongsberg MCT-30 turret and 30mm autocannon.',
  role: 'urban',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 3.2, depth: 7.4 },
  animation: {
    hasAnimation: true,
    ambientMotion: false,
    durationSeconds: 4.0,
    visibilityPolicy: 'cull-when-offscreen',
  },
  instances: [
    {
      id: 'stryker-dragoon-01',
      name: 'M1296 Stryker Dragoon',
      region: 'north',
      neighborhood: 'north-castle',
      settings: {
        turretDeg: 0,
        elevDeg: 0,
        steerDeg: 0,
        lightsOn: true,
        autoFire: false,
        burstMode: false,
      },
    },
  ],
  create: createStrykerDragoonElement,
};

export default strykerDragoonDefinition;
Id('steerVal');

      turretSlider.addEventListener('input', () => {
        const deg = Number(turretSlider.value);
        turretVal.textContent = deg + '°';
        turretGroup.rotation.y = THREE.MathUtils.degToRad(-deg);
      });

      elevSlider.addEventListener('input', () => {
        const deg = Number(elevSlider.value);
        elevVal.textContent = deg + '°';
        gunPivot.rotation.x = THREE.MathUtils.degToRad(-deg);
      });

      steerSlider.addEventListener('input', () => {
        const deg = Number(steerSlider.value);
        steerVal.textContent = deg + '°';
        const rad = THREE.MathUtils.degToRad(-deg);
        steerablePivots.forEach(({ pivot, axleIdx }) => {
          // Axle 1 turns full angle, Axle 2 turns ~45% angle (realistic 8x8 steering)
          pivot.rotation.y = axleIdx === 0 ? rad : rad * 0.45;
        });
      });

      let lightsOn = true;
      const lightsBtn = document.getElementById('lightsBtn');
      lightsBtn.addEventListener('click', () => {
        lightsOn = !lightsOn;
        lightsBtn.classList.toggle('on', lightsOn);
        lightsBtn.textContent = lightsOn ? 'الأضواء: تشغيل' : 'الأضواء: إيقاف';
        headlightMeshes.forEach((m) => {
          m.material = lightsOn ? MAT.headlightOn : MAT.headlightOff;
        });
        taillightMeshes.forEach((m) => {
          m.material = lightsOn ? MAT.taillightOn : MAT.taillightOff;
        });
      });

      let autoSpin = false;
      const spinBtn = document.getElementById('spinBtn');
      spinBtn.addEventListener('click', () => {
        autoSpin = !autoSpin;
        spinBtn.classList.toggle('on', autoSpin);
        controls.autoRotate = autoSpin;
        controls.autoRotateSpeed = 1.4;
      });

      let studioMode = true;
      const envBtn = document.getElementById('envBtn');
      envBtn.addEventListener('click', () => {
        studioMode = !studioMode;
        if (studioMode) {
          scene.background.setHex(0x1b1d1f);
          scene.fog.color.setHex(0x1b1d1f);
          keyLight.intensity = 1.48;
          keyLight.color.setHex(0xfff7ea);
          envBtn.textContent = 'إضاءة: استوديو';
        } else {
          scene.background.setHex(0x8896a3);
          scene.fog.color.setHex(0x8896a3);
          keyLight.intensity = 2.4;
          keyLight.color.setHex(0xfff1d6);
          envBtn.textContent = 'إضاءة: نهار';
        }
      });

      document.getElementById('resetBtn').addEventListener('click', () => {
        turretSlider.value = 0;
        elevSlider.value = 0;
        steerSlider.value = 0;
        turretSlider.dispatchEvent(new Event('input'));
        elevSlider.dispatchEvent(new Event('input'));
        steerSlider.dispatchEvent(new Event('input'));
        autoSpin = false;
        controls.autoRotate = false;
        spinBtn.classList.remove('on');
        goToView('hero');
      });

      const controlsPanel = document.getElementById('controlsPanel');
      const togglePanelBtn = document.getElementById('togglePanelBtn');
      togglePanelBtn.addEventListener('click', () => {
        controlsPanel.classList.toggle('collapsed');
        togglePanelBtn.textContent = controlsPanel.classList.contains('collapsed') ? 'إظهار' : 'إخفاء';
      });

      // Expose helper for automated camera testing
      window.__setStrykerView = goToView;

      // =========================================================
      // 5. ANIMATION LOOP & RESIZE
      // =========================================================
      window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      });

      // =========================================================
      // 4B. 30mm XM813 FIRING ANIMATION, RECOIL & AUDIO
      // =========================================================
      let audioCtx = null;
      function playCannonSound() {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          if (!audioCtx) audioCtx = new AC();
          if (audioCtx.state === 'suspended') audioCtx.resume();
          const now = audioCtx.currentTime;

          // Low punchy cannon thump
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(145, now);
          osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
          gain.gain.setValueAtTime(0.55, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
          osc.connect(gain).connect(audioCtx.destination);
          osc.start(now);
          osc.stop(now + 0.25);

          // Sharp propellant crack (filtered noise)
          const bufSize = Math.floor(audioCtx.sampleRate * 0.18);
          const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
          const data = buf.getChannelData(0);
          for (let i = 0; i < bufSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.22));
          }
          const noise = audioCtx.createBufferSource();
          noise.buffer = buf;
          const filter = audioCtx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1800, now);
          filter.frequency.exponentialRampToValueAtTime(220, now + 0.18);
          const nGain = audioCtx.createGain();
          nGain.gain.setValueAtTime(0.45, now);
          nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          noise.connect(filter).connect(nGain).connect(audioCtx.destination);
          noise.start(now);
        } catch (err) {}
      }

      const fireState = {
        recoil: 0,
        chassisPitch: 0,
        chassisPitchVel: 0,
        flashLife: 0,
        tracerActive: false,
        tracerPos: new THREE.Vector3(),
        tracerDir: new THREE.Vector3(),
        tracerLife: 0,
        burstMode: false,
        burstQueue: 0,
        burstTimer: 0
      };

      function spawnSmokePuff(worldPos, forwardDir) {
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life <= 0) {
            p.life = 1.0;
            p.maxLife = 0.85 + Math.random() * 0.45;
            p.scale0 = 0.55 + Math.random() * 0.45;
            p.mesh.position.copy(worldPos).addScaledVector(forwardDir, 0.1 + Math.random() * 0.25);
            p.mesh.scale.setScalar(p.scale0);
            p.vel.copy(forwardDir).multiplyScalar(1.8 + Math.random() * 1.4);
            p.vel.x += (Math.random() - 0.5) * 0.9;
            p.vel.y += 0.55 + Math.random() * 0.55;
            p.vel.z += (Math.random() - 0.5) * 0.9;
            p.mesh.material.opacity = 0.48;
            p.mesh.visible = true;
            break;
          }
        }
      }

      function triggerSingleShot() {
        fireState.recoil = 0.24;
        fireState.flashLife = 1.0;
        fireState.chassisPitchVel = -0.045;

        // World position & direction of muzzle
        muzzleOrigin.updateWorldMatrix(true, false);
        const mPos = new THREE.Vector3();
        muzzleOrigin.getWorldPosition(mPos);
        const mQuat = new THREE.Quaternion();
        muzzleOrigin.getWorldQuaternion(mQuat);
        const mDir = new THREE.Vector3(0, 0, 1).applyQuaternion(mQuat).normalize();

        // Launch glowing 30mm tracer
        fireState.tracerActive = true;
        fireState.tracerLife = 0.55;
        fireState.tracerPos.copy(mPos);
        fireState.tracerDir.copy(mDir);
        tracerMesh.position.copy(mPos);
        tracerMesh.quaternion.copy(mQuat);
        tracerMesh.rotateX(Math.PI / 2);
        tracerMesh.visible = true;

        // Spawn 4 expanding muzzle smoke puffs
        for (let k = 0; k < 4; k++) {
          spawnSmokePuff(mPos, mDir);
        }

        // Randomize flash rotation for natural organic look
        flashGroup.rotation.z = Math.random() * Math.PI * 2;
        flashGroup.scale.setScalar(0.9 + Math.random() * 0.35);
        flashGroup.visible = true;
        muzzleLight.intensity = 22.0;

        playCannonSound();
        requestRender(80);
      }

      function triggerFire() {
        if (fireState.burstMode) {
          fireState.burstQueue = 3;
          fireState.burstTimer = 0;
        } else {
          triggerSingleShot();
        }
        requestRender(90);
      }

      document.getElementById('fireBtn').addEventListener('click', triggerFire);
      const burstBtn = document.getElementById('burstBtn');
      burstBtn.addEventListener('click', () => {
        fireState.burstMode = !fireState.burstMode;
        burstBtn.classList.toggle('on', fireState.burstMode);
        burstBtn.textContent = fireState.burstMode ? 'الوضع: رشقة 3' : 'الوضع: طلقة';
      });
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          triggerFire();
        }
      });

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
      window.addEventListener('resize', () => requestRender(5));

      let lastTime = performance.now();
      function animate(now) {
        requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        let active = false;

        // Handle 3-round burst queue (XM813 ~200 rpm -> ~0.22s spacing)
        if (fireState.burstQueue > 0) {
          fireState.burstTimer -= dt;
          if (fireState.burstTimer <= 0) {
            fireState.burstQueue--;
            fireState.burstTimer = 0.20;
            triggerSingleShot();
          }
          active = true;
        }

        // Smooth barrel recoil spring return
        if (fireState.recoil > 0.0005) {
          fireState.recoil *= Math.pow(0.001, dt);
          barrelRecoilGroup.position.z = -fireState.recoil;
          active = true;
        } else {
          barrelRecoilGroup.position.z = 0;
        }

        // Subtle hull suspension pitch impulse from firing
        if (Math.abs(fireState.chassisPitch) > 0.0002 || Math.abs(fireState.chassisPitchVel) > 0.0002) {
          const springK = 38.0;
          const damping = 9.5;
          const accel = -springK * fireState.chassisPitch - damping * fireState.chassisPitchVel;
          fireState.chassisPitchVel += accel * dt;
          fireState.chassisPitch += fireState.chassisPitchVel * dt;
          hullGroup.rotation.x = fireState.chassisPitch;
          turretGroup.rotation.x = fireState.chassisPitch * 0.9;
          active = true;
        } else {
          hullGroup.rotation.x = 0;
          turretGroup.rotation.x = 0;
        }

        // Muzzle flash & environment reflection decay
        if (fireState.flashLife > 0) {
          fireState.flashLife = Math.max(0, fireState.flashLife - dt * 11.5);
          const f = fireState.flashLife;
          muzzleLight.intensity = 22.0 * f * f;
          flashCoreMat.opacity = 0.95 * f;
          flashOuterMat.opacity = 0.78 * f;
          if (f <= 0.01) {
            flashGroup.visible = false;
            muzzleLight.intensity = 0;
          }
          active = true;
        }

        // Tracer projectile flight
        if (fireState.tracerActive) {
          fireState.tracerLife -= dt;
          fireState.tracerPos.addScaledVector(fireState.tracerDir, 72 * dt);
          tracerMesh.position.copy(fireState.tracerPos);
          if (fireState.tracerLife <= 0) {
            fireState.tracerActive = false;
            tracerMesh.visible = false;
          }
          active = true;
        }

        // Expanding smoke puffs
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life > 0) {
            p.life -= dt / p.maxLife;
            if (p.life <= 0) {
              p.life = 0;
              p.mesh.visible = false;
            } else {
              p.mesh.position.addScaledVector(p.vel, dt);
              p.vel.multiplyScalar(Math.pow(0.25, dt));
              const progress = 1 - p.life;
              p.mesh.scale.setScalar(p.scale0 + progress * 2.2);
              p.mesh.material.opacity = 0.42 * p.life * p.life;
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
    })();ow);
          filter.frequency.exponentialRampToValueAtTime(220, now + 0.18);
          const nGain = audioCtx.createGain();
          nGain.gain.setValueAtTime(0.45, now);
          nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          noise.connect(filter).connect(nGain).connect(audioCtx.destination);
          noise.start(now);
        } catch (err) {}
      }

      const fireState = {
        recoil: 0,
        chassisPitch: 0,
        chassisPitchVel: 0,
        flashLife: 0,
        tracerActive: false,
        tracerPos: new THREE.Vector3(),
        tracerDir: new THREE.Vector3(),
        tracerLife: 0,
        burstMode: false,
        burstQueue: 0,
        burstTimer: 0
      };

      function spawnSmokePuff(worldPos, forwardDir) {
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life <= 0) {
            p.life = 1.0;
            p.maxLife = 0.85 + Math.random() * 0.45;
            p.scale0 = 0.55 + Math.random() * 0.45;
            p.mesh.position.copy(worldPos).addScaledVector(forwardDir, 0.1 + Math.random() * 0.25);
            p.mesh.scale.setScalar(p.scale0);
            p.vel.copy(forwardDir).multiplyScalar(1.8 + Math.random() * 1.4);
            p.vel.x += (Math.random() - 0.5) * 0.9;
            p.vel.y += 0.55 + Math.random() * 0.55;
            p.vel.z += (Math.random() - 0.5) * 0.9;
            p.mesh.material.opacity = 0.48;
            p.mesh.visible = true;
            break;
          }
        }
      }

      function triggerSingleShot() {
        fireState.recoil = 0.24;
        fireState.flashLife = 1.0;
        fireState.chassisPitchVel = -0.045;

        // World position & direction of muzzle
        muzzleOrigin.updateWorldMatrix(true, false);
        const mPos = new THREE.Vector3();
        muzzleOrigin.getWorldPosition(mPos);
        const mQuat = new THREE.Quaternion();
        muzzleOrigin.getWorldQuaternion(mQuat);
        const mDir = new THREE.Vector3(0, 0, 1).applyQuaternion(mQuat).normalize();

        // Launch glowing 30mm tracer
        fireState.tracerActive = true;
        fireState.tracerLife = 0.55;
        fireState.tracerPos.copy(mPos);
        fireState.tracerDir.copy(mDir);
        tracerMesh.position.copy(mPos);
        tracerMesh.quaternion.copy(mQuat);
        tracerMesh.rotateX(Math.PI / 2);
        tracerMesh.visible = true;

        // Spawn 4 expanding muzzle smoke puffs
        for (let k = 0; k < 4; k++) {
          spawnSmokePuff(mPos, mDir);
        }

        // Randomize flash rotation for natural organic look
        flashGroup.rotation.z = Math.random() * Math.PI * 2;
        flashGroup.scale.setScalar(0.9 + Math.random() * 0.35);
        flashGroup.visible = true;
        muzzleLight.intensity = 22.0;

        playCannonSound();
        requestRender(80);
      }

      function triggerFire() {
        if (fireState.burstMode) {
          fireState.burstQueue = 3;
          fireState.burstTimer = 0;
        } else {
          triggerSingleShot();
        }
        requestRender(90);
      }

      document.getElementById('fireBtn').addEventListener('click', triggerFire);
      const burstBtn = document.getElementById('burstBtn');
      burstBtn.addEventListener('click', () => {
        fireState.burstMode = !fireState.burstMode;
        burstBtn.classList.toggle('on', fireState.burstMode);
        burstBtn.textContent = fireState.burstMode ? 'الوضع: رشقة 3' : 'الوضع: طلقة';
      });
      window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          triggerFire();
        }
      });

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
      window.addEventListener('resize', () => requestRender(5));

      let lastTime = performance.now();
      function animate(now) {
        requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        let active = false;

        // Handle 3-round burst queue (XM813 ~200 rpm -> ~0.22s spacing)
        if (fireState.burstQueue > 0) {
          fireState.burstTimer -= dt;
          if (fireState.burstTimer <= 0) {
            fireState.burstQueue--;
            fireState.burstTimer = 0.20;
            triggerSingleShot();
          }
          active = true;
        }

        // Smooth barrel recoil spring return
        if (fireState.recoil > 0.0005) {
          fireState.recoil *= Math.pow(0.001, dt);
          barrelRecoilGroup.position.z = -fireState.recoil;
          active = true;
        } else {
          barrelRecoilGroup.position.z = 0;
        }

        // Subtle hull suspension pitch impulse from firing
        if (Math.abs(fireState.chassisPitch) > 0.0002 || Math.abs(fireState.chassisPitchVel) > 0.0002) {
          const springK = 38.0;
          const damping = 9.5;
          const accel = -springK * fireState.chassisPitch - damping * fireState.chassisPitchVel;
          fireState.chassisPitchVel += accel * dt;
          fireState.chassisPitch += fireState.chassisPitchVel * dt;
          hullGroup.rotation.x = fireState.chassisPitch;
          turretGroup.rotation.x = fireState.chassisPitch * 0.9;
          active = true;
        } else {
          hullGroup.rotation.x = 0;
          turretGroup.rotation.x = 0;
        }

        // Muzzle flash & environment reflection decay
        if (fireState.flashLife > 0) {
          fireState.flashLife = Math.max(0, fireState.flashLife - dt * 11.5);
          const f = fireState.flashLife;
          muzzleLight.intensity = 22.0 * f * f;
          flashCoreMat.opacity = 0.95 * f;
          flashOuterMat.opacity = 0.78 * f;
          if (f <= 0.01) {
            flashGroup.visible = false;
            muzzleLight.intensity = 0;
          }
          active = true;
        }

        // Tracer projectile flight
        if (fireState.tracerActive) {
          fireState.tracerLife -= dt;
          fireState.tracerPos.addScaledVector(fireState.tracerDir, 72 * dt);
          tracerMesh.position.copy(fireState.tracerPos);
          if (fireState.tracerLife <= 0) {
            fireState.tracerActive = false;
            tracerMesh.visible = false;
          }
          active = true;
        }

        // Expanding smoke puffs
        for (let i = 0; i < smokePool.length; i++) {
          const p = smokePool[i];
          if (p.life > 0) {
            p.life -= dt / p.maxLife;
            if (p.life <= 0) {
              p.life = 0;
              p.mesh.visible = false;
            } else {
              p.mesh.position.addScaledVector(p.vel, dt);
              p.vel.multiplyScalar(Math.pow(0.25, dt));
              const progress = 1 - p.life;
              p.mesh.scale.setScalar(p.scale0 + progress * 2.2);
              p.mesh.material.opacity = 0.42 * p.life * p.life;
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