import test from 'node:test';
import assert from 'node:assert/strict';
import '../kernel/Core';
import { WorldAPI } from '../api/WorldAPI';
import { Assist } from './Assist';

test('Assist bootstraps world elements and follower houses without duplicates', () => {
  const receipts = Assist.bootstrapWorld();
  assert.ok(receipts.length >= 20);
  assert.equal(
    receipts.every((r) => r.accepted && r.stageReached === 'ACTIVE'),
    true
  );

  const countAfterBootstrap = WorldAPI.listElements().length;
  assert.ok(countAfterBootstrap >= 20);

  // Re-syncing followers must not create duplicate houses
  const resync = Assist.syncFollowers();
  assert.equal(resync.length, 0);
  assert.equal(WorldAPI.listElements().length, countAfterBootstrap);
});

test('Assist submits new element including LanternPavilion and handles bridge rejection', () => {
  const countBefore = WorldAPI.listElements().length;

  const customReceipt = Assist.submitElement({
    id: 'assist-test-pavilion-99',
    type: 'lantern-pavilion',
    name: 'Test Pavilion',
    region: 'north',
    neighborhood: 'north-castle',
  });
  assert.equal(customReceipt.accepted, true);
  assert.equal(WorldAPI.listElements().length, countBefore + 1);

  const bridgeReject = Assist.testBridgePlacementRejection();
  assert.equal(bridgeReject.accepted, false);
  assert.equal(bridgeReject.stageReached, 'REJECT');
  assert.match(bridgeReject.error?.reason ?? '', /Protected infrastructure violation/i);

  // Clean up test element
  const rem = WorldAPI.remove('assist-test-pavilion-99');
  assert.equal(rem.ok, true);
  assert.equal(WorldAPI.listElements().length, countBefore);
});
