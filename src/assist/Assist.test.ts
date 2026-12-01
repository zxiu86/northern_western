import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import '../kernel/Core';
import { WorldAPI } from '../api/WorldAPI';
import { Assist } from './Assist';
import { processDiscoveredModules } from './ElementDiscovery';
import { ElementResourceTracker, markSharedResource } from '../elements/shared/materialUtils';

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

test('Assist auto-discovers all TS and JS elements from src/elements/ and bootstraps without duplicates', async () => {
  const diskModules = await loadDiskElementsForNodeTest();
  const discovery = processDiscoveredModules(diskModules);
  const receipts = Assist.bootstrapWorld(diskModules);

  assert.ok(receipts.length >= 21);
  assert.equal(
    receipts.every((r) => r.accepted && r.stageReached === 'ACTIVE'),
    true
  );

  // Disabled military vehicle subfolders remain on disk with code intact but never spawn
  const disabledTypes = ['destroyed-humvee', 'm1070-hets', 'm1a2-abrams', 'm777-howitzer', 'stryker-dragoon'];
  for (const disabledType of disabledTypes) {
    assert.ok(
      discovery.modules.some((m) => m.type === disabledType && m.status === 'DISABLED'),
      `Expected ${disabledType} module to be discovered with status DISABLED`
    );
  }

  // Active TS plugins are in the discovered catalog; experimental & disabled plugins are absent
  const catalog = Assist.getCatalog();
  assert.ok(catalog.some((c) => c.type === 'cafe' && c.language === 'ts'));
  assert.ok(catalog.some((c) => c.type === 'house' && c.language === 'ts'));
  assert.equal(catalog.some((c) => c.type === 'lantern-fountain'), false);
  assert.equal(catalog.some((c) => c.type === 'courtyard-fountain'), false);
  assert.equal(catalog.some((c) => c.type === 'lantern-pavilion'), false);
  for (const disabledType of disabledTypes) {
    assert.equal(catalog.some((c) => c.type === disabledType), false);
  }

  const activeElements = WorldAPI.listElements();
  const countAfterBootstrap = activeElements.length;
  assert.ok(countAfterBootstrap >= 21);
  assert.equal(
    activeElements.some((e) => disabledTypes.includes(e.type) || e.type === 'courtyard-fountain' || e.type === 'lantern-pavilion'),
    false
  );

  // Re-syncing followers must not create duplicate houses
  const resync = Assist.syncFollowers();
  assert.equal(resync.length, 0);
  assert.equal(WorldAPI.listElements().length, countAfterBootstrap);
});

test('ElementDiscovery supports minimal JS/TS direct-build modules, isolates invalid modules, and detects duplicate IDs/types', () => {
  const fakeGeo = new THREE.BoxGeometry(1, 1, 1);
  const fakeMat = new THREE.MeshStandardMaterial({ color: '#ffffff' });

  const discovery = processDiscoveredModules({
    '../elements/custom/SimpleJsBanner.js': {
      default: {
        id: 'simple-js-banner-01',
        type: 'js-banner',
        name: 'Simple JS Banner',
        region: 'south',
        neighborhood: 'south-artists',
        build() {
          const g = new THREE.Group();
          g.add(new THREE.Mesh(fakeGeo, fakeMat));
          return g;
        },
      },
    },
    '../elements/custom/SimpleTsClock.ts': {
      default: {
        id: 'simple-ts-clock-01',
        type: 'ts-clock',
        name: 'Simple TS Clock',
        region: 'north',
        neighborhood: 'north-school',
        build() {
          return new THREE.Group();
        },
      },
    },
    '../elements/broken/InvalidElement.js': {
      default: {
        id: 'broken-mod-01',
        // missing build() and create()
      },
    },
    '../elements/duplicate/DupType.ts': {
      default: {
        id: 'dup-banner-02',
        type: 'js-banner', // collides with SimpleJsBanner.js
        name: 'Duplicate Type',
        region: 'north',
        neighborhood: 'north-castle',
        build() {
          return new THREE.Group();
        },
      },
    },
    '../elements/duplicate/DupSeedId.ts': {
      default: {
        type: 'unique-type-for-dup-id',
        instances: [
          {
            id: 'simple-ts-clock-01', // collides with SimpleTsClock.ts
            name: 'Colliding Instance',
            region: 'north',
            neighborhood: 'north-quiet',
          },
        ],
        build() {
          return new THREE.Group();
        },
      },
    },
  });

  // Valid JS and TS modules discovered cleanly
  assert.ok(discovery.catalog['js-banner']);
  assert.equal(discovery.catalog['js-banner'].language, 'js');
  assert.ok(discovery.catalog['ts-clock']);
  assert.equal(discovery.catalog['ts-clock'].language, 'ts');

  // Invalid and duplicate modules isolated as Contract errors without crashing discovery
  assert.equal(discovery.issues.length, 3);
  assert.ok(discovery.issues.every((i) => i.category === 'Contract error'));
  assert.ok(discovery.issues.some((i) => i.filename === 'InvalidElement.js'));
  assert.ok(discovery.issues.some((i) => /Duplicate element type/i.test(i.reason)));
  assert.ok(discovery.issues.some((i) => /Duplicate element ID/i.test(i.reason)));

  fakeGeo.dispose();
  fakeMat.dispose();
});

test('Assist manages submit, disable, enable, replace, remove, and bridge rejection through WorldAPI', () => {
  const countBefore = WorldAPI.listElements().length;

  const customReceipt = Assist.submitElement({
    id: 'assist-test-cafe-99',
    type: 'cafe',
    name: 'Test Terrace Cafe',
    region: 'north',
    neighborhood: 'north-castle',
  });
  assert.equal(customReceipt.accepted, true);
  assert.equal(Assist.getElementState('assist-test-cafe-99'), 'ACTIVE');
  assert.equal(WorldAPI.listElements().length, countBefore + 1);

  // Disable via Assist
  assert.equal(Assist.disableElement('assist-test-cafe-99'), true);
  assert.equal(Assist.getElementState('assist-test-cafe-99'), 'DISABLED');

  // Enable via Assist
  assert.equal(Assist.enableElement('assist-test-cafe-99'), true);
  assert.equal(Assist.getElementState('assist-test-cafe-99'), 'ACTIVE');

  // Replace via Assist
  const replaced = Assist.replaceElement('assist-test-cafe-99', {
    type: 'shop',
    name: 'Replaced Market Stall',
    region: 'north',
    neighborhood: 'north-castle',
  });
  assert.equal(replaced.accepted, true);
  assert.equal(WorldAPI.getElementStatus('assist-test-cafe-99').data?.name, 'Replaced Market Stall');

  // Bridge rejection
  const bridgeReject = Assist.testBridgePlacementRejection();
  assert.equal(bridgeReject.accepted, false);
  assert.equal(bridgeReject.stageReached, 'REJECTED');
  assert.match(bridgeReject.error?.reason ?? '', /Protected infrastructure violation/i);

  // Remove via Assist
  assert.equal(Assist.removeElement('assist-test-cafe-99'), true);
  assert.equal(Assist.getElementState('assist-test-cafe-99'), undefined);
  assert.equal(WorldAPI.listElements().length, countBefore);
});

test('ElementResourceTracker skips shared resources and runs timer/cleanup callbacks on disposeAll()', () => {
  const tracker = new ElementResourceTracker();
  const sharedGeo = markSharedResource(new THREE.BoxGeometry(1, 1, 1));
  const ownedGeo = new THREE.BoxGeometry(1, 1, 1);

  let sharedDisposeCalled = false;
  let ownedDisposeCalled = false;
  let customCleanupCalled = false;

  sharedGeo.dispose = () => {
    sharedDisposeCalled = true;
  };
  ownedGeo.dispose = () => {
    ownedDisposeCalled = true;
  };

  tracker.trackGeo(sharedGeo);
  tracker.trackGeo(ownedGeo);
  tracker.trackCleanup(() => {
    customCleanupCalled = true;
  });

  tracker.disposeAll();

  assert.equal(tracker.isDisposed(), true);
  assert.equal(sharedDisposeCalled, false);
  assert.equal(ownedDisposeCalled, true);
  assert.equal(customCleanupCalled, true);
});

test('All 3 bridges and 6 bridge military checkpoints are independently discovered, grounded, and removable', () => {
  const elements = WorldAPI.listElements();

  // 1. All 3 bridges exist as independent managed elements
  const bridges = elements.filter((e) => e.id.startsWith('bridge-'));
  assert.equal(bridges.length, 3);
  assert.ok(bridges.some((b) => b.type === 'main-central-bridge' && b.placement.slotId === 'bridge-center'));
  assert.ok(bridges.some((b) => b.type === 'west-secondary-bridge' && b.placement.slotId === 'bridge-west'));
  assert.ok(bridges.some((b) => b.type === 'east-secondary-bridge' && b.placement.slotId === 'bridge-east'));

  // 2. All 6 bridge approaches have grounded post, armored vehicle, and 2 non-overlapping soldiers
  const posts = elements.filter((e) => e.type === 'checkpoint-post');
  const vehicles = elements.filter((e) => e.type === 'armored-vehicle');
  const soldiers = elements.filter((e) => e.type === 'guard-soldier');
  assert.equal(posts.length, 6);
  assert.equal(vehicles.length, 6);
  assert.equal(soldiers.length, 12);

  const cpElements = [...posts, ...vehicles, ...soldiers];
  for (let i = 0; i < cpElements.length; i++) {
    for (let j = i + 1; j < cpElements.length; j++) {
      const a = cpElements[i].placement.position;
      const b = cpElements[j].placement.position;
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(dist >= 2.2, `Checkpoint elements ${cpElements[i].id} and ${cpElements[j].id} overlap (${dist.toFixed(2)}m)`);
    }
  }

  // 3. Removing one bridge independently leaves Core and the other 2 bridges active
  assert.equal(Assist.removeElement('bridge-west-secondary'), true);
  assert.equal(WorldAPI.getElementStatus('bridge-west-secondary').ok, false);
  assert.equal(WorldAPI.getElementStatus('bridge-main-central').ok, true);
  assert.equal(WorldAPI.getElementStatus('bridge-east-secondary').ok, true);

  // 4. Re-submitting the removed bridge restores it cleanly to bridge-west
  const restored = Assist.submitElement({
    id: 'bridge-west-secondary',
    type: 'west-secondary-bridge',
    name: 'West Harbor Steel-Arch Bridge',
    region: 'south',
    neighborhood: 'south-port',
    role: 'bridge',
    infrastructureSlot: 'bridge-west',
  });
  assert.equal(restored.accepted, true);
  assert.equal(restored.placement?.slotId, 'bridge-west');
});
