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
- `firstDawn/FirstDawnElement.ts` & `shared/firstDawn/` — Complete 140-second 14-scene military cinematic film **"FIRST DAWN — معركة الفجر الأول"** (see dedicated section below).
- `cafe/CafeElement.ts`, `house/HouseElement.ts`, `tree/TreeElement.ts`, `shop/ShopElement.ts`, `lanternPavilion/LanternPavilionElement.ts`, `fountain/FountainElement.js` — Neighborhood urban landmarks, foliage, and residences.
- `shared/AnimationCore.ts` & `shared/ElementAnimation.ts` — Optional lightweight multi-track animation controller, easings, smooth transitions, and `Object3D` transform helpers for animated elements.

### 4a. FIRST DAWN — معركة الفجر الأول (`src/elements/firstDawn/`)
A self-contained 140-second directed military film built strictly within the Elements plugin architecture without altering Core, Kernel, `WorldAPI`, or persistent world geography:
- **Plugin & Modules**:
  - `src/elements/firstDawn/FirstDawnElement.ts` (`id: "first-dawn-01"`, `type: "first-dawn-cinematic"`, `durationSeconds: 140`, `isCameraDirector: true`)
  - `src/elements/shared/firstDawn/FirstDawnTimeline.ts` — Pure zero-Three.js deterministic timeline evaluator (`evaluateFirstDawnTimeline(t)`), `RoadNetwork` convoy route sampler, and camera sequencer across 14 scenes
  - `src/elements/shared/firstDawn/FirstDawnAssets.ts` — Metric-scale articulated procedural rigs (`M1296 Stryker Dragoon`, `M1A1 Abrams`, `M109 Paladin`, `M142 HIMARS`, `M1070 Troop Carrier` with lowering rear ramp, `Burned Military Humvee`, `Target Supply Truck`, and articulated `Infantry` rigs)
  - `src/elements/shared/firstDawn/FirstDawnVFX.ts` — Pooled glowing tracers, 155mm artillery shell + contrail, multi-stage explosions (flash, fireball, shockwave, smoke puffs, ballistic debris), rising smoke plumes, burned Humvee embers, and real 3D eastern sunrise lighting rig
- **14-Scene Story Arc (`0–140s`)**:
  1. `0–9s` **Silent Dawn**: Wide establishing flight across North/South City, river, and bridges.
  2. `9–21s` **Two Convoys**: North and South armored convoys advancing strictly along connected `RoadNetwork` routes.
  3. `21–36s` **M1070 Troop Arrival & Dismount**: Truck decelerates to full stop (`28.2s`), lowers rear ramp (`28.3–30.2s`), and 8 infantry soldiers step out in staggered intervals down the ramp into ground cover.
  4. `36–45s` **Battlefield Expands**: Multi-sector tactical reveal across North and South zones beyond the bridges.
  5. `45–54s` **Infantry Engagement**: Distributed squads cycling through moving, kneeling, aiming, firing, and standing postures.
  6. `54–61s` **Tracer Fire**: Pooled glowing red/orange tracer rounds with finite lifetimes and clean fade-out.
  7. `61–69s` **Vehicles in Combat**: Grounded Abrams, Dragoon, and HIMARS launches with turret slewing, recoil, and muzzle flashes.
  8. `69–79s` **M109 Paladin Artillery**: Low three-quarter anticipation shot -> barrel elevation -> `72.5s` firing blast & hydraulic recoil -> camera tracks the glowing 155mm shell arc over the river.
  9. `79–88s` **Bridge Approach Impact**: Precision strike on a temporary hostile target truck near the South Main Bridge approach (preserving all permanent world bridges).
  10. `88–99s` **Battle Peak**: Layered multi-sector climax uniting infantry, armor, tracers, HIMARS rockets, and secondary explosions.
  11. `99–110s` **Combat Gradually Ends**: Ceasefire clears tracers before `99s`, turrets return neutral, smoke diminishes, and temporary combat units smoothly fade out (`103.5–108.5s`).
  12. `110–120s` **The Burned Humvee**: Slow deliberate tracking pass around a charred Humvee wreck with collapsed wheel, glowing embers, and rising smoke.
  13. `120–127s` **Sunrise**: Real 3D eastern directional sun + warm hemisphere bounce + horizon glow veil transitioning from pre-dawn cool light to golden morning warmth.
  14. `127–140s` **Three Checkpoints Finale**: Calm North-Castle reinforcement convoy advancing along connected `RoadNetwork` routes toward `bridge-west`, `bridge-center`, and `bridge-east` North checkpoints, held on a wide elevated closing frame.
- **Playback, Determinism & Offline Export**:
  - Starts idle at boot (`ambientMotion: false`) to coexist cleanly with `Cinematic World Tour`.
  - Controlled via Elements inspector (`Play / Pause Film`, `Restart Film`, `Stop & Clean Up`) and `evaluateAt(t, env)` for exact **30, 60, and 120 FPS** video export in Render Studio.
  - Note: Background `WorldScene` / `CameraController` yields on user orbit/focus; on `Stop & Clean Up` or `Disable`, all temporary cinematic forces are hidden cleanly and camera control is released.

### 5. Parallel Offline Animation Rendering & Video Export Engine (`src/rendering/`)
True deterministic, fixed-timestep frame-by-frame rendering completely independent of live viewport FPS, camera movement, or user interaction, re-architected with non-blocking WebGL2 PBO readback and specialized Web Workers:
- `OfflineWorldRenderer.ts`: Instantiates an isolated offline Three.js scene copy (`createTerrain`, `createRiver`, `createRoads`, `createDistricts`, and active element copies via `WorldAPI.listManifests()`), freezes static world/element transforms, pauses idle background viewport redraws (`WorldScene.setOfflineRenderBusy(true)`), evaluates animations at exact frame timestamps `t = startOffset + frameIndex / fps` via `evaluateAt(t, env)`, and orchestrates overlapped stages. Note: background procedural multi-story box buildings were removed from `src/world/Districts.ts` (reducing live/offline scene load from `1,187` to `756` draw calls and `179,032` to `153,392` triangles) while preserving landmarks (`North Citadel Watchtower`, `South Harbor Lighthouse`), groves, roads, river, bridges, and `src/elements/` plugins.
- `WebGL2PboReadback.ts`: Replaces blocking `readRenderTargetPixels` stalls with a ring of `K` WebGL2 `PIXEL_PACK_BUFFER` objects (`gl.DYNAMIC_READ` with per-frame buffer orphaning + `gl.fenceSync`), eliminating `GPU stall due to ReadPixels` and Chromium shadow-copy discard warnings while enabling cooperative UI/cancellation yields. (A single primary WebGL2 context + PBO ring + CPU/Encoder Workers is used rather than spawning extra WebGL contexts so 153k+ scene triangles, shaders, and PMREM textures are never duplicated across contexts.)
- Specialized Workers (`src/rendering/workers/`):
  - `animationEval.worker.ts`: Pre-bakes `CinematicTourSpline` / showcase camera pose tables concurrently during scene preparation into a Transferable `Float64Array` (`evalMs` ~6–11 ms for 15–30 frames).
  - `frameProcessor.worker.ts`: Worker pool accepting Transferable RGBA `ArrayBuffer` frames when CPU post-processing/Y-flip is needed.
  - `videoEncoder.worker.ts`: Owns WebCodecs `VideoEncoder` + `mp4-muxer` / `webm-muxer` off the main thread and immediately transfers `ArrayBuffer`s back to `ArrayBufferPool`.
- `BufferPool.ts` & `AdaptiveScheduler.ts`: Zero-DOM / zero-Three.js bounded `ArrayBufferPool` for zero-copy Transferable ping-pong, monotonic `FrameOrderingGate`, and `Balanced` / `Performance` / `Max Throughput` pipeline tuning (`AdaptivePipelineController`) with RAM caps and queue backpressure.
- `RenderTimeline.ts`, `RenderTypes.ts` & `RenderCapabilities.ts`: Deterministic timeline math (`480p`–`2160p` & custom dimensions, `16:9` / `21:9` / `4:3` / `1:1`, `24–120 FPS`, `Preview`–`Ultra` presets), dynamic `VideoEncoder.isConfigSupported` + PBO + Worker probing, and offscreen fallback.
- `RenderQueueManager.ts`: Sequential independent render queue (`maxConcurrent = 1`) supporting `Queued → Preparing → Rendering → Processing → Encoding → Finalizing → Completed / Cancelled / Failed`, pause/resume, fast cancellation, retry, structured phase/worker/frame error reporting, and **Render Studio** (`src/ui/RenderStudioPanel.tsx`) telemetry & advanced overrides.

#### Measured Performance Benchmarks (Before vs. After)
Measured in headless Chromium (4 logical CPU cores, SwiftShader CPU software WebGL2, `crossOriginIsolated: false` using Transferables; all timings are real wall-clock measurements):

| Scenario (30 FPS, Preview, WebM VP9) | Before (Sequential Sync ReadPixels) | After (Districts Cleanup + PBO + Workers) | Key Change |
| --- | --- | --- | --- |
| Scene Geometry (`__WORLD_INSPECT__`) | `1,187` draw calls · `179,032` tris | `756` draw calls · `153,392` tris | `-36.3%` draw calls |
| `480p` (`854×480`, 30 frames / 1.0s) | `28,734 ms` (`957.8 ms/f`, `readPixelsMs=22,372 ms`) | `24,583 ms` (`819.4 ms/f`, `evalMs=10 ms`, `encodeMs=32 ms`) | `-14.4%` wall · offloaded encode |
| `720p` (`1280×720`, 30 frames / 1.0s) | `34,553 ms` (`1,151.8 ms/f`, `readPixelsMs=27,823 ms`) | `28,121 ms` (`937.4 ms/f`, `evalMs=10 ms`, `encodeMs=82 ms`) | `-18.6%` wall · offloaded encode |
| `1080p` (`1920×1080`, 15 frames / 0.5s) | `23,101 ms` (`1,540.1 ms/f`) | `24,021 ms` (`1,601.4 ms/f`) | Bound by SwiftShader CPU rasterizer |
| Pure WebGL2 6-Frame `854×480` Readback | `1,449.9 ms` (`readPixels` sync) | `93.0 ms` (`DYNAMIC_READ` + orphan PBO) | `15.6×` faster WebGL2 readback |
| Mid-Export Cancellation Latency | `4,548 ms` | `121 ms` | `37.6×` faster cancel response |
| Repeated Export Peak JS Heap | `54.17–61.04 MB` | `51.02–61.04 MB` (0.00 MB growth across runs) | Zero memory leak · 0 GL warnings |

> Note: In headless Chromium without a hardware GPU, SwiftShader software rasterization accounts for the majority of per-frame time (~750–1,500 ms/frame depending on resolution), while PBO async readback eliminates main-thread GL stalls and Worker offloading keeps UI interactions, live camera orbiting, and cancellation responsive (`121 ms`). Hardware GPUs benefit significantly more from overlapped PBO DMA transfers.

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

# Run Kernel, World Config, Animation, Cinematic Camera, First Dawn, Offline Rendering, and Parallel Pipeline unit tests
npx --yes tsx --test src/kernel/Core.test.ts src/config/WorldConfig.test.ts src/elements/shared/AnimationCore.test.ts src/elements/shared/firstDawn/FirstDawnTimeline.test.ts src/elements/cinematicCamera/CinematicCameraElement.test.ts src/rendering/RenderTimeline.test.ts src/rendering/RenderQueueManager.test.ts src/rendering/ParallelPipeline.test.ts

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
