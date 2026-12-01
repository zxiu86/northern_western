import * as THREE from 'three';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { clamp01, lerp } from '../AnimationCore';
import { ElementResourceTracker } from '../materialUtils';
import { buildTacticalThermalMissileGroup } from './NightBattleAssets';
import {
  EXPLOSION_POOL_SIZE,
  IMPACT_SPARK_POOL_SIZE,
  NightBattleFrameState,
  NightExplosionState,
  TRACER_POOL_SIZE,
  getNightBattleKeyLocations,
  hash01,
} from './NightBattleTimeline';

interface ThermalTracerVisual {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  tipMesh: THREE.Mesh;
  tipMat: THREE.MeshBasicMaterial;
  wakeMesh: THREE.Mesh;
  wakeMat: THREE.MeshBasicMaterial;
}

interface ImpactSparkVisual {
  group: THREE.Group;
  flareMesh: THREE.Mesh;
  flareMat: THREE.MeshBasicMaterial;
  sparksMesh: THREE.Mesh;
  sparksMat: THREE.MeshBasicMaterial;
}

interface ExplosionVisual {
  group: THREE.Group;
  flashMesh: THREE.Mesh;
  flashMat: THREE.MeshBasicMaterial;
  fireballMesh: THREE.Mesh;
  fireballMat: THREE.MeshBasicMaterial;
  shockRing: THREE.Mesh;
  shockMat: THREE.MeshBasicMaterial;
  smokePuffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; dir: THREE.Vector3; speed: number }>;
  debrisChunks: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; rotSpeed: THREE.Vector3 }>;
}

interface PlumeSpritePool {
  sprites: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    phase: number;
    driftX: number;
    driftZ: number;
  }>;
}

interface SavedSceneLightingBaseline {
  scene: THREE.Scene;
  background: THREE.Color | THREE.Texture | null;
  fogColor: THREE.Color | null;
  fogDensity: number | null;
  fogNear: number | null;
  fogFar: number | null;
  environmentIntensity: number;
  externalLights: Array<{ light: THREE.Light; intensity: number }>;
  checkpointObjects: Array<{ obj: THREE.Object3D; visible: boolean }>;
}

function createRadialGlowTexture(
  r: number,
  g: number,
  b: number,
  softEdge: boolean,
  tracker: ElementResourceTracker
): THREE.Texture {
  const size = 128;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 210]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tracker.trackTex(tex);
  }
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${r},${g},${b},${softEdge ? '0.92' : '1.0'})`);
  grad.addColorStop(0.38, `rgba(${r},${g},${b},${softEdge ? '0.52' : '0.68'})`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function createNightSkyGradientTexture(tracker: ElementResourceTracker): THREE.Texture {
  const width = 64;
  const height = 256;
  const canvas = createCanvas2D(width, height);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    const tex = new THREE.DataTexture(new Uint8Array([4, 9, 21, 255]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tracker.trackTex(tex);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, '#030816');
  grad.addColorStop(0.45, '#07122a');
  grad.addColorStop(0.78, '#0f2144');
  grad.addColorStop(1.0, '#0b1831');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function createFlamePlumeTexture(tracker: ElementResourceTracker): THREE.Texture {
  const width = 64;
  const height = 128;
  const canvas = createCanvas2D(width, height);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return createRadialGlowTexture(255, 165, 55, true, tracker);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, 'rgba(255, 250, 224, 0.98)');
  grad.addColorStop(0.24, 'rgba(255, 178, 62, 0.86)');
  grad.addColorStop(0.64, 'rgba(255, 92, 20, 0.36)');
  grad.addColorStop(1.0, 'rgba(255, 56, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function createBulletWakeTexture(tracker: ElementResourceTracker): THREE.Texture {
  const width = 32;
  const height = 128;
  const canvas = createCanvas2D(width, height);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return createRadialGlowTexture(255, 190, 90, true, tracker);
  }
  // Canvas y=0 maps to WebGL v=1 (nose tip); y=height maps to v=0 (fading tail)
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, 'rgba(255, 252, 232, 0.96)');
  grad.addColorStop(0.22, 'rgba(255, 210, 118, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 118, 32, 0.36)');
  grad.addColorStop(0.85, 'rgba(255, 64, 12, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 42, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function createEmberStreakTexture(tracker: ElementResourceTracker): THREE.Texture {
  const width = 64;
  const height = 128;
  const canvas = createCanvas2D(width, height);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    return createRadialGlowTexture(255, 140, 40, true, tracker);
  }
  ctx.clearRect(0, 0, width, height);

  // Horizontal center falloff + vertical shock streak
  const vGrad = ctx.createLinearGradient(0, 0, 0, height);
  vGrad.addColorStop(0.0, 'rgba(255, 244, 200, 0.92)');
  vGrad.addColorStop(0.32, 'rgba(255, 148, 42, 0.56)');
  vGrad.addColorStop(0.76, 'rgba(255, 76, 18, 0.16)');
  vGrad.addColorStop(1.0, 'rgba(255, 40, 8, 0.0)');

  const hGrad = ctx.createRadialGradient(width / 2, 18, 1, width / 2, height * 0.45, width * 0.48);
  hGrad.addColorStop(0.0, 'rgba(255, 240, 195, 0.85)');
  hGrad.addColorStop(0.45, 'rgba(255, 130, 34, 0.32)');
  hGrad.addColorStop(1.0, 'rgba(255, 60, 12, 0.0)');

  ctx.fillStyle = vGrad;
  ctx.fillRect(width * 0.34, 0, width * 0.32, height);
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, width, height);

  // Crisp hot micro-ember flecks in wake
  for (let i = 0; i < 10; i++) {
    const px = width * (0.28 + hash01(i * 7.3 + 2) * 0.44);
    const py = height * (0.2 + hash01(i * 11.1 + 5) * 0.7);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 232, 168, 0.85)' : 'rgba(255, 138, 44, 0.72)';
    ctx.beginPath();
    ctx.arc(px, py, 1.3 + (i % 2) * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

export class NightBattleVFXSystem {
  public readonly group = new THREE.Group();

  private readonly tracerVisuals: ThermalTracerVisual[] = [];
  private readonly impactSparkVisuals: ImpactSparkVisual[] = [];

  private readonly missileGroup = new THREE.Group();
  private readonly missileExhaustGroup = new THREE.Group();
  private readonly missileExhaustCones: THREE.Mesh[] = [];
  private readonly missileExhaustSprites: THREE.Mesh[] = [];
  private readonly missileGlowBillboard: THREE.Mesh;
  private readonly missileTrailMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];

  private readonly shellGroup = new THREE.Group();
  private readonly shellGlowBillboard: THREE.Mesh;
  private readonly shellTrailMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];

  private readonly explosionVisuals: ExplosionVisual[] = [];
  private readonly howitzerSmokePlume: PlumeSpritePool;
  private readonly missileImpactPlume: PlumeSpritePool;

  private readonly nightSkyDome: THREE.Mesh;
  private readonly nightSkyMat: THREE.MeshBasicMaterial;
  private readonly nightStarField: THREE.Points;
  private readonly nightStarMat: THREE.PointsMaterial;
  private readonly nightMoonLight: THREE.DirectionalLight;
  private readonly nightHemiLight: THREE.HemisphereLight;
  private readonly projectilePointLight: THREE.PointLight;
  private readonly burstPointLight: THREE.PointLight;
  private readonly strykerMuzzleLight: THREE.PointLight;
  private readonly howitzerBlastGroup = new THREE.Group();
  private readonly howitzerBlastBillboard: THREE.Mesh;
  private readonly howitzerBlastMat: THREE.MeshBasicMaterial;
  private readonly howitzerBlastJets: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; dist: number; scale: number }> = [];

  private savedBaseline: SavedSceneLightingBaseline | null = null;
  private readonly nightSkyColor = new THREE.Color('#061022');
  private readonly nightFogColor = new THREE.Color('#0b1933');

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(
    private readonly tracker: ElementResourceTracker,
    private readonly exclusionRoot?: THREE.Object3D
  ) {
    this.group.name = 'night-battle-vfx';

    const smokeTex = createRadialGlowTexture(185, 185, 190, true, tracker);
    const flashGlowTex = createRadialGlowTexture(255, 240, 195, true, tracker);
    const fireballGlowTex = createRadialGlowTexture(255, 108, 28, true, tracker);
    const thermalGlowTex = createRadialGlowTexture(255, 148, 42, true, tracker);
    const rocketFlameTex = createFlamePlumeTexture(tracker);
    const bulletWakeTex = createBulletWakeTexture(tracker);
    const emberStreakTex = createEmberStreakTexture(tracker);
    const nightSkyTex = createNightSkyGradientTexture(tracker);

    // 0. Realistic Night Sky Dome + Starfield (always drawn first behind all transparent VFX)
    this.nightSkyMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: nightSkyTex,
        side: THREE.BackSide,
        transparent: false,
        depthWrite: false,
        fog: false,
      })
    );
    this.nightSkyDome = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(1650, 32, 20)),
      this.nightSkyMat
    );
    this.nightSkyDome.renderOrder = -100;
    this.nightSkyDome.visible = false;
    this.group.add(this.nightSkyDome);

    const starCount = 750;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = hash01(i * 11.7 + 1.3) * Math.PI * 2;
      const elevation = 0.05 + hash01(i * 19.1 + 4.7) * 0.44 * Math.PI;
      const r = 1480;
      starPositions[i * 3] = r * Math.cos(elevation) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.sin(elevation);
      starPositions[i * 3 + 2] = r * Math.cos(elevation) * Math.sin(theta);
    }
    const starGeo = tracker.trackGeo(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.nightStarMat = tracker.trackMat(
      new THREE.PointsMaterial({
        color: '#eaf2ff',
        size: 2.8,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        fog: false,
      })
    );
    this.nightStarField = new THREE.Points(starGeo, this.nightStarMat);
    this.nightStarField.renderOrder = -90;
    this.nightStarField.visible = false;
    this.group.add(this.nightStarField);

    // 1. Pooled Realistic Aerodynamic Ballistic Tracers (Tapered Projectile Core + Gradient Shock Wake + Nose Glint + Ember Streak)
    const corePts = [
      new THREE.Vector2(0.004, -0.50),
      new THREE.Vector2(0.022, -0.18),
      new THREE.Vector2(0.036, 0.28),
      new THREE.Vector2(0.026, 0.42),
      new THREE.Vector2(0.002, 0.50),
    ];
    const coreGeo = tracker.trackGeo(new THREE.LatheGeometry(corePts, 8));
    coreGeo.rotateX(Math.PI / 2);

    const haloPts = [
      new THREE.Vector2(0.008, -0.68),
      new THREE.Vector2(0.058, -0.26),
      new THREE.Vector2(0.118, 0.16),
      new THREE.Vector2(0.068, 0.42),
      new THREE.Vector2(0.012, 0.52),
    ];
    const haloGeo = tracker.trackGeo(new THREE.LatheGeometry(haloPts, 10));
    haloGeo.rotateX(Math.PI / 2);

    const tipGeo = tracker.trackGeo(new THREE.SphereGeometry(0.068, 8, 6));

    // Crossed longitudinal ember wake ribbon along -Z (visible cleanly from all camera angles)
    const wakePlaneA = new THREE.PlaneGeometry(0.46, 1.45);
    wakePlaneA.rotateX(Math.PI / 2);
    wakePlaneA.translate(0, 0, -0.45);
    const wakePlaneB = new THREE.PlaneGeometry(0.46, 1.45);
    wakePlaneB.rotateX(Math.PI / 2);
    wakePlaneB.rotateZ(Math.PI / 2);
    wakePlaneB.translate(0, 0, -0.45);
    // Merge both planes cleanly into one lightweight indexed geometry
    const posA = wakePlaneA.attributes.position.array as Float32Array;
    const uvA = wakePlaneA.attributes.uv.array as Float32Array;
    const idxA = wakePlaneA.index!.array;
    const posB = wakePlaneB.attributes.position.array as Float32Array;
    const uvB = wakePlaneB.attributes.uv.array as Float32Array;
    const idxB = wakePlaneB.index!.array;
    const wakeGeo = tracker.trackGeo(new THREE.BufferGeometry());
    const mergedPos = new Float32Array(posA.length + posB.length);
    mergedPos.set(posA, 0);
    mergedPos.set(posB, posA.length);
    const mergedUv = new Float32Array(uvA.length + uvB.length);
    mergedUv.set(uvA, 0);
    mergedUv.set(uvB, uvA.length);
    const vertOffset = posA.length / 3;
    const mergedIdx = new Uint16Array(idxA.length + idxB.length);
    mergedIdx.set(idxA, 0);
    for (let k = 0; k < idxB.length; k++) {
      mergedIdx[idxA.length + k] = idxB[k] + vertOffset;
    }
    wakeGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    wakeGeo.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
    wakeGeo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
    wakePlaneA.dispose();
    wakePlaneB.dispose();

    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const coreMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: bulletWakeTex,
          color: '#fffce8',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const haloMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: bulletWakeTex,
          color: '#ff7b1c',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const tipMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ffffff',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const wakeMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: emberStreakTex,
          color: '#ff962e',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );

      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      const tipMesh = new THREE.Mesh(tipGeo, tipMat);
      const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
      coreMesh.castShadow = false;
      haloMesh.castShadow = false;
      tipMesh.castShadow = false;
      wakeMesh.castShadow = false;

      const tg = new THREE.Group();
      tg.add(wakeMesh, haloMesh, coreMesh, tipMesh);
      tg.visible = false;
      this.group.add(tg);
      this.tracerVisuals.push({ group: tg, coreMesh, coreMat, haloMesh, haloMat, tipMesh, tipMat, wakeMesh, wakeMat });
    }

    // 2. Pooled Target Impact Thermal Sparks (soft radial flash + incandescent core, zero wireframe!)
    const sparkFlareGeo = tracker.trackGeo(new THREE.PlaneGeometry(2.2, 2.2));
    const sparkBurstGeo = tracker.trackGeo(new THREE.SphereGeometry(0.22, 8, 6));
    for (let i = 0; i < IMPACT_SPARK_POOL_SIZE; i++) {
      const flareMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: thermalGlowTex,
          color: '#ff9d2e',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      const sparksMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#fff6d6',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const flareMesh = new THREE.Mesh(sparkFlareGeo, flareMat);
      const sparksMesh = new THREE.Mesh(sparkBurstGeo, sparksMat);
      const sg = new THREE.Group();
      sg.add(flareMesh, sparksMesh);
      sg.visible = false;
      this.group.add(sg);
      this.impactSparkVisuals.push({ group: sg, flareMesh, flareMat, sparksMesh, sparksMat });
    }

    // 3. Hero Tank Guided Missile (Ultra-Realistic Multi-Part ATGM + Layered 3D Mach-Diamond Rocket Plume + Ember Trail)
    const missileBody = buildTacticalThermalMissileGroup(tracker, { activeEngine: true, scale: 1.55 });

    // Layered 3D supersonic rocket flame cones anchored flush at nozzle bell (z = -1.16) tapering aft (-Z).
    // ConeGeometry has base at -Y and apex at +Y; rotateX(-Math.PI / 2) maps base -> +Z (at nozzle), apex -> -Z (trailing aft).
    const makePlumeCone = (radius: number, len: number, colorHex: string, opacity: number) => {
      const geo = tracker.trackGeo(new THREE.ConeGeometry(radius, len, 14, 1, false));
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, -1.16 - len * 0.5);
      const mat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      return new THREE.Mesh(geo, mat);
    };

    const corePlumeCone = makePlumeCone(0.11, 1.75, '#fff9db', 0.94);
    const midPlumeCone = makePlumeCone(0.18, 2.95, '#ff9828', 0.62);
    const outerPlumeCone = makePlumeCone(0.28, 4.35, '#ff5912', 0.34);
    this.missileExhaustGroup.add(outerPlumeCone, midPlumeCone, corePlumeCone);
    this.missileExhaustCones.push(corePlumeCone, midPlumeCone, outerPlumeCone);

    // Bright Mach-diamond shock nodes inside the supersonic rocket exhaust
    const shockNodeGeo = tracker.trackGeo(new THREE.SphereGeometry(0.11, 10, 8));
    for (let i = 0; i < 4; i++) {
      const sMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: i === 0 ? '#ffffff' : i === 1 ? '#ffe49e' : '#ff9c33',
          transparent: true,
          opacity: 0.92 - i * 0.16,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const sm = new THREE.Mesh(shockNodeGeo, sMat);
      sm.position.z = -1.35 - i * 0.68;
      sm.scale.set(0.95 - i * 0.14, 0.95 - i * 0.14, 1.85);
      this.missileExhaustGroup.add(sm);
      this.missileExhaustSprites.push(sm);
    }

    const missileHaloMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: thermalGlowTex,
        color: '#ff8e24',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.missileGlowBillboard = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(3.6, 3.6)), missileHaloMat);
    this.missileGlowBillboard.position.z = -1.45;
    this.missileGroup.add(missileBody, this.missileExhaustGroup, this.missileGlowBillboard);
    this.missileGroup.visible = false;
    this.group.add(this.missileGroup);

    const missileTrailGeo = tracker.trackGeo(new THREE.SphereGeometry(0.32, 8, 6));
    for (let i = 0; i < 14; i++) {
      const mat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: i < 6 ? '#ff9d38' : '#d6a47e',
          transparent: true,
          opacity: i < 6 ? 0.42 : 0.22,
          blending: i < 6 ? THREE.AdditiveBlending : THREE.NormalBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const m = new THREE.Mesh(missileTrailGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.missileTrailMeshes.push({ mesh: m, mat });
    }

    // 4. 155mm Howitzer Artillery Shell (White-Hot Glowing Shell + Ionization Halo + Heat Contrail)
    const shellGeo = tracker.trackGeo(new THREE.ConeGeometry(0.32, 1.85, 10));
    shellGeo.rotateX(Math.PI / 2);
    const shellMat = tracker.trackMat(new THREE.MeshBasicMaterial({ color: '#fff8d9', fog: false }));
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);

    const shellGlowMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: fireballGlowTex,
        color: '#ff962e',
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.shellGlowBillboard = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(5.2, 5.2)), shellGlowMat);
    this.shellGroup.add(shellMesh, this.shellGlowBillboard);
    this.shellGroup.visible = false;
    this.group.add(this.shellGroup);

    const shellTrailGeo = tracker.trackGeo(new THREE.PlaneGeometry(1.6, 1.6));
    for (let i = 0; i < 10; i++) {
      const mat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: i < 4 ? thermalGlowTex : smokeTex,
          color: i < 4 ? '#ff8e32' : '#ffcf9e',
          transparent: true,
          opacity: 0.48,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      const m = new THREE.Mesh(shellTrailGeo, mat);
      m.visible = false;
      this.group.add(m);
      this.shellTrailMeshes.push({ mesh: m, mat });
    }

    // 5. Explosion Pool (Missile Impact + Howitzer Shell Impact)
    const makeExplosion = (smokeTint: number): ExplosionVisual => {
      const eg = new THREE.Group();
      eg.visible = false;

      const flashMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: flashGlowTex,
          color: '#fff7d6',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      const flashMesh = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(9.0, 9.0)), flashMat);

      const fireballMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: fireballGlowTex,
          color: '#ff701c',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      const fireballMesh = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.8, 2.8)), fireballMat);

      const shockMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ffd59a',
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const shockRing = new THREE.Mesh(tracker.trackGeo(new THREE.RingGeometry(0.84, 1.0, 28)), shockMat);
      shockRing.rotation.x = -Math.PI / 2;
      shockRing.position.y = 0.25;

      eg.add(flashMesh, fireballMesh, shockRing);

      const puffGeo = tracker.trackGeo(new THREE.PlaneGeometry(3.8, 3.8));
      const smokePuffs: ExplosionVisual['smokePuffs'] = [];
      for (let i = 0; i < 12; i++) {
        const pMat = tracker.trackMat(
          new THREE.MeshBasicMaterial({
            map: smokeTex,
            color: smokeTint,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const pm = new THREE.Mesh(puffGeo, pMat);
        eg.add(pm);
        const ang = (i / 12) * Math.PI * 2;
        smokePuffs.push({
          mesh: pm,
          mat: pMat,
          dir: new THREE.Vector3(Math.cos(ang) * 0.55, 0.95 + hash01(i * 4.3) * 0.85, Math.sin(ang) * 0.55),
          speed: 3.2 + hash01(i * 7.1) * 4.0,
        });
      }

      const debrisGeo = tracker.trackGeo(new THREE.BoxGeometry(0.45, 0.28, 0.35));
      const debrisMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#2b241f', roughness: 0.9 }));
      const debrisChunks: ExplosionVisual['debrisChunks'] = [];
      for (let i = 0; i < 10; i++) {
        const dm = new THREE.Mesh(debrisGeo, debrisMat);
        eg.add(dm);
        const ang = (i / 10) * Math.PI * 2 + 0.25;
        const speedHoriz = 4.0 + hash01(i * 9.3) * 8.0;
        debrisChunks.push({
          mesh: dm,
          vel: new THREE.Vector3(Math.cos(ang) * speedHoriz, 8.2 + hash01(i * 5.2) * 8.0, Math.sin(ang) * speedHoriz),
          rotSpeed: new THREE.Vector3(4 + (i % 3), 5 + (i % 4), 3 + (i % 2)),
        });
      }

      this.group.add(eg);
      return {
        group: eg,
        flashMesh,
        flashMat,
        fireballMesh,
        fireballMat,
        shockRing,
        shockMat,
        smokePuffs,
        debrisChunks,
      };
    };

    for (let e = 0; e < EXPLOSION_POOL_SIZE; e++) {
      this.explosionVisuals.push(makeExplosion(e % 2 === 0 ? 0x221f1d : 0x282320));
    }

    // 6. Smoke Plumes
    const buildPlume = (count: number, colorHex: number): PlumeSpritePool => {
      const geo = tracker.trackGeo(new THREE.PlaneGeometry(1.0, 1.0));
      const sprites: PlumeSpritePool['sprites'] = [];
      for (let i = 0; i < count; i++) {
        const mat = tracker.trackMat(
          new THREE.MeshBasicMaterial({
            map: smokeTex,
            color: colorHex,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const mesh = new THREE.Mesh(geo, mat);
        mesh.visible = false;
        this.group.add(mesh);
        sprites.push({
          mesh,
          mat,
          phase: i / count,
          driftX: (hash01(i * 3.1 + 11) - 0.35) * 1.4,
          driftZ: (hash01(i * 5.9 + 17) - 0.5) * 1.2,
        });
      }
      return { sprites };
    };

    this.howitzerSmokePlume = buildPlume(8, 0x9b9e99);
    this.missileImpactPlume = buildPlume(10, 0x3b3735);

    // 7. Night Lighting + Moving Thermal Projectile Light + Explosion Light + Stryker Muzzle Light
    this.nightMoonLight = new THREE.DirectionalLight('#92baff', 0);
    this.nightMoonLight.castShadow = false;
    this.nightMoonLight.position.set(-280, 260, -220);
    this.nightMoonLight.target.position.set(0, 0, 0);
    this.group.add(this.nightMoonLight, this.nightMoonLight.target);

    this.nightHemiLight = new THREE.HemisphereLight('#244378', '#0e1412', 0);
    this.group.add(this.nightHemiLight);

    this.projectilePointLight = new THREE.PointLight('#ff932c', 0, 95, 1.25);
    this.group.add(this.projectilePointLight);

    this.burstPointLight = new THREE.PointLight('#ff8426', 0, 110, 1.25);
    this.group.add(this.burstPointLight);

    this.strykerMuzzleLight = new THREE.PointLight('#ffa238', 0, 60, 1.35);
    this.group.add(this.strykerMuzzleLight);

    // 8. Dedicated Howitzer Muzzle Blast Thermal Flare & Jet Cone (dramatic ignition from low angle)
    this.howitzerBlastMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: fireballGlowTex,
        color: '#ffae38',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.howitzerBlastBillboard = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(11.0, 11.0)),
      this.howitzerBlastMat
    );
    this.howitzerBlastGroup.add(this.howitzerBlastBillboard);
    const jetGeo = tracker.trackGeo(new THREE.PlaneGeometry(3.8, 3.8));
    for (let i = 0; i < 4; i++) {
      const jMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: i === 0 ? flashGlowTex : fireballGlowTex,
          color: i === 0 ? '#fff4cc' : '#ff942e',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      const jm = new THREE.Mesh(jetGeo, jMat);
      const dist = 0.8 + i * 1.45;
      const scale = 1.0 + i * 0.42;
      jm.position.z = dist;
      jm.scale.setScalar(scale);
      this.howitzerBlastGroup.add(jm);
      this.howitzerBlastJets.push({ mesh: jm, mat: jMat, dist, scale });
    }
    this.howitzerBlastGroup.visible = false;
    this.group.add(this.howitzerBlastGroup);
    void rocketFlameTex;
  }

  private findAncestorScene(): THREE.Scene | null {
    let cur: THREE.Object3D | null = this.group.parent;
    while (cur) {
      if ((cur as THREE.Scene).isScene) {
        return cur as THREE.Scene;
      }
      cur = cur.parent;
    }
    return null;
  }

  private isInsideExclusionRoot(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur === this.group || (this.exclusionRoot && cur === this.exclusionRoot)) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  private ensureBaselineCaptured(): SavedSceneLightingBaseline | null {
    if (this.savedBaseline) return this.savedBaseline;
    const scene = this.findAncestorScene();
    if (!scene) return null;

    const externalLights: SavedSceneLightingBaseline['externalLights'] = [];
    const checkpointObjects: SavedSceneLightingBaseline['checkpointObjects'] = [];
    scene.traverse((obj) => {
      if ((obj as THREE.Light).isLight && !this.isInsideExclusionRoot(obj)) {
        const light = obj as THREE.Light;
        externalLights.push({ light, intensity: light.intensity });
      }
      if (obj.name.startsWith('element-checkpoint-') && !this.isInsideExclusionRoot(obj)) {
        checkpointObjects.push({ obj, visible: obj.visible });
      }
    });

    const bg =
      scene.background instanceof THREE.Color
        ? scene.background.clone()
        : scene.background ?? null;

    let fogColor: THREE.Color | null = null;
    let fogDensity: number | null = null;
    let fogNear: number | null = null;
    let fogFar: number | null = null;
    if (scene.fog instanceof THREE.FogExp2) {
      fogColor = scene.fog.color.clone();
      fogDensity = scene.fog.density;
    } else if (scene.fog instanceof THREE.Fog) {
      fogColor = scene.fog.color.clone();
      fogNear = scene.fog.near;
      fogFar = scene.fog.far;
    }

    this.savedBaseline = {
      scene,
      background: bg,
      fogColor,
      fogDensity,
      fogNear,
      fogFar,
      environmentIntensity: scene.environmentIntensity ?? 1,
      externalLights,
      checkpointObjects,
    };
    return this.savedBaseline;
  }

  private applySceneNightAtmosphere(nightStrength: number): void {
    const baseline = this.ensureBaselineCaptured();
    if (!baseline) return;
    const scene = baseline.scene;

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(this.nightSkyColor);
    } else {
      scene.background = this.nightSkyColor.clone();
    }

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(this.nightFogColor);
      scene.fog.density = 0.00105;
    } else if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(this.nightFogColor);
    }

    const extScale = lerp(1.0, 0.14, nightStrength);
    for (let i = 0; i < baseline.externalLights.length; i++) {
      const entry = baseline.externalLights[i];
      entry.light.intensity = entry.intensity * extScale;
    }
    scene.environmentIntensity = lerp(baseline.environmentIntensity, 0.18, nightStrength);

    // Hide peacetime checkpoints during night battle so Main Bridge stays unobstructed for combat
    for (let i = 0; i < baseline.checkpointObjects.length; i++) {
      baseline.checkpointObjects[i].obj.visible = false;
    }
  }

  public restoreSceneLighting(): void {
    if (this.savedBaseline) {
      const b = this.savedBaseline;
      if (b.background instanceof THREE.Color) {
        if (b.scene.background instanceof THREE.Color) {
          b.scene.background.copy(b.background);
        } else {
          b.scene.background = b.background.clone();
        }
      } else {
        b.scene.background = b.background;
      }

      if (b.scene.fog instanceof THREE.FogExp2 && b.fogColor && b.fogDensity !== null) {
        b.scene.fog.color.copy(b.fogColor);
        b.scene.fog.density = b.fogDensity;
      } else if (b.scene.fog instanceof THREE.Fog && b.fogColor && b.fogNear !== null && b.fogFar !== null) {
        b.scene.fog.color.copy(b.fogColor);
        b.scene.fog.near = b.fogNear;
        b.scene.fog.far = b.fogFar;
      }

      b.scene.environmentIntensity = b.environmentIntensity;
      for (let i = 0; i < b.externalLights.length; i++) {
        const entry = b.externalLights[i];
        entry.light.intensity = entry.intensity;
      }
      for (let i = 0; i < b.checkpointObjects.length; i++) {
        const cp = b.checkpointObjects[i];
        cp.obj.visible = cp.visible;
      }
      this.savedBaseline = null;
    }

    this.nightSkyDome.visible = false;
    this.nightStarField.visible = false;
    this.nightMoonLight.intensity = 0;
    this.nightHemiLight.intensity = 0;
    this.projectilePointLight.intensity = 0;
    this.burstPointLight.intensity = 0;
    this.strykerMuzzleLight.intensity = 0;
  }

  private updateExplosionVisual(vis: ExplosionVisual, ex: NightExplosionState, camPos: THREE.Vector3): void {
    vis.group.visible = ex.active;
    if (!ex.active) return;

    vis.group.position.set(ex.center.x, ex.center.y, ex.center.z);

    vis.flashMesh.visible = ex.flashStrength > 0.02;
    if (vis.flashMesh.visible) {
      vis.flashMesh.scale.setScalar(0.95 + (1 - ex.flashStrength) * 2.1);
      vis.flashMesh.lookAt(camPos);
      vis.flashMat.opacity = ex.flashStrength * 0.94;
    }

    vis.fireballMesh.visible = ex.fireballOpacity > 0.02;
    if (vis.fireballMesh.visible) {
      vis.fireballMesh.scale.setScalar(ex.fireballScale * 0.95);
      vis.fireballMesh.position.y = ex.fireballScale * 0.44;
      vis.fireballMesh.lookAt(camPos);
      vis.fireballMat.opacity = Math.min(0.95, ex.fireballOpacity * 0.92);
    }

    vis.shockRing.visible = ex.shockwaveOpacity > 0.02;
    if (vis.shockRing.visible) {
      vis.shockRing.scale.setScalar(ex.shockwaveScale);
      vis.shockMat.opacity = ex.shockwaveOpacity * 0.38;
    }

    for (let i = 0; i < vis.smokePuffs.length; i++) {
      const p = vis.smokePuffs[i];
      p.mesh.visible = ex.smokeIntensity > 0.02;
      if (p.mesh.visible) {
        const dist = ex.age * p.speed;
        p.mesh.position.set(p.dir.x * dist * 0.55, p.dir.y * dist * 0.82 + 1.1, p.dir.z * dist * 0.55);
        p.mesh.lookAt(camPos);
        p.mesh.scale.setScalar(0.95 + Math.min(3.4, ex.age * 0.62));
        p.mat.opacity = ex.smokeIntensity * 0.62;
      }
    }

    const g = 9.81;
    const tDebris = ex.debrisProgress * 2.3;
    for (let i = 0; i < vis.debrisChunks.length; i++) {
      const d = vis.debrisChunks[i];
      const py = d.vel.y * tDebris - 0.5 * g * tDebris * tDebris;
      d.mesh.visible = ex.debrisProgress > 0.01 && ex.debrisProgress < 0.98 && py >= -0.2;
      if (d.mesh.visible) {
        d.mesh.position.set(d.vel.x * tDebris, Math.max(0.1, py + 0.4), d.vel.z * tDebris);
        d.mesh.rotation.set(d.rotSpeed.x * tDebris, d.rotSpeed.y * tDebris, d.rotSpeed.z * tDebris);
      }
    }
  }

  private updatePlume(
    plume: PlumeSpritePool,
    originX: number,
    originY: number,
    originZ: number,
    t: number,
    strength: number,
    baseScale: number,
    maxHeight: number,
    camPos: THREE.Vector3
  ): void {
    for (let i = 0; i < plume.sprites.length; i++) {
      const s = plume.sprites[i];
      if (strength <= 0.02) {
        s.mesh.visible = false;
        continue;
      }
      s.mesh.visible = true;
      const u = ((t * 0.28 + s.phase) % 1 + 1) % 1;
      const py = originY + u * maxHeight;
      const px = originX + s.driftX * u * maxHeight * 0.3;
      const pz = originZ + s.driftZ * u * maxHeight * 0.3;
      s.mesh.position.set(px, py, pz);
      s.mesh.lookAt(camPos);
      const scale = baseScale * (0.65 + u * 2.2);
      s.mesh.scale.setScalar(scale);
      s.mat.opacity = Math.sin(u * Math.PI) * 0.52 * strength;
    }
  }

  public evaluate(
    state: NightBattleFrameState,
    worldOffsetToLocal: (wx: number, wy: number, wz: number, out: THREE.Vector3) => void
  ): void {
    const t = state.timeSeconds;
    const locs = getNightBattleKeyLocations();

    // Camera local coordinates for billboard facing
    worldOffsetToLocal(state.camera.position.x, state.camera.position.y, state.camera.position.z, this.tmpVecB);

    const isBridgeFinalBattle =
      state.scene.id === '04-bridge-clashes' ||
      state.scene.id === '05-stryker-target-hits' ||
      state.scene.id === '06-stryker-reload-resume' ||
      state.scene.id === '07-river-finale';

    // 1. Sleek Aerodynamic Thermal Bullets & Tracers (tapered hot slug + supersonic wake + tip glint + ember ribbon)
    for (let i = 0; i < this.tracerVisuals.length; i++) {
      const tv = this.tracerVisuals[i];
      const ts = state.tracers[i];
      if (!ts || !ts.active || ts.intensity <= 0.02) {
        tv.group.visible = false;
        continue;
      }
      tv.group.visible = true;
      const wx = lerp(ts.start.x, ts.end.x, ts.progress);
      const wy = lerp(ts.start.y, ts.end.y, ts.progress);
      const wz = lerp(ts.start.z, ts.end.z, ts.progress);
      worldOffsetToLocal(wx, wy, wz, this.tmpVecA);
      worldOffsetToLocal(ts.end.x, ts.end.y, ts.end.z, this.tmpVecC);
      tv.group.position.copy(this.tmpVecA);
      tv.group.lookAt(this.tmpVecC);

      const lengthScale = ts.kind === 'tank-shell' ? 10.5 : ts.kind === 'autocannon' ? 6.4 : 4.8;
      const widthScale = ts.kind === 'tank-shell' ? 1.35 : ts.kind === 'autocannon' ? 0.92 : 0.68;
      const heatBoost = 0.88 + ts.heat * 0.48;

      tv.coreMesh.scale.set(widthScale, widthScale, lengthScale);
      tv.haloMesh.scale.set(widthScale * heatBoost, widthScale * heatBoost, lengthScale * 1.15);
      tv.tipMesh.position.set(0, 0, lengthScale * 0.44);
      tv.tipMesh.scale.setScalar(widthScale * (0.95 + ts.heat * 0.4));

      tv.coreMat.color.set(ts.heat > 0.88 ? '#ffffff' : '#fff5c8');
      tv.coreMat.opacity = clamp01(ts.intensity * 1.0);
      tv.haloMat.color.set(ts.colorType === 'red' ? '#ff3c14' : '#ff8c24');
      tv.haloMat.opacity = clamp01(ts.intensity * ts.heat * 0.92);
      tv.tipMat.color.set(ts.colorType === 'red' ? '#ffd7c2' : '#fffdf0');
      tv.tipMat.opacity = clamp01(ts.intensity * 0.96);

      const showEmberWake = isBridgeFinalBattle || ts.kind === 'autocannon' || ts.kind === 'tank-shell';
      tv.wakeMesh.visible = showEmberWake;
      if (showEmberWake) {
        const shimmer = 0.86 + 0.14 * Math.sin(t * 36 + i * 2.1);
        tv.wakeMesh.scale.set(
          widthScale * (isBridgeFinalBattle && ts.kind === 'autocannon' ? 1.45 : 1.05),
          widthScale * (isBridgeFinalBattle && ts.kind === 'autocannon' ? 1.45 : 1.05),
          lengthScale * (isBridgeFinalBattle && ts.kind === 'autocannon' ? 1.35 : 0.95)
        );
        tv.wakeMesh.rotation.z = (i * 0.73 + t * 2.2) % Math.PI;
        tv.wakeMat.color.set(ts.colorType === 'red' ? '#ff4f1e' : '#ffaa3b');
        tv.wakeMat.opacity = clamp01(
          ts.intensity * ts.heat * shimmer * (isBridgeFinalBattle && ts.kind === 'autocannon' ? 0.82 : 0.54)
        );
      }
    }

    // 2. Target Impact Thermal Sparks (where Stryker bullets & heavy rounds slam into targets)
    for (let i = 0; i < this.impactSparkVisuals.length; i++) {
      const sv = this.impactSparkVisuals[i];
      const sp = state.impactSparks[i];
      if (!sp || !sp.active || sp.strength <= 0.02) {
        sv.group.visible = false;
        continue;
      }
      sv.group.visible = true;
      worldOffsetToLocal(sp.position.x, sp.position.y, sp.position.z, this.tmpVecA);
      sv.group.position.copy(this.tmpVecA);

      sv.flareMesh.lookAt(this.tmpVecB);
      sv.flareMesh.scale.setScalar(sp.scale * 1.35 * (0.75 + (1 - sp.strength) * 1.1));
      sv.flareMat.opacity = clamp01(sp.strength * 0.96);

      sv.sparksMesh.scale.setScalar(sp.scale * 0.85 * (0.6 + sp.strength * 0.8));
      sv.sparksMat.opacity = clamp01(sp.strength * 0.95);
    }

    // 3. Hero Tank Missile + Thermal Thruster + Ember Contrail
    const missile = state.tankMissile;
    this.missileGroup.visible = missile.active;
    if (missile.active) {
      worldOffsetToLocal(missile.position.x, missile.position.y, missile.position.z, this.tmpVecA);
      this.missileGroup.position.copy(this.tmpVecA);
      this.tmpDir.set(missile.velocityDir.x, missile.velocityDir.y, missile.velocityDir.z).normalize();
      this.tmpVecC.copy(this.tmpVecA).add(this.tmpDir);
      this.missileGroup.lookAt(this.tmpVecC);
      const pulse = 0.94 + Math.sin(t * 48) * 0.14;
      for (let i = 0; i < this.missileExhaustCones.length; i++) {
        this.missileExhaustCones[i].scale.set(1.0 + Math.sin(t * 62 + i) * 0.08, 1.0 + Math.cos(t * 58 + i) * 0.08, pulse);
      }
      for (let i = 0; i < this.missileExhaustSprites.length; i++) {
        const es = this.missileExhaustSprites[i];
        es.scale.set((0.95 - i * 0.14) * pulse, (0.95 - i * 0.14) * pulse, 1.85 * pulse);
      }
      this.missileGlowBillboard.lookAt(this.tmpVecB);

      for (let i = 0; i < this.missileTrailMeshes.length; i++) {
        const tm = this.missileTrailMeshes[i];
        tm.mesh.visible = true;
        const backDist = 3.2 + i * 1.45;
        tm.mesh.position.set(
          this.tmpVecA.x - this.tmpDir.x * backDist,
          this.tmpVecA.y - this.tmpDir.y * backDist,
          this.tmpVecA.z - this.tmpDir.z * backDist
        );
        tm.mesh.scale.setScalar(0.6 + i * 0.14);
        tm.mat.opacity = Math.max(0.05, (1 - i / this.missileTrailMeshes.length) * (i < 6 ? 0.45 : 0.24));
      }
    } else {
      for (let i = 0; i < this.missileTrailMeshes.length; i++) {
        this.missileTrailMeshes[i].mesh.visible = false;
      }
    }

    // 4. 155mm Howitzer Artillery Shell + Thermal Ionization Glow + Contrail
    const shell = state.artilleryShell;
    this.shellGroup.visible = shell.active;
    if (shell.active) {
      worldOffsetToLocal(shell.position.x, shell.position.y, shell.position.z, this.tmpVecA);
      this.shellGroup.position.copy(this.tmpVecA);
      this.tmpDir.set(shell.velocityDir.x, shell.velocityDir.y, shell.velocityDir.z).normalize();
      this.tmpVecC.copy(this.tmpVecA).add(this.tmpDir);
      this.shellGroup.lookAt(this.tmpVecC);
      this.shellGlowBillboard.lookAt(this.tmpVecB);

      for (let i = 0; i < this.shellTrailMeshes.length; i++) {
        const tm = this.shellTrailMeshes[i];
        tm.mesh.visible = true;
        const backDist = 1.2 + i * 1.9;
        tm.mesh.position.set(
          this.tmpVecA.x - this.tmpDir.x * backDist,
          this.tmpVecA.y - this.tmpDir.y * backDist,
          this.tmpVecA.z - this.tmpDir.z * backDist
        );
        tm.mesh.lookAt(this.tmpVecB);
        tm.mesh.scale.setScalar(Math.max(0.35, 1.25 - i * 0.09));
        tm.mat.opacity = Math.max(0.1, (1 - i / this.shellTrailMeshes.length) * 0.65);
      }
    } else {
      for (let i = 0; i < this.shellTrailMeshes.length; i++) {
        this.shellTrailMeshes[i].mesh.visible = false;
      }
    }

    // 5. Explosions + Smoke Plumes
    for (let i = 0; i < this.explosionVisuals.length; i++) {
      const ex = state.explosions[i];
      if (ex) {
        this.updateExplosionVisual(this.explosionVisuals[i], ex, this.tmpVecB);
      }
    }

    this.updatePlume(
      this.howitzerSmokePlume,
      locs.howitzerPos.x + Math.sin(locs.howitzerYaw) * 4.4,
      locs.howitzerPos.y + 4.9,
      locs.howitzerPos.z + Math.cos(locs.howitzerYaw) * 4.4,
      t,
      state.atmosphere.howitzerSmokeStrength,
      3.0,
      11,
      this.tmpVecB
    );
    this.updatePlume(
      this.missileImpactPlume,
      locs.southRightTankPos.x,
      locs.southRightTankPos.y + 1.5,
      locs.southRightTankPos.z,
      t,
      state.atmosphere.missileImpactSmokeStrength,
      3.6,
      16,
      this.tmpVecB
    );

    // 6. Realistic Night Atmosphere
    const atm = state.atmosphere;
    this.applySceneNightAtmosphere(atm.nightStrength);

    this.nightSkyDome.visible = true;
    this.nightSkyMat.opacity = 1.0;
    this.nightStarField.visible = true;
    this.nightStarMat.opacity = 0.95;
    this.nightMoonLight.intensity = 1.95;
    this.nightHemiLight.intensity = 1.15;

    // 7. Howitzer Muzzle Blast Thermal Plume (lights barrel & sky on sudden shot)
    const howitzerState = state.vehicles.find((v) => v.id === 'north-howitzer-hero');
    const hBlastStrength = howitzerState?.muzzleFlash ?? 0;
    if (hBlastStrength > 0.04) {
      const elev = howitzerState!.barrelElev;
      const yaw = howitzerState!.yaw;
      const fwdReach = 0.27 + Math.cos(elev) * 5.52;
      const muzzleY = locs.howitzerPos.y + 1.48 + Math.sin(elev) * 5.52;
      const mx = locs.howitzerPos.x + Math.sin(yaw) * fwdReach;
      const mz = locs.howitzerPos.z + Math.cos(yaw) * fwdReach;

      worldOffsetToLocal(mx, muzzleY, mz, this.tmpVecA);
      this.howitzerBlastGroup.visible = true;
      this.howitzerBlastGroup.position.copy(this.tmpVecA);
      this.tmpDir.set(Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev)).normalize();
      this.tmpVecC.copy(this.tmpVecA).add(this.tmpDir);
      this.howitzerBlastGroup.lookAt(this.tmpVecC);
      this.howitzerBlastGroup.scale.setScalar(0.8 + (1 - hBlastStrength) * 0.85);
      this.howitzerBlastBillboard.lookAt(this.tmpVecB);
      this.howitzerBlastMat.opacity = clamp01(hBlastStrength * 0.98);
      for (let i = 0; i < this.howitzerBlastJets.length; i++) {
        const j = this.howitzerBlastJets[i];
        j.mesh.lookAt(this.tmpVecB);
        j.mat.opacity = clamp01(hBlastStrength * (0.94 - i * 0.16));
      }
    } else {
      this.howitzerBlastGroup.visible = false;
    }

    // 8. Moving Dynamic Thermal Light on Active Missile or Artillery Shell
    if (missile.active) {
      worldOffsetToLocal(missile.position.x, missile.position.y, missile.position.z, this.tmpVecA);
      this.projectilePointLight.position.copy(this.tmpVecA);
      this.projectilePointLight.color.set('#ff922b');
      this.projectilePointLight.intensity = 38;
    } else if (shell.active) {
      worldOffsetToLocal(shell.position.x, shell.position.y, shell.position.z, this.tmpVecA);
      this.projectilePointLight.position.copy(this.tmpVecA);
      this.projectilePointLight.color.set('#ffa33d');
      this.projectilePointLight.intensity = 45;
    } else {
      this.projectilePointLight.intensity = 0;
    }

    // 9. Explosion Flash PointLight (or Howitzer muzzle blast flash)
    let activeExplosion: NightExplosionState | null = null;
    for (let i = 0; i < state.explosions.length; i++) {
      const ex = state.explosions[i];
      if (ex.active && (ex.flashStrength > 0.05 || ex.fireballOpacity > 0.15)) {
        activeExplosion = ex;
        break;
      }
    }
    if (activeExplosion) {
      this.burstPointLight.position.set(
        activeExplosion.center.x,
        activeExplosion.center.y + 5.5,
        activeExplosion.center.z
      );
      this.burstPointLight.intensity =
        activeExplosion.flashStrength * 48 + activeExplosion.fireballOpacity * 24;
    } else if (hBlastStrength > 0.04) {
      this.burstPointLight.position.set(
        locs.howitzerPos.x + Math.sin(locs.howitzerYaw) * 4.5,
        locs.howitzerPos.y + 5.2,
        locs.howitzerPos.z + Math.cos(locs.howitzerYaw) * 4.5
      );
      this.burstPointLight.intensity = hBlastStrength * 52;
    } else {
      this.burstPointLight.intensity = 0;
    }

    // 10. Stryker Muzzle Illumination When Firing on Main Bridge
    const strykerState = state.vehicles.find((v) => v.id === 'north-stryker-bridge');
    if (strykerState && strykerState.muzzleFlash > 0.06) {
      this.strykerMuzzleLight.position.set(
        strykerState.position.x + Math.sin(strykerState.yaw) * 3.2,
        strykerState.position.y + 2.7,
        strykerState.position.z + Math.cos(strykerState.yaw) * 3.2
      );
      this.strykerMuzzleLight.intensity = strykerState.muzzleFlash * 24;
    } else {
      this.strykerMuzzleLight.intensity = 0;
    }
  }
}
