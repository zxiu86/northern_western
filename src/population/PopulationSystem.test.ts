import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WorldAPI } from '../api/WorldAPI';
import { Assist } from '../assist/Assist';
import { Core } from '../kernel/Core';
import { PopulationSystem } from './PopulationSystem';

async function loadDiskElementsForNodeTest(): Promise<Record<string, unknown>> {
  const elementsRoot = path.resolve('src/elements');
  const modules: Record<string, unknown> = {};

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'shared') continue;
        walk(full);
      } else if (
        (entry.name.endsWith('.ts') || entry.name.endsWith('.js')) &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.d.ts')
      ) {
        const relKey = '../elements/' + path.relative(elementsRoot, full).replace(/\\/g, '/');
        modules[relKey] = full;
      }
    }
  }

  walk(elementsRoot);

  const loaded: Record<string, unknown> = {};
  for (const [key, fullPath] of Object.entries(modules)) {
    loaded[key] = await import(pathToFileURL(fullPath as string).href);
  }
  return loaded;
}

test('PopulationSystem and AdminPage contain zero Three.js imports and PopulationSystem has zero DOM refs', () => {
  const popDir = 'src/population';
  for (const file of fs.readdirSync(popDir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const content = fs.readFileSync(path.join(popDir, file), 'utf-8');
    assert.equal(/from\s+['"]three/.test(content), false, `Forbidden Three.js import in ${file}`);
    assert.equal(/\b(window|document)\b/.test(content), false, `Forbidden DOM ref in ${file}`);
  }

  const adminContent = fs.readFileSync(path.resolve('src/ui/AdminPage.tsx'), 'utf-8');
  assert.equal(/from\s+['"]three/.test(adminContent), false, 'AdminPage must not import three');
});

test('PopulationSystem creates groups, distributes houses via Core spatial inspection, assigns usernames, and removes cleanly', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  Assist.bootstrapWorld(diskModules);

  const groupId = 'test-pop-grp-alpha';
  const beforeSlotsNorth = WorldAPI.inspectSpace({
    neighborhood: 'north-quiet',
    footprint: { width: 15.4, depth: 11.8 },
  }).availableSlots;

  const res = PopulationSystem.buildAndDistributeGroup(
    {
      groupId,
      groupName: 'Alpha Neighborhood',
      region: 'north',
      neighborhoods: ['north-quiet', 'north-school'],
      distributionStrategy: 'balanced',
      houseType: 'house',
      animationDurationSeconds: 3.5,
    },
    ['layla', 'omar', 'sara']
  );

  assert.equal(res.acceptedCount, 3);
  assert.equal(res.rejectedCount, 0);
  assert.equal(res.group.groupId, groupId);
  assert.equal(res.residents.length, 3);

  for (const r of res.residents) {
    assert.equal(r.status, 'ACTIVE');
    assert.equal(r.groupId, groupId);
    assert.ok(r.assignedSlotId);
    assert.equal(r.assignedRegion, 'north');
    assert.ok(r.assignedNeighborhood === 'north-quiet' || r.assignedNeighborhood === 'north-school');
  }

  // Verify Core group aggregation matches
  const groups = WorldAPI.listGroups();
  const coreGroup = groups.find((g) => g.groupId === groupId);
  assert.ok(coreGroup, 'Core.listGroups must expose created group');
  assert.equal(coreGroup!.activeCount, 3);
  assert.equal(coreGroup!.durationSeconds, 3.5);

  const groupElements = WorldAPI.getGroupElements(groupId);
  assert.equal(groupElements.length, 3);
  const usernames = groupElements.map((e) => e.metadata.username).sort();
  assert.deepEqual(usernames, ['layla', 'omar', 'sara']);

  // Verify Core placement is strictly respected (none on bridges)
  for (const el of groupElements) {
    assert.equal(
      Core.geography.isPointInBridgeExclusionZone(el.placement.position.x, el.placement.position.z),
      null
    );
  }

  // Cleanup restores slots cleanly
  const removed = PopulationSystem.removeGroup(groupId);
  assert.equal(removed.removedCount, 3);
  assert.equal(WorldAPI.getGroupElements(groupId).length, 0);
  assert.equal(PopulationSystem.getGroup(groupId), undefined);

  const afterSlotsNorth = WorldAPI.inspectSpace({
    neighborhood: 'north-quiet',
    footprint: { width: 15.4, depth: 11.8 },
  }).availableSlots;
  assert.equal(afterSlotsNorth, beforeSlotsNorth);
});
