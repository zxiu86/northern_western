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
  const sharedTimestamps = [0, 10.5, 23.0, 38.4, 74.5, 80.5, 95.5, 115.0, 125.0, 138.0];
  for (const t of sharedTimestamps) {
    const a = evaluateFirstDawnTimeline(t);
    const b = evaluateFirstDawnTimeline(t);
    assert.deepEqual(a, b);
  }

  const commonFrameTime = 74 + 15 / 30;
  const s30 = evaluateFirstDawnTimeline(2235 / 30);
  const s60 = evaluateFirstDawnTimeline(4470 / 60);
  const s120 = evaluateFirstDawnTimeline(8940 / 120);
  assert.equal(commonFrameTime, 74.5);
  assert.deepEqual(s30, s60);
  assert.deepEqual(s60, s120);
});

test('Scene 02-03: 3 M1070 carriers travel in column, space apart cleanly, open doors, and dismount firing soldiers', () => {
  const columnFrame = evaluateFirstDawnTimeline(10.0);
  const columnTrucks = columnFrame.vehicles.filter((v) => v.kind === 'm1070' && v.visible);
  assert.equal(columnTrucks.length, 3, 'All 3 M1070 trucks must be visible in column');
  for (const tr of columnTrucks) {
    assert.ok(tr.speedMps > 1.0, `${tr.id} must be driving in column`);
    assert.equal(tr.rampAngleRad, 0, 'Doors must stay closed while rolling');
  }

  const linedUp = evaluateFirstDawnTimeline(18.6);
  const stoppedTrucks = linedUp.vehicles.filter((v) => v.kind === 'm1070' && v.visible);
  assert.equal(stoppedTrucks.length, 3);
  for (let i = 0; i < stoppedTrucks.length; i++) {
    assert.equal(stoppedTrucks[i].speedMps, 0, `${stoppedTrucks[i].id} must stop cleanly before doors open`);
    assert.ok(stoppedTrucks[i].rampAngleRad > 1.8, `${stoppedTrucks[i].id} rear door/ramp must open`);
    for (let j = i + 1; j < stoppedTrucks.length; j++) {
      const dist = Math.hypot(
        stoppedTrucks[i].position.x - stoppedTrucks[j].position.x,
        stoppedTrucks[i].position.z - stoppedTrucks[j].position.z
      );
      assert.ok(dist > 14, `M1070 trucks ${i} and ${j} must be spaced apart (${dist.toFixed(2)}m)`);
    }
  }

  const dismountStart = evaluateFirstDawnTimeline(19.2);
  const dismountSoldiers = dismountStart.infantry.filter((s) => s.id.startsWith('dismount-'));
  assert.equal(dismountSoldiers.length, 12);
  assert.equal(dismountSoldiers[0].stance, 'dismounting');

  const leadFiring = evaluateFirstDawnTimeline(23.2);
  const lead = leadFiring.infantry.find((s) => s.id === 'dismount-soldier-0');
  assert.ok(lead && lead.visible);
  assert.equal(lead.stance, 'firing', 'Lead soldier must raise weapon and fire directly after dismounting');
  assert.ok(lead.aimPitch > 0.05, 'Lead soldier aimPitch must lift to shoulder level');
  assert.ok(
    leadFiring.tracers.some((tr) => tr.active && tr.colorType === 'red'),
    'Red tracers must fire during immediate dismount firefight'
  );

  const southReturn = evaluateFirstDawnTimeline(26.5);
  assert.ok(
    southReturn.infantry.some((s) => s.faction === 'south' && s.visible && s.stance === 'firing'),
    'Opposite South bank soldiers must return fire'
  );
  assert.ok(
    southReturn.tracers.some((tr) => tr.active && tr.colorType === 'orange'),
    'Orange return-fire tracers must stream from opposite bank'
  );
});

test('Scene 05 Tank Duel: North Abrams drives, pauses briefly, fires 120mm cannon, and South tank returns fire', () => {
  const moving = evaluateFirstDawnTimeline(35.5);
  const nMoving = moving.vehicles.find((v) => v.id === 'combat-north-abrams');
  assert.ok(nMoving && nMoving.visible && nMoving.speedMps > 2.0, 'North Abrams must drive before stopping to shoot');

  const paused = evaluateFirstDawnTimeline(38.0);
  const nPaused = paused.vehicles.find((v) => v.id === 'combat-north-abrams');
  assert.ok(nPaused && nPaused.speedMps === 0, 'North Abrams must pause briefly before firing');

  const firing = evaluateFirstDawnTimeline(38.45);
  const nFiring = firing.vehicles.find((v) => v.id === 'combat-north-abrams');
  assert.ok(nFiring && nFiring.muzzleFlash > 0.5 && nFiring.barrelRecoil > 0.1, 'North Abrams must fire at 38.4s');

  const enemyReturn = evaluateFirstDawnTimeline(41.55);
  const sFiring = enemyReturn.vehicles.find((v) => v.id === 'combat-south-abrams');
  assert.ok(sFiring && sFiring.muzzleFlash > 0.5 && sFiring.barrelRecoil > 0.1, 'South enemy Abrams must return cannon fire at 41.5s');
});

test('Scenes 08-10: Low-angle M777 Howitzer blast at 74.5s, target wait & boom at 80.5s, and high Falcon View battle peak', () => {
  const lowAngle = evaluateFirstDawnTimeline(73.5);
  const locs = getFirstDawnKeyLocations();
  assert.ok(lowAngle.camera.position.y < locs.paladinPos.y + 1.5, 'M777 camera must sit at low ground-level angle');
  assert.ok(
    lowAngle.camera.target.y > lowAngle.camera.position.y + 2.0,
    'M777 low-angle camera must look upward toward the elevated barrel'
  );

  const firing = evaluateFirstDawnTimeline(74.55);
  const palFire = firing.vehicles.find((v) => v.id === 'combat-m109-paladin');
  assert.ok(palFire && palFire.muzzleFlash > 0.5 && palFire.barrelRecoil > 0.1);
  assert.equal(firing.artilleryShell.active, true);

  const waitingAtTarget = evaluateFirstDawnTimeline(78.5);
  assert.equal(waitingAtTarget.artilleryShell.active, true);
  assert.equal(waitingAtTarget.bridgeExplosion.active, false, 'Target must not detonate until after wait');
  assert.ok(
    Math.hypot(
      waitingAtTarget.camera.target.x - locs.bridgeTargetPos.x,
      waitingAtTarget.camera.target.z - locs.bridgeTargetPos.z
    ) < 5,
    'Camera must wait at impact location prior to shell strike'
  );

  const impact = evaluateFirstDawnTimeline(80.65);
  assert.equal(impact.artilleryShell.active, false);
  assert.equal(impact.bridgeExplosion.active, true);
  assert.ok(impact.bridgeExplosion.fireballScale > 1.0);
  assert.deepEqual(impact.bridgeExplosion.center, locs.bridgeTargetPos);

  const falconPeak = evaluateFirstDawnTimeline(95.5);
  assert.ok(falconPeak.camera.position.y > 85, 'Scene 10 must return to high Falcon View from the sky');
  const activeCombat = falconPeak.vehicles.filter((v) => v.visible && v.id.startsWith('combat-'));
  assert.ok(activeCombat.length >= 16, `Expanded fleet must field >= 16 active combat units (got ${activeCombat.length})`);
  assert.ok(
    falconPeak.secondaryImpacts.some((ex) => ex.active),
    'Battle peak must feature active secondary artillery explosions'
  );
});

test('Scenes 11-14 ceasefire, burned Humvee aftermath, sunrise, finale convoys, zero vehicle overlaps, and full night atmosphere', () => {
  // Verify zero vehicle overlaps at key battle & staging timestamps
  for (const checkT of [17.5, 45.0, 64.0, 95.5, 136.0]) {
    const frame = evaluateFirstDawnTimeline(checkT);
    const vis = frame.vehicles.filter((v) => v.visible);
    for (let i = 0; i < vis.length; i++) {
      for (let j = i + 1; j < vis.length; j++) {
        const dist = Math.hypot(
          vis[i].position.x - vis[j].position.x,
          vis[i].position.z - vis[j].position.z
        );
        assert.ok(
          dist > 8,
          `Vehicles ${vis[i].id} and ${vis[j].id} too close at t=${checkT}s (${dist.toFixed(2)}m)`
        );
      }
    }
  }

  const postCombat = evaluateFirstDawnTimeline(110.5);
  assert.equal(postCombat.tracers.some((tr) => tr.active), false, 'All tracers must stop after ceasefire');
  assert.equal(
    postCombat.vehicles.filter((v) => v.id.startsWith('combat-') && v.visible).length,
    0,
    'Combat vehicles must fade cleanly after ceasefire'
  );

  const humveeScene = evaluateFirstDawnTimeline(117.0);
  const humvee = humveeScene.vehicles.find((v) => v.id === 'aftermath-burned-humvee');
  assert.ok(humvee && humvee.visible && humvee.opacity > 0.9);
  assert.ok(humveeScene.atmosphere.burnedHumveeEmberStrength > 0);

  const preSunrise = evaluateFirstDawnTimeline(115.0);
  const sunriseMid = evaluateFirstDawnTimeline(125.5);
  const sunriseFull = evaluateFirstDawnTimeline(135.0);
  assert.ok(sunriseFull.atmosphere.sunriseProgress > sunriseMid.atmosphere.sunriseProgress);
  assert.ok(sunriseMid.atmosphere.sunriseProgress > preSunrise.atmosphere.sunriseProgress);

  assert.ok(ROUTE_FINALE_CENTER_AND_WEST.totalLength > 80);
  assert.ok(ROUTE_FINALE_WEST_BRANCH.totalLength > 80);
  assert.ok(ROUTE_FINALE_EAST_BRANCH.totalLength > 80);
  const startPt = RoadNetwork.getNearestPoint(-120, 260);
  const endPt = RoadNetwork.getNearestPoint(0, 62);
  assert.ok(RoadNetwork.findShortestPointPath(startPt.id, endPt.id).length > 2);

  for (const battleTime of [4, 18.6, 38.4, 74.5, 95.5, 117.0]) {
    const frame = evaluateFirstDawnTimeline(battleTime);
    assert.equal(frame.atmosphere.nightStrength, 1.0, `Expected full night battle lighting at t=${battleTime}s`);
  }
});
