# River City World Engine (مدينة النهر)

An extensible, production-quality 3D interactive world engine built with TypeScript, Vite, React, and Three.js.

The world features a unified **South River City** (`region: 'south'`) built on a continuous `2400m × 2000m` (`1600m × 1250m` primary zone) green valley terrain, separated by an animated winding **River** from an open, undeveloped green **North Reserve** (`region: 'north'`) crossed only by a straight divided **International Highway** (`north-international-highway`). North and South banks are linked by a single **Grand River Crossing Bridge** (`bridge-center`), secured exclusively by a fortified **South Border Checkpoint**. New 3D buildings, landmarks, and props enter the world through Vite auto-discovery (`src/elements/`) and a strict lifecycle pipeline without modifying the locked Kernel or rendering engine.

```
ELEMENT CREATES ITSELF → ASSIST AUTO-DISCOVERS IT → WorldAPI DELIVERS IT → CORE VALIDATES & MANAGES IT → WORLD RECEIVES IT
```

---

## Architecture Overview

### 1. Locked Core / Kernel (`src/kernel/`)
The permanent central authority for world state, geography, placement, lifecycle, and error isolation:
- `Core.ts`: Implements `CoreReceiver`, binds to `WorldAPI`, coordinates subsystems, and emits state snapshots. **Never imports individual elements or Assist.**
- `Geography.ts`: Defines the playable **South River City** urban boundary (`region: 'south'`), protects the open green **North Reserve** (`region: 'north'`) and `north-international-highway` corridor from urban sprawl, models terrain elevation and road clearances, and enforces the protected non-buildable **Grand Main Bridge** exclusion zone (`bridge-center`).
- `PlacementManager.ts`: Resolves deterministic road-clear urban slots across South River City and designated infrastructure slots (`bridge-center`, South checkpoint slots), prevents AABB footprint overlaps, enforces capacity limits, and rejects civilian placement targeting the river channel, main bridge corridor, or protected North Reserve.
- `LifecycleManager.ts`: Executes the explicit lifecycle (`DISCOVERED → READY → VALIDATING → INITIALIZING → MOUNTED → ACTIVE / DISABLED / REMOVED / FAILED`) with transactional rollback if initialization or mounting fails.
- `ElementRegistry.ts`: Enforces unique IDs and prevents duplicate registrations.
- `SpatialGrid.ts` & `WorldManager.ts`: Integrates accepted opaque renderables via `SceneMountAdapter` and runs a **Smart Animation Scheduler** (excluding non-animated elements, skipping paused animations, applying 2D `SpatialGrid` + frustum visibility culling and distance LOD throttling, and updating environment-reactive static elements only when lighting shifts).
- `ErrorSystem.ts`: Captures structured errors with ID, element ID, module, stage, exact reason, location, stack trace, timestamp, and severity.

### 2. Permanent `WorldAPI` Contract (`src/api/`)
An engine-agnostic boundary (`WORLD_API_VERSION = "2.0.0"`) with **zero Three.js types or imports** in its public interface:
- `WorldAPI.submit(manifest)` / `WorldAPI.submitBatch(manifests)` — Validate envelope and deliver `ElementManifest` payloads to Core.
- `WorldAPI.disable(id)` / `WorldAPI.enable(id)` / `WorldAPI.replace(manifest)` / `WorldAPI.remove(id)` — Full runtime lifecycle control.
- `WorldAPI.updateElement(id, patch)` — Update element settings safely.
- `WorldAPI.interact(id, action)` — Trigger element-defined interactive actions (e.g., door toggle, cinema tour play/pause/restart).
- `WorldAPI.getElementStatus(id)` / `WorldAPI.listElements()` — Query active elements.
- `WorldAPI.getGeography()` / `WorldAPI.getErrors()` / `WorldAPI.getSnapshot()` — Inspect map state and diagnostics.
- `WorldAPI.subscribe(listener)` — Subscribe to reactive world snapshots.

### 3. Central Assist Hub (`src/assist/`)
- `ElementDiscovery.ts`: Uses Vite `import.meta.glob` to auto-discover `.ts` and `.js` element modules under `src/elements/`.
- `Assist.ts`: Collects discovered elements, submits them through `WorldAPI`, prepares `src/data/followers.json` residence house manifests in South River City, tracks `SubmissionReceipt` results, verifies North Reserve protection rejections (`Assist.testRegionRejection()`), and synchronizes residents without creating duplicates.

### 4. Independent Self-Contained Elements (`src/elements/`)
All built-in elements consume the centralized natural palette (`WORLD_PALETTE` in `src/config/WorldPalette.ts`), own their Three.js geometry, procedural `CanvasTexture`s, materials, animations, day/night response, and `dispose()` cleanup:
- `bridges/` — Single independent `MainCentralBridgeElement.ts` (`bridge-center`, 4-lane cable-stayed crossing with stone abutments and zero deck light poles).
- `military/` — Single **South Bridge Checkpoint** built from `CheckpointPostElement.ts`, `ArmoredVehicleElement.ts`, and `GuardSoldierElement.ts`.
- `cinematicCamera/CinematicCameraElement.ts` — Independent `Cinematic World Tour` director drone & 8-stage spline camera tour across South River City, Grand Main Bridge, South Checkpoint, and the North International Highway through `ctx.camera`, yielding immediately on manual orbit/focus input.
- `cafe/CafeElement.ts`, `house/HouseElement.ts`, `house/ModernVillaElement.js`, `tree/TreeElement.ts`, `shop/ShopElement.ts`, `lanternPavilion/LanternPavilionElement.ts`, `fountain/FountainElement.js` — South River City landmarks, residences, and foliage.
- `shared/AnimationCore.ts` & `shared/ElementAnimation.ts` — Lightweight multi-track animation controller, easings, smooth transitions, and `Object3D` transform helpers for animated elements.

### 5. Road Network, Lighting & Centralized Palette
- **Planar Curved South Road Network (`src/data/worldConfig.ts`, `src/world/RoadNetwork.ts`, `src/world/Roads.ts`)**: Connected curved arterials (`south-corniche-boulevard`, `south-civic-spine`, `south-outer-crescent`, `south-main-bridge-approach`), sweeping secondary collectors, local lanes, and 4 roundabouts covering South River City with zero isolated pockets and zero roadside streetlights.
- **Open North Reserve + International Highway**: Empty verdant meadow across the North bank divided only by `north-international-highway` (`24m` divided expressway extending from `bridge-center` to the northern world edge).
- **Full-World Sunlight & Color System (`src/world/WorldScene.ts`, `src/config/WorldPalette.ts`)**: Orthographic directional sun + shadow frustum spanning the entire `2400m × 2000m` world without central spotlight falloff, paired with soft hemisphere bounce, ambient fill, and harmonious low-saturation `WORLD_PALETTE` material tokens.

### 6. Parallel Offline Animation Rendering & Video Export Engine (`src/rendering/`)
True deterministic, fixed-timestep frame-by-frame rendering completely independent of live viewport FPS or camera movement, using non-blocking WebGL2 PBO readback and dedicated CPU/Encoding Web Workers:
- `OfflineWorldRenderer.ts` & `WebGL2PboReadback.ts`: Isolated offline Three.js scene matching live lighting, sky IBL, textures, and colors, evaluating `evaluateAt(t, env)` at exact timestamps `t = startOffset + frameIndex / fps`.
- `src/rendering/workers/` (`animationEval.worker.ts`, `frameProcessor.worker.ts`, `videoEncoder.worker.ts`): Bounded worker pool and `ArrayBufferPool` transfer loop (`BufferPool.ts`, `AdaptiveScheduler.ts`) preventing excessive worker spawning and browser crashes at high quality/4K presets.
- `RenderQueueManager.ts` & `src/ui/RenderStudioPanel.tsx`: Queue management, MP4/WebM export, live preview, pause/cancel, and diagnostics.

### 7. Dynamic World Configuration & Editable Templates (`src/config/`)
Engine-decoupled, versioned configuration layer (`WorldConfigTypes.ts`, `WorldConfigDefaults.ts`, `WorldConfigStore.ts`, `WorldTemplates.ts`, `WorldPalette.ts`) driving live world lighting, sun direction, biome colors, fog, river optics, and editable presets via **World Config** (`src/ui/WorldConfigPanel.tsx`).

---

## How to Add Future Elements (Without Touching Core)

1. **Create one self-contained element module** under `src/elements/<my-element>/MyElement.ts` (or `.js`) exporting `ElementModuleDefinition` (see `ELEMENT_DEVELOPMENT_GUIDE.md`), targeting `region: 'south'` and importing harmonious colors from `src/config/WorldPalette.ts`.
2. **Run or rebuild the app** — `ElementDiscovery` auto-discovers it and Assist submits it through `WorldAPI` to `Core`, which validates geography, assigns a non-overlapping road-clear slot in South River City, mounts it, and tracks its lifecycle in the UI.

No changes to `src/kernel/*`, `src/api/*`, `src/assist/*`, `src/world/*`, or `src/App.tsx` are required.

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run development server (http://localhost:3000)
npm run dev

# Run unit tests
npx --yes tsx --test src/kernel/Core.test.ts src/assist/Assist.test.ts src/population/PopulationSystem.test.ts src/world/RoadNetwork.test.ts src/config/WorldConfig.test.ts src/elements/shared/AnimationCore.test.ts src/elements/cinematicCamera/CinematicCameraElement.test.ts src/rendering/RenderTimeline.test.ts src/rendering/RenderQueueManager.test.ts src/rendering/ParallelPipeline.test.ts

# Typecheck and build static production bundle
npm run lint
npm run build
```

---

## GitHub Pages Deployment

The project includes `.github/workflows/deploy.yml` configured for GitHub Pages (`npm ci`, `npm run build` with `VITE_BASE_PATH`, artifact upload, and deploy from `./dist`).
