import test from 'node:test';
import assert from 'node:assert/strict';
import { ElementInstance, ElementManifest } from '../api/APIContract';
import { WorldAPI } from '../api/WorldAPI';
import { Core } from './Core';

function createMockElement(
  manifest: ElementManifest,
  options?: { throwOnBuild?: boolean; onDispose?: () => void }
): ElementInstance {
  return {
    id: manifest.id,
    build() {
      if (options?.throwOnBuild) {
        throw new Error('Simulated plugin build failure');
      }
      return { mockRenderableFor: manifest.id };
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
  assert.equal(dupRes.data?.stageReached, 'REJECT');

  // Removal triggers CLEANUP and frees slot
  const removeRes = WorldAPI.remove(manifest.id);
  assert.equal(removeRes.ok, true);
  assert.equal(disposed, true);
  assert.equal(Core.registry.has(manifest.id), false);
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

  const bridgeCoordsAttempt = WorldAPI.submit({
    id: 'unit-bridge-reject-02',
    type: 'house',
    name: 'Illegal Bridge Coords House',
    region: 'south',
    neighborhood: 'south-palms',
    requestedCoordinates: { x: -46, z: 2 }, // inside bridge-west
    implementation: (m) => createMockElement(m),
  });

  assert.equal(bridgeCoordsAttempt.ok, false);
  assert.match(bridgeCoordsAttempt.error?.reason ?? '', /bridge exclusion violation/i);
});

test('Core rejects North/South region-neighborhood mismatch', () => {
  const mismatch = WorldAPI.submit({
    id: 'unit-mismatch-01',
    type: 'house',
    name: 'Mismatched House',
    region: 'north',
    neighborhood: 'south-port',
    implementation: (m) => createMockElement(m),
  });

  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.error?.stage, 'Validation');
  assert.match(mismatch.error?.reason ?? '', /does not belong to region/i);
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
  assert.equal(broken.error?.stage, 'Element initialization');
  assert.equal(disposedOnRollback, true);
  assert.equal(Core.registry.count(), beforeCount);
  assert.equal(Core.placement.getPlacement('unit-broken-01'), undefined);
});
