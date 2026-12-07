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
import { MontageFrameSync } from '../montage/MontageTypes';
import {
  DeviceHardwareProfile,
  DynamicResolutionGovernor,
  detectDeviceHardwareProfile,
} from './DeviceProfile';
import { DistrictsBuildResult, createDistricts } from './Districts';
import { RiverBuildResult, createRiver } from './River';
import { RoadsBuildResult, createRoads } from './Roads';
import { TerrainBuildResult, createTerrain } from './Terrain';
import { createCanvas2D, getCanvas2DContext } from './canvasUtils';
import {
  ElementResourceTracker,
  applyElementTextureAnisotropy,
  createSoftShadowTexture,
} from '../elements/shared/materialUtils';
import {
  HeroHouseRig,
  NeighborHouseRig,
  buildHeroHouseRig,
  buildWaterfrontNeighborHouseRig,
  createRiverCitySharedResources,
} from '../elements/shared/riverCityFilm/RiverCityFilmAssets';
import { WATERFRONT_HOUSES } from '../elements/shared/riverCityFilm/RiverCityFilmTimeline';
import { getTerrainGroundHeight } from '../data/worldConfig';
import {
  DynamicGroupMemberInput,
  DynamicGroupMoveLayout,
  HouseGroupLayoutConfig,
  getDefaultHouseGroupLayout,
  relocateDynamicHouseGroup,
  relocateHouseCluster,
} from './HouseGateSolver';
import {
  LiveAnimationPlayerState,
  createInitialLivePlayerState,
  stepLivePlayback,
} from '../elements/shared/LiveAnimationPlayer';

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
  isBridge: boolean;
  alwaysVisible: boolean;
  localCenter: THREE.Vector3;
  localRadius: number;
  shadowScaleX: number;
  shadowScaleZ: number;
  hasContactShadow: boolean;
  shadowCastMeshes: THREE.Mesh[];
  shadowsCulledByDist: boolean;
}

const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _measureBox = new THREE.Box3();
const _measureSphere = new THREE.Sphere();
const _dummyMatrix = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

export function computeSunPositionFromAngles(
  azimuthDeg: number,
  elevationDeg: number,
  distance = 1520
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
 * Uses a broad, smooth sky gradient without tight spotlight blobs so water & terrain
 * reflect an even natural sky hemisphere.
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
    _colorA.set(envCfg.skyGroundBounceColor).lerp(_colorB.set('#142015'), 0.4);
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
      const peakAlpha = Math.min(0.45, envCfg.sunGlowStrength * 0.72);
      const midAlpha = Math.min(0.22, envCfg.sunGlowStrength * 0.3);
      const sunGlow = ctx.createRadialGradient(
        width * 0.72,
        height * 0.24,
        24,
        width * 0.72,
        height * 0.24,
        250
      );
      sunGlow.addColorStop(0, `rgba(255, 248, 232, ${peakAlpha.toFixed(3)})`);
      sunGlow.addColorStop(0.6, `rgba(255, 243, 220, ${midAlpha.toFixed(3)})`);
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

export function createSkyBackgroundTexture(
  envCfg: EnvironmentConfig = DEFAULT_WORLD_CONFIG.environment,
  sunAzimuthDeg: number = DEFAULT_WORLD_CONFIG.lighting.sunAzimuthDeg,
  sunElevationDeg: number = DEFAULT_WORLD_CONFIG.lighting.sunElevationDeg,
  sunColorHex: string = DEFAULT_WORLD_CONFIG.lighting.sunColor
): THREE.Texture {
  const width = 1024;
  const height = 512;
  const canvas = createCanvas2D(width, height);
  const ctx = getCanvas2DContext(canvas);

  if (ctx) {
    _colorA.set(envCfg.skyTopColor).lerp(_colorB.set(envCfg.skyHorizonColor), 0.42);
    const midSkyHex = `#${_colorA.getHexString()}`;
    _colorA.set(envCfg.skyTopColor).lerp(_colorB.set(envCfg.skyHorizonColor), 0.78);
    const lowSkyHex = `#${_colorA.getHexString()}`;
    _colorA.set(envCfg.skyGroundBounceColor).lerp(_colorB.set('#14191e'), 0.48);
    const nadirHex = `#${_colorA.getHexString()}`;

    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0.0, envCfg.skyTopColor);
    grad.addColorStop(0.28, midSkyHex);
    grad.addColorStop(0.43, lowSkyHex);
    grad.addColorStop(0.505, envCfg.skyHorizonColor);
    grad.addColorStop(0.545, envCfg.skyGroundBounceColor);
    grad.addColorStop(1.0, nadirHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    if (envCfg.sunGlowStrength > 0.005) {
      const az = THREE.MathUtils.degToRad(sunAzimuthDeg);
      const el = THREE.MathUtils.degToRad(sunElevationDeg);
      const dirX = Math.cos(el) * Math.sin(az);
      const dirY = Math.sin(el);
      const dirZ = Math.cos(el) * Math.cos(az);
      const u = ((Math.atan2(dirZ, dirX) / (Math.PI * 2)) + 0.5 + 1.0) % 1.0;
      const vFromTop = 0.5 - Math.asin(Math.max(-1, Math.min(1, dirY))) / Math.PI;
      const sunX = u * width;
      const sunY = vFromTop * height;

      _colorA.set(sunColorHex);
      const r = Math.round(_colorA.r * 255);
      const g = Math.round(_colorA.g * 255);
      const b = Math.round(_colorA.b * 255);

      const strength = Math.min(1.2, envCfg.sunGlowStrength);
      for (const offsetX of [0, -width, width]) {
        const cx = sunX + offsetX;
        // Wide atmospheric sunset bloom
        const halo = ctx.createRadialGradient(cx, sunY, 6, cx, sunY, 260);
        halo.addColorStop(0.0, `rgba(255, 246, 224, ${Math.min(0.95, strength * 0.92).toFixed(3)})`);
        halo.addColorStop(0.12, `rgba(255, ${Math.min(255, g + 45)}, ${Math.min(255, b + 35)}, ${(strength * 0.65).toFixed(3)})`);
        halo.addColorStop(0.38, `rgba(${r}, ${g}, ${b}, ${(strength * 0.34).toFixed(3)})`);
        halo.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, width, height);

        // Crisp radiant solar disc just above horizon
        const disc = ctx.createRadialGradient(cx, sunY, 1, cx, sunY, 18);
        disc.addColorStop(0.0, 'rgba(255, 252, 240, 1)');
        disc.addColorStop(0.45, `rgba(255, 240, 200, ${Math.min(0.95, strength * 0.9).toFixed(3)})`);
        disc.addColorStop(1.0, 'rgba(255, 215, 160, 0)');
        ctx.fillStyle = disc;
        ctx.fillRect(cx - 22, sunY - 22, 44, 44);
      }
    }
  }

  const skyTex = canvas
    ? new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement)
    : new THREE.DataTexture(new Uint8Array([220, 150, 110, 255]), 1, 1);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.minFilter = THREE.LinearFilter;
  skyTex.magFilter = THREE.LinearFilter;
  skyTex.needsUpdate = true;
  return skyTex;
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
  public readonly deviceProfile: DeviceHardwareProfile;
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
  private skyBgTexture: THREE.Texture;
  private envSignature = '';

  private readonly highlightRing: THREE.Mesh;
  private highlightedElementId: string | null = null;
  private readonly contactShadowGeo: THREE.PlaneGeometry;
  private readonly contactShadowTex: THREE.Texture;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private contactShadowMesh: THREE.InstancedMesh;
  private contactShadowCapacity = 128;
  private contactShadowsDirty = true;

  private activeConfig: WorldConfig;
  private nightFactor = 0; // 0 = day, 1 = night
  private targetNightFactor = 0;
  private shadowsEnabled: boolean;
  private shadowMapDirty = true;
  private frustumShadowDirty = false;
  private shadowFrameCounter = 0;
  private lastShadowSize = 2048;
  private lastShadowRange = 1350;
  private lastPixelRatioCap = 2;
  private lastViewportWidth = 0;
  private lastViewportHeight = 0;
  private lastAppliedPixelRatio = 1;
  private lastRenderDurationMs = 16.7;

  private frameId = 0;
  private disposed = false;
  private offlineRenderBusy = false;
  private userCameraDirty = false;
  private userInteracting = false;
  private lastUserInteractionMs = performance.now();
  private lastTickMs = performance.now();
  private elapsed = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private readonly drsGovernor: DynamicResolutionGovernor;

  private pointerDownPos = { x: 0, y: 0 };
  private onSelectElement?: (elementId: string | null) => void;
  private onMetrics?: (metrics: WorldPerformanceMetrics) => void;
  private onLivePlayerUpdate?: (state: LiveAnimationPlayerState) => void;
  private onAnimationFrameSync?: (frame: MontageFrameSync) => void;
  private onHouseGroupPreview?: (layout: HouseGroupLayoutConfig) => void;
  private onCommitHouseGroupLayout?: (layout: HouseGroupLayoutConfig) => void;
  private onResidentGroupMovePreview?: (layout: DynamicGroupMoveLayout | null) => void;
  private onCommitResidentGroupMove?: (layout: DynamicGroupMoveLayout) => void;

  private readonly houseStageTracker = new ElementResourceTracker();
  private readonly houseGroupStage = new THREE.Group();
  private houseStageHeroRig: HeroHouseRig | null = null;
  private readonly houseStageNeighborRigs: NeighborHouseRig[] = [];
  private readonly houseStageArrows: THREE.ArrowHelper[] = [];
  private houseStageFrameLine: THREE.LineLoop | null = null;
  private houseStageFrameMat: THREE.LineBasicMaterial | null = null;
  private houseStageDragPad: THREE.Mesh | null = null;
  private houseStageDragPadMat: THREE.MeshBasicMaterial | null = null;
  private activeHouseGroupLayout: HouseGroupLayoutConfig;
  private houseGroupMoveMode = false;
  private showDistrictBoundaries = true;
  private isDraggingHouseGroup = false;

  private readonly residentOverlayTracker = new ElementResourceTracker();
  private readonly residentMoveOverlay = new THREE.Group();
  private residentMoveFrameLine: THREE.LineLoop | null = null;
  private residentMoveFrameMat: THREE.LineBasicMaterial | null = null;
  private residentMoveDragPad: THREE.Mesh | null = null;
  private residentMoveDragPadMat: THREE.MeshBasicMaterial | null = null;
  private readonly residentMoveArrows: THREE.ArrowHelper[] = [];
  private residentMoveTarget: { groupId: string; groupName: string; elementIds?: string[] } | null = null;
  private activeResidentMoveLayout: DynamicGroupMoveLayout | null = null;
  private committedResidentSnapshot: Array<{
    elementId: string;
    x: number;
    y: number;
    z: number;
    rotationY: number;
  }> = [];
  private isDraggingResidentGroup = false;

  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.4);
  private readonly dragHitPoint = new THREE.Vector3();
  private dragOffsetX = 0;
  private dragOffsetZ = 0;

  private livePlayer: LiveAnimationPlayerState = createInitialLivePlayerState();
  private lastLivePlayerUiSyncMs = 0;

  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere();
  private resizeObserver: ResizeObserver | null = null;
  private lastLiveEvalAspect = 0;

  constructor(
    private readonly mountContainer: HTMLElement,
    options?: {
      initialConfig?: WorldConfig;
      initialHouseGroupLayout?: HouseGroupLayoutConfig;
      onSelectElement?: (elementId: string | null) => void;
      onMetrics?: (metrics: WorldPerformanceMetrics) => void;
      onLivePlayerUpdate?: (state: LiveAnimationPlayerState) => void;
      onAnimationFrameSync?: (frame: MontageFrameSync) => void;
      onHouseGroupPreview?: (layout: HouseGroupLayoutConfig) => void;
      onCommitHouseGroupLayout?: (layout: HouseGroupLayoutConfig) => void;
      onResidentGroupMovePreview?: (layout: DynamicGroupMoveLayout | null) => void;
      onCommitResidentGroupMove?: (layout: DynamicGroupMoveLayout) => void;
    }
  ) {
    this.onSelectElement = options?.onSelectElement;
    this.onMetrics = options?.onMetrics;
    this.onLivePlayerUpdate = options?.onLivePlayerUpdate;
    this.onAnimationFrameSync = options?.onAnimationFrameSync;
    this.onHouseGroupPreview = options?.onHouseGroupPreview;
    this.onCommitHouseGroupLayout = options?.onCommitHouseGroupLayout;
    this.onResidentGroupMovePreview = options?.onResidentGroupMovePreview;
    this.onCommitResidentGroupMove = options?.onCommitResidentGroupMove;
    this.activeHouseGroupLayout =
      options?.initialHouseGroupLayout ?? getDefaultHouseGroupLayout();
    this.isSoftwareGl = detectSoftwareWebGL();
    this.activeConfig = sanitizeWorldConfig(options?.initialConfig, DEFAULT_WORLD_CONFIG);

    const width = Math.max(mountContainer.clientWidth, 160);
    const height = Math.max(mountContainer.clientHeight, 160);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.maxTextureSize = this.renderer.capabilities.maxTextureSize || 2048;
    const gl = this.renderer.getContext();
    const ctxAttrs = gl.getContextAttributes();
    this.antialiasActive = Boolean(ctxAttrs?.antialias);

    let rendererStr = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      }
    } catch {
      // Ignore debug renderer query error
    }
    this.deviceProfile = detectDeviceHardwareProfile(this.isSoftwareGl, rendererStr);
    this.shadowsEnabled =
      !this.isSoftwareGl &&
      this.deviceProfile.maxLiveShadowSize > 0 &&
      this.activeConfig.lighting.shadowsEnabled;

    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const effectiveCap = Math.min(
      this.activeConfig.rendering.pixelRatioCap,
      this.deviceProfile.maxLivePixelRatio
    );
    const initRatio = this.isSoftwareGl
      ? 1
      : Math.max(this.deviceProfile.minLivePixelRatio, Math.min(nativeDpr, effectiveCap));
    this.lastPixelRatioCap = this.activeConfig.rendering.pixelRatioCap;
    this.drsGovernor = new DynamicResolutionGovernor(
      this.deviceProfile.minLivePixelRatio,
      Math.max(this.deviceProfile.minLivePixelRatio, Math.min(nativeDpr, effectiveCap)),
      initRatio,
      this.deviceProfile.isMobile ? 24 : 20
    );

    this.renderer.setPixelRatio(initRatio);
    this.renderer.setSize(width, height);
    this.lastViewportWidth = width;
    this.lastViewportHeight = height;
    this.lastAppliedPixelRatio = initRatio;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.activeConfig.rendering.toneMappingExposure;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    mountContainer.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(
      new THREE.Color(this.activeConfig.atmosphere.fogColor).getHex(),
      this.activeConfig.atmosphere.fogDensity
    );
    this.scene.fog = this.activeConfig.atmosphere.fogEnabled ? this.fog : null;

    // Coherent outdoor sky-dome IBL environment map & rich sunset/sky gradient backdrop
    this.envSignature = this.computeEnvSignature(
      this.activeConfig.environment,
      this.activeConfig.lighting
    );
    this.envTexture = createOutdoorSkyEnvironment(this.renderer, this.activeConfig.environment);
    this.skyBgTexture = createSkyBackgroundTexture(
      this.activeConfig.environment,
      this.activeConfig.lighting.sunAzimuthDeg,
      this.activeConfig.lighting.sunElevationDeg,
      this.activeConfig.lighting.sunColor
    );
    this.scene.background = this.skyBgTexture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = this.activeConfig.environment.envIntensity;

    this.camera = new THREE.PerspectiveCamera(46, width / height, 1.0, 5200);
    this.cameraController = new CameraController(this.camera, this.renderer.domElement, this.isSoftwareGl);
    this.cameraController.controls.addEventListener('change', () => {
      this.userCameraDirty = true;
      this.lastUserInteractionMs = performance.now();
    });
    this.cameraController.controls.addEventListener('start', () => {
      this.userInteracting = true;
      this.lastUserInteractionMs = performance.now();
      if (this.livePlayer.active && this.livePlayer.cameraMode === 'follow') {
        this.livePlayer = { ...this.livePlayer, cameraMode: 'free' };
        this.onLivePlayerUpdate?.(this.livePlayer);
      }
    });
    this.cameraController.controls.addEventListener('end', () => {
      this.userInteracting = false;
      this.lastUserInteractionMs = performance.now();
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
    const initShadowSize = Math.max(
      256,
      Math.min(
        this.activeConfig.lighting.shadowQuality,
        this.deviceProfile.maxLiveShadowSize || this.maxTextureSize,
        this.maxTextureSize
      )
    );
    this.lastShadowSize = initShadowSize;
    this.sunLight.shadow.mapSize.set(initShadowSize, initShadowSize);
    this.sunLight.shadow.camera.near = 40;
    this.sunLight.shadow.camera.far = 3600;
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
    const maxAniso = Math.min(
      this.deviceProfile.maxLiveAnisotropy,
      this.renderer.capabilities.getMaxAnisotropy()
    );
    this.terrain = createTerrain(maxAniso);
    this.river = createRiver(maxAniso, {
      lightweightWater: this.deviceProfile.preferLightweightWater,
    });
    this.roads = createRoads(maxAniso);
    this.districts = createDistricts(maxAniso, {
      castTreeShadows: this.deviceProfile.castTreeShadows,
    });

    this.scene.add(
      this.terrain.group,
      this.river.group,
      this.roads.group,
      this.districts.group
    );

    this.elementsRoot.name = 'world-mounted-elements';
    this.elementsRoot.matrixAutoUpdate = false;
    this.elementsRoot.updateMatrix();
    this.scene.add(this.elementsRoot);

    this.initHouseGroupStage();
    this.initResidentMoveOverlay();

    // Apply initial config immediately to all world layers
    this.applyWorldConfig(this.activeConfig, true);

    // Batched InstancedMesh Soft Radial Contact Shadow + Selection Highlight Ring
    this.contactShadowGeo = new THREE.PlaneGeometry(5.6, 5.6);
    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowTex = createSoftShadowTexture();
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.contactShadowMesh = new THREE.InstancedMesh(
      this.contactShadowGeo,
      this.contactShadowMat,
      this.contactShadowCapacity
    );
    this.contactShadowMesh.name = 'world-contact-shadows';
    this.contactShadowMesh.count = 0;
    this.contactShadowMesh.frustumCulled = false;
    this.contactShadowMesh.renderOrder = -1;
    this.contactShadowMesh.matrixAutoUpdate = false;
    this.contactShadowMesh.updateMatrix();
    this.scene.add(this.contactShadowMesh);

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
    this.highlightRing.matrixAutoUpdate = false;
    this.scene.add(this.highlightRing);

    // Attach SceneMountAdapter to Core without Core knowing Three.js details
    Core.attachSceneAdapter({
      mountObject: (id, renderable, placement, animateRise) =>
        this.mountElement(id, renderable, placement, animateRise),
      unmountObject: (id) => this.unmountElement(id),
      updateObjectPlacement: (id, placement) => this.updateMountedPlacement(id, placement),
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
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.handleResize();
      });
      this.resizeObserver.observe(mountContainer);
    }
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown, {
      capture: true,
    });
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove, {
      capture: true,
    });
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp, {
      capture: true,
    });
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    (window as unknown as Record<string, unknown>).__WORLD_INSPECT__ = {
      setView: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
        this.cameraController.flyTo(new THREE.Vector3(px, py, pz), new THREE.Vector3(tx, ty, tz));
        this.shadowMapDirty = true;
        this.renderScene();
      },
      setNight: (isNight: boolean) => {
        const nextCfg = applyTimeOfDayToConfig(this.activeConfig, isNight);
        this.applyWorldConfig(nextCfg, true);
        this.river.update(this.elapsed, this.nightFactor);
        this.roads.updateNight(this.nightFactor);
        this.districts.update(this.elapsed, this.nightFactor);
        this.shadowMapDirty = true;
        this.renderScene();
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
      getHouseGroupLayout: () => this.activeHouseGroupLayout,
      setHouseGroupMoveMode: (enabled: boolean) => this.setHouseGroupMoveMode(enabled),
      relocateHouseGroupTo: (x: number, z: number) => this.relocateHouseGroupTo(x, z),
      startMoveResidentGroup: (target: { groupId: string; groupName: string; elementIds?: string[] }) =>
        this.startMoveResidentGroup(target),
      stopMoveResidentGroup: () => this.stopMoveResidentGroup(),
      relocateResidentGroupTo: (x: number, z: number, commit = true) =>
        this.relocateResidentGroupTo(x, z, commit),
      getResidentMoveState: () => ({
        target: this.residentMoveTarget,
        layout: this.activeResidentMoveLayout,
      }),
      setShowDistrictBoundaries: (visible: boolean) => this.setShowDistrictBoundaries(visible),
    };

    this.startLoop();
  }

  private computeEnvSignature(env: EnvironmentConfig, lighting: WorldConfig['lighting']): string {
    return `${env.skyTopColor}|${env.skyHorizonColor}|${env.skyGroundBounceColor}|${env.sunGlowStrength.toFixed(2)}|${lighting.sunAzimuthDeg.toFixed(1)}|${lighting.sunElevationDeg.toFixed(1)}|${lighting.sunColor}`;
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
      1520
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
      Math.max(340, sunPos.y * 0.55),
      -sunPos.z * 0.72 + bal * 420
    );

    // 2. Shadows (safely guarded for Software WebGL, Mobile caps & GPU maxTextureSize)
    this.shadowsEnabled =
      this.isSoftwareGl || this.deviceProfile.maxLiveShadowSize <= 0
        ? false
        : clean.lighting.shadowsEnabled;
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    this.sunLight.castShadow = this.shadowsEnabled;
    this.sunLight.shadow.bias = clean.lighting.shadowBias;
    this.shadowMapDirty = true;

    const safeShadowSize = Math.max(
      256,
      Math.min(
        clean.lighting.shadowQuality,
        this.deviceProfile.maxLiveShadowSize || this.maxTextureSize,
        this.maxTextureSize
      )
    );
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

    // 4. Environment sky & PMREM IBL (rebuilt + previous disposed only on sky/sun changes)
    this.scene.environmentIntensity = clean.environment.envIntensity;
    const nextSig = this.computeEnvSignature(clean.environment, clean.lighting);
    if (nextSig !== this.envSignature) {
      this.envSignature = nextSig;
      const oldEnv = this.envTexture;
      const oldBg = this.skyBgTexture;
      this.envTexture = createOutdoorSkyEnvironment(this.renderer, clean.environment);
      this.skyBgTexture = createSkyBackgroundTexture(
        clean.environment,
        clean.lighting.sunAzimuthDeg,
        clean.lighting.sunElevationDeg,
        clean.lighting.sunColor
      );
      this.scene.environment = this.envTexture;
      this.scene.background = this.skyBgTexture;
      oldEnv.dispose();
      oldBg.dispose();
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
      const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const effectiveCap = Math.min(clean.rendering.pixelRatioCap, this.deviceProfile.maxLivePixelRatio);
      const nextRatio = this.isSoftwareGl
        ? 1
        : this.drsGovernor.updateBounds(
            this.deviceProfile.minLivePixelRatio,
            Math.max(this.deviceProfile.minLivePixelRatio, Math.min(nativeDpr, effectiveCap))
          );
      if (Math.abs(this.lastAppliedPixelRatio - nextRatio) > 0.01) {
        this.lastAppliedPixelRatio = nextRatio;
        this.renderer.setPixelRatio(nextRatio);
        this.handleResize();
      }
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
    this.shadowMapDirty = true;
  }

  public setShowBridgeZones(visible: boolean): void {
    this.roads.setShowProtectedZones(visible);
  }

  public setShowDistrictBoundaries(visible: boolean): void {
    this.showDistrictBoundaries = Boolean(visible);
    const filmActive =
      this.livePlayer.active && this.livePlayer.targetId === 'river-city-film-01';
    this.districts.setShowDistrictBoundaries(this.showDistrictBoundaries && !filmActive);
  }

  public setHouseGroupLayout(layout: HouseGroupLayoutConfig): void {
    this.activeHouseGroupLayout = layout;
    this.syncHouseGroupStage(layout);
    this.updateHouseGroupStageVisibility();
    if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
      this.renderScene();
    }
  }

  public setHouseGroupMoveMode(enabled: boolean): void {
    this.houseGroupMoveMode = Boolean(enabled);
    if (!this.houseGroupMoveMode && this.isDraggingHouseGroup) {
      this.isDraggingHouseGroup = false;
      this.cameraController.controls.enabled = true;
      this.renderer.domElement.style.cursor = '';
    }
    this.renderer.domElement.style.cursor = this.houseGroupMoveMode ? 'grab' : '';
    this.updateHouseGroupStageVisibility();
    if (this.houseGroupMoveMode) {
      const c = this.activeHouseGroupLayout.anchorCenter;
      const gy = getTerrainGroundHeight(c.x, c.z);
      this.cameraController.focusCoords(
        { x: c.x - 16, y: gy + 230, z: c.z + 280 },
        { x: c.x, y: gy + 2, z: c.z + 32 }
      );
    }
  }

  public relocateHouseGroupTo(centerX: number, centerZ: number): HouseGroupLayoutConfig {
    const next = relocateHouseCluster(centerX, centerZ, { snapClearOfRoads: true });
    this.activeHouseGroupLayout = next;
    this.syncHouseGroupStage(next);
    this.updateHouseGroupStageVisibility();
    this.onHouseGroupPreview?.(next);
    this.onCommitHouseGroupLayout?.(next);
    if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
      this.renderScene();
    }
    return next;
  }

  private initHouseGroupStage(): void {
    this.houseGroupStage.name = 'interactive-house-group-stage';
    const shared = createRiverCitySharedResources(this.houseStageTracker);
    this.houseStageHeroRig = buildHeroHouseRig(WATERFRONT_HOUSES[0], shared, this.houseStageTracker);
    this.houseGroupStage.add(this.houseStageHeroRig.root);

    for (let i = 1; i < WATERFRONT_HOUSES.length; i++) {
      const nRig = buildWaterfrontNeighborHouseRig(
        WATERFRONT_HOUSES[i],
        shared,
        this.houseStageTracker
      );
      nRig.root.visible = true;
      nRig.root.scale.setScalar(WATERFRONT_HOUSES[i].scale);
      this.houseStageNeighborRigs.push(nRig);
      this.houseGroupStage.add(nRig.root);
    }

    // Front-gate orientation direction arrows for all 10 houses (always aim +Z -> nearest street)
    for (let i = 0; i < 10; i++) {
      const arrow = new THREE.ArrowHelper(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 2.2, 0),
        12.5,
        i === 0 ? 0xf59e0b : 0x38bdf8,
        3.2,
        1.8
      );
      arrow.name = `house-gate-arrow-${i + 1}`;
      this.houseStageArrows.push(arrow);
      this.houseGroupStage.add(arrow);
    }

    // Bounding highlight frame + translucent grab pad covering all 10 houses
    const framePts = [
      new THREE.Vector3(-1, 0, -1),
      new THREE.Vector3(1, 0, -1),
      new THREE.Vector3(1, 0, 1),
      new THREE.Vector3(-1, 0, 1),
    ];
    const frameGeo = this.houseStageTracker.trackGeo(
      new THREE.BufferGeometry().setFromPoints(framePts)
    );
    this.houseStageFrameMat = this.houseStageTracker.trackMat(
      new THREE.LineBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.92 })
    );
    this.houseStageFrameLine = new THREE.LineLoop(frameGeo, this.houseStageFrameMat);
    this.houseStageFrameLine.renderOrder = 6;
    this.houseGroupStage.add(this.houseStageFrameLine);

    const padGeo = this.houseStageTracker.trackGeo(new THREE.PlaneGeometry(1, 1));
    padGeo.rotateX(-Math.PI / 2);
    this.houseStageDragPadMat = this.houseStageTracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.houseStageDragPad = new THREE.Mesh(padGeo, this.houseStageDragPadMat);
    this.houseStageDragPad.name = 'house-group-drag-pad';
    this.houseStageDragPad.renderOrder = 2;
    this.houseGroupStage.add(this.houseStageDragPad);

    this.scene.add(this.houseGroupStage);
    this.syncHouseGroupStage(this.activeHouseGroupLayout);
    this.updateHouseGroupStageVisibility();
  }

  private syncHouseGroupStage(layout: HouseGroupLayoutConfig): void {
    const houses = layout.houses;
    if (houses.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let avgY = 0;

    houses.forEach((h, idx) => {
      if (h.x < minX) minX = h.x;
      if (h.x > maxX) maxX = h.x;
      if (h.z < minZ) minZ = h.z;
      if (h.z > maxZ) maxZ = h.z;
      avgY += h.y;

      if (idx === 0 && this.houseStageHeroRig) {
        this.houseStageHeroRig.root.visible = true;
        this.houseStageHeroRig.root.position.set(h.x, h.y, h.z);
        this.houseStageHeroRig.root.rotation.y = h.yaw;
        this.houseStageHeroRig.root.scale.setScalar(h.scale);
      } else {
        const nRig = this.houseStageNeighborRigs[idx - 1];
        if (nRig) {
          nRig.root.visible = true;
          nRig.root.position.set(h.x, h.y, h.z);
          nRig.root.rotation.y = h.yaw;
          nRig.root.scale.setScalar(h.scale);
        }
      }

      const arrow = this.houseStageArrows[idx];
      if (arrow) {
        const fx = Math.sin(h.yaw);
        const fz = Math.cos(h.yaw);
        arrow.position.set(h.x + fx * 5.2, h.y + 1.9, h.z + fz * 5.2);
        arrow.setDirection(new THREE.Vector3(fx, 0, fz).normalize());
        arrow.visible = this.houseGroupMoveMode;
      }
    });

    avgY /= houses.length;
    const padMinX = minX - 14;
    const padMaxX = maxX + 14;
    const padMinZ = minZ - 14;
    const padMaxZ = maxZ + 14;
    const width = Math.max(24, padMaxX - padMinX);
    const depth = Math.max(24, padMaxZ - padMinZ);
    const cx = (padMinX + padMaxX) * 0.5;
    const cz = (padMinZ + padMaxZ) * 0.5;

    if (this.houseStageFrameLine) {
      const yTop = avgY + 0.75;
      const posAttr = this.houseStageFrameLine.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      posAttr.setXYZ(0, padMinX, yTop, padMinZ);
      posAttr.setXYZ(1, padMaxX, yTop, padMinZ);
      posAttr.setXYZ(2, padMaxX, yTop, padMaxZ);
      posAttr.setXYZ(3, padMinX, yTop, padMaxZ);
      posAttr.needsUpdate = true;
      this.houseStageFrameLine.geometry.computeBoundingSphere();
      this.houseStageFrameLine.visible = this.houseGroupMoveMode;
    }
    if (this.houseStageFrameMat) {
      this.houseStageFrameMat.color.set(layout.validPlacement ? '#10b981' : '#f43f5e');
    }
    if (this.houseStageDragPad && this.houseStageDragPadMat) {
      this.houseStageDragPad.position.set(cx, avgY + 0.52, cz);
      this.houseStageDragPad.scale.set(width, 1, depth);
      this.houseStageDragPad.visible = this.houseGroupMoveMode;
      this.houseStageDragPadMat.color.set(layout.validPlacement ? '#f59e0b' : '#f43f5e');
    }

    this.shadowMapDirty = true;
    this.userCameraDirty = true;
  }

  private updateHouseGroupStageVisibility(): void {
    const filmActive =
      this.livePlayer.active && this.livePlayer.targetId === 'river-city-film-01';
    this.districts.setShowDistrictBoundaries(this.showDistrictBoundaries && !filmActive);

    const showHouses = !filmActive && this.houseGroupMoveMode;
    this.houseGroupStage.visible = showHouses;

    for (const arrow of this.houseStageArrows) {
      arrow.visible = this.houseGroupMoveMode && !filmActive;
    }
    if (this.houseStageFrameLine) {
      this.houseStageFrameLine.visible = this.houseGroupMoveMode && !filmActive;
    }
    if (this.houseStageDragPad) {
      this.houseStageDragPad.visible = this.houseGroupMoveMode && !filmActive;
    }
  }

  private initResidentMoveOverlay(): void {
    this.residentMoveOverlay.name = 'resident-group-move-overlay';
    const framePts = [
      new THREE.Vector3(-1, 0, -1),
      new THREE.Vector3(1, 0, -1),
      new THREE.Vector3(1, 0, 1),
      new THREE.Vector3(-1, 0, 1),
    ];
    const frameGeo = this.residentOverlayTracker.trackGeo(
      new THREE.BufferGeometry().setFromPoints(framePts)
    );
    this.residentMoveFrameMat = this.residentOverlayTracker.trackMat(
      new THREE.LineBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.94 })
    );
    this.residentMoveFrameLine = new THREE.LineLoop(frameGeo, this.residentMoveFrameMat);
    this.residentMoveFrameLine.renderOrder = 6;
    this.residentMoveOverlay.add(this.residentMoveFrameLine);

    const padGeo = this.residentOverlayTracker.trackGeo(new THREE.PlaneGeometry(1, 1));
    padGeo.rotateX(-Math.PI / 2);
    this.residentMoveDragPadMat = this.residentOverlayTracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.residentMoveDragPad = new THREE.Mesh(padGeo, this.residentMoveDragPadMat);
    this.residentMoveDragPad.name = 'resident-group-drag-pad';
    this.residentMoveDragPad.renderOrder = 2;
    this.residentMoveOverlay.add(this.residentMoveDragPad);

    this.residentMoveOverlay.visible = false;
    this.scene.add(this.residentMoveOverlay);
  }

  private resolveResidentMoveContext(): {
    members: DynamicGroupMemberInput[];
    obstacles: Array<{ x: number; z: number; width: number; depth: number }>;
  } {
    const target = this.residentMoveTarget;
    const allElements = Core.listElements();
    if (!target) {
      return { members: [], obstacles: [] };
    }

    const explicitIds = target.elementIds ? new Set(target.elementIds) : null;
    const selectedElements = allElements.filter((el) => {
      if (!el.active || el.metadata?.isAnimationProp) return false;
      if (explicitIds && explicitIds.size > 0) {
        return explicitIds.has(el.id);
      }
      return el.metadata?.groupId === target.groupId;
    });

    const selectedSet = new Set(selectedElements.map((e) => e.id));
    const members: DynamicGroupMemberInput[] = selectedElements.map((el) => ({
      elementId: el.id,
      x: el.placement.position.x,
      z: el.placement.position.z,
      width: el.placement.footprint.width,
      depth: el.placement.footprint.depth,
      region: el.region,
    }));

    const obstacles = allElements
      .filter(
        (el) =>
          el.active &&
          !selectedSet.has(el.id) &&
          !el.metadata?.isAnimationProp &&
          !el.placement.slotId.startsWith('bridge-')
      )
      .map((el) => ({
        x: el.placement.position.x,
        z: el.placement.position.z,
        width: el.placement.footprint.width,
        depth: el.placement.footprint.depth,
      }));

    return { members, obstacles };
  }

  private applyResidentMoveWrappers(layout: DynamicGroupMoveLayout): void {
    for (const m of layout.members) {
      const entry = this.mounted.get(m.elementId);
      if (!entry) continue;
      entry.animatingRise = false;
      entry.targetY = m.y;
      entry.wrapper.position.set(m.x, m.y, m.z);
      entry.wrapper.rotation.y = m.yaw;
      entry.wrapper.matrixAutoUpdate = false;
      entry.wrapper.updateMatrix();
      if (this.highlightedElementId === m.elementId) {
        this.highlightRing.position.set(m.x, m.y + 0.08, m.z);
        this.highlightRing.updateMatrix();
      }
    }
    this.contactShadowsDirty = true;
    this.shadowMapDirty = true;
    this.userCameraDirty = true;
  }

  private revertResidentMoveWrappers(): void {
    for (const snap of this.committedResidentSnapshot) {
      const entry = this.mounted.get(snap.elementId);
      if (!entry) continue;
      entry.animatingRise = false;
      entry.targetY = snap.y;
      entry.wrapper.position.set(snap.x, snap.y, snap.z);
      entry.wrapper.rotation.y = snap.rotationY;
      entry.wrapper.matrixAutoUpdate = false;
      entry.wrapper.updateMatrix();
    }
    this.contactShadowsDirty = true;
    this.shadowMapDirty = true;
    this.userCameraDirty = true;
  }

  private syncResidentMoveOverlay(layout: DynamicGroupMoveLayout | null): void {
    if (!layout || layout.members.length === 0) {
      this.residentMoveOverlay.visible = false;
      for (const arrow of this.residentMoveArrows) {
        arrow.visible = false;
      }
      return;
    }

    while (this.residentMoveArrows.length < layout.members.length) {
      const idx = this.residentMoveArrows.length;
      const arrow = new THREE.ArrowHelper(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 2, 0),
        12,
        idx === 0 ? 0xf59e0b : 0x38bdf8,
        3.0,
        1.7
      );
      arrow.name = `resident-gate-arrow-${idx + 1}`;
      this.residentMoveArrows.push(arrow);
      this.residentMoveOverlay.add(arrow);
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let avgY = 0;

    layout.members.forEach((m, idx) => {
      const halfW = m.width * 0.5;
      const halfD = m.depth * 0.5;
      if (m.x - halfW < minX) minX = m.x - halfW;
      if (m.x + halfW > maxX) maxX = m.x + halfW;
      if (m.z - halfD < minZ) minZ = m.z - halfD;
      if (m.z + halfD > maxZ) maxZ = m.z + halfD;
      avgY += m.y;

      const arrow = this.residentMoveArrows[idx];
      if (arrow) {
        const fx = Math.sin(m.yaw);
        const fz = Math.cos(m.yaw);
        arrow.position.set(m.x + fx * 5.0, m.y + 2.0, m.z + fz * 5.0);
        arrow.setDirection(new THREE.Vector3(fx, 0, fz).normalize());
        arrow.visible = true;
      }
    });

    for (let i = layout.members.length; i < this.residentMoveArrows.length; i++) {
      this.residentMoveArrows[i].visible = false;
    }

    avgY /= layout.members.length;
    const padMinX = minX - 10;
    const padMaxX = maxX + 10;
    const padMinZ = minZ - 10;
    const padMaxZ = maxZ + 10;
    const width = Math.max(20, padMaxX - padMinX);
    const depth = Math.max(20, padMaxZ - padMinZ);
    const cx = (padMinX + padMaxX) * 0.5;
    const cz = (padMinZ + padMaxZ) * 0.5;

    if (this.residentMoveFrameLine && this.residentMoveFrameMat) {
      const yTop = avgY + 0.85;
      const posAttr = this.residentMoveFrameLine.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      posAttr.setXYZ(0, padMinX, yTop, padMinZ);
      posAttr.setXYZ(1, padMaxX, yTop, padMinZ);
      posAttr.setXYZ(2, padMaxX, yTop, padMaxZ);
      posAttr.setXYZ(3, padMinX, yTop, padMaxZ);
      posAttr.needsUpdate = true;
      this.residentMoveFrameLine.geometry.computeBoundingSphere();
      this.residentMoveFrameMat.color.set(layout.validPlacement ? '#10b981' : '#f43f5e');
      this.residentMoveFrameLine.visible = true;
    }

    if (this.residentMoveDragPad && this.residentMoveDragPadMat) {
      this.residentMoveDragPad.position.set(cx, avgY + 0.55, cz);
      this.residentMoveDragPad.scale.set(width, 1, depth);
      this.residentMoveDragPadMat.color.set(layout.validPlacement ? '#f59e0b' : '#f43f5e');
      this.residentMoveDragPad.visible = true;
    }

    this.residentMoveOverlay.visible = true;
    this.userCameraDirty = true;
  }

  public startMoveResidentGroup(target: {
    groupId: string;
    groupName: string;
    elementIds?: string[];
  }): DynamicGroupMoveLayout | null {
    this.houseGroupMoveMode = false;
    this.updateHouseGroupStageVisibility();
    this.residentMoveTarget = { ...target };

    const { members, obstacles } = this.resolveResidentMoveContext();
    if (members.length === 0) {
      this.stopMoveResidentGroup();
      return null;
    }

    const allEls = Core.listElements();
    this.committedResidentSnapshot = members.map((m) => {
      const el = allEls.find((item) => item.id === m.elementId);
      return {
        elementId: m.elementId,
        x: el?.placement.position.x ?? m.x,
        y: el?.placement.position.y ?? getTerrainGroundHeight(m.x, m.z),
        z: el?.placement.position.z ?? m.z,
        rotationY: el?.placement.rotationY ?? 0,
      };
    });

    let sumX = 0;
    let sumZ = 0;
    for (const m of members) {
      sumX += m.x;
      sumZ += m.z;
    }
    const cx = sumX / members.length;
    const cz = sumZ / members.length;

    const initialLayout = relocateDynamicHouseGroup(
      target.groupId,
      target.groupName,
      members,
      cx,
      cz,
      { snapClearOfRoads: false, externalObstacles: obstacles }
    );
    this.activeResidentMoveLayout = initialLayout;
    this.syncResidentMoveOverlay(initialLayout);
    this.renderer.domElement.style.cursor = 'grab';
    this.onResidentGroupMovePreview?.(initialLayout);

    let maxSpan = 28;
    for (const m of initialLayout.members) {
      const d = Math.hypot(m.x - initialLayout.anchorCenter.x, m.z - initialLayout.anchorCenter.z);
      if (d + Math.max(m.width, m.depth) > maxSpan) {
        maxSpan = d + Math.max(m.width, m.depth);
      }
    }
    const camRadius = Math.max(70, Math.min(340, maxSpan * 1.8 + 45));
    const gy = getTerrainGroundHeight(
      initialLayout.anchorCenter.x,
      initialLayout.anchorCenter.z
    );
    this.cameraController.focusCoords(
      {
        x: initialLayout.anchorCenter.x - camRadius * 0.12,
        y: gy + camRadius * 0.92,
        z: initialLayout.anchorCenter.z + camRadius * 1.05,
      },
      {
        x: initialLayout.anchorCenter.x,
        y: gy + 2,
        z: initialLayout.anchorCenter.z + 10,
      }
    );

    if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
      this.renderScene();
    }
    return initialLayout;
  }

  public stopMoveResidentGroup(): void {
    this.residentMoveTarget = null;
    this.activeResidentMoveLayout = null;
    this.committedResidentSnapshot = [];
    this.isDraggingResidentGroup = false;
    this.cameraController.controls.enabled = true;
    this.renderer.domElement.style.cursor = this.houseGroupMoveMode ? 'grab' : '';
    this.syncResidentMoveOverlay(null);
    this.onResidentGroupMovePreview?.(null);
    if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
      this.renderScene();
    }
  }

  public relocateResidentGroupTo(
    centerX: number,
    centerZ: number,
    commit = true
  ): DynamicGroupMoveLayout | null {
    if (!this.residentMoveTarget) return null;
    const { members, obstacles } = this.resolveResidentMoveContext();
    if (members.length === 0) return null;

    const preview = relocateDynamicHouseGroup(
      this.residentMoveTarget.groupId,
      this.residentMoveTarget.groupName,
      members,
      centerX,
      centerZ,
      { snapClearOfRoads: true, externalObstacles: obstacles }
    );
    this.activeResidentMoveLayout = preview;
    this.applyResidentMoveWrappers(preview);
    this.syncResidentMoveOverlay(preview);
    this.onResidentGroupMovePreview?.(preview);

    if (commit) {
      if (preview.validPlacement) {
        this.committedResidentSnapshot = preview.members.map((m) => ({
          elementId: m.elementId,
          x: m.x,
          y: m.y,
          z: m.z,
          rotationY: m.yaw,
        }));
        this.onCommitResidentGroupMove?.(preview);
      } else {
        this.revertResidentMoveWrappers();
        this.onCommitResidentGroupMove?.(preview);
      }
    }

    if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
      this.renderScene();
    }
    return preview;
  }

  private updateMountedPlacement(elementId: string, placement: PlacementAssignment): void {
    const entry = this.mounted.get(elementId);
    if (!entry) return;
    entry.animatingRise = false;
    entry.targetY = placement.position.y;
    entry.wrapper.position.set(
      placement.position.x,
      placement.position.y,
      placement.position.z
    );
    entry.wrapper.rotation.y = placement.rotationY;
    entry.wrapper.matrixAutoUpdate = false;
    entry.wrapper.updateMatrix();
    if (this.highlightedElementId === elementId) {
      this.highlightRing.position.set(
        placement.position.x,
        placement.position.y + 0.08,
        placement.position.z
      );
      this.highlightRing.updateMatrix();
    }
    this.contactShadowsDirty = true;
    this.shadowMapDirty = true;
    this.userCameraDirty = true;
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

  public setAnimationFrameSyncHandler(handler?: (frame: MontageFrameSync) => void): void {
    this.onAnimationFrameSync = handler;
    if (handler) {
      this.emitAnimationFrameSync();
    }
  }

  private emitAnimationFrameSync(): void {
    if (!this.onAnimationFrameSync) return;
    const width = Math.max(this.mountContainer.clientWidth, 160);
    const height = Math.max(this.mountContainer.clientHeight, 160);

    if (this.livePlayer.active && this.livePlayer.targetId) {
      this.onAnimationFrameSync({
        active: true,
        playing: this.livePlayer.playing,
        timeSeconds: this.livePlayer.currentTimeSeconds,
        durationSeconds: this.livePlayer.durationSeconds,
        width,
        height,
      });
      return;
    }

    const ownerId = this.cameraController.getActiveCinematicOwner();
    if (ownerId) {
      const anim = Core.getElementAnimationStatus(ownerId);
      if (anim?.hasAnimation) {
        this.onAnimationFrameSync({
          active: true,
          playing: anim.playing,
          timeSeconds: anim.currentTimeSeconds ?? 0,
          durationSeconds: anim.durationSeconds ?? 23,
          width,
          height,
        });
        return;
      }
    }

    this.onAnimationFrameSync({
      active: false,
      playing: false,
      timeSeconds: 0,
      durationSeconds: 0,
      width,
      height,
    });
  }

  private getEffectiveLiveLighting(): {
    nightFactor: number;
    isNight: boolean;
    viewportAspect: number;
  } {
    const viewportAspect = this.camera.aspect || 16 / 9;
    if (this.livePlayer.active) {
      if (this.livePlayer.lightingMode === 'daylight') {
        return { nightFactor: 0, isNight: false, viewportAspect };
      }
      if (this.livePlayer.lightingMode === 'night') {
        return { nightFactor: 1, isNight: true, viewportAspect };
      }
    }
    return {
      nightFactor: this.nightFactor,
      isNight: this.nightFactor > 0.5,
      viewportAspect,
    };
  }

  private applyLivePlayerLightingVisuals(mode: LiveAnimationPlayerState['lightingMode'], active: boolean): void {
    if (!active || mode === 'live') {
      this.applyWorldConfig(this.activeConfig, true);
      return;
    }
    const previewCfg = applyTimeOfDayToConfig(this.activeConfig, mode === 'night');
    const savedConfig = this.activeConfig;
    this.applyWorldConfig(previewCfg, true);
    this.activeConfig = savedConfig;
  }

  public setLivePlayerState(next: LiveAnimationPlayerState): void {
    const prev = this.livePlayer;
    this.livePlayer = { ...next };

    if (
      prev.active &&
      prev.targetKind === 'element' &&
      prev.targetId &&
      (!next.active || next.targetKind !== 'element' || next.targetId !== prev.targetId)
    ) {
      Core.interactElement(prev.targetId, 'stop');
    }

    if (!next.active || !next.targetId) {
      Core.setLivePlayerManaged(null, false);
      Core.setActiveAnimationGroup(null);
      if (prev.active && prev.targetId && this.cameraController.isCinematicOwner(prev.targetId)) {
        this.cameraController.releaseCinematic(prev.targetId);
      }
      if (prev.active && prev.lightingMode !== 'live') {
        this.applyWorldConfig(this.activeConfig, true);
      }
      this.updateHouseGroupStageVisibility();
      this.emitAnimationFrameSync();
      return;
    }
    this.updateHouseGroupStageVisibility();

    const isGroupTarget = next.targetKind === 'group' && Boolean(next.groupId);
    if (isGroupTarget && next.groupId) {
      Core.setLivePlayerManagedGroup(next.groupId);
    } else {
      Core.setActiveAnimationGroup(null);
      Core.setLivePlayerManaged(next.targetId, true);

      if (next.isCameraDirector) {
        const targetChanged = !prev.active || prev.targetId !== next.targetId;
        const jumpedTime = Math.abs(next.currentTimeSeconds - prev.currentTimeSeconds) > 0.35;
        if (targetChanged || jumpedTime) {
          Core.interactElement(next.targetId, `seek:${next.currentTimeSeconds}`);
        }
        if (next.playing && (!prev.playing || targetChanged || jumpedTime || next.speed !== prev.speed)) {
          Core.interactElement(next.targetId, 'play');
        } else if (!next.playing && (prev.playing || targetChanged)) {
          Core.interactElement(next.targetId, 'pause');
        }
      }
    }

    if (prev.lightingMode !== next.lightingMode || !prev.active) {
      this.applyLivePlayerLightingVisuals(next.lightingMode, true);
    }

    const switchedTarget = prev.targetId !== next.targetId || !prev.active;
    const switchedToFollow = next.cameraMode === 'follow' && prev.cameraMode !== 'follow';

    if (isGroupTarget && next.groupId) {
      if (prev.active && prev.targetId && this.cameraController.isCinematicOwner(prev.targetId)) {
        this.cameraController.releaseCinematic(prev.targetId);
      }
      if ((switchedTarget || switchedToFollow) && next.cameraMode === 'follow') {
        const groupSummary = Core.listGroups().find((g) => g.groupId === next.groupId);
        if (groupSummary) {
          const leadId = groupSummary.elementIds[0] ?? null;
          const leadStatus = leadId ? Core.getElementStatus(leadId) : null;
          this.highlightElement(leadId);
          this.onSelectElement?.(null);

          if (groupSummary.boundingRadius <= 95) {
            this.cameraController.focusPosition(
              groupSummary.centroid,
              Math.max(24, Math.min(58, groupSummary.boundingRadius * 1.45)),
              0.35
            );
          } else if (leadStatus?.ok && leadStatus.data) {
            this.cameraController.focusPosition(
              leadStatus.data.placement.position,
              28,
              leadStatus.data.placement.rotationY
            );
          } else {
            this.cameraController.focusPosition(groupSummary.centroid, 32, 0.35);
          }
        }
      }
      const env = this.getEffectiveLiveLighting();
      Core.evaluateGroupAt(next.groupId, next.currentTimeSeconds, env, this.camera.position);
      this.shadowMapDirty = true;
      this.userCameraDirty = true;
      return;
    }

    if (next.isCameraDirector) {
      if (next.cameraMode === 'free' && this.cameraController.isCinematicOwner(next.targetId)) {
        this.cameraController.releaseCinematic(next.targetId);
      } else if (next.cameraMode === 'follow' && !this.cameraController.isCinematicOwner(next.targetId)) {
        this.cameraController.acquireCinematic(next.targetId, () => {
          if (this.livePlayer.active && this.livePlayer.cameraMode === 'follow') {
            this.livePlayer = { ...this.livePlayer, cameraMode: 'free' };
            this.onLivePlayerUpdate?.(this.livePlayer);
          }
        });
      }
    } else if (switchedTarget || switchedToFollow) {
      if (next.cameraMode === 'follow') {
        const res = Core.getElementStatus(next.targetId);
        if (res.ok && res.data) {
          this.highlightElement(next.targetId);
          this.onSelectElement?.(next.targetId);
          this.cameraController.focusPosition(
            res.data.placement.position,
            res.data.interaction?.focusZoomDistance ?? 18,
            res.data.placement.rotationY
          );
        }
      }
    }

    const env = this.getEffectiveLiveLighting();
    Core.evaluateElementAt(next.targetId, next.currentTimeSeconds, env, this.camera.position);
    this.shadowMapDirty = true;
    this.userCameraDirty = true;
    this.emitAnimationFrameSync();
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
    this.highlightRing.updateMatrix();
    this.highlightRing.visible = true;
  }

  private ensureContactShadowCapacity(needed: number): void {
    if (needed <= this.contactShadowCapacity) return;
    const nextCapacity = Math.max(needed + 32, this.contactShadowCapacity * 2);
    const oldMesh = this.contactShadowMesh;
    this.scene.remove(oldMesh);
    oldMesh.dispose();
    this.contactShadowCapacity = nextCapacity;
    this.contactShadowMesh = new THREE.InstancedMesh(
      this.contactShadowGeo,
      this.contactShadowMat,
      nextCapacity
    );
    this.contactShadowMesh.name = 'world-contact-shadows';
    this.contactShadowMesh.count = 0;
    this.contactShadowMesh.frustumCulled = false;
    this.contactShadowMesh.renderOrder = -1;
    this.contactShadowMesh.matrixAutoUpdate = false;
    this.contactShadowMesh.updateMatrix();
    this.scene.add(this.contactShadowMesh);
  }

  private syncContactShadows(): void {
    this.ensureContactShadowCapacity(this.mounted.size);
    let idx = 0;
    for (const entry of this.mounted.values()) {
      if (!entry.hasContactShadow || !entry.wrapper.visible) continue;
      _dummyPos.set(entry.wrapper.position.x, entry.wrapper.position.y + 0.03, entry.wrapper.position.z);
      _dummyQuat.setFromAxisAngle(_yAxis, entry.wrapper.rotation.y);
      _dummyScale.set(entry.shadowScaleX, 1, entry.shadowScaleZ);
      _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.contactShadowMesh.setMatrixAt(idx, _dummyMatrix);
      idx += 1;
    }
    this.contactShadowMesh.count = idx;
    this.contactShadowMesh.instanceMatrix.needsUpdate = true;
    this.contactShadowsDirty = false;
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

    const isBridge = placement.slotId.startsWith('bridge-');
    const alwaysVisible = isBridge;

    const wrapper = new THREE.Group();
    wrapper.name = `mounted-${elementId}`;
    wrapper.userData.elementId = elementId;

    const startY = animateRise ? placement.position.y - 3.6 : placement.position.y;
    wrapper.position.set(placement.position.x, startY, placement.position.z);
    wrapper.rotation.y = placement.rotationY;

    renderable.traverse((child) => {
      child.userData.elementId = elementId;
    });
    applyElementTextureAnisotropy(
      renderable,
      Math.min(this.deviceProfile.maxLiveAnisotropy, this.renderer.capabilities.getMaxAnisotropy())
    );
    wrapper.add(renderable);

    wrapper.updateMatrixWorld(true);
    _measureBox.setFromObject(wrapper);
    if (_measureBox.isEmpty()) {
      _measureSphere.center.copy(wrapper.position);
      _measureSphere.radius = Math.max(placement.footprint.width, placement.footprint.depth, 6);
    } else {
      _measureBox.getBoundingSphere(_measureSphere);
    }
    const localCenter = _measureSphere.center.clone().sub(wrapper.position);
    const localRadius = Math.max(_measureSphere.radius, 3);

    const shadowCastMeshes: THREE.Mesh[] = [];
    renderable.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.castShadow) {
        shadowCastMeshes.push(obj);
      }
    });

    if (!animateRise) {
      wrapper.matrixAutoUpdate = false;
      wrapper.updateMatrix();
    }

    this.elementsRoot.add(wrapper);
    this.pickables.push(renderable);

    this.mounted.set(elementId, {
      elementId,
      wrapper,
      content: renderable,
      targetY: placement.position.y,
      riseProgress: animateRise ? 0 : 1,
      animatingRise: animateRise,
      isBridge,
      alwaysVisible,
      localCenter,
      localRadius,
      shadowScaleX: Math.max(placement.footprint.width / 4.8, 0.6),
      shadowScaleZ: Math.max(placement.footprint.depth / 4.8, 0.6),
      hasContactShadow: !isBridge,
      shadowCastMeshes,
      shadowsCulledByDist: false,
    });
    this.contactShadowsDirty = true;
    this.shadowMapDirty = true;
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
    this.contactShadowsDirty = true;
    this.shadowMapDirty = true;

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

  private updateVisibilityAndShadows(): void {
    this.camera.updateMatrixWorld();
    this.projScreenMatrix.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse
    );
    this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    let visibilityChanged = false;

    for (const entry of this.mounted.values()) {
      let nextVisible = true;
      if (!entry.alwaysVisible && !entry.animatingRise) {
        this.cullSphere.center.copy(entry.wrapper.position).add(entry.localCenter);
        // Include +34m shadow-throw margin so off-edge buildings casting shadows into view stay active
        this.cullSphere.radius = entry.localRadius + 34;
        nextVisible = this.frustum.intersectsSphere(this.cullSphere);
      }

      if (entry.wrapper.visible !== nextVisible) {
        entry.wrapper.visible = nextVisible;
        visibilityChanged = true;
        if (entry.hasContactShadow) {
          this.contactShadowsDirty = true;
        }
      }

      // Distance shadow caster LOD for smaller buildings/props beyond 420m
      if (
        this.shadowsEnabled &&
        nextVisible &&
        !entry.isBridge &&
        entry.localRadius < 18 &&
        entry.shadowCastMeshes.length > 0
      ) {
        const dx = entry.wrapper.position.x - camX;
        const dz = entry.wrapper.position.z - camZ;
        const distSq = dx * dx + dz * dz;
        const shouldCullShadows = entry.shadowsCulledByDist
          ? distSq > 390 * 390
          : distSq > 420 * 420;
        if (shouldCullShadows !== entry.shadowsCulledByDist) {
          entry.shadowsCulledByDist = shouldCullShadows;
          const cast = !shouldCullShadows;
          for (let i = 0; i < entry.shadowCastMeshes.length; i++) {
            entry.shadowCastMeshes[i].castShadow = cast;
          }
          this.shadowMapDirty = true;
        }
      }
    }

    if (visibilityChanged) {
      this.frustumShadowDirty = true;
    }
    if (this.contactShadowsDirty) {
      this.syncContactShadows();
    }

    if (this.shadowsEnabled) {
      if (this.sunLight.intensity < 0.05) {
        // Night scene has virtually zero directional sun — skip costly shadow-map pass completely
        this.renderer.shadowMap.needsUpdate = false;
        this.shadowMapDirty = false;
        this.frustumShadowDirty = false;
      } else {
        const animStats = Core.getAnimationStats();
        const stride = this.deviceProfile.isMobile ? 5 : 3;
        this.shadowFrameCounter = (this.shadowFrameCounter + 1) % stride;
        const hasMovingCasters = animStats.updatedLastTick > 0;
        if (
          this.shadowMapDirty ||
          ((this.frustumShadowDirty || hasMovingCasters) && this.shadowFrameCounter === 0)
        ) {
          this.renderer.shadowMap.needsUpdate = true;
          this.shadowMapDirty = false;
          this.frustumShadowDirty = false;
        }
      }
    }
  }

  private renderScene(): number {
    this.updateVisibilityAndShadows();
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    return performance.now() - t0;
  }

  private startLoop(): void {
    this.lastTickMs = performance.now();
    const tick = () => {
      if (this.disposed) return;

      const scheduleNext = (idleOnMobile: boolean) => {
        if (this.isSoftwareGl) {
          this.afterDraw(tick);
        } else if (idleOnMobile) {
          this.frameId = window.setTimeout(tick, 34);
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

      let anyRising = false;
      for (const entry of this.mounted.values()) {
        if (!entry.animatingRise) continue;
        anyRising = true;
        entry.riseProgress = Math.min(entry.riseProgress + delta * 1.45, 1);
        const eased = 1 - Math.pow(1 - entry.riseProgress, 3);
        entry.wrapper.position.y = THREE.MathUtils.lerp(entry.targetY - 3.6, entry.targetY, eased);
        if (entry.hasContactShadow) {
          this.contactShadowsDirty = true;
        }
        this.shadowMapDirty = true;
        if (entry.riseProgress >= 1) {
          entry.wrapper.position.y = entry.targetY;
          entry.animatingRise = false;
          entry.wrapper.matrixAutoUpdate = false;
          entry.wrapper.updateMatrix();
        }
      }

      const effectiveEnv = this.getEffectiveLiveLighting();

      this.river.update(this.elapsed, effectiveEnv.nightFactor);
      this.roads.updateNight(effectiveEnv.nightFactor);
      this.districts.update(this.elapsed, effectiveEnv.nightFactor);

      if (this.highlightRing.visible) {
        const s = 1 + Math.sin(this.elapsed * 3.5) * 0.05;
        this.highlightRing.scale.set(s, 1, s);
        this.highlightRing.updateMatrix();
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
        effectiveEnv,
        this.camera.position
      );

      const liveTargetId = this.livePlayer.targetId;
      if (this.livePlayer.active && liveTargetId) {
        let shouldEvalLive = false;
        const aspectChanged =
          Math.abs(effectiveEnv.viewportAspect - this.lastLiveEvalAspect) > 0.008;
        if (this.livePlayer.playing) {
          const advanced = stepLivePlayback(this.livePlayer, delta);
          const flippedToStopped = !advanced.playing && this.livePlayer.playing;
          this.livePlayer = advanced;
          shouldEvalLive = true;
          if (flippedToStopped || now - this.lastLivePlayerUiSyncMs >= 150) {
            this.lastLivePlayerUiSyncMs = now;
            this.onLivePlayerUpdate?.({ ...this.livePlayer });
          }
        } else if (
          aspectChanged ||
          Math.abs(
            effectiveEnv.nightFactor -
              (this.livePlayer.lightingMode === 'night'
                ? 1
                : this.livePlayer.lightingMode === 'daylight'
                  ? 0
                  : this.nightFactor)
          ) > 0.002
        ) {
          shouldEvalLive = true;
        }
        if (shouldEvalLive) {
          this.lastLiveEvalAspect = effectiveEnv.viewportAspect;
          if (this.livePlayer.targetKind === 'group' && this.livePlayer.groupId) {
            Core.evaluateGroupAt(
              this.livePlayer.groupId,
              this.livePlayer.currentTimeSeconds,
              effectiveEnv,
              this.camera.position
            );
          } else {
            Core.evaluateElementAt(
              liveTargetId,
              this.livePlayer.currentTimeSeconds,
              effectiveEnv,
              this.camera.position
            );
          }
        }
      }

      this.emitAnimationFrameSync();

      // Adaptive Dynamic Resolution Scaling MUST run BEFORE renderScene() so setSize/setPixelRatio
      // never clears the freshly rendered WebGL backbuffer after drawing (prevents blackout flicker).
      const isCameraMotion =
        this.userInteracting ||
        this.cameraController.isTransitioning() ||
        Boolean(this.cameraController.getActiveCinematicOwner()) ||
        now - this.lastUserInteractionMs < 850;
      if (!this.isSoftwareGl && !this.offlineRenderBusy) {
        const adjustedScale = this.drsGovernor.recordFrame(
          this.lastRenderDurationMs,
          now,
          isCameraMotion
        );
        if (adjustedScale !== null && Math.abs(this.lastAppliedPixelRatio - adjustedScale) > 0.02) {
          this.lastAppliedPixelRatio = adjustedScale;
          this.renderer.setPixelRatio(adjustedScale);
          const cw = Math.max(this.mountContainer.clientWidth, 160);
          const ch = Math.max(this.mountContainer.clientHeight, 160);
          this.lastViewportWidth = cw;
          this.lastViewportHeight = ch;
          this.renderer.setSize(cw, ch, false);
        }
      }

      this.lastRenderDurationMs = this.renderScene();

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

      const animStats = Core.getAnimationStats();
      const nightTransitioning = Math.abs(this.nightFactor - this.targetNightFactor) > 0.002;
      const idleOnMobile =
        this.deviceProfile.isMobile &&
        !isCameraMotion &&
        !anyRising &&
        !nightTransitioning &&
        animStats.updatedLastTick === 0;

      scheduleNext(idleOnMobile);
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

  public resize(): void {
    this.handleResize();
  }

  private handleResize = (): void => {
    const w = Math.max(this.mountContainer.clientWidth, 160);
    const h = Math.max(this.mountContainer.clientHeight, 160);
    const curRatio = this.renderer.getPixelRatio();
    const sizeChanged =
      w !== this.lastViewportWidth ||
      h !== this.lastViewportHeight ||
      Math.abs(curRatio - this.lastAppliedPixelRatio) > 0.001;

    if (!sizeChanged) return;

    this.lastViewportWidth = w;
    this.lastViewportHeight = h;
    this.lastAppliedPixelRatio = curRatio;

    const nextAspect = w / h;
    if (Math.abs(this.camera.aspect - nextAspect) > 1e-4) {
      this.camera.aspect = nextAspect;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.setSize(w, h, false);
    if (this.livePlayer.active && this.livePlayer.targetId) {
      this.userCameraDirty = true;
    }
    if (!this.disposed && !this.offlineRenderBusy) {
      this.renderScene();
    }
  };

  private computeNdcFromEvent(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    if (e.button !== 0) return;

    if (this.residentMoveTarget && this.activeResidentMoveLayout) {
      this.computeNdcFromEvent(e);
      _raycaster.setFromCamera(_pointerNdc, this.camera);

      const anchor = this.activeResidentMoveLayout.anchorCenter;
      const anchorGroundY = getTerrainGroundHeight(anchor.x, anchor.z);
      this.dragPlane.set(new THREE.Vector3(0, 1, 0), -anchorGroundY);

      let grabbed = _raycaster.intersectObject(this.residentMoveOverlay, true).length > 0;
      const hasPlaneHit = _raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint) !== null;

      if (!grabbed && hasPlaneHit) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const m of this.activeResidentMoveLayout.members) {
          if (m.x - m.width * 0.5 < minX) minX = m.x - m.width * 0.5;
          if (m.x + m.width * 0.5 > maxX) maxX = m.x + m.width * 0.5;
          if (m.z - m.depth * 0.5 < minZ) minZ = m.z - m.depth * 0.5;
          if (m.z + m.depth * 0.5 > maxZ) maxZ = m.z + m.depth * 0.5;
        }
        grabbed =
          this.dragHitPoint.x >= minX - 18 &&
          this.dragHitPoint.x <= maxX + 18 &&
          this.dragHitPoint.z >= minZ - 18 &&
          this.dragHitPoint.z <= maxZ + 18;
      }

      if (grabbed && hasPlaneHit) {
        this.isDraggingResidentGroup = true;
        this.cameraController.controls.enabled = false;
        this.dragOffsetX = anchor.x - this.dragHitPoint.x;
        this.dragOffsetZ = anchor.z - this.dragHitPoint.z;
        this.renderer.domElement.style.cursor = 'grabbing';
        try {
          this.renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic events without active pointerId
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }

    if (!this.houseGroupMoveMode) return;

    this.computeNdcFromEvent(e);
    _raycaster.setFromCamera(_pointerNdc, this.camera);

    const anchor = this.activeHouseGroupLayout.anchorCenter;
    const anchorGroundY = getTerrainGroundHeight(anchor.x, anchor.z);
    this.dragPlane.set(new THREE.Vector3(0, 1, 0), -anchorGroundY);

    let grabbed = _raycaster.intersectObject(this.houseGroupStage, true).length > 0;
    const hasPlaneHit = _raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint) !== null;

    if (!grabbed && hasPlaneHit) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const h of this.activeHouseGroupLayout.houses) {
        if (h.x < minX) minX = h.x;
        if (h.x > maxX) maxX = h.x;
        if (h.z < minZ) minZ = h.z;
        if (h.z > maxZ) maxZ = h.z;
      }
      grabbed =
        this.dragHitPoint.x >= minX - 16 &&
        this.dragHitPoint.x <= maxX + 16 &&
        this.dragHitPoint.z >= minZ - 16 &&
        this.dragHitPoint.z <= maxZ + 16;
    }

    if (grabbed && hasPlaneHit) {
      this.isDraggingHouseGroup = true;
      this.cameraController.controls.enabled = false;
      this.dragOffsetX = anchor.x - this.dragHitPoint.x;
      this.dragOffsetZ = anchor.z - this.dragHitPoint.z;
      this.renderer.domElement.style.cursor = 'grabbing';
      try {
        this.renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic events without active pointerId
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.isDraggingResidentGroup && this.residentMoveTarget) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.computeNdcFromEvent(e);
      _raycaster.setFromCamera(_pointerNdc, this.camera);
      if (!_raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) return;

      const targetCenterX = this.dragHitPoint.x + this.dragOffsetX;
      const targetCenterZ = this.dragHitPoint.z + this.dragOffsetZ;
      this.relocateResidentGroupTo(targetCenterX, targetCenterZ, false);
      return;
    }

    if (!this.isDraggingHouseGroup) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.computeNdcFromEvent(e);
    _raycaster.setFromCamera(_pointerNdc, this.camera);
    if (!_raycaster.ray.intersectPlane(this.dragPlane, this.dragHitPoint)) return;

    const targetCenterX = this.dragHitPoint.x + this.dragOffsetX;
    const targetCenterZ = this.dragHitPoint.z + this.dragOffsetZ;
    const preview = relocateHouseCluster(targetCenterX, targetCenterZ, {
      snapClearOfRoads: true,
    });
    this.activeHouseGroupLayout = preview;
    this.syncHouseGroupStage(preview);
    this.onHouseGroupPreview?.(preview);
    this.userCameraDirty = true;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.isDraggingResidentGroup) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.isDraggingResidentGroup = false;
      this.cameraController.controls.enabled = true;
      this.renderer.domElement.style.cursor = this.residentMoveTarget ? 'grab' : '';
      try {
        if (this.renderer.domElement.hasPointerCapture(e.pointerId)) {
          this.renderer.domElement.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore synthetic events
      }
      if (this.activeResidentMoveLayout) {
        if (this.activeResidentMoveLayout.validPlacement) {
          this.committedResidentSnapshot = this.activeResidentMoveLayout.members.map((m) => ({
            elementId: m.elementId,
            x: m.x,
            y: m.y,
            z: m.z,
            rotationY: m.yaw,
          }));
          this.onCommitResidentGroupMove?.(this.activeResidentMoveLayout);
        } else {
          this.revertResidentMoveWrappers();
          this.onCommitResidentGroupMove?.(this.activeResidentMoveLayout);
        }
      }
      if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
        this.renderScene();
      }
      return;
    }

    if (this.isDraggingHouseGroup) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.isDraggingHouseGroup = false;
      this.cameraController.controls.enabled = true;
      this.renderer.domElement.style.cursor = this.houseGroupMoveMode ? 'grab' : '';
      try {
        if (this.renderer.domElement.hasPointerCapture(e.pointerId)) {
          this.renderer.domElement.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore synthetic events
      }
      this.onCommitHouseGroupLayout?.(this.activeHouseGroupLayout);
      if (this.isSoftwareGl && !this.disposed && !this.offlineRenderBusy) {
        this.renderScene();
      }
      return;
    }

    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return;

    this.computeNdcFromEvent(e);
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
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown, {
      capture: true,
    });
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove, {
      capture: true,
    });
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp, {
      capture: true,
    });
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    for (const id of Array.from(this.mounted.keys())) {
      this.unmountElement(id);
    }
    this.houseStageTracker.disposeAll();
    this.houseGroupStage.clear();
    this.scene.remove(this.houseGroupStage);
    this.residentOverlayTracker.disposeAll();
    this.residentMoveOverlay.clear();
    this.scene.remove(this.residentMoveOverlay);
    Core.setLivePlayerManaged(null, false);
    Core.setActiveAnimationGroup(null);
    Core.detachSceneAdapter();
    this.cameraController.dispose();
    this.terrain.dispose();
    this.river.dispose();
    this.roads.dispose();
    this.districts.dispose();
    this.scene.remove(this.contactShadowMesh);
    this.contactShadowMesh.dispose();
    this.contactShadowGeo.dispose();
    this.contactShadowTex.dispose();
    this.contactShadowMat.dispose();
    this.highlightRing.geometry.dispose();
    (this.highlightRing.material as THREE.Material).dispose();
    this.envTexture.dispose();
    this.skyBgTexture.dispose();

    if (this.renderer.domElement.parentNode === this.mountContainer) {
      this.mountContainer.removeChild(this.renderer.domElement);
    }
    delete (window as unknown as Record<string, unknown>).__WORLD_INSPECT__;
    this.renderer.dispose();
  }
}
