import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WORLD_DIMENSIONS, getRiverCenterZ } from '../../../data/worldConfig';
import {
  HERO_TANK_MISSILE_FIRE_TIME,
  HERO_TANK_MISSILE_IMPACT_TIME,
  HOWITZER_FIRE_TIME,
  HOWITZER_SHELL_IMPACT_TIME,
  NIGHT_BATTLE_DURATION_SECONDS,
  NIGHT_BATTLE_SCENES,
  STRYKER_BURST1_END,
  STRYKER_BURST1_START,
  STRYKER_BURST2_START,
  STRYKER_RELOAD_END,
  STRYKER_RELOAD_START,
  evaluateNightBattleTimeline,
  getNightBattleKeyLocations,
} from './NightBattleTimeline';

test('NightBattleTimeline stays pure TypeScript with zero Three.js or DOM imports', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/elements/shared/nightBattle/NightBattleTimeline.ts'),
    'utf8'
  );
  assert.equal(/from\s+['"]three['"]/.test(src), false);
  assert.equal(/\bdocument\.|\bwindow\./.test(src), false);
});

test('vehicles are distributed across North and South banks fighting from afar', () => {
  const f = evaluateNightBattleTimeline(5.0);
  const northVehicles = f.vehicles.filter((v) => v.faction === 'north');
  const southVehicles = f.vehicles.filter((v) => v.faction === 'south');

  assert.ok(northVehicles.length >= 4, 'Expected at least 4 North vehicles');
  assert.ok(southVehicles.length >= 4, 'Expected at least 4 South vehicles');
  for (const nv of northVehicles) {
    assert.ok(nv.position.z < -40, `North vehicle ${nv.id} should stay on North side`);
  }
  for (const sv of southVehicles) {
    assert.ok(sv.position.z > 40, `South vehicle ${sv.id} should stay on South side`);
  }
});

test('exactly 20 infantry soldiers (10 North, 10 South) are distributed on both sides and actively firing', () => {
  const f = evaluateNightBattleTimeline(12.0);
  assert.equal(f.infantry.length, 20);
  const north = f.infantry.filter((s) => s.faction === 'north');
  const south = f.infantry.filter((s) => s.faction === 'south');
  assert.equal(north.length, 10);
  assert.equal(south.length, 10);
  assert.ok(north.every((s) => s.position.z < 0 && s.visible));
  assert.ok(south.every((s) => s.position.z > 0 && s.visible));

  const activeRifleTracers = f.tracers.filter((tr) => tr.active && tr.kind === 'rifle');
  assert.ok(activeRifleTracers.length > 0, 'Expected active thermal rifle tracers from soldiers');
});

test('camera starts in aerial sky then smoothly approaches right-side tank which fires thermal missile', () => {
  const fSky = evaluateNightBattleTimeline(0.5);
  assert.ok(fSky.camera.position.y > 90, 'Opening camera must be high in the sky');

  const fTankApproach = evaluateNightBattleTimeline(15.2);
  const heroTank = fTankApproach.vehicles.find((v) => v.id === 'north-abrams-right');
  assert.ok(heroTank, 'Hero right-side tank must exist');
  assert.ok(heroTank.position.x > 180, 'Hero tank must be on the right (+X) side');

  const camDist = Math.hypot(
    fTankApproach.camera.position.x - heroTank.position.x,
    fTankApproach.camera.position.z - heroTank.position.z
  );
  assert.ok(camDist < 22, `Camera should closely approach hero right tank (got ${camDist.toFixed(1)}m)`);

  const fMissileFlight = evaluateNightBattleTimeline(HERO_TANK_MISSILE_FIRE_TIME + 1.2);
  assert.equal(fMissileFlight.tankMissile.active, true);
  assert.ok(fMissileFlight.tankMissile.heat > 0.9, 'Tank missile must display intense thermal heat');

  const fMissileBoom = evaluateNightBattleTimeline(HERO_TANK_MISSILE_IMPACT_TIME + 0.25);
  assert.equal(fMissileBoom.explosions[0].active, true);
});

test('camera rises smoothly then frames M777 Howitzer from a very low upward angle as it fires glowing 155mm shell', () => {
  const fClimb = evaluateNightBattleTimeline(25.5);
  assert.ok(fClimb.camera.position.y > 50, 'Camera should rise high before diving to Howitzer');

  const fLowAngle = evaluateNightBattleTimeline(HOWITZER_FIRE_TIME + 0.15);
  const locs = getNightBattleKeyLocations();
  const groundOffset = fLowAngle.camera.position.y - locs.howitzerPos.y;
  assert.ok(groundOffset < 1.0, `Expected very low ground-hugging camera (offset=${groundOffset.toFixed(2)}m)`);
  assert.ok(
    fLowAngle.camera.position.y < fLowAngle.camera.target.y - 2.0,
    'Very low angle must look steeply UP at the elevated Howitzer barrel'
  );
  assert.equal(fLowAngle.artilleryShell.active, true);
  assert.ok(fLowAngle.artilleryShell.heat >= 0.75, 'Artillery shell must display thermal heat');

  const fShellBoom = evaluateNightBattleTimeline(HOWITZER_SHELL_IMPACT_TIME + 0.2);
  assert.equal(fShellBoom.explosions[1].active, true);
});

test('Main Bridge Stryker fires heavy heated rounds on target, camera pulls back, pauses to reload, then resumes firing', () => {
  const fTargetHits = evaluateNightBattleTimeline(50.5);
  const locs = getNightBattleKeyLocations();
  const distToTarget = Math.hypot(
    fTargetHits.camera.position.x - locs.bridgeTargetPos.x,
    fTargetHits.camera.position.z - locs.bridgeTargetPos.z
  );
  assert.ok(distToTarget < 18, 'Camera should frame the Main Bridge target receiving Stryker fire');
  const activeAutoBurst1 = fTargetHits.tracers.filter(
    (tr) => tr.active && tr.kind === 'autocannon' && tr.colorType === 'orange'
  );
  assert.ok(activeAutoBurst1.length >= 2, 'Expected heavy Stryker thermal rounds streaming across Main Bridge');
  assert.ok(activeAutoBurst1.every((tr) => tr.heat > 0.7), 'Every bullet must show realistic heat glow');

  const fPullbackFiring = evaluateNightBattleTimeline(59.2);
  const distToStryker = Math.hypot(
    fPullbackFiring.camera.position.x - locs.bridgeStrykerPos.x,
    fPullbackFiring.camera.position.z - locs.bridgeStrykerPos.z
  );
  assert.ok(distToStryker < 16, 'Camera should pull back to frame the firing Stryker Dragoon');
  assert.equal(fPullbackFiring.atmosphere.strykerFiringActive, true);

  // Reload pause window: zero Stryker autocannon rounds leaving the North Stryker
  assert.ok(STRYKER_RELOAD_START >= STRYKER_BURST1_END);
  const fReload = evaluateNightBattleTimeline((STRYKER_RELOAD_START + STRYKER_RELOAD_END) * 0.5);
  assert.equal(fReload.atmosphere.strykerFiringActive, false);
  assert.equal(fReload.atmosphere.strykerReloading, true);
  const northStryker = fReload.vehicles.find((v) => v.id === 'north-stryker-bridge')!;
  assert.equal(northStryker.muzzleFlash, 0);

  // Resumed heavy firing
  const fResume = evaluateNightBattleTimeline(STRYKER_BURST2_START + 1.8);
  assert.equal(fResume.atmosphere.strykerFiringActive, true);
  assert.equal(fResume.atmosphere.strykerReloading, false);
  const resumedRounds = fResume.tracers.filter(
    (tr) => tr.active && tr.kind === 'autocannon' && tr.colorType === 'orange'
  );
  assert.ok(resumedRounds.length >= 2, 'Stryker should resume heavy thermal fire after reload');

  // Camera continuity across full timeline (no sudden multi-meter teleport jumps between 0.05s steps)
  let prev = evaluateNightBattleTimeline(0);
  for (let t = 0.05; t <= NIGHT_BATTLE_DURATION_SECONDS; t += 0.25) {
    const cur = evaluateNightBattleTimeline(t);
    const jump = Math.hypot(
      cur.camera.position.x - prev.camera.position.x,
      cur.camera.position.y - prev.camera.position.y,
      cur.camera.position.z - prev.camera.position.z
    );
    assert.ok(jump < 18, `Unexpected camera jump (${jump.toFixed(2)}m) at t=${t.toFixed(2)}s`);
    prev = cur;
  }
});

test('finale camera pulls back and stops ~200m directly above river framing Main Bridge centered with North/South combat and explosions', () => {
  assert.equal(NIGHT_BATTLE_SCENES.length, 7);
  const locs = getNightBattleKeyLocations();
  const finaleHoldStart = evaluateNightBattleTimeline(81.0);
  const finaleEnd = evaluateNightBattleTimeline(NIGHT_BATTLE_DURATION_SECONDS);

  assert.equal(finaleHoldStart.scene.id, '07-river-finale');
  assert.equal(finaleEnd.scene.id, '07-river-finale');

  // Directly above river centerline inside playable bounds
  const riverZ = getRiverCenterZ(finaleEnd.camera.position.x);
  assert.ok(
    Math.abs(finaleEnd.camera.position.z - riverZ) < 0.25,
    `Finale camera must sit directly over the river centerline (deltaZ=${Math.abs(finaleEnd.camera.position.z - riverZ).toFixed(2)}m)`
  );
  assert.ok(
    Math.abs(finaleEnd.camera.position.x) < WORLD_DIMENSIONS.playableHalfWidth &&
      Math.abs(finaleEnd.camera.position.z) < WORLD_DIMENSIONS.playableHalfDepth,
    'Finale camera must remain inside playable world bounds'
  );

  // Camera stops moving cleanly during the finale hold
  const drift = Math.hypot(
    finaleEnd.camera.position.x - finaleHoldStart.camera.position.x,
    finaleEnd.camera.position.y - finaleHoldStart.camera.position.y,
    finaleEnd.camera.position.z - finaleHoldStart.camera.position.z
  );
  assert.ok(drift < 0.01, `Finale camera should stop overhead (drift=${drift.toFixed(4)}m)`);

  // ~200m away from Main Central Bridge, targeting Main Central Bridge center
  const distToBridge = Math.hypot(
    finaleEnd.camera.position.x - locs.bridgeCenter.x,
    finaleEnd.camera.position.y - finaleEnd.camera.target.y,
    finaleEnd.camera.position.z - locs.bridgeCenter.z
  );
  assert.ok(
    distToBridge >= 195 && distToBridge <= 205,
    `Finale camera must be ~200m from Main Central Bridge (got ${distToBridge.toFixed(1)}m)`
  );
  assert.ok(
    Math.hypot(
      finaleEnd.camera.target.x - locs.bridgeCenter.x,
      finaleEnd.camera.target.z - locs.bridgeCenter.z
    ) < 1.0,
    'Finale camera must frame Main Central Bridge in the center'
  );

  // Active gunfire & explosions across North and South during finale
  const finaleMid = evaluateNightBattleTimeline(83.8);
  const activeTracers = finaleMid.tracers.filter((tr) => tr.active);
  const activeExplosions = finaleMid.explosions.filter((ex) => ex.active);
  assert.ok(activeTracers.length >= 10, `Expected active bullets/tracers in finale, got ${activeTracers.length}`);
  assert.ok(activeExplosions.length >= 2, `Expected multiple active explosions in finale, got ${activeExplosions.length}`);
  assert.ok(
    finaleMid.explosions.some((ex) => ex.active && ex.center.z < 0),
    'Expected active North-side explosion during finale'
  );
  assert.ok(
    finaleMid.explosions.some((ex) => ex.active && ex.center.z > 0),
    'Expected active South-side explosion during finale'
  );
});
