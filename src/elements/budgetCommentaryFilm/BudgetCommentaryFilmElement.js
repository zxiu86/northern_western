// src/elements/budgetCommentaryFilm/BudgetCommentaryFilmElement.js
import * as THREE from 'three';

const DURATION_SECONDS = 23.0;
const AUDIO_DURATION_SECONDS = 22.674;
const AUDIO_URL = '/assets/aistudio/_____________16a22e43.mp3';

// World-space architectural anchors (strictly clear of roads & bridges)
const NORTH_PLAZA = { x: -110, z: -220 };
const SOUTH_PLAZA = { x: 135, z: 265 };
const PROJECT_SITE = { x: -115, z: 225 };
const CHART_SITE = { x: -70, z: 254 };

// Consistent pole color identity throughout all 4 acts
const POLE_COLORS = {
  northHex: '#38bdf8',
  northDeep: '#0284c7',
  northGlow: '#7dd3fc',
  southHex: '#f59e0b',
  southDeep: '#d97706',
  southGlow: '#fcd34d',
  profitHex: '#10b981',
  profitGlow: '#34d399',
  riskHex: '#f43f5e',
  slateDark: '#0b1322',
};

// Scratch vectors for zero per-frame allocations inside evaluateAt()
const _camPosVec = new THREE.Vector3();
const _camTargetVec = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _arcStart = new THREE.Vector3();
const _arcCtrl = new THREE.Vector3();
const _arcEnd = new THREE.Vector3();
const _orbPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t) {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutCubic(t) {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

function formatUsd(amount) {
  return '$' + Math.round(amount).toLocaleString('en-US');
}

/**
 * Worker-safe 2D Canvas creation:
 * - Main browser thread: document.createElement('canvas')
 * - RenderEncode Web Worker: new OffscreenCanvas(w, h)
 * - Headless Node unit tests: null (caller uses 1x1 DataTexture fallback)
 */
function create2DCanvas(width, height) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  return null;
}

function createCanvasTexturePair(width, height, tracker) {
  const canvas = create2DCanvas(width, height);
  if (!canvas) {
    const fallback = new THREE.DataTexture(new Uint8Array([14, 24, 42, 255]), 1, 1, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    tracker.trackTex(fallback);
    return { canvas: null, ctx2d: null, texture: fallback, lastKey: '' };
  }
  const ctx2d = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  tracker.trackTex(texture);
  return { canvas, ctx2d, texture, lastKey: '' };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function createResourceTracker() {
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();
  let disposed = false;
  return {
    isDisposed: () => disposed,
    trackGeo: (g) => {
      geos.add(g);
      return g;
    },
    trackMat: (m) => {
      mats.add(m);
      return m;
    },
    trackTex: (t) => {
      texs.add(t);
      return t;
    },
    disposeAll: () => {
      disposed = true;
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      geos.clear();
      mats.clear();
      texs.clear();
    },
  };
}

/**
 * Keyframes for a seamless, continuous 23-second 3D camera choreography
 * bridging all 4 acts without hard cuts.
 */
const CAMERA_KEYFRAMES = [
  // Act 1: 00:00 – 00:05 | Aerial city vista moving smoothly toward North City
  { t: 0.0, pos: [-215, 112, -38], target: [-110, 14, -220], fov: 46 },
  { t: 2.3, pos: [-140, 56, -112], target: [-110, 18, -220], fov: 44 },
  { t: 4.5, pos: [-78, 30, -148], target: [-110, 19, -220], fov: 42 },

  // Act 2: 00:05 – 00:09 | Cross river & Grand Central Bridge into South City
  { t: 5.8, pos: [-25, 52, -45], target: [45, 16, 65], fov: 46 },
  { t: 7.2, pos: [65, 54, 75], target: [115, 17, 210], fov: 45 },
  { t: 8.8, pos: [158, 34, 180], target: [132, 18, 265], fov: 43 },

  // Act 3: 00:09 – 00:16 | Twin-bank overview keeping North Monument cleanly right of the left-side card
  { t: 10.4, pos: [60, 56, 132], target: [-122, 22, -165], fov: 46 },
  { t: 12.8, pos: [4, 50, 98], target: [-136, 23, -205], fov: 45 },
  { t: 15.4, pos: [-55, 48, 86], target: [-128, 24, -218], fov: 44 },

  // Act 4: 00:16 – 00:23 | Construction Site + Profit Telemetry + Wide City Skyline Finale
  { t: 17.0, pos: [-168, 44, 156], target: [-100, 17, 232], fov: 45 },
  { t: 19.2, pos: [-174, 42, 294], target: [-92, 18, 238], fov: 45 },
  { t: 21.4, pos: [-176, 52, 312], target: [-74, 18, 175], fov: 47 },
  { t: 23.0, pos: [-180, 62, 325], target: [-56, 17, 130], fov: 48 },
];

function sampleContinuousCamera(t) {
  const frames = CAMERA_KEYFRAMES;
  if (t <= frames[0].t) {
    return {
      position: { x: frames[0].pos[0], y: frames[0].pos[1], z: frames[0].pos[2] },
      target: { x: frames[0].target[0], y: frames[0].target[1], z: frames[0].target[2] },
      fov: frames[0].fov,
    };
  }
  const last = frames[frames.length - 1];
  if (t >= last.t) {
    return {
      position: { x: last.pos[0], y: last.pos[1], z: last.pos[2] },
      target: { x: last.target[0], y: last.target[1], z: last.target[2] },
      fov: last.fov,
    };
  }

  let idx = 0;
  for (let i = 0; i < frames.length - 1; i++) {
    if (t >= frames[i].t && t <= frames[i + 1].t) {
      idx = i;
      break;
    }
  }

  const p0 = frames[Math.max(0, idx - 1)];
  const p1 = frames[idx];
  const p2 = frames[idx + 1];
  const p3 = frames[Math.min(frames.length - 1, idx + 2)];

  const span = Math.max(1e-4, p2.t - p1.t);
  const u = clamp01((t - p1.t) / span);

  const catmull = (a, b, c, d, s) => {
    const s2 = s * s;
    const s3 = s2 * s;
    return (
      0.5 *
      (2 * b +
        (-a + c) * s +
        (2 * a - 5 * b + 4 * c - d) * s2 +
        (-a + 3 * b - 3 * c + d) * s3)
    );
  };

  return {
    position: {
      x: catmull(p0.pos[0], p1.pos[0], p2.pos[0], p3.pos[0], u),
      y: Math.max(8, catmull(p0.pos[1], p1.pos[1], p2.pos[1], p3.pos[1], u)),
      z: catmull(p0.pos[2], p1.pos[2], p2.pos[2], p3.pos[2], u),
    },
    target: {
      x: catmull(p0.target[0], p1.target[0], p2.target[0], p3.target[0], u),
      y: catmull(p0.target[1], p1.target[1], p2.target[1], p3.target[1], u),
      z: catmull(p0.target[2], p1.target[2], p2.target[2], p3.target[2], u),
    },
    fov: lerp(p1.fov, p2.fov, easeInOutCubic(u)),
  };
}

/**
 * Pure deterministic evaluator for all 4 acts across [0, 23s].
 * Safe for out-of-order multi-worker GOP video rendering and unit tests.
 */
export function evaluateBudgetCommentaryTimeline(timeSeconds) {
  const t = Math.max(0, Math.min(DURATION_SECONDS, Number.isFinite(timeSeconds) ? timeSeconds : 0));

  let actId = 'north-opening';
  if (t >= 16.0) actId = 'projects-profits';
  else if (t >= 9.0) actId = 'investor-comments';
  else if (t >= 5.0) actId = 'south-comparison';

  const camera = sampleContinuousCamera(t);

  // Act 1: North Pole rise & $150,000 lock by t=3.2s -> boosted to $175,000 in Act 3
  const northRise = easeOutCubic(clamp01((t - 0.15) / 1.35));
  const northCountBase = easeOutCubic(clamp01((t - 0.85) / 2.35)) * 150000;
  const northBoostAlpha = easeInOutCubic(clamp01((t - 13.1) / 1.8));
  const northBudget = Math.round(northCountBase + northBoostAlpha * 25000);
  const northDeltaVisible = t >= 13.1;
  const northPulse = t >= 13.0 && t <= 15.6 ? Math.sin(clamp01((t - 13.0) / 2.6) * Math.PI) : 0;

  // Act 2: South Pole rise & $150,000 lock by t=7.7s
  const southRise = easeOutCubic(clamp01((t - 5.0) / 1.25));
  const southBudget = Math.round(easeOutCubic(clamp01((t - 5.5) / 2.2)) * 150000);
  const comparisonBridgeAlpha = smoothstep(5.2, 6.4, t) * (1 - smoothstep(16.2, 17.5, t) * 0.35);

  // Act 3: Floating Investor Comment Card + Cursor Pointer + Value Orb Transfer
  const cardEnter = easeOutCubic(clamp01((t - 9.05) / 0.85));
  const cardExit = smoothstep(15.25, 16.0, t);
  const commentCardAlpha = clamp01(cardEnter * (1 - cardExit));

  // Cursor glides cleanly from lower-right edge onto the NORTH option pill & clicks at t=12.15s
  const cursorGlide = easeInOutCubic(clamp01((t - 10.35) / 1.55));
  const clickT = (t - 12.15) / 0.35;
  const clickPulse = clickT >= 0 && clickT <= 1 ? Math.sin(clickT * Math.PI) : 0;
  const northSelected = t >= 12.15;
  const transferProgress = clamp01((t - 12.25) / 1.95);

  // Act 4: Construction Project & Animated Profit Telemetry
  const projectBuild = easeOutCubic(clamp01((t - 15.8) / 4.2));
  const craneSwing = (t - 16.0) * 0.42;
  const chartAlpha = easeOutCubic(clamp01((t - 16.3) / 1.1));
  const chartProgress = easeInOutCubic(clamp01((t - 16.6) / 4.4));
  const riskHighlight =
    t >= 18.2 && t <= 20.6 ? 0.5 + 0.5 * Math.sin(((t - 18.2) / 2.4) * Math.PI) : 0;
  const outroHighlight = smoothstep(20.6, 22.2, t);

  return {
    timeSeconds: t,
    durationSeconds: DURATION_SECONDS,
    actId,
    camera,
    north: {
      rise: northRise,
      budget: northBudget,
      boostAlpha: northBoostAlpha,
      deltaVisible: northDeltaVisible,
      pulse: northPulse,
      pillarScaleY: 0.25 + northRise * 0.95 + northBoostAlpha * 0.42,
    },
    south: {
      rise: southRise,
      budget: southBudget,
      pillarScaleY: 0.25 + southRise * 0.95,
    },
    comparisonBridgeAlpha,
    commentCard: {
      alpha: commentCardAlpha,
      slideProgress: cardEnter * (1 - cardExit * 0.6),
      cursorGlide,
      clickPulse,
      northSelected,
      transferProgress,
    },
    project: {
      buildProgress: projectBuild,
      craneYaw: 0.45 + Math.sin(craneSwing) * 0.55,
      trolleyDist: 7.5 + Math.cos(craneSwing * 0.8) * 3.0,
      hookDrop: 4.5 + Math.sin(t * 1.4) * 1.1,
      beaconPulse: 0.5 + 0.5 * Math.sin(t * 7.5),
    },
    chart: {
      alpha: chartAlpha,
      progress: chartProgress,
      riskHighlight,
      outroHighlight,
    },
  };
}

function drawPoleMonumentCanvas(pair, config) {
  if (!pair.ctx2d) return;
  const key = `${config.poleId}|${config.budget}|${config.deltaVisible ? 1 : 0}|${Math.round(config.titleAlpha * 20)}`;
  if (pair.lastKey === key) return;
  pair.lastKey = key;

  const ctx = pair.ctx2d;
  const W = pair.canvas.width;
  const H = pair.canvas.height;
  ctx.clearRect(0, 0, W, H);

  const isNorth = config.poleId === 'north';
  const primary = isNorth ? POLE_COLORS.northHex : POLE_COLORS.southHex;
  const glow = isNorth ? POLE_COLORS.northGlow : POLE_COLORS.southGlow;

  // Deep architectural glass card background
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, isNorth ? 'rgba(9, 25, 46, 0.96)' : 'rgba(34, 22, 8, 0.96)');
  grad.addColorStop(1, 'rgba(7, 13, 24, 0.98)');
  roundRectPath(ctx, 18, 18, W - 36, H - 36, 36);
  ctx.fillStyle = grad;
  ctx.fill();

  // Crisp glowing inner architectural border
  ctx.lineWidth = 6;
  ctx.strokeStyle = primary;
  roundRectPath(ctx, 22, 22, W - 44, H - 44, 34);
  ctx.stroke();

  // Top pole accent bar
  ctx.fillStyle = primary;
  roundRectPath(ctx, 72, 46, W - 144, 10, 5);
  ctx.fill();

  // Arabic region subtitle
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 44px Tahoma, Arial, sans-serif';
  ctx.fillStyle = glow;
  ctx.fillText(isNorth ? 'القطب الشمالي · INVESTORS' : 'القطب الجنوبي · INVESTORS', W * 0.5, 118);

  // Monumental Kinetic Title: NORTH / SOUTH
  ctx.save();
  ctx.shadowColor = primary;
  ctx.shadowBlur = 26;
  ctx.font = '900 132px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(isNorth ? 'NORTH' : 'SOUTH', W * 0.5, 248);
  ctx.restore();

  // Budget divider line
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(110, 326, W - 220, 3);

  // Tabular monetary counter ($150,000 -> $175,000)
  ctx.save();
  ctx.shadowColor = primary;
  ctx.shadowBlur = 22;
  ctx.font = '900 116px "Consolas", "Courier New", monospace';
  ctx.fillStyle = primary;
  ctx.fillText(formatUsd(config.budget), W * 0.5, 424);
  ctx.restore();

  if (config.deltaVisible) {
    ctx.font = 'bold 42px "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillStyle = POLE_COLORS.profitGlow;
    ctx.fillText('+$25,000 INVESTOR BOOST · استجابة فورية', W * 0.5, 514);
  } else {
    ctx.font = 'bold 36px Tahoma, Arial, sans-serif';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('CAPITAL BUDGET · ميزانية القطب', W * 0.5, 514);
  }

  pair.texture.needsUpdate = true;
}

function drawInvestorCommentCanvas(pair, state) {
  if (!pair.ctx2d) return;
  const hoverBucket = Math.round(state.cursorGlide * 10);
  const key = `${state.northSelected ? 1 : 0}|${hoverBucket}|${state.clickPulse > 0.25 ? 1 : 0}`;
  if (pair.lastKey === key) return;
  pair.lastKey = key;

  const ctx = pair.ctx2d;
  const W = pair.canvas.width;
  const H = pair.canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Dark translucent 3D glass card surface
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, 'rgba(10, 20, 38, 0.94)');
  bg.addColorStop(1, 'rgba(15, 29, 52, 0.92)');
  roundRectPath(ctx, 18, 18, W - 36, H - 36, 38);
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.lineWidth = 5;
  ctx.strokeStyle = state.northSelected ? POLE_COLORS.northHex : 'rgba(148, 163, 184, 0.65)';
  roundRectPath(ctx, 20, 20, W - 40, H - 40, 36);
  ctx.stroke();

  // Header badge + viewer handle
  ctx.fillStyle = POLE_COLORS.northHex;
  ctx.beginPath();
  ctx.arc(92, 92, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#07111f';
  ctx.font = '900 32px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IQ', 92, 94);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.fillText('@investor_comment · تعليق مباشر', 148, 82);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '26px Tahoma, Arial, sans-serif';
  ctx.fillText('LIVE COMMENT TRIGGER · تصويت المستثمرين', 148, 118);

  // Main Arabic investor comment body
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px Tahoma, Arial, sans-serif';
  ctx.fillText('ندعم القطب الشمالي لبناء مشروع جديد', W - 64, 202);
  ctx.fillStyle = POLE_COLORS.profitGlow;
  ctx.font = 'bold 36px "Consolas", monospace';
  ctx.fillText('+$25,000  >>>  POLE BUDGET', W - 64, 258);

  // Interactive Choice Buttons inside card (NORTH vs SOUTH)
  const btnY = 316;
  const btnH = 128;
  const btnW = (W - 168) * 0.5;
  const northX = 64;
  const southX = northX + btnW + 40;

  const hoverNorth = state.cursorGlide > 0.68;
  // North Choice Button
  ctx.save();
  if (state.northSelected || hoverNorth) {
    ctx.shadowColor = POLE_COLORS.northHex;
    ctx.shadowBlur = state.northSelected ? 28 : 16;
  }
  roundRectPath(ctx, northX, btnY, btnW, btnH, 24);
  ctx.fillStyle = state.northSelected
    ? 'rgba(56, 189, 248, 0.34)'
    : hoverNorth
      ? 'rgba(56, 189, 248, 0.2)'
      : 'rgba(15, 33, 60, 0.9)';
  ctx.fill();
  ctx.lineWidth = state.northSelected ? 6 : 3;
  ctx.strokeStyle = POLE_COLORS.northHex;
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText('NORTH · الشمال', northX + btnW * 0.5, btnY + 46);
  ctx.fillStyle = POLE_COLORS.northGlow;
  ctx.font = 'bold 30px "Consolas", monospace';
  ctx.fillText(state.northSelected ? '$175,000 (+25K)' : '$150,000', northX + btnW * 0.5, btnY + 94);

  // South Choice Button
  roundRectPath(ctx, southX, btnY, btnW, btnH, 24);
  ctx.fillStyle = 'rgba(28, 22, 14, 0.88)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
  ctx.stroke();

  ctx.fillStyle = '#fde68a';
  ctx.font = '900 40px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText('SOUTH · الجنوب', southX + btnW * 0.5, btnY + 46);
  ctx.fillStyle = POLE_COLORS.southHex;
  ctx.font = 'bold 30px "Consolas", monospace';
  ctx.fillText('$150,000', southX + btnW * 0.5, btnY + 94);

  pair.texture.needsUpdate = true;
}

function drawProfitChartCanvas(pair, t, chartState) {
  if (!pair.ctx2d) return;
  const stepBucket = Math.round(chartState.progress * 28);
  const riskBucket = Math.round(chartState.riskHighlight * 6);
  const outroBucket = chartState.outroHighlight > 0.35 ? 1 : 0;
  const key = `${stepBucket}|${riskBucket}|${outroBucket}`;
  if (pair.lastKey === key) return;
  pair.lastKey = key;

  const ctx = pair.ctx2d;
  const W = pair.canvas.width;
  const H = pair.canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Dark architectural telemetry slate
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, 'rgba(8, 18, 34, 0.96)');
  bg.addColorStop(1, 'rgba(11, 23, 42, 0.98)');
  roundRectPath(ctx, 14, 14, W - 28, H - 28, 30);
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.lineWidth = 5;
  ctx.strokeStyle = POLE_COLORS.profitHex;
  roundRectPath(ctx, 18, 18, W - 36, H - 36, 28);
  ctx.stroke();

  // Header (two clean left lines + bold right profit figure — zero overlap)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = POLE_COLORS.profitGlow;
  ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
  ctx.fillText('PROJECT PROFIT IMPACT', 48, 50);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 24px Tahoma, Arial, sans-serif';
  ctx.fillText('تأثير المشاريع على الأرباح والخسائر', 48, 84);

  const profitAmount = Math.round(18000 + chartState.progress * 64000);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.fillText('+' + formatUsd(profitAmount) + ' / ROUND', W - 48, 66);

  // Chart Grid
  const gx = 72;
  const gy = 122;
  const gw = W - 144;
  const gh = 305;

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const y = gy + (gh * i) / 4;
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx + gw, y);
    ctx.stroke();
  }

  // Risk Curve (downward loss scenario dashed red line)
  const riskAlpha = 0.45 + chartState.riskHighlight * 0.5;
  const riskEnd = Math.min(1, chartState.progress * 1.15);
  if (riskEnd > 0.02) {
    ctx.save();
    ctx.strokeStyle = `rgba(244, 63, 94, ${riskAlpha})`;
    ctx.lineWidth = 4 + chartState.riskHighlight * 3;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * riskEnd;
      const px = gx + gw * s;
      const py = gy + gh * (0.45 + s * s * 0.46);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Growth Profit Curve (glowing emerald spline)
  const profEnd = chartState.progress;
  if (profEnd > 0.02) {
    ctx.save();
    ctx.shadowColor = POLE_COLORS.profitHex;
    ctx.shadowBlur = 18;
    ctx.strokeStyle = POLE_COLORS.profitGlow;
    ctx.lineWidth = 8;
    ctx.beginPath();
    const steps = 32;
    let lastX = gx;
    let lastY = gy + gh * 0.72;
    for (let i = 0; i <= steps; i++) {
      const s = (i / steps) * profEnd;
      const px = gx + gw * s;
      const py = gy + gh * (0.74 - Math.pow(s, 0.85) * 0.62 - Math.sin(s * 6) * 0.03);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      lastX = px;
      lastY = py;
    }
    ctx.stroke();

    // Area fill under profit curve
    ctx.shadowBlur = 0;
    ctx.lineTo(lastX, gy + gh);
    ctx.lineTo(gx, gy + gh);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
    areaGrad.addColorStop(0, 'rgba(16, 185, 129, 0.38)');
    areaGrad.addColorStop(1, 'rgba(16, 185, 129, 0.02)');
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Active leading endpoint marker
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Labels on curves
  ctx.textAlign = 'left';
  ctx.font = 'bold 24px Tahoma, Arial, sans-serif';
  ctx.fillStyle = POLE_COLORS.profitGlow;
  ctx.fillText('▲ PROFIT GAIN · ربح متصاعد', gx + 14, gy + 30);
  ctx.fillStyle = POLE_COLORS.riskHex;
  ctx.fillText('▼ HIGH RISK LOSS · خسارة الميزانية', gx + 14, gy + gh - 24);

  // Dual Pole Comparison Footer + Closing Call to Action
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(48, 456, W - 96, 2);

  // North footer box
  roundRectPath(ctx, 48, 478, (W - 124) * 0.5, 114, 18);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = POLE_COLORS.northHex;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = POLE_COLORS.northGlow;
  ctx.font = 'bold 26px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText('NORTH · الشمال', 48 + (W - 124) * 0.25, 512);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.fillText('$175,000', 48 + (W - 124) * 0.25, 558);

  // South footer box
  const sx = 48 + (W - 124) * 0.5 + 28;
  roundRectPath(ctx, sx, 478, (W - 124) * 0.5, 114, 18);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = POLE_COLORS.southHex;
  ctx.stroke();
  ctx.fillStyle = POLE_COLORS.southGlow;
  ctx.font = 'bold 26px "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText('SOUTH · الجنوب', sx + (W - 124) * 0.25, 512);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.fillText('$150,000', sx + (W - 124) * 0.25, 558);

  if (chartState.outroHighlight > 0.35) {
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 30px Tahoma, Arial, sans-serif';
    ctx.fillText('شنو نبني بهالفلوس؟ · وقطبك شنو يحتاج؟', W * 0.5, H - 30);
  }

  pair.texture.needsUpdate = true;
}

function buildPoleMonumentRig(poleId, groundPos, groundY, tracker) {
  const isNorth = poleId === 'north';
  const primaryColor = isNorth ? POLE_COLORS.northHex : POLE_COLORS.southHex;
  const deepColor = isNorth ? POLE_COLORS.northDeep : POLE_COLORS.southDeep;

  const group = new THREE.Group();
  group.name = `${poleId}-budget-monument`;
  group.position.set(groundPos.x, groundY, groundPos.z);

  const stoneMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#182235', roughness: 0.55, metalness: 0.45 })
  );
  const ringMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryColor,
      emissive: deepColor,
      emissiveIntensity: 1.35,
      roughness: 0.25,
      metalness: 0.6,
    })
  );
  const pillarMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryColor,
      emissive: primaryColor,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.3,
      transparent: true,
      opacity: 0.86,
    })
  );

  // Ground architectural podium
  const basePad = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(12.5, 14.5, 1.4, 24)),
    stoneMat
  );
  basePad.position.y = 0.7;
  group.add(basePad);

  const glowRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(13.2, 0.35, 12, 48)),
    ringMat
  );
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 1.42;
  group.add(glowRing);

  // Shockwave pulse ring for investor boost impact
  const pulseMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const pulseRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.RingGeometry(13.5, 16.5, 48)),
    pulseMat
  );
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 1.65;
  group.add(pulseRing);

  // Rising architectural monolith frame emerging out of the podium
  const risingGroup = new THREE.Group();
  group.add(risingGroup);

  const strutGeo = tracker.trackGeo(new THREE.BoxGeometry(0.9, 18.5, 0.9));
  const leftStrut = new THREE.Mesh(strutGeo, stoneMat);
  leftStrut.position.set(-10.2, 10.5, 0);
  const rightStrut = new THREE.Mesh(strutGeo, stoneMat);
  rightStrut.position.set(10.2, 10.5, 0);
  risingGroup.add(leftStrut, rightStrut);

  // 3D Physical Budget Pillar standing beside the billboard
  const budgetBar = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.2, 16, 3.2)),
    pillarMat
  );
  budgetBar.position.set(13.4, 1.4, 0);
  risingGroup.add(budgetBar);

  // Dual outward-facing crisp screens + central backing core (never mirrored from any angle!)
  const texPair = createCanvasTexturePair(1024, 576, tracker);
  const panelMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: texPair.texture,
      transparent: true,
      opacity: 1,
      side: THREE.FrontSide,
      toneMapped: false,
    })
  );
  const panelGeo = tracker.trackGeo(new THREE.PlaneGeometry(21.5, 12.1));
  const frontPanel = new THREE.Mesh(panelGeo, panelMat);
  frontPanel.position.set(0, 13.8, 0.18);
  const backPanel = new THREE.Mesh(panelGeo, panelMat);
  backPanel.position.set(0, 13.8, -0.18);
  backPanel.rotation.y = Math.PI;
  const corePlate = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(21.7, 12.3, 0.3)),
    stoneMat
  );
  corePlate.position.set(0, 13.8, 0);
  risingGroup.add(corePlate, frontPanel, backPanel);

  // Orient North facing south-southwest toward Act 1/3/4 cameras; South facing north-northwest toward Act 2 camera
  group.rotation.y = isNorth ? 0.32 : Math.PI - 0.24;

  return {
    group,
    risingGroup,
    budgetBar,
    pulseRing,
    pulseMat,
    ringMat,
    texPair,
    groundY,
  };
}

function buildComparisonRibbon(northY, southY, tracker) {
  const start = new THREE.Vector3(NORTH_PLAZA.x, northY + 20, NORTH_PLAZA.z);
  const end = new THREE.Vector3(SOUTH_PLAZA.x, southY + 20, SOUTH_PLAZA.z);
  const mid = new THREE.Vector3(
    (NORTH_PLAZA.x + SOUTH_PLAZA.x) * 0.5 + 15,
    Math.max(northY, southY) + 74,
    (NORTH_PLAZA.z + SOUTH_PLAZA.z) * 0.5
  );
  const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
  const tubeGeo = tracker.trackGeo(new THREE.TubeGeometry(curve, 48, 0.55, 8, false));
  const tubeMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#93c5fd',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const mesh = new THREE.Mesh(tubeGeo, tubeMat);
  mesh.name = 'pole-comparison-bridge-arc';
  return { mesh, mat: tubeMat, curve };
}

function buildFloatingCommentRig(tracker) {
  const group = new THREE.Group();
  group.name = 'investor-comment-floating-rig';
  group.visible = false;

  const frameMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.35,
      metalness: 0.72,
      transparent: true,
      opacity: 0.92,
    })
  );

  const rimMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: POLE_COLORS.northHex,
      transparent: true,
      opacity: 0.85,
    })
  );

  // 3D depth backing slab
  const slab = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(12.2, 6.2, 0.28)),
    frameMat
  );
  slab.position.z = -0.18;
  group.add(slab);

  // Bevel accent top bar
  const topTrim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(12.3, 0.16, 0.36)),
    rimMat
  );
  topTrim.position.set(0, 3.12, -0.1);
  group.add(topTrim);

  // Front crisp CanvasTexture comment UI
  const texPair = createCanvasTexturePair(1024, 512, tracker);
  const cardMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: texPair.texture,
      transparent: true,
      opacity: 1,
      toneMapped: false,
    })
  );
  const cardPlane = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(11.8, 5.9)),
    cardMat
  );
  cardPlane.position.z = 0.02;
  group.add(cardPlane);

  // 3D Animated Pointer Cursor hovering in front of the card plane
  const cursorGroup = new THREE.Group();
  cursorGroup.position.set(3.2, -2.1, 0.42);
  const cursorMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#38bdf8',
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.2,
      transparent: true,
      opacity: 1,
    })
  );
  const pointerCone = new THREE.Mesh(
    tracker.trackGeo(new THREE.ConeGeometry(0.32, 0.95, 4)),
    cursorMat
  );
  pointerCone.rotation.z = 0.55;
  cursorGroup.add(pointerCone);

  const clickRippleMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: POLE_COLORS.northGlow,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const clickRipple = new THREE.Mesh(
    tracker.trackGeo(new THREE.RingGeometry(0.45, 0.72, 24)),
    clickRippleMat
  );
  clickRipple.position.set(-0.2, 0.25, -0.05);
  cursorGroup.add(clickRipple);
  group.add(cursorGroup);

  return {
    group,
    frameMat,
    rimMat,
    cardMat,
    cursorGroup,
    cursorMat,
    clickRipple,
    clickRippleMat,
    texPair,
  };
}

function buildValueTransferOrbs(tracker) {
  const orbs = [];
  const orbGeo = tracker.trackGeo(new THREE.IcosahedronGeometry(1.75, 1));
  const haloGeo = tracker.trackGeo(new THREE.SphereGeometry(3.1, 14, 14));
  for (let i = 0; i < 6; i++) {
    const mat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? POLE_COLORS.northGlow : '#34d399',
        transparent: true,
        opacity: 0,
      })
    );
    const haloMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: POLE_COLORS.northHex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(orbGeo, mat);
    const halo = new THREE.Mesh(haloGeo, haloMat);
    mesh.add(halo);
    mesh.visible = false;
    orbs.push({ mesh, mat, haloMat, delay: i * 0.1 });
  }
  return orbs;
}

function buildConstructionProjectSite(groundPos, groundY, tracker) {
  const group = new THREE.Group();
  group.name = 'city-construction-project-site';
  group.position.set(groundPos.x, groundY, groundPos.z);

  const concreteMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.85, metalness: 0.1 })
  );
  const steelMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.38, metalness: 0.82 })
  );
  const craneYellowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.42, metalness: 0.55 })
  );
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.65,
      transparent: true,
      opacity: 0.78,
    })
  );
  const beaconMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fb923c',
      emissive: '#f97316',
      emissiveIntensity: 1.5,
      roughness: 0.25,
    })
  );

  // Foundation slab & perimeter safety curb
  const foundation = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(24, 0.9, 20)),
    concreteMat
  );
  foundation.position.y = 0.45;
  group.add(foundation);

  // 4 corner safety beacons
  const beaconGeo = tracker.trackGeo(new THREE.SphereGeometry(0.45, 10, 10));
  for (const [bx, bz] of [
    [-11.2, -9.2],
    [11.2, -9.2],
    [-11.2, 9.2],
    [11.2, 9.2],
  ]) {
    const b = new THREE.Mesh(beaconGeo, beaconMat);
    b.position.set(bx, 1.35, bz);
    group.add(b);
  }

  // Central elevator concrete core
  const core = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.5, 22, 6.5)),
    concreteMat
  );
  core.position.set(-1.5, 11.4, 0);
  group.add(core);

  // Rising multi-floor steel & glass building levels
  const floors = [];
  const floorHeight = 4.6;
  const colGeo = tracker.trackGeo(new THREE.BoxGeometry(0.55, floorHeight, 0.55));
  const slabGeo = tracker.trackGeo(new THREE.BoxGeometry(17.5, 0.45, 14.5));
  const facadeGeo = tracker.trackGeo(new THREE.BoxGeometry(16.6, floorHeight * 0.78, 13.6));

  for (let f = 0; f < 4; f++) {
    const floorGrp = new THREE.Group();
    const targetY = 0.9 + f * floorHeight;
    floorGrp.position.set(-1.5, targetY, 0);

    const slab = new THREE.Mesh(slabGeo, concreteMat);
    slab.position.y = floorHeight;
    floorGrp.add(slab);

    for (const [cx, cz] of [
      [-8.1, -6.6],
      [8.1, -6.6],
      [-8.1, 6.6],
      [8.1, 6.6],
      [0, -6.6],
      [0, 6.6],
    ]) {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(cx, floorHeight * 0.5, cz);
      floorGrp.add(col);
    }

    // Only lower 2 floors have curtain-wall glass installed; upper levels show open construction frame & scaffolding
    if (f < 2) {
      const glass = new THREE.Mesh(facadeGeo, glassMat);
      glass.position.y = floorHeight * 0.48;
      floorGrp.add(glass);
    } else {
      const beamXGeo = tracker.trackGeo(new THREE.BoxGeometry(16.6, 0.38, 0.42));
      const frontBeam = new THREE.Mesh(beamXGeo, craneYellowMat);
      frontBeam.position.set(0, floorHeight * 0.55, 6.6);
      const backBeam = new THREE.Mesh(beamXGeo, craneYellowMat);
      backBeam.position.set(0, floorHeight * 0.55, -6.6);
      floorGrp.add(frontBeam, backBeam);
    }

    group.add(floorGrp);
    floors.push({ group: floorGrp, targetY, startAt: f * 0.18 });
  }

  // Construction material pallets & orange safety perimeter rails
  const barrierGeo = tracker.trackGeo(new THREE.BoxGeometry(22, 0.85, 0.35));
  const bFront = new THREE.Mesh(barrierGeo, beaconMat);
  bFront.position.set(0, 1.32, 9.6);
  const bBack = new THREE.Mesh(barrierGeo, beaconMat);
  bBack.position.set(0, 1.32, -9.6);
  group.add(bFront, bBack);

  // Tower Crane cleanly on West side of building so East Profit Chart stays unobstructed
  const craneBase = new THREE.Group();
  craneBase.position.set(-12.5, 0.9, -4.5);
  group.add(craneBase);

  const mast = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.5, 29, 1.5)),
    craneYellowMat
  );
  mast.position.y = 14.5;
  craneBase.add(mast);

  const slewingGroup = new THREE.Group();
  slewingGroup.position.set(0, 29.0, 0);
  craneBase.add(slewingGroup);

  const jib = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(22, 1.1, 1.1)),
    craneYellowMat
  );
  jib.position.set(6.5, 0.55, 0);
  slewingGroup.add(jib);

  const counterWeight = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.2, 2.2, 2.2)),
    concreteMat
  );
  counterWeight.position.set(-3.2, -0.3, 0);
  slewingGroup.add(counterWeight);

  const trolley = new THREE.Group();
  trolley.position.set(8.5, -0.2, 0);
  slewingGroup.add(trolley);

  const cable = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 6)),
    steelMat
  );
  trolley.add(cable);

  const liftedGirder = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.8, 0.65, 0.9)),
    steelMat
  );
  trolley.add(liftedGirder);

  return {
    group,
    floors,
    slewingGroup,
    trolley,
    cable,
    liftedGirder,
    beaconMat,
  };
}

function buildProfitChartRig(groundPos, groundY, tracker) {
  const group = new THREE.Group();
  group.name = 'animated-profit-chart-rig';
  group.position.set(groundPos.x, groundY + 15.6, groundPos.z);

  const frameMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.4,
      metalness: 0.7,
      transparent: true,
      opacity: 0.95,
    })
  );
  const strutGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.36, 0.48, 16.5, 8));
  const leftLeg = new THREE.Mesh(strutGeo, frameMat);
  leftLeg.position.set(-10.5, -8.2, -0.3);
  const rightLeg = new THREE.Mesh(strutGeo, frameMat);
  rightLeg.position.set(10.5, -8.2, -0.3);
  const shelfBeam = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(24.0, 0.6, 2.8)),
    frameMat
  );
  shelfBeam.position.set(0, -13.6, 0.9);
  group.add(leftLeg, rightLeg, shelfBeam);

  const backSlab = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(27.5, 17.2, 0.45)),
    frameMat
  );
  backSlab.position.z = -0.28;
  group.add(backSlab);

  const texPair = createCanvasTexturePair(1024, 640, tracker);
  const panelMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: texPair.texture,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
  );
  const panel = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(26.6, 16.6)),
    panelMat
  );
  panel.position.z = 0.05;
  group.add(panel);

  // 3D Extruded physical profit bars sitting cleanly on the lower shelf BELOW the footer boxes
  const bars = [];
  const barGeo = tracker.trackGeo(new THREE.BoxGeometry(1.4, 1.0, 1.4));
  for (let i = 0; i < 5; i++) {
    const mat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: POLE_COLORS.profitHex,
        emissive: '#059669',
        emissiveIntensity: 0.9,
        roughness: 0.25,
        metalness: 0.35,
      })
    );
    const bar = new THREE.Mesh(barGeo, mat);
    bar.position.set(-8.5 + i * 4.25, -13.3, 1.35);
    group.add(bar);
    bars.push({ mesh: bar, targetHeight: 1.3 + i * 0.72, delay: i * 0.14 });
  }

  return { group, panelMat, frameMat, texPair, bars };
}

export function createBudgetCommentaryFilmElement(manifest) {
  const tracker = createResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  const worldStageGroup = new THREE.Group();
  worldStageGroup.name = `${manifest.id}-world-stage`;
  worldStageGroup.visible = false;

  let elementCtx = null;
  let mode = 'idle';
  let cinematicTime = 0;
  let hasOwnedCamera = false;
  let lastAppliedTime = -1;
  let meshCount = 0;
  let narrationAudio = null;

  let beaconMat = null;
  let northRig = null;
  let southRig = null;
  let comparisonRibbon = null;
  let commentRig = null;
  let transferOrbs = [];
  let projectRig = null;
  let profitChartRig = null;

  const defaultEnv = { nightFactor: 0, isNight: false };

  const ensureAudio = () => {
    if (narrationAudio) return narrationAudio;
    if (typeof Audio === 'undefined') return null;
    const audio = new Audio(AUDIO_URL);
    audio.preload = 'auto';
    narrationAudio = audio;
    return narrationAudio;
  };

  const syncAudio = (playing, timeSec, speed = 1) => {
    if (!playing) {
      if (narrationAudio && !narrationAudio.paused) narrationAudio.pause();
      return;
    }
    const audio = ensureAudio();
    if (!audio) return;
    const maxAudioSec =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : AUDIO_DURATION_SECONDS;
    if (timeSec >= maxAudioSec) {
      if (!audio.paused) audio.pause();
      return;
    }
    audio.playbackRate = Math.max(0.25, Math.min(4, speed));
    if (Math.abs((audio.currentTime || 0) - timeSec) > 0.35 || audio.paused) {
      try {
        audio.currentTime = Math.max(0, Math.min(maxAudioSec - 0.02, timeSec));
      } catch {
        // Ignore before metadata loads
      }
    }
    if (audio.paused) {
      void audio.play().catch(() => {});
    }
  };

  const syncStageInverseTransform = (ctx) => {
    const { x: px, y: py, z: pz } = ctx.placement.position;
    const rotY = ctx.placement.rotationY;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    worldStageGroup.rotation.y = -rotY;
    worldStageGroup.position.set(-px * c + pz * s, -py, -px * s - pz * c);
  };

  const handleUserInterrupt = () => {
    hasOwnedCamera = false;
    if (mode === 'playing') {
      mode = 'paused';
      elementCtx?.setAnimationActive?.(false);
    }
  };

  const ensureCameraControl = () => {
    if (!elementCtx?.camera) return false;
    if (elementCtx.camera.isOwner(manifest.id)) {
      hasOwnedCamera = true;
      return true;
    }
    const acquired = elementCtx.camera.acquire(manifest.id, handleUserInterrupt);
    hasOwnedCamera = acquired;
    return acquired;
  };

  const releaseCameraControl = () => {
    if (hasOwnedCamera || elementCtx?.camera?.isOwner(manifest.id)) {
      elementCtx?.camera?.release(manifest.id);
    }
    hasOwnedCamera = false;
  };

  const applyFrameState = (state, env, applyCamera) => {
    const nightBoost = (env?.nightFactor ?? 0) * 0.35;

    // 1. North Monument & Kinetic Typography
    if (northRig) {
      northRig.risingGroup.position.y = -24 * (1 - state.north.rise);
      northRig.budgetBar.scale.y = state.north.pillarScaleY;
      northRig.budgetBar.position.y = 1.4 + 8 * state.north.pillarScaleY;
      northRig.ringMat.emissiveIntensity = 1.2 + state.north.pulse * 1.4 + nightBoost;
      northRig.pulseRing.scale.setScalar(1 + state.north.pulse * 1.65);
      northRig.pulseMat.opacity = state.north.pulse * 0.72;

      drawPoleMonumentCanvas(northRig.texPair, {
        poleId: 'north',
        budget: state.north.budget,
        deltaVisible: state.north.deltaVisible,
        titleAlpha: state.north.rise,
      });
    }

    // 2. South Monument & Comparison
    if (southRig) {
      southRig.group.visible = state.timeSeconds >= 4.2;
      southRig.risingGroup.position.y = -24 * (1 - state.south.rise);
      southRig.budgetBar.scale.y = state.south.pillarScaleY;
      southRig.budgetBar.position.y = 1.4 + 8 * state.south.pillarScaleY;
      southRig.ringMat.emissiveIntensity = 1.15 + nightBoost;

      drawPoleMonumentCanvas(southRig.texPair, {
        poleId: 'south',
        budget: state.south.budget,
        deltaVisible: false,
        titleAlpha: state.south.rise,
      });
    }

    // 3. Cross-River Pole Comparison Energy Arc
    if (comparisonRibbon) {
      comparisonRibbon.mat.opacity = state.comparisonBridgeAlpha * 0.55;
      comparisonRibbon.mesh.visible = state.comparisonBridgeAlpha > 0.02;
    }

    // 4. Floating 3D Investor Comment Card + Cursor + Transfer Orbs
    _camPosVec.set(state.camera.position.x, state.camera.position.y, state.camera.position.z);
    _camTargetVec.set(state.camera.target.x, state.camera.target.y, state.camera.target.z);

    if (commentRig) {
      const alpha = state.commentCard.alpha;
      commentRig.group.visible = alpha > 0.01;
      if (commentRig.group.visible) {
        _camForward.copy(_camTargetVec).sub(_camPosVec).normalize();
        _camRight.crossVectors(_camForward, _worldUp).normalize();
        _camUp.crossVectors(_camRight, _camForward).normalize();

        const dist = lerp(28.0, 24.4, state.commentCard.slideProgress);
        const sideOffset = lerp(-8.4, -7.2, state.commentCard.slideProgress);
        const vertOffset = lerp(-3.0, -1.8, state.commentCard.slideProgress);

        commentRig.group.position
          .copy(_camPosVec)
          .addScaledVector(_camForward, dist)
          .addScaledVector(_camRight, sideOffset)
          .addScaledVector(_camUp, vertOffset);

        commentRig.group.lookAt(_camPosVec);
        commentRig.group.rotateY(0.16);
        commentRig.group.rotateX(0.05);
        const s = 0.62 + 0.25 * state.commentCard.slideProgress;
        commentRig.group.scale.setScalar(s);

        commentRig.frameMat.opacity = alpha * 0.92;
        commentRig.cardMat.opacity = alpha;
        commentRig.rimMat.opacity = alpha * 0.85;

        // Cursor moves smoothly to lower-right corner of the NORTH button so the button label stays 100% legible
        const g = state.commentCard.cursorGlide;
        const cx = lerp(4.2, -1.55, g);
        const cy = lerp(-2.35, -1.65, g) + Math.sin(g * Math.PI) * 0.45;
        const clickDip = state.commentCard.clickPulse * 0.16;
        commentRig.cursorGroup.position.set(cx, cy, 0.44 - clickDip);
        commentRig.cursorMat.opacity = alpha;
        commentRig.clickRippleMat.opacity = alpha * state.commentCard.clickPulse * 0.85;
        commentRig.clickRipple.scale.setScalar(1 + state.commentCard.clickPulse * 2.2);

        drawInvestorCommentCanvas(commentRig.texPair, state.commentCard);
      }
    }

    // Energy Orbs streaming clearly across the sky from Comment Card -> North Monument Pillar
    if (transferOrbs.length > 0 && northRig) {
      const tp = state.commentCard.transferProgress;
      const orbsActive = tp > 0.001 && tp < 1.0 && commentRig;
      if (orbsActive) {
        _arcStart.copy(commentRig.group.position).addScaledVector(_camUp, 2.2).addScaledVector(_camRight, 1.5);
        _arcEnd.set(NORTH_PLAZA.x + 13.4, northRig.groundY + 18, NORTH_PLAZA.z);
        _arcCtrl
          .copy(_arcStart)
          .lerp(_arcEnd, 0.45)
          .add(new THREE.Vector3(0, 38, 0));
      }
      for (const orb of transferOrbs) {
        const localU = clamp01((tp - orb.delay) / 0.54);
        if (!orbsActive || localU <= 0 || localU >= 1) {
          orb.mesh.visible = false;
        } else {
          orb.mesh.visible = true;
          const inv = 1 - localU;
          _orbPos
            .set(0, 0, 0)
            .addScaledVector(_arcStart, inv * inv)
            .addScaledVector(_arcCtrl, 2 * inv * localU)
            .addScaledVector(_arcEnd, localU * localU);
          orb.mesh.position.copy(_orbPos);
          orb.mesh.rotation.y = state.timeSeconds * 4.5 + orb.delay * 10;
          const fade = Math.sin(localU * Math.PI);
          orb.mat.opacity = fade * 0.98;
          orb.haloMat.opacity = fade * 0.48;
        }
      }
    }

    // 5. Construction Project Site & Tower Crane (positive +X trolley along West crane jib)
    if (projectRig) {
      projectRig.group.visible = state.timeSeconds >= 14.2;
      if (projectRig.group.visible) {
        const bp = state.project.buildProgress;
        for (const f of projectRig.floors) {
          const fu = easeOutCubic(clamp01((bp - f.startAt) / 0.36));
          f.group.visible = fu > 0.01;
          f.group.position.y = lerp(-5.0, f.targetY, fu);
        }
        projectRig.slewingGroup.rotation.y = state.project.craneYaw;
        projectRig.trolley.position.x = state.project.trolleyDist;
        projectRig.cable.scale.y = state.project.hookDrop;
        projectRig.cable.position.y = -state.project.hookDrop * 0.5;
        projectRig.liftedGirder.position.y = -state.project.hookDrop - 0.35;
        projectRig.beaconMat.emissiveIntensity = 0.8 + state.project.beaconPulse * 1.8 + nightBoost;
      }
    }

    // 6. Animated Financial Profit Telemetry Chart & 3D Bars on lower shelf
    if (profitChartRig) {
      const ca = state.chart.alpha;
      profitChartRig.group.visible = ca > 0.01;
      if (profitChartRig.group.visible) {
        profitChartRig.panelMat.opacity = ca;
        profitChartRig.frameMat.opacity = ca * 0.95;
        const scale = 0.84 + 0.16 * ca;
        profitChartRig.group.scale.setScalar(scale);

        _lookTarget.set(state.camera.position.x, profitChartRig.group.position.y, state.camera.position.z);
        profitChartRig.group.lookAt(_lookTarget);

        for (const b of profitChartRig.bars) {
          const bu = easeOutCubic(clamp01((state.chart.progress - b.delay) / 0.38));
          const h = Math.max(0.15, b.targetHeight * bu);
          b.mesh.scale.y = h;
          b.mesh.position.y = -13.3 + h * 0.5;
        }

        drawProfitChartCanvas(profitChartRig.texPair, state.timeSeconds, state.chart);
      }
    }

    root.userData.budgetCommentaryState = {
      timeSeconds: Number(state.timeSeconds.toFixed(3)),
      actId: state.actId,
      northBudget: state.north.budget,
      southBudget: state.south.budget,
      commentVisible: state.commentCard.alpha > 0.05,
      northSelected: state.commentCard.northSelected,
      chartProgress: Number(state.chart.progress.toFixed(3)),
      mode,
    };

    if (applyCamera && elementCtx?.camera) {
      elementCtx.camera.setPose(manifest.id, {
        position: { ...state.camera.position },
        target: { ...state.camera.target },
        fov: state.camera.fov,
      });
    }
  };

  const startPlayback = (restart) => {
    if (tracker.isDisposed()) return;
    if (restart || mode === 'idle' || mode === 'completed') cinematicTime = 0;
    mode = 'playing';
    worldStageGroup.visible = true;
    lastAppliedTime = -1;
    elementCtx?.setAnimationActive?.(true);
    ensureCameraControl();
    syncAudio(true, cinematicTime, elementCtx?.animation?.speed ?? 1);
    const state = evaluateBudgetCommentaryTimeline(cinematicTime);
    applyFrameState(state, defaultEnv, hasOwnedCamera);
    lastAppliedTime = cinematicTime;
  };

  const pausePlayback = () => {
    if (mode === 'idle') return;
    mode = 'paused';
    syncAudio(false, cinematicTime);
    releaseCameraControl();
    elementCtx?.setAnimationActive?.(false);
  };

  const stopAndCleanUp = () => {
    mode = 'idle';
    cinematicTime = 0;
    lastAppliedTime = -1;
    syncAudio(false, 0);
    if (narrationAudio) {
      try {
        narrationAudio.currentTime = 0;
      } catch {
        // Ignore
      }
    }
    worldStageGroup.visible = false;
    releaseCameraControl();
    elementCtx?.setAnimationActive?.(false);
  };

  const seekToTime = (seconds) => {
    if (tracker.isDisposed()) return;
    const clamped = Math.max(0, Math.min(DURATION_SECONDS, seconds));
    cinematicTime = clamped;
    mode = 'paused';
    syncAudio(false, clamped);
    if (narrationAudio) {
      try {
        narrationAudio.currentTime = Math.min(clamped, AUDIO_DURATION_SECONDS);
      } catch {
        // Ignore
      }
    }
    worldStageGroup.visible = true;
    elementCtx?.setAnimationActive?.(false);
    ensureCameraControl();
    const state = evaluateBudgetCommentaryTimeline(clamped);
    applyFrameState(state, defaultEnv, hasOwnedCamera);
    lastAppliedTime = clamped;
  };

  return {
    id: manifest.id,

    build(ctx) {
      elementCtx = ctx;
      syncStageInverseTransform(ctx);

      // Compact launch pedestal inside north-market (2.4m footprint)
      const plinthMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55, metalness: 0.5 })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: POLE_COLORS.northHex,
          emissive: POLE_COLORS.southHex,
          emissiveIntensity: 0.55,
          roughness: 0.25,
          metalness: 0.45,
        })
      );

      const pedestal = new THREE.Group();
      const base = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.0, 1.15, 0.16, 12)),
        plinthMat
      );
      base.position.y = 0.08;
      const ring = new THREE.Mesh(
        tracker.trackGeo(new THREE.TorusGeometry(0.75, 0.06, 8, 24)),
        beaconMat
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.18;
      const crystal = new THREE.Mesh(
        tracker.trackGeo(new THREE.OctahedronGeometry(0.28, 0)),
        beaconMat
      );
      crystal.position.y = 0.72;
      pedestal.add(base, ring, crystal);
      root.add(pedestal);

      // Build grounded world-space montage rigs
      const northY = ctx.getGroundHeight(NORTH_PLAZA.x, NORTH_PLAZA.z);
      const southY = ctx.getGroundHeight(SOUTH_PLAZA.x, SOUTH_PLAZA.z);
      const projectY = ctx.getGroundHeight(PROJECT_SITE.x, PROJECT_SITE.z);
      const chartY = ctx.getGroundHeight(CHART_SITE.x, CHART_SITE.z);

      northRig = buildPoleMonumentRig('north', NORTH_PLAZA, northY, tracker);
      southRig = buildPoleMonumentRig('south', SOUTH_PLAZA, southY, tracker);
      comparisonRibbon = buildComparisonRibbon(northY, southY, tracker);
      commentRig = buildFloatingCommentRig(tracker);
      transferOrbs = buildValueTransferOrbs(tracker);
      projectRig = buildConstructionProjectSite(PROJECT_SITE, projectY, tracker);
      profitChartRig = buildProfitChartRig(CHART_SITE, chartY, tracker);

      worldStageGroup.add(
        northRig.group,
        southRig.group,
        comparisonRibbon.mesh,
        commentRig.group,
        projectRig.group,
        profitChartRig.group
      );
      for (const orb of transferOrbs) {
        worldStageGroup.add(orb.mesh);
      }

      worldStageGroup.visible = false;
      root.add(worldStageGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    mount(ctx) {
      elementCtx = ctx;
      syncStageInverseTransform(ctx);
      mode = 'idle';
      cinematicTime = 0;
      lastAppliedTime = -1;
      worldStageGroup.visible = false;
      ctx.setAnimationActive?.(false);
    },

    update(deltaSeconds, elapsedSeconds, env) {
      if (tracker.isDisposed() || !elementCtx) return;

      if (beaconMat) {
        beaconMat.emissiveIntensity =
          (mode === 'playing' ? 1.15 : 0.45) * (0.8 + 0.2 * Math.sin(elapsedSeconds * 2.8)) +
          (env?.nightFactor ?? 0) * 0.4;
      }

      if (mode === 'idle') {
        if (worldStageGroup.visible) worldStageGroup.visible = false;
        return;
      }

      if (mode === 'playing') {
        const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
        const speed = elementCtx.animation?.speed ?? 1;
        cinematicTime += dt * speed;

        if (cinematicTime >= DURATION_SECONDS) {
          cinematicTime = DURATION_SECONDS;
          mode = 'completed';
          syncAudio(false, cinematicTime);
          const endFrame = evaluateBudgetCommentaryTimeline(cinematicTime);
          applyFrameState(endFrame, env, hasOwnedCamera);
          lastAppliedTime = cinematicTime;
          releaseCameraControl();
          elementCtx.setAnimationActive?.(false);
          return;
        }

        syncAudio(true, cinematicTime, speed);
        const frame = evaluateBudgetCommentaryTimeline(cinematicTime);
        applyFrameState(frame, env, hasOwnedCamera);
        lastAppliedTime = cinematicTime;
        return;
      }

      worldStageGroup.visible = true;
      if (lastAppliedTime !== cinematicTime) {
        const frame = evaluateBudgetCommentaryTimeline(cinematicTime);
        applyFrameState(frame, env, false);
        lastAppliedTime = cinematicTime;
      }
    },

    evaluateAt(timeSeconds, env) {
      if (tracker.isDisposed() || !elementCtx) return;
      const clamped = Math.max(0, Math.min(DURATION_SECONDS, timeSeconds));
      cinematicTime = clamped;
      worldStageGroup.visible = true;
      const frame = evaluateBudgetCommentaryTimeline(clamped);
      applyFrameState(frame, env || defaultEnv, true);
      lastAppliedTime = clamped;
    },

    onInteract(action) {
      if (tracker.isDisposed()) return;
      if (action === 'play' || action === 'resume') startPlayback(false);
      else if (action === 'pause') pausePlayback();
      else if (action === 'toggle') {
        if (mode === 'playing' && hasOwnedCamera) pausePlayback();
        else startPlayback(false);
      } else if (action === 'restart') startPlayback(true);
      else if (action === 'stop' || action === 'reset') stopAndCleanUp();
      else if (typeof action === 'string' && action.startsWith('seek:')) {
        const parsed = Number(action.slice(5));
        if (Number.isFinite(parsed)) seekToTime(parsed);
      }
    },

    getAnimationState() {
      return {
        hasAnimation: true,
        playing: mode === 'playing',
        policy: 'always-active',
        importance: 'critical',
        boundingRadius: 950,
      };
    },

    onDisable() {
      stopAndCleanUp();
    },

    dispose() {
      stopAndCleanUp();
      if (narrationAudio) {
        narrationAudio.pause();
        narrationAudio.removeAttribute('src');
        narrationAudio.load();
        narrationAudio = null;
      }
      northRig = null;
      southRig = null;
      comparisonRibbon = null;
      commentRig = null;
      transferOrbs.length = 0;
      projectRig = null;
      profitChartRig = null;
      beaconMat = null;
      elementCtx = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 28 };
    },
  };
}

const budgetCommentaryFilmDefinition = {
  id: 'budget-commentary-film-01',
  type: 'budget-commentary-film',
  name: 'North vs South Financial Story (23s)',
  label: 'المشهد المالي التفاعلي — الشمال والجنوب (23ث)',
  description:
    'Continuous 23s 3D financial montage synchronized with voiceover: North $150,000 kinetic reveal, cross-river South comparison, floating glass investor comment card triggering live +$25,000 budget boost, and city project construction with animated profit telemetry.',
  region: 'north',
  neighborhood: 'north-market',
  defaultVariant: 'financial-montage',
  variants: ['financial-montage'],
  defaultFootprint: { width: 2.4, depth: 2.4 },
  defaultColor: POLE_COLORS.slateDark,
  defaultAccentColor: POLE_COLORS.northHex,
  animation: {
    riseOnMount: false,
    ambientMotion: false,
    speed: 1,
    hasAnimation: true,
    visibilityPolicy: 'always-active',
    importance: 'critical',
    boundingRadius: 950,
    durationSeconds: DURATION_SECONDS,
  },
  interaction: {
    selectable: true,
    focusZoomDistance: 14,
    isCameraDirector: true,
    actions: [
      { id: 'toggle', label: 'تشغيل / إيقاف المشهد' },
      { id: 'restart', label: 'إعادة من البداية' },
      { id: 'stop', label: 'إيقاف وإخفاء' },
    ],
  },
  create: createBudgetCommentaryFilmElement,
};

export default budgetCommentaryFilmDefinition;
