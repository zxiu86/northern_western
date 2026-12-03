# Element Development Guide

This is the official developer and AI-agent reference for creating self-contained 3D world elements (plugins) in the **River City World Engine (مدينة النهر)**.

Adding, replacing, or removing an element requires creating or editing **one file in one location** (`src/elements/`). You do **not** need to edit `Core`, `WorldAPI`, `Assist`, `main.tsx`, or any manual import list.

```text
Element file in src/elements/ (.ts or .js)
  -> Vite build-time auto-discovery (ElementDiscovery)
  -> Assist receives & manages it
  -> WorldAPI delivers it
  -> Core validates, resolves placement & integrates it
  -> World renders it (ACTIVE)
```

---

## 1. Architecture & Separation of Responsibilities

| Layer | Directory | Responsibility |
| --- | --- | --- |
| **Element** | `src/elements/<name>/` | Owns its 3D geometry, meshes, materials (preferring `WORLD_PALETTE`), procedural textures, animations, interactions, and resource cleanup (`dispose()`). |
| **Assist** | `src/assist/` | Auto-discovers element modules from `src/elements/`, tracks discovered/managed states, builds manifests, syncs `src/data/followers.json`, and calls `WorldAPI`. |
| **WorldAPI** | `src/api/` | Permanent, engine-agnostic (`WORLD_API_VERSION = '2.0.0'`, zero Three.js) contract and envelope validator for all submissions, disables, enables, replacements, removals, updates, and errors. |
| **Core (Kernel)** | `src/kernel/` | Validates manifests and geography rules, assigns non-overlapping road-clear slots in South River City (`region: 'south'`), protects the North Reserve, main bridge, and river, manages lifecycle transitions, handles transactional rollbacks/replacements, and cleans up removed/disabled elements. |

---

## 2. Supported Languages (TypeScript & JavaScript)

Both **TypeScript (`.ts`)** and **JavaScript (`.js`)** element files inside `src/elements/` are auto-discovered and handled through the exact same `ElementModuleDefinition` contract:

- **TypeScript (`.ts`)** *(Recommended)*: Verified at compile/lint time against `ElementModuleDefinition`, `ElementManifest`, `ElementContext`, and `ElementInstance` from `src/api/APIContract.ts`.
- **JavaScript (`.js`)**: Enabled natively (`"allowJs": true` in `tsconfig.json`). Bundled and executed identically to TypeScript by Vite/esbuild with zero runtime wrapper overhead.

> **Exclusions**: `src/elements/shared/**`, `*.test.{ts,js}`, and `*.d.ts` are excluded from element discovery.

---

## 3. One-File Element Contract (`ElementModuleDefinition`)

Place your file anywhere under `src/elements/` (for example `src/elements/gardenTree/GardenTreeElement.ts` or `src/elements/fountain/FountainElement.js`) and `export default` an `ElementModuleDefinition` object.

Import natural, harmonized material colors from **`src/config/WorldPalette.ts`** (`WORLD_PALETTE`) so new elements integrate cleanly with daylight, golden sunset, overcast, and moonlit lighting without oversaturated or cartoony colors.

You can use either of two supported authoring styles:

### Style A — Simple Single-Instance Element (`build` directly on default export)

Ideal for one-off landmarks or standalone props in South River City (`region: 'south'`). Set `id`, `name`, `region`, and `build(context)` directly on the exported object:

```js
// src/elements/sundial/SundialElement.js
import * as THREE from 'three';
import { WORLD_PALETTE } from '../../config/WorldPalette';
import { ElementResourceTracker, enableCastReceiveShadows } from '../shared/materialUtils';

const tracker = new ElementResourceTracker();
let root = null;
let needle = null;

export default {
  id: 'sundial-south-001',
  type: 'courtyard-sundial',
  name: 'River Plaza Sundial',
  label: 'Courtyard Sundial',
  region: 'south',
  defaultFootprint: { width: 3.2, depth: 3.2 },

  build(ctx) {
    root = new THREE.Group();
    root.name = `element-${ctx.id}`;

    const stoneMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: ctx.settings.color || WORLD_PALETTE.architecture.limestonePlaster,
        roughness: 0.85,
      })
    );
    const brassMat = tracker.trackMat(
      new THREE.MeshStandardMaterial({
        color: WORLD_PALETTE.architecture.agedBrass,
        roughness: 0.3,
        metalness: 0.8,
      })
    );

    const plinth = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(1.0, 1.15, 0.35, 12)), stoneMat);
    plinth.position.y = 0.175;

    needle = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.12, 0.85, 6)), brassMat);
    needle.position.y = 0.72;
    needle.rotation.z = 0.25;

    root.add(plinth, needle);
    enableCastReceiveShadows(root);
    return root;
  },

  update(_deltaSeconds, elapsedSeconds) {
    if (tracker.isDisposed() || !needle) return;
    needle.rotation.y = elapsedSeconds * 0.25;
  },

  dispose() {
    needle = null;
    tracker.disposeAll();
    root?.clear();
    root = null;
  },
};
```

> **Note**: If a simple `build()` element omits `dispose()`, `ElementDiscovery` attaches a duck-typed cleanup fallback (`fallbackDisposeRenderable`) that disposes non-shared geometries, materials, and textures and clears the root group. Implementing an explicit `dispose()` with `ElementResourceTracker` is still recommended when using timers, listeners, or procedural textures.

### Style B — Reusable Parameterized Element (`create(manifest)` + optional `instances`)

Recommended when an element type can spawn multiple customized instances (via `instances` on startup and via the **Assist Hub** UI / `Assist.submitElement()`):

```ts
// src/elements/gardenTree/GardenTreeElement.ts
import * as THREE from 'three';
import {
  ElementContext,
  ElementInstance,
  ElementManifest,
  ElementModuleDefinition,
  EnvironmentUpdateState,
} from '../../api/APIContract';
import { WORLD_PALETTE } from '../../config/WorldPalette';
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
      const leafColor = ctx.settings.color || WORLD_PALETTE.foliage.baseFoliage;
      const lanternColor = ctx.settings.accentColor || WORLD_PALETTE.architecture.agedBrass;
      const scale =
        ctx.settings.size === 'large' ? 1.2 : ctx.settings.size === 'small' ? 0.8 : 1.0;

      const stoneMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: WORLD_PALETTE.architecture.plinthStone, roughness: 0.9 })
      );
      const trunkMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: WORLD_PALETTE.foliage.barkWarm, roughness: 0.9 })
      );
      const leafMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.78 })
      );
      glowMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: WORLD_PALETTE.architecture.limestonePlaster,
          emissive: lanternColor,
          emissiveIntensity: 0.25,
          roughness: 0.28,
        })
      );

      const group = new THREE.Group();

      // Base rests at local y = 0; Core aligns group to ground elevation + slot rotationY
      const collar = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.7, 0.8, 0.18, 10)),
        stoneMat
      );
      collar.position.y = 0.09;

      const trunk = new THREE.Mesh(
        tracker.trackGeo(new THREE.CylinderGeometry(0.16, 0.26, 1.8, 8)),
        trunkMat
      );
      trunk.position.y = 0.9;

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
      if (tracker.isDisposed()) return;
      if (crown) {
        crown.rotation.z = Math.sin(elapsedSeconds * 1.2) * 0.03;
      }
      if (glowMat) {
        glowMat.emissiveIntensity = 0.25 + env.nightFactor * 1.4;
      }
    },

    dispose(): void {
      crown = null;
      glowMat = null;
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate: meshCount * 22 };
    },
  };
}

const gardenTreeDefinition: ElementModuleDefinition = {
  type: 'garden-tree',
  label: 'Garden Lantern Tree',
  description: 'Shade tree with stone planter collar and night-glowing garden orb.',
  defaultVariant: 'standard',
  variants: ['standard'],
  defaultFootprint: { width: 2.8, depth: 2.8 },
  defaultColor: WORLD_PALETTE.foliage.baseFoliage,
  defaultAccentColor: WORLD_PALETTE.architecture.agedBrass,
  instances: [
    {
      id: 'garden-tree-south-01',
      name: 'Corniche Lantern Tree',
      region: 'south',
      size: 'medium',
    },
  ],
  create: createGardenTreeElement,
};

export default gardenTreeDefinition;
```

---

## 4. How Auto-Discovery & GitHub Pages Work

### Local Dev & Build-Time Discovery

`src/assist/ElementDiscovery.ts` runs Vite's static `import.meta.glob` across `src/elements/**/*.{ts,js}` (excluding `src/elements/shared/**`, `*.test.{ts,js}`, and `*.d.ts`):

1. Every `.ts` or `.js` element module placed in `src/elements/` is discovered automatically on startup via `Assist.discoverElements()` and `Assist.bootstrapWorld()`.
2. Each module's `type`, `label`, defaults, and factory are registered into Assist's runtime catalog (immediately appearing in the **Assist Hub** UI).
3. If the module exports `instances` (or top-level `region: 'south'` with `autoSpawn !== false`), Assist submits those seed elements through `WorldAPI.submit(...)` automatically.
4. Invalid modules (missing `default` export, missing `build`/`create`, duplicate `type`, duplicate seed `id`, or invalid footprint) are isolated as `FAILED` with a structured `Contract error` diagnostic—other elements continue loading normally.

### GitHub Pages Static Deployment

GitHub Pages serves static assets built by `npm run build` (see `.github/workflows/deploy.yml`, which sets `VITE_BASE_PATH="/<repo>/"` matching `vite.config.ts`).

- All discovered `.ts` and `.js` elements in `src/elements/` are compiled into the static production bundle with zero server/Node filesystem dependencies at runtime.
- Because GitHub Pages is static hosting with no server directory watcher, adding, removing, or modifying element files in `src/elements/` requires running `npm run build` (or pushing to `main` so GitHub Actions rebuilds and redeploys `./dist`).

---

## 5. Lifecycle, Control Operations & Error Diagnostics

### Lifecycle Stages (`LifecycleStage`)

- Discovery & Intake: `DISCOVERED`, `LOADED`, `READY`, `SUBMITTING`
- Validation & Integration: `VALIDATING`, `REJECTED`, `ACCEPTED`, `INITIALIZING`, `MOUNTED`, `ACTIVE`
- Runtime Management: `DISABLED`, `REMOVING`, `REMOVED`, `FAILED`

### Managing Active Elements (`Assist` & `WorldAPI`)

All lifecycle operations route through `WorldAPI` (`src/api/WorldAPI.ts`) to `Core` (`src/kernel/Core.ts`):

- **Submit**: `Assist.submitElement(input)` -> `WorldAPI.submit(manifest)`
- **Disable**: `Assist.disableElement(id)` -> `WorldAPI.disable(id)` (unmounts from scene, stops updates/interactions, disposes runtime resources, reserves slot at stage `DISABLED`)
- **Enable**: `Assist.enableElement(id)` -> `WorldAPI.enable(id)` (re-initializes, builds, and mounts back into its reserved slot at stage `ACTIVE`)
- **Replace**: `Assist.replaceElement(id, newInputOrManifest)` -> `WorldAPI.replace(manifest)` (validates and builds replacement **before** tearing down the previous element; disposes old element cleanly; rolls back automatically to the previous element if replacement fails)
- **Remove**: `Assist.removeElement(id)` -> `WorldAPI.remove(id)` (transitions through `REMOVING` -> unmount -> dispose -> `REMOVED` and frees the urban slot)
- **Update Settings**: `WorldAPI.updateElement(id, settingsPatch)` (blocked if element is `DISABLED`)
- **Interact**: `WorldAPI.interact(id, action)` (invokes element `onInteract(action)` and syncs scheduler state)
- **Inspect**: `WorldAPI.getElementStatus(id)`, `WorldAPI.listElements()`, `WorldAPI.getGeography()`, `WorldAPI.getErrors()`, `WorldAPI.getSnapshot()`, `WorldAPI.subscribe(listener)`

---

## 5.5 Element Animation & Smart Visibility Culling

Animation support is **opt-in** and zero-overhead for static elements:

- **Static Elements**: Set `animation: { hasAnimation: false, ambientMotion: false }` (or omit `update()`). Non-animated elements are completely excluded from the animation loop (`envReactiveOnly` static elements with `update()` run only when `env.nightFactor` changes).
- **Visibility Culling Policies** (`animation.visibilityPolicy`):
  - `'cull-when-offscreen'` *(default)*: `WorldManager` combines `SpatialGrid` + frustum sphere tests (`boundingRadius`) and pauses `update()` when outside camera view.
  - `'throttle-offscreen'`: Steps off-screen updates at a reduced `offscreenUpdateInterval` (default `0.5s`).
  - `'always-active'`: Never culled (intended for global directors such as `CinematicCameraElement`).
- **Playback State & Hooks**: Elements may use `ElementAnimationController` from `src/elements/shared/AnimationCore.ts` (multi-track position/rotation/scale/scalar tracks, easings, `'once' | 'loop' | 'pingpong'`, `transitionTo`, `play`/`pause`/`resume`/`stop`/`seek`) and `bindObjectTransformTrack` / `transitionObjectTransform` from `src/elements/shared/ElementAnimation.ts`. Call `ctx.setAnimationActive?.(playing)` or implement `getAnimationState()` so Kernel skips paused tracks cleanly, and optionally implement `onVisibilityChange(visible)` to respond to frustum entry/exit.
- **Offline Rendering Determinism (`evaluateAt` & `durationSeconds`)**: Animated elements that support **Render Studio** video export should specify `animation.durationSeconds` (natural cycle/tour length in seconds) and implement `evaluateAt(timeSeconds, env)` (using `animController.evaluateAt(timeSeconds)` or closed-form expressions of `timeSeconds`). During offline export, `OfflineWorldRenderer` evaluates every element at exact fixed frame timestamps (`t = startOffset + frameIndex / fps`), completely decoupled from live viewport FPS or user camera control.
- **Camera Director Bridge (`ctx.camera`)**: Elements such as `CinematicCameraElement` can request temporary exclusive camera control via `ctx.camera?.acquire(id, onUserInterrupt)`, push smoothed poses with `ctx.camera?.setPose(id, pose)`, and release automatically on pause, `onDisable()`, or `dispose()`.

### Error Categories & Stages

Structured diagnostics (`WorldErrorRecord`) record `elementId`, `filename`, `module`, `stage`, `category`, `reason`, optional `stack`/`location`, and `timestamp`:

- **Categories (`ErrorCategory`)**: `'Discovery error'`, `'Module import error'`, `'Contract error'`, `'API submission error'`, `'Validation rejection'`, `'Placement error'`, `'Initialization error'`, `'Mount error'`, `'Runtime error'`, `'Update error'`, `'Cleanup error'`
- **Stages (`ErrorStage`)**: `'Discovery'`, `'Module import'`, `'Contract'`, `'Assist'`, `'API'`, `'Validation'`, `'Placement'`, `'Element initialization'`, `'Mount'`, `'Runtime'`, `'Update'`, `'Cleanup'`

---

## 6. Ownership-Aware Resource Cleanup

Disabled, replaced, or removed elements must release every resource they own without breaking shared engine assets:

1. Use `ElementResourceTracker` from `src/elements/shared/materialUtils.ts`:
   - `trackGeo(geo)`, `trackMat(mat)`, `trackTex(tex)` for GPU objects.
   - `trackInterval(id)`, `trackTimeout(id)`, `trackListener(target, event, handler, options)`, and `trackCleanup(fn)` for timers, DOM listeners, and custom teardown.
   - Check `if (tracker.isDisposed()) return;` at the top of `update()` and `onInteract()` (Core also guards disposed/disabled wrappers automatically).
   - Call `tracker.disposeAll()` and `root.clear()` in `dispose()`, and null out local mesh/material references.
2. **Shared Assets**: If multiple elements or world helpers share a geometry, material, or texture, mark it with `markSharedResource(resource)` from `materialUtils.ts`. `ElementResourceTracker.disposeAll()` and `disposeObject3DResources()` automatically skip shared-flagged resources.

---

## 7. Geography, World Layout, Palette & Element Roles

- **Do NOT modify `src/kernel/` or `src/api/`** when adding or updating elements.
- **Do NOT import Three.js** inside `src/api/`, `src/kernel/`, or `src/assist/`.
- **Do NOT bypass Core placement**: Always build at local `(0, 0, 0)` resting on `y = 0` facing `+Z`, and respect `ctx.placement`.
- **Streetlight-Free Infrastructure**: World roads and bridges deliberately omit roadside streetlight poles. Keep elements self-contained without adding standalone streetlamp posts.
- **Centralized Harmonious Palette**: Import `WORLD_PALETTE` from `src/config/WorldPalette.ts` when authoring materials for architecture, foliage, terrain accents, or security equipment.
- **2 km² Green River City World (`1600m × 1250m` playable inside `2400m × 2000m` continuous green terrain)**:
  - **Winding Central River**: Divides open North meadow from **South River City** along an analytical meandering curve (`getRiverCenterZ(x)` / `getRiverHalfWidth(x)` in `src/data/worldConfig.ts`) with stone embankments and waterfront promenades.
  - **Regions (No Neighborhood Partitions)**:
    - `'south'` (**River City**): Single unified urban territory served by curved arterial boulevards, sweeping collectors, 4 roundabouts, and local streets (`region: 'south'`).
    - `'north'` (**Protected North Reserve & International Highway**): Open green landscape crossed only by `north-international-highway` leading off the single main bridge (`bridge-center`). Urban building placement on `'north'` is automatically rejected by Core (`Protected north bank violation`).
- **Element Roles (`role` & `infrastructureSlot`)**:
  - `'urban'` *(default)*: Placed automatically in road-clear slots across South River City; rejected if targeting river channels, the protected North Reserve, the main bridge exclusion zone, or roadway surfaces.
  - `'bridge'`: Reserved for `MainCentralBridgeElement.ts` bound to `infrastructureSlot: 'bridge-center'`.
  - `'checkpoint'`: Reserved for the fortified South-side bridge checkpoint (`CheckpointPostElement.ts`, `ArmoredVehicleElement.ts`, `GuardSoldierElement.ts`) bound to `CHECKPOINT_SLOTS` on `'south'` side of `bridge-center`.
- **Flexible Footprints**: South River City urban slots impose no `12 × 12` size limit; elements may declare any positive dimensions that remain clear of roadways, the river channel, and the protected bridge corridor.
- **Node/Test Compatibility**: Helpers in `materialUtils.ts` (`createSignTexture`, `createStripedAwningTexture`, `createPlasterBumpTexture`) fall back to `THREE.DataTexture` when `document` is undefined. If your element uses `<canvas>` directly, guard `typeof document === 'undefined'`.
- **Verify After Changes**: Run `npx --yes tsx --test src/kernel/Core.test.ts src/assist/Assist.test.ts src/population/PopulationSystem.test.ts src/world/RoadNetwork.test.ts src/config/WorldConfig.test.ts src/elements/shared/AnimationCore.test.ts src/elements/cinematicCamera/CinematicCameraElement.test.ts src/rendering/RenderTimeline.test.ts src/rendering/RenderQueueManager.test.ts`, `npm run lint`, and `npm run build` after adding or modifying elements.
