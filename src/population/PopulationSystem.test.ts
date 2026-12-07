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

function edgeToEdgeGapMeters(
  a: { position: { x: number; z: number }; footprint: { width: number; depth: number } },
  b: { position: { x: number; z: number }; footprint: { width: number; depth: number } }
): number {
  const dx = Math.abs(a.position.x - b.position.x) - (a.footprint.width + b.footprint.width) / 2;
  const dz = Math.abs(a.position.z - b.position.z) - (a.footprint.depth + b.footprint.depth) / 2;
  return Math.max(dx, dz);
}

test('PopulationSystem, Persistence, and AdminPage maintain strict Three.js/DOM boundaries', () => {
  const popDir = 'src/population';
  for (const file of fs.readdirSync(popDir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const content = fs.readFileSync(path.join(popDir, file), 'utf-8');
    assert.equal(/from\s+['"]three/.test(content), false, `Forbidden Three.js import in ${file}`);
    assert.equal(/\b(window|document)\b/.test(content), false, `Forbidden DOM ref in ${file}`);
  }

  const adminContent = fs.readFileSync(path.resolve('src/ui/AdminPage.tsx'), 'utf-8');
  assert.equal(/from\s+['"]three/.test(adminContent), false, 'AdminPage must not import three');

  const cloudContent = fs.readFileSync(
    path.resolve('src/persistence/ResidentCloudStore.ts'),
    'utf-8'
  );
  assert.equal(
    /from\s+['"]three/.test(cloudContent),
    false,
    'ResidentCloudStore must not import three'
  );
});

test('PopulationSystem clusters an entire group together in South River City with exact 3m edge-to-edge spacing', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  Assist.bootstrapWorld(diskModules);
  PopulationSystem.clearAllGroups();

  const groupId = 'test-cluster-grp';
  const res = PopulationSystem.buildAndDistributeGroup(
    {
      groupId,
      groupName: 'Cluster Alpha',
      region: 'south',
      distributionStrategy: 'cluster',
      houseType: 'house',
      animationDurationSeconds: 3.0,
    },
    ['layla', 'omar', 'sara', 'tariq']
  );

  assert.equal(res.acceptedCount, 4);
  assert.equal(res.rejectedCount, 0);
  assert.equal(res.groups.length, 1);
  assert.equal(res.spilloverSplitCount, 0);

  // All 4 houses must sit in South River City
  const regions = new Set(res.residents.map((r) => r.assignedRegion));
  assert.deepEqual([...regions], ['south']);

  const groupElements = WorldAPI.getGroupElements(groupId);
  assert.equal(groupElements.length, 4);

  // Verify pairwise clearances >= 2.99m and every house sits ~3.0m edge-to-edge next to a neighbor
  for (let i = 0; i < groupElements.length; i++) {
    let minNeighborGap = Infinity;
    for (let j = 0; j < groupElements.length; j++) {
      if (i === j) continue;
      const gap = edgeToEdgeGapMeters(
        {
          position: groupElements[i].placement.position,
          footprint: groupElements[i].placement.footprint,
        },
        {
          position: groupElements[j].placement.position,
          footprint: groupElements[j].placement.footprint,
        }
      );
      assert.ok(gap >= 2.99, `Expected >= 3m clearance, got ${gap.toFixed(3)}m`);
      if (gap < minNeighborGap) minNeighborGap = gap;
    }
    assert.ok(
      minNeighborGap <= 3.05,
      `Expected adjacent neighbor at 3.0m edge gap, got ${minNeighborGap.toFixed(3)}m`
    );

    assert.equal(
      Core.geography.isPointInBridgeExclusionZone(
        groupElements[i].placement.position.x,
        groupElements[i].placement.position.z
      ),
      null
    );
  }

  PopulationSystem.removeGroup(groupId);
});

test('PopulationSystem splits overflow houses across batches with a new unique Group ID', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  Assist.bootstrapWorld(diskModules);
  PopulationSystem.clearAllGroups();

  const groupId = 'test-spillover-base';
  const res = PopulationSystem.buildAndDistributeGroup(
    {
      groupId,
      groupName: 'Spillover Group',
      region: 'south',
      maxHousesPerBatch: 2,
      houseType: 'house',
      animationDurationSeconds: 2.5,
    },
    ['user1', 'user2', 'user3', 'user4', 'user5']
  );

  assert.equal(res.acceptedCount, 5);
  assert.equal(res.rejectedCount, 0);
  assert.equal(res.groups.length, 3, '5 houses at 2/batch must split into 3 unique groups');
  assert.equal(res.spilloverSplitCount, 2);

  const uniqueGroupIds = new Set(res.groups.map((g) => g.groupId));
  assert.equal(uniqueGroupIds.size, 3);
  assert.equal(res.groups[0].groupId, groupId);
  assert.equal(res.groups[1].parentGroupId, groupId);
  assert.equal(res.groups[2].parentGroupId, groupId);

  // Each split group sits in South River City
  for (const g of res.groups) {
    const members = WorldAPI.getGroupElements(g.groupId);
    assert.ok(members.length >= 1 && members.length <= 2);
    assert.ok(members.every((m) => m.region === 'south'));
  }

  for (const g of res.groups) {
    PopulationSystem.removeGroup(g.groupId);
  }
});

test('PopulationSystem strictly forbids duplicate usernames within a batch and across groups', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  Assist.bootstrapWorld(diskModules);
  PopulationSystem.clearAllGroups();

  const res1 = PopulationSystem.buildAndDistributeGroup(
    {
      groupId: 'test-dedup-1',
      groupName: 'Dedup Batch 1',
      region: 'south',
    },
    ['Layla', 'layla', '@LAYLA', 'Omar', 'omar']
  );

  assert.equal(res1.acceptedCount, 2);
  assert.equal(res1.skippedDuplicates.length, 3);
  assert.deepEqual(
    res1.residents.map((r) => r.normalizedUsername).sort(),
    ['layla', 'omar']
  );

  const res2 = PopulationSystem.buildAndDistributeGroup(
    {
      groupId: 'test-dedup-2',
      groupName: 'Dedup Batch 2',
      region: 'south',
    },
    ['@layla', 'OMAR', 'Noor']
  );

  assert.equal(res2.acceptedCount, 1);
  assert.equal(res2.skippedDuplicates.length, 2);
  assert.deepEqual(
    res2.residents.map((r) => r.normalizedUsername),
    ['noor']
  );

  PopulationSystem.removeGroup('test-dedup-1');
  PopulationSystem.removeGroup('test-dedup-2');
});

test('PopulationSystem.hydratePersistedWorld restores saved coordinates, slots, and groups', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  Assist.bootstrapWorld(diskModules);
  PopulationSystem.clearAllGroups();

  const buildRes = PopulationSystem.buildAndDistributeGroup(
    {
      groupId: 'test-hydrate-grp',
      groupName: 'Hydrated Residents',
      region: 'south',
      animationDurationSeconds: 4.0,
    },
    ['khaled', 'mona']
  );
  assert.equal(buildRes.acceptedCount, 2);

  const savedGroups = buildRes.groups.map((g) => ({
    groupId: g.groupId,
    groupName: g.groupName,
    region: g.region,
    houseType: g.houseType,
    animationDurationSeconds: g.animationDurationSeconds,
    ...(g.parentGroupId ? { parentGroupId: g.parentGroupId } : {}),
    splitIndex: g.splitIndex,
    createdAt: g.createdAt,
  }));

  const savedHouses = buildRes.residents.map((r) => ({
    houseId: r.id,
    elementId: r.elementId,
    username: r.username,
    normalizedUsername: r.normalizedUsername,
    displayName: r.displayName,
    groupId: r.groupId,
    groupName: buildRes.group.groupName,
    houseType: r.houseType,
    region: r.assignedRegion!,
    slotId: r.assignedSlotId!,
    positionX: r.position!.x,
    positionY: r.position!.y,
    positionZ: r.position!.z,
    rotationY: r.rotationY ?? 0,
    footprintWidth: r.footprint!.width,
    footprintDepth: r.footprint!.depth,
    color: r.color || '#ddd6ca',
    accentColor: r.accentColor || '#5c3d28',
    size: r.size,
    animationDurationSeconds: 4.0,
    createdAt: r.createdAt,
  }));

  // Simulate full reset / reload
  PopulationSystem.removeGroup('test-hydrate-grp');
  assert.equal(WorldAPI.getGroupElements('test-hydrate-grp').length, 0);

  const hydrated = PopulationSystem.hydratePersistedWorld(savedGroups, savedHouses);
  assert.equal(hydrated.restoredGroups, 1);
  assert.equal(hydrated.restoredHouses, 2);

  const restoredElements = WorldAPI.getGroupElements('test-hydrate-grp');
  assert.equal(restoredElements.length, 2);
  for (const saved of savedHouses) {
    const el = restoredElements.find((e) => e.id === saved.elementId);
    assert.ok(el, `Restored element ${saved.elementId} missing`);
    assert.equal(el!.region, saved.region);
    assert.equal(el!.placement.slotId, saved.slotId);
    assert.ok(Math.abs(el!.placement.position.x - saved.positionX) < 0.01);
    assert.ok(Math.abs(el!.placement.position.z - saved.positionZ) < 0.01);
  }

  PopulationSystem.removeGroup('test-hydrate-grp');
});

test('LowPolyHouseElement and ModernVillaElement rise rigidly from underground without vertical squashing', async () => {
  const { createLowPolyHouseElement } = await import(
    pathToFileURL(path.resolve('src/elements/house/LowPolyHouseElement.js')).href
  );
  const { createModernVillaElement } = await import(
    pathToFileURL(path.resolve('src/elements/house/ModernVillaElement.js')).href
  );

  // 1. Low-Poly House
  const lpInstance = createLowPolyHouseElement({ id: 'test-lp-rise' });
  const lpRoot = lpInstance.build({
    settings: { label: 'Layla', color: '#dcc3a6', accentColor: '#9b948e' },
    animation: { riseOnMount: true, durationSeconds: 2.0 },
  });
  const lpHouseBody = lpRoot.children[0];
  assert.ok(lpHouseBody, 'LowPolyHouse root must hold rigid houseRoot child');

  lpInstance.evaluateAt(0.05, { isNight: false, nightFactor: 0, cameraDistance: 20 });
  assert.equal(lpHouseBody.scale.y, 1, 'LowPolyHouse must NOT squash/fold scale.y during rise');
  assert.ok(lpHouseBody.position.y < -5.0, `Expected underground start, got y=${lpHouseBody.position.y}`);

  lpInstance.evaluateAt(2.0, { isNight: false, nightFactor: 0, cameraDistance: 20 });
  assert.equal(lpHouseBody.scale.y, 1);
  assert.ok(Math.abs(lpHouseBody.position.y) < 0.001);
  lpInstance.dispose();

  // 2. Modern Villa
  const mvInstance = createModernVillaElement({ id: 'test-mv-rise' });
  const mvRoot = mvInstance.build({
    settings: { label: 'Omar', color: '#ffffff', accentColor: '#764523' },
    animation: { riseOnMount: true, durationSeconds: 2.0 },
  });
  const mvWorld = mvRoot.children[0];
  assert.ok(mvWorld, 'ModernVilla root must hold rigid world child');
  const expectedScale = 0.6;

  mvInstance.evaluateAt(0.05, { isNight: false, nightFactor: 0, cameraDistance: 20 });
  assert.ok(
    Math.abs(mvWorld.scale.y - expectedScale) < 0.0001,
    `ModernVilla must keep rigid scale ${expectedScale}, got ${mvWorld.scale.y}`
  );
  assert.ok(mvWorld.position.y < -5.0, `Expected underground start, got y=${mvWorld.position.y}`);

  mvInstance.evaluateAt(2.0, { isNight: false, nightFactor: 0, cameraDistance: 20 });
  assert.ok(Math.abs(mvWorld.scale.y - expectedScale) < 0.0001);
  assert.ok(Math.abs(mvWorld.position.y) < 0.001);
  mvInstance.dispose();
});

test('PopulationSystem respects selected district, excludes 10 film houses from realHouseCount, and builds + syncs 12 houses (>10)', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  Assist.bootstrapWorld(diskModules);
  PopulationSystem.clearAllGroups();

  // Clean start after bootstrapping world + river-city-film-01 must show 0 real houses
  const initialSnap = WorldAPI.getSnapshot();
  assert.equal(
    initialSnap.stats.realHouseCount,
    0,
    `Expected 0 real houses on clean start (10 film houses excluded), got ${initialSnap.stats.realHouseCount}`
  );

  // Build 12 houses (>10) specifically inside east-central-district
  const usernames = Array.from({ length: 12 }, (_, i) => `citizen_${i + 1}`);
  const built = PopulationSystem.buildAndDistributeGroup(
    {
      groupId: 'grp-twelve-east',
      groupName: 'East Twelve',
      region: 'south',
      districtId: 'east-central-district',
      houseType: 'house',
      animationDurationSeconds: 3,
    },
    usernames
  );

  assert.equal(built.acceptedCount, 12);
  assert.equal(built.rejectedCount, 0);
  assert.equal(WorldAPI.getSnapshot().stats.realHouseCount, 12);
  assert.equal(WorldAPI.getSnapshot().stats.realHouseByDistrict['east-central-district'], 12);

  for (const res of built.residents) {
    assert.equal(res.assignedDistrictId, 'east-central-district');
  }

  // Sync moved elements across to south-end-center
  const groupEls = WorldAPI.getGroupElements('grp-twelve-east');
  const relocated = WorldAPI.relocateElements(
    groupEls.map((el, idx) => ({
      elementId: el.id,
      position: {
        x: -70 + (idx % 4) * 38,
        y: 0,
        z: 625 + Math.floor(idx / 4) * 32,
      },
      rotationY: 0.25,
      districtId: 'south-end-center',
    }))
  );
  assert.equal(relocated.ok, true, relocated.error?.reason);
  PopulationSystem.syncMovedElements(relocated.data!.elements);

  const syncedGroup = PopulationSystem.getGroup('grp-twelve-east');
  assert.equal(syncedGroup?.districtId, 'south-end-center');
  assert.equal(WorldAPI.getSnapshot().stats.realHouseByDistrict['south-end-center'], 12);

  PopulationSystem.removeGroup('grp-twelve-east');
  assert.equal(WorldAPI.getSnapshot().stats.realHouseCount, 0);
});

