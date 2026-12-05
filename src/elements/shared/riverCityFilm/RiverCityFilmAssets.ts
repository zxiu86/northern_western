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

  const bases = ['#162231', '#222b36', '#141f2d', '#29231f', '#1a2736', '#212b36'];
  const mullions = ['#4e5d6e', '#6f6154', '#3d4c5c', '#7c6c5c', '#455360', '#5e6c7a'];
  const skyReflectTop = ['#466685', '#54718e', '#5d7791', '#677080', '#41617d', '#576d80'];
  const skyReflectBot = ['#182636', '#1e2c3d', '#1a2838', '#272630', '#162433', '#1e2a38'];
  const warmGlows = ['#ffd68a', '#ffe3a8', '#f7be5e', '#fef0c7'];

  ctx.fillStyle = bases[variant % bases.length];
  ctx.fillRect(0, 0, 512, 512);

  const cols = 8;
  const rows = 16;
  const cw = 512 / cols;
  const rh = 512 / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (r * 17 + c * 11 + variant * 23) % 23;
      const gx = c * cw + 4;
      const gy = r * rh + 3;
      const gw = cw - 8;
      const gh = rh - 6;

      if (seed === 2 || seed === 7 || seed === 12 || seed === 17 || seed === 21) {
        // Warm dusk interior glow with ceiling shadow and vertical blind ribs
        const wg = ctx.createLinearGradient(gx, gy, gx, gy + gh);
        wg.addColorStop(0, '#a86924');
        wg.addColorStop(0.3, warmGlows[seed % warmGlows.length]);
        wg.addColorStop(1, '#c47b2e');
        ctx.fillStyle = wg;
        ctx.fillRect(gx, gy, gw, gh);
        ctx.fillStyle = 'rgba(255, 252, 240, 0.24)';
        ctx.fillRect(gx + 2, gy + gh * 0.25, gw * 0.42, gh * 0.48);
        ctx.fillStyle = 'rgba(26, 18, 12, 0.24)';
        ctx.fillRect(gx + gw * 0.72, gy, gw * 0.28, gh);
      } else {
        // Reflective sunset curtain-wall glazing with subtle horizon reflection band
        const rg = ctx.createLinearGradient(gx, gy, gx, gy + gh);
        rg.addColorStop(0, skyReflectTop[(seed + variant) % skyReflectTop.length]);
        rg.addColorStop(0.58, skyReflectBot[(seed + variant) % skyReflectBot.length]);
        rg.addColorStop(1, '#121c29');
        ctx.fillStyle = rg;
        ctx.fillRect(gx, gy, gw, gh);
        if (seed % 4 === 0) {
          ctx.fillStyle = 'rgba(255, 185, 110, 0.2)';
          ctx.fillRect(gx, gy + gh * 0.56, gw, gh * 0.34);
        }
        // Faint interior ceiling slab silhouette
        ctx.fillStyle = 'rgba(10, 14, 22, 0.34)';
        ctx.fillRect(gx, gy, gw, 4);
      }
      // Thin center window mullion bar
      ctx.fillStyle = 'rgba(15, 21, 30, 0.48)';
      ctx.fillRect(gx + gw * 0.5 - 0.8, gy, 1.6, gh);
    }
    // Horizontal architectural spandrel beam + shadow lip + highlight edge
    ctx.fillStyle = mullions[variant % mullions.length];
    ctx.fillRect(0, r * rh, 512, 5);
    ctx.fillStyle = 'rgba(255, 244, 224, 0.14)';
    ctx.fillRect(0, r * rh, 512, 1.2);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.48)';
    ctx.fillRect(0, r * rh + 5, 512, 1.5);
  }

  // Vertical curtain-wall mullions with crisp depth highlight
  for (let c = 0; c < cols; c++) {
    ctx.fillStyle = mullions[variant % mullions.length];
    ctx.fillRect(c * cw, 0, 5, 512);
    ctx.fillStyle = 'rgba(255, 236, 208, 0.14)';
    ctx.fillRect(c * cw + 5, 0, 1.5, 512);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.38)';
    ctx.fillRect(c * cw - 1, 0, 1.2, 512);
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

  ctx.fillStyle = '#ede7dd';
  ctx.fillRect(0, 0, 512, 512);

  const rows = 16;
  const cols = 8;
  const rh = 512 / rows;
  const cw = 512 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 1 ? cw * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const hash = Math.abs(Math.sin((r * 19 + c * 31) * 12.9898) * 43758.5453) % 1;
      const shade = 224 + Math.floor(hash * 24);
      ctx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 9})`;
      ctx.fillRect(c * cw + offset + 1.5, r * rh + 1.5, cw - 3, rh - 3);
      // Subtle travertine mineral vein
      ctx.fillStyle = 'rgba(175, 162, 145, 0.14)';
      ctx.fillRect(c * cw + offset + 4, r * rh + rh * 0.45, cw * 0.65, 2);
    }
    // Fine ashlar mortar shadow seam
    ctx.fillStyle = 'rgba(92, 80, 68, 0.16)';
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

function createMasonryBumpTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    const fallback = new THREE.DataTexture(new Uint8Array([140, 140, 140, 255]), 1, 1, THREE.RGBAFormat);
    fallback.colorSpace = THREE.NoColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }

  ctx.fillStyle = '#9e9e9e';
  ctx.fillRect(0, 0, 256, 256);

  const rows = 16;
  const cols = 8;
  const rh = 256 / rows;
  const cw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 1 ? cw * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const hash = Math.abs(Math.sin((r * 29 + c * 17) * 12.9898) * 43758.5453) % 1;
      const v = 148 + Math.floor(hash * 42);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(c * cw + offset + 1, r * rh + 1, cw - 2, rh - 2);
    }
    ctx.fillStyle = '#5c5c5c';
    ctx.fillRect(0, r * rh, 256, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.NoColorSpace;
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
      const v = 196 + Math.round(hash * 40);
      ctx.fillStyle = `rgb(${v}, ${v - 7}, ${v - 13})`;
      ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(30, 20, 14, 0.22)';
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

function createWallWashTexture(): THREE.Texture {
  const canvas = createCanvas2D(128, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(255, 214, 145, 200);
  }
  ctx.clearRect(0, 0, 128, 256);
  ctx.save();
  ctx.translate(64, 128);
  ctx.scale(0.84, 1.85);
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 56);
  grad.addColorStop(0.0, 'rgba(255, 222, 160, 0.78)');
  grad.addColorStop(0.32, 'rgba(255, 192, 108, 0.34)');
  grad.addColorStop(0.7, 'rgba(255, 166, 70, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 150, 50, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHouseInteriorGlowTexture(): THREE.Texture {
  const canvas = createCanvas2D(256, 256);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return makeSolidFallbackTexture(255, 205, 120, 255);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#78481d');
  grad.addColorStop(0.32, '#ffd88f');
  grad.addColorStop(0.75, '#f6b352');
  grad.addColorStop(1.0, '#9a5a24');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical sheer curtain folds for realistic lived-in interior depth
  ctx.fillStyle = 'rgba(255, 248, 225, 0.22)';
  ctx.fillRect(14, 10, 48, 236);
  ctx.fillRect(194, 10, 48, 236);
  ctx.fillStyle = 'rgba(60, 32, 12, 0.16)';
  ctx.fillRect(62, 10, 10, 236);
  ctx.fillRect(184, 10, 10, 236);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  masonryBumpTex: THREE.Texture;
  roofTileTex: THREE.Texture;
  pavingTex: THREE.Texture;
  wallWashTex: THREE.Texture;
  interiorGlowTex: THREE.Texture;
  wallWashMat: THREE.MeshBasicMaterial;
  windowGlassOverlayMat: THREE.MeshStandardMaterial;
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
  const masonryBumpTex = tracker.trackTex(createMasonryBumpTexture());
  const roofTileTex = tracker.trackTex(createRoofTileTexture());
  const pavingTex = tracker.trackTex(createPlazaPavingTexture());
  const wallWashTex = tracker.trackTex(createWallWashTexture());
  const interiorGlowTex = tracker.trackTex(createHouseInteriorGlowTexture());

  const wallWashMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: wallWashTex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const windowGlassOverlayMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#93b4d0',
      roughness: 0.1,
      metalness: 0.55,
      transparent: true,
      opacity: 0.34,
    })
  );

  const windowMats = [0, 1, 2, 3, 4, 5].map((i) => {
    const tex = tracker.trackTex(createWindowFacadeTexture(i));
    tex.repeat.set(1, 1);
    return tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: tex,
        emissive: '#ffbd63',
        emissiveMap: tex,
        emissiveIntensity: 0.4, // Balanced sunset reflection vs warm interior offices
        roughness: 0.16,
        metalness: 0.52,
      })
    );
  });

  // Neutral white base materials tinted cleanly per-instance via InstancedMesh.setColorAt
  const wallBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: masonryTex,
      bumpMap: masonryBumpTex,
      bumpScale: 0.04,
      roughness: 0.8,
      metalness: 0.04,
    })
  );

  const roofBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: roofTileTex,
      bumpMap: masonryBumpTex,
      bumpScale: 0.05,
      roughness: 0.82,
      metalness: 0.06,
    })
  );

  const plinthBaseMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#d4cfc7',
      map: pavingTex,
      bumpMap: masonryBumpTex,
      bumpScale: 0.03,
      roughness: 0.86,
      metalness: 0.05,
    })
  );

  const trimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c6673', roughness: 0.36, metalness: 0.52 })
  );
  const darkSteelMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#27313d', roughness: 0.32, metalness: 0.62 })
  );
  const podiumMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#939ca6',
      map: pavingTex,
      bumpMap: masonryBumpTex,
      bumpScale: 0.035,
      roughness: 0.8,
      metalness: 0.1,
    })
  );
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#5a7f9e',
      roughness: 0.14,
      metalness: 0.58,
      emissive: '#3d5170',
      emissiveIntensity: 0.3,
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
      emissiveIntensity: 1.5,
      roughness: 0.2,
    })
  );

  const tireMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.88 })
  );
  const rimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.24, metalness: 0.78 })
  );
  const carGlassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#182436', roughness: 0.12, metalness: 0.65 })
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
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.22, metalness: 0.56 })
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
    masonryBumpTex,
    roofTileTex,
    pavingTex,
    wallWashTex,
    interiorGlowTex,
    wallWashMat,
    windowGlassOverlayMat,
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
      // 0: Stepped Art-Deco Limestone & Bronze Setback Supertall + Colonnade + Spire
      addProtoBox(g, 15.2, 0.45, 15.2, 0, 0.22, 0, shared.plinthBaseMat);
      addProtoBox(g, 14.6, 4.4, 14.6, 0, 2.5, 0, shared.podiumMat);
      addProtoBox(g, 15.1, 0.36, 15.1, 0, 4.8, 0, shared.trimMat);
      addProtoBox(g, 12.0, 23.0, 12.0, 0, 16.4, 0, winMat, true);
      addProtoBox(g, 12.6, 1.2, 12.6, 0, 28.3, 0, shared.wallBaseMat);
      addProtoBox(g, 9.0, 15.0, 9.0, 0, 36.4, 0, winMat, true);
      addProtoBox(g, 9.5, 0.9, 9.5, 0, 44.3, 0, shared.wallBaseMat);
      addProtoBox(g, 5.8, 8.2, 5.8, 0, 48.8, 0, shared.wallBaseMat);
      addProtoBox(g, 2.2, 1.4, 2.2, 0, 53.6, 0, shared.lampGlowMat);
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.95, 8.5, 8), shared.darkSteelMat);
      spire.position.set(0, 57.6, 0);
      g.add(spire);
    } else if (arch === 1) {
      // 1: Tapered Curtain-Wall Atrium Skyscraper + Architectural Stone Piers + Glass Crown Lantern
      addProtoBox(g, 15.2, 0.4, 13.4, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 14.4, 4.2, 12.4, 0, 2.4, 0, shared.darkSteelMat);
      addProtoBox(g, 15.0, 0.35, 3.0, 0, 3.9, 6.2, shared.trimMat);
      addProtoBox(g, 11.4, 30.0, 9.8, 0, 19.5, 0, shared.glassMat);
      addProtoBox(g, 12.0, 30.4, 1.1, 0, 19.7, 4.7, shared.wallBaseMat);
      addProtoBox(g, 12.0, 30.4, 1.1, 0, 19.7, -4.7, shared.wallBaseMat);
      addProtoBox(g, 8.6, 8.8, 7.4, 0, 38.9, 0, winMat, true);
      addProtoBox(g, 9.2, 0.7, 8.0, 0, 43.6, 0, shared.trimMat);
      addProtoBox(g, 5.4, 2.8, 5.4, 0, 45.3, 0, shared.glassMat);
      addProtoBox(g, 5.9, 0.45, 5.9, 0, 46.9, 0, shared.trimMat);
    } else if (arch === 2) {
      // 2: Octagonal Executive Spire Tower + Lobby Canopy
      addProtoBox(g, 15.2, 0.4, 15.2, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 14.8, 4.4, 14.8, 0, 2.5, 0, shared.wallBaseMat);
      const cylGeo = new THREE.CylinderGeometry(5.5, 6.9, 36, 8);
      scaleBoxUVs(cylGeo, 5, 3);
      const cyl = new THREE.Mesh(cylGeo, winMat);
      cyl.position.set(0, 22.7, 0);
      g.add(cyl);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 5.4, 8.5, 8), shared.glassMat);
      crown.position.set(0, 44.9, 0);
      g.add(crown);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 7.0, 6), shared.darkSteelMat);
      mast.position.set(0, 52.3, 0);
      g.add(mast);
    } else if (arch === 3) {
      // 3: Cantilevered Residential Sky-Balcony High-Rise + Crown Penthouse
      addProtoBox(g, 15.4, 0.4, 12.4, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 15.0, 4.4, 11.6, 0, 2.5, 0, shared.podiumMat);
      addProtoBox(g, 12.2, 33.0, 9.4, 0, 21.2, 0, winMat, true);
      for (let fy = 9.8; fy <= 36.5; fy += 5.3) {
        addProtoBox(g, 13.7, 0.58, 10.9, 0, fy, 0, shared.wallBaseMat);
      }
      addProtoBox(g, 10.4, 2.4, 7.8, 0, 38.9, 0, shared.wallBaseMat);
      addProtoBox(g, 6.8, 2.8, 5.2, 0, 41.5, 0, shared.glassMat);
      addProtoBox(g, 7.4, 0.5, 5.8, 0, 43.1, 0, shared.trimMat);
    } else if (arch === 4) {
      // 4: Twin-Slab Skybridge Corporate Complex
      addProtoBox(g, 16.0, 0.4, 13.6, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 15.6, 4.2, 12.8, 0, 2.4, 0, shared.wallBaseMat);
      addProtoBox(g, 5.4, 36.0, 9.6, -4.2, 22.5, 0, winMat, true);
      addProtoBox(g, 5.4, 30.0, 9.6, 4.2, 19.5, 0, shared.glassMat);
      addProtoBox(g, 4.2, 4.6, 6.8, 0, 25.3, 0, shared.trimMat);
      addProtoBox(g, 4.8, 3.8, 7.6, -4.2, 42.4, 0, shared.wallBaseMat);
      addProtoBox(g, 4.8, 1.8, 6.8, 4.2, 35.4, 0, shared.trimMat);
    } else if (arch === 5) {
      // 5: Chamfered Hexagonal Crystal Beacon Tower
      addProtoBox(g, 14.4, 0.4, 14.4, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 13.8, 5.0, 13.8, 0, 2.8, 0, shared.wallBaseMat);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(6.3, 7.1, 27, 6), shared.glassMat);
      body.position.set(0, 18.8, 0);
      g.add(body);
      const upperGeo = new THREE.CylinderGeometry(4.5, 5.9, 13.5, 6);
      scaleBoxUVs(upperGeo, 4, 2);
      const upper = new THREE.Mesh(upperGeo, winMat);
      upper.position.set(0, 39.0, 0);
      g.add(upper);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(4.4, 6.2, 6), shared.trimMat);
      cap.position.set(0, 48.8, 0);
      g.add(cap);
    } else if (arch === 6) {
      // 6: Neoclassical Pilaster Financial Tower + Crown
      addProtoBox(g, 15.2, 0.4, 15.2, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 14.6, 4.8, 14.6, 0, 2.7, 0, shared.wallBaseMat);
      addProtoBox(g, 11.8, 32.0, 11.8, 0, 21.1, 0, winMat, true);
      for (const sx of [-5.8, 5.8]) {
        for (const sz of [-5.8, 5.8]) {
          addProtoBox(g, 1.3, 35.0, 1.3, sx, 20.3, sz, shared.wallBaseMat);
        }
      }
      addProtoBox(g, 12.8, 1.8, 12.8, 0, 38.1, 0, shared.wallBaseMat);
      addProtoBox(g, 8.8, 3.8, 8.8, 0, 40.9, 0, shared.glassMat);
      addProtoBox(g, 9.4, 0.55, 9.4, 0, 43.0, 0, shared.trimMat);
    } else {
      // 7: Terraced Biophilic Supertall with Sky-Garden Greenery
      addProtoBox(g, 15.4, 0.4, 14.4, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 14.8, 4.4, 13.6, 0, 2.5, 0, shared.podiumMat);
      addProtoBox(g, 12.4, 18.0, 11.4, -0.5, 13.7, 0, winMat, true);
      addProtoBox(g, 12.8, 0.8, 11.8, -0.5, 23.1, 0, shared.wallBaseMat);
      addProtoBox(g, 4.2, 0.9, 10.6, 3.8, 23.9, 0, shared.foliageMat);
      addProtoBox(g, 9.0, 17.5, 8.8, -1.6, 32.1, 0, shared.glassMat);
      addProtoBox(g, 9.4, 0.8, 9.2, -1.6, 41.3, 0, shared.wallBaseMat);
      addProtoBox(g, 3.2, 0.7, 7.6, 2.2, 42.0, 0, shared.foliageMat);
      addProtoBox(g, 5.8, 8.5, 6.2, -1.6, 45.9, 0, winMat, true);
    }
  } else if (category === 'midrise') {
    const arch = archetype % 6;
    if (arch === 0) {
      addProtoBox(g, 13.4, 0.35, 11.0, 0, 0.17, 0, shared.plinthBaseMat);
      addProtoBox(g, 12.8, 3.6, 10.4, 0, 2.1, 0, shared.podiumMat);
      addProtoBox(g, 11.4, 11.4, 9.2, 0, 9.6, 0, winMat, true);
      addProtoBox(g, 12.2, 0.9, 9.9, 0, 15.7, 0, shared.wallBaseMat);
      addProtoBox(g, 12.4, 0.65, 10.1, 0, 16.5, 0, shared.roofBaseMat);
      addProtoBox(g, 3.6, 1.4, 3.4, 1.8, 17.5, -0.8, shared.trimMat);
    } else if (arch === 1) {
      addProtoBox(g, 13.0, 0.35, 12.6, 0, 0.17, 0, shared.plinthBaseMat);
      addProtoBox(g, 12.2, 13.5, 5.2, 0, 7.0, -2.6, shared.wallBaseMat);
      addProtoBox(g, 5.2, 11.5, 11.6, -3.5, 6.0, 0.5, winMat, true);
      const roof = new THREE.Mesh(createGableRoofGeometry(5.8, 1.8, 12.6), shared.roofBaseMat);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(0, 13.75, -2.6);
      g.add(roof);
    } else if (arch === 2) {
      addProtoBox(g, 13.2, 0.35, 11.6, 0, 0.17, 0, shared.plinthBaseMat);
      addProtoBox(g, 12.8, 6.4, 11.2, 0, 3.5, 0, shared.wallBaseMat);
      addProtoBox(g, 10.0, 6.4, 8.8, 0, 9.9, -0.6, winMat, true);
      addProtoBox(g, 7.2, 5.0, 6.2, 0, 15.6, -1.2, shared.glassMat);
      addProtoBox(g, 7.8, 0.6, 6.8, 0, 18.4, -1.2, shared.trimMat);
    } else if (arch === 3) {
      addProtoBox(g, 12.8, 0.35, 10.4, 0, 0.17, 0, shared.plinthBaseMat);
      addProtoBox(g, 12.0, 12.8, 9.6, 0, 6.7, 0, shared.glassMat);
      addProtoBox(g, 12.5, 1.2, 10.1, 0, 0.9, 0, shared.darkSteelMat);
      addProtoBox(g, 12.5, 0.9, 10.1, 0, 13.5, 0, shared.wallBaseMat);
      addProtoBox(g, 5.0, 2.4, 4.6, 0, 15.1, 0, shared.trimMat);
    } else if (arch === 4) {
      addProtoBox(g, 12.0, 0.35, 12.0, 0, 0.17, 0, shared.plinthBaseMat);
      addProtoBox(g, 11.6, 0.9, 11.6, 0, 0.75, 0, shared.podiumMat);
      addProtoBox(g, 10.8, 16.5, 10.8, 0, 8.6, 0, winMat, true);
      addProtoBox(g, 11.6, 1.3, 11.6, 0, 17.5, 0, shared.wallBaseMat);
      addProtoBox(g, 3.8, 1.5, 3.8, -1.5, 18.9, 1.0, shared.trimMat);
    } else {
      addProtoBox(g, 12.6, 0.4, 11.0, 0, 0.2, 0, shared.plinthBaseMat);
      addProtoBox(g, 11.4, 11.2, 9.4, 0, 6.0, 0, winMat, true);
      for (let px = -5.0; px <= 5.0; px += 2.5) {
        addProtoBox(g, 0.65, 11.4, 0.7, px, 6.1, 4.9, shared.wallBaseMat);
      }
      addProtoBox(g, 12.8, 0.85, 10.8, 0, 12.0, 0, shared.roofBaseMat);
    }
  } else {
    // 6 Varied Residential House & Villa Archetypes sitting on paved courtyard plinths
    const arch = archetype % 6;
    if (arch === 0) {
      // 0: Mediterranean Courtyard Villa with Hipped Terracotta Roof + Chimney + Perimeter Trim
      addProtoBox(g, 11.4, 0.28, 9.8, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.0, 3.9, 7.6, 0, 2.2, -0.2, shared.wallBaseMat);
      addProtoBox(g, 9.5, 0.24, 8.1, 0, 4.2, -0.2, shared.trimMat);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(7.0, 2.7, 4), shared.roofBaseMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.set(0, 5.55, -0.2);
      g.add(roof);
      addProtoBox(g, 0.85, 1.6, 0.85, 2.4, 5.3, -1.6, shared.wallBaseMat);
      addProtoBox(g, 1.6, 2.2, 0.24, 0, 1.35, 3.65, shared.darkSteelMat);
      addProtoBox(g, 2.2, 1.45, 0.2, -2.5, 2.1, 3.65, winMat);
      addProtoBox(g, 2.2, 1.45, 0.2, 2.5, 2.1, 3.65, winMat);
    } else if (arch === 1) {
      // 1: Modern Two-Tier Villa with Cantilevered Canopy
      addProtoBox(g, 11.4, 0.28, 10.0, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 8.6, 4.2, 7.8, -0.7, 2.35, 0, shared.wallBaseMat);
      addProtoBox(g, 4.8, 3.1, 5.6, 2.2, 5.9, -0.8, shared.wallBaseMat);
      addProtoBox(g, 9.4, 0.45, 8.6, -0.7, 4.65, 0, shared.trimMat);
      addProtoBox(g, 5.6, 0.42, 6.4, 2.2, 7.65, -0.8, shared.roofBaseMat);
      addProtoBox(g, 3.2, 2.2, 0.22, -0.8, 2.1, 3.95, winMat);
      addProtoBox(g, 2.6, 1.6, 0.22, 2.2, 5.8, 2.05, shared.glassMat);
    } else if (arch === 2) {
      // 2: Two-Story Urban Family Townhome + Overhanging Gabled Roof
      addProtoBox(g, 11.0, 0.28, 9.4, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.2, 6.5, 7.2, 0, 3.5, 0, shared.wallBaseMat);
      addProtoBox(g, 9.8, 0.26, 7.8, 0, 6.75, 0, shared.trimMat);
      const roof = new THREE.Mesh(createGableRoofGeometry(8.1, 2.4, 10.1), shared.roofBaseMat);
      roof.rotation.y = Math.PI / 2;
      roof.position.set(0, 6.85, 0);
      g.add(roof);
      addProtoBox(g, 3.2, 2.0, 0.2, -2.0, 2.2, 3.66, winMat);
      addProtoBox(g, 3.2, 2.0, 0.2, 2.0, 4.8, 3.66, winMat);
      addProtoBox(g, 1.5, 2.2, 0.24, 1.9, 1.35, 3.66, shared.darkSteelMat);
    } else if (arch === 3) {
      // 3: L-Wing Garden Villa with Pergola Patio
      addProtoBox(g, 11.2, 0.28, 9.6, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.0, 3.8, 4.6, 0, 2.15, -1.8, shared.wallBaseMat);
      addProtoBox(g, 4.4, 3.6, 4.4, -2.3, 2.05, 2.3, shared.wallBaseMat);
      addProtoBox(g, 9.6, 0.45, 5.2, 0, 4.25, -1.8, shared.roofBaseMat);
      addProtoBox(g, 5.0, 0.45, 5.0, -2.3, 4.05, 2.3, shared.roofBaseMat);
      addProtoBox(g, 3.6, 1.7, 0.2, 2.0, 2.1, 0.55, shared.glassMat);
      addProtoBox(g, 2.2, 1.7, 0.2, -2.3, 2.1, 4.55, winMat);
    } else if (arch === 4) {
      // 4: Twin-Gable Sunlit Residence + Veranda Pillars
      addProtoBox(g, 10.8, 0.28, 9.6, 0, 0.14, 0, shared.plinthBaseMat);
      addProtoBox(g, 9.2, 3.9, 7.2, 0, 2.2, -0.4, shared.wallBaseMat);
      const roof = new THREE.Mesh(createGableRoofGeometry(10.1, 2.5, 8.0), shared.roofBaseMat);
      roof.position.set(0, 4.15, -0.4);
      g.add(roof);
      addProtoBox(g, 0.35, 3.5, 0.35, -3.9, 1.95, 3.7, shared.trimMat);
      addProtoBox(g, 0.35, 3.5, 0.35, 3.9, 1.95, 3.7, shared.trimMat);
      addProtoBox(g, 9.2, 0.35, 1.4, 0, 3.8, 3.4, shared.roofBaseMat);
      addProtoBox(g, 2.6, 1.6, 0.2, -2.3, 2.0, 3.25, winMat);
      addProtoBox(g, 2.6, 1.6, 0.2, 2.3, 2.0, 3.25, winMat);
    } else {
      // 5: Compact Stepped Duplex Townhouse
      addProtoBox(g, 9.4, 0.26, 8.4, 0, 0.13, 0, shared.plinthBaseMat);
      addProtoBox(g, 7.6, 3.8, 6.4, 0, 2.15, 0, shared.wallBaseMat);
      addProtoBox(g, 5.0, 2.9, 4.8, -0.8, 5.45, -0.4, shared.wallBaseMat);
      addProtoBox(g, 5.7, 0.45, 5.5, -0.8, 7.1, -0.4, shared.roofBaseMat);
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
      const isSteadyFull = timeSeconds <= 21.75 && cityPresence >= 0.999;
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
  courtyardLight: THREE.PointLight;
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
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.045,
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  const corniceMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#ddd0bd', roughness: 0.7, metalness: 0.05 })
  );
  const stoneMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#737478',
      map: shared.masonryTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.075,
      roughness: 0.88,
    })
  );
  const concreteMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#c7c1b9',
      map: shared.pavingTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.03,
      roughness: 0.84,
    })
  );
  const grassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#456f24', roughness: 0.94 })
  );
  const shrubMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#396324', roughness: 0.88 })
  );
  const cypressMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#2f5623', roughness: 0.86 })
  );
  const roofMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.roofHex,
      map: shared.roofTileTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.05,
      roughness: 0.82,
    })
  );
  const frameDarkMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#232730', roughness: 0.38, metalness: 0.42 })
  );
  const doorWoodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#5c341b', roughness: 0.54 })
  );
  const timberMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#7a4928', roughness: 0.62 })
  );
  const brassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.24, metalness: 0.78 })
  );
  const windowGlowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: shared.interiorGlowTex,
      emissive: '#ffbf5e',
      emissiveMap: shared.interiorGlowTex,
      emissiveIntensity: 0.28,
      roughness: 0.24,
      metalness: 0.1,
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

  const addWallWash = (x: number, y: number, z: number, ry = 0, w = 1.2, h = 2.1) => {
    const plane = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(w, h)),
      shared.wallWashMat
    );
    plane.position.set(x, y, z);
    plane.rotation.y = ry;
    houseGroup.add(plane);
  };

  // Lot, flagstone courtyard plinth & front stepped path
  box(16.0, 0.28, 12.6, concreteMat, 0, 0.14, 0.8);
  box(2.55, 0.07, 10.4, grassMat, -6.4, 0.29, 0.4);
  box(2.55, 0.07, 10.4, grassMat, 6.4, 0.29, 0.4);
  box(3.3, 0.05, 3.2, stoneMat, -1.05, 0.305, 6.1);

  // Ornamental shrubs & Mediterranean cypress trees flanking the garden (clear of door sightline)
  const shrubGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(0.58, 1));
  for (const [sx, sz, sScale] of [
    [-6.2, 4.1, 1.0],
    [-6.3, 1.6, 0.85],
    [6.2, 4.1, 1.0],
    [6.3, 1.6, 0.85],
    [0.95, 4.2, 0.65],
    [4.6, 4.3, 0.72],
  ] as const) {
    const shrub = new THREE.Mesh(shrubGeo, shrubMat);
    shrub.position.set(sx, 0.68, sz);
    shrub.scale.setScalar(sScale);
    shrub.castShadow = true;
    houseGroup.add(shrub);
  }
  const addCypress = (cx: number, cz: number, hScale = 1) => {
    const trunk = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 1.2 * hScale, 6)),
      shared.barkMat
    );
    trunk.position.set(cx, 0.3 + 0.6 * hScale, cz);
    const canopy = new THREE.Mesh(
      tracker.trackGeo(new THREE.ConeGeometry(0.75 * hScale, 3.4 * hScale, 8)),
      cypressMat
    );
    canopy.position.set(cx, 0.9 * hScale + 1.7 * hScale, cz);
    canopy.castShadow = true;
    houseGroup.add(trunk, canopy);
  };
  addCypress(-6.5, -2.9, 1.05);
  addCypress(6.5, -2.6, 0.95);

  // Courtyard low perimeter wall + travertine pier caps + open entry portal
  box(0.24, 0.84, 10.5, wallMat, -7.8, 0.68, 0.4);
  box(0.24, 0.84, 10.5, wallMat, 7.8, 0.68, 0.4);
  box(0.32, 0.12, 10.6, corniceMat, -7.8, 1.14, 0.4);
  box(0.32, 0.12, 10.6, corniceMat, 7.8, 1.14, 0.4);
  box(4.8, 0.84, 0.24, wallMat, -5.4, 0.68, 5.55);
  box(4.8, 0.84, 0.24, wallMat, 5.4, 0.68, 5.55);
  box(4.9, 0.12, 0.32, corniceMat, -5.4, 1.14, 5.55);
  box(4.9, 0.12, 0.32, corniceMat, 5.4, 1.14, 5.55);
  box(0.46, 1.04, 0.46, corniceMat, -2.95, 0.78, 5.55);
  box(0.46, 1.04, 0.46, corniceMat, 2.95, 0.78, 5.55);

  // Main Two-Wing Architectural Residence + Split-Stone Accent Cladding
  box(10.0, 0.28, 9.2, stoneMat, 0, 0.4, 0);
  box(5.9, 3.95, 6.9, wallMat, -2.0, 2.48, -1.1);
  box(4.1, 3.95, 8.75, wallMat, 2.9, 2.48, -0.18);
  box(3.35, 3.7, 0.18, stoneMat, 2.9, 2.38, 4.22);
  box(5.95, 0.38, 0.16, stoneMat, -2.0, 0.66, 2.36);

  // Entry stoop stairs leading to front door
  box(3.8, 0.11, 0.44, concreteMat, -1.05, 0.46, 4.65);
  box(3.8, 0.11, 0.44, concreteMat, -1.05, 0.35, 5.05);

  // Shaded entry portico canopy, architectural cornice & timber pergola rafters
  box(6.15, 0.38, 2.65, wallMat, -2.05, 3.65, 3.55);
  box(6.28, 0.16, 2.78, corniceMat, -2.05, 3.91, 3.55);
  box(0.38, 2.95, 0.38, stoneMat, -4.74, 1.98, 4.62);
  box(0.38, 2.95, 0.38, stoneMat, 0.68, 1.98, 4.62);
  for (let rx = -4.2; rx <= 0.2; rx += 0.74) {
    box(0.11, 0.13, 2.84, timberMat, rx, 4.02, 3.55);
  }

  // Stepped Rooftop, tiled parapet crowns, terrace glass railing & architectural chimney
  box(9.8, 0.24, 9.0, roofMat, 0, 4.46, -0.2);
  box(6.05, 0.42, 0.28, corniceMat, -2.0, 4.66, 2.3);
  box(4.25, 0.52, 8.85, corniceMat, 2.9, 4.72, -0.18);
  box(5.4, 0.56, 0.08, shared.windowGlassOverlayMat, -2.0, 5.02, 2.28);
  box(0.88, 1.25, 0.88, stoneMat, 3.1, 5.15, -2.4);
  box(1.02, 0.14, 1.02, corniceMat, 3.1, 5.82, -2.4);

  // Layered Architectural Windows (Aluminum Frame + Warm Interior + Tinted Reflective Glass Pane)
  const addWin = (w: number, h: number, x: number, y: number, z: number, ry = 0) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = ry;
    box(w + 0.12, h + 0.12, 0.12, corniceMat, 0, 0, -0.02, wg);
    box(w, h, 0.1, frameDarkMat, 0, 0, 0, wg);
    box(w - 0.16, h - 0.16, 0.08, windowGlowMat, 0, 0, 0.02, wg);
    const glass = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(w - 0.16, h - 0.16)),
      shared.windowGlassOverlayMat
    );
    glass.position.set(0, 0, 0.075);
    wg.add(glass);
    box(0.06, h - 0.12, 0.14, frameDarkMat, 0, 0, 0.03, wg);
    houseGroup.add(wg);
  };
  addWin(1.45, 1.55, -3.55, 1.98, 2.36, 0);
  addWin(2.25, 1.72, 2.9, 2.02, 4.32, 0);
  addWin(1.55, 1.55, 4.98, 1.98, 0.4, Math.PI / 2);
  addWin(1.55, 1.55, 4.98, 1.98, -2.4, Math.PI / 2);
  addWin(1.55, 1.55, -4.98, 1.98, 0.6, -Math.PI / 2);

  // Prominent Front Wooden Door with transom & sidelight trim (local x = -1.05, z = 2.35, facing +Z)
  box(2.08, 2.34, 0.14, frameDarkMat, -1.05, 1.66, 2.35);
  box(1.82, 2.16, 0.1, doorWoodMat, -1.05, 1.62, 2.38);
  box(0.32, 1.5, 0.04, windowGlowMat, -1.45, 1.72, 2.44);
  box(0.06, 0.4, 0.08, brassMat, -0.45, 1.54, 2.45);

  // Warm architectural sconces + wall-wash halos flanking doorway & east stone pier
  const sconceGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.38, 0.16));
  const sconceL = new THREE.Mesh(sconceGeo, porchLanternMat);
  sconceL.position.set(-2.28, 2.04, 2.42);
  const sconceR = new THREE.Mesh(sconceGeo, porchLanternMat);
  sconceR.position.set(0.18, 2.04, 2.42);
  const sconceEast = new THREE.Mesh(sconceGeo, porchLanternMat);
  sconceEast.position.set(4.32, 2.15, 4.32);
  houseGroup.add(sconceL, sconceR, sconceEast);

  addWallWash(-2.28, 1.95, 2.45, 0, 1.05, 1.95);
  addWallWash(0.18, 1.95, 2.45, 0, 1.05, 1.95);
  addWallWash(4.32, 2.05, 4.36, 0, 1.1, 2.05);
  addWallWash(-4.74, 2.0, 4.84, 0, 0.34, 1.65);
  addWallWash(0.68, 2.0, 4.84, 0, 0.34, 1.65);

  const porchLight = new THREE.PointLight(0xffcb77, 1.5, 18, 1.5);
  porchLight.position.set(-1.05, 3.15, 3.65);
  const courtyardLight = new THREE.PointLight(0xffb85c, 0.95, 22, 1.6);
  courtyardLight.position.set(1.8, 2.6, 5.2);
  houseGroup.add(porchLight, courtyardLight);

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
  doorPlaqueGroup.position.set(-1.05, 2.98, 2.48);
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
    courtyardLight,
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
    new THREE.MeshStandardMaterial({
      color: spec.wallHex,
      map: shared.masonryTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.042,
      roughness: 0.78,
    })
  );
  const accentMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.accentHex,
      map: shared.masonryTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.055,
      roughness: 0.64,
    })
  );
  const corniceMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#e2d8ca', roughness: 0.68 })
  );
  const roofMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.roofHex,
      map: shared.roofTileTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.05,
      roughness: 0.82,
    })
  );
  const plinthMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#c7c1b7',
      map: shared.pavingTex,
      bumpMap: shared.masonryBumpTex,
      bumpScale: 0.03,
      roughness: 0.85,
    })
  );
  const grassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#466f24', roughness: 0.94 })
  );
  const shrubMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#3b6625', roughness: 0.88 })
  );
  const woodMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#5b361e', roughness: 0.56 })
  );
  const frameDarkMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#242933', roughness: 0.36, metalness: 0.44 })
  );
  const windowGlowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: shared.interiorGlowTex,
      emissive: '#ffbe5c',
      emissiveMap: shared.interiorGlowTex,
      emissiveIntensity: 0.62,
      roughness: 0.22,
      metalness: 0.08,
    })
  );
  const porchLightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff4d6',
      emissive: '#ffd27a',
      emissiveIntensity: 1.25,
    })
  );

  const add = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  const addLayeredWin = (w: number, h: number, x: number, y: number, z: number, ry = 0) => {
    const wg = new THREE.Group();
    wg.position.set(x, y, z);
    wg.rotation.y = ry;
    const trim = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w + 0.14, h + 0.14, 0.1)), corniceMat);
    trim.position.z = -0.02;
    const frame = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w, h, 0.1)), frameDarkMat);
    const glow = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(w - 0.16, h - 0.16, 0.08)), windowGlowMat);
    glow.position.z = 0.02;
    const glass = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(w - 0.16, h - 0.16)), shared.windowGlassOverlayMat);
    glass.position.z = 0.075;
    const mullion = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.06, h - 0.12, 0.13)), frameDarkMat);
    mullion.position.z = 0.02;
    wg.add(trim, frame, glow, glass, mullion);
    root.add(wg);
  };

  const addDoor = (x: number, z: number) => {
    add(1.75, 2.25, 0.14, frameDarkMat, x, 1.38, z);
    add(1.52, 2.1, 0.1, woodMat, x, 1.34, z + 0.03);
    add(0.32, 0.38, 0.06, windowGlowMat, x, 2.02, z + 0.07);
    add(0.18, 0.36, 0.14, porchLightMat, x - 1.1, 1.98, z + 0.08);
    add(0.18, 0.36, 0.14, porchLightMat, x + 1.1, 1.98, z + 0.08);
    for (const sx of [x - 1.1, x + 1.1]) {
      const wash = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(1.1, 2.0)), shared.wallWashMat);
      wash.position.set(sx, 1.9, z + 0.12);
      root.add(wash);
    }
  };

  // Courtyard plinth, manicured side lawn strips, front perimeter wall with pier caps, shrubs & cypress tree
  add(14.8, 0.28, 11.4, plinthMat, 0, 0.14, 0.35);
  add(2.0, 0.06, 9.8, grassMat, -6.1, 0.29, 0.3);
  add(2.0, 0.06, 9.8, grassMat, 6.1, 0.29, 0.3);
  add(0.22, 0.72, 10.2, wallMat, -7.25, 0.64, 0.35);
  add(0.22, 0.72, 10.2, wallMat, 7.25, 0.64, 0.35);
  add(0.3, 0.1, 10.3, corniceMat, -7.25, 1.03, 0.35);
  add(0.3, 0.1, 10.3, corniceMat, 7.25, 1.03, 0.35);
  add(4.0, 0.72, 0.22, wallMat, -5.25, 0.64, 5.35);
  add(4.0, 0.72, 0.22, wallMat, 5.25, 0.64, 5.35);
  add(0.38, 0.9, 0.38, corniceMat, -3.2, 0.72, 5.35);
  add(0.38, 0.9, 0.38, corniceMat, 3.2, 0.72, 5.35);

  const sGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(0.54, 1));
  for (const [sx, sz] of [
    [-5.8, 4.4],
    [5.8, 4.4],
    [-5.9, 1.8],
  ] as const) {
    const sh = new THREE.Mesh(sGeo, shrubMat);
    sh.position.set(sx, 0.66, sz);
    sh.castShadow = true;
    root.add(sh);
  }
  const treeTrunk = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 1.1, 6)), shared.barkMat);
  treeTrunk.position.set(5.9, 0.84, -2.5);
  const treeCrown = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.72, 3.0, 7)), shrubMat);
  treeCrown.position.set(5.9, 2.55, -2.5);
  treeCrown.castShadow = true;
  root.add(treeTrunk, treeCrown);

  if (spec.archetype === 0) {
    // 0: Mediterranean Courtyard Villa with Hipped Overhanging Roof, Columns & Chimney
    add(9.4, 3.9, 7.8, wallMat, 0, 2.1, -0.2);
    add(9.8, 0.3, 8.2, accentMat, 0, 0.42, -0.2);
    add(10.1, 0.22, 8.5, corniceMat, 0, 4.12, -0.2);
    const roof = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(7.35, 2.45, 4)), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 5.4, -0.2);
    root.add(roof);
    add(0.76, 1.15, 0.76, accentMat, 2.4, 5.15, -1.6);
    add(4.2, 0.26, 1.4, corniceMat, 0, 3.35, 4.15);
    add(0.28, 3.0, 0.28, corniceMat, -1.7, 1.78, 4.6);
    add(0.28, 3.0, 0.28, corniceMat, 1.7, 1.78, 4.6);
    addDoor(0, 3.72);
    addLayeredWin(2.2, 1.5, -2.85, 2.02, 3.72);
    addLayeredWin(2.2, 1.5, 2.85, 2.02, 3.72);
    addLayeredWin(1.5, 1.45, 4.72, 2.0, -0.2, Math.PI / 2);
  } else if (spec.archetype === 1) {
    // 1: Modern Two-Tier Cantilever Villa with Timber Pergola & Upper Glass Terrace
    add(10.2, 3.75, 8.0, wallMat, -0.3, 2.04, -0.2);
    add(3.6, 3.5, 0.16, accentMat, -2.8, 2.0, 3.82);
    add(5.8, 2.9, 5.6, wallMat, 1.6, 5.26, -1.0);
    add(10.8, 0.34, 8.6, corniceMat, -0.3, 4.02, -0.2);
    add(6.4, 0.34, 6.2, roofMat, 1.6, 6.82, -1.0);
    add(4.2, 0.55, 0.08, shared.windowGlassOverlayMat, -2.6, 4.46, 3.8);
    for (let px = -4.2; px <= -1.2; px += 0.75) {
      add(0.1, 0.12, 1.9, woodMat, px, 3.75, 4.5);
    }
    addDoor(-2.6, 3.84);
    addLayeredWin(3.1, 2.05, 1.55, 2.0, 3.84);
    addLayeredWin(2.9, 1.68, 1.6, 5.22, 1.84);
  } else if (spec.archetype === 2) {
    // 2: Twin-Pavilion Riverfront Residence with Stone Wing & Overhanging Eaves
    add(6.4, 4.2, 7.8, wallMat, -2.0, 2.26, -0.2);
    add(4.8, 3.5, 7.0, accentMat, 2.5, 1.92, 0.15);
    add(7.0, 0.36, 8.5, roofMat, -2.0, 4.48, -0.2);
    add(5.4, 0.3, 7.6, corniceMat, 2.5, 3.8, 0.15);
    addDoor(2.5, 3.68);
    addLayeredWin(2.6, 1.8, -2.0, 2.15, 3.74);
    addLayeredWin(1.8, 0.9, -2.0, 3.65, 3.74);
    addLayeredWin(1.5, 1.5, 4.92, 1.95, 0.15, Math.PI / 2);
  } else {
    // 3: Colonnade Garden Villa with Gabled Roof, Stone Piers & Veranda Rafters
    add(10.2, 3.8, 7.6, wallMat, 0, 2.06, -0.3);
    add(10.9, 0.24, 8.8, corniceMat, 0, 4.02, -0.1);
    const gRoof = new THREE.Mesh(createGableRoofGeometry(8.8, 2.15, 11.0), roofMat);
    gRoof.rotation.y = Math.PI / 2;
    gRoof.position.set(0, 4.12, -0.1);
    root.add(gRoof);
    add(0.36, 3.6, 0.36, accentMat, -4.6, 1.96, 4.05);
    add(0.36, 3.6, 0.36, accentMat, 4.6, 1.96, 4.05);
    for (let px = -3.8; px <= 3.8; px += 0.95) {
      add(0.11, 0.12, 1.3, woodMat, px, 3.78, 3.9);
    }
    addDoor(0, 3.54);
    addLayeredWin(2.2, 1.5, -2.9, 2.0, 3.54);
    addLayeredWin(2.2, 1.5, 2.9, 2.0, 3.54);
  }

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
