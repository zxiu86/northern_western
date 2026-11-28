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

export type NeighborhoodId =
  | 'north-castle'
  | 'north-market'
  | 'north-school'
  | 'north-quiet'
  | 'south-port'
  | 'south-palms'
  | 'south-artists'
  | 'south-cafes';

export type BridgeId = 'bridge-west' | 'bridge-center' | 'bridge-east';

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
  neighborhood: NeighborhoodId;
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

export interface ElementAnimationSettings {
  riseOnMount?: boolean;
  ambientMotion?: boolean;
  speed?: number;
}

export interface ElementInteractionSettings {
  selectable?: boolean;
  focusZoomDistance?: number;
  description?: string;
}

export interface EnvironmentUpdateState {
  isNight: boolean;
  nightFactor: number;
  cameraDistance?: number;
}

export interface ElementContext {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly variant: string;
  readonly placement: PlacementAssignment;
  readonly settings: Readonly<ElementSettings>;
  readonly metadata: Readonly<ElementMetadata>;
  readonly animation: Readonly<ElementAnimationSettings>;
  getGroundHeight: (x: number, z: number) => number;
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
  neighborhood: NeighborhoodId;
  role?: ElementRole;
  infrastructureSlot?: string;
  variant?: string;
  color?: string;
  accentColor?: string;
  size?: 'small' | 'medium' | 'large';
  footprint?: FootprintSize;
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
  neighborhood?: NeighborhoodId;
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
  autoSpawn?: boolean;
  requestedZone?: string;
  requestedCoordinates?: { x: number; z: number };
  instances?: ElementSeedBlueprint[];
  animation?: ElementAnimationSettings;
  interaction?: ElementInteractionSettings;
  create?: ElementFactory;
  build?: (context: ElementContext) => unknown;
  mount?: (context: ElementContext) => void;
  update?: (deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState) => void;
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
  neighborhood: NeighborhoodId;
  role?: ElementRole;
  infrastructureSlot?: string;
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
  region: RegionId;
  neighborhood: NeighborhoodId;
  stage: LifecycleStage;
  active: boolean;
  placement: PlacementAssignment;
  settings: ElementSettings;
  metadata: ElementMetadata;
  interaction: ElementInteractionSettings;
  meshCount: number;
  triangleEstimate: number;
  createdAt: string;
}

export interface NeighborhoodInfo {
  id: NeighborhoodId;
  region: RegionId;
  nameEn: string;
  nameAr: string;
  description: string;
  center: WorldPosition;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  capacity: number;
  occupiedCount: number;
  accentColor: string;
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
  neighborhoods: NeighborhoodInfo[];
  bridges: BridgeZoneInfo[];
}

export interface SubmissionReceipt {
  elementId: string;
  name: string;
  type: string;
  region: RegionId;
  neighborhood: NeighborhoodId;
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
    totalTriangles: number;
    totalMeshes: number;
  };
}

export type WorldChangeListener = (snapshot: WorldSnapshot) => void;

export interface CoreReceiver {
  ingestSubmission: (manifest: ElementManifest) => APIResponse<SubmissionReceipt>;
  replaceElement: (manifest: ElementManifest) => APIResponse<SubmissionReceipt>;
  disableElement: (elementId: string) => APIResponse<ElementSummary>;
  enableElement: (elementId: string) => APIResponse<ElementSummary>;
  removeElement: (elementId: string) => APIResponse<{ removedId: string }>;
  updateElementSettings: (
    elementId: string,
    patch: Partial<ElementSettings>
  ) => APIResponse<ElementSummary>;
  getElementStatus: (elementId: string) => APIResponse<ElementSummary>;
  listElements: () => ElementSummary[];
  getGeography: () => GeographySnapshot;
  getErrors: () => WorldErrorRecord[];
  getSnapshot: () => WorldSnapshot;
  subscribe: (listener: WorldChangeListener) => () => void;
  recordExternalError: (
    error: Omit<WorldErrorRecord, 'id' | 'timestamp' | 'category'> & { category?: ErrorCategory }
  ) => WorldErrorRecord;
}
