/**
 * Permanent WorldAPI Contract (Engine-Agnostic)
 * ---------------------------------------------------------------------------
 * This module defines the permanent public communication contract between
 * Assist/Elements and the Core Kernel.
 *
 * ARCHITECTURAL INVARIANT:
 * - Zero Three.js or rendering-engine imports are permitted here.
 * - All coordinates, footprints, lifecycle states, and error structures are
 *   pure data abstractions so the rendering engine can evolve independently.
 */

export const WORLD_API_VERSION = '2.0.0';

export type RegionId = 'north' | 'south';

export type DistrictId =
  | 'river-district'
  | 'left-wing-district'
  | 'west-central-district'
  | 'east-central-district'
  | 'right-wing-district'
  | 'south-end-west'
  | 'south-end-center'
  | 'south-end-east';

export type BridgeId = 'bridge-center';

export type LifecycleStage =
  | 'DISCOVERED'
  | 'LOADED'
  | 'READY'
  | 'SUBMITTING'
  | 'VALIDATING'
  | 'REJECTED'
  | 'ACCEPTED'
  | 'INITIALIZING'
  | 'MOUNTED'
  | 'ACTIVE'
  | 'DISABLED'
  | 'REMOVING'
  | 'REMOVED'
  | 'FAILED';

export type ErrorStage =
  | 'Discovery'
  | 'Module import'
  | 'Contract'
  | 'Assist'
  | 'API'
  | 'Validation'
  | 'Placement'
  | 'Element initialization'
  | 'Mount'
  | 'Runtime'
  | 'Update'
  | 'Cleanup';

export type ErrorCategory =
  | 'Discovery error'
  | 'Module import error'
  | 'Contract error'
  | 'API submission error'
  | 'Validation rejection'
  | 'Placement error'
  | 'Initialization error'
  | 'Mount error'
  | 'Runtime error'
  | 'Update error'
  | 'Cleanup error';

export type ErrorSeverity = 'error' | 'warning' | 'info';

export interface WorldErrorRecord {
  id: string;
  elementId?: string;
  filename?: string;
  module: string;
  stage: ErrorStage;
  category: ErrorCategory;
  reason: string;
  stack?: string;
  location?: string;
  timestamp: string;
  severity: ErrorSeverity;
}

export interface WorldPosition {
  x: number;
  y: number;
  z: number;
}

export interface FootprintSize {
  width: number;
  depth: number;
}

export interface PlacementAssignment {
  slotId: string;
  region: RegionId;
  districtId?: DistrictId;
  position: WorldPosition;
  rotationY: number;
  footprint: FootprintSize;
}

export interface ElementMetadata {
  createdBy?: string;
  source?: string;
  version?: string;
  tags?: string[];
  followerName?: string;
  username?: string;
  filename?: string;
  language?: 'ts' | 'js';
  [key: string]: unknown;
}

export interface ElementSettings {
  size?: 'small' | 'medium' | 'large';
  color?: string;
  accentColor?: string;
  label?: string;
  [key: string]: unknown;
}

export type AnimationVisibilityPolicy =
  | 'cull-when-offscreen'
  | 'throttle-offscreen'
  | 'always-active';

export type AnimationImportance = 'low' | 'normal' | 'high' | 'critical';

export interface ElementAnimationSettings {
  riseOnMount?: boolean;
  ambientMotion?: boolean;
  speed?: number;
  /** Explicitly declares whether this element has per-frame animation. */
  hasAnimation?: boolean;
  /** How Core schedules updates when the element is outside the camera view. */
  visibilityPolicy?: AnimationVisibilityPolicy;
  /** Priority hint for distance & off-screen culling. */
  importance?: AnimationImportance;
  /** Bounding sphere radius (meters) used for frustum culling. */
  boundingRadius?: number;
  /** Minimum interval (seconds) between updates when throttled off-screen. */
  offscreenUpdateInterval?: number;
  /** Natural cycle or tour duration (seconds) used for offline rendering & export. */
  durationSeconds?: number;
}

export interface ElementAnimationStatus {
  hasAnimation: boolean;
  playing: boolean;
  policy?: AnimationVisibilityPolicy;
  importance?: AnimationImportance;
  boundingRadius?: number;
  currentTimeSeconds?: number;
  durationSeconds?: number;
}

export interface CameraPose {
  position: WorldPosition;
  target: WorldPosition;
  fov?: number;
  aspect?: number;
}

export interface ElementCameraBridge {
  acquire: (ownerId: string, onUserInterrupt?: () => void) => boolean;
  release: (ownerId: string, restorePose?: CameraPose | null) => void;
  setPose: (ownerId: string, pose: CameraPose) => boolean;
  getPose: () => CameraPose | null;
  isOwner: (ownerId: string) => boolean;
}

export interface ElementInteractionAction {
  id: string;
  label: string;
}

export interface ElementInteractionSettings {
  selectable?: boolean;
  focusZoomDistance?: number;
  description?: string;
  /** Optional interactive commands supported by this element via onInteract(action). */
  actions?: ElementInteractionAction[];
  /** Optional hint indicating this element provides a camera tour capability. */
  isCameraDirector?: boolean;
}

export interface EnvironmentUpdateState {
  isNight: boolean;
  nightFactor: number;
  cameraDistance?: number;
  viewportAspect?: number;
}

export interface ElementContext {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly variant: string;
  readonly groupId?: string;
  readonly groupName?: string;
  readonly placement: PlacementAssignment;
  readonly settings: Readonly<ElementSettings>;
  readonly metadata: Readonly<ElementMetadata>;
  readonly animation: Readonly<ElementAnimationSettings>;
  getGroundHeight: (x: number, z: number) => number;
  /** Optional engine-agnostic camera bridge (present when a scene renderer is attached). */
  camera?: ElementCameraBridge;
  /** Notify Core whether this element's animation is currently playing or paused. */
  setAnimationActive?: (playing: boolean) => void;
  reportError: (reason: string, stage?: ErrorStage, err?: unknown) => void;
}

/**
 * Self-contained element runtime instance.
 * `build()` returns an opaque renderable handle managed by Core's
 * WorldManager adapter—never typed as a Three.js class in the public API.
 */
export interface ElementInstance {
  readonly id: string;
  build: (context: ElementContext) => unknown;
  mount?: (context: ElementContext) => void;
  update?: (deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState) => void;
  /** Optional deterministic fixed-timestamp evaluation hook used by the Offline Render Engine. */
  evaluateAt?: (timeSeconds: number, env: EnvironmentUpdateState) => void;
  onVisibilityChange?: (visible: boolean) => void;
  getAnimationState?: () => ElementAnimationStatus;
  onInteract?: (action: string) => void;
  onDisable?: () => void;
  dispose: () => void;
  getStats?: () => { meshCount?: number; triangleEstimate?: number };
}

export type ElementFactory = (manifest: ElementManifest) => ElementInstance;

export type ElementRole = 'urban' | 'bridge' | 'checkpoint';

export interface ElementSeedBlueprint {
  id?: string;
  name: string;
  region: RegionId;
  role?: ElementRole;
  infrastructureSlot?: string;
  variant?: string;
  color?: string;
  accentColor?: string;
  size?: 'small' | 'medium' | 'large';
  footprint?: FootprintSize;
  districtId?: DistrictId;
  source?: string;
}

/**
 * Declarative module contract exported by element files in `src/elements/`.
 * Supports both simple single-instance elements (`build` directly on export)
 * and reusable parameterized plugins (`create` + optional `instances`).
 */
export interface ElementModuleDefinition {
  id?: string;
  type?: string;
  name?: string;
  label?: string;
  description?: string;
  role?: ElementRole;
  infrastructureSlot?: string;
  region?: RegionId;
  variant?: string;
  defaultVariant?: string;
  variants?: string[];
  footprint?: FootprintSize;
  defaultFootprint?: FootprintSize;
  color?: string;
  defaultColor?: string;
  accentColor?: string;
  defaultAccentColor?: string;
  size?: 'small' | 'medium' | 'large';
  disabled?: boolean;
  autoSpawn?: boolean;
  requestedZone?: string;
  requestedCoordinates?: { x: number; z: number };
  instances?: ElementSeedBlueprint[];
  animation?: ElementAnimationSettings;
  interaction?: ElementInteractionSettings;
  metadata?: ElementMetadata;
  create?: ElementFactory;
  build?: (context: ElementContext) => unknown;
  mount?: (context: ElementContext) => void;
  update?: (deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState) => void;
  evaluateAt?: (timeSeconds: number, env: EnvironmentUpdateState) => void;
  onVisibilityChange?: (visible: boolean) => void;
  getAnimationState?: () => ElementAnimationStatus;
  onInteract?: (action: string) => void;
  onDisable?: () => void;
  dispose?: () => void;
  getStats?: () => { meshCount?: number; triangleEstimate?: number };
}

export interface ElementManifest {
  id: string;
  type: string;
  name: string;
  region: RegionId;
  districtId?: DistrictId;
  groupId?: string;
  groupName?: string;
  role?: ElementRole;
  infrastructureSlot?: string;
  placementMode?: 'slot' | 'cluster' | 'exact';
  variant?: string;
  footprint?: FootprintSize;
  /**
   * Optional explicit zone request—used by validation tests or AI requests
   * attempting to target protected zones (e.g., bridges) which Core must reject.
   */
  requestedZone?: string;
  /**
   * Optional coordinates that Core ignores/validates against geography rules;
   * plugins must never bypass Core slot resolution.
   */
  requestedCoordinates?: { x: number; z: number };
  implementation: ElementFactory;
  settings?: ElementSettings;
  metadata?: ElementMetadata;
  animation?: ElementAnimationSettings;
  interaction?: ElementInteractionSettings;
}

export interface ElementSummary {
  id: string;
  type: string;
  name: string;
  variant: string;
  groupId?: string;
  groupName?: string;
  region: RegionId;
  stage: LifecycleStage;
  active: boolean;
  placement: PlacementAssignment;
  settings: ElementSettings;
  metadata: ElementMetadata;
  animation: ElementAnimationSettings;
  interaction: ElementInteractionSettings;
  meshCount: number;
  triangleEstimate: number;
  createdAt: string;
}

export interface BridgeZoneInfo {
  id: BridgeId;
  name: string;
  protected: true;
  buildable: false;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface GeographySnapshot {
  regions: Array<{ id: RegionId; nameEn: string; nameAr: string }>;
  totalUrbanCapacity: number;
  occupiedUrbanCount: number;
  bridges: BridgeZoneInfo[];
}

export interface SubmissionReceipt {
  elementId: string;
  name: string;
  type: string;
  region: RegionId;
  accepted: boolean;
  stageReached: LifecycleStage;
  placement?: PlacementAssignment;
  error?: WorldErrorRecord;
  timestamp: string;
}

export interface APIResponse<T> {
  apiVersion: string;
  ok: boolean;
  data?: T;
  error?: WorldErrorRecord;
}

export interface WorldSnapshot {
  apiVersion: string;
  elements: ElementSummary[];
  geography: GeographySnapshot;
  errors: WorldErrorRecord[];
  stats: {
    totalActive: number;
    totalDisabled: number;
    northCount: number;
    southCount: number;
    realHouseCount: number;
    realHouseByDistrict: Partial<Record<DistrictId, number>>;
    totalTriangles: number;
    totalMeshes: number;
  };
}

export type WorldChangeListener = (snapshot: WorldSnapshot) => void;

export interface SpaceCheckRequest {
  region?: RegionId;
  districtId?: DistrictId;
  footprint?: FootprintSize;
  coordinates?: { x: number; z: number };
  limit?: number;
}

export interface ValidLocationCandidate {
  slotId: string;
  region: RegionId;
  districtId?: DistrictId;
  position: WorldPosition;
  rotationY: number;
}

export interface ClusterSearchRequest {
  region?: RegionId;
  districtId?: DistrictId;
  footprint?: FootprintSize;
  count: number;
  edgeGapMeters?: number;
}

export interface ClusterSearchResult {
  region: RegionId;
  districtId?: DistrictId;
  footprint: FootprintSize;
  edgeGapMeters: number;
  totalCandidateCapacity: number;
  locations: ValidLocationCandidate[];
}

export interface CoordinateInspectionResult {
  x: number;
  z: number;
  valid: boolean;
  groundHeight: number;
  inRiver: boolean;
  inBridgeZone: BridgeId | null;
  nearRoadOrInfra: boolean;
  insideBuildTerritory: boolean;
  insideDistrict: boolean;
  districtId: DistrictId | null;
  districtNameAr: string | null;
  overlapsExistingElement: boolean;
  reason: string;
}

export interface SpaceInspectionReport {
  region: RegionId;
  districtId?: DistrictId;
  footprint: FootprintSize;
  totalSlots: number;
  occupiedSlots: number;
  availableSlots: number;
  validLocations: ValidLocationCandidate[];
  coordinateCheck?: CoordinateInspectionResult;
}

export interface ElementGroupSummary {
  groupId: string;
  groupName: string;
  elementIds: string[];
  activeCount: number;
  animatedCount: number;
  regions: RegionId[];
  districtIds?: DistrictId[];
  centroid: WorldPosition;
  boundingRadius: number;
  durationSeconds: number;
}

export interface RelocateElementInput {
  elementId: string;
  position: WorldPosition;
  rotationY: number;
  slotId?: string;
  districtId?: DistrictId;
}

export interface RelocateGroupResult {
  updatedCount: number;
  elements: ElementSummary[];
}

export interface CoreReceiver {
  ingestSubmission: (manifest: ElementManifest) => APIResponse<SubmissionReceipt>;
  replaceElement: (manifest: ElementManifest) => APIResponse<SubmissionReceipt>;
  disableElement: (elementId: string) => APIResponse<ElementSummary>;
  enableElement: (elementId: string) => APIResponse<ElementSummary>;
  removeElement: (elementId: string) => APIResponse<{ removedId: string }>;
  interactElement: (elementId: string, action: string) => APIResponse<ElementSummary>;
  updateElementSettings: (
    elementId: string,
    patch: Partial<ElementSettings>
  ) => APIResponse<ElementSummary>;
  relocateElements: (updates: RelocateElementInput[]) => APIResponse<RelocateGroupResult>;
  getElementStatus: (elementId: string) => APIResponse<ElementSummary>;
  listElements: () => ElementSummary[];
  getManifest: (elementId: string) => ElementManifest | undefined;
  listManifests: () => ElementManifest[];
  getGeography: () => GeographySnapshot;
  inspectSpace: (request: SpaceCheckRequest) => SpaceInspectionReport;
  findValidLocations: (
    footprint?: FootprintSize,
    limit?: number,
    region?: RegionId,
    districtId?: DistrictId
  ) => ValidLocationCandidate[];
  findClusterLocations: (request: ClusterSearchRequest) => ClusterSearchResult;
  listGroups: () => ElementGroupSummary[];
  getGroupElements: (groupId: string) => ElementSummary[];
  getErrors: () => WorldErrorRecord[];
  getSnapshot: () => WorldSnapshot;
  subscribe: (listener: WorldChangeListener) => () => void;
  recordExternalError: (
    error: Omit<WorldErrorRecord, 'id' | 'timestamp' | 'category'> & { category?: ErrorCategory }
  ) => WorldErrorRecord;
}
