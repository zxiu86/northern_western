import * as THREE from 'three';
import { WORLD_PALETTE } from '../../../config/WorldPalette';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
  mergeStaticMeshesByMaterial,
} from '../materialUtils';
import {
  CITY_BUILDINGS,
  CITY_URBAN_PROPS,
  CityBuildingFrameState,
  CityBuildingSpec,
  DAY_TWO_CHOICE_LAYOUT,
  UrbanPropSpec,
  WaterfrontHouseSpec,
  evaluateCityVanishState,
} from './RiverCityFilmTimeline';

function makeSolidFallbackTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// High-Resolution Procedural Architectural Textures (Worker-Safe Canvas2D)
// ---------------------------------------------------------------------------

function createWindowFacadeTexture(variant: number): THREE.Texture {
  const canvas = createCanvas2D(512, 512);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(62, 84, 110);
  }

  const bases = ['#25364a', '#354150', '#203145', '#423934', '#2c3d4f', '#384654'];
  const mullions = ['#64748b', '#877667', '#4b5a6b', '#93816f', '#52606d', '#738290'];
  const sunsetReflect = ['#4c6d8e', '#5a7896', '#67849e', '#7b8094'];
  const warmGlows = ['#ffd485', '#ffdf9e', '#fbbf5a', '#fef3c7'];

  ctx.fillStyle = bases[variant % bases.length];
  ctx.fillRect(0, 0, 512, 512);

  const cols = 6;
  const rows = 12;
  const cw = 512 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (r * 17 + c * 11 + variant * 23) % 19;
      const gx = c * cw + 6;
      const gy = r * rh + 4;
      const gw = cw - 12;
      const gh = rh - 8;

      if (seed === 2 || seed === 5 || seed === 9 || seed === 13 || seed === 16) {
        // Warm sunset interior lamp glow with subtle vertical gradient
        const wg = ctx.createLinearGradient(gx, gy, gx, gy + gh);
        wg.addColorStop(0, warmGlows[seed % warmGlows.length]);
        wg.addColorStop(1, '#e89d42');
        ctx.fillStyle = wg;
        ctx.fillRect(gx, gy, gw, gh);
        // Subtle interior curtain/blinds highlight
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(gx + 2, gy + 2, gw * 0.45, gh * 0.35);
      } else {
        // Sunset reflection tinted glazing
        const rg = ctx.createLinearGradient(gx, gy, gx, gy + gh);
        rg.addColorStop(0, sunsetReflect[(seed + variant) % sunsetReflect.length]);
        rg.addColorStop(1, '#26384d');
        ctx.fillStyle = rg;
        ctx.fillRect(gx, gy, gw, gh);
        // Subtle golden horizon catchlight
        if (seed % 3 === 0) {
          ctx.fillStyle = 'rgba(255, 178, 107, 0.22)';
          ctx.fillRect(gx, gy + gh * 0.55, gw, gh * 0.45);
        }
      }
    }
    // Horizontal spandrel beam + shadow lip
    ctx.fillStyle = mullions[variant % mullions.length];
    ctx.fillRect(0, r * rh, 512, 5);
    ctx.fillStyle = 'rgba(10, 14, 22, 0.35)';
    ctx.fillRect(0, r * rh + 5, 512, 2);
  }

  // Vertical curtain-wall mullions
  for (let c = 0; c < cols; c++) {
    ctx.fillStyle = mullions[variant % mullions.length];
    ctx.fillRect(c * cw, 0, 6, 512);
    ctx.fillStyle = 'rgba(255, 232, 200, 0.14)';
    ctx.fillRect(c * cw + 6, 0, 2, 512);
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createMasonryWallTexture(): THREE.Texture {
  const canvas = createCanvas2D(512, 512);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(230, 222, 208);
  }

  ctx.fillStyle = '#ece6dc';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 16;
  const cols = 8;
  const rh = 512 / rows;
  const cw = 512 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 1 ? cw * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const hash = Math.abs(Math.sin((r * 19 + c * 31) * 12.9898) * 43758.5453) % 1;
      const shade = 228 + Math.floor(hash * 22);
      ctx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 10})`;
      ctx.fillRect(c * cw + offset + 1.5, r * rh + 1.5, cw - 3, rh - 3);
    }
    // Fine ashlar mortar shadow seam
    ctx.fillStyle = 'rgba(92, 80, 68, 0.14)';
    ctx.fillRect(0, r * rh, 512, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createRoofTileTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(162, 88, 66);
  }

  ctx.fillStyle = '#ded4cb';
  ctx.fillRect(0, 0, 256, 256);

  const cols = 16;
  const rows = 12;
  const cw = 256 / cols;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hash = ((r * 7 + c * 13) % 9) / 9;
      const v = 198 + Math.round(hash * 38);
      ctx.fillStyle = `rgb(${v}, ${v - 8}, ${v - 14})`;
      ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(30, 20, 14, 0.18)';
      ctx.fillRect(c * cw, r * rh + rh - 2, cw, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

function createPlazaPavingTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(185, 180, 172);
  }

  ctx.fillStyle = '#b9b4ac';
  ctx.fillRect(0, 0, 256, 256);
  const step = 32;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const hash = ((x * 3 + y * 5) % 11) / 11;
      const v = 176 + Math.round(hash * 24);
      ctx.fillStyle = `rgb(${v}, ${v - 3}, ${v - 8})`;
      ctx.fillRect(x + 1.5, y + 1.5, step - 3, step - 3);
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

function createHouseOneBadgeTexture(): THREE.Texture {
  const canvas = createCanvas2D(512, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(245, 158, 11);
  }

  ctx.clearRect(0, 0, 512, 256);
  ctx.fillStyle = 'rgba(11, 17, 30, 0.94)';
  ctx.beginPath();
  ctx.roundRect(14, 14, 484, 228, 36);
  ctx.fill();

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(24, 24, 464, 208, 28);
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(392, 128, 66, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0b111e';
  ctx.font = '900 84px "Cairo", "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('1', 392, 132);

  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 50px "Cairo", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('البيت رقم ١', 184, 128);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createDoorPlaqueBackingTexture(): THREE.Texture {
  const canvas = createCanvas2D(1024, 384);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(30, 22, 18);
  }

  const grad = ctx.createLinearGradient(0, 0, 1024, 384);
  grad.addColorStop(0, '#181411');
  grad.addColorStop(0.5, '#261e17');
  grad.addColorStop(1, '#14110f');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(12, 12, 1000, 360, 32);
  ctx.fill();

  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(253, 230, 138, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(28, 28, 968, 328, 22);
  ctx.stroke();

  const rivets = [
    [54, 54],
    [970, 54],
    [54, 330],
    [970, 330],
  ];
  ctx.fillStyle = '#f59e0b';
  for (const [rx, ry] of rivets) {
    ctx.beginPath();
    ctx.arc(rx, ry, 10, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(120, 278);
  ctx.lineTo(904, 278);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDoorCalligraphyInkTexture(): THREE.Texture {
  const canvas = createCanvas2D(1024, 384);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(253, 224, 71, 255);
  }

  ctx.clearRect(0, 0, 1024, 384);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  ctx.shadowColor = 'rgba(251, 191, 36, 0.65)';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 116px "Cairo", system-ui, sans-serif';
  ctx.fillText('اسمك هنا', 512, 152);

  ctx.shadowBlur = 6;
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(790, 252);
  ctx.bezierCurveTo(640, 286, 380, 232, 234, 260);
  ctx.stroke();

  ctx.fillStyle = '#fde68a';
  ctx.font = '700 38px "Cairo", system-ui, sans-serif';
  ctx.fillText('أول ساكن في مدينة النهر', 512, 314);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createChoiceCardTexture(order: 1 | 2 | 3): THREE.Texture {
  const canvas = createCanvas2D(512, 192);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(30, 41, 59);
  }

  const specs = {
    1: { num: '١', label: 'شركة شحن', accent: '#f59e0b' },
    2: { num: '٢', label: 'مستشفى', accent: '#10b981' },
    3: { num: '٣', label: 'نختار من التعليقات', accent: '#38bdf8' },
  } as const;
  const info = specs[order];

  ctx.clearRect(0, 0, 512, 192);
  ctx.fillStyle = 'rgba(10, 15, 28, 0.94)';
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 172, 28);
  ctx.fill();

  ctx.strokeStyle = info.accent;
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = info.accent;
  ctx.beginPath();
  ctx.arc(432, 96, 44, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#090d16';
  ctx.font = '900 52px "Cairo", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(info.num, 432, 99);

  ctx.fillStyle = '#f8fafc';
  ctx.font = order === 3 ? '800 38px "Cairo", system-ui, sans-serif' : '800 48px "Cairo", system-ui, sans-serif';
  ctx.fillText(info.label, 206, 98);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createHelipadMarkTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(80, 90, 105);
  }
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 120px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 128, 134);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCargoContainerTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 128);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(240, 240, 240);
  }
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 14) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    ctx.fillRect(x, 6, 6, 116);
  }
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 52, 256, 20);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 72, 256, 5);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Shared Resource Bundle
// ---------------------------------------------------------------------------

export interface RiverCitySharedResources {
  masonryTex: THREE.Texture;
  roofTileTex: THREE.Texture;
  pavingTex: THREE.Texture;
  windowMats: THREE.MeshStandardMaterial[];
  wallBaseMat: THREE.MeshStandardMaterial;
  roofBaseMat: THREE.MeshStandardMaterial;
  plinthBaseMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  darkSteelMat: THREE.MeshStandardMaterial;
  podiumMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  foliageMat: THREE.MeshStandardMaterial;
  barkMat: THREE.MeshStandardMaterial;
  lampGlowMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  carGlassMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  taillightMat: THREE.MeshStandardMaterial;
  carPaintMats: THREE.MeshStandardMaterial[];
  shadowDiscGeo: THREE.PlaneGeometry;
  shadowDiscMat: THREE.MeshBasicMaterial;
}

export function createRiverCitySharedResources(tracker: ElementResourceTracker): RiverCitySharedResources {
  const masonryTex = tracker.trackTex(createMasonryWallTexture());
  const roofTileTex = tracker.trackTex(createRoofTileTexture());
  const pavingTex = tracker.trackTex(createPlazaPavingTexture());

  const windowMats = [0, 1, 2, 3, 4, 5].map((i) => {
    const tex = tracker.trackTex(createWindowFacadeTexture(i));
    tex.repeat.set(1, 1);
    return tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: tex,
        emissive: '#ffbe66',
        emissiveMap: tex,
        emissiveIntensity: 0.45, // Warm dusk sunset glow right at opening frames
        roughness: 0.24,
        metalness: 0.42,
      })
    );
  });

  // Neutral white base materials tinted cleanly per-instance via InstancedMesh.setColorAt
  const wallBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: masonryTex,
      roughness: 0.78,
      metalness: 0.04,
    })
  );

  const roofBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: roofTileTex,
      roughness: 0.82,
      metalness: 0.06,
    })
  );

  const plinthBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d4cfc7',
      map: pavingTex,
      roughness: 0.86,
      metalness: 0.05,
    })
  );

  const trimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c6673', roughness: 0.36, metalness: 0.56 })
  );
  const darkSteelMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#27313d', roughness: 0.32, metalness: 0.68 })
  );
  const podiumMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#8f98a3', map: pavingTex, roughness: 0.82, metalness: 0.1 })
  );
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5a7f9e',
      roughness: 0.14,
      metalness: 0.66,
      emissive: '#3d5170',
      emissiveIntensity: 0.28,
    })
  );

  const foliageMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.86,
      metalness: 0.02,
    })
  );
  const barkMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#5a3d2b', roughness: 0.92 })
  );
  const lampGlowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: '#ffbc54',
      emissiveIntensity: 1.45,
      roughness: 0.2,
    })
  );

  const tireMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.88 })
  );
  const rimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.24, metalness: 0.84 })
  );
  const carGlassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#182436', roughness: 0.12, metalness: 0.72 })
  );
  const headlightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fffbeb',
      emissive: '#fde68a',
      emissiveIntensity: 0.95,
    })
  );
  const taillightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#dc2626',
      emissiveIntensity: 0.78,
    })
  );

  const carPalette = ['#f8fafc', '#1e293b', '#991b1b', '#1d4ed8', '#64748b', '#b45309', '#0f766e'];
  const carPaintMats = carPalette.map((hex) =>
    tracker.trackMat(
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.22, metalness: 0.62 })
    )
  );

  const shadowDiscGeo = tracker.trackGeo(new THREE.PlaneGeometry(4.2, 4.2));
  shadowDiscGeo.rotateX(-Math.PI / 2);
  const canvas = createCanvas2D(64, 64);
  const ctx = getCanvas2DContext(canvas);
  let shadowTex: THREE.Texture;
  if (canvas && ctx) {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(8, 12, 20, 0.45)');
    g.addColorStop(1, 'rgba(8, 12, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    shadowTex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  } else {
    shadowTex = makeSolidFallbackTexture(10, 14, 22, 95);
  }
  tracker.trackTex(shadowTex);
  const shadowDiscMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );

  return {
    masonryTex,
    roofTileTex,
    pavingTex,
    windowMats,
    wallBaseMat,
    roofBaseMat,
    plinthBaseMat,
    trimMat,
    darkSteelMat,
    podiumMat,
    glassMat,
    foliageMat,
    barkMat,
    lampGlowMat,
    tireMat,
    rimMat,
    carGlassMat,
    headlightMat,
    taillightMat,
    carPaintMats,
    shadowDiscGeo,
    shadowDiscMat,
  };
}

// ---------------------------------------------------------------------------
// 1. Instanced South Metropolis (8 Skyscrapers + 6 Mid-Rises + 6 Houses + Streetscape)
// ---------------------------------------------------------------------------

interface PrototypePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  tintRole: 'wall' | 'roof' | 'foliage' | 'none';
}

function scaleBoxUVs(geo: THREE.BufferGeometry, uScale: number, vScale: number): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
  }
  uv.needsUpdate = true;
}

function addProtoBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  tileWindowUV = false
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (tileWindowUV) {
    scaleBoxUVs(geo, Math.max(1, Math.round(Math.max(w, d) / 7.5)), Math.max(1, Math.round(h / 12)));
  }
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function createGableRoofGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width * 0.5, 0);
  shape.lineTo(0, height);
  shape.lineTo(width * 0.5, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    steps: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildPrototypeParts(
  category: CityBuildingSpec['category'],
  archetype: number,
  winVariant: number,
  shared: RiverCitySharedResources
): PrototypePart[] {
  const g = new THREE.Group();
  const winMat = shared.windowMats[winVariant % shared.windowMats.length];

  if (category === 'skyscraper') {
    const arch = archetype % 8;
    if (arch === 0) {
      // 0: Stepped Art-Deco Limestone & Bronze Setback Supertall + Spire
      addProtoBox(g, 14.8, 4.6, 14.8, 0, 2.3, 0, shared.podiumMat);
      addProtoBox(g, 12.0, 23.0, 12.0, 0, 16.1, 0, winMat, true);
      addProtoBox(g, 12.6, 1.2, 12.6, 0, 28.0, 0, shared.wallBaseMat);
      addProtoBox(g, 9.0, 15.0, 9.0, 0, 36.1, 0, winMat, true);
      addProtoBox(g, 9.5, 0.9, 9.5, 0, 44.0, 0, shared.wallBaseMat);
      addProtoBox(g, 5.8, 8.2, 5.8, 0, 48.5, 0, shared.wallBaseMat);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.95, 8.5, 8), shared.darkSteelMat);
      spire.position.set(0, 56.8, 0);
      g.add(spire);
    } else if (arch === 1) {
      // 1: Tapered Curtain-Wall Atrium Skyscraper + Twin Stone Fins
      addProtoBox(g, 14.4, 4.2, 12.4, 0, 2.1, 0, shared.darkSteelMat);
      addProtoBox(g, 11.4, 30.0, 9.8, 0, 19.2, 0, shared.glassMat);
      addProtoBox(g, 12.2, 31.2, 1.3, 0, 19.8, 4.7, shared.wallBaseMat);
      addProtoBox(g, 12.2, 31.2, 1.3, 0, 19.8, -4.7, shared.wallBaseMat);
      addProtoBox(g, 8.4, 9.6, 7.2, 0, 39.0, 0, winMat, true);
      addProtoBox(g, 0.9, 5.5, 7.8, -4.3, 44.5, 0, shared.wallBaseMat);
      addProtoBox(g, 0.9, 5.5, 7.8, 4.3, 44.5, 0, shared.wallBaseMat);
    } else if (arch === 2) {
      // 2: Octagonal Executive Spire Tower
      addProtoBox(g, 14.8, 4.4, 14.8, 0, 2.2, 0, shared.wallBaseMat);
      const cylGeo = new THREE.CylinderGeometry(5.5, 6.9, 36, 8);
      scaleBoxUVs(cylGeo, 5, 3);
      const cyl = new THREE.Mesh(cylGeo, winMat);
      cyl.position.set(0, 22.4, 0);
      g.add(cyl);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 5.4, 8.5, 8), shared.glassMat);
      crown.position.set(0, 44.6, 0);
      g.add(crown);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 7.0, 6), shared.darkSteelMat);
      mast.position.set(0, 52.0, 0);
      g.add(mast);
    } else if (arch === 3) {
      // 3: Cantilevered Residential Sky-Balcony High-Rise
      addProtoBox(g, 15.0, 4.4, 11.6, 0, 2.2, 0, shared.podiumMat);
      addProtoBox(g, 12.2, 33.0, 9.4, 0, 20.9, 0, winMat, true);
      for (let fy = 9.5; fy <= 36; fy += 5.3) {
        addProtoBox(g, 13.6, 0.58, 10.8, 0, fy, 0, shared.wallBaseMat);
      }
      addProtoBox(g, 10.4, 2.4, 7.8, 0, 38.6, 0, shared.wallBaseMat);
      addProtoBox(g, 6.8, 2.8, 5.2, 0, 41.2, 0, shared.glassMat);
    } else if (arch === 4) {
      // 4: Twin-Slab Skybridge Corporate Complex
      addProtoBox(g, 15.6, 4.2, 12.8, 0, 2.1, 0, shared.wallBaseMat);
      addProtoBox(g, 5.4, 36.0, 9.6, -4.2, 22.2, 0, winMat, true);
      addProtoBox(g, 5.4, 30.0, 9.6, 4.2, 19.2, 0, shared.glassMat);
      addProtoBox(g, 4.2, 4.6, 6.8, 0, 25.0, 0, shared.trimMat);
      addProtoBox(g, 4.8, 3.8, 7.6, -4.2, 42.1, 0, shared.wallBaseMat);
    } else if (arch === 5) {
      // 5: Chamfered Hexagonal Crystal Beacon Tower
      addProtoBox(g, 13.8, 5.0, 13.8, 0, 2.5, 0, shared.wallBaseMat);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 7.1, 27, 6), shared.glassMat);
      body.position.set(0, 18.5, 0);
      g.add(body);
      const upperGeo = new THREE.CylinderGeometry(4.5, 5.9, 13.5, 6);
      scaleBoxUVs(upperGeo, 4, 2);
      const upper = new THREE.Mesh(upperGeo, winMat);
      upper.position.set(0, 38.7, 0);
      g.add(upper);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(4.4, 6.2, 6), shared.trimMat);
      cap.position.set(0, 48.5, 0);
      g.add(cap);
    } else if (arch === 6) {
      // 6: Neoclassical Pilaster Financial Tower + Helipad Crown
      addProtoBox(g, 14.6, 4.8, 14.6, 0, 2.4, 0, shared.wallBaseMat);
      addProtoBox(g, 11.8, 32.0, 11.8, 0, 20.8, 0, winMat, true);
      for (const sx of [-5.8, 5.8]) {
        for (const sz of [-5.8, 5.8]) {
          addProtoBox(g, 1.3, 35.0, 1.3, sx, 20.0, sz, shared.wallBaseMat);
        }
      }
      addProtoBox(g, 12.8, 1.8, 12.8, 0, 37.8, 0, shared.wallBaseMat);
      addProtoBox(g, 8.8, 3.8, 8.8, 0, 40.6, 0, shared.glassMat);
    } else {
      // 7: Terraced Biophilic Supertall with Sky-Garden Greenery
      addProtoBox(g, 14.8, 4.4, 13.6, 0, 2.2, 0, shared.podiumMat);
      addProtoBox(g, 12.4, 18.0, 11.4, -0.5, 13.4, 0, winMat, true);
      addProtoBox(g, 12.8, 0.8, 11.8, -0.5, 22.8, 0, shared.wallBaseMat);
      addProtoBox(g, 4.2, 0.9, 10.6, 3.8, 23.6, 0, shared.foliageMat);
      addProtoBox(g, 9.0, 17.5, 8.8, -1.6, 31.8, 0, shared.glassMat);
      addProtoBox(g, 9.4, 0.8, 9.2, -1.6, 41.0, 0, shared.wallBaseMat);
      addProtoBox(g, 5.8, 8.5, 6.2, -1.6, 45.6, 0, winMat, true);
    }
  } else if (category === 'midrise') {
    const arch = archetype % 6;
    if (arch === 0) {
      addProtoBox(g, 12.8, 3.6, 10.4, 0, 1.8, 0, shared.podiumMat);
      addProtoBox(g, 11.4, 11.4, 9.2, 0, 9.3, 0, winMat, true);
      addProtoBox(g, 12.2, 0.9, 9.9, 0, 15.4, 0, shared.wallBaseMat);
      addProtoBox(g, 12.4, 0.65, 10.1, 0, 16.2, 0, shared.roofBaseMat);
    } else if (arch === 1) {
      addProtoBox(g, 12.8, 0.3, 12.4, 0, 0.15, 0, shared.plinthBaseMat);
      addProtoBox(g, 12.2, 13.5, 5.2, 0, 6.9, -2.6, shared.wallBaseMat);
      addProtoBox(g, 5.2, 11.5, 11.6, -3.5, 5.9, 0.5, winMat, true);
      const roof = new THREE.Mesh(createGableRoofGeometry(5.8, 1.8, 12.6), shared.roofBaseMat);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(0, 13.65, -2.6);
      g.add(roof);
    } else if (arch === 2) {
      addProtoBox(g, 12.8, 6.4, 11.2, 0, 3.2, 0, shared.wallBaseMat);
      addProtoBox(g, 10.0, 6.4, 8.8, 0, 9.6, -0.6, winMat, true);
      addProtoBox(g, 7.2, 5.0, 6.2, 0, 15.3, -1.2, shared.glassMat);
      addProtoBox(g, 7.6, 0.6, 6.6, 0, 18.1, -1.2, shared.trimMat);
    } else if (arch === 3) {
      addProtoBox(g, 12.0, 12.8, 9.6, 0, 6.4, 0, shared.glassMat);
      addProtoBox(g, 12.5, 1.2, 10.1, 0, 0.6, 0, shared.darkSteelMat);
      addProtoBox(g, 12.5, 0.9, 10.1, 0, 13.2, 0, shared.wallBaseMat);
      addProtoBox(g, 5.0, 2.4, 4.6, 0, 14.8, 0, shared.trimMat);
    } else if (arch === 4) {
      addProtoBox(g, 10.8, 16.5, 10.8, 0, 8.25, 0, winMat, true);
      addProtoBox(g, 11.5, 1.3, 11.5, 0, 17.1, 0, shared.wallBaseMat);
      addProtoBox(g, 11.6, 0.9, 11.6, 0, 0.45, 0, shared.podiumMat);
    } else {
      addProtoBox(g, 12.4, 0.4, 10.8, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 11.4, 11.2, 9.4, 0, 6.0, 0, winMat, true);
      for (let px = -5.0; px <= 5.0; px += 2.5) {
        addProtoBox(g, 0.65, 11.4, 0.7, px, 6.1, 4.9, shared.wallBaseMat);
      }
      addProtoBox(g, 12.6, 0.85, 10.6, 0, 12.0, 0, shared.roofBaseMat);
    }
  } else {
    // 6 Varied Residential House & Villa Archetypes sitting on paved courtyard plinths
    const arch = archetype % 6;
    if (arch === 0) {
      // 0: Mediterranean Courtyard Villa with Hipped Terracotta Roof + Chimney + Shrubs
      addProtoBox(g, 11.2, 0.28, 9.6, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.0, 3.9, 7.6, 0, 2.2, -0.2, shared.wallBaseMat);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 2.7, 4), shared.roofBaseMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.set(0, 5.45, -0.2);
      g.add(roof);
      addProtoBox(g, 0.85, 1.6, 0.85, 2.4, 5.2, -1.6, shared.wallBaseMat);
      addProtoBox(g, 1.6, 2.2, 0.24, 0, 1.35, 3.65, shared.darkSteelMat);
      addProtoBox(g, 2.2, 1.45, 0.2, -2.5, 2.1, 3.65, winMat);
      addProtoBox(g, 2.2, 1.45, 0.2, 2.5, 2.1, 3.65, winMat);
    } else if (arch === 1) {
      // 1: Modern Two-Tier Villa with Cantilevered Canopy
      addProtoBox(g, 11.2, 0.28, 9.8, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 8.6, 4.2, 7.8, -0.7, 2.35, 0, shared.wallBaseMat);
      addProtoBox(g, 4.8, 3.1, 5.6, 2.2, 5.9, -0.8, shared.wallBaseMat);
      addProtoBox(g, 9.2, 0.45, 8.4, -0.7, 4.65, 0, shared.trimMat);
      addProtoBox(g, 5.4, 0.42, 6.2, 2.2, 7.65, -0.8, shared.roofBaseMat);
      addProtoBox(g, 3.2, 2.2, 0.22, -0.8, 2.1, 3.95, winMat);
      addProtoBox(g, 2.6, 1.6, 0.22, 2.2, 5.8, 2.05, shared.glassMat);
    } else if (arch === 2) {
      // 2: Two-Story Urban Family Townhome + Gabled Roof
      addProtoBox(g, 10.8, 0.28, 9.2, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.2, 6.5, 7.2, 0, 3.5, 0, shared.wallBaseMat);
      const roof = new THREE.Mesh(createGableRoofGeometry(7.9, 2.3, 9.8), shared.roofBaseMat);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(0, 6.75, 0);
      g.add(roof);
      addProtoBox(g, 3.2, 2.0, 0.2, -2.0, 2.2, 3.66, winMat);
      addProtoBox(g, 3.2, 2.0, 0.2, 2.0, 4.8, 3.66, winMat);
      addProtoBox(g, 1.5, 2.2, 0.24, 1.9, 1.35, 3.66, shared.darkSteelMat);
    } else if (arch === 3) {
      // 3: L-Wing Garden Villa with Pergola Patio
      addProtoBox(g, 11.0, 0.28, 9.4, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.0, 3.8, 4.6, 0, 2.15, -1.8, shared.wallBaseMat);
      addProtoBox(g, 4.4, 3.6, 4.4, -2.3, 2.05, 2.3, shared.wallBaseMat);
      addProtoBox(g, 9.5, 0.45, 5.1, 0, 4.25, -1.8, shared.roofBaseMat);
      addProtoBox(g, 4.9, 0.45, 4.9, -2.3, 4.05, 2.3, shared.roofBaseMat);
      addProtoBox(g, 3.6, 1.7, 0.2, 2.0, 2.1, 0.55, shared.glassMat);
      addProtoBox(g, 2.2, 1.7, 0.2, -2.3, 2.1, 4.55, winMat);
    } else if (arch === 4) {
      // 4: Twin-Gable Sunlit Residence + Veranda Pillars
      addProtoBox(g, 10.6, 0.28, 9.4, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.2, 3.9, 7.2, 0, 2.2, -0.4, shared.wallBaseMat);
      const roof = new THREE.Mesh(createGableRoofGeometry(9.9, 2.4, 7.8), shared.roofBaseMat);
      roof.position.set(0, 4.15, -0.4);
      g.add(roof);
      addProtoBox(g, 0.35, 3.5, 0.35, -3.9, 1.95, 3.7, shared.trimMat);
      addProtoBox(g, 0.35, 3.5, 0.35, 3.9, 1.95, 3.7, shared.trimMat);
      addProtoBox(g, 9.2, 0.35, 1.4, 0, 3.8, 3.4, shared.roofBaseMat);
      addProtoBox(g, 2.6, 1.6, 0.2, -2.3, 2.0, 3.25, winMat);
      addProtoBox(g, 2.6, 1.6, 0.2, 2.3, 2.0, 3.25, winMat);
    } else {
      // 5: Compact Stepped Duplex Townhouse (Great for tight block wedges)
      addProtoBox(g, 9.2, 0.26, 8.2, 0, 0.13, 0, shared.plinthBaseMat);
      addProtoBox(g, 7.6, 3.8, 6.4, 0, 2.15, 0, shared.wallBaseMat);
      addProtoBox(g, 5.0, 2.9, 4.8, -0.8, 5.45, -0.4, shared.wallBaseMat);
      addProtoBox(g, 5.6, 0.45, 5.4, -0.8, 7.1, -0.4, shared.roofBaseMat);
      addProtoBox(g, 2.8, 1.8, 0.2, 1.0, 2.1, 3.25, winMat);
      addProtoBox(g, 2.4, 1.5, 0.2, -0.8, 5.3, 2.05, winMat);
    }
  }

  // Assign sensible shadow roles BEFORE merging per material
  g.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.material === shared.plinthBaseMat || obj.material === shared.podiumMat) {
      obj.castShadow = false;
      obj.receiveShadow = true;
    } else {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  mergeStaticMeshesByMaterial(g);
  g.updateMatrixWorld(true);

  const parts: PrototypePart[] = [];
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
      const mat = obj.material;
      let tintRole: PrototypePart['tintRole'] = 'none';
      if (mat === shared.wallBaseMat) tintRole = 'wall';
      else if (mat === shared.roofBaseMat) tintRole = 'roof';
      else if (mat === shared.foliageMat) tintRole = 'foliage';

      // Bake transform for any unmerged single-mesh layers (mergeStaticMeshesByMaterial skips batches of size 1)
      const bakedGeo = obj.geometry.clone();
      bakedGeo.applyMatrix4(obj.matrixWorld);
      bakedGeo.computeBoundingBox();
      bakedGeo.computeBoundingSphere();

      parts.push({
        geometry: bakedGeo,
        material: mat,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        tintRole,
      });
    }
  });

  // Dispose temporary unbaked prototype geometries created before baking
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    }
  });

  return parts;
}

function buildUrbanPropPrototypeParts(
  kind: 'tree' | 'lamp',
  variant: number,
  shared: RiverCitySharedResources
): PrototypePart[] {
  const g = new THREE.Group();
  if (kind === 'tree') {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.3, 2.6, 6),
      shared.barkMat
    );
    trunk.position.y = 1.3;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    g.add(trunk);

    if (variant % 3 === 0) {
      // Mediterranean Cypress
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.05, 5.4, 7), shared.foliageMat);
      cone.position.y = 4.6;
      cone.castShadow = true;
      g.add(cone);
    } else if (variant % 3 === 1) {
      // Broad Sunset Oak Canopy
      const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.75, 1), shared.foliageMat);
      c1.position.set(0, 3.6, 0);
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 1), shared.foliageMat);
      c2.position.set(0.85, 3.2, 0.5);
      g.add(c1, c2);
    } else {
      // Tiered Pine
      for (let t = 0; t < 2; t++) {
        const tier = new THREE.Mesh(
          new THREE.ConeGeometry(1.6 - t * 0.42, 2.6, 7),
          shared.foliageMat
        );
        tier.position.y = 3.1 + t * 1.5;
        tier.castShadow = true;
        g.add(tier);
      }
    }
  } else {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.16, 5.4, 6),
      shared.darkSteelMat
    );
    pole.position.y = 2.7;
    pole.castShadow = false;
    g.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.12), shared.darkSteelMat);
    arm.position.set(0.45, 5.3, 0);
    g.add(arm);

    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.34), shared.lampGlowMat);
    bulb.position.set(0.88, 5.18, 0);
    g.add(bulb);
  }

  mergeStaticMeshesByMaterial(g);
  g.updateMatrixWorld(true);

  const parts: PrototypePart[] = [];
  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
      const bakedGeo = obj.geometry.clone();
      bakedGeo.applyMatrix4(obj.matrixWorld);
      bakedGeo.computeBoundingBox();
      bakedGeo.computeBoundingSphere();
      parts.push({
        geometry: bakedGeo,
        material: obj.material,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        tintRole: obj.material === shared.foliageMat ? 'foliage' : 'none',
      });
    }
  });

  g.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    }
  });

  return parts;
}

const WALL_PALETTE_HEX = [
  '#f0e5d4', // warm limestone
  '#e7d4b8', // golden sandstone
  '#f5efe6', // sunlit ivory
  '#d9cfc2', // stone travertine
  '#c9d1d9', // architectural silver slate
  '#e8c9a8', // sunset terracotta cream
  '#dbd6ce', // warm urban concrete
  '#d3d9df', // cool coastal plaster
] as const;

const ROOF_PALETTE_HEX = [
  '#9c432b', // classic terracotta
  '#7d3a2c', // deep clay
  '#475569', // slate grey
  '#374151', // charcoal tile
  '#8c5338', // warm cedar tile
  '#52606d', // coastal steel
  '#a65332', // burnt sienna
  '#3e4f5c', // slate blue
] as const;

const FOLIAGE_PALETTE_HEX = [
  '#4f772d', // olive green
  '#658336', // golden sunset leaf
  '#3d6b2c', // cypress dark green
  '#7a8b34', // warm amber-tinted oak
] as const;

interface InstancedBatchBucket {
  kind: 'building' | 'prop';
  indices: number[];
  meshes: THREE.InstancedMesh[];
}

export interface InstancedCityRig {
  group: THREE.Group;
  update(
    buildingStates: readonly CityBuildingFrameState[],
    timeSeconds: number,
    cityPresence: number
  ): void;
}

const _instPos = new THREE.Vector3();
const _instQuat = new THREE.Quaternion();
const _instScale = new THREE.Vector3();
const _instEuler = new THREE.Euler();
const _instMat4 = new THREE.Matrix4();
const _tmpColor = new THREE.Color();

export function buildInstancedCityBatches(
  buildings: readonly CityBuildingSpec[],
  props: readonly UrbanPropSpec[],
  shared: RiverCitySharedResources,
  tracker: ElementResourceTracker
): InstancedCityRig {
  const group = new THREE.Group();
  group.name = 'south-metropolis-instanced';

  const buckets: InstancedBatchBucket[] = [];

  // 1. Group Buildings by (category, archetype, winVariant) -> ~36 compact InstancedMesh batches
  const buildingGroups = new Map<string, number[]>();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const winVariant = b.paletteVariant % 3; // 3 facade variations keeps draw calls crisp
    const key = `${b.category}:${b.archetype}:${winVariant}`;
    let list = buildingGroups.get(key);
    if (!list) {
      list = [];
      buildingGroups.set(key, list);
    }
    list.push(i);
  }

  for (const [key, indices] of buildingGroups.entries()) {
    const [catRaw, archStr, winStr] = key.split(':');
    const category = catRaw as CityBuildingSpec['category'];
    const archetype = Number(archStr);
    const winVariant = Number(winStr);

    const parts = buildPrototypeParts(category, archetype, winVariant, shared);
    const instMeshes: THREE.InstancedMesh[] = [];

    for (const part of parts) {
      tracker.trackGeo(part.geometry);
      const im = new THREE.InstancedMesh(part.geometry, part.material, indices.length);
      im.castShadow = part.castShadow;
      im.receiveShadow = part.receiveShadow;
      im.frustumCulled = false;

      for (let slot = 0; slot < indices.length; slot++) {
        const b = buildings[indices[slot]];
        _instPos.set(b.x, b.y, b.z);
        _instEuler.set(0, b.yaw, 0);
        _instQuat.setFromEuler(_instEuler);
        _instScale.set(b.scaleXZ, b.scaleY, b.scaleXZ);
        _instMat4.compose(_instPos, _instQuat, _instScale);
        im.setMatrixAt(slot, _instMat4);

        if (part.tintRole === 'wall') {
          _tmpColor.set(WALL_PALETTE_HEX[b.paletteVariant % WALL_PALETTE_HEX.length]);
          im.setColorAt(slot, _tmpColor);
        } else if (part.tintRole === 'roof') {
          _tmpColor.set(ROOF_PALETTE_HEX[(b.paletteVariant + b.archetype) % ROOF_PALETTE_HEX.length]);
          im.setColorAt(slot, _tmpColor);
        } else if (part.tintRole === 'foliage') {
          _tmpColor.set(FOLIAGE_PALETTE_HEX[b.paletteVariant % FOLIAGE_PALETTE_HEX.length]);
          im.setColorAt(slot, _tmpColor);
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;

      group.add(im);
      instMeshes.push(im);
    }

    buckets.push({ kind: 'building', indices, meshes: instMeshes });
  }

  // 2. Group Urban Trees & Sunset Streetlamps by (kind, variant)
  const propGroups = new Map<string, number[]>();
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const key = `${p.kind}:${p.kind === 'tree' ? p.variant % 3 : 0}`;
    let list = propGroups.get(key);
    if (!list) {
      list = [];
      propGroups.set(key, list);
    }
    list.push(i);
  }

  for (const [key, indices] of propGroups.entries()) {
    const [kindRaw, varStr] = key.split(':');
    const kind = kindRaw as 'tree' | 'lamp';
    const parts = buildUrbanPropPrototypeParts(kind, Number(varStr), shared);
    const instMeshes: THREE.InstancedMesh[] = [];

    for (const part of parts) {
      tracker.trackGeo(part.geometry);
      const im = new THREE.InstancedMesh(part.geometry, part.material, indices.length);
      im.castShadow = part.castShadow;
      im.receiveShadow = part.receiveShadow;
      im.frustumCulled = false;

      for (let slot = 0; slot < indices.length; slot++) {
        const p = props[indices[slot]];
        _instPos.set(p.x, p.y, p.z);
        _instEuler.set(0, p.yaw, 0);
        _instQuat.setFromEuler(_instEuler);
        _instScale.setScalar(p.scale);
        _instMat4.compose(_instPos, _instQuat, _instScale);
        im.setMatrixAt(slot, _instMat4);

        if (part.tintRole === 'foliage') {
          _tmpColor.set(FOLIAGE_PALETTE_HEX[p.variant % FOLIAGE_PALETTE_HEX.length]);
          im.setColorAt(slot, _tmpColor);
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;

      group.add(im);
      instMeshes.push(im);
    }

    buckets.push({ kind: 'prop', indices, meshes: instMeshes });
  }

  let steadyFullUploaded = true;

  return {
    group,
    update(
      buildingStates: readonly CityBuildingFrameState[],
      timeSeconds: number,
      cityPresence: number
    ) {
      if (cityPresence <= 0.002) {
        if (group.visible) group.visible = false;
        steadyFullUploaded = false;
        return;
      }

      group.visible = true;
      const isSteadyFull = timeSeconds <= 11.04 && cityPresence >= 0.999;
      if (isSteadyFull && steadyFullUploaded) {
        return; // Zero-cost steady state across Act I-II!
      }

      for (let bi = 0; bi < buckets.length; bi++) {
        const bucket = buckets[bi];
        if (bucket.kind === 'building') {
          for (let slot = 0; slot < bucket.indices.length; slot++) {
            const idx = bucket.indices[slot];
            const spec = buildings[idx];
            const bState = buildingStates[idx];
            if (!bState || !bState.visible) {
              _instPos.set(spec.x, spec.y - 40, spec.z);
              _instEuler.set(0, spec.yaw, 0);
              _instQuat.setFromEuler(_instEuler);
              _instScale.set(0, 0, 0);
            } else {
              _instPos.set(spec.x, spec.y + bState.sinkY, spec.z);
              _instEuler.set(0, spec.yaw, 0);
              _instQuat.setFromEuler(_instEuler);
              _instScale.set(
                spec.scaleXZ * bState.scaleFactor,
                spec.scaleY * bState.scaleFactor,
                spec.scaleXZ * bState.scaleFactor
              );
            }
            _instMat4.compose(_instPos, _instQuat, _instScale);
            for (let mi = 0; mi < bucket.meshes.length; mi++) {
              bucket.meshes[mi].setMatrixAt(slot, _instMat4);
            }
          }
        } else {
          for (let slot = 0; slot < bucket.indices.length; slot++) {
            const p = props[bucket.indices[slot]];
            if (isSteadyFull) {
              _instPos.set(p.x, p.y, p.z);
              _instEuler.set(0, p.yaw, 0);
              _instQuat.setFromEuler(_instEuler);
              _instScale.setScalar(p.scale);
            } else {
              const pState = evaluateCityVanishState(p.ringNorm, timeSeconds);
              if (!pState.visible) {
                _instPos.set(p.x, p.y - 30, p.z);
                _instEuler.set(0, p.yaw, 0);
                _instQuat.setFromEuler(_instEuler);
                _instScale.set(0, 0, 0);
              } else {
                _instPos.set(p.x, p.y + pState.sinkY, p.z);
                _instEuler.set(0, p.yaw, 0);
                _instQuat.setFromEuler(_instEuler);
                _instScale.setScalar(p.scale * pState.scaleFactor);
              }
            }
            _instMat4.compose(_instPos, _instQuat, _instScale);
            for (let mi = 0; mi < bucket.meshes.length; mi++) {
              bucket.meshes[mi].setMatrixAt(slot, _instMat4);
            }
          }
        }

        for (let mi = 0; mi < bucket.meshes.length; mi++) {
          bucket.meshes[mi].instanceMatrix.needsUpdate = true;
        }
      }

      steadyFullUploaded = isSteadyFull;
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Detailed Traffic Vehicles (4 Silhouettes + Supply Trucks)
// ---------------------------------------------------------------------------

export interface FilmVehicleRig {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  paintMat: THREE.MeshStandardMaterial;
}

export function buildTrafficVehicleRig(
  archetype: 0 | 1 | 2 | 3,
  colorIndex: number,
  shared: RiverCitySharedResources,
  tracker: ElementResourceTracker
): FilmVehicleRig {
  const root = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  const paintMat = shared.carPaintMats[colorIndex % shared.carPaintMats.length];

  const shadowDisc = new THREE.Mesh(shared.shadowDiscGeo, shared.shadowDiscMat);
  shadowDisc.position.y = 0.025;
  shadowDisc.scale.set(0.75, 1, 1.35);
  root.add(shadowDisc);

  const bodyDims =
    archetype === 1
      ? { w: 1.94, h: 0.68, l: 4.58, cabH: 0.56, cabL: 2.58, cabZ: -0.2 } // SUV
      : archetype === 2
        ? { w: 1.98, h: 0.88, l: 4.92, cabH: 0.66, cabL: 3.34, cabZ: -0.25 } // Cargo Van
        : archetype === 3
          ? { w: 1.84, h: 0.48, l: 4.26, cabH: 0.42, cabL: 1.92, cabZ: -0.15 } // Coupe
          : { w: 1.88, h: 0.54, l: 4.44, cabH: 0.46, cabL: 2.26, cabZ: -0.16 }; // Sedan

  const lower = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w, bodyDims.h, bodyDims.l)),
    paintMat
  );
  lower.position.y = 0.34 + bodyDims.h * 0.5;
  lower.castShadow = true;
  root.add(lower);

  // Subtle bumpers & side sill trim
  const frontBumper = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.96, 0.16, 0.14)),
    shared.darkSteelMat
  );
  frontBumper.position.set(0, 0.36, bodyDims.l * 0.5 + 0.02);
  const rearBumper = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.96, 0.16, 0.14)),
    shared.darkSteelMat
  );
  rearBumper.position.set(0, 0.36, -bodyDims.l * 0.5 - 0.02);
  root.add(frontBumper, rearBumper);

  const cabin = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.84, bodyDims.cabH, bodyDims.cabL)),
    archetype === 2 ? paintMat : shared.carGlassMat
  );
  cabin.position.set(0, 0.34 + bodyDims.h + bodyDims.cabH * 0.48, bodyDims.cabZ);
  cabin.castShadow = true;
  root.add(cabin);

  // Painted roof cap on cars
  if (archetype !== 2) {
    const roofCap = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.78, 0.07, bodyDims.cabL * 0.78)),
      paintMat
    );
    roofCap.position.set(0, 0.34 + bodyDims.h + bodyDims.cabH + 0.02, bodyDims.cabZ - 0.06);
    root.add(roofCap);
  } else {
    const wind = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.8, 0.44, 0.08)),
      shared.carGlassMat
    );
    wind.position.set(0, 0.34 + bodyDims.h + 0.28, bodyDims.cabZ + bodyDims.cabL * 0.5 + 0.01);
    root.add(wind);
  }

  // Headlights & Taillights
  const hl = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.78, 0.12, 0.06)),
    shared.headlightMat
  );
  hl.position.set(0, 0.58, bodyDims.l * 0.5 + 0.02);
  root.add(hl);

  const tl = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(bodyDims.w * 0.78, 0.11, 0.06)),
    shared.taillightMat
  );
  tl.position.set(0, 0.6, -bodyDims.l * 0.5 - 0.02);
  root.add(tl);

  const wheelGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12));
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 10));
  rimGeo.rotateZ(Math.PI / 2);

  const wheelCoords: Array<[number, number]> = [
    [-bodyDims.w * 0.48, bodyDims.l * 0.31],
    [bodyDims.w * 0.48, bodyDims.l * 0.31],
    [-bodyDims.w * 0.48, -bodyDims.l * 0.31],
    [bodyDims.w * 0.48, -bodyDims.l * 0.31],
  ];
  for (const [wx, wz] of wheelCoords) {
    const w = new THREE.Mesh(wheelGeo, shared.tireMat);
    w.position.set(wx, 0.32, wz);
    const rim = new THREE.Mesh(rimGeo, shared.rimMat);
    w.add(rim);
    wheels.push(w);
    root.add(w);
  }

  return { root, wheels, paintMat };
}

export interface SupplyTruckRig {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  hazardMat: THREE.MeshStandardMaterial;
}

export function buildSupplyTruckRig(
  shared: RiverCitySharedResources,
  tracker: ElementResourceTracker
): SupplyTruckRig {
  const root = new THREE.Group();
  const wheels: THREE.Mesh[] = [];

  const shadowDisc = new THREE.Mesh(shared.shadowDiscGeo, shared.shadowDiscMat);
  shadowDisc.position.y = 0.025;
  shadowDisc.scale.set(1.05, 1, 2.25);
  root.add(shadowDisc);

  const cabMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.34, metalness: 0.36 })
  );
  const cargoTex = tracker.trackTex(createCargoContainerTexture());
  const cargoMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#ffffff', map: cargoTex, roughness: 0.48, metalness: 0.12 })
  );
  const hazardMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 0.9,
      roughness: 0.25,
    })
  );

  // Chassis rails
  const chassis = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.1, 0.32, 7.6)), shared.darkSteelMat);
  chassis.position.set(0, 0.65, 0.2);
  root.add(chassis);

  // Textured refrigerated food-supply container
  const box = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.48, 2.4, 5.25)), cargoMat);
  box.position.set(0, 1.98, -0.95);
  box.castShadow = true;
  root.add(box);

  // Cab + sun visor + mirrors
  const cab = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.32, 1.98, 2.15)), cabMat);
  cab.position.set(0, 1.56, 2.82);
  cab.castShadow = true;
  root.add(cab);

  const wind = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.1, 0.8, 0.08)),
    shared.carGlassMat
  );
  wind.position.set(0, 1.96, 3.9);
  root.add(wind);

  const grille = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.7, 0.55, 0.08)),
    shared.darkSteelMat
  );
  grille.position.set(0, 1.05, 3.9);
  root.add(grille);

  const hazardBar = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.6, 0.2, 0.38)), hazardMat);
  hazardBar.position.set(0, 2.66, 2.8);
  root.add(hazardBar);

  const hl = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.94, 0.16, 0.08)), shared.headlightMat);
  hl.position.set(0, 0.9, 3.91);
  root.add(hl);

  const wGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.28, 12));
  wGeo.rotateZ(Math.PI / 2);
  const rimGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 10));
  rimGeo.rotateZ(Math.PI / 2);

  for (const [wx, wz] of [
    [-1.18, 2.8],
    [1.18, 2.8],
    [-1.18, -0.5],
    [1.18, -0.5],
    [-1.18, -2.5],
    [1.18, -2.5],
  ] as const) {
    const w = new THREE.Mesh(wGeo, shared.tireMat);
    w.position.set(wx, 0.45, wz);
    const rim = new THREE.Mesh(rimGeo, shared.rimMat);
    w.add(rim);
    wheels.push(w);
    root.add(w);
  }

  return { root, wheels, hazardMat };
}

// ---------------------------------------------------------------------------
// 3. Hero House #1 + Floating Crest #1 + RTL Calligraphy Door Nameplate
// ---------------------------------------------------------------------------

export interface HeroHouseRig {
  root: THREE.Group;
  houseGroup: THREE.Group;
  windowGlowMat: THREE.MeshStandardMaterial;
  porchLanternMat: THREE.MeshStandardMaterial;
  porchLight: THREE.PointLight;
  highlightRing: THREE.Mesh;
  badgeGroup: THREE.Group;
  badgeMat: THREE.MeshBasicMaterial;
  doorPlaqueGroup: THREE.Group;
  calligraphyUniforms: {
    uProgress: { value: number };
    uGlow: { value: number };
  };
  quillSpark: THREE.Mesh;
}

export function buildHeroHouseRig(
  spec: WaterfrontHouseSpec,
  shared: RiverCitySharedResources,
  tracker: ElementResourceTracker
): HeroHouseRig {
  const root = new THREE.Group();
  root.name = spec.id;
  root.position.set(spec.x, spec.y, spec.z);
  root.rotation.y = spec.yaw;
  root.scale.setScalar(spec.scale);

  const houseGroup = new THREE.Group();
  root.add(houseGroup);

  const wallMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.wallHex,
      map: shared.masonryTex,
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  const corniceMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#d4c3ad', roughness: 0.72 })
  );
  const stoneMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#6b6d72', map: shared.masonryTex, roughness: 0.88 })
  );
  const concreteMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#c4c0ba', map: shared.pavingTex, roughness: 0.86 })
  );
  const grassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#4d7c24', roughness: 0.94 })
  );
  const shrubMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#3f6e26', roughness: 0.88 })
  );
  const roofMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: spec.roofHex, map: shared.roofTileTex, roughness: 0.84 })
  );
  const frameDarkMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#262932', roughness: 0.46, metalness: 0.25 })
  );
  const doorWoodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c341b', roughness: 0.56 })
  );
  const timberMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#7a4928', roughness: 0.65 })
  );
  const brassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.24, metalness: 0.84 })
  );
  const windowGlowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#3b4e63',
      emissive: '#ffbf5e',
      emissiveIntensity: 0.22,
      roughness: 0.16,
      metalness: 0.4,
    })
  );
  const porchLanternMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff4d6',
      emissive: '#ffcf70',
      emissiveIntensity: 0.95,
      roughness: 0.2,
    })
  );

  const box = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D = houseGroup
  ) => {
    const m = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // Lot & stone-paved courtyard plinth
  box(15.4, 0.28, 11.8, concreteMat, 0, 0.14, 0.7);
  box(2.35, 0.07, 9.8, grassMat, -6.2, 0.29, 0.2);
  box(2.35, 0.07, 9.8, grassMat, 6.2, 0.29, 0.2);

  // Ornamental sculpted garden shrubs flanking front lawn (clear of door sightline)
  const shrubGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(0.62, 1));
  for (const [sx, sz, sScale] of [
    [-6.1, 3.8, 1.0],
    [-6.2, 1.4, 0.85],
    [6.1, 3.8, 1.0],
    [6.2, 1.4, 0.85],
  ] as const) {
    const shrub = new THREE.Mesh(shrubGeo, shrubMat);
    shrub.position.set(sx, 0.72, sz);
    shrub.scale.setScalar(sScale);
    shrub.castShadow = true;
    houseGroup.add(shrub);
  }

  // Courtyard low garden wall + pier caps + open front portal
  box(0.24, 0.84, 9.9, wallMat, -7.5, 0.68, 0.2);
  box(0.24, 0.84, 9.9, wallMat, 7.5, 0.68, 0.2);
  box(4.6, 0.84, 0.24, wallMat, -5.2, 0.68, 5.05);
  box(4.6, 0.84, 0.24, wallMat, 5.2, 0.68, 5.05);
  box(0.42, 0.96, 0.42, corniceMat, -2.95, 0.74, 5.05);
  box(0.42, 0.96, 0.42, corniceMat, 2.95, 0.74, 5.05);

  // Main Two-Wing Architectural Residence
  box(9.8, 0.26, 9.0, concreteMat, 0, 0.39, 0);
  box(5.8, 3.9, 6.8, wallMat, -2.0, 2.45, -1.1);
  box(4.0, 3.9, 8.65, wallMat, 2.9, 2.45, -0.18);
  box(3.25, 3.6, 0.14, stoneMat, 2.9, 2.3, 4.18); // Textured stone accent pier

  // Entry stoop stairs leading to front door
  box(3.7, 0.1, 0.4, concreteMat, -1.05, 0.46, 4.65);
  box(3.7, 0.1, 0.4, concreteMat, -1.05, 0.36, 5.0);

  // Shaded entry portico canopy, architectural cornice & timber pergola rafters
  box(6.05, 0.42, 2.6, wallMat, -2.05, 3.62, 3.55);
  box(6.18, 0.14, 2.7, corniceMat, -2.05, 3.88, 3.55);
  box(0.38, 2.92, 0.38, wallMat, -4.74, 1.96, 4.62);
  box(0.38, 2.92, 0.38, wallMat, 0.68, 1.96, 4.62);
  for (let rx = -4.2; rx <= 0.2; rx += 0.88) {
    box(0.12, 0.12, 2.8, timberMat, rx, 3.98, 3.55);
  }

  // Roof, tiled parapet crowns & architectural chimney
  box(9.6, 0.22, 8.8, roofMat, 0, 4.4, -0.2);
  box(5.95, 0.38, 0.26, corniceMat, -2.0, 4.6, 2.25);
  box(4.15, 0.5, 8.75, corniceMat, 2.9, 4.65, -0.18);
  box(0.85, 1.1, 0.85, stoneMat, 3.1, 5.05, -2.4);

  // Framed windows across all facades
  const addWin = (w: number, h: number, x: number, y: number, z: number, ry = 0) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = ry;
    box(w, h, 0.1, frameDarkMat, 0, 0, 0, wg);
    box(w - 0.16, h - 0.16, 0.12, windowGlowMat, 0, 0, 0.02, wg);
    box(0.06, h - 0.12, 0.14, frameDarkMat, 0, 0, 0.02, wg);
    houseGroup.add(wg);
  };
  addWin(1.4, 1.5, -3.55, 1.95, 2.32, 0);
  addWin(2.15, 1.65, 2.9, 1.98, 4.26, 0);
  addWin(1.5, 1.5, 4.92, 1.95, 0.4, Math.PI / 2);
  addWin(1.5, 1.5, 4.92, 1.95, -2.4, Math.PI / 2);
  addWin(1.5, 1.5, -4.92, 1.95, 0.6, -Math.PI / 2);

  // Prominent Front Wooden Door (local x = -1.05, z = 2.32, facing +Z)
  box(1.98, 2.26, 0.12, frameDarkMat, -1.05, 1.63, 2.32);
  box(1.78, 2.12, 0.09, doorWoodMat, -1.05, 1.61, 2.35);
  box(0.06, 0.36, 0.08, brassMat, -0.46, 1.52, 2.41);

  // Flanking warm architectural porch sconces clear of center door nameplate sightline
  const sconceGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.36, 0.16));
  const sconceL = new THREE.Mesh(sconceGeo, porchLanternMat);
  sconceL.position.set(-2.28, 2.02, 2.38);
  const sconceR = new THREE.Mesh(sconceGeo, porchLanternMat);
  sconceR.position.set(0.18, 2.02, 2.38);
  houseGroup.add(sconceL, sconceR);

  const porchLight = new THREE.PointLight(0xffcb77, 1.3, 14, 1.6);
  porchLight.position.set(-1.05, 3.15, 3.55);
  houseGroup.add(porchLight);

  // Subtle golden ownership highlight ring at ground level
  const ringMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const highlightRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.RingGeometry(8.8, 9.6, 36)).rotateX(-Math.PI / 2),
    ringMat
  );
  highlightRing.position.set(0, 0.34, 0.3);
  root.add(highlightRing);

  // Floating "1 / البيت رقم ١" badge crest above Hero House #1
  const badgeGroup = new THREE.Group();
  badgeGroup.position.set(0, 6.8, 0.8);
  badgeGroup.visible = false;
  root.add(badgeGroup);

  const badgeTex = tracker.trackTex(createHouseOneBadgeTexture());
  const badgeMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: badgeTex,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    })
  );
  const badgePlane = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(5.6, 2.8)),
    badgeMat
  );
  badgeGroup.add(badgePlane);

  // Front Door Nameplate & RTL Calligraphic Stroke Reveal Shader
  const doorPlaqueGroup = new THREE.Group();
  doorPlaqueGroup.position.set(-1.05, 2.98, 2.44);
  doorPlaqueGroup.visible = false;
  houseGroup.add(doorPlaqueGroup);

  const backingTex = tracker.trackTex(createDoorPlaqueBackingTexture());
  const backingMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: backingTex,
      transparent: true,
      toneMapped: false,
    })
  );
  const plaqueW = 1.92;
  const plaqueH = 0.72;
  const backingMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(plaqueW, plaqueH)),
    backingMat
  );
  doorPlaqueGroup.add(backingMesh);

  const inkTex = tracker.trackTex(createDoorCalligraphyInkTexture());
  const calligraphyUniforms = {
    uMap: { value: inkTex },
    uProgress: { value: 0 },
    uGlow: { value: 0 },
  };
  const inkMat = tracker.trackMat(
    new THREE.ShaderMaterial({
      uniforms: calligraphyUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uProgress;
        uniform float uGlow;
        varying vec2 vUv;
        void main() {
          vec4 texel = texture2D(uMap, vUv);
          float edge = 1.0 - clamp(uProgress, 0.0, 1.0);
          float reveal = smoothstep(edge - 0.035, edge + 0.015, vUv.x);
          float nibBand = exp(-pow((vUv.x - edge) * 26.0, 2.0)) * step(0.02, uProgress) * step(uProgress, 0.98);
          vec3 glowCol = texel.rgb + vec3(0.45, 0.30, 0.06) * (nibBand * 1.4 + uGlow * 0.25);
          gl_FragColor = vec4(glowCol, texel.a * reveal);
        }
      `,
    })
  );
  const inkMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(plaqueW, plaqueH)),
    inkMat
  );
  inkMesh.position.z = 0.012;
  doorPlaqueGroup.add(inkMesh);

  const sparkMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const quillSpark = new THREE.Mesh(
    tracker.trackGeo(new THREE.SphereGeometry(0.045, 8, 8)),
    sparkMat
  );
  quillSpark.position.set(plaqueW * 0.42, 0.04, 0.035);
  quillSpark.visible = false;
  doorPlaqueGroup.add(quillSpark);

  enableCastReceiveShadows(houseGroup);

  return {
    root,
    houseGroup,
    windowGlowMat,
    porchLanternMat,
    porchLight,
    highlightRing,
    badgeGroup,
    badgeMat,
    doorPlaqueGroup,
    calligraphyUniforms,
    quillSpark,
  };
}

// ---------------------------------------------------------------------------
// 4. Neighboring Waterfront Houses #2..#10 (First Riverfront Neighborhood)
// ---------------------------------------------------------------------------

export interface NeighborHouseRig {
  root: THREE.Group;
  windowGlowMat: THREE.MeshStandardMaterial;
  porchLightMat: THREE.MeshStandardMaterial;
}

export function buildWaterfrontNeighborHouseRig(
  spec: WaterfrontHouseSpec,
  shared: RiverCitySharedResources,
  tracker: ElementResourceTracker
): NeighborHouseRig {
  const root = new THREE.Group();
  root.name = spec.id;
  root.position.set(spec.x, spec.y, spec.z);
  root.rotation.y = spec.yaw;
  root.scale.setScalar(spec.scale);
  root.visible = false;

  const wallMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: spec.wallHex, map: shared.masonryTex, roughness: 0.8 })
  );
  const accentMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: spec.accentHex, roughness: 0.62 })
  );
  const roofMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: spec.roofHex, map: shared.roofTileTex, roughness: 0.86 })
  );
  const plinthMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#c4beb4', map: shared.pavingTex, roughness: 0.86 })
  );
  const shrubMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#4c7c2b', roughness: 0.9 })
  );
  const woodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#4a2b18', roughness: 0.62 })
  );
  const windowGlowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#2c3d4f',
      emissive: '#ffbe5c',
      emissiveIntensity: 0.58,
      roughness: 0.18,
    })
  );
  const porchLightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff4d6',
      emissive: '#ffd27a',
      emissiveIntensity: 1.15,
    })
  );

  const add = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  };

  add(13.8, 0.28, 10.8, plinthMat, 0, 0.14, 0.3);
  // Courtyard garden wall strips + ornamental corner shrubs
  add(0.2, 0.68, 9.6, wallMat, -6.75, 0.62, 0.3);
  add(0.2, 0.68, 9.6, wallMat, 6.75, 0.62, 0.3);
  const sGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(0.58, 1));
  const s1 = new THREE.Mesh(sGeo, shrubMat);
  s1.position.set(-5.5, 0.72, 4.4);
  const s2 = new THREE.Mesh(sGeo, shrubMat);
  s2.position.set(5.5, 0.72, 4.4);
  root.add(s1, s2);

  if (spec.archetype === 0) {
    add(9.2, 3.85, 7.6, wallMat, 0, 2.05, -0.2);
    const roof = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(6.9, 2.4, 4)), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 5.18, -0.2);
    root.add(roof);
    add(1.6, 2.15, 0.14, woodMat, 0, 1.34, 3.64);
    add(2.4, 1.45, 0.12, windowGlowMat, -2.6, 1.88, 3.64);
    add(2.4, 1.45, 0.12, windowGlowMat, 2.6, 1.88, 3.64);
  } else if (spec.archetype === 1) {
    add(10.0, 3.65, 8.0, wallMat, -0.4, 1.96, -0.2);
    add(5.6, 2.85, 5.4, wallMat, 1.6, 5.15, -1.0);
    add(10.6, 0.36, 8.6, accentMat, -0.4, 3.92, -0.2);
    add(6.2, 0.36, 6.0, roofMat, 1.6, 6.65, -1.0);
    add(1.5, 2.12, 0.14, woodMat, -2.6, 1.34, 3.84);
    add(3.2, 2.1, 0.12, windowGlowMat, 1.4, 1.88, 3.84);
    add(3.0, 1.7, 0.12, windowGlowMat, 1.6, 5.08, 1.74);
  } else if (spec.archetype === 2) {
    add(6.2, 4.15, 7.8, wallMat, -2.1, 2.21, -0.2);
    add(4.8, 3.45, 7.0, accentMat, 2.4, 1.86, 0.2);
    add(6.7, 0.42, 8.3, roofMat, -2.1, 4.38, -0.2);
    add(1.5, 2.12, 0.14, woodMat, 2.4, 1.34, 3.74);
    add(2.6, 1.7, 0.12, windowGlowMat, -2.1, 2.1, 3.74);
  } else {
    add(10.2, 3.75, 7.6, wallMat, 0, 2.01, -0.3);
    add(10.8, 0.52, 8.7, roofMat, 0, 4.1, -0.1);
    add(0.35, 3.6, 0.35, accentMat, -4.6, 1.95, 4.0);
    add(0.35, 3.6, 0.35, accentMat, 4.6, 1.95, 4.0);
    add(1.6, 2.15, 0.14, woodMat, 0, 1.34, 3.54);
    add(2.2, 1.5, 0.12, windowGlowMat, -2.8, 1.95, 3.54);
    add(2.2, 1.5, 0.12, windowGlowMat, 2.8, 1.95, 3.54);
  }

  add(0.36, 0.36, 0.36, porchLightMat, 0, 3.02, 3.88);
  enableCastReceiveShadows(root);

  return { root, windowGlowMat, porchLightMat };
}

// ---------------------------------------------------------------------------
// 5. Threat Atmosphere Rig (Subtle Twilight Sunset Veil — Zero Cartoon War)
// ---------------------------------------------------------------------------

export interface ThreatAtmosphereRig {
  group: THREE.Group;
  domeMat: THREE.MeshBasicMaterial;
  monolithMat: THREE.MeshStandardMaterial;
}

export function buildThreatAtmosphereRig(tracker: ElementResourceTracker): ThreatAtmosphereRig {
  const group = new THREE.Group();
  group.name = 'threat-atmosphere-rig';
  group.visible = false;

  const domeMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#131629',
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  const dome = new THREE.Mesh(
    tracker.trackGeo(new THREE.SphereGeometry(1350, 20, 12)),
    domeMat
  );
  group.add(dome);

  const monolithMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#1c1829',
      emissive: '#7c2d12',
      emissiveIntensity: 0.16,
      roughness: 0.84,
      transparent: true,
      opacity: 0,
    })
  );
  const monolithSpecs = [
    { x: -160, z: -880, w: 38, h: 170 },
    { x: 15, z: -910, w: 54, h: 225 },
    { x: 185, z: -870, w: 42, h: 185 },
  ];
  for (const ms of monolithSpecs) {
    const m = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(ms.w * 0.32, ms.w * 0.7, ms.h, 6)),
      monolithMat
    );
    m.position.set(ms.x, ms.h * 0.45 - 10, ms.z);
    group.add(m);
  }

  return { group, domeMat, monolithMat };
}

// ---------------------------------------------------------------------------
// 6. Bridge Warning Barrier Rig
// ---------------------------------------------------------------------------

export interface BridgeWarningRig {
  group: THREE.Group;
  armGroup: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  chevronMat: THREE.MeshBasicMaterial;
}

export function buildBridgeWarningRig(tracker: ElementResourceTracker): BridgeWarningRig {
  const group = new THREE.Group();
  group.name = 'bridge-warning-rig';
  group.visible = false;

  const postMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.68 })
  );
  const stripeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#b91c1c',
      emissiveIntensity: 0.42,
      roughness: 0.32,
    })
  );
  const beaconMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#f59e0b',
      emissiveIntensity: 1.25,
      roughness: 0.2,
    })
  );
  const chevronMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );

  const postL = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.58, 2.25, 0.58)), postMat);
  postL.position.set(-8.2, 1.12, 0);
  const postR = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.58, 2.25, 0.58)), postMat);
  postR.position.set(8.2, 1.12, 0);
  group.add(postL, postR);

  const bGeo = tracker.trackGeo(new THREE.SphereGeometry(0.34, 10, 8));
  const bL = new THREE.Mesh(bGeo, beaconMat);
  bL.position.set(-8.2, 2.48, 0);
  const bR = new THREE.Mesh(bGeo, beaconMat);
  bR.position.set(8.2, 2.48, 0);
  group.add(bL, bR);

  const armGroup = new THREE.Group();
  armGroup.position.set(-8.0, 1.3, 0);
  const beam = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(16.0, 0.3, 0.24)), stripeMat);
  beam.position.set(8.0, 0, 0);
  armGroup.add(beam);
  group.add(armGroup);

  const strip = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(15.6, 1.15)).rotateX(-Math.PI / 2),
    chevronMat
  );
  strip.position.set(0, 0.08, 1.8);
  group.add(strip);

  return { group, armGroup, beaconMat, chevronMat };
}

// ---------------------------------------------------------------------------
// 7. Day-2 Choice Diorama Pedestals (1: شركة شحن · 2: مستشفى · 3: نختار من التعليقات)
// ---------------------------------------------------------------------------

export interface DayTwoChoiceRig {
  root: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  cardMat: THREE.MeshBasicMaterial;
  beaconGroup: THREE.Group;
}

export function buildDayTwoChoiceRigs(
  shared: RiverCitySharedResources,
  tracker: ElementResourceTracker
): DayTwoChoiceRig[] {
  const plinthMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.35, metalness: 0.65 })
  );
  const basePlateMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#dce2e8',
      map: shared.pavingTex,
      roughness: 0.65,
      metalness: 0.1,
    })
  );
  const helipadTex = tracker.trackTex(createHelipadMarkTexture());
  const helipadMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.6 })
  );

  return DAY_TWO_CHOICE_LAYOUT.map((spec) => {
    const root = new THREE.Group();
    root.name = `day2-choice-${spec.id}`;
    root.position.set(spec.x, spec.y, spec.z);
    root.rotation.y = spec.yaw;
    root.visible = false;

    const accentHex =
      spec.order === 1 ? '#f59e0b' : spec.order === 2 ? '#10b981' : '#38bdf8';
    const ringMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: accentHex,
        emissive: accentHex,
        emissiveIntensity: 0.65,
        roughness: 0.25,
        metalness: 0.5,
      })
    );

    const plinth = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(4.85, 5.25, 0.92, 12)),
      plinthMat
    );
    plinth.position.y = 0.46;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    root.add(plinth);

    const trimRing = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(4.94, 0.15, 8, 28)).rotateX(Math.PI / 2),
      ringMat
    );
    trimRing.position.y = 0.94;
    root.add(trimRing);

    const beaconGroup = new THREE.Group();
    beaconGroup.position.set(0, 0.94, 0);
    root.add(beaconGroup);

    if (spec.order === 1) {
      // Option 1: شركة شحن — Logistics Depot + Ribbed Warehouse + Containers + Gantry Crane + Delivery Van
      const warehouse = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(4.6, 2.3, 3.2)),
        basePlateMat
      );
      warehouse.position.set(-1.15, 1.15, -0.85);
      const warehouseRoof = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(4.8, 0.24, 3.4)),
        shared.darkSteelMat
      );
      warehouseRoof.position.set(-1.15, 2.4, -0.85);
      beaconGroup.add(warehouse, warehouseRoof);

      const contColors = ['#d97706', '#2563eb', '#0f766e'];
      contColors.forEach((cHex, i) => {
        const cm = tracker.trackMat(new THREE.MeshStandardMaterial({ color: cHex, roughness: 0.45 }));
        const c = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.15, 0.96, 1.12)), cm);
        c.position.set(1.85, 0.48 + (i === 2 ? 0.98 : 0), i === 1 ? 1.45 : -0.1);
        beaconGroup.add(c);
      });

      const vanBody = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(1.7, 0.92, 0.9)),
        tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 }))
      );
      vanBody.position.set(-1.5, 0.52, 1.7);
      const vanWind = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(0.45, 0.42, 0.84)),
        shared.carGlassMat
      );
      vanWind.position.set(-0.85, 0.72, 1.7);
      beaconGroup.add(vanBody, vanWind);

      const craneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.36, metalness: 0.52 })
      );
      const legL = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.32, 4.3, 0.32)), craneMat);
      legL.position.set(-0.2, 2.15, 1.6);
      const legR = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.32, 4.3, 0.32)), craneMat);
      legR.position.set(3.2, 2.15, 1.6);
      const boom = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.5, 0.36, 0.46)), craneMat);
      boom.position.set(1.5, 4.2, 1.6);
      beaconGroup.add(legL, legR, boom);
    } else if (spec.order === 2) {
      // Option 2: مستشفى — Multi-Wing Medical Tower + Helipad + Curved Atrium + Cross Beacon
      const whiteMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#f8fafc', map: shared.masonryTex, roughness: 0.44 })
      );
      const tealGlass = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#0ea5e9',
          emissive: '#0284c7',
          emissiveIntensity: 0.38,
          roughness: 0.16,
        })
      );
      const crossMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ef4444',
          emissive: '#dc2626',
          emissiveIntensity: 0.9,
          roughness: 0.25,
        })
      );

      const mainTower = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(4.5, 4.5, 3.1)),
        whiteMat
      );
      mainTower.position.set(0, 2.25, -0.4);
      const helipad = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.35, 1.35, 0.12, 16)),
        helipadMat
      );
      helipad.position.set(0, 4.56, -0.4);
      const wing = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(6.8, 2.05, 2.65)), whiteMat);
      wing.position.set(0, 1.02, 1.15);
      const glassBand = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(4.6, 2.6, 3.2)),
        tealGlass
      );
      glassBand.position.set(0, 2.4, -0.4);
      const crossH = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.55, 0.44, 0.24)), crossMat);
      crossH.position.set(0, 3.9, 1.2);
      const crossV = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.44, 1.55, 0.24)), crossMat);
      crossV.position.set(0, 3.9, 1.2);
      beaconGroup.add(mainTower, helipad, wing, glassBand, crossH, crossV);
    } else {
      // Option 3: نختار من التعليقات — Tiered Amphitheater + Crystal Beacon + Framed Comment Cards
      const cardMatBlue = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.58,
          roughness: 0.22,
        })
      );
      const cardLineMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: '#bae6fd', emissiveIntensity: 0.4 })
      );
      const stepLower = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(2.6, 3.0, 0.6, 12)),
        basePlateMat
      );
      stepLower.position.set(0, 0.3, 0);
      const podium = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.4, 1.8, 1.9, 10)),
        basePlateMat
      );
      podium.position.set(0, 1.25, 0);
      beaconGroup.add(stepLower, podium);

      const orb = new THREE.Mesh(
        tracker.trackGeo(new THREE.IcosahedronGeometry(0.88, 1)),
        ringMat
      );
      orb.position.set(0, 3.2, 0);
      beaconGroup.add(orb);

      const bubbleA = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(2.65, 1.2, 0.2)),
        cardMatBlue
      );
      bubbleA.position.set(-1.35, 2.55, 1.25);
      bubbleA.rotation.y = 0.25;
      const lineA = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.9, 0.16, 0.24)), cardLineMat);
      lineA.position.set(0, 0.12, 0);
      bubbleA.add(lineA);

      const bubbleB = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(2.35, 1.05, 0.2)),
        cardMatBlue
      );
      bubbleB.position.set(1.45, 3.25, 0.95);
      bubbleB.rotation.y = -0.25;
      const lineB = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.6, 0.15, 0.24)), cardLineMat);
      lineB.position.set(0, 0.1, 0);
      bubbleB.add(lineB);

      beaconGroup.add(bubbleA, bubbleB);
    }

    const cardTex = tracker.trackTex(createChoiceCardTexture(spec.order));
    const cardMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: cardTex,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const cardMesh = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(8.6, 3.2)),
      cardMat
    );
    cardMesh.position.set(0, 7.2, 0.2);
    root.add(cardMesh);

    enableCastReceiveShadows(beaconGroup);
    return { root, ringMat, cardMat, beaconGroup };
  });
}

// Re-export timeline arrays used elsewhere
export { CITY_BUILDINGS, CITY_URBAN_PROPS };
