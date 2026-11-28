# Element Development Guide

This is the official developer and AI-agent reference for creating new 3D world elements (plugins) in the **Twin-Bank World Engine** and integrating them without modifying `Core`, `WorldAPI`, or `Assist` routing logic.

**Core Architectural Principle:**

```text
Element creates itself -> Assist collects it -> WorldAPI delivers it -> Core validates & manages it -> World receives it
```

---

## 1. Concept of Elements

Each **Element** is a self-contained 3D module located under `src/elements/<element-name>/`. An element owns everything needed to represent itself in the world:

- **3D Geometry & Meshes** (built locally around origin `(0, 0, 0)` with base resting at `y = 0` and front facing `+Z`).
- **Materials & Textures** (standard Three.js materials and procedural textures).
- **Behavior & Animation** (idle motion, day/night emissive response).
- **Interaction Logic** (selection metadata and optional reaction hooks).
- **Resource Cleanup** (`dispose()` releasing every geometry, material, and texture it created).

Because elements are decoupled plugins, `Core` never imports element files directly and never needs edits when you add new elements.

---

## 2. Supported Programming Languages

You can write elements using either:

- **TypeScript + Three.js (`.ts`)** — *Recommended*. Gives compile-time validation against `ElementManifest`, `ElementContext`, and `ElementInstance` from `src/api/APIContract.ts`.
- **JavaScript + Three.js (`.js`)** — Supported natively (`"allowJs": true` is enabled in `tsconfig.json`, and Vite bundles `.js` and `.ts` identically).

### Key Differences & Performance

| Aspect | TypeScript (`.ts`) | JavaScript (`.js`) |
| --- | --- | --- |
| Type Checking | Checked at dev/lint time via `tsc` | Dynamic; shape errors appear at runtime |
| Build Output | Stripped & compiled to standard JS by Vite/esbuild | Bundled directly by Vite/esbuild |
| Rendering Speed | Identical runtime WebGL performance | Identical runtime WebGL performance |

Using TypeScript catches contract mistakes early, while both languages compile to equivalent JavaScript and run at the exact same Three.js rendering speed.

---

## 3. Building an Element

An element module exports a factory function matching `ElementFactory`:

```ts
(manifest: ElementManifest) => ElementInstance
```

Follow these steps when implementing an element:

1. **Create the element file**: Place it in `src/elements/<yourElement>/<YourElement>.ts` (or `.js`).
2. **Define identity & defaults**: Choose a unique `type` slug (e.g., `'mini-cafe'`), variants, footprint dimensions (maximum slot size is `7.4 × 7.4`), and default colors to register later in `ASSIST_ELEMENT_CATALOG`.
3. **Build the 3D object in `build(context)`**:
   - Create a root `THREE.Group` (`root.name = \`element-${manifest.id}\``).
   - Build meshes with the base at `y = 0` (Core places the group at `placement.position.y` and rotates it by `placement.rotationY` toward the river/boulevard).
   - Return the `THREE.Group` (the runtime `WorldScene` expects a `THREE.Object3D`).
4. **Add Materials & Textures**:
   - Use `ElementResourceTracker` from `src/elements/shared/materialUtils.ts` (`trackGeo`, `trackMat`, `trackTex`) so all GPU assets are tracked for cleanup.
   - Optionally reuse helpers like `createSignTexture`, `createStripedAwningTexture`, `createPlasterBumpTexture`, and `enableCastReceiveShadows` from `materialUtils.ts`.
5. **Add Animation via `update(deltaSeconds, elapsedSeconds, env)`** *(optional)*:
   - Animate sub-parts using `elapsedSeconds` and react to day/night transitions via `env.nightFactor` (`0` = day, `1` = night) or `env.isNight`.
   - Core skips `update()` automatically when an element is beyond `155` world units from the camera.
6. **Add Interaction via `onInteract(action)` & `interaction`** *(optional)*:
   - Configure `interaction: { selectable: true, focusZoomDistance: 16, description: '...' }` in the manifest.
   - Implement `onInteract(action: string)` to react to actions such as `'settings-updated'` (invoked by `Core.updateElementSettings`).
7. **Implement `dispose()` and `getStats()`**:
   - `dispose()` is **required** and must free all tracked geometries, materials, textures, and clear the root group.
   - `getStats()` *(optional)* reports `{ meshCount, triangleEstimate }` to the World Inspector HUD.

---

## 4. Communicating with the System

Elements never talk directly to the 3D scene or `Core`. All communication follows this strict pipeline:

1. **Registration (`src/assist/ElementRegistry.ts`)**:
   - Add your descriptor to `ASSIST_ELEMENT_CATALOG` (and optionally add initial instances to `INITIAL_ASSIST_ELEMENTS`).
2. **Preparation (`src/assist/ElementLoader.ts` & `src/assist/Assist.ts`)**:
   - `Assist.bootstrapWorld()` uses `ElementLoader.buildFromBlueprint(blueprint)` for seeded elements and `buildFollowerHouseManifest(follower)` for `src/data/followers.json`.
   - `Assist.submitElement(input)` uses `ElementLoader.buildFromSubmission(input)` to create a complete `ElementManifest`.
3. **Delivery (`src/api/WorldAPI.ts`)**:
   - Assist calls `WorldAPI.submit(manifest)`.
   - `WorldAPI` validates the envelope (`manifest.id` and `manifest.implementation` function) and forwards it to `Core.ingestSubmission(manifest)`.
   - Removal and updates also go exclusively through `WorldAPI.remove(elementId)` and `WorldAPI.updateElement(elementId, settingsPatch)`.
4. **Validation, Placement & Mounting (`src/kernel/`)**:
   - `LifecycleManager.integrate(manifest)` runs:
     `VALIDATE` -> `RESOLVE` -> `INITIALIZE` -> `BUILD` -> `MOUNT` -> `ACTIVE`.
   - `Geography` + `PlacementManager.resolvePlacement(manifest)` verify region/neighborhood matching, bridge/river exclusions, and assign an unoccupied `PlacementAssignment`.
   - `WorldManager.mountRenderable(record)` passes the returned object to `WorldScene.mountElement(...)` through the opaque `SceneMountAdapter`.
   - If `INITIALIZE`, `BUILD`, or `MOUNT` throws, `LifecycleManager` performs a transactional rollback (`unmountRenderable`, `instance.dispose()`, and `placementManager.release()`).
   - Every submission returns a `SubmissionReceipt` (with `accepted`, `stageReached`, `placement`, or structured `WorldErrorRecord`).

### Official Lifecycle & Error Stages

- **Lifecycle Stages** (`LifecycleStage`):
  `CREATE` | `PREPARE` | `ASSIST` | `SUBMIT` | `API` | `VALIDATE` | `RESOLVE` | `ACCEPT` | `REJECT` | `BUILD` | `INITIALIZE` | `MOUNT` | `ACTIVE` | `UPDATE` | `REMOVE` | `CLEANUP`
- **Error Stages** (`ErrorStage`):
  `Assist` | `API` | `Validation` | `Placement` | `Element initialization` | `Mount` | `Runtime` | `Update` | `Cleanup`

---

## 5. Rules & Constraints

Every element and developer/AI integration must obey these architectural boundaries:

- **Do NOT modify `src/kernel/`** (`Core.ts`, `LifecycleManager.ts`, `Geography.ts`, `PlacementManager.ts`, `WorldManager.ts`, `ElementRegistry.ts`, `ErrorSystem.ts`).
- **Do NOT modify `src/api/`** (`WorldAPI.ts`, `APIContract.ts`), and never import Three.js into `APIContract.ts`.
- **Do NOT modify `Assist` core logic** (`Assist.ts`, `ElementLoader.ts`); only add plugin entries in `src/assist/ElementRegistry.ts`.
- **Do NOT force world coordinates**: `requestedCoordinates` are validated against river and bridge rules and never override Core slot assignment. Always rely on `context.placement`.
- **Do NOT violate geography rules**:
  - Allowed regions: `'north'` | `'south'`.
  - North neighborhoods: `'north-quiet'`, `'north-castle'`, `'north-market'`, `'north-school'`.
  - South neighborhoods: `'south-port'`, `'south-palms'`, `'south-artists'`, `'south-cafes'`.
  - Protected non-buildable zones: `'bridge-west'`, `'bridge-center'`, `'bridge-east'`, and the river channel (`|z| <= 15`).
  - Maximum slot footprint: `7.4 × 7.4`.
- **Must honor `ElementInstance`**: Provide `id`, `build(context)`, and `dispose()`.
- **Must clean up all GPU resources**: Call `tracker.disposeAll()` and `root.clear()` in `dispose()` so removals and rollbacks never leak memory.
- **No cross-element interference**: Keep all state scoped inside the factory closure; report internal issues with `context.reportError(reason, stage, err)` rather than mutating global world state.

---

## 6. Adding a New Element (Step-by-Step)

1. **Create your element module** under `src/elements/<name>/<Name>Element.ts` (or `.js`) implementing `ElementFactory`.
2. **Open `src/assist/ElementRegistry.ts`** (the **only** existing file you need to edit).
3. **Import your factory** and add a descriptor entry to `ASSIST_ELEMENT_CATALOG`.
4. *(Optional)* **Add an initial instance** to `INITIAL_ASSIST_ELEMENTS` if you want it spawned automatically on world startup.
5. **Run or reload the app**: `Assist.bootstrapWorld()` (or the **Assist Hub** UI panel / `Assist.submitElement(...)`) automatically builds the `ElementManifest`, submits it through `WorldAPI.submit()`, and Core mounts it in the 3D world.

---

## 7. Practical Example

Below is a complete, working **Garden Tree** example (`src/elements/gardenTree/GardenTreeElement.ts`) compatible with the real `APIContract`, `Assist`, `WorldAPI`, and `Core` implementation.

### Step 1: Create `src/elements/gardenTree/GardenTreeElement.ts`

```ts
import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import {
  ElementResourceTracker,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

export function createGardenTreeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let crown: THREE.Group | null = null;
  let glowMat: THREE.MeshStandardMaterial | null = null;
  let meshCount = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const leafColor = ctx.settings.color || '#3f8f4f';
      const lanternColor = ctx.settings.accentColor || '#f59e0b';
      const scale =
        ctx.settings.size === 'large' ? 1.2 : ctx.settings.size === 'small' ? 0.8 : 1.0;

      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#8a857b', roughness: 0.9 })
      );
      const trunkMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#6b4a33', roughness: 0.9 })
      );
      const leafMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.78 })
      );
      glowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde68a',
          emissive: lanternColor,
          emissiveIntensity: 0.35,
          roughness: 0.25,
        })
      );

      const group = new THREE.Group();

      // Base planter collar (resting at y = 0)
      const collar = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.7, 0.8, 0.18, 10)),
        stoneMat
      );
      collar.position.y = 0.09;

      // Trunk
      const trunk = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.26, 1.8, 8)),
        trunkMat
      );
      trunk.position.y = 0.9;

      // Animated foliage crown + hanging garden orb
      crown = new THREE.Group();
      crown.position.y = 2.2;

      const canopy = new THREE.Mesh(
        tracker.trackGeo(new THREE.DodecahedronGeometry(0.95, 1)),
        leafMat
      );
      const orb = new THREE.Mesh(
        tracker.trackGeo(new THREE.SphereGeometry(0.16, 10, 10)),
        glowMat
      );
      orb.position.set(0.62, -0.45, 0.2);

      crown.add(canopy, orb);
      group.add(collar, trunk, crown);
      group.scale.setScalar(scale);

      enableCastReceiveShadows(group);
      root.add(group);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });

      return root;
    },

    update(_deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState): void {
      if (crown) {
        crown.rotation.z = Math.sin(elapsedSeconds * 1.2) * 0.03;
      }
      if (glowMat) {
        glowMat.emissiveIntensity = 0.35 + env.nightFactor * 1.6;
      }
    },

    dispose(): void {
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 22 };
    },
  };
}
```

> **Using JavaScript instead?** Save as `GardenTreeElement.js` with the exact same `export function createGardenTreeElement(manifest) { ... }` without TypeScript type annotations—`tsconfig.json` (`"allowJs": true`) and Vite handle it out of the box.

### Step 2: Register in `src/assist/ElementRegistry.ts`

```ts
import { createGardenTreeElement } from '../elements/gardenTree/GardenTreeElement';

// Inside ASSIST_ELEMENT_CATALOG:
'garden-tree': {
  type: 'garden-tree',
  label: 'Garden Lantern Tree',
  description: 'Shade tree with stone planter collar and night-glowing garden orb.',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 2.8, depth: 2.8 },
  defaultColor: '#3f8f4f',
  defaultAccentColor: '#f59e0b',
  factory: createGardenTreeElement,
},
```

### Step 3: Submit via Assist (which delivers through `WorldAPI` to `Core`)

Either select **Garden Lantern Tree** in the Assist Hub UI, add a blueprint to `INITIAL_ASSIST_ELEMENTS`, or call `Assist.submitElement(...)`:

```ts
import { Assist } from './assist/Assist';

const receipt = Assist.submitElement({
  id: 'garden-tree-south-01',
  type: 'garden-tree',
  name: 'Corniche Lantern Tree',
  region: 'south',
  neighborhood: 'south-cafes',
  size: 'medium',
});
// Flow executed automatically:
// Assist.submitElement -> ElementLoader.buildFromSubmission -> WorldAPI.submit(manifest) -> Core.ingestSubmission(manifest)
```

---

## 8. Common Mistakes to Avoid

- **Duplicate IDs**: Submitting an `id` already registered in `KernelElementRegistry` is rejected at `VALIDATE` (`Duplicate element ID`). Use deterministic unique IDs or let `ElementLoader.buildFromSubmission` generate one.
- **Breaking the `ElementInstance` Contract**: Returning a non-object, omitting `build()` or `dispose()`, or returning `null`/`undefined` (or a non-`THREE.Object3D`) from `build()` triggers a `Mount`/`Element initialization` error and rollback.
- **Leaking GPU Resources**: Creating geometries, materials, or `CanvasTexture` instances without registering them in `ElementResourceTracker` leaves orphaned WebGL buffers after `WorldAPI.remove(id)`.
- **Bypassing Assist or `WorldAPI`**: Never import `Core`, `WorldManager`, or `WorldScene` inside an element or UI button to insert meshes directly into Three.js.
- **Calling Non-Existent APIs**: Use only real exports from `WorldAPI` (`submit`, `submitBatch`, `remove`, `updateElement`, `getElementStatus`, `listElements`, `getGeography`, `getErrors`, `getSnapshot`, `subscribe`, `reportError`) and `Assist`.
- **Violating World Geography Rules**:
  - Pairing `'north'` with `'south-cafes'` (or vice versa) fails validation with a geographic mismatch error.
  - Setting `requestedZone: 'bridge-center'` or `requestedCoordinates` inside a bridge exclusion zone or river channel is rejected at `RESOLVE` (`Placement` error).
  - Requesting footprints larger than `7.4 × 7.4` prevents fitting into any neighborhood slot.
- **Node/Test Compatibility & Import Errors**:
  - Elements under `src/elements/<name>/` must import contract types from `'../../api/APIContract'` and utils from `'../shared/materialUtils'`.
  - If your element creates an offscreen `<canvas>` texture directly (instead of using `materialUtils.ts` helpers), guard `typeof document === 'undefined'` with a `THREE.DataTexture` fallback so headless unit tests (`tsx --test`) continue to pass.
  - Run `npm run lint` and `npm run build` after adding a plugin to verify both TypeScript and JavaScript compatibility.
