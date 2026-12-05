import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BRIDGE_ZONES, getTerrainGroundHeight } from '../../../data/worldConfig';
import { Core } from '../../../kernel/Core';
import {
  CITY_BUILDINGS,
  CITY_URBAN_PROPS,
  HERO_HOUSE_1_SPEC,
  RIVER_CITY_FILM_DURATION_SECONDS,
  RIVER_CITY_FILM_SCENES,
  TRAFFIC_VEHICLE_SPECS,
  WATERFRONT_HOUSES,
  evaluateRiverCityFilmTimeline,
  getSceneAtTime,
} from './RiverCityFilmTimeline';

test('RiverCityFilmTimeline stays pure TS with zero Three.js or DOM imports', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/elements/shared/riverCityFilm/RiverCityFilmTimeline.ts'),
    'utf8'
  );
  assert.equal(src.includes("from 'three'"), false);
  assert.equal(src.includes('document.'), false);
  assert.equal(src.includes('window.'), false);
  assert.equal(src.includes('HTMLCanvasElement'), false);
});

test('RiverCityFilmAssets removes badge #1, Day-2 choices, and giant skyscraper cones while using crisp architectural curtain-wall windows', () => {
  const assetsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/elements/shared/riverCityFilm/RiverCityFilmAssets.ts'),
    'utf8'
  );
  assert.equal(assetsSrc.includes('اسمك هنا'), true);
  assert.equal(assetsSrc.includes('البيت رقم ١'), false);
  assert.equal(assetsSrc.includes('شركة شحن'), false);
  assert.equal(assetsSrc.includes('createWindowFacadeTexturePair'), true);
  assert.equal(assetsSrc.includes('applyArchitecturalBoxUVs'), true);
  assert.equal(assetsSrc.includes('crownWindowMat'), true);
  assert.equal(assetsSrc.includes('r * 19 + c * 13'), false);

  const skyStart = assetsSrc.indexOf("if (category === 'skyscraper')");
  const skyEnd = assetsSrc.indexOf("else if (category === 'midrise')");
  assert.ok(skyStart > 0 && skyEnd > skyStart);
  const skyscraperBlock = assetsSrc.slice(skyStart, skyEnd);
  assert.equal(skyscraperBlock.includes('ConeGeometry'), false);
  assert.equal(skyscraperBlock.includes('shared.glassMat'), false);
});

test('package-lock.json exists and stays in sync with package.json for npm ci', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
  const lockRaw = fs.readFileSync(path.resolve(process.cwd(), 'package-lock.json'), 'utf8');
  const lock = JSON.parse(lockRaw);
  const rootDeps = lock.packages?.['']?.dependencies ?? {};
  const rootDevDeps = lock.packages?.['']?.devDependencies ?? {};
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    assert.equal(typeof rootDeps[dep], 'string', `Missing dependency ${dep} in package-lock.json`);
  }
  for (const dep of Object.keys(pkg.devDependencies ?? {})) {
    assert.equal(typeof rootDevDeps[dep], 'string', `Missing devDependency ${dep} in package-lock.json`);
  }
});

test('City architecture contains densely packed multi-archetype South buildings clear of river and roads', () => {
  assert.ok(CITY_BUILDINGS.length >= 500, `Expected >= 500 packed buildings, got ${CITY_BUILDINGS.length}`);
  assert.ok(CITY_URBAN_PROPS.length >= 100, `Expected >= 100 urban props, got ${CITY_URBAN_PROPS.length}`);

  const categories = new Set(CITY_BUILDINGS.map((b) => b.category));
  assert.deepEqual([...categories].sort(), ['house', 'midrise', 'skyscraper']);

  const skyscrapers = CITY_BUILDINGS.filter((b) => b.category === 'skyscraper');
  const towerArchetypes = new Set(skyscrapers.map((b) => b.archetype));
  assert.ok(towerArchetypes.size >= 8, `Expected >= 8 skyscraper archetypes, got ${towerArchetypes.size}`);

  const towerScales = skyscrapers.map((s) => s.scaleY);
  const minS = Math.min(...towerScales);
  const maxS = Math.max(...towerScales);
  assert.ok(maxS / minS >= 1.8, `Expected wide skyscraper height variety, got ${minS}..${maxS}`);

  for (const b of CITY_BUILDINGS) {
    assert.ok(b.z > 40, `Expected building ${b.id} strictly on South bank, got z=${b.z}`);
    assert.equal(
      Core.geography.isFootprintInBuildableTerritory('south', b.x, b.z, { width: 6, depth: 6 }),
      true,
      `Building ${b.id} at (${b.x}, ${b.z}) violates South buildable territory`
    );
    assert.equal(
      Core.geography.isClearOfRoadsAndInfra(b.x, b.z, 2.5),
      true,
      `Building ${b.id} at (${b.x}, ${b.z}) overlaps road or infrastructure`
    );
  }

  for (const p of CITY_URBAN_PROPS) {
    assert.equal(
      Core.geography.isFootprintInBuildableTerritory('south', p.x, p.z, { width: 2, depth: 2 }),
      true,
      `Urban prop ${p.id} outside South buildable territory`
    );
    assert.equal(
      Core.geography.isClearOfRoadsAndInfra(p.x, p.z, 2.0),
      true,
      `Urban prop ${p.id} overlaps road or infrastructure`
    );
  }
});

test('First 10 waterfront houses stay strictly on buildable South waterfront without overlaps', () => {
  assert.equal(WATERFRONT_HOUSES.length, 10);
  assert.equal(HERO_HOUSE_1_SPEC.index, 1);

  for (const h of WATERFRONT_HOUSES) {
    assert.ok(h.z > 40, `House #${h.index} must be on South bank`);
    assert.equal(
      Core.geography.isFootprintInBuildableTerritory('south', h.x, h.z, { width: 7, depth: 7 }),
      true,
      `Waterfront house #${h.index} at (${h.x}, ${h.z}) violates South buildable territory`
    );
    assert.equal(
      Core.geography.isClearOfRoadsAndInfra(h.x, h.z, 3.0),
      true,
      `Waterfront house #${h.index} at (${h.x}, ${h.z}) collides with roads/infra`
    );
  }

  for (let i = 0; i < WATERFRONT_HOUSES.length; i++) {
    for (let j = i + 1; j < WATERFRONT_HOUSES.length; j++) {
      const a = WATERFRONT_HOUSES[i];
      const b = WATERFRONT_HOUSES[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(
        dist >= 24.0,
        `Waterfront houses #${a.index} and #${b.index} are too close (${dist.toFixed(1)}m < 24m)`
      );
    }
  }
});

test('Voiceover and visual progression spans cleanly from 0s to 90s', () => {
  assert.equal(RIVER_CITY_FILM_DURATION_SECONDS, 90.0);
  assert.equal(RIVER_CITY_FILM_SCENES.length, 11);

  assert.equal(getSceneAtTime(0.5).id, 'city-alive');
  assert.equal(getSceneAtTime(10.0).id, 'seven-days-warning');
  assert.equal(getSceneAtTime(16.0).id, 'unknown-kingdom');
  assert.equal(getSceneAtTime(26.0).id, 'city-empties');
  assert.equal(getSceneAtTime(36.0).id, 'lone-house');
  assert.equal(getSceneAtTime(43.0).id, 'house-number-one');
  assert.equal(getSceneAtTime(50.0).id, 'door-nameplate');
  assert.equal(getSceneAtTime(60.0).id, 'first-neighborhood');
  assert.equal(getSceneAtTime(72.0).id, 'bridge-problem');
  assert.equal(getSceneAtTime(80.0).id, 'tomorrow-hook');
  assert.equal(getSceneAtTime(87.0).id, 'river-city-pullback');
});

test('Act I–III: Bidirectional traffic runs live then city vanishes completely with an empty-city reveal pause', () => {
  const dirs = new Set(TRAFFIC_VEHICLE_SPECS.map((v) => v.direction));
  assert.deepEqual([...dirs].sort(), [-1, 1]);

  const f0 = evaluateRiverCityFilmTimeline(0.8);
  const f1 = evaluateRiverCityFilmTimeline(2.0);
  assert.equal(f0.cityPresence, 1);
  assert.equal(f0.trafficFade, 1);
  assert.ok(f0.vehicles.every((v) => v.visible));

  let movedCount = 0;
  for (let i = 0; i < f0.vehicles.length; i++) {
    const dist = Math.hypot(
      f1.vehicles[i].position.x - f0.vehicles[i].position.x,
      f1.vehicles[i].position.z - f0.vehicles[i].position.z
    );
    if (dist > 1.5) movedCount += 1;
  }
  assert.equal(movedCount, f0.vehicles.length);

  const fVanishing = evaluateRiverCityFilmTimeline(25.0);
  assert.ok(fVanishing.cityPresence > 0.05 && fVanishing.cityPresence < 0.95);

  // Extended empty-city pause (30.0s -> 34.5s) before swooping toward House #1
  const fEmpty = evaluateRiverCityFilmTimeline(31.5);
  assert.equal(fEmpty.scene.id, 'city-empties');
  assert.equal(fEmpty.trafficFade, 0);
  assert.ok(fEmpty.vehicles.every((v) => !v.visible));
  assert.equal(fEmpty.cityPresence, 0);
  assert.ok(fEmpty.buildingStates.every((b) => !b.visible));
  assert.equal(fEmpty.heroHouse.visible, true);
});

test('Act IV–X: Door calligraphy, 10 waterfront houses & halted bridge convoy sync without badge #1 or choices', () => {
  const fLone = evaluateRiverCityFilmTimeline(36.0);
  assert.equal(fLone.heroHouse.visible, true);
  assert.equal('badgeOne' in fLone, false);
  assert.equal('dayTwoChoices' in fLone, false);
  assert.equal(fLone.waterfrontHouses.filter((h) => h.visible).length, 0);

  const fDoorStart = evaluateRiverCityFilmTimeline(48.0);
  const fDoorMid = evaluateRiverCityFilmTimeline(50.0);
  const fDoorEnd = evaluateRiverCityFilmTimeline(54.0);
  assert.equal(fDoorMid.doorWriting.visible, true);
  assert.ok(
    fDoorStart.doorWriting.progress < fDoorMid.doorWriting.progress &&
      fDoorMid.doorWriting.progress < fDoorEnd.doorWriting.progress,
    'Door calligraphy progress must increase monotonically during narration'
  );
  assert.equal(fDoorEnd.doorWriting.progress, 1);

  const fNeighbors = evaluateRiverCityFilmTimeline(66.0);
  assert.equal(fNeighbors.waterfrontHouses.filter((h) => h.visible).length, 9);

  const bridge = BRIDGE_ZONES.find((b) => b.id === 'bridge-center')!;
  const fBridge = evaluateRiverCityFilmTimeline(74.5);
  assert.equal(fBridge.bridgeWarning.active, true);
  assert.ok(fBridge.bridgeWarning.barrierDrop > 0.9);
  assert.equal(fBridge.supplyTrucks.length, 2);
  assert.ok(fBridge.supplyTrucks.every((tr) => tr.visible && tr.position.z < bridge.northEnd.z));
});

test('Final 5 seconds (85s -> 90s) pulls straight backward with zero camera rotation facing City & River', () => {
  for (const aspect of [16 / 9, 9 / 16]) {
    const startCam = evaluateRiverCityFilmTimeline(85.0, aspect).camera;
    const startDx = startCam.target.x - startCam.position.x;
    const startDy = startCam.target.y - startCam.position.y;
    const startDz = startCam.target.z - startCam.position.z;
    const startDist = Math.hypot(startDx, startDy, startDz);
    const startDir = { x: startDx / startDist, y: startDy / startDist, z: startDz / startDist };

    let prevDist = startDist;
    for (let t = 85.25; t <= 90.0; t += 0.25) {
      const cam = evaluateRiverCityFilmTimeline(t, aspect).camera;
      assert.ok(Math.hypot(cam.target.x - startCam.target.x, cam.target.y - startCam.target.y, cam.target.z - startCam.target.z) < 1e-6);

      const dx = cam.target.x - cam.position.x;
      const dy = cam.target.y - cam.position.y;
      const dz = cam.target.z - cam.position.z;
      const dist = Math.hypot(dx, dy, dz);
      assert.ok(dist > prevDist, `Camera must pull strictly backward at t=${t} (dist=${dist}, prev=${prevDist})`);
      prevDist = dist;

      const dot = (dx * startDir.x + dy * startDir.y + dz * startDir.z) / dist;
      assert.ok(dot > 0.999999, `Camera rotated unexpectedly during ending pullback at t=${t}: dot=${dot}`);
    }
    assert.ok(prevDist - startDist >= 135, `Expected >=135m backward dolly, got ${(prevDist - startDist).toFixed(1)}m`);
  }
});

test('Camera moves fluidly without stops or freezes during House #1 approach, door glide, and pullback', () => {
  const dt = 0.25;
  let minSpeed = Infinity;
  let prev = evaluateRiverCityFilmTimeline(34.5, 16 / 9).camera.position;

  for (let t = 34.5 + dt; t <= 66.0; t += dt) {
    const cur = evaluateRiverCityFilmTimeline(t, 16 / 9).camera.position;
    const speed = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z) / dt;
    if (speed < minSpeed) minSpeed = speed;
    prev = cur;
  }

  assert.ok(
    minSpeed > 0.35,
    `Camera slowed/froze too much during House #1 approach/pullback (minSpeed=${minSpeed.toFixed(3)} m/s)`
  );
});

test('Camera spline outputs finite above-terrain coordinates across 16:9 and 9:16', () => {
  for (const aspect of [16 / 9, 9 / 16]) {
    for (let t = 0; t <= RIVER_CITY_FILM_DURATION_SECONDS; t += 0.5) {
      const f = evaluateRiverCityFilmTimeline(t, aspect);
      const { position, target, fov } = f.camera;
      assert.ok(
        Number.isFinite(position.x) &&
          Number.isFinite(position.y) &&
          Number.isFinite(position.z) &&
          Number.isFinite(target.x) &&
          Number.isFinite(target.y) &&
          Number.isFinite(target.z) &&
          Number.isFinite(fov),
        `Non-finite camera pose at t=${t}, aspect=${aspect}`
      );
      const terrainY = getTerrainGroundHeight(position.x, position.z);
      assert.ok(
        position.y > terrainY + 1.5,
        `Camera underground/too low at t=${t}: camY=${position.y}, groundY=${terrainY}`
      );
    }
  }
});
