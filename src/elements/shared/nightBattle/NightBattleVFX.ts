import * as THREE from 'three';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { clamp01, lerp } from '../AnimationCore';
import { ElementResourceTracker } from '../materialUtils';
import {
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
  grad.addColorStop(0.0, 'rgba(255, 250, 220, 0.96)');
  grad.addColorStop(0.28, 'rgba(255, 175, 58, 0.82)');
  grad.addColorStop(0.68, 'rgba(255, 96, 22, 0.34)');
  grad.addColorStop(1.0, 'rgba(255, 64, 12, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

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
    const nightSkyTex = createNightSkyGradientTexture(tracker);

    // 0. Realistic Night Sky Dome + Starfield
    this.nightSkyMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: nightSkyTex,
        side: THREE.BackSide,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        fog: false,
      })
    );
    this.nightSkyDome = new THREE.Mesh(
      tracker.trackGeo(new THREE.SphereGeometry(1650, 32, 20)),
      this.nightSkyMat
    );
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
    this.nightStarField.visible = false;
    this.group.add(this.nightStarField);

    // 1. Pooled Two-Layer Superheated Thermal Bullets / Tracers
    //    Core: white-hot incandescent core | Halo: fiery orange/red thermal aura
    const coreGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.055, 0.025, 1.0, 6));
    coreGeo.rotateX(Math.PI / 2);
    const haloGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.05, 1.25, 8));
    haloGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const coreMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#fffbe6',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const haloMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ff701c',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      coreMesh.castShadow = false;
      haloMesh.castShadow = false;

      const tg = new THREE.Group();
      tg.add(haloMesh, coreMesh);
      tg.visible = false;
      this.group.add(tg);
      this.tracerVisuals.push({ group: tg, coreMesh, coreMat, haloMesh, haloMat });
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

    // 3. Hero Tank Guided Missile (Thermal Rocket Body + White-Hot Plume + Thermal Glow + Ember Trail)
    const missileBodyGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 1.55, 10));
    missileBodyGeo.rotateX(Math.PI / 2);
    const missileBodyMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e5e7eb',
        emissive: '#ff6b1a',
        emissiveIntensity: 0.9,
        roughness: 0.35,
        metalness: 0.65,
      })
    );
    const missileBody = new THREE.Mesh(missileBodyGeo, missileBodyMat);

    // Soft multi-sprite rocket exhaust plume (zero polygon edges from any view angle)
    const exhaustSpriteGeo = tracker.trackGeo(new THREE.PlaneGeometry(1.6, 1.6));
    for (let i = 0; i < 4; i++) {
      const eMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: i === 0 ? flashGlowTex : fireballGlowTex,
          color: i === 0 ? '#fff6d0' : '#ff922b',
          transparent: true,
          opacity: 0.94 - i * 0.16,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          fog: false,
        })
      );
      const em = new THREE.Mesh(exhaustSpriteGeo, eMat);
      em.position.z = -0.85 - i * 0.72;
      em.scale.setScalar(1.0 + i * 0.25);
      this.missileExhaustGroup.add(em);
      this.missileExhaustSprites.push(em);
    }

    const missileHaloMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: thermalGlowTex,
        color: '#ff8e24',
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.missileGlowBillboard = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(5.6, 5.6)), missileHaloMat);
    this.missileGroup.add(missileBody, this.missileExhaustGroup, this.missileGlowBillboard);
    this.missileGroup.visible = false;
    this.group.add(this.missileGroup);

    const missileTrailGeo = tracker.trackGeo(new THREE.PlaneGeometry(2.35, 2.35));
    for (let i = 0; i < 10; i++) {
      const mat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: i < 5 ? fireballGlowTex : smokeTex,
          color: i < 5 ? '#ffa43d' : '#ffd2a6',
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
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

      const puffGeo = tracker.trackGeo(new THREE.SphereGeometry(1.5, 9, 8));
      const smokePuffs: ExplosionVisual['smokePuffs'] = [];
      for (let i = 0; i < 12; i++) {
        const pMat = tracker.trackMat(
          new THREE.MeshBasicMaterial({
            color: smokeTint,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          })
        );
        const pm = new THREE.Mesh(puffGeo, pMat);
        eg.add(pm);
        const ang = (i / 12) * Math.PI * 2;
        smokePuffs.push({
          mesh: pm,
          mat: pMat,
          dir: new THREE.Vector3(Math.cos(ang) * 0.55, 0.95 + hash01(i * 4.3) * 0.85, Math.sin(ang) * 0.55),
          speed: 3.6 + hash01(i * 7.1) * 4.5,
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

    this.explosionVisuals.push(makeExplosion(0x221f1d), makeExplosion(0x26221f));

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
        p.mesh.scale.setScalar(1.0 + Math.min(4.4, ex.age * 0.72));
        p.mat.opacity = ex.smokeIntensity * 0.74;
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

    // 1. Two-Layer Superheated Thermal Bullets & Tracers (white-hot core + glowing thermal heat wake)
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

      const lengthScale = ts.kind === 'tank-shell' ? 11.0 : ts.kind === 'autocannon' ? 7.2 : 5.2;
      const widthScale = ts.kind === 'tank-shell' ? 1.55 : ts.kind === 'autocannon' ? 1.1 : 0.78;
      const heatBoost = 0.92 + ts.heat * 0.55;

      tv.coreMesh.scale.set(widthScale * 0.88, widthScale * 0.88, lengthScale);
      tv.haloMesh.scale.set(widthScale * heatBoost, widthScale * heatBoost, lengthScale * 1.15);

      tv.coreMat.color.set(ts.heat > 0.88 ? '#ffffff' : '#fff5c8');
      tv.coreMat.opacity = clamp01(ts.intensity * 1.0);
      tv.haloMat.color.set(ts.colorType === 'red' ? '#ff4218' : '#ff9022');
      tv.haloMat.opacity = clamp01(ts.intensity * ts.heat * 0.92);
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
      for (let i = 0; i < this.missileExhaustSprites.length; i++) {
        const es = this.missileExhaustSprites[i];
        es.lookAt(this.tmpVecB);
        es.scale.setScalar((1.0 + i * 0.28) * pulse);
      }
      this.missileGlowBillboard.lookAt(this.tmpVecB);

      for (let i = 0; i < this.missileTrailMeshes.length; i++) {
        const tm = this.missileTrailMeshes[i];
        tm.mesh.visible = true;
        const backDist = 1.6 + i * 2.1;
        tm.mesh.position.set(
          this.tmpVecA.x - this.tmpDir.x * backDist,
          this.tmpVecA.y - this.tmpDir.y * backDist,
          this.tmpVecA.z - this.tmpDir.z * backDist
        );
        tm.mesh.lookAt(this.tmpVecB);
        tm.mesh.scale.setScalar(Math.max(0.35, 1.35 - i * 0.1));
        tm.mat.opacity = Math.max(0.12, (1 - i / this.missileTrailMeshes.length) * 0.72);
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
