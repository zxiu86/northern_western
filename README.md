# Twin-Bank World Engine

An extensible, production-quality 3D interactive world engine built with TypeScript, Vite, React, and Three.js.

The world consists of **North City** and **South City** — a continuous 2 km² natural green urban landscape separated by an animated winding **River** and connected by **three independently managed Bridge plugins** (`bridge-west`, `bridge-center`, `bridge-east`) guarded by **six military checkpoints**. New 3D buildings, landmarks, and props enter the world through Vite auto-discovery (`src/elements/`) and a strict lifecycle pipeline without modifying the locked Kernel or rendering engine.

```
ELEMENT CREATES ITSELF → ASSIST AUTO-DISCOVERS IT → WorldAPI DELIVERS IT → CORE VALIDATES & MANAGES IT → WORLD RECEIVES IT
```

---

## Architecture Overview

### 1. Locked Core / Kernel (`src/kernel/`)
The permanent central authority for world state, geography, placement, lifecycle, and error isolation:
- `Core.ts`: Implements `CoreReceiver`, binds to `WorldAPI`, coordinates subsystems, and emits state snapshots. **Never imports individual elements or Assist.**
- `Geography.ts`: Defines contiguous, river-hugging North (`north-castle`, `north-market`, `north-school`, `north-quiet`) and South (`south-port`, `south-palms`, `south-artists`, `south-cafes`) neighborhood polygons, terrain elevation, road clearances, and the **3 protected non-buildable bridge zones** (`bridge-west`, `bridge-center`, `bridge-east`).
- `PlacementManager.ts`: Resolves deterministic neighborhood slots and designated infrastructure slots, prevents AABB footprint overlaps, enforces capacity limits, and rejects civilian placement targeting bridges or the river channel.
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
- `Assist.ts`: Collects discovered elements, submits them through `WorldAPI`, prepares `src/data/followers.json` residence house manifests (`follower-house-<name>`), tracks `SubmissionReceipt` results, and synchronizes followers without creating duplicates.

### 4. Independent Self-Contained Elements (`src/elements/`)
Each element owns its own Three.js geometry, procedural `CanvasTexture`s, materials, animations, day/night response, and `dispose()` cleanup:
- `bridges/` — Independent `MainCentralBridgeElement.ts` (4-lane cable-stayed), `WestSecondaryBridgeElement.ts` (2-lane steel arch), and `EastSecondaryBridgeElement.ts` (2-lane girder promenade).
- `military/` — Six bridge-approach checkpoints built from `CheckpointPostElement.ts`, `ArmoredVehicleElement.ts`, and `GuardSoldierElement.ts`.
- `cinematicCamera/CinematicCameraElement.ts` — Independent `Cinematic World Tour` director drone & 8-stage spline camera tour through `ctx.camera`, yielding immediately on manual orbit/focus input.
- `cafe/CafeElement.ts`, `house/HouseElement.ts`, `tree/TreeElement.ts`, `shop/ShopElement.ts`, `lanternPavilion/LanternPavilionElement.ts`, `fountain/FountainElement.js` — Neighborhood urban landmarks, foliage, and residences.
- `shared/AnimationCore.ts` & `shared/ElementAnimation.ts` — Optional lightweight multi-track animation controller, easings, smooth transitions, and `Object3D` transform helpers for animated elements.

### 5. Offline Animation Rendering & Video Export Engine (`src/rendering/`)
True deterministic, fixed-timestep frame-by-frame rendering completely independent of live viewport FPS, camera movement, or user interaction:
- `OfflineWorldRenderer.ts`: Instantiates an isolated offline Three.js scene copy (`createTerrain`, `createRiver`, `createRoads`, `createDistricts`, and fresh active element copies via `WorldAPI.listManifests()`), evaluates animations at exact frame timestamps `t = startOffset + frameIndex / fps` via `evaluateAt(t, env)` (or deterministic fixed sub-steps), renders into a `HalfFloatType` MSAA offscreen target + ACES Filmic / sRGB Y-flipped blit target, and reads back into a reusable O(1) RGBA buffer while leaving the live viewport completely undisturbed.
- `RenderTimeline.ts` & `RenderTypes.ts`: Pure deterministic timeline math (`480p`–`2160p` 4K & custom dimensions, aspect ratios `16:9` / `21:9` / `4:3` / `1:1`, `24–120 FPS`, `Preview` / `Standard` / `High` / `Ultra` quality profiles, bitrate calculation, showcase orbital camera framing).
- `RenderCapabilities.ts` & `VideoEncoderPipeline.ts`: Runtime `VideoEncoder.isConfigSupported` probing and WebCodecs + `webm-muxer` (VP9/VP8 `.webm`) / `mp4-muxer` (H.264/AVC `.mp4`) container muxing with exact microsecond PTS and encoder queue backpressure (plus offscreen `MediaRecorder` fallback when WebCodecs is unavailable).
- `RenderQueueManager.ts`: Sequential independent render queue (`maxConcurrent = 1`) supporting enqueue, pause/resume, cancel, retry, error phase reporting, and blob URL lifecycle cleanup via **Render Studio** (`src/ui/RenderStudioPanel.tsx`).

### 6. Dynamic World Configuration & Editable Templates (`src/config/`)
Engine-decoupled, versioned (`WORLD_CONFIG_VERSION = 1`), zero-Three.js configuration layer driving live world rendering and persisted via `localStorage`:
- `WorldConfigTypes.ts` & `WorldConfigDefaults.ts`: Schema, clamping bounds, hex color validation, corruption/legacy fallback, and built-in starter templates (`Clear Daylight`, `Golden Sunset`, `Moonlit Night`, `Soft Overcast Mist`, `Verdant Highland`).
- `WorldConfigStore.ts`: Persists active world settings (`twin-bank-world-config-v1`) with per-setting reset, per-section reset, full reset, and reactive scene updates.
- `WorldTemplates.ts`: Full editable template lifecycle (`twin-bank-world-templates-v1`): live Preview / Apply / Revert, direct editing of both custom and built-in templates (via overrides preserving factory defaults), **Save As New**, rename, delete, and factory restore via **World Config** (`src/ui/WorldConfigPanel.tsx`).
- Live World Integration: `WorldScene`, `Terrain`, `River`, `Roads`, `Districts`, and `OfflineWorldRenderer` apply lighting, sun azimuth/elevation, sky PMREM IBL, fog, river water optics, biome grass/hill/bank colors, instanced grove density/scale, exposure, and pixel ratio cap in-place without full scene rebuilds.

---

## How to Add Future Elements (Without Touching Core)

1. **Create one self-contained element module** under `src/elements/<my-element>/MyElement.ts` (or `.js`) exporting `ElementModuleDefinition` (see `ELEMENT_DEVELOPMENT_GUIDE.md`).
2. **Run or rebuild the app** — `ElementDiscovery` auto-discovers it and Assist submits it through `WorldAPI` to `Core`, which validates geography, assigns a non-overlapping slot, mounts it, and tracks its lifecycle in the UI.

No changes to `src/kernel/*`, `src/api/*`, `src/assist/*`, `src/world/*`, or `src/App.tsx` are required.

---

## Security & Trust Boundary Note

`WorldAPI` is an **architectural and validation boundary** (enforcing unique IDs, payload schemas, neighborhood capacity, protected bridge rules, error isolation, and resource cleanup). Because JavaScript plugin modules run inside the same browser execution context, third-party or AI-generated plugin code is **trusted code**—using `WorldAPI` does not create an OS-level or VM security sandbox against malicious JavaScript.

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run development server (http://localhost:3000)
npm run dev

# Run Kernel, Assist, World Config, Animation, Cinematic Camera, and Offline Rendering unit tests
npx --yes tsx --test src/kernel/Core.test.ts src/assist/Assist.test.ts src/config/WorldConfig.test.ts src/elements/shared/AnimationCore.test.ts src/elements/cinematicCamera/CinematicCameraElement.test.ts src/rendering/RenderTimeline.test.ts src/rendering/RenderQueueManager.test.ts

# Typecheck and build static production bundle
npm run lint
npm run build
```

---

## GitHub Pages Deployment

The project includes `.github/workflows/deploy.yml` configured for GitHub Pages:
1. Push to `main` (or trigger `workflow_dispatch` manually in GitHub Actions).
2. The workflow installs dependencies with `npm ci`, builds with `VITE_BASE_PATH="/${{ github.event.repository.name }}/" npm run build`, uploads `./dist` via `actions/upload-pages-artifact@v3`, and deploys via `actions/deploy-pages@v4`.
3. In your GitHub repository settings under **Settings → Pages**, set **Source** to **GitHub Actions**.

All features run 100% client-side as a static web application with zero server-side runtime dependencies.
