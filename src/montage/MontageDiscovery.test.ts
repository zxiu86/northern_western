import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  classifyMontageFileRole,
  extractHtmlTitle,
  processMontageDirectorySnapshot,
} from './MontageDiscovery';
import { buildInstrumentedMontageHtml, createMontageClockBridgeScript } from './MontageClockBridge';

test('MontageDiscovery classifies roles and extracts HTML title cleanly', () => {
  assert.equal(classifyMontageFileRole('index.html'), 'html');
  assert.equal(classifyMontageFileRole('overlay.HTM'), 'html');
  assert.equal(classifyMontageFileRole('style.css'), 'css');
  assert.equal(classifyMontageFileRole('main.mjs'), 'js');
  assert.equal(classifyMontageFileRole('logo.png'), 'asset');

  assert.equal(
    extractHtmlTitle('<html><head><title>  Financial HUD  </title></head></html>'),
    'Financial HUD'
  );
  assert.equal(extractHtmlTitle('<html><body>No title</body></html>'), undefined);
});

test('MontageDiscovery auto-discovers folders and standalone HTML files, pairs related assets, and detects add/edit/delete', () => {
  const baseEntries = [
    { relativePath: 'financial-story-hud/index.html', size: 1200, mtimeMs: 1000, htmlTitle: 'Financial Story HUD' },
    { relativePath: 'financial-story-hud/style.css', size: 800, mtimeMs: 1000 },
    { relativePath: 'financial-story-hud/script.js', size: 600, mtimeMs: 1000 },
    { relativePath: 'financial-story-hud/images/badge.svg', size: 220, mtimeMs: 1000 },
    { relativePath: 'breaking-banner.html', size: 500, mtimeMs: 1000 },
    { relativePath: 'breaking-banner.css', size: 300, mtimeMs: 1000 },
    { relativePath: 'unrelated-notes.txt', size: 42, mtimeMs: 1000 },
    { relativePath: '.DS_Store', size: 12, mtimeMs: 1000 },
  ];

  const cat1 = processMontageDirectorySnapshot(baseEntries);
  assert.equal(cat1.montages.length, 2);

  const banner = cat1.montages.find((m) => m.id === 'breaking-banner')!;
  assert.equal(banner.kind, 'single-file');
  assert.equal(banner.name, 'Breaking Banner');
  assert.equal(banner.hasCss, true);
  assert.equal(banner.hasJs, false);
  assert.equal(banner.files.length, 2);

  const hud = cat1.montages.find((m) => m.id === 'financial-story-hud')!;
  assert.equal(hud.kind, 'folder');
  assert.equal(hud.name, 'Financial Story HUD');
  assert.equal(hud.hasCss, true);
  assert.equal(hud.hasJs, true);
  assert.equal(hud.files.length, 4);

  // Editing CSS updates signature
  const editedEntries = baseEntries.map((e) =>
    e.relativePath === 'financial-story-hud/style.css' ? { ...e, mtimeMs: 2000, size: 850 } : e
  );
  const cat2 = processMontageDirectorySnapshot(editedEntries);
  assert.notEqual(cat2.signature, cat1.signature);
  assert.notEqual(
    cat2.montages.find((m) => m.id === 'financial-story-hud')!.signature,
    hud.signature
  );

  // Deleting a montage removes it cleanly from catalog
  const deletedEntries = editedEntries.filter((e) => !e.relativePath.startsWith('breaking-banner'));
  const cat3 = processMontageDirectorySnapshot(deletedEntries);
  assert.equal(cat3.montages.length, 1);
  assert.equal(cat3.montages[0].id, 'financial-story-hud');
});

test('MontageClockBridge instruments vanilla HTML cleanly and locks rAF/performance.now to exact timeline t', () => {
  const sampleHtml = "<!DOCTYPE html><html><head><title>Demo</title></head><body><script>const p = '$' + 100 + \"$'$&$$\";</script></body></html>";
  const instrumented = buildInstrumentedMontageHtml(sampleHtml);
  assert.ok(instrumented.includes('data-montage-bridge="true"'));
  assert.ok(instrumented.includes("const p = '$' + 100 + \"$'$&$$\";"));
  assert.ok(instrumented.indexOf('data-montage-bridge="true"') < instrumented.indexOf('<title>Demo</title>'));

  // Extract inline bridge JS and run deterministically inside isolated VM sandbox
  const rawScript = createMontageClockBridgeScript()
    .replace(/^<script[^>]*>/, '')
    .replace(/<\/script>$/, '');

  const rootStyleMap: Record<string, string> = {};
  const fakeWindow: Record<string, unknown> = {
    performance: { now: () => 9999 },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    addEventListener: () => {},
    Date,
  };
  fakeWindow.window = fakeWindow;

  const sandbox = {
    window: fakeWindow,
    performance: fakeWindow.performance,
    Date,
    document: {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => {
            rootStyleMap[k] = v;
          },
        },
      },
      getAnimations: () => [
        { playState: 'running', currentTime: 0, pauseCalled: false, pause() { this.playState = 'paused'; } },
      ],
      addEventListener: () => {},
    },
    Number,
    Math,
    Array,
    Object,
  };

  vm.runInNewContext(rawScript, sandbox);

  let observedTimeMs = -1;
  let rafSteps = 0;
  const rafFn = (ts: number) => {
    observedTimeMs = ts;
    rafSteps += 1;
    (fakeWindow.requestAnimationFrame as (cb: (t: number) => void) => number)(rafFn);
  };
  (fakeWindow.requestAnimationFrame as (cb: (t: number) => void) => number)(rafFn);

  const sync = fakeWindow.__montageSync as (t: number, d: number, p: boolean) => void;
  sync(1.25, 10, true);
  assert.equal(Math.round(observedTimeMs), 1250);
  assert.equal(rootStyleMap['--montage-time'], '1.2500');
  assert.equal(rootStyleMap['--montage-duration'], '10.0000');
  assert.equal(rootStyleMap['--montage-progress'], '0.12500');

  sync(7.5, 10, false);
  assert.equal(Math.round(observedTimeMs), 7500);
  assert.ok(rafSteps >= 2);
});

test('src/montage layer contains zero Three.js imports', () => {
  const dir = path.resolve('src/montage');
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
    if (file.endsWith('.test.ts')) continue;
    const content = fs.readFileSync(path.join(dir, file), 'utf-8');
    assert.equal(
      /from\s+['"]three/.test(content),
      false,
      `Forbidden Three.js import found in src/montage/${file}`
    );
  }
});
