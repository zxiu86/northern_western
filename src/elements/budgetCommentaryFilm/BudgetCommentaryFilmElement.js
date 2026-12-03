// src/elements/budgetCommentaryFilm/BudgetCommentaryFilmElement.js
import * as THREE from 'three';

const DURATION_SECONDS = 23.0;
const AUDIO_DURATION_SECONDS = 22.674;
const AUDIO_URL = '/assets/aistudio/_____________16a22e43.mp3';

// World-space architectural anchors (strictly clear of roads & bridges)
const NORTH_PLAZA = { x: -110, z: -220 };
const SOUTH_PLAZA = { x: 135, z: 265 };
const PROJECT_SITE = { x: -115, z: 225 };
const CHART_SITE_LANDSCAPE = { x: -70, z: 254 };
const CHART_SITE_PORTRAIT = { x: -150, z: 294 };

// Consistent pole color identity throughout all 4 acts (North = Royal Blue, South = Blood Red)
const POLE_COLORS = {
  northHex: '#2563eb',
  northBright: '#3b82f6',
  northDeep: '#1d4ed8',
  northGlow: '#60a5fa',
  southHex: '#dc2626',
  southBright: '#ef4444',
  southDeep: '#7f1d1d',
  southGlow: '#f87171',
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
const _arcElev = new THREE.Vector3(0, 38, 0);
const _orbPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _ribbonPt = new THREE.Vector3();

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

export function computePortraitFactor(aspect) {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9;
  return smoothstep(1.15, 0.72, safeAspect);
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
    return {
      canvas: null,
      ctx2d: null,
      backdropCanvas: null,
      backdropCtx2d: null,
      backdropKey: '',
      texture: fallback,
      lastKey: '',
    };
  }
  const ctx2d = canvas.getContext('2d');
  const backdropCanvas = create2DCanvas(width, height);
  const backdropCtx2d = backdropCanvas ? backdropCanvas.getContext('2d') : null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 16;
  tracker.trackTex(texture);
  return {
    canvas,
    ctx2d,
    backdropCanvas,
    backdropCtx2d,
    backdropKey: '',
    texture,
    lastKey: '',
  };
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

function createRoundedPanelShape(width, height, cornerRadius) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(cornerRadius, hw * 0.45, hh * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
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
 * Continuous spatial waypoints for Landscape (16:9) & Vertical Shorts (9:16).
 * Points with `t !== null` define showcase timing anchors (gentle slow-cruise holds
 * ONLY at the 4 required story beats); points with `t === null` are pure spatial curve
 * guides ensuring sweeping cross-river/skyline arcs with zero velocity bumps or stalls.
 */
const CAMERA_WAYPOINTS_LANDSCAPE = [
  // Act 1: 00:00 – 04:50 | Continuous aerial glide onto North Monument -> gentle showcase orbit
  { t: 0.0, pos: [-215, 110, -38], target: [-108, 14, -220], fov: 46 },
  { t: null, pos: [-148, 58, -104], target: [-108, 16, -220], fov: 44.5 },
  { t: 2.8, pos: [-112, 40, -128], target: [-108, 17, -220], fov: 43.5 },
  { t: 4.5, pos: [-78, 29, -146], target: [-108, 18, -220], fov: 42 },

  // Act 2: 04:50 – 08:80 | Uninterrupted East-bank cross-river sweep -> wide East-to-West South showcase arc
  { t: null, pos: [-14, 52, -32], target: [-28, 17, -64], fov: 45.5 },
  { t: null, pos: [70, 46, 52], target: [64, 17, 132], fov: 45 },
  { t: null, pos: [132, 39, 118], target: [118, 18, 232], fov: 44.5 },
  { t: 7.3, pos: [148, 34, 162], target: [135, 18, 265], fov: 44 },
  { t: 8.8, pos: [112, 32, 174], target: [135, 18, 265], fov: 43 },

  // Act 3: 08:80 – 14:60 | Fluid sweeping return arc (zero reversal) -> gentle drift framing North + Comment Card
  { t: null, pos: [48, 52, 126], target: [28, 19, 64], fov: 46 },
  { t: 11.7, pos: [-10, 48, 92], target: [-124, 21, -184], fov: 45 },
  { t: 14.6, pos: [-56, 45, 84], target: [-124, 22, -210], fov: 44 },

  // Act 4: 14:60 – 23:00 | Smooth wide turn south to Construction + Profit Chart -> continuous finale orbit
  { t: null, pos: [-124, 44, 134], target: [-112, 19, 18], fov: 45 },
  { t: 18.4, pos: [-170, 41, 272], target: [-94, 18, 236], fov: 45 },
  { t: 23.0, pos: [-180, 56, 322], target: [-64, 17, 150], fov: 48 },
];

const CAMERA_WAYPOINTS_PORTRAIT = [
  // Act 1: Hero low-angle vertical approach centering full North Monument in 9:16
  { t: 0.0, pos: [-194, 108, -28], target: [-105, 11, -220], fov: 60 },
  { t: null, pos: [-136, 52, -96], target: [-106, 12.5, -220], fov: 58.5 },
  { t: 2.8, pos: [-106, 38, -118], target: [-106, 13, -220], fov: 57.5 },
  { t: 4.5, pos: [-76, 27, -142], target: [-106, 14, -220], fov: 56 },

  // Act 2: Continuous East-bank cross-river sweep -> wide East-to-West South showcase arc
  { t: null, pos: [-12, 50, -24], target: [-22, 14, -56], fov: 61 },
  { t: null, pos: [68, 46, 52], target: [62, 14, 128], fov: 60.5 },
  { t: null, pos: [128, 39, 114], target: [116, 14, 228], fov: 60 },
  { t: 7.3, pos: [144, 34, 158], target: [134, 14, 265], fov: 60 },
  { t: 8.8, pos: [110, 31, 168], target: [134, 14, 265], fov: 59 },

  // Act 3: Sweeping twin-bank return arc (zero reversal) -> gentle drift framing North above 1.6:1 Comment Card
  { t: null, pos: [48, 54, 104], target: [68, 10, 126], fov: 62 },
  { t: null, pos: [-14, 52, -16], target: [-28, 3, -54], fov: 62 },
  { t: 11.7, pos: [-64, 36, -118], target: [-105, -2.0, -218], fov: 62 },
  { t: 14.5, pos: [-88, 33, -106], target: [-105, -1.0, -218], fov: 61 },

  // Act 4: Continuous curve south to stacked Construction Tower + Profit Chart Finale
  { t: null, pos: [-134, 44, 66], target: [-110, 5, -12], fov: 62 },
  { t: null, pos: [-156, 38, 198], target: [-114, 9, 178], fov: 62 },
  { t: 18.4, pos: [-164, 36, 308], target: [-116, 10.2, 228], fov: 62 },
  { t: 23.0, pos: [-174, 43, 350], target: [-112, 10.2, 206], fov: 64 },
];

function catmullCentripetalScalar(p0, p1, p2, p3, t0, t1, t2, t3, t) {
  const a1 = ((t1 - t) / (t1 - t0)) * p0 + ((t - t0) / (t1 - t0)) * p1;
  const a2 = ((t2 - t) / (t2 - t1)) * p1 + ((t - t1) / (t2 - t1)) * p2;
  const a3 = ((t3 - t) / (t3 - t2)) * p2 + ((t - t2) / (t3 - t2)) * p3;
  const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
  const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
  return ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
}

function evalOpenCentripetalVec3(points, segIdx, localT) {
  const n = points.length;
  const p1 = points[segIdx];
  const p2 = points[segIdx + 1];
  const p0 =
    segIdx > 0
      ? points[segIdx - 1]
      : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]];
  const p3 =
    segIdx + 2 < n
      ? points[segIdx + 2]
      : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]];

  const knot = (a, b) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    return Math.max(Math.sqrt(Math.max(d, 0.05)), 0.15);
  };
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const t = lerp(t1, t2, localT);

  return [
    catmullCentripetalScalar(p0[0], p1[0], p2[0], p3[0], t0, t1, t2, t3, t),
    catmullCentripetalScalar(p0[1], p1[1], p2[1], p3[1], t0, t1, t2, t3, t),
    catmullCentripetalScalar(p0[2], p1[2], p2[2], p3[2], t0, t1, t2, t3, t),
  ];
}

/**
 * Bakes a 100% smooth Centripetal Catmull-Rom spatial path + Fritsch-Carlson
 * monotone cubic Hermite time-to-arc-length curve L(t):
 * - C1 continuous camera velocity (no abrupt braking or acceleration jumps)
 * - Strictly monotonic arc-length progress (zero backwards loops or erratic stalls)
 * - Slows gently into an uninterrupted showcase glide ONLY at the 4 key story beats
 */
function buildBakedCameraTrack(waypoints) {
  const SUBDIVS = 48;
  const rawPos = waypoints.map((w) => w.pos);
  const rawTgt = waypoints.map((w) => w.target);

  const fineSamples = [];
  const cumLen = [0];
  const waypointSampleIndices = new Array(waypoints.length).fill(0);
  let totalLen = 0;

  for (let seg = 0; seg < waypoints.length - 1; seg++) {
    waypointSampleIndices[seg] = fineSamples.length;
    const wA = waypoints[seg];
    const wB = waypoints[seg + 1];
    const startStep = seg === 0 ? 0 : 1;
    for (let step = startStep; step <= SUBDIVS; step++) {
      const u = step / SUBDIVS;
      const pos = evalOpenCentripetalVec3(rawPos, seg, u);
      pos[1] = Math.max(8, pos[1]);
      const target = evalOpenCentripetalVec3(rawTgt, seg, u);
      const fov = lerp(wA.fov, wB.fov, u);

      if (fineSamples.length > 0) {
        const prevPos = fineSamples[fineSamples.length - 1].pos;
        const ds = Math.hypot(pos[0] - prevPos[0], pos[1] - prevPos[1], pos[2] - prevPos[2]);
        totalLen += ds;
        cumLen.push(totalLen);
      }
      fineSamples.push({ pos, target, fov });
    }
  }
  waypointSampleIndices[waypoints.length - 1] = fineSamples.length - 1;

  // Extract timed anchors (t_k, L_k) and compute Fritsch-Carlson monotone Hermite slopes
  const anchors = [];
  for (let i = 0; i < waypoints.length; i++) {
    if (typeof waypoints[i].t === 'number') {
      anchors.push({ t: waypoints[i].t, L: cumLen[waypointSampleIndices[i]] });
    }
  }

  const m = anchors.length;
  const h = new Array(m - 1);
  const delta = new Array(m - 1);
  for (let i = 0; i < m - 1; i++) {
    h[i] = Math.max(1e-4, anchors[i + 1].t - anchors[i].t);
    delta[i] = (anchors[i + 1].L - anchors[i].L) / h[i];
  }

  const slope = new Array(m).fill(0);
  slope[0] = delta[0] * 0.92;
  slope[m - 1] = delta[m - 2] * 0.72;
  for (let i = 1; i < m - 1; i++) {
    if (delta[i - 1] <= 0 || delta[i] <= 0) {
      slope[i] = 0;
    } else {
      // Weighted harmonic mean guarantees C1 monotonicity + smooth easing across showcase transitions
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      slope[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    }
  }

  const evalArcLengthAtTime = (t) => {
    if (t <= anchors[0].t) return anchors[0].L;
    if (t >= anchors[m - 1].t) return anchors[m - 1].L;
    let i = 0;
    for (let k = 0; k < m - 1; k++) {
      if (t >= anchors[k].t && t <= anchors[k + 1].t) {
        i = k;
        break;
      }
    }
    const dt = h[i];
    const s = (t - anchors[i].t) / dt;
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    return (
      h00 * anchors[i].L +
      h10 * dt * slope[i] +
      h01 * anchors[i + 1].L +
      h11 * dt * slope[i + 1]
    );
  };

  return (t) => {
    const targetL = Math.max(0, Math.min(totalLen, evalArcLengthAtTime(t)));
    // Binary search cumulative arc length LUT
    let lo = 0;
    let hi = cumLen.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cumLen[mid] <= targetL) lo = mid;
      else hi = mid;
    }
    const L0 = cumLen[lo];
    const L1 = cumLen[hi];
    const alpha = L1 > L0 + 1e-6 ? clamp01((targetL - L0) / (L1 - L0)) : 0;
    const a = fineSamples[lo];
    const b = fineSamples[hi];
    return {
      position: {
        x: lerp(a.pos[0], b.pos[0], alpha),
        y: lerp(a.pos[1], b.pos[1], alpha),
        z: lerp(a.pos[2], b.pos[2], alpha),
      },
      target: {
        x: lerp(a.target[0], b.target[0], alpha),
        y: lerp(a.target[1], b.target[1], alpha),
        z: lerp(a.target[2], b.target[2], alpha),
      },
      fov: lerp(a.fov, b.fov, alpha),
    };
  };
}

const sampleLandscapeCamera = buildBakedCameraTrack(CAMERA_WAYPOINTS_LANDSCAPE);
const samplePortraitCamera = buildBakedCameraTrack(CAMERA_WAYPOINTS_PORTRAIT);

function sampleContinuousCamera(t, portraitFactor) {
  const land = sampleLandscapeCamera(t);
  if (portraitFactor <= 0.001) return land;
  const port = samplePortraitCamera(t);
  if (portraitFactor >= 0.999) return port;
  return {
    position: {
      x: lerp(land.position.x, port.position.x, portraitFactor),
      y: lerp(land.position.y, port.position.y, portraitFactor),
      z: lerp(land.position.z, port.position.z, portraitFactor),
    },
    target: {
      x: lerp(land.target.x, port.target.x, portraitFactor),
      y: lerp(land.target.y, port.target.y, portraitFactor),
      z: lerp(land.target.z, port.target.z, portraitFactor),
    },
    fov: lerp(land.fov, port.fov, portraitFactor),
  };
}

/**
 * Pure deterministic evaluator for all 4 acts across [0, 23s].
 * Safe for out-of-order multi-worker GOP video rendering, vertical 9:16 Shorts, and unit tests.
 */
export function evaluateBudgetCommentaryTimeline(timeSeconds, aspect = 16 / 9) {
  const t = Math.max(0, Math.min(DURATION_SECONDS, Number.isFinite(timeSeconds) ? timeSeconds : 0));
  const portraitFactor = computePortraitFactor(aspect);

  let actId = 'north-opening';
  if (t >= 16.0) actId = 'projects-profits';
  else if (t >= 9.0) actId = 'investor-comments';
  else if (t >= 5.0) actId = 'south-comparison';

  const camera = sampleContinuousCamera(t, portraitFactor);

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

  // Cursor glides cleanly onto the NORTH option card & clicks at t=12.15s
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
    aspect: Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9,
    portraitFactor,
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
  const targetMilestone =
    config.budget <= 120
      ? 0
      : Math.abs(config.budget - 150000) < 250
        ? 150000
        : Math.abs(config.budget - 175000) < 250
          ? 175000
          : Math.round(config.budget / 2500) * 2500;
  const key = `${config.poleId}|${targetMilestone}|${config.deltaVisible ? 1 : 0}`;
  if (pair.lastKey === key) return;
  pair.lastKey = key;

  const ctx = pair.ctx2d;
  const W = pair.canvas.width;
  const H = pair.canvas.height;
  const isNorth = config.poleId === 'north';
  const primary = isNorth ? POLE_COLORS.northBright : POLE_COLORS.southBright;
  const deep = isNorth ? POLE_COLORS.northDeep : POLE_COLORS.southDeep;
  const glow = isNorth ? POLE_COLORS.northGlow : POLE_COLORS.southGlow;

  if (pair.backdropCtx2d && pair.backdropKey !== config.poleId) {
    pair.backdropKey = config.poleId;
    const bctx = pair.backdropCtx2d;
    bctx.clearRect(0, 0, W, H);

    const grad = bctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, isNorth ? '#071b44' : '#3d060b');
    grad.addColorStop(0.5, isNorth ? '#051029' : '#1b0407');
    grad.addColorStop(1, isNorth ? '#030816' : '#090204');
    roundRectPath(bctx, 32, 32, W - 64, H - 64, 78);
    bctx.fillStyle = grad;
    bctx.fill();

    const sheen = bctx.createRadialGradient(W * 0.5, 260, 60, W * 0.5, 260, W * 0.58);
    sheen.addColorStop(0, isNorth ? 'rgba(37, 99, 235, 0.36)' : 'rgba(220, 38, 38, 0.38)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
    roundRectPath(bctx, 32, 32, W - 64, H - 64, 78);
    bctx.fillStyle = sheen;
    bctx.fill();

    bctx.save();
    roundRectPath(bctx, 38, 38, W - 76, H - 76, 72);
    bctx.clip();
    bctx.strokeStyle = isNorth ? 'rgba(96, 165, 250, 0.09)' : 'rgba(248, 113, 113, 0.09)';
    bctx.lineWidth = 2.5;
    for (let gx = 180; gx < W; gx += 180) {
      bctx.beginPath();
      bctx.moveTo(gx, 38);
      bctx.lineTo(gx, H - 38);
      bctx.stroke();
    }
    for (let gy = 180; gy < H; gy += 180) {
      bctx.beginPath();
      bctx.moveTo(38, gy);
      bctx.lineTo(W - 38, gy);
      bctx.stroke();
    }
    bctx.restore();

    bctx.lineWidth = 14;
    bctx.strokeStyle = primary;
    roundRectPath(bctx, 44, 44, W - 88, H - 88, 70);
    bctx.stroke();

    bctx.lineWidth = 4;
    bctx.strokeStyle = isNorth ? 'rgba(147, 197, 253, 0.34)' : 'rgba(252, 165, 165, 0.34)';
    roundRectPath(bctx, 78, 78, W - 156, H - 156, 54);
    bctx.stroke();

    // Top luminous crown telemetry bar (layered glow stroke instead of costly CPU shadowBlur)
    bctx.fillStyle = isNorth ? 'rgba(59, 130, 246, 0.28)' : 'rgba(239, 68, 68, 0.28)';
    roundRectPath(bctx, 206, 102, W - 412, 38, 19);
    bctx.fill();
    bctx.fillStyle = primary;
    roundRectPath(bctx, 220, 112, W - 440, 18, 9);
    bctx.fill();

    // Pure Arabic classification badge pill
    roundRectPath(bctx, W * 0.5 - 480, 182, 960, 102, 51);
    bctx.fillStyle = isNorth ? 'rgba(37, 99, 235, 0.28)' : 'rgba(185, 28, 28, 0.34)';
    bctx.fill();
    bctx.lineWidth = 4;
    bctx.strokeStyle = glow;
    bctx.stroke();

    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.font = 'bold 60px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillStyle = glow;
    bctx.fillText(
      isNorth ? 'احتياطي رأس المال · القطاع الشمالي' : 'احتياطي رأس المال · القطاع الجنوبي',
      W * 0.5,
      234
    );

    // Monumental Pure Arabic Title with soft alpha halo (no CPU shadowBlur)
    bctx.font = 'bold 232px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.lineWidth = 22;
    bctx.strokeStyle = isNorth ? 'rgba(59, 130, 246, 0.24)' : 'rgba(239, 68, 68, 0.24)';
    bctx.strokeText(isNorth ? 'القطب الشمالي' : 'القطب الجنوبي', W * 0.5, 510);
    bctx.fillStyle = '#ffffff';
    bctx.fillText(isNorth ? 'القطب الشمالي' : 'القطب الجنوبي', W * 0.5, 510);

    // Recessed metallic treasury numeric well
    roundRectPath(bctx, 220, 725, W - 440, 365, 52);
    const wellGrad = bctx.createLinearGradient(0, 725, 0, 1090);
    wellGrad.addColorStop(0, isNorth ? 'rgba(2, 8, 28, 0.94)' : 'rgba(22, 3, 7, 0.94)');
    wellGrad.addColorStop(1, isNorth ? 'rgba(15, 32, 68, 0.88)' : 'rgba(54, 8, 14, 0.88)');
    bctx.fillStyle = wellGrad;
    bctx.fill();
    bctx.lineWidth = 6;
    bctx.strokeStyle = deep;
    bctx.stroke();
  }

  ctx.clearRect(0, 0, W, H);
  if (pair.backdropCanvas) {
    ctx.drawImage(pair.backdropCanvas, 0, 0);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 258px "Consolas", "Courier New", monospace';
  ctx.lineWidth = 20;
  ctx.strokeStyle = isNorth ? 'rgba(59, 130, 246, 0.22)' : 'rgba(239, 68, 68, 0.22)';
  const formatted = formatUsd(targetMilestone);
  ctx.strokeText(formatted, W * 0.5, 916);
  ctx.fillStyle = glow;
  ctx.fillText(formatted, W * 0.5, 916);

  if (config.deltaVisible) {
    roundRectPath(ctx, W * 0.5 - 660, 1148, 1320, 136, 68);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = POLE_COLORS.profitGlow;
    ctx.stroke();
    ctx.font = 'bold 68px Tahoma, "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = POLE_COLORS.profitGlow;
    ctx.fillText('دعم مباشر من المستثمرين: 25,000$+', W * 0.5, 1218);
  } else {
    ctx.font = 'bold 72px Tahoma, "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = isNorth ? '#dbeafe' : '#fee2e2';
    ctx.fillText('الخزينة المالية الرئيسية للقطب', W * 0.5, 1216);
  }

  pair.texture.needsUpdate = true;
}

function drawInvestorCommentCanvas(pair, state) {
  if (!pair.ctx2d) return;
  const hoverBucket = state.cursorGlide > 0.66 ? 1 : 0;
  const key = `${state.northSelected ? 1 : 0}|${hoverBucket}`;
  if (pair.lastKey === key) return;
  pair.lastKey = key;

  const ctx = pair.ctx2d;
  const W = pair.canvas.width;
  const H = pair.canvas.height;

  const btnY = 930;
  const btnH = 520;
  const btnGap = 76;
  const btnW = (W - 224 - btnGap) * 0.5;
  const northX = 112;
  const southX = northX + btnW + btnGap;

  if (pair.backdropCtx2d && pair.backdropKey !== 'static-v1') {
    pair.backdropKey = 'static-v1';
    const bctx = pair.backdropCtx2d;
    bctx.clearRect(0, 0, W, H);

    const bg = bctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#051029');
    bg.addColorStop(0.5, '#091b3f');
    bg.addColorStop(1, '#040c1f');
    roundRectPath(bctx, 32, 32, W - 64, H - 64, 86);
    bctx.fillStyle = bg;
    bctx.fill();

    const topGlow = bctx.createLinearGradient(0, 32, 0, 380);
    topGlow.addColorStop(0, 'rgba(59, 130, 246, 0.28)');
    topGlow.addColorStop(1, 'rgba(59, 130, 246, 0)');
    roundRectPath(bctx, 32, 32, W - 64, H - 64, 86);
    bctx.fillStyle = topGlow;
    bctx.fill();

    bctx.lineWidth = 3;
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    roundRectPath(bctx, 74, 74, W - 148, H - 148, 60);
    bctx.stroke();

    // Investor avatar (soft radial halo instead of costly shadowBlur)
    bctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
    bctx.beginPath();
    bctx.arc(W - 216, 196, 114, 0, Math.PI * 2);
    bctx.fill();
    bctx.fillStyle = POLE_COLORS.northHex;
    bctx.beginPath();
    bctx.arc(W - 216, 196, 86, 0, Math.PI * 2);
    bctx.fill();

    bctx.lineWidth = 7;
    bctx.strokeStyle = '#dbeafe';
    bctx.beginPath();
    bctx.arc(W - 216, 196, 96, 0, Math.PI * 2);
    bctx.stroke();

    bctx.textBaseline = 'middle';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 82px Tahoma, Arial, sans-serif';
    bctx.textAlign = 'center';
    bctx.fillText('م', W - 216, 200);

    bctx.textAlign = 'right';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 82px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillText('تعليق مستثمر مباشر', W - 348, 166);
    bctx.fillStyle = POLE_COLORS.northGlow;
    bctx.font = 'bold 54px Tahoma, Arial, sans-serif';
    bctx.fillText('تصويت الجمهور لتمويل المشاريع', W - 348, 246);

    roundRectPath(bctx, 112, 344, W - 224, 520, 52);
    bctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    bctx.fill();
    bctx.lineWidth = 4;
    bctx.strokeStyle = 'rgba(147, 197, 253, 0.34)';
    bctx.stroke();

    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 116px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillText('ندعم القطب الشمالي', W * 0.5, 488);
    bctx.fillText('لبناء مشروع جديد', W * 0.5, 632);

    roundRectPath(bctx, W * 0.5 - 620, 720, 1240, 114, 57);
    bctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
    bctx.fill();
    bctx.lineWidth = 3;
    bctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    bctx.stroke();

    bctx.textAlign = 'right';
    bctx.fillStyle = POLE_COLORS.profitGlow;
    bctx.font = 'bold 68px Tahoma, Arial, sans-serif';
    bctx.fillText('تعزيز فوري للميزانية', W * 0.5 + 540, 778);
    bctx.textAlign = 'left';
    bctx.font = '900 72px "Consolas", monospace';
    bctx.fillText('+$25,000', W * 0.5 - 540, 780);

    // Static South Choice Button (Blood Red)
    const southBtnGrad = bctx.createLinearGradient(0, btnY, 0, btnY + btnH);
    southBtnGrad.addColorStop(0, 'rgba(127, 29, 29, 0.88)');
    southBtnGrad.addColorStop(1, 'rgba(42, 6, 10, 0.96)');
    roundRectPath(bctx, southX, btnY, btnW, btnH, 54);
    bctx.fillStyle = southBtnGrad;
    bctx.fill();
    bctx.lineWidth = 7;
    bctx.strokeStyle = POLE_COLORS.southHex;
    bctx.stroke();

    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 104px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillText('القطب الجنوبي', southX + btnW * 0.5, btnY + 150);
    bctx.fillStyle = POLE_COLORS.southGlow;
    bctx.font = '900 94px "Consolas", monospace';
    bctx.fillText('$150,000', southX + btnW * 0.5, btnY + 306);
    bctx.fillStyle = '#fecaca';
    bctx.font = 'bold 54px Tahoma, Arial, sans-serif';
    bctx.fillText('الرصيد الحالي', southX + btnW * 0.5, btnY + 422);
  }

  ctx.clearRect(0, 0, W, H);
  if (pair.backdropCanvas) {
    ctx.drawImage(pair.backdropCanvas, 0, 0);
  }

  // Dynamic outer border highlight
  ctx.lineWidth = 14;
  ctx.strokeStyle = state.northSelected ? POLE_COLORS.northBright : 'rgba(96, 165, 250, 0.82)';
  roundRectPath(ctx, 40, 40, W - 80, H - 80, 82);
  ctx.stroke();

  // Dynamic header status badge
  roundRectPath(ctx, 118, 132, 420, 108, 54);
  ctx.fillStyle = state.northSelected ? 'rgba(16, 185, 129, 0.26)' : 'rgba(37, 99, 235, 0.28)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = state.northSelected ? POLE_COLORS.profitGlow : POLE_COLORS.northGlow;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = state.northSelected ? POLE_COLORS.profitGlow : '#dbeafe';
  ctx.font = 'bold 54px Tahoma, "Segoe UI", Arial, sans-serif';
  ctx.fillText(state.northSelected ? 'تم الاعتماد' : 'تصويت نشط', 328, 188);

  // Dynamic North Choice Button (Royal Blue)
  const hoverNorth = hoverBucket === 1;
  if (state.northSelected || hoverNorth) {
    ctx.lineWidth = state.northSelected ? 28 : 18;
    ctx.strokeStyle = state.northSelected ? 'rgba(59, 130, 246, 0.34)' : 'rgba(59, 130, 246, 0.22)';
    roundRectPath(ctx, northX, btnY, btnW, btnH, 54);
    ctx.stroke();
  }
  const northBtnGrad = ctx.createLinearGradient(0, btnY, 0, btnY + btnH);
  northBtnGrad.addColorStop(
    0,
    state.northSelected
      ? 'rgba(37, 99, 235, 0.58)'
      : hoverNorth
        ? 'rgba(37, 99, 235, 0.38)'
        : 'rgba(14, 42, 98, 0.94)'
  );
  northBtnGrad.addColorStop(1, 'rgba(6, 20, 56, 0.96)');
  roundRectPath(ctx, northX, btnY, btnW, btnH, 54);
  ctx.fillStyle = northBtnGrad;
  ctx.fill();
  ctx.lineWidth = state.northSelected ? 14 : 7;
  ctx.strokeStyle = POLE_COLORS.northBright;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 104px Tahoma, "Segoe UI", Arial, sans-serif';
  ctx.fillText('القطب الشمالي', northX + btnW * 0.5, btnY + 150);
  ctx.fillStyle = POLE_COLORS.northGlow;
  ctx.font = '900 94px "Consolas", monospace';
  ctx.fillText(
    state.northSelected ? '$175,000' : '$150,000',
    northX + btnW * 0.5,
    btnY + 306
  );
  if (state.northSelected) {
    ctx.fillStyle = POLE_COLORS.profitGlow;
    ctx.font = 'bold 54px Tahoma, Arial, sans-serif';
    ctx.fillText('تمت إضافة دعم المستثمر', northX + btnW * 0.5, btnY + 422);
  } else {
    ctx.fillStyle = '#bfdbfe';
    ctx.font = 'bold 54px Tahoma, Arial, sans-serif';
    ctx.fillText('الرصيد الحالي', northX + btnW * 0.5, btnY + 422);
  }

  pair.texture.needsUpdate = true;
}

function drawProfitChartCanvas(pair, _t, chartState) {
  if (!pair.ctx2d) return;
  const stepBucket = Math.round(chartState.progress * 24);
  const riskBucket = Math.round(chartState.riskHighlight * 6);
  const outroBucket = chartState.outroHighlight > 0.35 ? 1 : 0;
  const key = `${stepBucket}|${riskBucket}|${outroBucket}`;
  if (pair.lastKey === key) return;
  pair.lastKey = key;

  const ctx = pair.ctx2d;
  const W = pair.canvas.width;
  const H = pair.canvas.height;
  const gx = 190;
  const gy = 280;
  const gw = W - 310;
  const gh = 640;

  if (pair.backdropCtx2d && pair.backdropKey !== 'static-v1') {
    pair.backdropKey = 'static-v1';
    const bctx = pair.backdropCtx2d;
    bctx.clearRect(0, 0, W, H);

    const bg = bctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#061124');
    bg.addColorStop(1, '#091834');
    roundRectPath(bctx, 30, 30, W - 60, H - 60, 68);
    bctx.fillStyle = bg;
    bctx.fill();

    bctx.lineWidth = 12;
    bctx.strokeStyle = POLE_COLORS.profitHex;
    roundRectPath(bctx, 36, 36, W - 72, H - 72, 64);
    bctx.stroke();

    bctx.textAlign = 'right';
    bctx.textBaseline = 'middle';
    bctx.fillStyle = POLE_COLORS.profitGlow;
    bctx.font = 'bold 74px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillText('تأثير المشاريع على الأرباح والخسائر', W - 112, 122);
    bctx.fillStyle = '#94a3b8';
    bctx.font = 'bold 50px Tahoma, Arial, sans-serif';
    bctx.fillText('مؤشر النمو المالي — بث مباشر', W - 112, 200);

    bctx.textAlign = 'left';
    bctx.fillStyle = POLE_COLORS.profitGlow;
    bctx.font = 'bold 46px Tahoma, Arial, sans-serif';
    bctx.fillText('عائد الجولة الاستثمارية', 112, 202);

    bctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    bctx.lineWidth = 3.5;
    const yLabels = ['$80K', '$60K', '$40K', '$20K', '$0'];
    bctx.textAlign = 'right';
    bctx.font = 'bold 42px "Consolas", monospace';
    for (let i = 0; i <= 4; i++) {
      const y = gy + (gh * i) / 4;
      bctx.beginPath();
      bctx.moveTo(gx, y);
      bctx.lineTo(gx + gw, y);
      bctx.stroke();
      bctx.fillStyle = '#94a3b8';
      bctx.fillText(yLabels[i], gx - 28, y);
    }
    for (let i = 1; i < 4; i++) {
      const x = gx + (gw * i) / 4;
      bctx.beginPath();
      bctx.moveTo(x, gy);
      bctx.lineTo(x, gy + gh);
      bctx.stroke();
    }

    bctx.textAlign = 'left';
    bctx.font = 'bold 58px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillStyle = POLE_COLORS.profitGlow;
    bctx.fillText('▲ أرباح متصاعدة', gx + 36, gy + 72);
    bctx.fillStyle = POLE_COLORS.southGlow;
    bctx.fillText('▼ خسائر المخاطرة العالية', gx + 36, gy + gh - 58);

    bctx.fillStyle = 'rgba(255,255,255,0.16)';
    bctx.fillRect(112, 964, W - 224, 5);

    const boxW = (W - 294) * 0.5;
    roundRectPath(bctx, 112, 1006, boxW, 270, 42);
    bctx.fillStyle = 'rgba(37, 99, 235, 0.24)';
    bctx.fill();
    bctx.lineWidth = 7;
    bctx.strokeStyle = POLE_COLORS.northBright;
    bctx.stroke();
    bctx.textAlign = 'center';
    bctx.fillStyle = POLE_COLORS.northGlow;
    bctx.font = 'bold 68px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillText('القطب الشمالي', 112 + boxW * 0.5, 1094);
    bctx.fillStyle = '#ffffff';
    bctx.font = '900 100px "Consolas", monospace';
    bctx.fillText('$175,000', 112 + boxW * 0.5, 1208);

    const sx = 112 + boxW + 70;
    roundRectPath(bctx, sx, 1006, boxW, 270, 42);
    bctx.fillStyle = 'rgba(185, 28, 28, 0.28)';
    bctx.fill();
    bctx.lineWidth = 7;
    bctx.strokeStyle = POLE_COLORS.southBright;
    bctx.stroke();
    bctx.fillStyle = POLE_COLORS.southGlow;
    bctx.font = 'bold 68px Tahoma, "Segoe UI", Arial, sans-serif';
    bctx.fillText('القطب الجنوبي', sx + boxW * 0.5, 1094);
    bctx.fillStyle = '#ffffff';
    bctx.font = '900 100px "Consolas", monospace';
    bctx.fillText('$150,000', sx + boxW * 0.5, 1208);
  }

  ctx.clearRect(0, 0, W, H);
  if (pair.backdropCanvas) {
    ctx.drawImage(pair.backdropCanvas, 0, 0);
  }

  const profitAmount = Math.round(18000 + chartState.progress * 64000);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 84px "Consolas", monospace';
  ctx.fillText('+' + formatUsd(profitAmount), 112, 128);

  const riskAlpha = 0.56 + chartState.riskHighlight * 0.42;
  const riskEnd = Math.min(1, chartState.progress * 1.15);
  if (riskEnd > 0.02) {
    ctx.save();
    ctx.strokeStyle = `rgba(239, 68, 68, ${riskAlpha})`;
    ctx.lineWidth = 10 + chartState.riskHighlight * 6;
    ctx.setLineDash([34, 24]);
    ctx.beginPath();
    const steps = 28;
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

  const profEnd = chartState.progress;
  if (profEnd > 0.02) {
    ctx.save();
    ctx.beginPath();
    const steps = 40;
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
    // Soft outer glow stroke (zero CPU shadowBlur stall)
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.3)';
    ctx.lineWidth = 34;
    ctx.stroke();
    ctx.strokeStyle = POLE_COLORS.profitGlow;
    ctx.lineWidth = 16;
    ctx.stroke();

    ctx.lineTo(lastX, gy + gh);
    ctx.lineTo(gx, gy + gh);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, gy, 0, gy + gh);
    areaGrad.addColorStop(0, 'rgba(16, 185, 129, 0.44)');
    areaGrad.addColorStop(1, 'rgba(16, 185, 129, 0.02)');
    ctx.fillStyle = areaGrad;
    ctx.fill();

    ctx.fillStyle = 'rgba(52, 211, 153, 0.48)';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (chartState.outroHighlight > 0.35) {
    roundRectPath(ctx, W * 0.5 - 760, 1344, 1520, 128, 64);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.58)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 68px Tahoma, Arial, sans-serif';
    ctx.fillText('شنو نبني بهالفلوس؟ · وقطبك شنو يحتاج؟', W * 0.5, 1410);
  }

  pair.texture.needsUpdate = true;
}

function buildPoleMonumentRig(poleId, groundPos, groundY, tracker) {
  const isNorth = poleId === 'north';
  const primaryColor = isNorth ? POLE_COLORS.northBright : POLE_COLORS.southBright;
  const deepColor = isNorth ? POLE_COLORS.northDeep : POLE_COLORS.southDeep;
  const glowColor = isNorth ? POLE_COLORS.northGlow : POLE_COLORS.southGlow;

  const group = new THREE.Group();
  group.name = `${poleId}-budget-monument`;
  group.position.set(groundPos.x, groundY, groundPos.z);

  const basaltMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: isNorth ? '#0d1930' : '#240b10',
      roughness: 0.42,
      metalness: 0.58,
    })
  );
  const chromeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.18, metalness: 0.94 })
  );
  const trimMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: isNorth ? '#1e2f4f' : '#3d151b',
      roughness: 0.32,
      metalness: 0.82,
    })
  );
  const ringMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryColor,
      emissive: primaryColor,
      emissiveIntensity: 1.5,
      roughness: 0.18,
      metalness: 0.65,
    })
  );
  const pillarCoreMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: primaryColor,
      emissive: primaryColor,
      emissiveIntensity: 1.25,
      roughness: 0.18,
      metalness: 0.35,
    })
  );
  const glassSleeveMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: isNorth ? '#93c5fd' : '#fca5a5',
      emissive: primaryColor,
      emissiveIntensity: 0.18,
      roughness: 0.1,
      metalness: 0.45,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    })
  );

  // 1. Sculpted Stepped Lathe Architectural Podium + Dual Glow Rings
  const lathePts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(16.6, 0),
    new THREE.Vector2(16.0, 0.58),
    new THREE.Vector2(14.8, 0.58),
    new THREE.Vector2(14.2, 1.2),
    new THREE.Vector2(12.7, 1.2),
    new THREE.Vector2(12.3, 1.8),
    new THREE.Vector2(0, 1.8),
  ];
  const podiumMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.LatheGeometry(lathePts, 36)),
    basaltMat
  );
  group.add(podiumMesh);

  // Outer brushed chrome skirt + inner dual luminous podium rings
  const stepCollar = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(14.5, 0.22, 12, 48)),
    chromeMat
  );
  stepCollar.rotation.x = Math.PI / 2;
  stepCollar.position.y = 0.64;
  group.add(stepCollar);

  const glowRingOuter = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(13.8, 0.24, 14, 48)),
    ringMat
  );
  glowRingOuter.rotation.x = Math.PI / 2;
  glowRingOuter.position.y = 1.24;
  const glowRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(12.4, 0.34, 14, 48)),
    ringMat
  );
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 1.82;
  group.add(glowRingOuter, glowRing);

  // 4 chamfered corner architectural uplight totems + diamond finials
  const pylonGeo = tracker.trackGeo(new THREE.BoxGeometry(0.68, 2.5, 0.68));
  const capGeo = tracker.trackGeo(new THREE.OctahedronGeometry(0.46, 0));
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const px = Math.cos(ang) * 14.0;
    const pz = Math.sin(ang) * 14.0;
    const pylon = new THREE.Mesh(pylonGeo, trimMat);
    pylon.position.set(px, 1.8, pz);
    pylon.rotation.y = ang;
    const tip = new THREE.Mesh(capGeo, ringMat);
    tip.position.set(px, 3.35, pz);
    group.add(pylon, tip);
  }

  // Shockwave pulse ring for investor boost impact
  const pulseMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: glowColor,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const pulseRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.RingGeometry(14.0, 17.6, 48)),
    pulseMat
  );
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 1.9;
  group.add(pulseRing);

  // Rising architectural monument superstructure
  const risingGroup = new THREE.Group();
  group.add(risingGroup);

  // 2. Sculpted Chamfered Buttress Wing-Fins flanking the display
  const finShape = new THREE.Shape();
  finShape.moveTo(-1.45, 0);
  finShape.lineTo(1.45, 0);
  finShape.lineTo(0.95, 22.4);
  finShape.lineTo(-0.95, 22.4);
  finShape.closePath();
  const finGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(finShape, {
      depth: 1.9,
      bevelEnabled: true,
      bevelThickness: 0.18,
      bevelSize: 0.16,
      bevelSegments: 2,
    })
  );
  finGeo.center();

  const leftStrut = new THREE.Mesh(finGeo, trimMat);
  leftStrut.position.set(-12.5, 12.6, 0);
  const rightStrut = new THREE.Mesh(finGeo, trimMat);
  rightStrut.position.set(12.5, 12.6, 0);
  risingGroup.add(leftStrut, rightStrut);

  // Dual vertical glowing LED spine bars on outer buttresses
  const ledStripGeo = tracker.trackGeo(new THREE.BoxGeometry(0.28, 20.6, 2.38));
  const leftLed = new THREE.Mesh(ledStripGeo, ringMat);
  leftLed.position.set(-12.5, 12.6, 0);
  const rightLed = new THREE.Mesh(ledStripGeo, ringMat);
  rightLed.position.set(12.5, 12.6, 0);
  risingGroup.add(leftLed, rightLed);

  // Layered Crown Pediment Lintel + Central Illuminated Spire Beacon
  const crownBeam = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(27.8, 1.15, 2.35)),
    basaltMat
  );
  crownBeam.position.set(0, 23.8, 0);
  const crownTrim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(28.2, 0.3, 2.55)),
    chromeMat
  );
  crownTrim.position.set(0, 24.48, 0);
  const crownPedestal = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.8, 2.5, 0.9, 16)),
    chromeMat
  );
  crownPedestal.position.set(0, 25.05, 0);
  const crownSpire = new THREE.Mesh(
    tracker.trackGeo(new THREE.ConeGeometry(0.72, 3.6, 12)),
    ringMat
  );
  crownSpire.position.set(0, 27.2, 0);
  const crownHalo = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(2.2, 0.14, 10, 32)),
    ringMat
  );
  crownHalo.rotation.x = Math.PI / 2;
  crownHalo.position.set(0, 25.8, 0);
  risingGroup.add(crownBeam, crownTrim, crownPedestal, crownSpire, crownHalo);

  // 3. Beveled Architectural Display Housing + QHD 2560x1440 Dual Displays
  const bezelShape = createRoundedPanelShape(23.8, 13.9, 1.25);
  const bezelGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(bezelShape, {
      depth: 0.78,
      bevelEnabled: true,
      bevelThickness: 0.22,
      bevelSize: 0.2,
      bevelSegments: 3,
    })
  );
  bezelGeo.center();
  const bezelMesh = new THREE.Mesh(bezelGeo, basaltMat);
  bezelMesh.position.set(0, 15.0, 0);
  risingGroup.add(bezelMesh);

  const texPair = createCanvasTexturePair(2560, 1440, tracker);
  const panelMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: texPair.texture,
      transparent: true,
      opacity: 1,
      side: THREE.FrontSide,
      toneMapped: false,
    })
  );
  const panelGeo = tracker.trackGeo(new THREE.PlaneGeometry(22.2, 12.48));
  const frontPanel = new THREE.Mesh(panelGeo, panelMat);
  frontPanel.position.set(0, 15.0, 0.66);
  const backPanel = new THREE.Mesh(panelGeo, panelMat);
  backPanel.position.set(0, 15.0, -0.66);
  backPanel.rotation.y = Math.PI;
  risingGroup.add(frontPanel, backPanel);

  // 4. Calibrated Multi-Tier Financial Value Column + Glass Cage + Rotating Finial
  const columnMount = new THREE.Group();
  columnMount.position.set(16.6, 1.8, 0);
  risingGroup.add(columnMount);

  const columnBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(2.7, 3.25, 0.8, 24)),
    chromeMat
  );
  columnBase.position.y = 0.4;
  const columnRimGlow = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(2.8, 0.16, 10, 32)),
    ringMat
  );
  columnRimGlow.rotation.x = Math.PI / 2;
  columnRimGlow.position.y = 0.82;
  columnMount.add(columnBase, columnRimGlow);

  const cageSleeve = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(2.42, 2.42, 23.0, 24, 1, true)),
    glassSleeveMat
  );
  cageSleeve.position.y = 11.9;
  columnMount.add(cageSleeve);

  // 5 Chrome milestone rings + 3 vertical containment ribs
  const tierRingGeo = tracker.trackGeo(new THREE.TorusGeometry(2.52, 0.13, 10, 32));
  for (let i = 1; i <= 5; i++) {
    const tr = new THREE.Mesh(tierRingGeo, chromeMat);
    tr.rotation.x = Math.PI / 2;
    tr.position.y = i * 4.4;
    columnMount.add(tr);
  }
  const ribGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 22.8, 8));
  for (let r = 0; r < 3; r++) {
    const ang = (r * Math.PI * 2) / 3;
    const rib = new THREE.Mesh(ribGeo, chromeMat);
    rib.position.set(Math.cos(ang) * 2.55, 11.9, Math.sin(ang) * 2.55);
    columnMount.add(rib);
  }

  // Rising glowing core cylinder (origin at bottom for clean Y-scale!)
  const barCoreGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.74, 1.92, 14.0, 24));
  barCoreGeo.translate(0, 7.0, 0);
  const budgetBar = new THREE.Mesh(barCoreGeo, pillarCoreMat);
  budgetBar.position.y = 0.8;
  columnMount.add(budgetBar);

  // Floating metallic crown + orbital halo riding atop the financial column
  const barFinial = new THREE.Group();
  const finialPlate = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(2.25, 1.95, 0.58, 24)),
    chromeMat
  );
  const finialOrbital = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(2.85, 0.16, 10, 32)),
    ringMat
  );
  finialOrbital.rotation.x = Math.PI * 0.38;
  finialOrbital.position.y = 1.3;
  const finialGem = new THREE.Mesh(
    tracker.trackGeo(new THREE.OctahedronGeometry(1.02, 0)),
    pillarCoreMat
  );
  finialGem.position.y = 1.3;
  barFinial.add(finialPlate, finialOrbital, finialGem);
  columnMount.add(barFinial);

  // Orient North facing south-southwest toward Act 1/3/4 cameras; South facing north-northwest toward Act 2 camera
  group.rotation.y = isNorth ? 0.32 : Math.PI - 0.24;

  return {
    group,
    risingGroup,
    budgetBar,
    barFinial,
    finialOrbital,
    pulseRing,
    pulseMat,
    ringMat,
    texPair,
    groundY,
  };
}

function buildComparisonRibbon(northY, southY, tracker) {
  const group = new THREE.Group();
  group.name = 'pole-comparison-bridge-arc';

  const start = new THREE.Vector3(NORTH_PLAZA.x, northY + 22, NORTH_PLAZA.z);
  const end = new THREE.Vector3(SOUTH_PLAZA.x, southY + 22, SOUTH_PLAZA.z);
  const mid = new THREE.Vector3(
    (NORTH_PLAZA.x + SOUTH_PLAZA.x) * 0.5 + 15,
    Math.max(northY, southY) + 78,
    (NORTH_PLAZA.z + SOUTH_PLAZA.z) * 0.5
  );
  const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

  const mainMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: POLE_COLORS.northBright,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const mainMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.TubeGeometry(curve, 64, 0.62, 10, false)),
    mainMat
  );
  group.add(mainMesh);

  // Upper twin guide cable (Blood Red pairing with North Royal Blue)
  const midHigh = mid.clone().add(new THREE.Vector3(0, 6.5, 0));
  const curveHigh = new THREE.QuadraticBezierCurve3(
    start.clone().add(new THREE.Vector3(0, 2.2, 0)),
    midHigh,
    end.clone().add(new THREE.Vector3(0, 2.2, 0))
  );
  const railMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: POLE_COLORS.southBright,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const railMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.TubeGeometry(curveHigh, 64, 0.28, 8, false)),
    railMat
  );
  group.add(railMesh);

  // 4 animated energy packets travelling along bridge arc
  const pulseGeo = tracker.trackGeo(new THREE.OctahedronGeometry(1.55, 1));
  const pulses = [];
  for (let i = 0; i < 4; i++) {
    const pMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? POLE_COLORS.northGlow : POLE_COLORS.southGlow,
        transparent: true,
        opacity: 0,
      })
    );
    const pMesh = new THREE.Mesh(pulseGeo, pMat);
    group.add(pMesh);
    pulses.push({ mesh: pMesh, mat: pMat, offset: i * 0.25 });
  }

  return { group, mainMat, railMat, curve, pulses };
}

function buildFloatingCommentRig(tracker) {
  const group = new THREE.Group();
  group.name = 'investor-comment-floating-rig';
  group.visible = false;

  const frameMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#0a1428',
      roughness: 0.22,
      metalness: 0.88,
      transparent: true,
      opacity: 0.96,
    })
  );

  const chromeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.18,
      metalness: 0.94,
      transparent: true,
      opacity: 0.94,
    })
  );

  const rimMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: POLE_COLORS.northBright,
      transparent: true,
      opacity: 0.92,
    })
  );

  // Taller 1.6:1 Beveled 3D Extruded Tablet Body so vertical 9:16 comment stays spacious & bold
  const slabShape = createRoundedPanelShape(13.1, 8.45, 0.68);
  const slabGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(slabShape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.14,
      bevelSegments: 3,
    })
  );
  slabGeo.center();
  const slab = new THREE.Mesh(slabGeo, frameMat);
  slab.position.z = -0.34;
  group.add(slab);

  // Brushed chrome corner L-brackets + luminous top/bottom telemetry bars
  const trimBarGeo = tracker.trackGeo(new THREE.BoxGeometry(10.6, 0.15, 0.42));
  const topTrim = new THREE.Mesh(trimBarGeo, rimMat);
  topTrim.position.set(0, 4.3, -0.22);
  const bottomTrim = new THREE.Mesh(trimBarGeo, chromeMat);
  bottomTrim.position.set(0, -4.3, -0.22);
  group.add(topTrim, bottomTrim);

  const bracketArmX = tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.22, 0.46));
  const bracketArmY = tracker.trackGeo(new THREE.BoxGeometry(0.22, 1.35, 0.46));
  for (const [sx, sy] of [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const bx = new THREE.Mesh(bracketArmX, chromeMat);
    bx.position.set(sx * 5.85, sy * 4.26, -0.18);
    const by = new THREE.Mesh(bracketArmY, chromeMat);
    by.position.set(sx * 6.55, sy * 3.62, -0.18);
    group.add(bx, by);
  }

  // QHD 2560x1600 (1.6:1) CanvasTexture UI
  const texPair = createCanvasTexturePair(2560, 1600, tracker);
  const cardMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      map: texPair.texture,
      transparent: true,
      opacity: 1,
      toneMapped: false,
    })
  );
  const cardPlane = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(12.4, 7.75)),
    cardMat
  );
  cardPlane.position.z = 0.08;
  group.add(cardPlane);

  // Sculpted 3D Beveled Arrow Pointer Cursor
  const cursorGroup = new THREE.Group();
  cursorGroup.position.set(3.2, -2.5, 0.48);
  const cursorMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: POLE_COLORS.northBright,
      emissiveIntensity: 0.9,
      roughness: 0.16,
      metalness: 0.25,
      transparent: true,
      opacity: 1,
    })
  );

  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 0.68);
  arrowShape.lineTo(-0.48, -0.4);
  arrowShape.lineTo(-0.14, -0.24);
  arrowShape.lineTo(-0.18, -0.72);
  arrowShape.lineTo(0.16, -0.72);
  arrowShape.lineTo(0.18, -0.24);
  arrowShape.lineTo(0.54, -0.35);
  arrowShape.closePath();

  const arrowGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(arrowShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.045,
      bevelSegments: 2,
    })
  );
  arrowGeo.center();
  const pointerArrow = new THREE.Mesh(arrowGeo, cursorMat);
  pointerArrow.rotation.z = 0.42;
  cursorGroup.add(pointerArrow);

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
    tracker.trackGeo(new THREE.RingGeometry(0.52, 0.82, 32)),
    clickRippleMat
  );
  clickRipple.position.set(-0.26, 0.3, -0.04);
  cursorGroup.add(clickRipple);

  const clickRippleOuter = new THREE.Mesh(
    tracker.trackGeo(new THREE.RingGeometry(0.95, 1.15, 32)),
    clickRippleMat
  );
  clickRippleOuter.position.copy(clickRipple.position);
  cursorGroup.add(clickRippleOuter);
  group.add(cursorGroup);

  return {
    group,
    frameMat,
    chromeMat,
    rimMat,
    cardMat,
    cursorGroup,
    cursorMat,
    clickRipple,
    clickRippleOuter,
    clickRippleMat,
    texPair,
  };
}

function buildValueTransferOrbs(tracker) {
  const orbs = [];
  const coreGeo = tracker.trackGeo(new THREE.OctahedronGeometry(0.92, 1));
  const gyroGeo = tracker.trackGeo(new THREE.TorusGeometry(1.48, 0.14, 10, 28));
  const haloGeo = tracker.trackGeo(new THREE.SphereGeometry(2.05, 16, 16));
  for (let i = 0; i < 6; i++) {
    const color = i % 2 === 0 ? POLE_COLORS.northGlow : '#34d399';
    const mat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
      })
    );
    const ringMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
      })
    );
    const haloMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: POLE_COLORS.northBright,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const mesh = new THREE.Mesh(coreGeo, mat);
    const gyroRing = new THREE.Mesh(gyroGeo, ringMat);
    gyroRing.rotation.x = Math.PI * 0.35;
    const halo = new THREE.Mesh(haloGeo, haloMat);
    mesh.add(gyroRing, halo);
    mesh.visible = false;
    orbs.push({ mesh, gyroRing, mat, ringMat, haloMat, delay: i * 0.1 });
  }
  return orbs;
}

function buildConstructionProjectSite(groundPos, groundY, tracker) {
  const group = new THREE.Group();
  group.name = 'city-construction-project-site';
  group.position.set(groundPos.x, groundY, groundPos.z);

  const concreteMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.82, metalness: 0.12 })
  );
  const darkSlabMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65, metalness: 0.35 })
  );
  const steelMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.32, metalness: 0.86 })
  );
  const craneYellowMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.38, metalness: 0.58 })
  );
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.42,
      roughness: 0.12,
      metalness: 0.72,
      transparent: true,
      opacity: 0.8,
    })
  );
  const warmWorkLightMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#f59e0b',
      emissiveIntensity: 1.35,
      roughness: 0.3,
    })
  );
  const beaconMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fb923c',
      emissive: '#f97316',
      emissiveIntensity: 1.6,
      roughness: 0.2,
    })
  );

  // 1. Stepped Construction Foundation & Site Infrastructure
  const foundation = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(25.5, 0.9, 21.5)),
    concreteMat
  );
  foundation.position.y = 0.45;
  group.add(foundation);

  const upperDeck = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(21.0, 0.35, 17.6)),
    darkSlabMat
  );
  upperDeck.position.set(-1.0, 1.05, 0);
  group.add(upperDeck);

  // Corner stanchion beacons
  const poleGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 1.35, 8));
  const beaconGeo = tracker.trackGeo(new THREE.SphereGeometry(0.38, 12, 12));
  for (const [bx, bz] of [
    [-11.8, -9.8],
    [11.8, -9.8],
    [-11.8, 9.8],
    [11.8, 9.8],
  ]) {
    const p = new THREE.Mesh(poleGeo, steelMat);
    p.position.set(bx, 1.45, bz);
    const b = new THREE.Mesh(beaconGeo, beaconMat);
    b.position.set(bx, 2.2, bz);
    group.add(p, b);
  }

  // Site office cabin + material pallet stack on East side of site
  const cabin = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 2.4, 6.2)),
    darkSlabMat
  );
  cabin.position.set(9.4, 2.1, 4.4);
  const cabinWindow = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.95, 3.8)),
    warmWorkLightMat
  );
  cabinWindow.position.set(7.25, 2.25, 4.4);
  group.add(cabin, cabinWindow);

  // Stacked steel pipe/beam supply pallet
  const supplyGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 4.8, 8));
  supplyGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const pipe = new THREE.Mesh(supplyGeo, steelMat);
    pipe.position.set(9.0 + i * 0.72, 1.25, -4.5);
    group.add(pipe);
  }

  // Perimeter safety rails
  const barrierGeo = tracker.trackGeo(new THREE.BoxGeometry(23.2, 0.72, 0.26));
  const bFront = new THREE.Mesh(barrierGeo, beaconMat);
  bFront.position.set(0, 1.35, 10.2);
  const bBack = new THREE.Mesh(barrierGeo, beaconMat);
  bBack.position.set(0, 1.35, -10.2);
  group.add(bFront, bBack);

  // 2. Central Concrete Elevator Core + Top Penthouse Reveal + Architectural Spire Beacon
  const core = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.6, 23.6, 6.6)),
    concreteMat
  );
  core.position.set(-1.5, 12.6, 0);
  const coreCap = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.9, 7.2)),
    darkSlabMat
  );
  coreCap.position.set(-1.5, 24.6, 0);
  const coreCrownPlate = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.4, 1.85, 0.55, 16)),
    steelMat
  );
  coreCrownPlate.position.set(-1.5, 25.3, 0);
  const coreSpire = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.14, 0.34, 4.6, 10)),
    steelMat
  );
  coreSpire.position.set(-1.5, 27.8, 0);
  const coreSpireBeacon = new THREE.Mesh(
    tracker.trackGeo(new THREE.SphereGeometry(0.36, 12, 12)),
    beaconMat
  );
  coreSpireBeacon.position.set(-1.5, 30.2, 0);
  group.add(core, coreCap, coreCrownPlate, coreSpire, coreSpireBeacon);

  // 3. Multi-Floor Steel & Curtain-Wall Glass Tower
  const floors = [];
  const floorHeight = 4.7;
  const colGeo = tracker.trackGeo(new THREE.BoxGeometry(0.58, floorHeight, 0.58));
  const slabGeo = tracker.trackGeo(new THREE.BoxGeometry(17.8, 0.48, 14.8));
  const slabTrimGeo = tracker.trackGeo(new THREE.BoxGeometry(18.1, 0.18, 15.1));
  const facadeGeo = tracker.trackGeo(new THREE.BoxGeometry(16.6, floorHeight * 0.78, 13.6));
  const mullionZGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, floorHeight * 0.84, 13.9));
  const workCoreGeo = tracker.trackGeo(new THREE.BoxGeometry(10.5, 1.6, 8.5));
  const beamXGeo = tracker.trackGeo(new THREE.BoxGeometry(16.6, 0.38, 0.42));
  const braceGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 7.8, 6));

  for (let f = 0; f < 4; f++) {
    const floorGrp = new THREE.Group();
    const targetY = 1.2 + f * floorHeight;
    floorGrp.position.set(-1.5, targetY, 0);

    const slab = new THREE.Mesh(slabGeo, concreteMat);
    slab.position.y = floorHeight;
    const slabTrim = new THREE.Mesh(slabTrimGeo, steelMat);
    slabTrim.position.y = floorHeight + 0.24;
    floorGrp.add(slab, slabTrim);

    for (const [cx, cz] of [
      [-8.2, -6.7],
      [8.2, -6.7],
      [-8.2, 6.7],
      [8.2, 6.7],
      [0, -6.7],
      [0, 6.7],
      [-8.2, 0],
      [8.2, 0],
    ]) {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(cx, floorHeight * 0.5, cz);
      floorGrp.add(col);
    }

    if (f < 2) {
      // Curtain-wall glass + exterior vertical mullions + warm interior work light core
      const glass = new THREE.Mesh(facadeGeo, glassMat);
      glass.position.y = floorHeight * 0.48;
      const workGlow = new THREE.Mesh(workCoreGeo, warmWorkLightMat);
      workGlow.position.y = floorHeight * 0.45;
      floorGrp.add(workGlow, glass);
      for (const mx of [-5.2, -2.6, 2.6, 5.2]) {
        const mullion = new THREE.Mesh(mullionZGeo, darkSlabMat);
        mullion.position.set(mx, floorHeight * 0.48, 0);
        floorGrp.add(mullion);
      }
    } else {
      // Open upper construction frame with yellow safety girders + X cross-bracing
      const frontBeam = new THREE.Mesh(beamXGeo, craneYellowMat);
      frontBeam.position.set(0, floorHeight * 0.56, 6.7);
      const backBeam = new THREE.Mesh(beamXGeo, craneYellowMat);
      backBeam.position.set(0, floorHeight * 0.56, -6.7);
      floorGrp.add(frontBeam, backBeam);

      const braceA = new THREE.Mesh(braceGeo, steelMat);
      braceA.position.set(-4.1, floorHeight * 0.5, 6.7);
      braceA.rotation.z = 0.92;
      const braceB = new THREE.Mesh(braceGeo, steelMat);
      braceB.position.set(4.1, floorHeight * 0.5, 6.7);
      braceB.rotation.z = -0.92;
      floorGrp.add(braceA, braceB);
    }

    group.add(floorGrp);
    floors.push({ group: floorGrp, targetY, startAt: f * 0.18 });
  }

  // 4. High-Detail Lattice Tower Crane on West Side of Building
  const craneBase = new THREE.Group();
  craneBase.position.set(-12.8, 0.9, -4.5);
  group.add(craneBase);

  const craneBallast = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.8, 1.3, 3.8)),
    darkSlabMat
  );
  craneBallast.position.y = 0.65;
  craneBase.add(craneBallast);

  // 4 corner mast chords + lattice horizontals & diagonals
  const mastHeight = 29.5;
  const chordGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, mastHeight, 8));
  for (const [mx, mz] of [
    [-0.78, -0.78],
    [0.78, -0.78],
    [-0.78, 0.78],
    [0.78, 0.78],
  ]) {
    const chord = new THREE.Mesh(chordGeo, craneYellowMat);
    chord.position.set(mx, mastHeight * 0.5, mz);
    craneBase.add(chord);
  }
  const mastRungGeo = tracker.trackGeo(new THREE.BoxGeometry(1.75, 0.14, 1.75));
  const mastDiagGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6));
  for (let seg = 1; seg <= 9; seg++) {
    const ry = seg * 3.1;
    const rung = new THREE.Mesh(mastRungGeo, craneYellowMat);
    rung.position.y = ry;
    craneBase.add(rung);
    if (seg < 9) {
      const diag = new THREE.Mesh(mastDiagGeo, craneYellowMat);
      diag.position.set(0, ry + 1.55, 0.78);
      diag.rotation.z = seg % 2 === 0 ? 0.55 : -0.55;
      craneBase.add(diag);
    }
  }

  // Slewing Turntable + Glazed Operator Cab + Cathead Peak + Lattice Jib
  const slewingGroup = new THREE.Group();
  slewingGroup.position.set(0, mastHeight + 0.2, 0);
  craneBase.add(slewingGroup);

  const slewCollar = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.4, 1.4, 0.85, 16)),
    darkSlabMat
  );
  slewingGroup.add(slewCollar);

  // Operator cabin cantilevered beside slewing collar
  const cabBody = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.9, 2.3, 1.7)),
    craneYellowMat
  );
  cabBody.position.set(1.2, 0.9, 1.75);
  const cabGlass = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.4, 1.45, 1.8)),
    glassMat
  );
  cabGlass.position.set(1.4, 1.05, 1.75);
  slewingGroup.add(cabBody, cabGlass);

  // Cathead A-frame peak mast + tension stay cables
  const catheadGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.12, 0.22, 5.2, 8));
  const catLeft = new THREE.Mesh(catheadGeo, craneYellowMat);
  catLeft.position.set(0, 3.0, -0.55);
  catLeft.rotation.x = 0.14;
  const catRight = new THREE.Mesh(catheadGeo, craneYellowMat);
  catRight.position.set(0, 3.0, 0.55);
  catRight.rotation.x = -0.14;
  const peakBeacon = new THREE.Mesh(
    tracker.trackGeo(new THREE.SphereGeometry(0.32, 10, 10)),
    beaconMat
  );
  peakBeacon.position.set(0, 5.75, 0);
  slewingGroup.add(catLeft, catRight, peakBeacon);

  // Twin-chord Jib + Top Truss Spine
  const jibLength = 22.8;
  const jibChordGeo = tracker.trackGeo(new THREE.BoxGeometry(jibLength, 0.24, 0.24));
  const jibFrontLow = new THREE.Mesh(jibChordGeo, craneYellowMat);
  jibFrontLow.position.set(6.5, 0.65, 0.52);
  const jibBackLow = new THREE.Mesh(jibChordGeo, craneYellowMat);
  jibBackLow.position.set(6.5, 0.65, -0.52);
  const jibTopSpine = new THREE.Mesh(jibChordGeo, craneYellowMat);
  jibTopSpine.position.set(6.5, 1.55, 0);
  slewingGroup.add(jibFrontLow, jibBackLow, jibTopSpine);

  const jibRungGeo = tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.95, 1.15));
  for (let x = -3.8; x <= 16.8; x += 2.6) {
    const jr = new THREE.Mesh(jibRungGeo, craneYellowMat);
    jr.position.set(x, 1.1, 0);
    slewingGroup.add(jr);
  }

  // Diagonal tension stay rods from Cathead peak -> Jib & Counter-Jib
  const stayFront = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 13.8, 6)),
    steelMat
  );
  stayFront.position.set(6.6, 3.4, 0);
  stayFront.rotation.z = 1.24;
  const stayRear = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 6.2, 6)),
    steelMat
  );
  stayRear.position.set(-2.4, 3.3, 0);
  stayRear.rotation.z = -0.82;
  slewingGroup.add(stayFront, stayRear);

  // Counterweight blocks stack
  const counterWeight = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.4, 2.3, 2.2)),
    concreteMat
  );
  counterWeight.position.set(-3.6, 0.4, 0);
  slewingGroup.add(counterWeight);

  // Trolley + Dual Cables + Pulley Block + Rigged Steel I-Beam Girder
  const trolley = new THREE.Group();
  trolley.position.set(8.5, 0.45, 0);
  slewingGroup.add(trolley);

  const trolleyCar = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.55, 1.25)),
    darkSlabMat
  );
  trolley.add(trolleyCar);

  const cableGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6));
  const cableLeft = new THREE.Mesh(cableGeo, steelMat);
  cableLeft.position.set(-0.35, 0, 0);
  const cableRight = new THREE.Mesh(cableGeo, steelMat);
  cableRight.position.set(0.35, 0, 0);
  trolley.add(cableLeft, cableRight);

  const liftedGirder = new THREE.Group();
  const hookBlock = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.2, 0.75, 0.65)),
    craneYellowMat
  );
  hookBlock.position.y = 0.7;
  const beamWeb = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.62, 0.25)),
    steelMat
  );
  const beamTopFlange = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.16, 0.85)),
    steelMat
  );
  beamTopFlange.position.y = 0.28;
  const beamBotFlange = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.16, 0.85)),
    steelMat
  );
  beamBotFlange.position.y = -0.28;
  liftedGirder.add(hookBlock, beamWeb, beamTopFlange, beamBotFlange);
  trolley.add(liftedGirder);

  return {
    group,
    floors,
    slewingGroup,
    trolley,
    cableLeft,
    cableRight,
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
      roughness: 0.28,
      metalness: 0.82,
      transparent: true,
      opacity: 0.96,
    })
  );
  const chromeMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.22,
      metalness: 0.9,
      transparent: true,
      opacity: 0.92,
    })
  );
  const glowTrimMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: POLE_COLORS.profitHex,
      transparent: true,
      opacity: 0.88,
    })
  );

  // Heavy-duty flanged stanchion columns + lower bar shelf
  const strutGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.42, 0.56, 16.5, 12));
  const footGeo = tracker.trackGeo(new THREE.CylinderGeometry(1.15, 1.35, 0.55, 16));
  for (const lx of [-10.8, 10.8]) {
    const leg = new THREE.Mesh(strutGeo, frameMat);
    leg.position.set(lx, -8.2, -0.58);
    const foot = new THREE.Mesh(footGeo, chromeMat);
    foot.position.set(lx, -15.35, -0.58);
    group.add(leg, foot);
  }

  const shelfBeam = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(24.6, 0.65, 3.0)),
    frameMat
  );
  shelfBeam.position.set(0, -13.6, 1.0);
  const shelfRim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(24.8, 0.16, 3.12)),
    glowTrimMat
  );
  shelfRim.position.set(0, -13.26, 1.0);
  group.add(shelfBeam, shelfRim);

  // Dual pole identity trim plates on left/right shelf ends (North Royal Blue & South Blood Red)
  const northShelfAccent = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.22, 3.18)),
    tracker.trackMat(new THREE.MeshBasicMaterial({ color: POLE_COLORS.northBright }))
  );
  northShelfAccent.position.set(-9.8, -13.22, 1.0);
  const southShelfAccent = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.22, 3.18)),
    tracker.trackMat(new THREE.MeshBasicMaterial({ color: POLE_COLORS.southBright }))
  );
  southShelfAccent.position.set(9.8, -13.22, 1.0);
  group.add(northShelfAccent, southShelfAccent);

  // Beveled Extruded Command Display Frame + Brushed Chrome Corner Brackets
  const bezelShape = createRoundedPanelShape(28.0, 17.6, 1.15);
  const bezelGeo = tracker.trackGeo(
    new THREE.ExtrudeGeometry(bezelShape, {
      depth: 0.55,
      bevelEnabled: true,
      bevelThickness: 0.18,
      bevelSize: 0.16,
      bevelSegments: 3,
    })
  );
  bezelGeo.center();
  const backSlab = new THREE.Mesh(bezelGeo, frameMat);
  backSlab.position.z = -0.56;
  group.add(backSlab);

  const chartBracketX = tracker.trackGeo(new THREE.BoxGeometry(2.6, 0.28, 0.65));
  const chartBracketY = tracker.trackGeo(new THREE.BoxGeometry(0.28, 2.2, 0.65));
  for (const [sx, sy] of [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const cx = new THREE.Mesh(chartBracketX, chromeMat);
    cx.position.set(sx * 12.8, sy * 8.92, -0.25);
    const cy = new THREE.Mesh(chartBracketY, chromeMat);
    cy.position.set(sx * 14.1, sy * 7.82, -0.25);
    group.add(cx, cy);
  }

  const texPair = createCanvasTexturePair(2560, 1600, tracker);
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
  panel.position.z = 0.08;
  group.add(panel);

  // 3D Stepped Illuminated Profit Columns + Glowing Cap Plates sitting on shelf
  const bars = [];
  const barGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.75, 0.85, 1.0, 16));
  const capGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.9, 0.9, 0.22, 16));
  for (let i = 0; i < 5; i++) {
    const mat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: POLE_COLORS.profitHex,
        emissive: '#059669',
        emissiveIntensity: 1.05,
        roughness: 0.2,
        metalness: 0.42,
      })
    );
    const bar = new THREE.Mesh(barGeo, mat);
    bar.position.set(-8.5 + i * 4.25, -13.2, 1.4);
    const cap = new THREE.Mesh(capGeo, chromeMat);
    cap.position.set(-8.5 + i * 4.25, -13.0, 1.4);
    group.add(bar, cap);
    bars.push({ mesh: bar, cap, targetHeight: 1.45 + i * 0.78, delay: i * 0.14 });
  }

  return { group, panelMat, frameMat, chromeMat, glowTrimMat, texPair, bars, groundY };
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
  let lastAppliedAspect = -1;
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

  const defaultEnv = { nightFactor: 0, isNight: false, viewportAspect: 16 / 9 };

  const resolveActiveAspect = (env) => {
    const envAspect = env?.viewportAspect;
    if (typeof envAspect === 'number' && Number.isFinite(envAspect) && envAspect > 0.1) {
      return envAspect;
    }
    const camPoseAspect = elementCtx?.camera?.getPose?.()?.aspect;
    if (typeof camPoseAspect === 'number' && Number.isFinite(camPoseAspect) && camPoseAspect > 0.1) {
      return camPoseAspect;
    }
    return 16 / 9;
  };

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
    if (Math.abs((audio.currentTime || 0) - timeSec) > 0.55 || audio.paused) {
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
    const pf = state.portraitFactor;

    // 1. North Monument & Kinetic Typography
    if (northRig) {
      northRig.risingGroup.position.y = -26 * (1 - state.north.rise);
      northRig.budgetBar.scale.y = state.north.pillarScaleY;
      const topBarY = 0.75 + 14.0 * state.north.pillarScaleY;
      northRig.barFinial.position.y = topBarY;
      northRig.barFinial.rotation.y = state.timeSeconds * 1.1;
      northRig.finialOrbital.rotation.z = state.timeSeconds * 1.8;
      northRig.ringMat.emissiveIntensity = 1.25 + state.north.pulse * 1.5 + nightBoost;
      northRig.pulseRing.scale.setScalar(1 + state.north.pulse * 1.75);
      northRig.pulseMat.opacity = state.north.pulse * 0.75;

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
      southRig.risingGroup.position.y = -26 * (1 - state.south.rise);
      southRig.budgetBar.scale.y = state.south.pillarScaleY;
      southRig.barFinial.position.y = 0.75 + 14.0 * state.south.pillarScaleY;
      southRig.barFinial.rotation.y = state.timeSeconds * 1.1;
      southRig.finialOrbital.rotation.z = state.timeSeconds * 1.8;
      southRig.ringMat.emissiveIntensity = 1.2 + nightBoost;

      drawPoleMonumentCanvas(southRig.texPair, {
        poleId: 'south',
        budget: state.south.budget,
        deltaVisible: false,
        titleAlpha: state.south.rise,
      });
    }

    // 3. Cross-River Pole Comparison Energy Bridge
    if (comparisonRibbon) {
      const bridgeAlpha = state.comparisonBridgeAlpha;
      comparisonRibbon.group.visible = bridgeAlpha > 0.02;
      if (comparisonRibbon.group.visible) {
        comparisonRibbon.mainMat.opacity = bridgeAlpha * 0.58;
        comparisonRibbon.railMat.opacity = bridgeAlpha * 0.42;
        for (const p of comparisonRibbon.pulses) {
          const u = (state.timeSeconds * 0.22 + p.offset) % 1;
          comparisonRibbon.curve.getPoint(u, _ribbonPt);
          p.mesh.position.copy(_ribbonPt);
          p.mesh.rotation.y = state.timeSeconds * 3.0;
          p.mat.opacity = bridgeAlpha * Math.sin(u * Math.PI) * 0.9;
        }
      }
    }

    // 4. Floating 3D Investor Comment Card + Cursor + Transfer Orbs (Responsive for 16:9 & 9:16)
    _camPosVec.set(state.camera.position.x, state.camera.position.y, state.camera.position.z);
    _camTargetVec.set(state.camera.target.x, state.camera.target.y, state.camera.target.z);

    if (commentRig) {
      const alpha = state.commentCard.alpha;
      commentRig.group.visible = alpha > 0.01;
      if (commentRig.group.visible) {
        _camForward.copy(_camTargetVec).sub(_camPosVec).normalize();
        _camRight.crossVectors(_camForward, _worldUp).normalize();
        _camUp.crossVectors(_camRight, _camForward).normalize();

        // Landscape: side-by-side left of monument; Portrait (9:16): large 1.6:1 centered in lower half (~86% width)
        const distLand = lerp(29.5, 25.8, state.commentCard.slideProgress);
        const sideLand = lerp(-8.6, -7.4, state.commentCard.slideProgress);
        const vertLand = lerp(-2.6, -1.5, state.commentCard.slideProgress);
        const scaleLand = 0.58 + 0.22 * state.commentCard.slideProgress;

        const distPort = lerp(23.0, 19.8, state.commentCard.slideProgress);
        const sidePort = 0;
        const vertPort = lerp(-7.2, -4.7, state.commentCard.slideProgress);
        const scalePort = 0.76 + 0.12 * state.commentCard.slideProgress;

        const dist = lerp(distLand, distPort, pf);
        const sideOffset = lerp(sideLand, sidePort, pf);
        const vertOffset = lerp(vertLand, vertPort, pf);
        const s = lerp(scaleLand, scalePort, pf);

        commentRig.group.position
          .copy(_camPosVec)
          .addScaledVector(_camForward, dist)
          .addScaledVector(_camRight, sideOffset)
          .addScaledVector(_camUp, vertOffset);

        commentRig.group.lookAt(_camPosVec);
        commentRig.group.rotateY(lerp(0.16, 0.0, pf));
        commentRig.group.rotateX(lerp(0.05, 0.04, pf));
        commentRig.group.scale.setScalar(s);

        commentRig.frameMat.opacity = alpha * 0.96;
        commentRig.chromeMat.opacity = alpha * 0.94;
        commentRig.cardMat.opacity = alpha;
        commentRig.rimMat.opacity = alpha * 0.92;

        const g = state.commentCard.cursorGlide;
        const cx = lerp(4.2, -0.78, g);
        const cy = lerp(-3.1, -3.12, g) + Math.sin(g * Math.PI) * 0.55;
        const clickDip = state.commentCard.clickPulse * 0.2;
        commentRig.cursorGroup.position.set(cx, cy, 0.5 - clickDip);
        commentRig.cursorMat.opacity = alpha;
        commentRig.clickRippleMat.opacity = alpha * state.commentCard.clickPulse * 0.88;
        commentRig.clickRipple.scale.setScalar(1 + state.commentCard.clickPulse * 2.1);
        commentRig.clickRippleOuter.scale.setScalar(1 + state.commentCard.clickPulse * 2.9);

        drawInvestorCommentCanvas(commentRig.texPair, state.commentCard);
      }
    }

    // Energy Orbs streaming clearly from Comment Card -> North Monument Column
    if (transferOrbs.length > 0 && northRig) {
      const tp = state.commentCard.transferProgress;
      const orbsActive = tp > 0.001 && tp < 1.0 && commentRig;
      if (orbsActive) {
        _arcStart
          .copy(commentRig.group.position)
          .addScaledVector(_camForward, 3.6)
          .addScaledVector(_camUp, 2.2)
          .addScaledVector(_camRight, lerp(1.5, 0.0, pf));
        _arcEnd.set(NORTH_PLAZA.x + 15.2, northRig.groundY + 19, NORTH_PLAZA.z);
        _arcCtrl
          .copy(_arcStart)
          .lerp(_arcEnd, 0.45)
          .add(_arcElev);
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
          orb.gyroRing.rotation.y = -state.timeSeconds * 6.5;
          const fade = Math.sin(localU * Math.PI);
          orb.mat.opacity = fade * 0.98;
          orb.ringMat.opacity = fade * 0.92;
          orb.haloMat.opacity = fade * 0.45;
        }
      }
    }

    // 5. Construction Project Site & Lattice Tower Crane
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
        projectRig.cableLeft.scale.y = state.project.hookDrop;
        projectRig.cableLeft.position.y = -state.project.hookDrop * 0.5;
        projectRig.cableRight.scale.y = state.project.hookDrop;
        projectRig.cableRight.position.y = -state.project.hookDrop * 0.5;
        projectRig.liftedGirder.position.y = -state.project.hookDrop - 0.55;
        projectRig.beaconMat.emissiveIntensity = 0.8 + state.project.beaconPulse * 1.8 + nightBoost;
      }
    }

    // 6. Animated Financial Profit Telemetry Chart (stacks beneath Construction Tower in Portrait 9:16!)
    if (profitChartRig) {
      const ca = state.chart.alpha;
      profitChartRig.group.visible = ca > 0.01;
      if (profitChartRig.group.visible) {
        const cx = lerp(CHART_SITE_LANDSCAPE.x, CHART_SITE_PORTRAIT.x, pf);
        const cz = lerp(CHART_SITE_LANDSCAPE.z, CHART_SITE_PORTRAIT.z, pf);
        const cy = profitChartRig.groundY + lerp(15.6, 10.2, pf);
        profitChartRig.group.position.set(cx, cy, cz);

        profitChartRig.panelMat.opacity = ca;
        profitChartRig.frameMat.opacity = ca * 0.96;
        profitChartRig.chromeMat.opacity = ca * 0.92;
        profitChartRig.glowTrimMat.opacity = ca * 0.88;
        const baseScale = lerp(1.0, 0.74, pf);
        const scale = baseScale * (0.84 + 0.16 * ca);
        profitChartRig.group.scale.setScalar(scale);

        _lookTarget.set(
          state.camera.position.x,
          profitChartRig.group.position.y,
          state.camera.position.z
        );
        profitChartRig.group.lookAt(_lookTarget);

        for (const b of profitChartRig.bars) {
          const bu = easeOutCubic(clamp01((state.chart.progress - b.delay) / 0.38));
          const h = Math.max(0.18, b.targetHeight * bu);
          b.mesh.scale.y = h;
          b.mesh.position.y = -13.2 + h * 0.5;
          b.cap.position.y = -13.2 + h + 0.1;
        }

        drawProfitChartCanvas(profitChartRig.texPair, state.timeSeconds, state.chart);
      }
    }

    root.userData.budgetCommentaryState = {
      timeSeconds: Number(state.timeSeconds.toFixed(3)),
      actId: state.actId,
      aspect: Number(state.aspect.toFixed(3)),
      portraitMode: pf > 0.5,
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
    lastAppliedAspect = -1;
    elementCtx?.setAnimationActive?.(true);
    ensureCameraControl();
    syncAudio(true, cinematicTime, elementCtx?.animation?.speed ?? 1);
    const activeAspect = resolveActiveAspect(defaultEnv);
    const state = evaluateBudgetCommentaryTimeline(cinematicTime, activeAspect);
    applyFrameState(state, { ...defaultEnv, viewportAspect: activeAspect }, hasOwnedCamera);
    lastAppliedTime = cinematicTime;
    lastAppliedAspect = activeAspect;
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
    lastAppliedAspect = -1;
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
    const activeAspect = resolveActiveAspect(defaultEnv);
    const state = evaluateBudgetCommentaryTimeline(clamped, activeAspect);
    applyFrameState(state, { ...defaultEnv, viewportAspect: activeAspect }, hasOwnedCamera);
    lastAppliedTime = clamped;
    lastAppliedAspect = activeAspect;
  };

  return {
    id: manifest.id,

    build(ctx) {
      elementCtx = ctx;
      syncStageInverseTransform(ctx);

      // Compact launch pedestal inside north-market (2.4m footprint)
      const plinthMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.65 })
      );
      beaconMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: POLE_COLORS.northHex,
          emissive: POLE_COLORS.southHex,
          emissiveIntensity: 0.65,
          roughness: 0.22,
          metalness: 0.5,
        })
      );

      const pedestal = new THREE.Group();
      const base = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(1.0, 1.18, 0.2, 16)),
        plinthMat
      );
      base.position.y = 0.1;
      const ring = new THREE.Mesh(
        tracker.trackGeo(new THREE.TorusGeometry(0.78, 0.06, 10, 28)),
        beaconMat
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.22;
      const crystal = new THREE.Mesh(
        tracker.trackGeo(new THREE.OctahedronGeometry(0.32, 0)),
        beaconMat
      );
      crystal.position.y = 0.78;
      pedestal.add(base, ring, crystal);
      root.add(pedestal);

      // Build high-detail grounded world-space montage rigs
      const northY = ctx.getGroundHeight(NORTH_PLAZA.x, NORTH_PLAZA.z);
      const southY = ctx.getGroundHeight(SOUTH_PLAZA.x, SOUTH_PLAZA.z);
      const projectY = ctx.getGroundHeight(PROJECT_SITE.x, PROJECT_SITE.z);
      const chartY = ctx.getGroundHeight(CHART_SITE_LANDSCAPE.x, CHART_SITE_LANDSCAPE.z);

      northRig = buildPoleMonumentRig('north', NORTH_PLAZA, northY, tracker);
      southRig = buildPoleMonumentRig('south', SOUTH_PLAZA, southY, tracker);
      comparisonRibbon = buildComparisonRibbon(northY, southY, tracker);
      commentRig = buildFloatingCommentRig(tracker);
      transferOrbs = buildValueTransferOrbs(tracker);
      projectRig = buildConstructionProjectSite(PROJECT_SITE, projectY, tracker);
      profitChartRig = buildProfitChartRig(CHART_SITE_LANDSCAPE, chartY, tracker);

      worldStageGroup.add(
        northRig.group,
        southRig.group,
        comparisonRibbon.group,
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
      lastAppliedAspect = -1;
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

      const activeAspect = resolveActiveAspect(env);

      if (mode === 'playing') {
        const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
        const speed = elementCtx.animation?.speed ?? 1;
        cinematicTime += dt * speed;

        if (cinematicTime >= DURATION_SECONDS) {
          cinematicTime = DURATION_SECONDS;
          mode = 'completed';
          syncAudio(false, cinematicTime);
          const endFrame = evaluateBudgetCommentaryTimeline(cinematicTime, activeAspect);
          applyFrameState(endFrame, env, hasOwnedCamera);
          lastAppliedTime = cinematicTime;
          lastAppliedAspect = activeAspect;
          releaseCameraControl();
          elementCtx.setAnimationActive?.(false);
          return;
        }

        syncAudio(true, cinematicTime, speed);
        const frame = evaluateBudgetCommentaryTimeline(cinematicTime, activeAspect);
        applyFrameState(frame, env, hasOwnedCamera);
        lastAppliedTime = cinematicTime;
        lastAppliedAspect = activeAspect;
        return;
      }

      worldStageGroup.visible = true;
      if (lastAppliedTime !== cinematicTime || Math.abs(lastAppliedAspect - activeAspect) > 0.008) {
        const frame = evaluateBudgetCommentaryTimeline(cinematicTime, activeAspect);
        applyFrameState(frame, env, hasOwnedCamera);
        lastAppliedTime = cinematicTime;
        lastAppliedAspect = activeAspect;
      }
    },

    evaluateAt(timeSeconds, env) {
      if (tracker.isDisposed() || !elementCtx) return;
      const clamped = Math.max(0, Math.min(DURATION_SECONDS, timeSeconds));
      const activeAspect = resolveActiveAspect(env);
      cinematicTime = clamped;
      worldStageGroup.visible = true;
      const frame = evaluateBudgetCommentaryTimeline(clamped, activeAspect);
      applyFrameState(frame, env || defaultEnv, true);
      lastAppliedTime = clamped;
      lastAppliedAspect = activeAspect;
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
        currentTimeSeconds: cinematicTime,
        durationSeconds: DURATION_SECONDS,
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
      return { meshCount, triangleEstimate: meshCount * 42 };
    },
  };
}

const budgetCommentaryFilmDefinition = {
  id: 'budget-commentary-film-01',
  type: 'budget-commentary-film',
  name: 'North vs South Financial Story (23s)',
  label: 'المشهد المالي التفاعلي — الشمال والجنوب (23ث)',
  description:
    'Continuous 23s 3D financial montage synchronized with voiceover for both widescreen (16:9) and vertical short-form (9:16): North $150,000 kinetic reveal, cross-river South comparison, floating beveled glass investor comment tablet triggering +$25,000 boost, and high-detail city construction with animated profit telemetry.',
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
