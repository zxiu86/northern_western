import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FIRST_DAWN_DURATION_SECONDS,
  FIRST_DAWN_SCENES,
  ROUTE_FINALE_CENTER_AND_WEST,
  ROUTE_FINALE_EAST_BRANCH,
  ROUTE_FINALE_WEST_BRANCH,
  evaluateFirstDawnTimeline,
  getFirstDawnKeyLocations,
} from './FirstDawnTimeline';
import { getTerrainGroundHeight } from '../../../data/worldConfig';
import { RoadNetwork } from '../../../world/RoadNetwork';

test('FirstDawnTimeline contains zero Three.js or DOM imports', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/elements/shared/firstDawn/FirstDawnTimeline.ts'),
    'utf8'
  );
  assert.equal(/\bfrom\s+['"]three['"]/.test(src), false);
  assert.equal(/\bdocument\./.test(src), false);
  assert.equal(/\bwindow\./.test(src), false);
});

test('FirstDawnTimeline covers all 14 contiguous scenes from 0s to 140s', () => {
  assert.equal(FIRST_DAWN_DURATION_SECONDS, 140);
  assert.equal(FIRST_DAWN_SCENES.length, 14);
  assert.equal(FIRST_DAWN_SCENES[0].startSec, 0);
  assert.equal(FIRST_DAWN_SCENES[FIRST_DAWN_SCENES.length - 1].endSec, 140);

  for (let i = 0; i < FIRST_DAWN_SCENES.length - 1; i++) {
    assert.equal(FIRST_DAWN_SCENES[i].endSec, FIRST_DAWN_SCENES[i + 1].startSec);
  }
});

test('Evaluation is 100% deterministic across 30, 60, and 120 FPS equivalent timestamps', () => {
  const sharedTimestamps = [0, 10.5, 30.5, 72.5, 79.0, 93.5, 114.0, 125.0, 138.0];
  for (const t of sharedTimestamps) {
    const a = evaluateFirstDawnTimeline(t);
    const b = evaluateFirstDawnTimeline(t);
    assert.deepEqual(a, b);
  }

  // Exact rational frame common to 30, 60, and 120 FPS produces identical output
  const commonFrameTime = 72 + 15 / 30; // 72.5s = frame 2175@30fps = frame 4350@60fps = frame 8700@120fps
  const s30 = evaluateFirstDawnTimeline(2175 / 30);
  const s60 = evaluateFirstDawnTimeline(4350 / 60);
  const s120 = evaluateFirstDawnTimeline(8700 / 120);
  assert.equal(commonFrameTime, 72.5);
  assert.deepEqual(s30, s60);
  assert.deepEqual(s60, s120);
});

test('Scene 03 M1070 stops cleanly, lowers ramp, and staggers soldier dismounts inside -> outside', () => {
  const arriving = evaluateFirstDawnTimeline(24.0);
  const mArr = arriving.vehicles.find((v) => v.id === 'm1070-troop-carrier');
  assert.ok(mArr && mArr.visible);
  assert.ok(mArr.speedMps > 0.5, 'M1070 should be moving during arrival');
  assert.equal(mArr.rampAngleRad, 0, 'Ramp must remain closed while truck is moving');

  const stoppedRampOpen = evaluateFirstDawnTimeline(30.2);
  const mStop = stoppedRampOpen.vehicles.find((v) => v.id === 'm1070-troop-carrier');
  assert.ok(mStop && mStop.visible);
  assert.equal(mStop.speedMps, 0, 'M1070 must be fully stopped before ramp opens');
  assert.ok(mStop.rampAngleRad > 1.8, 'Rear ramp must be lowered at 30.2s');

  const dismountingEarly = evaluateFirstDawnTimeline(31.2);
  const dismountSoldiers = dismountingEarly.infantry.filter((s) => s.id.startsWith('dismount-'));
  assert.equal(dismountSoldiers.length, 8);
  assert.equal(dismountSoldiers[0].stance, 'dismounting');
  assert.equal(dismountSoldiers[7].stance, 'inside');
  assert.ok(
    dismountSoldiers[0].position.y >
      getTerrainGroundHeight(dismountSoldiers[0].position.x, dismountSoldiers[0].position.z)
  );

  const deployed = evaluateFirstDawnTimeline(40.0);
  const deployedSoldiers = deployed.infantry.filter((s) => s.id.startsWith('dismount-'));
  for (const s of deployedSoldiers) {
    assert.ok(s.stance === 'kneeling' || s.stance === 'aiming');
    const groundY = getTerrainGroundHeight(s.position.x, s.position.z);
    assert.ok(Math.abs(s.position.y - groundY) < 0.02, 'Deployed soldier must rest on terrain');
  }
});

test('Scenes 05-07-10 combat engagement features varied infantry stances, finite tracers, and all required vehicles', () => {
  const infScene = evaluateFirstDawnTimeline(50.0);
  const activeInf = infScene.infantry.filter((s) => s.visible && s.id.includes('-combat-soldier-'));
  assert.equal(activeInf.length, 12);
  const stances = new Set(activeInf.map((s) => s.stance));
  assert.ok(stances.size >= 3, 'Infantry must exhibit varied stances');

  const tracerScene = evaluateFirstDawnTimeline(57.5);
  const activeTracers = tracerScene.tracers.filter((tr) => tr.active && tr.intensity > 0.05);
  assert.ok(activeTracers.length >= 2, 'Tracer fire should be visible during Scene 06');

  const peakScene = evaluateFirstDawnTimeline(93.5);
  const activeVehicleKinds = new Set(peakScene.vehicles.filter((v) => v.visible).map((v) => v.kind));
  assert.ok(activeVehicleKinds.has('abrams'));
  assert.ok(activeVehicleKinds.has('dragoon'));
  assert.ok(activeVehicleKinds.has('paladin'));
  assert.ok(activeVehicleKinds.has('himars'));
});

test('Scenes 08-09 Paladin 155mm shell arc launches at 72.5s and strikes bridge target at 79.0s', () => {
  const preFire = evaluateFirstDawnTimeline(71.5);
  const palPre = preFire.vehicles.find((v) => v.id === 'combat-m109-paladin');
  assert.ok(palPre && palPre.barrelElev > 0.5, 'Paladin barrel elevates in anticipation before firing');
  assert.equal(preFire.artilleryShell.active, false);

  const firing = evaluateFirstDawnTimeline(72.55);
  const palFire = firing.vehicles.find((v) => v.id === 'combat-m109-paladin');
  assert.ok(palFire && palFire.muzzleFlash > 0.5 && palFire.barrelRecoil > 0.1);
  assert.equal(firing.artilleryShell.active, true);

  const midFlight = evaluateFirstDawnTimeline(75.75);
  assert.equal(midFlight.artilleryShell.active, true);
  assert.ok(midFlight.artilleryShell.position.y > 40, 'Shell must travel along a high ballistic arc over the river');

  const impact = evaluateFirstDawnTimeline(79.15);
  assert.equal(impact.artilleryShell.active, false);
  assert.equal(impact.bridgeExplosion.active, true);
  assert.ok(impact.bridgeExplosion.fireballScale > 1.0);
  const locs = getFirstDawnKeyLocations();
  assert.deepEqual(impact.bridgeExplosion.center, locs.bridgeTargetPos);
});

test('Scenes 11-12-13-14 ceasefire fades combat cleanly, burned Humvee appears, sunrise warms world, and finale convoys use RoadNetwork', () => {
  const postCombat = evaluateFirstDawnTimeline(109.0);
  assert.equal(postCombat.tracers.some((tr) => tr.active), false, 'All tracers must stop cleanly after ceasefire');
  const combatUnitsRemaining = postCombat.vehicles.filter(
    (v) => v.id.startsWith('combat-') && v.visible
  );
  assert.equal(combatUnitsRemaining.length, 0, 'Temporary combat units must smoothly fade out completely');

  const humveeScene = evaluateFirstDawnTimeline(115.0);
  const humvee = humveeScene.vehicles.find((v) => v.id === 'aftermath-burned-humvee');
  assert.ok(humvee && humvee.visible && humvee.opacity > 0.9);
  assert.ok(humveeScene.atmosphere.burnedHumveeEmberStrength > 0);

  const preSunrise = evaluateFirstDawnTimeline(110.0);
  const sunriseMid = evaluateFirstDawnTimeline(124.0);
  const sunriseFull = evaluateFirstDawnTimeline(132.0);
  assert.ok(sunriseFull.atmosphere.sunriseProgress > sunriseMid.atmosphere.sunriseProgress);
  assert.ok(sunriseMid.atmosphere.sunriseProgress > preSunrise.atmosphere.sunriseProgress);
  assert.ok(sunriseFull.atmosphere.sunIntensity > preSunrise.atmosphere.sunIntensity);

  assert.ok(ROUTE_FINALE_CENTER_AND_WEST.totalLength > 80);
  assert.ok(ROUTE_FINALE_WEST_BRANCH.totalLength > 80);
  assert.ok(ROUTE_FINALE_EAST_BRANCH.totalLength > 80);

  const startPt = RoadNetwork.getNearestPoint(-120, 260);
  const endPt = RoadNetwork.getNearestPoint(0, 62);
  assert.ok(startPt && endPt);
  assert.ok(RoadNetwork.findShortestPointPath(startPt.id, endPt.id).length > 2);

  const finale = evaluateFirstDawnTimeline(136.0);
  const finaleVehicles = finale.vehicles.filter((v) => v.id.startsWith('finale-') && v.visible);
  assert.equal(finaleVehicles.length, 5);
  for (let i = 0; i < finaleVehicles.length; i++) {
    for (let j = i + 1; j < finaleVehicles.length; j++) {
      const a = finaleVehicles[i].position;
      const b = finaleVehicles[j].position;
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(dist > 8, `Finale vehicles ${finaleVehicles[i].id} and ${finaleVehicles[j].id} too close (${dist.toFixed(2)}m)`);
    }
  }
});

test('Active combat armor moves across the world, fires staggered salvos, and runs under full night battle lighting', () => {
  const combatIds = [
    'combat-north-abrams',
    'combat-north-dragoon',
    'combat-south-abrams',
    'combat-south-dragoon',
    'combat-east-dragoon',
  ];

  const tA = evaluateFirstDawnTimeline(40.0);
  const tB = evaluateFirstDawnTimeline(64.0);
  const tC = evaluateFirstDawnTimeline(94.0);

  for (const id of combatIds) {
    const a = tA.vehicles.find((v) => v.id === id);
    const b = tB.vehicles.find((v) => v.id === id);
    const c = tC.vehicles.find((v) => v.id === id);
    assert.ok(a && a.visible && b && b.visible && c && c.visible, `${id} should be visible during battle`);
    const distAB = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
    const distBC = Math.hypot(c.position.x - b.position.x, c.position.z - b.position.z);
    assert.ok(distAB > 8, `${id} must actively drive during conflict (${distAB.toFixed(2)}m)`);
    assert.ok(distBC > 8, `${id} must keep maneuvering through battle peak (${distBC.toFixed(2)}m)`);
    assert.ok(b.shotTimestamps.length >= 3, `${id} must declare scheduled firing timestamps`);
  }

  for (const battleTime of [4, 24, 57.5, 72.5, 93.5, 115]) {
    const frame = evaluateFirstDawnTimeline(battleTime);
    assert.equal(frame.atmosphere.nightStrength, 1.0, `Expected full night lighting at t=${battleTime}s`);
  }

  const dawnEnd = evaluateFirstDawnTimeline(138.0);
  assert.ok(dawnEnd.atmosphere.nightStrength < 0.75, 'First dawn should begin softening darkness at finale');
  assert.ok(dawnEnd.atmosphere.sunriseProgress > 0.9, 'Sunrise progress should reach first dawn by 138s');
});

