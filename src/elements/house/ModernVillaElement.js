// src/elements/house/ModernVillaElement.js
import * as THREE from 'three';
import { ElementResourceTracker, countObjectMeshAndTriangleStats } from '../shared/materialUtils';

function makeTravertineTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([221, 213, 199, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ddd5c7';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,242,0.16)' : 'rgba(165,152,135,0.13)';
      ctx.fillRect((i * 53) % 512, (i * 97) % 512, 24 + (i % 45), 2 + (i % 6));
    }
    ctx.strokeStyle = 'rgba(130, 118, 102, 0.25)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 512; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    for (let x = 0; x < 512; x += 256) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDarkMarbleTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([24, 26, 31, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#181a1f';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 28; i++) {
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(222, 182, 110, 0.42)' : 'rgba(225, 228, 235, 0.22)';
      ctx.lineWidth = 1.2 + (i % 3);
      ctx.beginPath();
      let x = (i * 47) % 512;
      let y = 0;
      ctx.moveTo(x, y);
      while (y < 512) {
        y += 32;
        x += (((i * 19 + y) % 40) - 20);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePaverTexture(baseColor, lineColor, grid) {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([199, 191, 178, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, 512, 512);
    const step = 512 / grid;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePoolWaterTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([26, 163, 216, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#1aa3d8');
    grad.addColorStop(0.5, '#25b8e8');
    grad.addColorStop(1, '#158ec2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(210, 248, 255, 0.30)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 36; i++) {
      ctx.beginPath();
      const cx = (i * 59) % 256;
      const cy = (i * 83) % 256;
      const r = 8 + (i % 18);
      ctx.ellipse(cx, cy, r, r * 0.55, i * 0.3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGrassTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([54, 88, 28, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#36581c';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#477026' : i % 2 === 0 ? '#2b4715' : '#537e2e';
      ctx.fillRect((i * 41) % 256, (i * 73) % 256, 3, 5);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWallWashTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 214, 145, 200]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 256);
    const gTop = ctx.createRadialGradient(64, 88, 2, 64, 65, 58);
    gTop.addColorStop(0.0, 'rgba(255, 214, 145, 0.78)');
    gTop.addColorStop(0.35, 'rgba(255, 180, 88, 0.32)');
    gTop.addColorStop(1.0, 'rgba(255, 160, 60, 0.0)');
    ctx.fillStyle = gTop;
    ctx.fillRect(0, 0, 128, 128);

    const gBot = ctx.createRadialGradient(64, 168, 2, 64, 190, 58);
    gBot.addColorStop(0.0, 'rgba(255, 214, 145, 0.78)');
    gBot.addColorStop(0.35, 'rgba(255, 180, 88, 0.32)');
    gBot.addColorStop(1.0, 'rgba(255, 160, 60, 0.0)');
    ctx.fillStyle = gBot;
    ctx.fillRect(0, 128, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

function makeVillaLabelTexture(labelText) {
  if (typeof document === 'undefined' || !labelText) return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 52, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(labelText).slice(0, 18), 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const VILLA_SCALE = 0.6;

export function createModernVillaElement(manifest) {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest?.id || 'modern-villa'}`;

  let world = null;
  let instancedWallWash = null;
  let instancedUplights = null;
  let instancedSconceLens = null;
  let instancedLanternGlass = null;
  let interiorGlowMat = null;
  let poolWaterMat = null;
  const pointLights = [];
  let lightsOn = true;
  let meshCount = 0;
  let triangleEstimate = 0;
  let mountTime = 0;
  let riseEnabled = false;
  let riseDuration = 2.0;

  return {
    id: manifest?.id || 'modern-villa-001',

    build(ctx) {
      pointLights.length = 0;
      riseEnabled = Boolean(ctx?.animation?.riseOnMount);
      riseDuration = ctx?.animation?.durationSeconds || 2.0;

      const stoneTex = tracker.trackTex(makeTravertineTexture());
      const darkMarbleTex = tracker.trackTex(makeDarkMarbleTexture());
      const patioTex = tracker.trackTex(makePaverTexture('#c7bfb2', 'rgba(90,82,72,0.35)', 6));
      const drivewayTex = tracker.trackTex(makePaverTexture('#7a7c80', 'rgba(40,42,46,0.45)', 10));
      const poolWaterTex = tracker.trackTex(makePoolWaterTexture());
      const grassTex = tracker.trackTex(makeGrassTexture());
      const wallWashTex = tracker.trackTex(makeWallWashTexture());

      const stoneColor = ctx?.settings?.color || 0xffffff;
      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: stoneColor,
          map: stoneTex,
          bumpMap: stoneTex,
          bumpScale: 0.015,
          roughness: 0.68,
          metalness: 0.05,
        })
      );
      const darkMarbleMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          map: darkMarbleTex,
          roughness: 0.16,
          metalness: 0.28,
        })
      );
      const woodTimberMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: ctx?.settings?.accentColor || 0x764523,
          roughness: 0.52,
          metalness: 0.06,
        })
      );
      const darkBackingMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.85 })
      );
      const blackFrameMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.25, metalness: 0.72 })
      );
      const glassMat = tracker.trackMat(
        new THREE.MeshPhysicalMaterial({
          color: 0x1c2633,
          roughness: 0.05,
          metalness: 0.12,
          transparent: true,
          opacity: 0.44,
          reflectivity: 0.95,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
        })
      );
      const railingGlassMat = tracker.trackMat(
        new THREE.MeshPhysicalMaterial({
          color: 0x222d3b,
          roughness: 0.08,
          transparent: true,
          opacity: 0.35,
          clearcoat: 0.9,
        })
      );
      interiorGlowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffd599,
          emissive: 0xffa842,
          emissiveIntensity: 0.78,
          roughness: 0.9,
        })
      );
      const patioStoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ map: patioTex, roughness: 0.72 })
      );
      const drivewayMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ map: drivewayTex, roughness: 0.76 })
      );
      const grassMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.94 })
      );
      poolWaterMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          map: poolWaterTex,
          color: 0x2ec4f0,
          emissive: 0x0a5373,
          emissiveIntensity: 0.45,
          roughness: 0.08,
          metalness: 0.22,
        })
      );
      const hedgeMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0x2f4d19, roughness: 0.9 }));
      const treeLeafMat1 = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b6320, roughness: 0.85 }));
      const treeLeafMat2 = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b7729, roughness: 0.85 }));
      const trunkMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.95 }));
      const sconceGlowMat = tracker.trackMat(new THREE.MeshBasicMaterial({ color: 0xffd89c }));
      const wallWashMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: wallWashTex,
          transparent: true,
          opacity: 0.78,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      );
      const poolRimMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0xd9d2c5, roughness: 0.55 }));
      const canopyMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.72, side: THREE.DoubleSide })
      );
      const loungerMat1 = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0xc8c0b4, roughness: 0.65 }));
      const loungerMat2 = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0xdcd6cb, roughness: 0.65 }));
      const pergolaRoofMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0xbcb5aa, roughness: 0.78 }));
      const doorWoodMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0x241d19, roughness: 0.42 }));
      const goldMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.18 })
      );
      const roofDeckMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0xbcb5a8, roughness: 0.85 }));
      const tailMat = tracker.trackMat(new THREE.MeshBasicMaterial({ color: 0xc82222 }));
      const uplightMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: wallWashTex,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );

      function addBox(parent, w, h, d, x, y, z, mat, cast = true, receive = true) {
        const mesh = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        parent.add(mesh);
        return mesh;
      }

      function addWindow(parent, w, h, x, y, z, rotY = 0) {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = rotY;
        addBox(g, w - 0.16, h - 0.16, 0.05, 0, 0, -0.06, interiorGlowMat, false, false);
        addBox(g, w - 0.12, h - 0.12, 0.04, 0, 0, 0.02, glassMat, false, false);
        const t = 0.075;
        addBox(g, w, t, 0.14, 0, h / 2 - t / 2, 0, blackFrameMat);
        addBox(g, w, t, 0.14, 0, -h / 2 + t / 2, 0, blackFrameMat);
        addBox(g, t, h, 0.14, -w / 2 + t / 2, 0, 0, blackFrameMat);
        addBox(g, t, h, 0.14, w / 2 - t / 2, 0, 0, blackFrameMat);
        addBox(g, 0.05, h - t * 2, 0.12, 0, 0, 0.02, blackFrameMat);
        if (h > 2.1) {
          addBox(g, w - t * 2, 0.045, 0.11, 0, h * 0.22, 0.02, blackFrameMat);
        }
        parent.add(g);
        return g;
      }

      const sconceTransforms = [];
      const wallWashTransforms = [];
      const woodSlatTransforms = [];
      const gateBarTransforms = [];
      const pillarLanternTransforms = [];
      const bushTransforms = [];
      const uplightTransforms = [];
      const dummy = new THREE.Object3D();

      function registerSconce(x, y, z, rotY, washScale = 1.0) {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sconceTransforms.push(dummy.matrix.clone());

        const offset = 0.025;
        const wx = x + Math.sin(rotY) * offset;
        const wz = z + Math.cos(rotY) * offset;
        dummy.position.set(wx, y, wz);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(1.15 * washScale, 2.2 * washScale, 1);
        dummy.updateMatrix();
        wallWashTransforms.push(dummy.matrix.clone());
      }

      function registerWoodSlats(x, y, z, height, lengthAlongZ, count, alongX = false) {
        const step = lengthAlongZ / count;
        for (let i = 0; i < count; i++) {
          const offset = -lengthAlongZ / 2 + step * (i + 0.5);
          if (alongX) {
            dummy.position.set(x + offset, y, z);
            dummy.rotation.set(0, 0, 0);
          } else {
            dummy.position.set(x, y, z + offset);
            dummy.rotation.set(0, Math.PI / 2, 0);
          }
          dummy.scale.set(0.065, height, 0.09);
          dummy.updateMatrix();
          woodSlatTransforms.push(dummy.matrix.clone());
        }
      }

      world = new THREE.Group();
      world.scale.setScalar(VILLA_SCALE);

      // ---------- Site & Ground (fits cleanly inside lot) ----------
      addBox(world, 34.4, 0.1, 20.4, 0, 0.05, 0, grassMat, false, true);
      addBox(world, 9.6, 0.14, 13.8, -9.5, 0.08, -0.6, patioStoneMat, false, true);
      addBox(world, 5.2, 0.14, 7.6, 0.3, 0.08, 6.8, patioStoneMat, false, true);
      addBox(world, 6.7, 0.14, 12.2, 9.85, 0.08, 4.4, drivewayMat, false, true);

      addBox(world, 4.55, 0.17, 8.35, -10.8, 0.09, 0.2, poolRimMat, false, true);
      addBox(world, 4.1, 0.06, 7.9, -10.8, 0.155, 0.2, poolWaterMat, false, true);

      const patioSet = new THREE.Group();
      world.add(patioSet);
      const pole = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 2.55, 10)),
        blackFrameMat
      );
      pole.position.set(-7.1, 1.38, -1.6);
      pole.castShadow = true;
      patioSet.add(pole);
      const canopy = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(1.6, 0.52, 8)), canopyMat);
      canopy.position.set(-7.1, 2.58, -1.6);
      canopy.castShadow = true;
      patioSet.add(canopy);
      addBox(patioSet, 0.55, 0.42, 0.55, -7.1, 0.32, -1.6, blackFrameMat);

      [-0.2, 1.15].forEach((lz) => {
        addBox(patioSet, 1.95, 0.14, 0.78, -7.2, 0.22, lz, loungerMat1);
        const back = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.68, 0.12, 0.74)), loungerMat2);
        back.position.set(-6.45, 0.44, lz);
        back.rotation.z = -0.45;
        back.castShadow = true;
        patioSet.add(back);
      });

      const pergola = new THREE.Group();
      pergola.position.set(-11.2, 0.12, -8.0);
      world.add(pergola);
      addBox(pergola, 3.2, 0.12, 3.2, 0, 0.06, 0, patioStoneMat);
      [
        [-1.4, -1.4],
        [1.4, -1.4],
        [-1.4, 1.4],
        [1.4, 1.4],
      ].forEach(([px, pz]) => {
        addBox(pergola, 0.16, 2.6, 0.16, px, 1.35, pz, blackFrameMat);
      });
      addBox(pergola, 3.4, 0.16, 3.4, 0, 2.7, 0, pergolaRoofMat);

      // ---------- Parked Cars ----------
      function addCar(x, z, bodyColor) {
        const car = new THREE.Group();
        car.position.set(x, 0.14, z);
        const paint = tracker.trackMat(
          new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.14, metalness: 0.78 })
        );
        const cabinGlass = tracker.trackMat(
          new THREE.MeshPhysicalMaterial({ color: 0x0d121a, roughness: 0.05, metalness: 0.2, clearcoat: 1.0 })
        );
        const tireMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 }));
        const rimMat = tracker.trackMat(
          new THREE.MeshStandardMaterial({ color: 0xc8cdd4, metalness: 0.88, roughness: 0.2 })
        );

        addBox(car, 1.86, 0.56, 4.45, 0, 0.46, 0, paint);
        addBox(car, 1.58, 0.48, 2.28, 0, 0.96, -0.15, paint);
        addBox(car, 1.6, 0.36, 2.08, 0, 0.95, -0.15, cabinGlass);
        addBox(car, 0.18, 0.1, 0.14, -0.96, 0.78, 0.65, paint);
        addBox(car, 0.18, 0.1, 0.14, 0.96, 0.78, 0.65, paint);

        [
          [-0.9, 1.35],
          [0.9, 1.35],
          [-0.9, -1.35],
          [0.9, -1.35],
        ].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14)), tireMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.32, wz);
          w.castShadow = true;
          car.add(w);
          const rim = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.23, 10)), rimMat);
          rim.rotation.z = Math.PI / 2;
          rim.position.set(wx, 0.32, wz);
          car.add(rim);
        });

        addBox(car, 0.36, 0.11, 0.06, -0.62, 0.54, 2.23, sconceGlowMat, false, false);
        addBox(car, 0.36, 0.11, 0.06, 0.62, 0.54, 2.23, sconceGlowMat, false, false);
        addBox(car, 0.42, 0.09, 0.05, -0.6, 0.56, -2.23, tailMat, false, false);
        addBox(car, 0.42, 0.09, 0.05, 0.6, 0.56, -2.23, tailMat, false, false);
        world.add(car);
      }
      addCar(8.45, 3.1, 0x16181e);
      addCar(11.15, 3.1, 0xf2f4f7);

      // ---------- Main Two-Story Villa ----------
      const villa = new THREE.Group();
      world.add(villa);

      addBox(villa, 12.6, 0.32, 9.2, 0.4, 0.16, -1.0, stoneMat);
      addBox(villa, 3.5, 3.5, 8.4, -3.75, 2.07, -1.0, stoneMat);
      addBox(villa, 1.2, 3.3, 5.6, -6.1, 1.97, -1.0, stoneMat);
      addBox(villa, 4.0, 3.5, 7.4, 0.0, 2.07, -1.5, stoneMat);
      addBox(villa, 4.4, 3.5, 8.4, 4.2, 2.07, -1.0, stoneMat);

      for (let s = 0; s < 4; s++) {
        addBox(villa, 4.0, 0.09, 0.42, 0, 0.05 + s * 0.08, 3.5 - s * 0.36, patioStoneMat);
      }

      addBox(villa, 2.1, 2.7, 0.14, 0, 1.67, 2.22, blackFrameMat);
      addBox(villa, 1.85, 2.55, 0.08, 0, 1.67, 2.26, doorWoodMat);
      addBox(villa, 0.04, 1.6, 0.06, -0.1, 1.6, 2.32, goldMat);
      addBox(villa, 0.04, 1.6, 0.06, 0.1, 1.6, 2.32, goldMat);

      addBox(villa, 12.4, 0.36, 9.0, 0.45, 4.0, -1.0, stoneMat);
      addBox(villa, 4.3, 0.42, 1.5, 0.0, 4.02, 2.95, darkMarbleMat);
      addBox(villa, 0.42, 3.5, 0.42, -1.85, 2.07, 3.35, darkMarbleMat);
      addBox(villa, 0.42, 3.5, 0.42, 1.85, 2.07, 3.35, darkMarbleMat);

      addBox(villa, 3.5, 3.4, 8.4, -3.75, 5.88, -1.0, stoneMat);
      addBox(villa, 4.0, 3.4, 6.7, 0.0, 5.88, -1.85, stoneMat);
      addBox(villa, 3.8, 3.2, 0.12, 0.0, 5.88, 1.52, darkMarbleMat);
      addBox(villa, 4.4, 3.4, 8.4, 4.2, 5.88, -1.0, stoneMat);

      addBox(villa, 1.38, 7.85, 0.65, 2.65, 4.1, 3.32, darkMarbleMat);
      addBox(villa, 3.6, 0.95, 0.05, 0.0, 4.7, 3.55, railingGlassMat, false, false);
      addBox(villa, 3.65, 0.05, 0.07, 0.0, 5.18, 3.55, blackFrameMat);

      addBox(villa, 12.2, 0.48, 8.8, 0.45, 7.82, -1.0, stoneMat);
      addBox(villa, 11.4, 0.12, 8.0, 0.45, 7.64, -1.0, roofDeckMat);
      addBox(villa, 3.6, 0.85, 3.2, 1.2, 8.15, -3.1, stoneMat);

      // ---------- Windows ----------
      addWindow(villa, 2.1, 2.65, -3.85, 2.05, 3.22, 0);
      addWindow(villa, 2.1, 2.55, -3.85, 5.85, 3.22, 0);
      addWindow(villa, 2.5, 2.55, 0.0, 5.8, 1.58, 0);
      addWindow(villa, 2.2, 2.65, 4.75, 2.05, 3.22, 0);
      addWindow(villa, 2.2, 2.55, 4.75, 5.85, 3.22, 0);

      addBox(villa, 0.08, 7.25, 2.35, 6.42, 3.95, -2.05, darkBackingMat);
      registerWoodSlats(6.48, 3.95, -2.05, 7.25, 2.32, 18, false);
      addWindow(villa, 0.9, 1.35, 6.53, 2.1, -2.05, Math.PI / 2);
      addWindow(villa, 0.9, 1.35, 6.53, 5.85, -2.05, Math.PI / 2);

      addBox(villa, 0.14, 3.1, 2.4, 6.38, 2.05, 0.65, darkMarbleMat);
      addBox(villa, 0.14, 3.1, 2.4, 6.38, 5.85, 0.65, darkMarbleMat);
      addWindow(villa, 1.85, 2.55, 6.46, 2.05, 0.65, Math.PI / 2);
      addWindow(villa, 1.85, 2.55, 6.46, 5.85, 0.65, Math.PI / 2);
      addBox(villa, 0.05, 0.9, 2.5, 6.55, 4.65, 0.65, railingGlassMat, false, false);
      addBox(villa, 0.07, 0.05, 2.55, 6.55, 5.1, 0.65, blackFrameMat);

      addBox(villa, 0.08, 7.25, 2.2, -5.52, 3.95, -0.5, darkBackingMat);
      registerWoodSlats(-5.58, 3.95, -0.5, 7.25, 2.16, 17, false);
      addWindow(villa, 1.8, 2.55, -6.72, 2.0, -0.8, -Math.PI / 2);
      addWindow(villa, 1.7, 2.45, -5.55, 5.85, 1.4, -Math.PI / 2);
      addBox(villa, 0.05, 0.9, 2.3, -5.75, 4.65, 1.4, railingGlassMat, false, false);
      addBox(villa, 0.07, 0.05, 2.35, -5.75, 5.1, 1.4, blackFrameMat);
      addWindow(villa, 1.55, 1.9, -5.55, 1.9, -3.4, -Math.PI / 2);
      addWindow(villa, 1.1, 1.7, -5.55, 5.85, -3.4, -Math.PI / 2);

      addWindow(villa, 2.6, 2.35, -0.4, 1.85, -5.24, Math.PI);
      addWindow(villa, 0.95, 2.1, 3.6, 1.85, -5.24, Math.PI);
      addWindow(villa, 1.5, 1.4, -0.4, 5.85, -5.24, Math.PI);
      addWindow(villa, 0.95, 1.75, 3.6, 5.85, -5.24, Math.PI);

      // ---------- Sconces ----------
      [-5.1, -2.55].forEach((sx) => {
        registerSconce(sx, 2.2, 3.2, 0);
        registerSconce(sx, 5.9, 3.2, 0);
      });
      [-1.35, 1.35].forEach((sx) => {
        registerSconce(sx, 2.2, 2.2, 0, 0.9);
        registerSconce(sx, 5.9, 1.58, 0, 0.9);
      });
      registerSconce(2.65, 2.2, 3.645, 0, 1.0);
      registerSconce(2.65, 5.9, 3.645, 0, 1.0);
      [3.65, 6.0].forEach((sx) => {
        registerSconce(sx, 2.2, 3.2, 0);
        registerSconce(sx, 5.9, 3.2, 0);
      });
      [-3.8, -0.7, 2.3].forEach((sz) => {
        registerSconce(6.4, 2.2, sz, Math.PI / 2);
        registerSconce(6.4, 5.9, sz, Math.PI / 2);
      });
      [-4.6, -2.1, 2.5].forEach((sz) => {
        registerSconce(-5.5, 2.2, sz, -Math.PI / 2);
        registerSconce(-5.5, 5.9, sz, -Math.PI / 2);
      });
      [-4.6, 1.8, 5.5].forEach((sx) => {
        registerSconce(sx, 2.2, -5.2, Math.PI);
        registerSconce(sx, 5.9, -5.2, Math.PI);
      });

      // ---------- Perimeter Wall, Gates & Pillar Lanterns ----------
      const wallGroup = new THREE.Group();
      world.add(wallGroup);

      addBox(wallGroup, 35.0, 2.1, 0.35, 0, 1.05, -10.4, stoneMat);
      addBox(wallGroup, 0.35, 2.1, 21.0, -17.3, 1.05, 0.0, stoneMat);
      addBox(wallGroup, 0.35, 2.1, 21.0, 17.3, 1.05, 0.0, stoneMat);

      addBox(wallGroup, 14.8, 1.85, 0.35, -9.9, 0.92, 10.4, stoneMat);
      addBox(wallGroup, 3.8, 1.85, 0.35, 4.7, 0.92, 10.4, stoneMat);
      addBox(wallGroup, 4.3, 1.85, 0.35, 15.1, 0.92, 10.4, stoneMat);

      function registerGate(x, w) {
        addBox(wallGroup, w, 0.08, 0.1, x, 1.78, 10.4, blackFrameMat);
        addBox(wallGroup, w, 0.08, 0.1, x, 0.15, 10.4, blackFrameMat);
        for (let sx = -w / 2 + 0.18; sx < w / 2 - 0.1; sx += 0.22) {
          dummy.position.set(x + sx, 0.96, 10.4);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.055, 1.72, 0.1);
          dummy.updateMatrix();
          gateBarTransforms.push(dummy.matrix.clone());
        }
      }
      registerGate(0.3, 5.2);
      registerGate(9.85, 6.2);

      const pillarCoords = [
        [-17.3, 10.4],
        [-10.0, 10.4],
        [-2.5, 10.4],
        [2.9, 10.4],
        [6.6, 10.4],
        [13.1, 10.4],
        [17.3, 10.4],
        [-17.3, 0],
        [-17.3, -10.4],
        [17.3, 0],
        [17.3, -10.4],
        [-6, -10.4],
        [6, -10.4],
      ];
      pillarCoords.forEach(([px, pz]) => {
        addBox(wallGroup, 0.62, 2.35, 0.62, px, 1.18, pz, stoneMat);
        addBox(wallGroup, 0.72, 0.12, 0.72, px, 2.38, pz, stoneMat);
        dummy.position.set(px, 2.44, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pillarLanternTransforms.push(dummy.matrix.clone());
      });

      [-14, -6.5, 4.7, 15.2].forEach((sx) => registerSconce(sx, 1.22, 10.58, 0, 0.85));

      // ---------- Trees, Hedges & Bushes ----------
      function addTree(x, z, scale = 1.0) {
        const t = new THREE.Group();
        t.position.set(x, 0.05, z);
        const trunk = new THREE.Mesh(
          tracker.trackGeo(new THREE.CylinderGeometry(0.15 * scale, 0.24 * scale, 2.3 * scale, 8)),
          trunkMat
        );
        trunk.position.y = 1.15 * scale;
        trunk.castShadow = true;
        t.add(trunk);

        const puffs = [
          [0, 2.85, 0, 1.35, treeLeafMat1],
          [0.65, 2.5, 0.45, 0.95, treeLeafMat2],
          [-0.65, 2.6, -0.35, 1.05, treeLeafMat1],
          [0.2, 3.65, -0.25, 1.0, treeLeafMat2],
          [-0.3, 3.3, 0.55, 0.88, treeLeafMat1],
        ];
        puffs.forEach(([px, py, pz, r, m]) => {
          const leaf = new THREE.Mesh(tracker.trackGeo(new THREE.DodecahedronGeometry(r * scale, 1)), m);
          leaf.position.set(px * scale, py * scale, pz * scale);
          leaf.castShadow = true;
          leaf.receiveShadow = true;
          t.add(leaf);
        });
        world.add(t);
      }

      function addCypress(x, z, h = 2.1) {
        const c = new THREE.Group();
        c.position.set(x, 0.1, z);
        const cone = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.45, h, 10)), hedgeMat);
        cone.position.y = h / 2 + 0.2;
        cone.castShadow = true;
        c.add(cone);
        addBox(c, 0.55, 0.35, 0.55, 0, 0.18, 0, stoneMat);
        world.add(c);
      }

      addTree(-15.2, 8.2, 1.15);
      addTree(-15.2, -8.5, 1.2);
      addTree(-7.6, -8.6, 1.1);
      addTree(7.4, -8.5, 1.15);
      addTree(15.2, -8.4, 1.15);
      addTree(15.4, 8.2, 1.05);
      addTree(-15.4, 1.0, 0.95);

      addCypress(-2.2, 3.6, 2.2);
      addCypress(2.2, 3.6, 2.2);

      addBox(world, 14.0, 0.72, 0.65, -9.8, 0.38, 10.7, hedgeMat);
      addBox(world, 3.4, 0.72, 0.65, 4.7, 0.38, 10.7, hedgeMat);
      addBox(world, 4.0, 0.72, 0.65, 15.1, 0.38, 10.7, hedgeMat);

      for (let bx = -5.2; bx <= -2.4; bx += 0.72) {
        dummy.position.set(bx, 0.28, 3.85);
        dummy.rotation.set(0, bx, 0);
        dummy.scale.set(1, 0.85, 1);
        dummy.updateMatrix();
        bushTransforms.push(dummy.matrix.clone());
      }
      for (let bx = 3.2; bx <= 6.2; bx += 0.72) {
        dummy.position.set(bx, 0.28, 3.85);
        dummy.rotation.set(0, bx, 0);
        dummy.scale.set(1, 0.85, 1);
        dummy.updateMatrix();
        bushTransforms.push(dummy.matrix.clone());
      }
      [-14.8, -10.5, -5.0, 4.7, 14.8].forEach((ux) => {
        dummy.position.set(ux, 0.08, 10.8);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(1.3, 1.3, 1);
        dummy.updateMatrix();
        uplightTransforms.push(dummy.matrix.clone());
      });

      // ---------- InstancedMeshes ----------
      function buildInstanced(geo, mat, matrices, cast = true, receive = true) {
        const trackedGeo = tracker.trackGeo(geo);
        const im = new THREE.InstancedMesh(trackedGeo, mat, matrices.length);
        matrices.forEach((m, i) => im.setMatrixAt(i, m));
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = cast;
        im.receiveShadow = receive;
        world.add(im);
        return im;
      }

      buildInstanced(new THREE.BoxGeometry(1, 1, 1), woodTimberMat, woodSlatTransforms, true, true);
      buildInstanced(new THREE.BoxGeometry(1, 1, 1), blackFrameMat, gateBarTransforms, true, true);
      buildInstanced(new THREE.BoxGeometry(0.11, 0.24, 0.08), blackFrameMat, sconceTransforms, false, false);

      const lensMatrices = sconceTransforms.map((m) => {
        const nm = m.clone();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        nm.decompose(pos, quat, scl);
        pos.add(new THREE.Vector3(0, 0, 0.03).applyQuaternion(quat));
        nm.compose(pos, quat, new THREE.Vector3(0.08, 0.25, 0.04));
        return nm;
      });
      instancedSconceLens = buildInstanced(new THREE.BoxGeometry(1, 1, 1), sconceGlowMat, lensMatrices, false, false);
      instancedWallWash = buildInstanced(new THREE.PlaneGeometry(1, 1), wallWashMat, wallWashTransforms, false, false);

      const lanternCapMatrices = pillarLanternTransforms.map((m) => {
        const nm = m.clone();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        nm.decompose(pos, quat, scl);
        pos.y += 0.28;
        nm.compose(pos, quat, new THREE.Vector3(0.24, 0.06, 0.24));
        return nm;
      });
      const lanternGlassMatrices = pillarLanternTransforms.map((m) => {
        const nm = m.clone();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        nm.decompose(pos, quat, scl);
        pos.y += 0.14;
        nm.compose(pos, quat, new THREE.Vector3(0.14, 0.22, 0.14));
        return nm;
      });
      buildInstanced(new THREE.BoxGeometry(1, 1, 1), blackFrameMat, lanternCapMatrices, true, false);
      instancedLanternGlass = buildInstanced(new THREE.BoxGeometry(1, 1, 1), sconceGlowMat, lanternGlassMatrices, false, false);
      buildInstanced(new THREE.DodecahedronGeometry(0.32, 1), treeLeafMat2, bushTransforms, true, true);
      instancedUplights = buildInstanced(new THREE.CircleGeometry(0.55, 14), uplightMat, uplightTransforms, false, false);

      // ---------- Warm Zone PointLights ----------
      function addWarmPoint(x, y, z, intensity, dist) {
        const pl = new THREE.PointLight(0xffb457, intensity, dist, 2.0);
        pl.position.set(x, y, z);
        world.add(pl);
        pointLights.push({ light: pl, baseIntensity: intensity });
      }
      addWarmPoint(0, 2.8, 4.2, 1.35, 10);
      addWarmPoint(0, 6.0, 2.6, 1.1, 8);
      addWarmPoint(-4.0, 3.0, 4.6, 1.0, 8);
      addWarmPoint(4.8, 3.0, 4.6, 1.0, 8);

      const residentLabel =
        ctx?.metadata?.username ||
        ctx?.metadata?.followerName ||
        ctx?.settings?.label;
      if (residentLabel) {
        const plateTex = makeVillaLabelTexture(residentLabel);
        if (plateTex) {
          tracker.trackTex(plateTex);
          const plateMat = tracker.trackMat(
            new THREE.SpriteMaterial({ map: plateTex, transparent: true, depthWrite: false })
          );
          const sprite = new THREE.Sprite(plateMat);
          sprite.position.set(0, 10.6, 3.5);
          sprite.scale.set(7.2, 1.8, 1);
          world.add(sprite);
        }
      }

      root.add(world);
      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    mount() {
      mountTime = 0;
      if (world) {
        world.scale.set(VILLA_SCALE, VILLA_SCALE, VILLA_SCALE);
      }
    },

    update(deltaSeconds, _elapsedSeconds, env) {
      if (tracker.isDisposed()) return;
      mountTime += deltaSeconds;
      this.evaluateAt(mountTime, env);
    },

    evaluateAt(timeSeconds, env) {
      if (tracker.isDisposed()) return;
      if (world && riseEnabled) {
        const u = Math.min(1, Math.max(0, timeSeconds / Math.max(0.1, riseDuration)));
        const eased = 1 - Math.pow(1 - u, 3);
        world.scale.set(VILLA_SCALE, VILLA_SCALE * (0.05 + 0.95 * eased), VILLA_SCALE);
      }

      const nightBoost = (env?.nightFactor ?? 0) > 0.5 ? 1.45 : 0.95;
      const active = lightsOn;
      pointLights.forEach((p) => {
        p.light.intensity = active ? p.baseIntensity * nightBoost : 0;
      });
      if (instancedWallWash) instancedWallWash.visible = active;
      if (instancedUplights) instancedUplights.visible = active;
      if (instancedSconceLens) instancedSconceLens.visible = active;
      if (instancedLanternGlass) instancedLanternGlass.visible = active;
      if (interiorGlowMat) interiorGlowMat.emissiveIntensity = active ? 0.78 * nightBoost : 0.04;
      if (poolWaterMat) poolWaterMat.emissiveIntensity = active ? 0.45 : 0.08;
    },

    onInteract(action) {
      if (tracker.isDisposed()) return;
      if (action === 'toggle-lights') {
        lightsOn = !lightsOn;
      }
    },

    dispose() {
      pointLights.length = 0;
      instancedWallWash = null;
      instancedUplights = null;
      instancedSconceLens = null;
      instancedLanternGlass = null;
      interiorGlowMat = null;
      poolWaterMat = null;
      tracker.disposeAll();
      world?.clear();
      world = null;
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

export default {
  id: 'modern-villa-001',
  type: 'modern-villa',
  name: 'Modern Villa',
  label: 'الفيلا الحديثة (Modern Villa)',
  description: 'Two-story luxury modern villa with pool, pergola, parked cars, and courtyard walls.',
  role: 'urban',
  region: 'north',
  neighborhood: 'north-quiet',
  autoSpawn: false,
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 21.0, depth: 12.6 },
  defaultColor: '#ffffff',
  defaultAccentColor: '#764523',
  interaction: {
    selectable: true,
    focusZoomDistance: 26,
    actions: [{ id: 'toggle-lights', label: 'Toggle Villa Lights' }],
  },
  create: createModernVillaElement,
};

