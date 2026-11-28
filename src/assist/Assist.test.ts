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
  const receipts = Assist.bootstrapWorld(diskModules);

  assert.ok(receipts.length >= 21);
  assert.equal(
    receipts.every((r) => r.accepted && r.stageReached === 'ACTIVE'),
    true
  );

  // Both TS and JS plugins are in the discovered catalog
  const catalog = Assist.getCatalog();
  assert.ok(catalog.some((c) => c.type === 'cafe' && c.language === 'ts'));
  assert.ok(catalog.some((c) => c.type === 'courtyard-fountain' && c.language === 'js'));
  assert.ok(catalog.some((c) => c.type === 'lantern-pavilion' && c.language === 'ts'));

  const countAfterBootstrap = WorldAPI.listElements().length;
  assert.ok(countAfterBootstrap >= 21);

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
    id: 'assist-test-pavilion-99',
    type: 'lantern-pavilion',
    name: 'Test Pavilion',
    region: 'north',
    neighborhood: 'north-castle',
  });
  assert.equal(customReceipt.accepted, true);
  assert.equal(Assist.getElementState('assist-test-pavilion-99'), 'ACTIVE');
  assert.equal(WorldAPI.listElements().length, countBefore + 1);

  // Disable via Assist
  assert.equal(Assist.disableElement('assist-test-pavilion-99'), true);
  assert.equal(Assist.getElementState('assist-test-pavilion-99'), 'DISABLED');

  // Enable via Assist
  assert.equal(Assist.enableElement('assist-test-pavilion-99'), true);
  assert.equal(Assist.getElementState('assist-test-pavilion-99'), 'ACTIVE');

  // Replace via Assist
  const replaced = Assist.replaceElement('assist-test-pavilion-99', {
    type: 'shop',
    name: 'Replaced Market Stall',
    region: 'north',
    neighborhood: 'north-castle',
  });
  assert.equal(replaced.accepted, true);
  assert.equal(WorldAPI.getElementStatus('assist-test-pavilion-99').data?.name, 'Replaced Market Stall');

  // Bridge rejection
  const bridgeReject = Assist.testBridgePlacementRejection();
  assert.equal(bridgeReject.accepted, false);
  assert.equal(bridgeReject.stageReached, 'REJECTED');
  assert.match(bridgeReject.error?.reason ?? '', /Protected infrastructure violation/i);

  // Remove via Assist
  assert.equal(Assist.removeElement('assist-test-pavilion-99'), true);
  assert.equal(Assist.getElementState('assist-test-pavilion-99'), undefined);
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
