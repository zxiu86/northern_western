import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ElementInstance, ElementManifest } from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import {
  BRIDGE_ZONES,
  NEIGHBORHOODS,
  ROAD_POLYLINES,
  WORLD_DIMENSIONS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
  getRiverHalfWidth,
} from '../data/worldConfig';
import { Core } from './Core';

function createMockElement(
  manifest: ElementManifest,
  options?: {
    throwOnBuild?: boolean;
    onDispose?: () => void;
    onUpdate?: () => void;
    onInteract?: (action: string) => void;
  }
): ElementInstance {
  return {
    id: manifest.id,
    build() {
      if (options?.throwOnBuild) {
        throw new Error('Simulated plugin build failure');
      }
      return { mockRenderableFor: manifest.id };
    },
    update() {
      options?.onUpdate?.();
    },
    onInteract(action) {
      options?.onInteract?.(action);
    },
    dispose() {
      options?.onDispose?.();
    },
    getStats() {
      return { meshCount: 4, triangleEstimate: 96 };
    },
  };
}

test('Core accepts valid element through WorldAPI, assigns slot, and removes cleanly', () => {
  let disposed = false;
  const manifest: ElementManifest = {
    id: 'unit-test-cafe-001',
    type: 'cafe',
    name: 'Unit Test Cafe',
    region: 'south',
    neighborhood: 'south-cafes',
    implementation: (m) => createMockElement(m, { onDispose: () => { disposed = true; } }),
  };

  const submitRes = WorldAPI.submit(manifest);
  assert.equal(submitRes.ok, true);
  assert.equal(submitRes.data?.accepted, true);
  assert.equal(submitRes.data?.stageReached, 'ACTIVE');
  assert.ok(submitRes.data?.placement);

  const placement = submitRes.data!.placement!;
  assert.equal(placement.region, 'south');
  assert.equal(placement.neighborhood, 'south-cafes');
  assert.equal(Core.geography.isPointInBridgeExclusionZone(placement.position.x, placement.position.z), null);

  // Duplicate ID must be rejected
  const dupRes = WorldAPI.submit(manifest);
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.data?.stageReached, 'REJECTED');

  // Removal triggers cleanup and frees slot
  const removeRes = WorldAPI.remove(manifest.id);
  assert.equal(removeRes.ok, true);
  assert.equal(disposed, true);
  assert.equal(Core.registry.has(manifest.id), false);
});

test('Core disable/enable stops updates & interactions, disposes resources, and re-enables cleanly', () => {
  let updateCalls = 0;
  let interactCalls = 0;
  let disposeCalls = 0;
  let unmountedCount = 0;
  let mountedCount = 0;

  Core.attachSceneAdapter({
    mountObject: () => {
      mountedCount += 1;
    },
    unmountObject: () => {
      unmountedCount += 1;
    },
  });

  const manifest: ElementManifest = {
    id: 'unit-disable-enable-01',
    type: 'pavilion',
    name: 'Toggle Pavilion',
    region: 'north',
    neighborhood: 'north-castle',
    implementation: (m) =>
      createMockElement(m, {
        onUpdate: () => {
          updateCalls += 1;
        },
        onInteract: () => {
          interactCalls += 1;
        },
        onDispose: () => {
          disposeCalls += 1;
        },
      }),
  };

  const res = WorldAPI.submit(manifest);
  assert.equal(res.ok, true);
  assert.equal(mountedCount, 1);

  Core.tick(0.016, 1, { isNight: false, nightFactor: 0 });
  assert.equal(updateCalls, 1);

  const updateSettingsWhileActive = WorldAPI.updateElement(manifest.id, { color: '#ffffff' });
  assert.equal(updateSettingsWhileActive.ok, true);
  assert.equal(interactCalls, 1);

  // Disable: must unmount, dispose, and block updates/interactions/duplicate submissions
  const disableRes = WorldAPI.disable(manifest.id);
  assert.equal(disableRes.ok, true);
  assert.equal(disableRes.data?.stage, 'DISABLED');
  assert.equal(disableRes.data?.active, false);
  assert.equal(unmountedCount, 1);
  assert.equal(disposeCalls, 1);

  Core.tick(0.016, 2, { isNight: false, nightFactor: 0 });
  assert.equal(updateCalls, 1); // Did NOT increment while disabled

  const updateWhileDisabled = WorldAPI.updateElement(manifest.id, { color: '#000000' });
  assert.equal(updateWhileDisabled.ok, false);
  assert.equal(interactCalls, 1);

  const dupWhileDisabled = WorldAPI.submit(manifest);
  assert.equal(dupWhileDisabled.ok, false);
  assert.equal(dupWhileDisabled.data?.stageReached, 'REJECTED');

  // Re-enable: creates fresh instance in same slot and resumes ticks
  const enableRes = WorldAPI.enable(manifest.id);
  assert.equal(enableRes.ok, true);
  assert.equal(enableRes.data?.stage, 'ACTIVE');
  assert.equal(enableRes.data?.active, true);
  assert.equal(mountedCount, 2);

  Core.tick(0.016, 3, { isNight: false, nightFactor: 0 });
  assert.equal(updateCalls, 2);

  // Final cleanup
  assert.equal(WorldAPI.remove(manifest.id).ok, true);
  Core.detachSceneAdapter();
});

test('Core replace stops & disposes old instance, activates new instance, and rolls back on failure', () => {
  let v1Updates = 0;
  let v1Disposed = false;
  let v2Updates = 0;
  let v2Disposed = false;

  const v1: ElementManifest = {
    id: 'unit-replace-01',
    type: 'shop',
    name: 'Shop v1',
    region: 'north',
    neighborhood: 'north-market',
    implementation: (m) =>
      createMockElement(m, {
        onUpdate: () => {
          v1Updates += 1;
        },
        onDispose: () => {
          v1Disposed = true;
        },
      }),
  };

  assert.equal(WorldAPI.submit(v1).ok, true);
  Core.tick(0.016, 1, { isNight: false, nightFactor: 0 });
  assert.equal(v1Updates, 1);

  // Failed replacement must roll back and leave v1 active
  const brokenV2: ElementManifest = {
    ...v1,
    name: 'Broken Shop v2',
    implementation: (m) => createMockElement(m, { throwOnBuild: true }),
  };
  const failedReplace = WorldAPI.replace(brokenV2);
  assert.equal(failedReplace.ok, false);
  assert.equal(v1Disposed, false);
  assert.equal(Core.registry.get(v1.id)?.manifest.name, 'Shop v1');

  // Valid replacement must dispose v1 and stop v1 updates
  const v2: ElementManifest = {
    ...v1,
    name: 'Shop v2',
    implementation: (m) =>
      createMockElement(m, {
        onUpdate: () => {
          v2Updates += 1;
        },
        onDispose: () => {
          v2Disposed = true;
        },
      }),
  };

  const okReplace = WorldAPI.replace(v2);
  assert.equal(okReplace.ok, true);
  assert.equal(v1Disposed, true);
  assert.equal(Core.registry.get(v1.id)?.manifest.name, 'Shop v2');

  Core.tick(0.016, 2, { isNight: false, nightFactor: 0 });
  assert.equal(v1Updates, 1); // Old instance MUST NOT keep ticking
  assert.equal(v2Updates, 1); // Only new instance ticks

  assert.equal(WorldAPI.remove(v1.id).ok, true);
  assert.equal(v2Disposed, true);
});

test('Core strictly rejects protected bridge zone and coordinate override attempts', () => {
  const bridgeZoneAttempt = WorldAPI.submit({
    id: 'unit-bridge-reject-01',
    type: 'shop',
    name: 'Illegal Bridge Shop',
    region: 'north',
    neighborhood: 'north-market',
    requestedZone: 'bridge-center',
    implementation: (m) => createMockElement(m),
  });

  assert.equal(bridgeZoneAttempt.ok, false);
  assert.equal(bridgeZoneAttempt.data?.accepted, false);
  assert.match(bridgeZoneAttempt.error?.reason ?? '', /Protected infrastructure violation/i);

  const westBridge = BRIDGE_ZONES[0];
  const bridgeCoordsAttempt = WorldAPI.submit({
    id: 'unit-bridge-reject-02',
    type: 'house',
    name: 'Illegal Bridge Coords House',
    region: 'south',
    neighborhood: 'south-palms',
    requestedCoordinates: { x: westBridge.centerX, z: westBridge.centerZ },
    implementation: (m) => createMockElement(m),
  });

  assert.equal(bridgeCoordsAttempt.ok, false);
  assert.match(bridgeCoordsAttempt.error?.reason ?? '', /bridge exclusion violation/i);

  const riverCoordsAttempt = WorldAPI.submit({
    id: 'unit-river-reject-03',
    type: 'house',
    name: 'Illegal River Coords House',
    region: 'north',
    neighborhood: 'north-castle',
    requestedCoordinates: { x: -200, z: getRiverCenterZ(-200) },
    implementation: (m) => createMockElement(m),
  });

  assert.equal(riverCoordsAttempt.ok, false);
  assert.match(riverCoordsAttempt.error?.reason ?? '', /River channel violation/i);
});

test('Core rejects North/South region-neighborhood mismatch and invalid neighborhood', () => {
  const mismatch = WorldAPI.submit({
    id: 'unit-mismatch-01',
    type: 'house',
    name: 'Mismatched House',
    region: 'north',
    neighborhood: 'south-port',
    implementation: (m) => createMockElement(m),
  });

  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.error?.category, 'Validation rejection');
  assert.match(mismatch.error?.reason ?? '', /does not belong to region/i);

  const unknownNeighborhood = WorldAPI.submit({
    id: 'unit-unknown-nb-01',
    type: 'house',
    name: 'Unknown Neighborhood House',
    region: 'north',
    neighborhood: 'north-atlantis' as never,
    implementation: (m) => createMockElement(m),
  });

  assert.equal(unknownNeighborhood.ok, false);
  assert.equal(unknownNeighborhood.error?.category, 'Validation rejection');
});

test('Core rolls back slot and calls dispose() when element build throws', () => {
  let disposedOnRollback = false;
  const beforeCount = Core.registry.count();

  const broken = WorldAPI.submit({
    id: 'unit-broken-01',
    type: 'cafe',
    name: 'Broken Cafe',
    region: 'south',
    neighborhood: 'south-artists',
    implementation: (m) =>
      createMockElement(m, {
        throwOnBuild: true,
        onDispose: () => {
          disposedOnRollback = true;
        },
      }),
  });

  assert.equal(broken.ok, false);
  assert.equal(broken.error?.category, 'Initialization error');
  assert.equal(disposedOnRollback, true);
  assert.equal(Core.registry.count(), beforeCount);
  assert.equal(Core.placement.getPlacement('unit-broken-01'), undefined);
});

test('API, Kernel, and Assist layers contain zero Three.js imports', () => {
  const dirs = ['src/api', 'src/kernel', 'src/assist'];
  for (const dir of dirs) {
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const content = fs.readFileSync(path.join(dir, file), 'utf-8');
      assert.equal(
        /from\s+['"]three/.test(content),
        false,
        `Forbidden Three.js import found in ${dir}/${file}`
      );
    }
  }
});

test('2 km² world layout has winding non-uniform river, 3 connected bridges, non-overlapping roads, and no legacy Bridges.ts', async () => {
  // 1. Legacy monolithic Bridges.ts removed
  assert.equal(fs.existsSync(path.resolve('src/world/Bridges.ts')), false);

  // 2. ~2 km² playable footprint
  const playableWidth = WORLD_DIMENSIONS.playableHalfWidth * 2;
  const playableDepth = WORLD_DIMENSIONS.playableHalfDepth * 2;
  assert.equal(playableWidth * playableDepth, 2_000_000);

  // 3. Natural winding river with non-uniform width
  const zSamples: number[] = [];
  const wSamples: number[] = [];
  for (let x = -750; x <= 750; x += 50) {
    zSamples.push(getRiverCenterZ(x));
    wSamples.push(getRiverHalfWidth(x) * 2);
  }
  const zSpread = Math.max(...zSamples) - Math.min(...zSamples);
  const wSpread = Math.max(...wSamples) - Math.min(...wSamples);
  assert.ok(zSpread > 50, `Expected winding river centerline spread > 50m, got ${zSpread}`);
  assert.ok(wSpread > 8, `Expected non-uniform river width spread > 8m, got ${wSpread}`);

  // 4. Exactly 3 bridges with Main Bridge wider than secondary bridges, each connected to North & South roads
  assert.equal(BRIDGE_ZONES.length, 3);
  const mainBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;
  const westBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-west')!;
  const eastBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-east')!;
  assert.ok(mainBridge.deckWidth > westBridge.deckWidth);
  assert.ok(mainBridge.deckWidth > eastBridge.deckWidth);

  for (const bridge of BRIDGE_ZONES) {
    const northDist = Math.min(
      ...ROAD_POLYLINES.filter((r) => r.region === 'north').flatMap((r) =>
        r.points.map((p) => Math.hypot(p.x - bridge.northEnd.x, p.z - bridge.northEnd.z))
      )
    );
    const southDist = Math.min(
      ...ROAD_POLYLINES.filter((r) => r.region === 'south').flatMap((r) =>
        r.points.map((p) => Math.hypot(p.x - bridge.southEnd.x, p.z - bridge.southEnd.z))
      )
    );
    assert.ok(northDist <= 2, `${bridge.id} north end disconnected (${northDist.toFixed(2)}m)`);
    assert.ok(southDist <= 2, `${bridge.id} south end disconnected (${southDist.toFixed(2)}m)`);
  }

  // 5. Full usable-land neighborhood coverage (zero unassigned gaps) & non-overlapping polygons
  const { isPointInPolygon } = await import('../data/worldConfig.ts');
  let usableSamples = 0;
  let coveredSamples = 0;
  for (let sx = -770; sx <= 770; sx += 55) {
    for (let sz = -595; sz <= 595; sz += 55) {
      const rz = getRiverCenterZ(sx);
      if (Math.abs(sz - rz) <= getRiverBankHalfWidth(sx) + 4) continue;
      usableSamples += 1;
      const matches = NEIGHBORHOODS.filter((n) => isPointInPolygon(sx, sz, n.polygon));
      assert.ok(matches.length <= 1, `Neighborhood overlap at (${sx}, ${sz}): ${matches.map((m) => m.id).join(', ')}`);
      if (matches.length === 1) coveredSamples += 1;
    }
  }
  const coverageRatio = coveredSamples / Math.max(usableSamples, 1);
  assert.ok(
    coverageRatio >= 0.98,
    `Expected >=98% usable land covered by the 8 neighborhoods, got ${(coverageRatio * 100).toFixed(1)}%`
  );

  // 6. Every neighborhood has internal local streets whose endpoints connect cleanly to the road network
  for (const n of NEIGHBORHOODS) {
    const locals = ROAD_POLYLINES.filter((r) => r.tier === 'local' && r.neighborhoodId === n.id);
    assert.ok(locals.length >= 1, `Neighborhood ${n.id} is missing internal local streets`);
    for (const local of locals) {
      for (const endpoint of [local.points[0], local.points[local.points.length - 1]]) {
        let minLink = Infinity;
        for (const other of ROAD_POLYLINES) {
          if (other.id === local.id) continue;
          for (const op of other.points) {
            minLink = Math.min(minLink, Math.hypot(endpoint.x - op.x, endpoint.z - op.z));
          }
        }
        assert.ok(
          minLink <= 3,
          `Local street ${local.id} endpoint (${endpoint.x}, ${endpoint.z}) is disconnected (${minLink.toFixed(2)}m)`
        );
      }
    }
  }

  // 7. No non-throat road enters the river water channel
  for (const road of ROAD_POLYLINES) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      for (let s = 0; s <= 10; s++) {
        const t = s / 10;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        const isThroatEnd = road.id.includes('bridge-throat') && i === 0 && s <= 3;
        if (!isThroatEnd) {
          const waterHalfW = getRiverHalfWidth(px);
          assert.ok(
            Math.abs(pz - getRiverCenterZ(px)) >= waterHalfW + 2,
            `Road ${road.id} entered river water at (${px.toFixed(1)}, ${pz.toFixed(1)})`
          );
        }
      }
    }
  }
  assert.ok(getRiverBankHalfWidth(0) > getRiverHalfWidth(0));
});

test('Pure shared modules (AnimationCore, CinematicTourPlanner) contain zero Three.js imports', () => {
  for (const filePath of [
    'src/elements/shared/AnimationCore.ts',
    'src/elements/shared/CinematicTourPlanner.ts',
  ]) {
    const content = fs.readFileSync(path.resolve(filePath), 'utf-8');
    assert.equal(
      /from\s+['"]three/.test(content),
      false,
      `Forbidden Three.js import found in ${filePath}`
    );
  }
});

test('Kernel Smart Animation Scheduler excludes static elements, culls offscreen, throttles, respects pause, and releases camera lock on remove', () => {
  let staticUpdates = 0;
  let envReactiveUpdates = 0;
  let cullableUpdates = 0;
  let throttledUpdates = 0;
  let alwaysActiveUpdates = 0;
  let pausedUpdates = 0;
  let lastCullableDt = 0;
  const visibilityEvents: boolean[] = [];
  let inFrustum = true;
  let cameraOwner: string | null = null;
  let releasedIds: string[] = [];

  Core.attachSceneAdapter({
    mountObject: () => {},
    unmountObject: () => {},
    isSphereInFrustum: () => inFrustum,
    cameraBridge: {
      acquire: (id) => {
        cameraOwner = id;
        return true;
      },
      release: (id) => {
        if (cameraOwner === id) cameraOwner = null;
        releasedIds.push(id);
      },
      setPose: () => true,
      getPose: () => null,
      isOwner: (id) => cameraOwner === id,
    },
  });

  // 1. Completely static element (no update at all)
  assert.equal(
    WorldAPI.submit({
      id: 'smart-static-01',
      type: 'house',
      name: 'Static Box',
      region: 'north',
      neighborhood: 'north-castle',
      animation: { hasAnimation: false, ambientMotion: false },
      implementation: (m) => ({
        id: m.id,
        build: () => ({}),
        dispose: () => {},
      }),
    }).ok,
    true
  );

  // 2. Env-reactive-only static element (updates only when nightFactor shifts)
  assert.equal(
    WorldAPI.submit({
      id: 'smart-env-01',
      type: 'house',
      name: 'Env House',
      region: 'north',
      neighborhood: 'north-castle',
      animation: { hasAnimation: false, ambientMotion: false },
      implementation: (m) =>
        createMockElement(m, {
          onUpdate: () => {
            envReactiveUpdates += 1;
          },
        }),
    }).ok,
    true
  );

  // 3. Cull-when-offscreen animated element
  assert.equal(
    WorldAPI.submit({
      id: 'smart-cull-01',
      type: 'tree',
      name: 'Cullable Tree',
      region: 'north',
      neighborhood: 'north-castle',
      animation: { hasAnimation: true, visibilityPolicy: 'cull-when-offscreen', boundingRadius: 5 },
      implementation: (m) => ({
        id: m.id,
        build: () => ({}),
        update: (dt) => {
          cullableUpdates += 1;
          lastCullableDt = dt;
        },
        onVisibilityChange: (visible) => {
          visibilityEvents.push(visible);
        },
        dispose: () => {},
      }),
    }).ok,
    true
  );

  // 4. Throttle-offscreen animated element (interval = 0.25s)
  assert.equal(
    WorldAPI.submit({
      id: 'smart-throttle-01',
      type: 'main-central-bridge',
      name: 'Throttled Element',
      region: 'north',
      neighborhood: 'north-castle',
      animation: {
        hasAnimation: true,
        visibilityPolicy: 'throttle-offscreen',
        offscreenUpdateInterval: 0.25,
      },
      implementation: (m) =>
        createMockElement(m, {
          onUpdate: () => {
            throttledUpdates += 1;
          },
        }),
    }).ok,
    true
  );

  // 5. Always-active element holding camera ownership
  let interactPayload = '';
  assert.equal(
    WorldAPI.submit({
      id: 'smart-always-01',
      type: 'cinematic-camera',
      name: 'Director',
      region: 'north',
      neighborhood: 'north-castle',
      animation: { hasAnimation: true, visibilityPolicy: 'always-active', importance: 'critical' },
      implementation: (m) => {
        let localCtx: Parameters<ElementInstance['build']>[0];
        return {
          id: m.id,
          build: (ctx) => {
            localCtx = ctx;
            return {};
          },
          mount: (ctx) => {
            ctx.camera?.acquire(m.id);
          },
          update: () => {
            alwaysActiveUpdates += 1;
          },
          onInteract: (action) => {
            interactPayload = String(action);
            if (action === 'pause') localCtx.setAnimationActive?.(false);
          },
          dispose: () => {},
        };
      },
    }).ok,
    true
  );

  // 6. Paused animated element
  let isPaused = true;
  assert.equal(
    WorldAPI.submit({
      id: 'smart-paused-01',
      type: 'cafe',
      name: 'Paused Cafe',
      region: 'south',
      neighborhood: 'south-cafes',
      animation: { hasAnimation: true, visibilityPolicy: 'cull-when-offscreen' },
      implementation: (m) => ({
        id: m.id,
        build: () => ({}),
        update: () => {
          pausedUpdates += 1;
        },
        getAnimationState: () => ({ hasAnimation: true, playing: !isPaused }),
        dispose: () => {},
      }),
    }).ok,
    true
  );

  // Tick 1 (in frustum, near camera, nightFactor changed 0 -> 0.5)
  const camNear = Core.placement.getPlacement('smart-cull-01')!.position;
  Core.tick(0.016, 0.016, { isNight: false, nightFactor: 0.5 }, { x: camNear.x, y: 20, z: camNear.z + 20 });
  assert.equal(staticUpdates, 0);
  assert.equal(envReactiveUpdates, 1); // fired because nightFactor changed from 0 -> 0.5
  assert.equal(cullableUpdates, 1);
  assert.equal(throttledUpdates, 1);
  assert.equal(alwaysActiveUpdates, 1);
  assert.equal(pausedUpdates, 0); // paused skipped!

  // Tick 2 (same nightFactor => envReactiveUpdates stays 1; frustum goes false!)
  inFrustum = false;
  for (let i = 0; i < 4; i++) {
    Core.tick(0.05, 0.1 + i * 0.05, { isNight: false, nightFactor: 0.5 }, { x: camNear.x, y: 20, z: camNear.z + 20 });
  }
  assert.equal(envReactiveUpdates, 1); // static env-reactive skipped when lighting steady!
  assert.equal(cullableUpdates, 1); // culled completely when offscreen!
  assert.equal(throttledUpdates, 1); // 4 * 0.05 = 0.20s < 0.25s threshold => skipped!
  assert.equal(alwaysActiveUpdates, 5); // always-active ran every tick even when offscreen!
  assert.deepEqual(visibilityEvents, [true, false]);

  // Tick 3: another 0.06s hits 0.26s >= 0.25s => throttle-offscreen steps once
  Core.tick(0.06, 0.35, { isNight: false, nightFactor: 0.5 }, { x: camNear.x, y: 20, z: camNear.z + 20 });
  assert.equal(throttledUpdates, 2);

  // Re-enter frustum: zero sudden delta spike (lastCullableDt <= 0.1)
  inFrustum = true;
  Core.tick(0.016, 0.4, { isNight: false, nightFactor: 0.5 }, { x: camNear.x, y: 20, z: camNear.z + 20 });
  assert.equal(cullableUpdates, 2);
  assert.ok(lastCullableDt <= 0.02, `Expected small clean delta on resume, got ${lastCullableDt}`);
  assert.deepEqual(visibilityEvents, [true, false, true]);

  // WorldAPI.interact dispatches action and can pause always-active element
  assert.equal(cameraOwner, 'smart-always-01');
  const interactRes = WorldAPI.interact('smart-always-01', 'pause');
  assert.equal(interactRes.ok, true);
  assert.equal(interactPayload, 'pause');

  Core.tick(0.016, 0.45, { isNight: false, nightFactor: 0.5 }, { x: camNear.x, y: 20, z: camNear.z + 20 });
  assert.equal(alwaysActiveUpdates, 7); // stayed paused after setAnimationActive(false)

  const animStats = Core.getAnimationStats();
  assert.ok(animStats.excludedNonAnimatedCount >= 2);
  assert.ok(animStats.pausedSkippedLastTick >= 2);

  // Removing element holding camera lock releases camera ownership cleanly
  assert.equal(WorldAPI.remove('smart-always-01').ok, true);
  assert.equal(cameraOwner, null);
  assert.ok(releasedIds.includes('smart-always-01'));

  // Missing element interact fails cleanly
  assert.equal(WorldAPI.interact('non-existent-id', 'toggle').ok, false);

  for (const id of ['smart-static-01', 'smart-env-01', 'smart-cull-01', 'smart-throttle-01', 'smart-paused-01']) {
    WorldAPI.remove(id);
  }
  Core.detachSceneAdapter();
});

test('Placement allows arbitrary large footprints beyond 12x12 with no maxFootprint limit', () => {
  const slots = Core.geography.getSlotsForNeighborhood('north-castle');
  assert.ok(slots.length > 0);
  assert.equal('maxFootprint' in slots[0], false);

  const largeManifest: ElementManifest = {
    id: 'unit-large-compound-01',
    type: 'house',
    name: 'Grand Civic Compound',
    region: 'north',
    neighborhood: 'north-castle',
    footprint: { width: 28, depth: 24 },
    implementation: (m) => createMockElement(m),
  };

  const res = WorldAPI.submit(largeManifest);
  assert.equal(res.ok, true, res.error?.reason);
  assert.equal(res.data?.accepted, true);
  assert.deepEqual(res.data?.placement?.footprint, { width: 28, depth: 24 });

  assert.equal(WorldAPI.remove(largeManifest.id).ok, true);
});

test('WorldAPI.inspectSpace rejects bridge/river zones, finds valid neighborhood slots, and Core runs headless without scene adapter', () => {
  Core.detachSceneAdapter();

  const centerBridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;
  const bridgeCheck = WorldAPI.inspectSpace({
    neighborhood: 'north-market',
    footprint: { width: 15, depth: 12 },
    coordinates: { x: centerBridge.centerX, z: centerBridge.centerZ },
    limit: 6,
  });
  assert.ok(bridgeCheck.coordinateCheck);
  assert.equal(bridgeCheck.coordinateCheck!.valid, false);
  assert.equal(bridgeCheck.coordinateCheck!.inBridgeZone, 'bridge-center');
  assert.ok(bridgeCheck.validLocations.length > 0);

  const riverZ = getRiverCenterZ(200);
  const riverCheck = WorldAPI.inspectSpace({
    neighborhood: 'north-quiet',
    coordinates: { x: 200, z: riverZ },
  });
  assert.equal(riverCheck.coordinateCheck!.valid, false);
  assert.equal(riverCheck.coordinateCheck!.inRiver, true);

  const validSlot = bridgeCheck.validLocations[0];
  const validCheck = WorldAPI.inspectSpace({
    neighborhood: 'north-market',
    footprint: { width: 15, depth: 12 },
    coordinates: { x: validSlot.position.x, z: validSlot.position.z },
  });
  assert.equal(validCheck.coordinateCheck!.valid, true);
});

test('Core isolates tick() and evaluateGroupAt() strictly to requested Group ID', () => {
  let groupAUpdates = 0;
  let groupBUpdates = 0;
  let ungroupedAlwaysUpdates = 0;
  let evalTimesA: number[] = [];
  let evalTimesB: number[] = [];

  const aManifest: ElementManifest = {
    id: 'grp-iso-a1',
    type: 'house',
    name: 'Group A House 1',
    region: 'north',
    neighborhood: 'north-quiet',
    groupId: 'grp-a',
    groupName: 'Group A',
    animation: { hasAnimation: true, durationSeconds: 3, visibilityPolicy: 'always-active' },
    implementation: (m) => ({
      id: m.id,
      build: () => ({}),
      update: () => {
        groupAUpdates += 1;
      },
      evaluateAt: (t) => {
        evalTimesA.push(t);
      },
      dispose: () => {},
    }),
  };

  const bManifest: ElementManifest = {
    id: 'grp-iso-b1',
    type: 'house',
    name: 'Group B House 1',
    region: 'south',
    neighborhood: 'south-palms',
    groupId: 'grp-b',
    groupName: 'Group B',
    animation: { hasAnimation: true, durationSeconds: 4, visibilityPolicy: 'always-active' },
    implementation: (m) => ({
      id: m.id,
      build: () => ({}),
      update: () => {
        groupBUpdates += 1;
      },
      evaluateAt: (t) => {
        evalTimesB.push(t);
      },
      dispose: () => {},
    }),
  };

  const alwaysManifest: ElementManifest = {
    id: 'grp-iso-other',
    type: 'house',
    name: 'Ungrouped Always Active',
    region: 'north',
    neighborhood: 'north-school',
    animation: { hasAnimation: true, visibilityPolicy: 'always-active' },
    implementation: (m) => ({
      id: m.id,
      build: () => ({}),
      update: () => {
        ungroupedAlwaysUpdates += 1;
      },
      dispose: () => {},
    }),
  };

  assert.equal(WorldAPI.submit(aManifest).ok, true);
  assert.equal(WorldAPI.submit(bManifest).ok, true);
  assert.equal(WorldAPI.submit(alwaysManifest).ok, true);

  // Without group filter, all three tick
  Core.setActiveAnimationGroup(null);
  Core.tick(0.016, 1, { isNight: false, nightFactor: 0 });
  assert.equal(groupAUpdates, 1);
  assert.equal(groupBUpdates, 1);
  assert.equal(ungroupedAlwaysUpdates, 1);

  // With Group ID = 'grp-a' isolated, ONLY Group A ticks
  Core.setActiveAnimationGroup('grp-a');
  Core.tick(0.016, 2, { isNight: false, nightFactor: 0 });
  assert.equal(groupAUpdates, 2);
  assert.equal(groupBUpdates, 1);
  assert.equal(ungroupedAlwaysUpdates, 1);

  // evaluateGroupAt evaluates ONLY Group A
  Core.evaluateGroupAt('grp-a', 1.25, { isNight: false, nightFactor: 0 });
  assert.deepEqual(evalTimesA, [1.25]);
  assert.deepEqual(evalTimesB, []);

  Core.setActiveAnimationGroup(null);
  WorldAPI.remove('grp-iso-a1');
  WorldAPI.remove('grp-iso-b1');
  WorldAPI.remove('grp-iso-other');
});
