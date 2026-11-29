import * as THREE from 'three';
import { PlacementAssignment } from '../api/APIContract';
import { CameraController } from '../camera/CameraController';
import {
  DEFAULT_WORLD_CONFIG,
  applyTimeOfDayToConfig,
  cloneWorldConfig,
  sanitizeWorldConfig,
} from '../config/WorldConfigDefaults';
import { EnvironmentConfig, WorldConfig } from '../config/WorldConfigTypes';
import { Core } from '../kernel/Core';
import { DistrictsBuildResult, createDistricts } from './Districts';
import { RiverBuildResult, createRiver } from './River';
import { RoadsBuildResult, createRoads } from './Roads';
import { TerrainBuildResult, createTerrain } from './Terrain';
import { createCanvas2D, getCanvas2DContext } from './canvasUtils';

export interface WorldPerformanceMetrics {
  fps: number;
  drawCalls: number;
  triangles: number;
  isSoftwareGl: boolean;
  maxTextureSize: number;
  antialiasActive: boolean;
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
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();

export function computeSunPositionFromAngles(
  azimuthDeg: number,
  elevationDeg: number,
  distance = 1255
): { x: number; y: number; z: number } {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  const cosEl = Math.cos(el);
  return {
    x: distance * cosEl * Math.sin(az),
    y: distance * Math.sin(el),
    z: distance * cosEl * Math.cos(az),
  };
}

/**
 * Procedural outdoor sky-dome IBL environment map using PMREMGenerator.
 * Replaces indoor studio RoomEnvironment softboxes so river water & rooftops
 * never show artificial circular studio spotlight reflections.
 */
export function createOutdoorSkyEnvironment(
  renderer: THREE.WebGLRenderer,
  envCfg: EnvironmentConfig = DEFAULT_WORLD_CONFIG.environment
): THREE.Texture {
  const width = 512;
  const height = 256;
  const canvas = createCanvas2D(width, height);
  const ctx = getCanvas2DContext(canvas);
  if (ctx) {
    _colorA.set(envCfg.skyTopColor).lerp(_colorB.set(envCfg.skyHorizonColor), 0.55);
    const midSkyHex = `#${_colorA.getHexString()}`;
    _colorA.set(envCfg.skyGroundBounceColor).lerp(_colorB.set('#0f1a10'), 0.45);
    const nadirHex = `#${_colorA.getHexString()}`;

    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0.0, envCfg.skyTopColor);
    grad.addColorStop(0.36, midSkyHex);
    grad.addColorStop(0.5, envCfg.skyHorizonColor);
    grad.addColorStop(0.54, envCfg.skyGroundBounceColor);
    grad.addColorStop(1.0, nadirHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    if (envCfg.sunGlowStrength > 0.005) {
      const peakAlpha = Math.min(0.85, envCfg.sunGlowStrength);
      const midAlpha = Math.min(0.4, envCfg.sunGlowStrength * 0.36);
      const sunGlow = ctx.createRadialGradient(
        width * 0.72,
        height * 0.22,
        16,
        width * 0.72,
        height * 0.22,
        165
      );
      sunGlow.addColorStop(0, `rgba(255, 248, 228, ${peakAlpha.toFixed(3)})`);
      sunGlow.addColorStop(0.55, `rgba(255, 242, 214, ${midAlpha.toFixed(3)})`);
      sunGlow.addColorStop(1, 'rgba(255, 242, 214, 0)');
      ctx.fillStyle = sunGlow;
      ctx.fillRect(0, 0, width, height);
    }
  }

  const skyTex = canvas
    ? new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement)
    : new THREE.DataTexture(new Uint8Array([140, 180, 220, 255]), 1, 1);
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
  public readonly maxTextureSize: number;
  public readonly antialiasActive: boolean;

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
  private envTexture: THREE.Texture;
  private envSignature = '';

  private readonly highlightRing: THREE.Mesh;
  private highlightedElementId: string | null = null;
  private readonly contactShadowGeo: THREE.PlaneGeometry;
  private readonly contactShadowTex: THREE.CanvasTexture;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;

  private activeConfig: WorldConfig;
  private nightFactor = 0; // 0 = day, 1 = night
  private targetNightFactor = 0;
  private shadowsEnabled: boolean;
  private lastShadowSize = 2048;
  private lastShadowRange = 980;
  private lastPixelRatioCap = 2;

  private frameId = 0;
  private disposed = false;
  private offlineRenderBusy = false;
  private userCameraDirty = false;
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
      initialConfig?: WorldConfig;
      onSelectElement?: (elementId: string | null) => void;
      onMetrics?: (metrics: WorldPerformanceMetrics) => void;
    }
  ) {
    this.onSelectElement = options?.onSelectElement;
    this.onMetrics = options?.onMetrics;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.activeConfig = sanitizeWorldConfig(options?.initialConfig, DEFAULT_WORLD_CONFIG);
    this.shadowsEnabled = !this.isSoftwareGl && this.activeConfig.lighting.shadowsEnabled;

    const width = Math.max(mountContainer.clientWidth, 320);
    const height = Math.max(mountContainer.clientHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.maxTextureSize = this.renderer.capabilities.maxTextureSize || 2048;
    const ctxAttrs = this.renderer.getContext().getContextAttributes();
    this.antialiasActive = Boolean(ctxAttrs?.antialias);

    const initRatio = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, this.activeConfig.rendering.pixelRatioCap);
    this.lastPixelRatioCap = this.activeConfig.rendering.pixelRatioCap;
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(initRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.activeConfig.rendering.toneMappingExposure;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    mountContainer.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.activeConfig.environment.skyHorizonColor);
    this.fog = new THREE.FogExp2(
      new THREE.Color(this.activeConfig.atmosphere.fogColor).getHex(),
      this.activeConfig.atmosphere.fogDensity
    );
    this.scene.fog = this.activeConfig.atmosphere.fogEnabled ? this.fog : null;

    // Coherent outdoor sky-dome IBL environment map
    this.envSignature = this.computeEnvSignature(this.activeConfig.environment);
    this.envTexture = createOutdoorSkyEnvironment(this.renderer, this.activeConfig.environment);
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = this.activeConfig.environment.envIntensity;

    this.camera = new THREE.PerspectiveCamera(46, width / height, 1.0, 5200);
    this.cameraController = new CameraController(this.camera, this.renderer.domElement, this.isSoftwareGl);
    this.cameraController.controls.addEventListener('change', () => {
      this.userCameraDirty = true;
    });

    // Coherent Global Sun + Sky Hemisphere + Soft Fill Rig covering full 2 km² world evenly
    this.hemiLight = new THREE.HemisphereLight(
      this.activeConfig.lighting.ambientSkyColor,
      this.activeConfig.lighting.ambientGroundColor,
      this.activeConfig.lighting.ambientIntensity
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      this.activeConfig.lighting.sunColor,
      this.activeConfig.lighting.sunIntensity
    );
    this.sunLight.castShadow = this.shadowsEnabled;
    const initShadowSize = Math.min(this.activeConfig.lighting.shadowQuality, this.maxTextureSize);
    this.lastShadowSize = initShadowSize;
    this.sunLight.shadow.mapSize.set(initShadowSize, initShadowSize);
    this.sunLight.shadow.camera.near = 60;
    this.sunLight.shadow.camera.far = 2800;
    const d = this.activeConfig.lighting.shadowRange;
    this.lastShadowRange = d;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = this.activeConfig.lighting.shadowBias;
    this.sunLight.shadow.normalBias = 0.05;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(
      this.activeConfig.lighting.fillColor,
      this.activeConfig.lighting.fillIntensity
    );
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

    // Apply initial config immediately to all world layers
    this.applyWorldConfig(this.activeConfig, true);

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
        const nextCfg = applyTimeOfDayToConfig(this.activeConfig, isNight);
        this.applyWorldConfig(nextCfg, true);
        this.river.update(this.elapsed, this.nightFactor);
        this.roads.updateNight(this.nightFactor);
        this.districts.update(this.elapsed, this.nightFactor);
        this.renderer.render(this.scene, this.camera);
      },
      getWorldConfig: () => this.getWorldConfig(),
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

  private computeEnvSignature(env: EnvironmentConfig): string {
    return `${env.skyTopColor}|${env.skyHorizonColor}|${env.skyGroundBounceColor}|${env.sunGlowStrength.toFixed(2)}`;
  }

  public getWorldConfig(): WorldConfig {
    return cloneWorldConfig(this.activeConfig);
  }

  public applyWorldConfig(config: WorldConfig, immediate = true): void {
    const clean = sanitizeWorldConfig(config, DEFAULT_WORLD_CONFIG);
    this.activeConfig = clean;

    // 1. Lighting rig (uniform directional + hemisphere + fill across full 2 km² world)
    const g = clean.lighting.globalIntensity;
    this.sunLight.color.set(clean.lighting.sunColor);
    this.sunLight.intensity = clean.lighting.sunIntensity * g;
    const sunPos = computeSunPositionFromAngles(
      clean.lighting.sunAzimuthDeg,
      clean.lighting.sunElevationDeg,
      1255
    );
    this.sunLight.position.set(sunPos.x, sunPos.y, sunPos.z);

    this.hemiLight.color.set(clean.lighting.ambientSkyColor);
    this.hemiLight.groundColor.set(clean.lighting.ambientGroundColor);
    this.hemiLight.intensity = clean.lighting.ambientIntensity * g;

    const bal = clean.lighting.regionalBalance;
    this.fillLight.color.set(clean.lighting.fillColor);
    this.fillLight.intensity = clean.lighting.fillIntensity * g * (1 + Math.abs(bal) * 0.25);
    this.fillLight.position.set(
      -sunPos.x * 0.72,
      Math.max(280, sunPos.y * 0.45),
      -sunPos.z * 0.72 + bal * 520
    );

    // 2. Shadows (safely guarded for Software WebGL & GPU maxTextureSize)
    this.shadowsEnabled = this.isSoftwareGl ? false : clean.lighting.shadowsEnabled;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.sunLight.castShadow = this.shadowsEnabled;
    this.sunLight.shadow.bias = clean.lighting.shadowBias;

    const safeShadowSize = Math.min(clean.lighting.shadowQuality, this.maxTextureSize);
    if (safeShadowSize !== this.lastShadowSize) {
      this.lastShadowSize = safeShadowSize;
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.sunLight.shadow.mapSize.set(safeShadowSize, safeShadowSize);
    }

    if (clean.lighting.shadowRange !== this.lastShadowRange) {
      this.lastShadowRange = clean.lighting.shadowRange;
      const d = clean.lighting.shadowRange;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }

    // 3. Night emissive factor (windows, street lamps, bridge LEDs, beacons)
    this.targetNightFactor = clean.lighting.nightEmissiveFactor;
    if (immediate) {
      this.nightFactor = this.targetNightFactor;
    }

    // 4. Environment sky & PMREM IBL (rebuilt + previous disposed only on sky color/glow changes)
    (this.scene.background as THREE.Color).set(clean.environment.skyHorizonColor);
    this.scene.environmentIntensity = clean.environment.envIntensity;
    const nextSig = this.computeEnvSignature(clean.environment);
    if (nextSig !== this.envSignature) {
      this.envSignature = nextSig;
      const oldEnv = this.envTexture;
      this.envTexture = createOutdoorSkyEnvironment(this.renderer, clean.environment);
      this.scene.environment = this.envTexture;
      oldEnv.dispose();
    }

    // 5. Atmosphere (fog & water)
    this.fog.color.set(clean.atmosphere.fogColor);
    this.fog.density = clean.atmosphere.fogDensity;
    this.scene.fog = clean.atmosphere.fogEnabled ? this.fog : null;
    this.river.applyConfig({
      waterColor: clean.atmosphere.waterColor,
      waterOpacity: clean.atmosphere.waterOpacity,
      waterRoughness: clean.atmosphere.waterRoughness,
    });

    // 6. Terrain, foliage & roads
    this.terrain.applyConfig({
      grassBaseColor: clean.terrain.grassBaseColor,
      hillTintColor: clean.terrain.hillTintColor,
      bankTintColor: clean.terrain.bankTintColor,
      terrainRoughness: clean.terrain.terrainRoughness,
    });
    this.districts.applyNatureConfig({
      foliageColor: clean.terrain.foliageColor,
      treeDensity: clean.terrain.treeDensity,
      treeScale: clean.terrain.treeScale,
    });
    this.roads.applyAppearance(clean.terrain.roadAsphaltShade, clean.terrain.grassBaseColor);

    // 7. Rendering quality (exposure & pixel ratio cap)
    this.renderer.toneMappingExposure = clean.rendering.toneMappingExposure;
    if (Math.abs(clean.rendering.pixelRatioCap - this.lastPixelRatioCap) > 0.001) {
      this.lastPixelRatioCap = clean.rendering.pixelRatioCap;
      const nextRatio = this.isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio || 1, clean.rendering.pixelRatioCap);
      this.renderer.setPixelRatio(nextRatio);
      this.handleResize();
    }
  }

  public setNightMode(isNight: boolean): void {
    const next = applyTimeOfDayToConfig(this.activeConfig, isNight);
    this.applyWorldConfig(next, false);
  }

  public setNightFactorImmediate(factor: number): void {
    const clamped = THREE.MathUtils.clamp(factor, 0, 1);
    this.targetNightFactor = clamped;
    this.nightFactor = clamped;
    this.activeConfig.lighting.nightEmissiveFactor = clamped;
  }

  public setShadowsEnabled(enabled: boolean): void {
    this.activeConfig.lighting.shadowsEnabled = enabled;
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

  public setOfflineRenderBusy(busy: boolean): void {
    this.offlineRenderBusy = busy;
    if (!busy) {
      this.userCameraDirty = true;
      this.lastTickMs = performance.now();
    }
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

    this.unmountElement(elementId);

    const wrapper = new THREE.Group();
    wrapper.name = `mounted-${elementId}`;
    wrapper.userData.elementId = elementId;

    const startY = animateRise ? placement.position.y - 3.6 : placement.position.y;
    wrapper.position.set(placement.position.x, startY, placement.position.z);
    wrapper.rotation.y = placement.rotationY;

    if (!placement.slotId.startsWith('bridge-')) {
      const shadowDisc = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
      const scaleX = Math.max(placement.footprint.width / 4.8, 0.6);
      const scaleZ = Math.max(placement.footprint.depth / 4.8, 0.6);
      shadowDisc.scale.set(scaleX, 1, scaleZ);
      shadowDisc.position.y = 0.03;
      wrapper.add(shadowDisc);
    }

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

  private updateNightTransition(delta: number): void {
    this.nightFactor = this.isSoftwareGl
      ? this.targetNightFactor
      : THREE.MathUtils.damp(this.nightFactor, this.targetNightFactor, 9.0, delta);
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

      if (this.offlineRenderBusy && !this.userCameraDirty) {
        this.lastTickMs = performance.now();
        this.frameId = window.setTimeout(tick, 180);
        return;
      }
      this.userCameraDirty = false;

      const now = performance.now();
      const rawDelta = Math.max((now - this.lastTickMs) / 1000, 0.001);
      this.lastTickMs = now;
      const delta = Math.min(rawDelta, 0.1);
      const transitionDelta = Math.min(rawDelta, 0.35);
      this.elapsed += delta;

      this.updateNightTransition(transitionDelta);
      this.cameraController.update(transitionDelta);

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

      if (this.highlightRing.visible) {
        const s = 1 + Math.sin(this.elapsed * 3.5) * 0.05;
        this.highlightRing.scale.set(s, 1, s);
      }

      this.camera.updateMatrixWorld();
      this.projScreenMatrix.multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse
      );
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

      Core.tick(
        delta,
        this.elapsed,
        { isNight: this.nightFactor > 0.5, nightFactor: this.nightFactor },
        this.camera.position
      );

      this.renderer.render(this.scene, this.camera);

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
          maxTextureSize: this.maxTextureSize,
          antialiasActive: this.antialiasActive,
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
    if (dist > 6) return;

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
