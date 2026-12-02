// src/elements/house/LowPolyHouseElement.js
import * as THREE from 'three';
import { ElementResourceTracker, countObjectMeshAndTriangleStats } from '../shared/materialUtils';

function makeStoneTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([90, 92, 96, 255]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#5a5c60';
    ctx.fillRect(0, 0, 256, 256);

    const rows = 8;
    const rowH = 256 / rows;
    const shades = ['#62656a', '#55585d', '#6d7076', '#4d5055', '#5d6065'];
    for (let r = 0; r < rows; r++) {
      let x = r % 2 === 0 ? 0 : -32;
      let idx = r * 3;
      while (x < 256) {
        const w = 48 + ((idx * 19) % 32);
        ctx.fillStyle = shades[idx % shades.length];
        ctx.fillRect(x + 2, r * rowH + 2, w - 4, rowH - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x + 2, r * rowH + 2, w - 4, 3);
        x += w;
        idx++;
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeTileTexture() {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([200, 198, 194, 255]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c8c6c2';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#a5a29d';
    ctx.lineWidth = 3;
    const step = 64;
    for (let i = 0; i <= 256; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeUsernamePlateTexture(labelText) {
  if (typeof document === 'undefined' || !labelText) return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(6, 6, 244, 52, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(labelText).slice(0, 18), 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createLowPolyHouseElement(manifest) {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest?.id || 'house'}`;

  let houseRoot = null;
  let globeLight = null;
  let matGlobe = null;
  let globeOn = true;
  let meshCount = 0;
  let triangleEstimate = 0;
  let mountTime = 0;
  let riseEnabled = false;
  let riseDuration = 1.6;

  return {
    id: manifest?.id || 'low-poly-house-001',

    build(ctx) {
      riseEnabled = Boolean(ctx?.animation?.riseOnMount);
      riseDuration = ctx?.animation?.durationSeconds || 1.6;

      const stoneTex = tracker.trackTex(makeStoneTexture());
      const tileTex = tracker.trackTex(makeTileTexture());

      const wallColorHex = ctx?.settings?.color || 0xdcc3a6;
      const corniceColorHex = ctx?.settings?.accentColor || 0xcab193;

      const matWallBeige = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: wallColorHex, roughness: 0.85, flatShading: true })
      );
      const matCornice = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: corniceColorHex, roughness: 0.8, flatShading: true })
      );
      const matStone = tracker.trackMat(
        new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9, flatShading: true })
      );
      const matRoof = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x9b948e, roughness: 0.92, flatShading: true })
      );
      const matConcrete = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xc2bfba, roughness: 0.88, flatShading: true })
      );
      const matSidewalk = tracker.trackMat(
        new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.9, flatShading: true })
      );
      const matGrass = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x4e7c22, roughness: 0.95, flatShading: true })
      );
      const matFrameDark = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.55, metalness: 0.15, flatShading: true })
      );
      const matGlass = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x2d3f4f, roughness: 0.18, metalness: 0.35, flatShading: true })
      );
      const matDoorWood = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x522e18, roughness: 0.65, flatShading: true })
      );
      const matSideDoor = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0x3b3836, roughness: 0.6, flatShading: true })
      );
      const matTankWhite = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xe8eaed, roughness: 0.5, flatShading: true })
      );
      const matCurbLight = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xc8c5bf, roughness: 0.85, flatShading: true })
      );
      const matCurbYellow = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: 0xd9c27e, roughness: 0.85, flatShading: true })
      );

      houseRoot = new THREE.Group();

      function addBox(w, h, d, mat, x, y, z, parent = houseRoot, cast = true, receive = true) {
        const mesh = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        parent.add(mesh);
        return mesh;
      }

      function addWindow(width, height, panes, x, y, z, rotY = 0) {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = rotY;

        const frameThick = 0.08;
        const frameDepth = 0.09;
        const innerW = width - frameThick * 2;
        const innerH = height - frameThick * 2;

        addBox(width, frameThick, frameDepth, matFrameDark, 0, height / 2 - frameThick / 2, 0.03, g, true, false);
        addBox(width, frameThick, frameDepth, matFrameDark, 0, -height / 2 + frameThick / 2, 0.03, g, true, false);
        addBox(frameThick, innerH, frameDepth, matFrameDark, -width / 2 + frameThick / 2, 0, 0.03, g, true, false);
        addBox(frameThick, innerH, frameDepth, matFrameDark, width / 2 - frameThick / 2, 0, 0.03, g, true, false);

        if (panes === 2) {
          addBox(0.05, innerH, 0.04, matFrameDark, 0, 0, 0.04, g, false, false);
        } else if (panes === 3) {
          addBox(0.05, innerH, 0.04, matFrameDark, -width / 6, 0, 0.04, g, false, false);
          addBox(0.05, innerH, 0.04, matFrameDark, width / 6, 0, 0.04, g, false, false);
        }

        addBox(innerW, innerH, 0.02, matGlass, 0, 0, 0.01, g, false, false);
        houseRoot.add(g);
      }

      // 1. LOT BASE, SIDEWALK & SIDE YARDS
      addBox(15.4, 0.28, 11.8, matConcrete, 0, 0.14, 0.8, houseRoot, false, true);
      addBox(15.4, 0.04, 1.55, matSidewalk, 0, 0.29, 5.92, houseRoot, false, true);

      const curbCount = 16;
      const curbW = 15.4 / curbCount;
      for (let i = 0; i < curbCount; i++) {
        const cx = -7.7 + curbW / 2 + i * curbW;
        const m = i % 3 === 1 ? matCurbYellow : matCurbLight;
        addBox(curbW - 0.02, 0.12, 0.14, m, cx, 0.28, 6.65, houseRoot, true, true);
      }

      addBox(2.4, 0.05, 9.8, matGrass, -6.3, 0.29, 0.2, houseRoot, false, true);
      addBox(2.4, 0.05, 9.8, matGrass, 6.3, 0.29, 0.2, houseRoot, false, true);

      addBox(0.4, 0.06, 9.4, matConcrete, -5.1, 0.30, 0.2, houseRoot, false, true);
      addBox(0.4, 0.06, 9.4, matConcrete, 5.1, 0.30, 0.2, houseRoot, false, true);
      addBox(10.0, 0.06, 0.65, matConcrete, 0, 0.30, 4.82, houseRoot, false, true);

      const pWallH = 0.85;
      const pWallY = 0.28 + pWallH / 2;
      addBox(0.22, pWallH, 9.9, matWallBeige, -7.59, pWallY, 0.2, houseRoot, true, true);
      addBox(0.26, 0.07, 9.96, matCornice, -7.59, 0.28 + pWallH + 0.035, 0.2, houseRoot, true, true);
      addBox(1.9, pWallH, 0.22, matWallBeige, -6.65, pWallY, 5.05, houseRoot, true, true);
      addBox(1.94, 0.07, 0.26, matCornice, -6.65, 0.28 + pWallH + 0.035, 5.05, houseRoot, true, true);
      addBox(0.28, pWallH + 0.1, 0.28, matWallBeige, -5.68, pWallY + 0.04, 5.05, houseRoot, true, true);
      addBox(2.6, pWallH, 0.22, matWallBeige, -6.3, pWallY, -4.64, houseRoot, true, true);
      addBox(2.64, 0.07, 0.26, matCornice, -6.3, 0.28 + pWallH + 0.035, -4.64, houseRoot, true, true);

      addBox(0.22, pWallH, 9.9, matWallBeige, 7.59, pWallY, 0.2, houseRoot, true, true);
      addBox(0.26, 0.07, 9.96, matCornice, 7.59, 0.28 + pWallH + 0.035, 0.2, houseRoot, true, true);
      addBox(1.9, pWallH, 0.22, matWallBeige, 6.65, pWallY, 5.05, houseRoot, true, true);
      addBox(1.94, 0.07, 0.26, matCornice, 6.65, 0.28 + pWallH + 0.035, 5.05, houseRoot, true, true);
      addBox(0.28, pWallH + 0.1, 0.28, matWallBeige, 5.68, pWallY + 0.04, 5.05, houseRoot, true, true);
      addBox(2.6, pWallH, 0.22, matWallBeige, 6.3, pWallY, -4.64, houseRoot, true, true);
      addBox(2.64, 0.07, 0.26, matCornice, 6.3, 0.28 + pWallH + 0.035, -4.64, houseRoot, true, true);

      // 2. MAIN HOUSE STRUCTURE
      addBox(9.8, 0.22, 9.0, matConcrete, 0, 0.39, 0, houseRoot, true, true);
      addBox(5.8, 3.75, 6.8, matWallBeige, -2.0, 0.5 + 1.875, -1.1, houseRoot, true, true);
      addBox(4.0, 3.75, 8.65, matWallBeige, 2.9, 0.5 + 1.875, -0.175, houseRoot, true, true);
      addBox(3.2, 3.45, 0.08, matStone, 2.9, 0.5 + 1.725, 4.17, houseRoot, true, true);
      addBox(5.8, 0.22, 2.2, matConcrete, -2.0, 0.39, 3.4, houseRoot, true, true);

      addBox(3.6, 0.08, 0.35, matConcrete, -1.05, 0.46, 4.65, houseRoot, true, true);
      addBox(3.6, 0.08, 0.35, matConcrete, -1.05, 0.38, 4.95, houseRoot, true, true);
      addBox(3.6, 0.08, 0.35, matConcrete, -1.05, 0.31, 5.25, houseRoot, true, true);

      addBox(6.0, 0.42, 2.55, matWallBeige, -2.05, 3.46, 3.575, houseRoot, true, true);
      addBox(6.1, 0.1, 2.65, matCornice, -2.05, 3.70, 3.575, houseRoot, true, true);

      addBox(0.36, 2.8, 0.36, matWallBeige, -4.74, 0.5 + 1.4, 4.62, houseRoot, true, true);
      addBox(0.36, 2.8, 0.36, matWallBeige, 0.68, 0.5 + 1.4, 4.62, houseRoot, true, true);

      // 3. ROOF, STEPPED PARAPETS & WATER TANK
      addBox(9.4, 0.12, 8.6, matRoof, 0, 4.18, -0.2, houseRoot, false, true);

      addBox(5.88, 0.32, 0.24, matCornice, -2.0, 4.40, 2.22, houseRoot, true, true);
      addBox(5.88, 0.32, 0.24, matCornice, -2.0, 4.40, -4.42, houseRoot, true, true);
      addBox(0.24, 0.32, 6.84, matCornice, -4.82, 4.40, -1.1, houseRoot, true, true);

      addBox(4.08, 0.48, 0.24, matCornice, 2.9, 4.48, 4.08, houseRoot, true, true);
      addBox(4.08, 0.48, 0.24, matCornice, 2.9, 4.48, -4.42, houseRoot, true, true);
      addBox(0.24, 0.48, 8.68, matCornice, 4.82, 4.48, -0.175, houseRoot, true, true);
      addBox(0.24, 0.48, 2.0, matCornice, 0.98, 4.48, 3.15, houseRoot, true, true);

      const tankGroup = new THREE.Group();
      tankGroup.position.set(2.85, 4.24, -2.55);
      addBox(1.25, 1.15, 1.1, matTankWhite, 0, 0.575, 0, tankGroup, true, true);
      const lid = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 8)),
        matTankWhite
      );
      lid.position.set(-0.2, 1.2, 0.12);
      lid.castShadow = true;
      tankGroup.add(lid);
      addBox(0.06, 0.75, 0.06, matTankWhite, 0.66, 0.52, 0.2, tankGroup, true, false);
      addBox(0.2, 0.06, 0.06, matTankWhite, 0.58, 0.9, 0.2, tankGroup, true, false);
      houseRoot.add(tankGroup);

      // 4. DOORS & WINDOWS
      addWindow(1.35, 1.45, 2, -3.45, 1.85, 2.31, 0);

      const doorGroup = new THREE.Group();
      doorGroup.position.set(-1.05, 1.62, 2.32);
      addBox(1.9, 0.08, 0.10, matFrameDark, 0, 1.08, 0.04, doorGroup, true, false);
      addBox(0.08, 2.12, 0.10, matFrameDark, -0.91, -0.02, 0.04, doorGroup, true, false);
      addBox(0.08, 2.12, 0.10, matFrameDark, 0.91, -0.02, 0.04, doorGroup, true, false);
      addBox(0.06, 2.12, 0.09, matFrameDark, -0.44, -0.02, 0.035, doorGroup, false, false);
      addBox(0.39, 2.12, 0.04, matDoorWood, -0.675, -0.02, 0.015, doorGroup, false, false);
      addBox(1.28, 2.12, 0.04, matDoorWood, 0.22, -0.02, 0.015, doorGroup, false, false);
      addBox(0.05, 0.22, 0.04, matCornice, -0.28, -0.05, 0.055, doorGroup, false, false);
      houseRoot.add(doorGroup);

      addWindow(2.05, 1.55, 3, 2.9, 1.88, 4.22, 0);

      const sideDoorGroup = new THREE.Group();
      sideDoorGroup.position.set(4.91, 1.58, 2.75);
      sideDoorGroup.rotation.y = Math.PI / 2;
      addBox(1.02, 0.08, 0.10, matFrameDark, 0, 1.05, 0.04, sideDoorGroup, true, false);
      addBox(0.08, 2.06, 0.10, matFrameDark, -0.47, -0.02, 0.04, sideDoorGroup, true, false);
      addBox(0.08, 2.06, 0.10, matFrameDark, 0.47, -0.02, 0.04, sideDoorGroup, true, false);
      addBox(0.86, 2.06, 0.04, matSideDoor, 0, -0.02, 0.015, sideDoorGroup, false, false);
      houseRoot.add(sideDoorGroup);

      addWindow(1.4, 1.45, 2, 4.91, 1.9, 0.35, Math.PI / 2);
      addWindow(1.4, 1.45, 2, 4.91, 1.9, -2.45, Math.PI / 2);
      addWindow(1.45, 1.45, 2, -4.91, 1.9, 0.75, -Math.PI / 2);
      addWindow(1.45, 1.45, 2, -2.1, 1.9, -4.51, Math.PI);
      addWindow(1.45, 1.45, 2, 2.1, 1.9, -4.51, Math.PI);

      // 5. SOFT GLOBE LIGHT IN DOOR HALLWAY
      const globeGroup = new THREE.Group();
      globeGroup.position.set(-1.05, 3.23, 3.25);

      const globeBase = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.06, 8)),
        matFrameDark
      );
      globeGroup.add(globeBase);

      matGlobe = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xfff3d6,
          emissive: 0xffcf70,
          emissiveIntensity: 1.4,
          roughness: 0.25,
          flatShading: true,
        })
      );
      const globeMesh = new THREE.Mesh(
        tracker.trackGeo(new THREE.IcosahedronGeometry(0.16, 1)),
        matGlobe
      );
      globeMesh.position.y = -0.14;
      globeGroup.add(globeMesh);

      globeLight = new THREE.PointLight(0xffcb77, 1.35, 7.5, 1.6);
      globeLight.position.set(0, -0.22, 0);
      globeGroup.add(globeLight);

      houseRoot.add(globeGroup);

      const residentLabel =
        ctx?.metadata?.username ||
        ctx?.metadata?.followerName ||
        ctx?.settings?.label;
      if (residentLabel) {
        const plateTex = makeUsernamePlateTexture(residentLabel);
        if (plateTex) {
          tracker.trackTex(plateTex);
          const plateMat = tracker.trackMat(
            new THREE.SpriteMaterial({ map: plateTex, transparent: true, depthWrite: false })
          );
          const sprite = new THREE.Sprite(plateMat);
          sprite.position.set(0, 5.7, 2.2);
          sprite.scale.set(4.6, 1.15, 1);
          houseRoot.add(sprite);
        }
      }

      root.add(houseRoot);

      const stats = countObjectMeshAndTriangleStats(root);
      meshCount = stats.meshCount;
      triangleEstimate = stats.triangleEstimate;

      return root;
    },

    mount() {
      mountTime = 0;
      if (houseRoot) {
        houseRoot.scale.set(1, 1, 1);
      }
    },

    update(deltaSeconds, _elapsedSeconds, env) {
      if (tracker.isDisposed()) return;
      mountTime += deltaSeconds;
      this.evaluateAt(mountTime, env);
    },

    evaluateAt(timeSeconds, env) {
      if (tracker.isDisposed()) return;
      if (houseRoot && riseEnabled) {
        const u = Math.min(1, Math.max(0, timeSeconds / Math.max(0.1, riseDuration)));
        const eased = 1 - Math.pow(1 - u, 3);
        houseRoot.scale.set(1, 0.05 + 0.95 * eased, 1);
      }
      if (!globeLight || !matGlobe) return;
      const isNight = (env?.nightFactor ?? 0) > 0.5;
      globeLight.intensity = globeOn ? (isNight ? 2.1 : 1.35) : 0;
      matGlobe.emissiveIntensity = globeOn ? 1.4 : 0.05;
    },

    onInteract(action) {
      if (tracker.isDisposed()) return;
      if (action === 'toggle-globe') {
        globeOn = !globeOn;
      }
    },

    dispose() {
      globeLight = null;
      matGlobe = null;
      tracker.disposeAll();
      houseRoot?.clear();
      houseRoot = null;
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}

export default {
  id: 'low-poly-house-001',
  type: 'house',
  name: 'Low-Poly House',
  label: 'نموذج المنزل (Low-Poly)',
  description: 'Residential low-poly Mediterranean villa with perimeter wall, stone facade, shaded porch, and rooftop tank.',
  role: 'urban',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 15.4, depth: 11.8 },
  defaultColor: '#dcc3a6',
  defaultAccentColor: '#9b948e',
  autoSpawn: false,
  interaction: {
    selectable: true,
    focusZoomDistance: 22,
    actions: [{ id: 'toggle-globe', label: 'Toggle Porch Light' }],
  },
  create: createLowPolyHouseElement,
};
