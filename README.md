# Twin-Bank World Engine

An extensible, production-quality 3D interactive world engine built with TypeScript, Vite, React, and Three.js.

The world consists of **North City** and **South City** separated by an animated **River** and connected by **three protected Bridges** controlled exclusively by the Kernel. New 3D buildings, landmarks, and props enter the world through a strict architectural pipeline without modifying the locked Kernel or rendering engine.

```
ELEMENT CREATES ITSELF → ASSIST COLLECTS IT → WorldAPI DELIVERS IT → CORE VALIDATES & MANAGES IT → WORLD RECEIVES IT
```

---

## Architecture Overview

### 1. Locked Core / Kernel (`src/kernel/`)
The permanent central authority for world state, geography, placement, lifecycle, and error isolation:
- `Core.ts`: Implements `CoreReceiver`, binds to `WorldAPI`, coordinates subsystems, and emits state snapshots. **Never imports individual elements or Assist.**
- `Geography.ts`: Defines North (`north-castle`, `north-market`, `north-school`, `north-quiet`) and South (`south-port`, `south-palms`, `south-artists`, `south-cafes`) neighborhoods, terrain elevation, and the **3 protected non-buildable bridge zones** (`bridge-west`, `bridge-center`, `bridge-east`).
- `PlacementManager.ts`: Resolves deterministic neighborhood slots, prevents AABB footprint overlaps, enforces capacity limits, and rejects any placement targeting bridges or the river channel.
- `LifecycleManager.ts`: Executes the explicit lifecycle (`CREATE → PREPARE → ASSIST → SUBMIT → API → VALIDATE → RESOLVE → ACCEPT / REJECT → BUILD → INITIALIZE → MOUNT → ACTIVE → UPDATE → REMOVE → CLEANUP`) with transactional rollback if initialization or mounting fails.
- `ElementRegistry.ts`: Enforces unique IDs and prevents duplicate registrations.
- `WorldManager.ts`: Integrates accepted opaque renderables via `SceneMountAdapter` and runs distance-culled element updates.
- `ErrorSystem.ts`: Captures structured errors with ID, element ID, module, stage, exact reason, location, stack trace, timestamp, and severity.

### 2. Permanent `WorldAPI` Contract (`src/api/`)
An engine-agnostic boundary (`WORLD_API_VERSION = "1.2.0"`) with **zero Three.js types or imports** in its public interface:
- `WorldAPI.submit(manifest)` — Validate envelope and deliver an `ElementManifest` to Core.
- `WorldAPI.submitBatch(manifests)` — Deliver multiple manifests sequentially.
- `WorldAPI.remove(elementId)` — Trigger `REMOVE → CLEANUP` and release the placement slot.
- `WorldAPI.updateElement(elementId, patch)` — Update element settings safely.
- `WorldAPI.getElementStatus(elementId)` / `WorldAPI.listElements()` — Query active elements.
- `WorldAPI.getGeography()` / `WorldAPI.getErrors()` / `WorldAPI.getSnapshot()` — Inspect map state and diagnostics.
- `WorldAPI.subscribe(listener)` — Subscribe to reactive world snapshots.

### 3. Central Assist Hub (`src/assist/`)
- `ElementRegistry.ts`: **The single designated extension point** where plugin factories are registered (`ASSIST_ELEMENT_CATALOG`) and initial seed elements are declared (`INITIAL_ASSIST_ELEMENTS`).
- `ElementLoader.ts`: Prepares strict `ElementManifest` payloads and transforms `src/data/followers.json` into deterministic residence house manifests (`follower-house-<name>`).
- `Assist.ts`: Collects elements, submits them through `WorldAPI`, tracks `SubmissionReceipt` results, and synchronizes followers without creating duplicates.

### 4. Independent Self-Contained Elements (`src/elements/`)
Each element owns its own Three.js geometry, procedural `CanvasTexture`s, materials, animations, day/night response, and `dispose()` cleanup:
- `cafe/CafeElement.ts` — Full café with visible espresso bar interior, striped awning, rooftop signboard, patio tables/chairs/umbrella, swinging brass lantern, and rising steam wisps.
- `house/HouseElement.ts` — Regional North (gabled stone) & South (terracotta terrace) residences with glowing night windows and resident plaques.
- `tree/TreeElement.ts` — Palm, cypress, and oak variants with wind sway.
- `shop/ShopElement.ts` — Market boutique with rolled awning, merchandise stall, and signboard.
- `lanternPavilion/LanternPavilionElement.ts` — Example landmark added exclusively through Assist to demonstrate zero-Core-edit extensibility.

---

## How to Add Future Elements (Without Touching Core)

1. **Create your self-contained element module** under `src/elements/<my-element>/MyElement.ts` implementing `ElementFactory` (`(manifest: ElementManifest) => ElementInstance` with `build(ctx)`, optional `update(dt, elapsed, env)`, and `dispose()`).
2. **Register it in `src/assist/ElementRegistry.ts`** inside `ASSIST_ELEMENT_CATALOG` (and optionally add a seed entry in `INITIAL_ASSIST_ELEMENTS`).
3. **Run the app** — Assist automatically submits it through `WorldAPI` to `Core`, which validates geography, assigns a non-overlapping slot, mounts it with a rise-from-ground animation, and tracks its lifecycle in the UI.

No changes to `src/kernel/*`, `src/api/*`, `src/world/*`, or `src/App.tsx` are required.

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

# Run Core/API/Assist unit tests
npx --yes tsx --test src/kernel/Core.test.ts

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
