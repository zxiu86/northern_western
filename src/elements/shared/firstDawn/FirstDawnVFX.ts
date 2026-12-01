import * as THREE from 'three';
import { createCanvas2D, getCanvas2DContext } from '../../../world/canvasUtils';
import { clamp01, lerp } from '../AnimationCore';
import { ElementResourceTracker } from '../materialUtils';
import {
  ExplosionState,
  FirstDawnFrameState,
  TRACER_POOL_SIZE,
  getFirstDawnKeyLocations,
  hash01,
} from './FirstDawnTimeline';

interface TracerVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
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
  sprites: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number; driftX: number; driftZ: number; riseSpeed: number }>;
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
    const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 200]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tracker.trackTex(tex);
  }
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${r},${g},${b},${softEdge ? '0.85' : '1.0'})`);
  grad.addColorStop(0.42, `rgba(${r},${g},${b},${softEdge ? '0.45' : '0.6'})`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

function createSunriseGlowTexture(tracker: ElementResourceTracker): THREE.Texture {
  const size = 256;
  const canvas = createCanvas2D(size, size);
  const ctx = getCanvas2DContext(canvas);
  if (!canvas || !ctx) {
    const tex = new THREE.DataTexture(new Uint8Array([255, 168, 72, 220]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tracker.trackTex(tex);
  }
  const grad = ctx.createRadialGradient(size / 2, size * 0.56, 6, size / 2, size * 0.56, size * 0.48);
  grad.addColorStop(0, 'rgba(255, 228, 152, 0.98)');
  grad.addColorStop(0.18, 'rgba(255, 168, 66, 0.90)');
  grad.addColorStop(0.48, 'rgba(248, 124, 42, 0.52)');
  grad.addColorStop(0.78, 'rgba(232, 108, 52, 0.18)');
  grad.addColorStop(1, 'rgba(232, 108, 52, 0)');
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
  grad.addColorStop(0.0, '#020612');
  grad.addColorStop(0.45, '#050c1e');
  grad.addColorStop(0.78, '#0b1830');
  grad.addColorStop(1.0, '#09111f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tracker.trackTex(tex);
}

export class FirstDawnVFXSystem {
  public readonly group = new THREE.Group();

  private readonly tracerVisuals: TracerVisual[] = [];
  private readonly shellGroup = new THREE.Group();
  private readonly shellTrailMeshes: THREE.Mesh[] = [];
  private readonly bridgeExplosionVis: ExplosionVisual;
  private readonly secondaryExplosionVis: ExplosionVisual[] = [];

  private readonly bridgeWreckPlume: PlumeSpritePool;
  private readonly m109SmokePlume: PlumeSpritePool;
  private readonly humveeSmokePlume: PlumeSpritePool;
  private readonly humveeEmbers: Array<{ mesh: THREE.Mesh; phase: number; dx: number; dz: number }>;

  private readonly nightSkyDome: THREE.Mesh;
  private readonly nightSkyMat: THREE.MeshBasicMaterial;
  private readonly nightStarField: THREE.Points;
  private readonly nightStarMat: THREE.PointsMaterial;
  private readonly nightMoonLight: THREE.DirectionalLight;
  private readonly nightHemiLight: THREE.HemisphereLight;
  private readonly sunriseSunLight: THREE.DirectionalLight;
  private readonly sunriseHemiLight: THREE.HemisphereLight;
  private readonly burstPointLight: THREE.PointLight;
  private readonly horizonGlowPlane: THREE.Mesh;
  private readonly horizonGlowMat: THREE.MeshBasicMaterial;
  private readonly horizonBandPlane: THREE.Mesh;
  private readonly horizonBandMat: THREE.MeshBasicMaterial;

  private savedBaseline: SavedSceneLightingBaseline | null = null;
  private readonly nightSkyColor = new THREE.Color('#040915');
  private readonly dawnSkyColor = new THREE.Color('#16233c');
  private readonly nightFogColor = new THREE.Color('#071022');
  private readonly dawnFogColor = new THREE.Color('#24324c');
  private readonly tmpColor = new THREE.Color();

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly tracker: ElementResourceTracker,
    private readonly exclusionRoot?: THREE.Object3D
  ) {
    this.group.name = 'first-dawn-vfx';

    const smokeTex = createRadialGlowTexture(185, 185, 190, true, tracker);
    const flashGlowTex = createRadialGlowTexture(255, 240, 195, true, tracker);
    const fireballGlowTex = createRadialGlowTexture(255, 108, 28, true, tracker);
    const sunriseTex = createSunriseGlowTexture(tracker);
    const nightSkyTex = createNightSkyGradientTexture(tracker);

    // 0. Full Night Battle Sky Dome + Crisp 3D Starfield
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

    const starCount = 420;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = hash01(i * 11.7 + 1.3) * Math.PI * 2;
      const elevation = 0.08 + hash01(i * 19.1 + 4.7) * 0.42 * Math.PI;
      const r = 1520;
      starPositions[i * 3] = r * Math.cos(elevation) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.sin(elevation);
      starPositions[i * 3 + 2] = r * Math.cos(elevation) * Math.sin(theta);
    }
    const starGeo = tracker.trackGeo(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.nightStarMat = tracker.trackMat(
      new THREE.PointsMaterial({
        color: '#dce9ff',
        size: 2.0,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        fog: false,
      })
    );
    this.nightStarField = new THREE.Points(starGeo, this.nightStarMat);
    this.nightStarField.visible = false;
    this.group.add(this.nightStarField);

    // 1. Pooled Tracers (vivid glowing elongated bolts piercing the night sky)
    const tracerGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.32, 0.11, 14.0, 6));
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const mat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ff4a24',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      mesh.castShadow = false;
      this.group.add(mesh);
      this.tracerVisuals.push({ mesh, mat });
    }

    // 2. 155mm Artillery Shell + Soft Contrail Puffs
    const shellGeo = tracker.trackGeo(new THREE.ConeGeometry(0.22, 1.35, 10));
    shellGeo.rotateX(Math.PI / 2);
    const shellMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ffe29a',
      })
    );
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    const shellGlowMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: fireballGlowTex,
        color: '#ff9632',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const shellGlow = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.2, 2.2)), shellGlowMat);
    this.shellGroup.add(shellMesh, shellGlow);
    this.shellGroup.visible = false;
    this.group.add(this.shellGroup);

    const trailGeo = tracker.trackGeo(new THREE.PlaneGeometry(1.1, 1.1));
    const trailMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: smokeTex,
        color: '#ffd2a0',
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(trailGeo, trailMat);
      m.visible = false;
      this.group.add(m);
      this.shellTrailMeshes.push(m);
    }

    // 3. Explosion Rig Builder (soft volumetric radial glow billboards instead of hard geometric domes)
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
      const flashMesh = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(8.5, 8.5)), flashMat);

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
      const fireballMesh = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.6, 2.6)), fireballMat);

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

      const puffGeo = tracker.trackGeo(new THREE.SphereGeometry(1.55, 9, 8));
      const smokePuffs: ExplosionVisual['smokePuffs'] = [];
      for (let i = 0; i < 14; i++) {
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
        const ang = (i / 14) * Math.PI * 2;
        smokePuffs.push({
          mesh: pm,
          mat: pMat,
          dir: new THREE.Vector3(Math.cos(ang) * 0.55, 0.95 + hash01(i * 4.3) * 0.85, Math.sin(ang) * 0.55),
          speed: 3.8 + hash01(i * 7.1) * 4.8,
        });
      }

      const debrisGeo = tracker.trackGeo(new THREE.BoxGeometry(0.45, 0.28, 0.35));
      const debrisMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#2b241f', roughness: 0.9 }));
      const debrisChunks: ExplosionVisual['debrisChunks'] = [];
      for (let i = 0; i < 12; i++) {
        const dm = new THREE.Mesh(debrisGeo, debrisMat);
        eg.add(dm);
        const ang = (i / 12) * Math.PI * 2 + 0.25;
        const speedHoriz = 4.0 + hash01(i * 9.3) * 8.5;
        debrisChunks.push({
          mesh: dm,
          vel: new THREE.Vector3(Math.cos(ang) * speedHoriz, 8.5 + hash01(i * 5.2) * 8.5, Math.sin(ang) * speedHoriz),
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

    this.bridgeExplosionVis = makeExplosion(0x221f1d);
    this.secondaryExplosionVis.push(
      makeExplosion(0x2a2623),
      makeExplosion(0x2a2623),
      makeExplosion(0x2a2623),
      makeExplosion(0x2a2623),
      makeExplosion(0x2a2623)
    );

    // 4. Deterministic Rising Smoke Plumes (M777 muzzle smoke, Bridge wreck smoke, Burned Humvee smoke)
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
          riseSpeed: 1.8 + hash01(i * 7.7) * 1.1,
        });
      }
      return { sprites };
    };

    this.bridgeWreckPlume = buildPlume(12, 0x3b3735);
    this.m109SmokePlume = buildPlume(8, 0x9b9e99);
    this.humveeSmokePlume = buildPlume(10, 0x454342);

    // 5. Burned Humvee Subtle Embers
    const emberGeo = tracker.trackGeo(new THREE.SphereGeometry(0.06, 5, 5));
    const emberMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ff7a18',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.humveeEmbers = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(emberGeo, emberMat);
      m.visible = false;
      this.group.add(m);
      this.humveeEmbers.push({
        mesh: m,
        phase: i / 14,
        dx: (hash01(i * 6.3 + 2) - 0.5) * 1.3,
        dz: (hash01(i * 8.1 + 4) - 0.5) * 1.5,
      });
    }

    // 6. Tactical Military Night Moonlight + Sunrise Transition Lighting Rig
    this.nightMoonLight = new THREE.DirectionalLight('#86b0ff', 0);
    this.nightMoonLight.castShadow = false;
    this.nightMoonLight.position.set(-320, 260, -240);
    this.nightMoonLight.target.position.set(0, 0, 0);
    this.group.add(this.nightMoonLight, this.nightMoonLight.target);

    this.nightHemiLight = new THREE.HemisphereLight('#1e3a6b', '#0b100e', 0);
    this.group.add(this.nightHemiLight);

    this.sunriseSunLight = new THREE.DirectionalLight('#ffd091', 0);
    this.sunriseSunLight.castShadow = false;
    this.sunriseSunLight.target.position.set(0, 0, 0);
    this.group.add(this.sunriseSunLight, this.sunriseSunLight.target);

    this.sunriseHemiLight = new THREE.HemisphereLight('#ffe3ba', '#5e5a3e', 0);
    this.group.add(this.sunriseHemiLight);

    this.burstPointLight = new THREE.PointLight('#ff8426', 0, 85, 1.4);
    this.group.add(this.burstPointLight);

    this.horizonGlowMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: sunriseTex,
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.horizonGlowPlane = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(680, 360)), this.horizonGlowMat);
    this.horizonGlowPlane.position.set(820, 115, -35);
    this.horizonGlowPlane.rotation.y = -Math.PI / 2;
    this.group.add(this.horizonGlowPlane);

    this.horizonBandMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        map: sunriseTex,
        color: '#ff9b42',
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.horizonBandPlane = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(1650, 210)), this.horizonBandMat);
    this.horizonBandPlane.position.set(840, 56, -25);
    this.horizonBandPlane.rotation.y = -Math.PI / 2;
    this.group.add(this.horizonBandPlane);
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

  private applySceneNightAtmosphere(nightStrength: number, sunriseProgress: number, hideCheckpoints: boolean): void {
    const baseline = this.ensureBaselineCaptured();
    if (!baseline) return;
    const scene = baseline.scene;

    // 1. Dark midnight battle sky & dark tactical mist, warming slightly only at First Dawn
    this.tmpColor.copy(this.nightSkyColor).lerp(this.dawnSkyColor, sunriseProgress);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(this.tmpColor);
    } else {
      scene.background = this.tmpColor.clone();
    }

    this.tmpColor.copy(this.nightFogColor).lerp(this.dawnFogColor, sunriseProgress);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(this.tmpColor);
      scene.fog.density = lerp(0.0020, 0.0016, sunriseProgress);
    } else if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(this.tmpColor);
    }

    // 2. Dim daytime sunlight / IBL down into real night so headlights, muzzle flashes, & firelight dominate
    const extScale = lerp(lerp(1.0, 0.06, nightStrength), 0.24, sunriseProgress);
    for (let i = 0; i < baseline.externalLights.length; i++) {
      const entry = baseline.externalLights[i];
      entry.light.intensity = entry.intensity * extScale;
    }
    scene.environmentIntensity = lerp(baseline.environmentIntensity, lerp(0.06, 0.22, sunriseProgress), nightStrength);

    // 3. Hide bridge checkpoints & guard posts cleanly during battle scenes
    for (let i = 0; i < baseline.checkpointObjects.length; i++) {
      const cp = baseline.checkpointObjects[i];
      cp.obj.visible = hideCheckpoints ? false : cp.visible;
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
    this.sunriseSunLight.intensity = 0;
    this.sunriseHemiLight.intensity = 0;
    this.burstPointLight.intensity = 0;
    this.horizonGlowMat.opacity = 0;
    this.horizonBandMat.opacity = 0;
  }

  private updateExplosionVisual(vis: ExplosionVisual, ex: ExplosionState, camPos: THREE.Vector3): void {
    vis.group.visible = ex.active;
    if (!ex.active) return;

    vis.group.position.set(ex.center.x, ex.center.y, ex.center.z);

    vis.flashMesh.visible = ex.flashStrength > 0.02;
    if (vis.flashMesh.visible) {
      vis.flashMesh.scale.setScalar(0.9 + (1 - ex.flashStrength) * 2.0);
      vis.flashMesh.lookAt(camPos);
      vis.flashMat.opacity = ex.flashStrength * 0.92;
    }

    vis.fireballMesh.visible = ex.fireballOpacity > 0.02;
    if (vis.fireballMesh.visible) {
      vis.fireballMesh.scale.setScalar(ex.fireballScale * 0.95);
      vis.fireballMesh.position.y = ex.fireballScale * 0.42;
      vis.fireballMesh.lookAt(camPos);
      vis.fireballMat.opacity = Math.min(0.95, ex.fireballOpacity * 0.92);
    }

    vis.shockRing.visible = ex.shockwaveOpacity > 0.02;
    if (vis.shockRing.visible) {
      vis.shockRing.scale.setScalar(ex.shockwaveScale);
      vis.shockMat.opacity = ex.shockwaveOpacity * 0.34;
    }

    for (let i = 0; i < vis.smokePuffs.length; i++) {
      const p = vis.smokePuffs[i];
      p.mesh.visible = ex.smokeIntensity > 0.02;
      if (p.mesh.visible) {
        const dist = ex.age * p.speed;
        p.mesh.position.set(p.dir.x * dist * 0.55, p.dir.y * dist * 0.82 + 1.1, p.dir.z * dist * 0.55);
        p.mesh.scale.setScalar(1.0 + Math.min(4.6, ex.age * 0.72));
        p.mat.opacity = ex.smokeIntensity * 0.74;
      }
    }

    const g = 9.81;
    const tDebris = ex.debrisProgress * 2.6;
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
      const u = ((t * 0.24 + s.phase) % 1 + 1) % 1;
      const py = originY + u * maxHeight;
      const px = originX + s.driftX * u * maxHeight * 0.32;
      const pz = originZ + s.driftZ * u * maxHeight * 0.32;
      s.mesh.position.set(px, py, pz);
      s.mesh.lookAt(camPos);
      const scale = baseScale * (0.65 + u * 2.3);
      s.mesh.scale.setScalar(scale);
      s.mat.opacity = Math.sin(u * Math.PI) * 0.52 * strength;
    }
  }

  public evaluate(state: FirstDawnFrameState, worldOffsetToLocal: (wx: number, wy: number, wz: number, out: THREE.Vector3) => void): void {
    const t = state.timeSeconds;
    const locs = getFirstDawnKeyLocations();

    // 1. Tracers
    for (let i = 0; i < this.tracerVisuals.length; i++) {
      const tv = this.tracerVisuals[i];
      const ts = state.tracers[i];
      if (!ts || !ts.active || ts.intensity <= 0.02) {
        tv.mesh.visible = false;
        continue;
      }
      tv.mesh.visible = true;
      const wx = lerp(ts.start.x, ts.end.x, ts.progress);
      const wy = lerp(ts.start.y, ts.end.y, ts.progress);
      const wz = lerp(ts.start.z, ts.end.z, ts.progress);
      worldOffsetToLocal(wx, wy, wz, this.tmpVecA);
      worldOffsetToLocal(ts.end.x, ts.end.y, ts.end.z, this.tmpVecB);
      tv.mesh.position.copy(this.tmpVecA);
      tv.mesh.lookAt(this.tmpVecB);
      tv.mat.color.set(ts.colorType === 'red' ? '#ff4a24' : '#ffb83d');
      tv.mat.opacity = ts.intensity * 0.98;
    }

    // Camera position in local space for billboarded explosions, contrails & smoke plumes
    worldOffsetToLocal(state.camera.position.x, state.camera.position.y, state.camera.position.z, this.tmpVecB);

    // 2. 155mm Artillery Shell + Contrail
    const shell = state.artilleryShell;
    this.shellGroup.visible = shell.active;
    if (shell.active) {
      worldOffsetToLocal(shell.position.x, shell.position.y, shell.position.z, this.tmpVecA);
      this.shellGroup.position.copy(this.tmpVecA);
      this.tmpDir.set(shell.velocityDir.x, shell.velocityDir.y, shell.velocityDir.z).normalize();
      this.shellGroup.lookAt(this.tmpVecA.clone().add(this.tmpDir));

      for (let i = 0; i < this.shellTrailMeshes.length; i++) {
        const tm = this.shellTrailMeshes[i];
        tm.visible = true;
        const backDist = (i + 1) * 1.9;
        tm.position.set(
          this.tmpVecA.x - this.tmpDir.x * backDist,
          this.tmpVecA.y - this.tmpDir.y * backDist,
          this.tmpVecA.z - this.tmpDir.z * backDist
        );
        tm.lookAt(this.tmpVecB);
        tm.scale.setScalar(Math.max(0.3, 1.0 - i * 0.12));
      }
    } else {
      for (let i = 0; i < this.shellTrailMeshes.length; i++) {
        this.shellTrailMeshes[i].visible = false;
      }
    }

    // 3. Explosions (Bridge Impact + Secondary)
    this.updateExplosionVisual(this.bridgeExplosionVis, state.bridgeExplosion, this.tmpVecB);
    for (let i = 0; i < this.secondaryExplosionVis.length; i++) {
      const ex = state.secondaryImpacts[i];
      if (ex) {
        this.updateExplosionVisual(this.secondaryExplosionVis[i], ex, this.tmpVecB);
      }
    }

    // 4. Smoke Plumes
    this.updatePlume(
      this.bridgeWreckPlume,
      locs.bridgeTargetPos.x,
      locs.bridgeTargetPos.y + 1.0,
      locs.bridgeTargetPos.z,
      t,
      state.atmosphere.bridgeWreckSmokeStrength,
      4.5,
      22,
      this.tmpVecB
    );
    this.updatePlume(
      this.m109SmokePlume,
      locs.paladinPos.x + Math.sin(locs.paladinYaw) * 4.5,
      locs.paladinPos.y + 4.4,
      locs.paladinPos.z + Math.cos(locs.paladinYaw) * 4.5,
      t,
      state.atmosphere.m109SmokePlumeStrength,
      3.0,
      11,
      this.tmpVecB
    );
    this.updatePlume(
      this.humveeSmokePlume,
      locs.burnedHumveePos.x,
      locs.burnedHumveePos.y + 1.4,
      locs.burnedHumveePos.z,
      t,
      state.atmosphere.burnedHumveeSmokeStrength,
      1.7,
      7.5,
      this.tmpVecB
    );

    // 5. Burned Humvee Embers
    const emberStrength = state.atmosphere.burnedHumveeEmberStrength;
    for (let i = 0; i < this.humveeEmbers.length; i++) {
      const em = this.humveeEmbers[i];
      if (emberStrength <= 0.04) {
        em.mesh.visible = false;
        continue;
      }
      em.mesh.visible = true;
      const u = ((t * 0.48 + em.phase) % 1 + 1) % 1;
      em.mesh.position.set(
        locs.burnedHumveePos.x + em.dx * (0.4 + u * 0.9),
        locs.burnedHumveePos.y + 1.15 + u * 2.8,
        locs.burnedHumveePos.z + em.dz * (0.4 + u * 0.9)
      );
      const s = (1 - u) * 1.15;
      em.mesh.scale.setScalar(Math.max(0.05, s));
    }

    // 6. Full Night Military Atmosphere & First-Dawn Transition (+ Checkpoint Hiding During Battles)
    const atm = state.atmosphere;
    this.applySceneNightAtmosphere(atm.nightStrength, atm.sunriseProgress, t < 127.0);

    this.nightSkyDome.visible = atm.nightStrength > 0.05;
    this.nightSkyMat.opacity = clamp01(atm.nightStrength * 1.05);
    this.nightStarField.visible = atm.nightStrength > 0.15;
    this.nightStarMat.opacity = clamp01(atm.nightStrength * (1 - atm.sunriseProgress * 0.55) * 0.85);

    this.nightMoonLight.intensity = lerp(1.18, 0.42, atm.sunriseProgress) * atm.nightStrength;
    this.nightHemiLight.intensity = lerp(0.65, 0.35, atm.sunriseProgress) * atm.nightStrength;

    const az = THREE.MathUtils.degToRad(atm.sunAzimuthDeg);
    const el = THREE.MathUtils.degToRad(atm.sunElevationDeg);
    const sunDist = 900;
    this.sunriseSunLight.position.set(
      sunDist * Math.cos(el) * Math.sin(az),
      sunDist * Math.sin(el),
      sunDist * Math.cos(el) * Math.cos(az)
    );
    this.sunriseSunLight.color.set('#ff9e3b');
    this.sunriseSunLight.intensity = atm.sunriseProgress * 1.55;

    this.sunriseHemiLight.color.set('#ffd08a');
    this.sunriseHemiLight.groundColor.set('#2c2418');
    this.sunriseHemiLight.intensity = atm.sunriseProgress * 0.62;

    this.horizonGlowMat.opacity = Math.min(0.75, atm.sunriseProgress * 0.78);
    this.horizonGlowPlane.position.y = lerp(65, 118, atm.sunriseProgress);
    this.horizonGlowPlane.lookAt(this.tmpVecB);

    this.horizonBandMat.opacity = Math.min(0.55, atm.sunriseProgress * 0.6);
    this.horizonBandPlane.lookAt(this.tmpVecB);

    // 7. Single Pooled Dynamic PointLight for Explosion / Fireball / Muzzle / Ember Illumination
    let activeSecondary: ExplosionState | null = null;
    for (let i = 0; i < state.secondaryImpacts.length; i++) {
      const ex = state.secondaryImpacts[i];
      if (ex.active && (ex.flashStrength > 0.05 || ex.fireballOpacity > 0.15)) {
        activeSecondary = ex;
        break;
      }
    }

    if (state.bridgeExplosion.flashStrength > 0.05 || state.bridgeExplosion.fireballOpacity > 0.15) {
      this.burstPointLight.position.set(
        state.bridgeExplosion.center.x,
        state.bridgeExplosion.center.y + 5.5,
        state.bridgeExplosion.center.z
      );
      this.burstPointLight.color.set('#ff8822');
      this.burstPointLight.intensity =
        state.bridgeExplosion.flashStrength * 48 + state.bridgeExplosion.fireballOpacity * 22;
    } else if (activeSecondary) {
      this.burstPointLight.position.set(
        activeSecondary.center.x,
        activeSecondary.center.y + 5.0,
        activeSecondary.center.z
      );
      this.burstPointLight.color.set('#ff8822');
      this.burstPointLight.intensity =
        activeSecondary.flashStrength * 36 + activeSecondary.fireballOpacity * 16;
    } else if (emberStrength > 0.08) {
      this.burstPointLight.position.set(
        locs.burnedHumveePos.x,
        locs.burnedHumveePos.y + 1.8,
        locs.burnedHumveePos.z
      );
      this.burstPointLight.color.set('#ff5511');
      this.burstPointLight.intensity = emberStrength * 4.5;
    } else {
      this.burstPointLight.intensity = 0;
    }

    void this.upVec;
  }
}
