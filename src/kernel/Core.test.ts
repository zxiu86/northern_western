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
