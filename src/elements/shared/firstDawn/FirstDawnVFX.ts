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

  private readonly sunriseSunLight: THREE.DirectionalLight;
  private readonly sunriseHemiLight: THREE.HemisphereLight;
  private readonly burstPointLight: THREE.PointLight;
  private readonly horizonGlowPlane: THREE.Mesh;
  private readonly horizonGlowMat: THREE.MeshBasicMaterial;
  private readonly horizonBandPlane: THREE.Mesh;
  private readonly horizonBandMat: THREE.MeshBasicMaterial;

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(private readonly tracker: ElementResourceTracker) {
    this.group.name = 'first-dawn-vfx';

    const smokeTex = createRadialGlowTexture(185, 185, 190, true, tracker);
    const sunriseTex = createSunriseGlowTexture(tracker);

    // 1. Pooled Tracers (vivid glowing elongated bolts oriented in flight, crisp in daylight & dawn)
    const tracerGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.34, 0.12, 13.5, 6));
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const mat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ff3d1f',
          transparent: true,
          opacity: 0,
          blending: THREE.NormalBlending,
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

    // 2. 155mm Artillery Shell + Vapor Contrail Beads
    const shellGeo = tracker.trackGeo(new THREE.ConeGeometry(0.24, 1.35, 10));
    shellGeo.rotateX(Math.PI / 2);
    const shellMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ffe29a',
      })
    );
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    const shellGlowMat = tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ff9632',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const shellGlow = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.55, 8, 8)), shellGlowMat);
    this.shellGroup.add(shellMesh, shellGlow);
    this.shellGroup.visible = false;
    this.group.add(this.shellGroup);

    const trailGeo = tracker.trackGeo(new THREE.SphereGeometry(0.32, 6, 6));
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(trailGeo, shellGlowMat);
      m.visible = false;
      this.group.add(m);
      this.shellTrailMeshes.push(m);
    }

    // 3. Explosion Rig Builder
    const makeExplosion = (smokeTint: number): ExplosionVisual => {
      const eg = new THREE.Group();
      eg.visible = false;

      const flashMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#fff7d6',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      );
      const flashMesh = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(2.6, 12, 10)), flashMat);

      const fireballMat = tracker.trackMat(
        new THREE.MeshBasicMaterial({
          color: '#ff5d14',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          fog: false,
        })
      );
      const fireballMesh = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.58, 12, 10)), fireballMat);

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
      const shockRing = new THREE.Mesh(tracker.trackGeo(new THREE.RingGeometry(0.75, 1.0, 24)), shockMat);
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
    this.secondaryExplosionVis.push(makeExplosion(0x2a2623), makeExplosion(0x2a2623));

    // 4. Deterministic Rising Smoke Plumes (Paladin muzzle smoke, Bridge wreck smoke, Burned Humvee smoke)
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

    // 6. Real 3D Sunrise Atmospheric Lighting & Horizon Glow
    this.sunriseSunLight = new THREE.DirectionalLight('#ffd091', 0);
    this.sunriseSunLight.castShadow = false;
    this.sunriseSunLight.target.position.set(0, 0, 0);
    this.group.add(this.sunriseSunLight, this.sunriseSunLight.target);

    this.sunriseHemiLight = new THREE.HemisphereLight('#ffe3ba', '#5e5a3e', 0);
    this.group.add(this.sunriseHemiLight);

    this.burstPointLight = new THREE.PointLight('#ff8426', 0, 55, 1.5);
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

  private updateExplosionVisual(vis: ExplosionVisual, ex: ExplosionState): void {
    vis.group.visible = ex.active;
    if (!ex.active) return;

    vis.group.position.set(ex.center.x, ex.center.y, ex.center.z);

    vis.flashMesh.visible = ex.flashStrength > 0.02;
    if (vis.flashMesh.visible) {
      vis.flashMesh.scale.setScalar(0.8 + (1 - ex.flashStrength) * 2.2);
      vis.flashMat.opacity = ex.flashStrength * 0.98;
    }

    vis.fireballMesh.visible = ex.fireballOpacity > 0.02;
    if (vis.fireballMesh.visible) {
      vis.fireballMesh.scale.setScalar(ex.fireballScale * 0.85);
      vis.fireballMesh.position.y = ex.fireballScale * 0.35;
      vis.fireballMat.opacity = Math.min(0.72, ex.fireballOpacity * 0.78);
    }

    vis.shockRing.visible = ex.shockwaveOpacity > 0.02;
    if (vis.shockRing.visible) {
      vis.shockRing.scale.setScalar(ex.shockwaveScale);
      vis.shockMat.opacity = ex.shockwaveOpacity * 0.55;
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
      tv.mat.color.set(ts.colorType === 'red' ? '#ff4422' : '#ff9c2a');
      tv.mat.opacity = ts.intensity * 0.95;
    }

    // 2. 155mm Artillery Shell + Contrail
    const shell = state.artilleryShell;
    this.shellGroup.visible = shell.active;
    if (shell.active) {
      worldOffsetToLocal(shell.position.x, shell.position.y, shell.position.z, this.tmpVecA);
      this.shellGroup.position.copy(this.tmpVecA);
      this.tmpDir.set(shell.velocityDir.x, shell.velocityDir.y, shell.velocityDir.z).normalize();
      this.tmpVecB.copy(this.tmpVecA).add(this.tmpDir);
      this.shellGroup.lookAt(this.tmpVecB);

      for (let i = 0; i < this.shellTrailMeshes.length; i++) {
        const tm = this.shellTrailMeshes[i];
        tm.visible = true;
        const backDist = (i + 1) * 2.1;
        tm.position.set(
          this.tmpVecA.x - this.tmpDir.x * backDist,
          this.tmpVecA.y - this.tmpDir.y * backDist,
          this.tmpVecA.z - this.tmpDir.z * backDist
        );
        tm.scale.setScalar(Math.max(0.25, 1.1 - i * 0.14));
      }
    } else {
      for (let i = 0; i < this.shellTrailMeshes.length; i++) {
        this.shellTrailMeshes[i].visible = false;
      }
    }

    // 3. Explosions (Bridge Impact + Secondary)
    this.updateExplosionVisual(this.bridgeExplosionVis, state.bridgeExplosion);
    for (let i = 0; i < this.secondaryExplosionVis.length; i++) {
      const ex = state.secondaryImpacts[i];
      if (ex) {
        this.updateExplosionVisual(this.secondaryExplosionVis[i], ex);
      }
    }

    // Camera position in local space for billboarded smoke plumes
    worldOffsetToLocal(state.camera.position.x, state.camera.position.y, state.camera.position.z, this.tmpVecB);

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

    // 6. Real Sunrise Atmospheric Lighting Rig
    const atm = state.atmosphere;
    const az = THREE.MathUtils.degToRad(atm.sunAzimuthDeg);
    const el = THREE.MathUtils.degToRad(atm.sunElevationDeg);
    const sunDist = 900;
    this.sunriseSunLight.position.set(
      sunDist * Math.cos(el) * Math.sin(az),
      sunDist * Math.sin(el),
      sunDist * Math.cos(el) * Math.cos(az)
    );
    this.sunriseSunLight.color.set('#ff9e3b');
    this.sunriseSunLight.intensity = atm.sunriseProgress * 2.15;

    this.sunriseHemiLight.color.set('#ffd08a');
    this.sunriseHemiLight.groundColor.set('#6e5834');
    this.sunriseHemiLight.intensity = atm.sunriseProgress * 0.85;

    this.horizonGlowMat.opacity = Math.min(0.92, atm.sunriseProgress * 0.95);
    this.horizonGlowPlane.position.y = lerp(65, 118, atm.sunriseProgress);
    this.horizonGlowPlane.lookAt(this.tmpVecB);

    this.horizonBandMat.opacity = Math.min(0.68, atm.sunriseProgress * 0.72);
    this.horizonBandPlane.lookAt(this.tmpVecB);

    // 7. Single Pooled Dynamic PointLight for Flash / Explosion / Ember Glow
    if (state.bridgeExplosion.flashStrength > 0.05 || state.bridgeExplosion.fireballOpacity > 0.15) {
      this.burstPointLight.position.set(
        state.bridgeExplosion.center.x,
        state.bridgeExplosion.center.y + 4.5,
        state.bridgeExplosion.center.z
      );
      this.burstPointLight.color.set('#ff8822');
      this.burstPointLight.intensity =
        state.bridgeExplosion.flashStrength * 38 + state.bridgeExplosion.fireballOpacity * 16;
    } else if (emberStrength > 0.08) {
      this.burstPointLight.position.set(
        locs.burnedHumveePos.x,
        locs.burnedHumveePos.y + 1.8,
        locs.burnedHumveePos.z
      );
      this.burstPointLight.color.set('#ff5511');
      this.burstPointLight.intensity = emberStrength * 3.8;
    } else {
      this.burstPointLight.intensity = 0;
    }

    // Keep reference check clean
    void this.upVec;
  }
}
