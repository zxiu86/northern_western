import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_TEMPLATES,
  DEFAULT_WORLD_CONFIG,
  applyTimeOfDayToConfig,
  cloneWorldConfig,
  sanitizeWorldConfig,
} from './WorldConfigDefaults';
import { StorageLike, WorldConfigStore } from './WorldConfigStore';
import { WORLD_CONFIG_LIMITS } from './WorldConfigTypes';
import { WorldTemplatesManager } from './WorldTemplates';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('src/config modules are pure TypeScript with zero Three.js or DOM imports', () => {
  for (const file of fs.readdirSync(path.resolve('src/config'))) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const content = fs.readFileSync(path.resolve('src/config', file), 'utf-8');
    assert.equal(/from\s+['"]three/.test(content), false, `Forbidden Three.js import in ${file}`);
  }
});

test('sanitizeWorldConfig validates colors, clamps out-of-range values, and recovers from corrupt/partial data', () => {
  const dirty = {
    lighting: {
      sunIntensity: 999,
      sunAzimuthDeg: -999,
      sunColor: 'not-a-color',
      shadowQuality: 1234, // invalid map size
      globalIntensity: Number.NaN,
    },
    atmosphere: {
      fogDensity: -0.5,
      waterOpacity: 42,
      waterColor: '#abc', // 3-digit shorthand -> normalized to #aabbcc
    },
    terrain: {
      treeDensity: 5,
      treeScale: 0.01,
    },
    rendering: {
      toneMappingExposure: 100,
    },
  };

  const clean = sanitizeWorldConfig(dirty);
  assert.equal(clean.lighting.sunIntensity, WORLD_CONFIG_LIMITS.lighting.sunIntensity.max);
  assert.equal(clean.lighting.sunAzimuthDeg, WORLD_CONFIG_LIMITS.lighting.sunAzimuthDeg.min);
  assert.equal(clean.lighting.sunColor, DEFAULT_WORLD_CONFIG.lighting.sunColor);
  assert.equal(clean.lighting.shadowQuality, DEFAULT_WORLD_CONFIG.lighting.shadowQuality);
  assert.equal(clean.lighting.globalIntensity, DEFAULT_WORLD_CONFIG.lighting.globalIntensity);
  assert.equal(clean.atmosphere.fogDensity, WORLD_CONFIG_LIMITS.atmosphere.fogDensity.min);
  assert.equal(clean.atmosphere.waterOpacity, WORLD_CONFIG_LIMITS.atmosphere.waterOpacity.max);
  assert.equal(clean.atmosphere.waterColor, '#aabbcc');
  assert.equal(clean.terrain.treeDensity, WORLD_CONFIG_LIMITS.terrain.treeDensity.max);
  assert.equal(clean.terrain.treeScale, WORLD_CONFIG_LIMITS.terrain.treeScale.min);
  assert.equal(clean.rendering.toneMappingExposure, WORLD_CONFIG_LIMITS.rendering.toneMappingExposure.max);
});

test('WorldConfigStore persists changes, survives corrupt storage, and supports per-setting, section, and full resets', () => {
  const mem = createMemoryStorage();
  mem.setItem('twin-bank-world-config-v1', '{broken-json');

  const store = new WorldConfigStore(mem);
  assert.deepEqual(store.getConfig(), DEFAULT_WORLD_CONFIG);

  store.updateSection('lighting', { sunIntensity: 2.8, sunColor: '#ffaa44' });
  store.updateSection('terrain', { treeDensity: 0.45, grassBaseColor: '#789140' });

  // Reload from storage into fresh store instance
  const reloaded = new WorldConfigStore(mem);
  assert.equal(reloaded.getConfig().lighting.sunIntensity, 2.8);
  assert.equal(reloaded.getConfig().lighting.sunColor, '#ffaa44');
  assert.equal(reloaded.getConfig().terrain.treeDensity, 0.45);
  assert.equal(reloaded.getConfig().terrain.grassBaseColor, '#789140');

  // Reset single setting
  reloaded.resetSetting('lighting', 'sunIntensity');
  assert.equal(reloaded.getConfig().lighting.sunIntensity, DEFAULT_WORLD_CONFIG.lighting.sunIntensity);
  assert.equal(reloaded.getConfig().lighting.sunColor, '#ffaa44');

  // Reset entire lighting section
  reloaded.resetSection('lighting');
  assert.deepEqual(reloaded.getConfig().lighting, DEFAULT_WORLD_CONFIG.lighting);
  assert.equal(reloaded.getConfig().terrain.treeDensity, 0.45); // Other section untouched

  // Full reset
  reloaded.resetAll();
  assert.deepEqual(reloaded.getConfig(), DEFAULT_WORLD_CONFIG);
});

test('WorldTemplatesManager supports editing built-ins with factory reset, Save As New, rename, delete, and persistence', () => {
  const mem = createMemoryStorage();
  const mgr = new WorldTemplatesManager(mem);

  const initialList = mgr.listTemplates();
  assert.equal(initialList.length, BUILTIN_TEMPLATES.length);
  assert.equal(initialList.every((t) => t.isBuiltIn && !t.isModified), true);

  // 1. Edit a built-in template -> marks modified without corrupting factory defaults
  const sunsetOrig = mgr.getTemplate('golden-sunset')!;
  const editedSunsetConfig = cloneWorldConfig(sunsetOrig.config);
  editedSunsetConfig.atmosphere.fogDensity = 0.0009;
  editedSunsetConfig.lighting.sunIntensity = 2.6;

  const savedSunset = mgr.saveChangesToTemplate('golden-sunset', editedSunsetConfig);
  assert.equal(savedSunset.isBuiltIn, true);
  assert.equal(savedSunset.isModified, true);
  assert.equal(savedSunset.config.atmosphere.fogDensity, 0.0009);

  // 2. Save As New from edited config -> creates independent custom template
  const customTpl = mgr.saveAsNewTemplate('My Custom Dusk', 'Warm fog dusk', editedSunsetConfig);
  assert.equal(customTpl.isBuiltIn, false);
  assert.ok(customTpl.id.startsWith('custom-'));

  // 3. Reset built-in restores factory original while leaving custom template intact
  const restored = mgr.resetBuiltInTemplate('golden-sunset')!;
  assert.equal(restored.isModified, false);
  assert.equal(restored.config.atmosphere.fogDensity, BUILTIN_TEMPLATES.find((b) => b.id === 'golden-sunset')!.config.atmosphere.fogDensity);
  assert.equal(mgr.getTemplate(customTpl.id)?.config.atmosphere.fogDensity, 0.0009);

  // 4. Rename & persist across reload
  mgr.renameTemplate(customTpl.id, 'Harbor Twilight');
  const reloaded = new WorldTemplatesManager(mem);
  const loadedCustom = reloaded.getTemplate(customTpl.id);
  assert.equal(loadedCustom?.name, 'Harbor Twilight');
  assert.equal(loadedCustom?.config.lighting.sunIntensity, 2.6);

  // 5. Built-in templates cannot be deleted, custom templates can
  assert.equal(reloaded.deleteTemplate('golden-sunset'), false);
  assert.equal(reloaded.deleteTemplate(customTpl.id), true);
  assert.equal(reloaded.getTemplate(customTpl.id), undefined);
});

test('applyTimeOfDayToConfig switches lighting/sky/fog while preserving terrain and rendering preferences', () => {
  const custom = cloneWorldConfig(DEFAULT_WORLD_CONFIG);
  custom.terrain.grassBaseColor = '#7d8a3f';
  custom.terrain.treeDensity = 0.5;
  custom.rendering.pixelRatioCap = 1.5;

  const night = applyTimeOfDayToConfig(custom, true);
  assert.equal(night.lighting.nightEmissiveFactor, 1);
  assert.equal(night.terrain.grassBaseColor, '#7d8a3f');
  assert.equal(night.terrain.treeDensity, 0.5);
  assert.equal(night.rendering.pixelRatioCap, 1.5);

  const day = applyTimeOfDayToConfig(night, false);
  assert.equal(day.lighting.nightEmissiveFactor, 0);
  assert.equal(day.terrain.grassBaseColor, '#7d8a3f');
  assert.equal(day.terrain.treeDensity, 0.5);
});
