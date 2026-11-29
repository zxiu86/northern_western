import * as THREE from 'three';
import { PlacementAssignment } from '../api/APIContract';
import { CameraController } from '../camera/CameraController';
import { Core } from '../kernel/Core';
import { DistrictsBuildResult, createDistricts } from './Districts';
import { RiverBuildResult, createRiver } from './River';
import { RoadsBuildResult, createRoads } from './Roads';
import { TerrainBuildResult, createTerrain } from './Terrain';

export interface WorldPerformanceMetrics {
  fps: number;
  drawCalls: number;
  triangles: number;
  isSoftwareGl: boolean;
}

export interface MountedEntry {
  elementId: string;
  wrapper: THREE.Group;
  content: THREE.Object3D;
  targetY: number;
  riseProgress: number;
  animatingRise: boolean;
}

const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _dayBg = new THREE.Color('#b6d6ec');
const _nightBg = new THREE.Color('#111e38');
const _daySun = new THREE.Color('#fff5e0');
const _nightMoon = new THREE.Color('#86b0f5');
const _daySkyHemi = new THREE.Color('#cfe6ff');
const _nightSkyHemi = new THREE.Color('#304a78');
const _dayGroundHemi = new THREE.Color('#3d5c37');
const _nightGroundHemi = new THREE.Color('#18241d');
const _tempColor = new THREE.Color();

/**
 * Procedural outdoor sky-dome IBL environment map using PMREMGenerator.
 * Replaces indoor studio RoomEnvironment softboxes so river water & rooftops
 * never show artificial circular studio spotlight reflections.
 */
function createOutdoorSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0.0, '#6ba4df'); // Sky zenith
    grad.addColorStop(0.36, '#a5ccf0'); // Mid sky
    grad.addColorStop(0.5, '#d7eaf7'); // Horizon haze
    grad.addColorStop(0.54, '#506f47'); // Green landscape bounce
    grad.addColorStop(1.0, '#2c4427'); // Ground nadir
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Soft diffuse solar hemisphere warmth (ultra-broad & gentle, never a localized bright patch)
    const sunGlow = ctx.createRadialGradient(width * 0.72, height * 0.22, 16, width * 0.72, height * 0.22, 160);
    sunGlow.addColorStop(0, 'rgba(255, 248, 228, 0.22)');
    sunGlow.addColorStop(0.55, 'rgba(255, 242, 214, 0.08)');
    sunGlow.addColorStop(1, 'rgba(255, 242, 214, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, width, height);
  }

  const skyTex = new THREE.CanvasTexture(canvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromEquirectangular(skyTex).texture;
  skyTex.dispose();
  pmrem.dispose();
  return envTex;
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(10, 15, 28, 0.48)');
    grad.addColorStop(0.55, 'rgba(10, 15, 28, 0.2)');
    grad.addColorStop(1, 'rgba(10, 15, 28, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class WorldScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly cameraController: CameraController;
  public readonly isSoftwareGl: boolean;

  private readonly terrain: TerrainBuildResult;
  private readonly river: RiverBuildResult;
  private readonly roads: RoadsBuildResult;
  private readonly districts: DistrictsBuildResult;

  private readonly elementsRoot = new THREE.Group();
  private readonly mounted = new Map<string, MountedEntry>();
  private readonly pickables: THREE.Object3D[] = [];

  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fog: THREE.FogExp2;
  private readonly envTexture: THREE.Texture;

  private readonly highlightRing: THREE.Mesh;
  private highlightedElementId: string | null = null;
  private readonly contactShadowGeo: THREE.PlaneGeometry;
  private readonly contactShadowTex: THREE.CanvasTexture;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;

  private nightFactor = 0; // 0 = day, 1 = night
  private targetNightFactor = 0;
  private shadowsEnabled: boolean;

  private frameId = 0;
  private disposed = false;
  private lastTickMs = performance.now();
  private elapsed = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;

  private pointerDownPos = { x: 0, y: 0 };
  private onSelectElement?: (elementId: string | null) => void;
  private onMetrics?: (metrics: WorldPerformanceMetrics) => void;

  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere();

  constructor(
    private readonly mountContainer: HTMLElement,
    options?: {
      onSelectElement?: (elementId: string | null) => void;
      onMetrics?: (metrics: WorldPerformanceMetrics) => void;
    }
  ) {
    this.onSelectElement = options?.onSelectElement;
    this.onMetrics = options?.onMetrics;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.shadowsEnabled = !this.isSoftwareGl;

    const width = Math.max(mountContainer.clientWidth, 320);
    const height = Math.max(mountContainer.clientHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    mountContainer.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = _dayBg.clone();
    this.fog = new THREE.FogExp2(_dayBg.getHex(), 0.00032);
    this.scene.fog = this.fog;

    // Coherent outdoor sky-dome IBL environment map
    this.envTexture = createOutdoorSkyEnvironment(this.renderer);
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.45;

    this.camera = new THREE.PerspectiveCamera(46, width / height, 1.0, 5200);
    this.cameraController = new CameraController(this.camera, this.renderer.domElement, this.isSoftwareGl);

    // Coherent Global Sun + Sky Hemisphere + Soft Fill Rig covering full 2 km² world evenly
    this.hemiLight = new THREE.HemisphereLight(_daySkyHemi, _dayGroundHemi, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(_daySun, 1.92);
    this.sunLight.position.set(680, 920, 520);
    this.sunLight.castShadow = this.shadowsEnabled;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 60;
    this.sunLight.shadow.camera.far = 2800;
    const d = 980;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.05;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight('#b9d6f2', 0.42);
    this.fillLight.position.set(-540, 360, -480);
    this.scene.add(this.fillLight);

    // Build World Environment (bridges are independent plugins managed via Assist/WorldAPI/Core)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.terrain = createTerrain(maxAniso);
    this.river = createRiver(maxAniso);
    this.roads = createRoads(maxAniso);
    this.districts = createDistricts(maxAniso);

    this.scene.add(
      this.terrain.group,
      this.river.group,
      this.roads.group,
      this.districts.group
    );

    this.elementsRoot.name = 'world-mounted-elements';
    this.scene.add(this.elementsRoot);

    // Shared Soft Radial Contact Shadow + Selection Highlight Ring
    this.contactShadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowTex = createSoftShadowTexture();
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    const ringGeo = new THREE.RingGeometry(2.9, 3.35, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.highlightRing = new THREE.Mesh(ringGeo, ringMat);
    this.highlightRing.visible = false;
    this.scene.add(this.highlightRing);

    // Attach SceneMountAdapter to Core without Core knowing Three.js details
    Core.attachSceneAdapter({
      mountObject: (id, renderable, placement, animateRise) =>
        this.mountElement(id, renderable, placement, animateRise),
      unmountObject: (id) => this.unmountElement(id),
      setHighlighted: (id) => this.highlightElement(id),
      isSphereInFrustum: (x, y, z, radius) => {
        this.cullSphere.center.set(x, y, z);
        this.cullSphere.radius = radius;
        return this.frustum.intersectsSphere(this.cullSphere);
      },
      cameraBridge: {
        acquire: (ownerId, onInterrupt) =>
          this.cameraController.acquireCinematic(ownerId, onInterrupt),
        release: (ownerId, restorePose) =>
          this.cameraController.releaseCinematic(ownerId, restorePose),
        setPose: (ownerId, pose) =>
          this.cameraController.setCinematicPose(ownerId, pose),
        getPose: () => this.cameraController.getCameraPose(),
        isOwner: (ownerId) => this.cameraController.isCinematicOwner(ownerId),
      },
    });

    // Events
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    (window as unknown as Record<string, unknown>).__WORLD_INSPECT__ = {
      setView: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
        this.cameraController.flyTo(new THREE.Vector3(px, py, pz), new THREE.Vector3(tx, ty, tz));
        this.renderer.render(this.scene, this.camera);
      },
      setNight: (isNight: boolean) => {
        this.setNightFactorImmediate(isNight ? 1 : 0);
        this.updateLighting(0.5);
        this.river.update(this.elapsed, this.nightFactor);
        this.roads.updateNight(this.nightFactor);
        this.districts.update(this.elapsed, this.nightFactor);
        this.renderer.render(this.scene, this.camera);
      },
      getStats: () => ({
        fps: this.currentFps,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        mountedCount: this.mounted.size,
        isSoftwareGl: this.isSoftwareGl,
      }),
      getAnimationStats: () => Core.getAnimationStats(),
      getCameraPose: () => this.cameraController.getCameraPose(),
      getActiveCinematicOwner: () => this.cameraController.getActiveCinematicOwner(),
    };

    this.startLoop();
  }

  public setNightMode(isNight: boolean): void {
    this.targetNightFactor = isNight ? 1 : 0;
  }

  public setNightFactorImmediate(factor: number): void {
    this.targetNightFactor = THREE.MathUtils.clamp(factor, 0, 1);
  }

  public setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = this.isSoftwareGl ? false : enabled;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.sunLight.castShadow = this.shadowsEnabled;
  }

  public setShowBridgeZones(visible: boolean): void {
    this.roads.setShowProtectedZones(visible);
  }

  public getEnvironmentTexture(): THREE.Texture {
    return this.envTexture;
  }

  public getNightFactor(): number {
    return this.nightFactor;
  }

  public highlightElement(elementId: string | null): void {
    this.highlightedElementId = elementId;
    if (!elementId) {
      this.highlightRing.visible = false;
      return;
    }
    const entry = this.mounted.get(elementId);
    if (!entry) {
      this.highlightRing.visible = false;
      return;
    }
    this.highlightRing.position.set(entry.wrapper.position.x, entry.targetY + 0.08, entry.wrapper.position.z);
    this.highlightRing.visible = true;
  }

  private mountElement(
    elementId: string,
    renderable: unknown,
    placement: PlacementAssignment,
    animateRise: boolean
  ): void {
    if (!(renderable instanceof THREE.Object3D)) {
      throw new Error(`WorldScene expected THREE.Object3D from element "${elementId}".`);
    }

    // Remove existing if re-mounted
    this.unmountElement(elementId);

    const wrapper = new THREE.Group();
    wrapper.name = `mounted-${elementId}`;
    wrapper.userData.elementId = elementId;

    const startY = animateRise ? placement.position.y - 3.6 : placement.position.y;
    wrapper.position.set(placement.position.x, startY, placement.position.z);
    wrapper.rotation.y = placement.rotationY;

    // Grounded contact shadow disc (skip for spanning bridges over open river water)
    if (!placement.slotId.startsWith('bridge-')) {
      const shadowDisc = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
      const scaleX = Math.max(placement.footprint.width / 4.8, 0.6);
      const scaleZ = Math.max(placement.footprint.depth / 4.8, 0.6);
      shadowDisc.scale.set(scaleX, 1, scaleZ);
      shadowDisc.position.y = 0.03;
      wrapper.add(shadowDisc);
    }

    // Tag all child meshes for raycast identification
    renderable.traverse((child) => {
      child.userData.elementId = elementId;
    });
    wrapper.add(renderable);

    this.elementsRoot.add(wrapper);
    this.pickables.push(renderable);

    this.mounted.set(elementId, {
      elementId,
      wrapper,
      content: renderable,
      targetY: placement.position.y,
      riseProgress: animateRise ? 0 : 1,
      animatingRise: animateRise,
    });
  }

  private unmountElement(elementId: string): void {
    const entry = this.mounted.get(elementId);
    if (!entry) return;

    entry.animatingRise = false;
    this.elementsRoot.remove(entry.wrapper);
    const idx = this.pickables.indexOf(entry.content);
    if (idx !== -1) this.pickables.splice(idx, 1);

    entry.content.traverse((child) => {
      if (child.userData.elementId === elementId) {
        delete child.userData.elementId;
      }
    });

    entry.wrapper.clear();
    this.mounted.delete(elementId);

    if (this.highlightedElementId === elementId) {
      this.highlightedElementId = null;
      this.highlightRing.visible = false;
    }
  }

  private updateLighting(delta: number): void {
    this.nightFactor = this.isSoftwareGl
      ? this.targetNightFactor
      : THREE.MathUtils.damp(this.nightFactor, this.targetNightFactor, 7.5, delta);
    const nf = this.nightFactor;

    // Sky & Fog blend (crisp aerial clarity across 2 km² with subtle distant horizon haze)
    _tempColor.copy(_dayBg).lerp(_nightBg, nf);
    (this.scene.background as THREE.Color).copy(_tempColor);
    this.fog.color.copy(_tempColor);
    this.fog.density = THREE.MathUtils.lerp(0.00032, 0.00046, nf);

    // Balance sky-dome IBL between crisp daylight and moonlit night
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.45, 0.12, nf);

    // Sun / Moon directional light
    this.sunLight.color.copy(_daySun).lerp(_nightMoon, nf);
    this.sunLight.intensity = THREE.MathUtils.lerp(1.92, 0.44, nf);
    this.sunLight.position.set(
      THREE.MathUtils.lerp(680, -480, nf),
      THREE.MathUtils.lerp(920, 620, nf),
      THREE.MathUtils.lerp(520, -340, nf)
    );

    // Hemisphere ambient fill
    this.hemiLight.color.copy(_daySkyHemi).lerp(_nightSkyHemi, nf);
    this.hemiLight.groundColor.copy(_dayGroundHemi).lerp(_nightGroundHemi, nf);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.85, 0.32, nf);
    this.fillLight.intensity = THREE.MathUtils.lerp(0.42, 0.16, nf);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.05, 1.05, nf);
  }

  private startLoop(): void {
    this.lastTickMs = performance.now();
    const tick = () => {
      if (this.disposed) return;

      const scheduleNext = () => {
        if (this.isSoftwareGl) {
          this.afterDraw(tick);
        } else {
          this.frameId = requestAnimationFrame(tick);
        }
      };

      if (typeof document !== 'undefined' && document.hidden) {
        this.lastTickMs = performance.now();
        this.frameId = window.setTimeout(tick, 250);
        return;
      }

      const now = performance.now();
      const rawDelta = Math.max((now - this.lastTickMs) / 1000, 0.001);
      this.lastTickMs = now;
      const delta = Math.min(rawDelta, 0.1);
      const transitionDelta = Math.min(rawDelta, 0.35);
      this.elapsed += delta;

      this.updateLighting(transitionDelta);
      this.cameraController.update(transitionDelta);

      // Animate rise-from-ground on newly mounted elements
      for (const entry of this.mounted.values()) {
        if (!entry.animatingRise) continue;
        entry.riseProgress = Math.min(entry.riseProgress + delta * 1.45, 1);
        const eased = 1 - Math.pow(1 - entry.riseProgress, 3);
        entry.wrapper.position.y = THREE.MathUtils.lerp(entry.targetY - 3.6, entry.targetY, eased);
        if (entry.riseProgress >= 1) {
          entry.wrapper.position.y = entry.targetY;
          entry.animatingRise = false;
        }
      }

      this.river.update(this.elapsed, this.nightFactor);
      this.roads.updateNight(this.nightFactor);
      this.districts.update(this.elapsed, this.nightFactor);

      // Pulse selection ring scale gently
      if (this.highlightRing.visible) {
        const s = 1 + Math.sin(this.elapsed * 3.5) * 0.05;
        this.highlightRing.scale.set(s, 1, s);
      }

      // Refresh camera frustum once per frame before spatial & visibility culling
      this.camera.updateMatrixWorld();
      this.projScreenMatrix.multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse
      );
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

      // Tick Core element plugins with spatial + frustum culling (always-active elements run continuously)
      Core.tick(
        delta,
        this.elapsed,
        { isNight: this.nightFactor > 0.5, nightFactor: this.nightFactor },
        this.camera.position
      );

      this.renderer.render(this.scene, this.camera);

      // FPS & renderer stats (~2Hz callback so React never re-renders at 60Hz)
      this.fpsFrames += 1;
      this.fpsTimer += rawDelta;
      if (this.fpsTimer >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / Math.max(this.fpsTimer, 0.001));
        this.fpsFrames = 0;
        this.fpsTimer = 0;
        this.onMetrics?.({
          fps: this.currentFps,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          isSoftwareGl: this.isSoftwareGl,
        });
      }

      scheduleNext();
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 40);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  /**
   * Software-WebGL frame pacing (waits for CPU rasterization sync, then pauses 80ms)
   * so headless Chromium remains responsive and interactive.
   */
  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private handleResize = (): void => {
    const w = Math.max(this.mountContainer.clientWidth, 320);
    const h = Math.max(this.mountContainer.clientHeight, 240);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return; // Ignore orbit/pan drag

    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    _raycaster.setFromCamera(_pointerNdc, this.camera);
    const hits = _raycaster.intersectObjects(this.pickables, true);
    if (hits.length > 0) {
      let cur: THREE.Object3D | null = hits[0].object;
      while (cur && !cur.userData.elementId) {
        cur = cur.parent;
      }
      const elementId = (cur?.userData.elementId as string) || null;
      this.highlightElement(elementId);
      this.onSelectElement?.(elementId);
    } else {
      this.highlightElement(null);
      this.onSelectElement?.(null);
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    Core.recordExternalError({
      module: 'src/world/WorldScene.ts',
      stage: 'Runtime',
      reason: 'WebGL context lost. Waiting for GPU context restoration.',
      severity: 'warning',
    });
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    Core.detachSceneAdapter();
    this.cameraController.dispose();
    this.terrain.dispose();
    this.river.dispose();
    this.roads.dispose();
    this.districts.dispose();
    this.contactShadowGeo.dispose();
    this.contactShadowTex.dispose();
    this.contactShadowMat.dispose();
    this.highlightRing.geometry.dispose();
    (this.highlightRing.material as THREE.Material).dispose();
    this.envTexture.dispose();

    if (this.renderer.domElement.parentNode === this.mountContainer) {
      this.mountContainer.removeChild(this.renderer.domElement);
    }
    delete (window as unknown as Record<string, unknown>).__WORLD_INSPECT__;
    this.renderer.dispose();
  }
}
