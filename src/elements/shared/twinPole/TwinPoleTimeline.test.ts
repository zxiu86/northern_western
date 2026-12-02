import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  POLICE_HOUSE_CAMERA_OFFSET,
  TWIN_POLE_DURATION_SECONDS,
  TWIN_POLE_LANDMARKS,
  evaluateTwinPoleTimeline,
} from './TwinPoleTimeline';

test('TwinPoleTimeline module is pure TS without Three.js or DOM globals', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/elements/shared/twinPole/TwinPoleTimeline.ts'),
    'utf8'
  );
  assert.equal(/from ['"]three['"]/.test(src), false);
  assert.equal(/\bdocument\b|\bwindow\b/.test(src), false);
});

test('Opening beat stays centered above world midpoint (x=0, z=0) and completely stationary for 8 seconds', () => {
  const f0 = evaluateTwinPoleTimeline(0);
  const f4 = evaluateTwinPoleTimeline(4.0);
  const f8 = evaluateTwinPoleTimeline(8.0);

  assert.equal(f0.scene.id, 'aerial-poles');
  assert.ok(f0.camera.position.y >= 1500, `Expected high centered sky height, got ${f0.camera.position.y}`);
  assert.ok(Math.hypot(f0.camera.position.x, f0.camera.position.z) < 1.0);
  assert.equal(f0.camera.target.x, 0);
  assert.equal(f0.camera.target.y, 0);
  assert.equal(f0.camera.target.z, 0);

  const drift8s = Math.hypot(
    f8.camera.position.x - f0.camera.position.x,
    f8.camera.position.y - f0.camera.position.y,
    f8.camera.position.z - f0.camera.position.z
  );
  assert.ok(drift8s < 1e-6, `Opening 8s must remain stationary, drift=${drift8s}`);
  assert.deepEqual(f4.camera, f0.camera);
  assert.equal(f0.investorsVisible, false);
  assert.equal(f0.policeStation.visible, false);
  assert.equal(f0.house.visible, false);
});

test('Second 8 triggers 3s North Pole overflight, 3s South Pole overflight, and 6s mid-air glide between poles without touching ground', () => {
  const fNorth = evaluateTwinPoleTimeline(11.0);
  const fSouth = evaluateTwinPoleTimeline(14.0);

  assert.equal(evaluateTwinPoleTimeline(9.5).scene.id, 'north-pole-sweep');
  assert.ok(fNorth.camera.position.z < -220, `Expected camera over North Pole at 11s, got z=${fNorth.camera.position.z}`);
  assert.ok(fNorth.camera.position.y >= 150);

  assert.equal(evaluateTwinPoleTimeline(12.5).scene.id, 'south-pole-sweep');
  assert.ok(fSouth.camera.position.z > 220, `Expected camera over South Pole at 14s, got z=${fSouth.camera.position.z}`);
  assert.ok(fSouth.camera.position.y >= 150);

  // 14.0 -> 20.0 (6s): continuously airborne between both poles (never descending to ground)
  for (let t = 14.0; t <= 20.0; t += 0.25) {
    const f = evaluateTwinPoleTimeline(t);
    assert.ok(
      f.camera.position.y >= 92.0,
      `Mid-air 6s corridor must stay airborne at t=${t}, got y=${f.camera.position.y}`
    );
  }
  assert.equal(evaluateTwinPoleTimeline(17.0).scene.id, 'between-poles-aerial');
});

test('Main bridge summit holds 6s stationary from unobstructed inside-bridge angle with extended showcase (25s->46.2s), 4 guards, 4 cars, and cigar smoke', () => {
  const fHoldStart = evaluateTwinPoleTimeline(25.0);
  const fHoldMid = evaluateTwinPoleTimeline(28.0);
  const fHoldEnd = evaluateTwinPoleTimeline(31.0);

  assert.equal(fHoldStart.scene.id, 'investors-hold');
  const drift6s = Math.hypot(
    fHoldEnd.camera.position.x - fHoldStart.camera.position.x,
    fHoldEnd.camera.position.y - fHoldStart.camera.position.y,
    fHoldEnd.camera.position.z - fHoldStart.camera.position.z
  );
  assert.ok(drift6s < 1e-6, `Investors 6s hold must stay stationary, drift=${drift6s}`);

  // Unobstructed inside-bridge camera placement (clear of ±6.45m boulevard lampposts)
  const lateralOffset =
    (fHoldMid.camera.position.x - TWIN_POLE_LANDMARKS.bridgeCenter.x) *
      Math.sin(TWIN_POLE_LANDMARKS.bridgeRotationY) +
    (fHoldMid.camera.position.z - TWIN_POLE_LANDMARKS.bridgeCenter.z) *
      -Math.cos(TWIN_POLE_LANDMARKS.bridgeRotationY);
  assert.ok(Math.abs(lateralOffset) < 6.0, `Expected unobstructed inside-bridge lateral < 6m`);

  assert.equal(fHoldMid.investorsVisible, true);
  assert.equal(fHoldMid.investors.length, 4);
  assert.equal(fHoldMid.guards.length, 4);
  assert.equal(fHoldMid.cars.length, 4);

  const northCigar = fHoldMid.investors.find((i) => i.id === 'north-investor-cigar')!;
  const northBrief = fHoldMid.investors.find((i) => i.id === 'north-investor-briefcase')!;
  const southBrief = fHoldMid.investors.find((i) => i.id === 'south-investor-briefcase')!;
  const southPartner = fHoldMid.investors.find((i) => i.id === 'south-investor-partner')!;

  // Exact 2 briefcases + 1 Cuban cigar + distinct random pattern seeds per mask
  assert.equal(fHoldMid.investors.filter((i) => i.hasBriefcase).length, 2);
  assert.equal(fHoldMid.investors.filter((i) => i.hasCigar).length, 1);
  assert.equal(new Set(fHoldMid.investors.map((i) => i.maskPatternSeed)).size, 4);

  // Exact 5.0m distance between North and South investor pairs across Main Bridge
  const distPair1 = Math.hypot(
    northCigar.position.x - southBrief.position.x,
    northCigar.position.z - southBrief.position.z
  );
  const distPair2 = Math.hypot(
    northBrief.position.x - southPartner.position.x,
    northBrief.position.z - southPartner.position.z
  );
  assert.ok(Math.abs(distPair1 - 5.0) < 1e-4, `Expected 5.0m gap, got ${distPair1}`);
  assert.ok(Math.abs(distPair2 - 5.0) < 1e-4, `Expected 5.0m gap, got ${distPair2}`);

  // All 4 protection guard soldiers stand cleanly behind investors on bridge deck (y = 1.64)
  for (const g of fHoldMid.guards) {
    assert.ok(Math.abs(g.position.y - 1.64) < 1e-4);
    const distFromCenter = Math.hypot(
      g.position.x - TWIN_POLE_LANDMARKS.bridgeCenter.x,
      g.position.z - TWIN_POLE_LANDMARKS.bridgeCenter.z
    );
    assert.ok(distFromCenter >= 4.5 && distFromCenter <= 6.2, `Guard should stand behind investors`);
  }

  // Expressive hand gestures animate actively during the 6s stationary hold
  const pitchRange = [0, 1, 2, 3, 4, 5, 6].map(
    (s) => evaluateTwinPoleTimeline(25.0 + s).investors[3].leftGesture.shoulderPitch
  );
  assert.ok(
    Math.max(...pitchRange) - Math.min(...pitchRange) > 0.35,
    'Investors must actively move & point hands during the hold'
  );

  // Extended showcase continues smoothly through 46.2s with cigar smoke & raising/lowering
  assert.equal(evaluateTwinPoleTimeline(42.0).scene.id, 'investors-reverse');
  assert.equal(evaluateTwinPoleTimeline(42.0).investorsVisible, true);

  let minRaise = 1;
  let maxRaise = 0;
  let sawSmoke = false;
  for (let t = 25.0; t <= 46.0; t += 0.2) {
    const f = evaluateTwinPoleTimeline(t);
    const smoker = f.investors.find((i) => i.hasCigar)!;
    if (smoker.cigarRaise < minRaise) minRaise = smoker.cigarRaise;
    if (smoker.cigarRaise > maxRaise) maxRaise = smoker.cigarRaise;
    if (f.smokePuffs.some((p) => p.visible)) sawSmoke = true;
  }
  assert.ok(maxRaise > 0.95);
  assert.ok(minRaise < 0.05);
  assert.equal(sawSmoke, true);
});

test('Holographic blue Police Station & House use semi-human camera angle, rise cleanly, then retract underground and disappear', () => {
  // Police rise & hold (48.4 -> 55.2)
  const fPolStart = evaluateTwinPoleTimeline(48.4);
  const fPolHold = evaluateTwinPoleTimeline(51.8);
  const fPolRetract = evaluateTwinPoleTimeline(54.3);
  const fPolGone = evaluateTwinPoleTimeline(55.3);

  assert.equal(fPolStart.policeStation.visible, true);
  assert.ok(fPolStart.policeStation.offsetY < -8.0);
  assert.equal(fPolHold.policeStation.offsetY, 0);
  assert.ok(fPolHold.policeStation.hologramOpacity > 0.35 && fPolHold.policeStation.hologramOpacity < 0.7);
  assert.ok(fPolRetract.policeStation.offsetY < -1.0, 'Police Station sinks back underground when camera departs');
  assert.equal(fPolGone.policeStation.visible, false, 'Police Station disappears completely after retracting');

  // Verify semi-human angle (balanced elevation ~5.2m, ~22m horizontal)
  const pdx = fPolHold.camera.position.x - fPolHold.policeStation.position.x;
  const pdy = fPolHold.camera.position.y - fPolHold.policeStation.position.y;
  const pdz = fPolHold.camera.position.z - fPolHold.policeStation.position.z;
  assert.ok(Math.abs(pdy - POLICE_HOUSE_CAMERA_OFFSET.dy) < 1e-4);
  assert.ok(pdy >= 4.0 && pdy <= 7.0, `Expected semi-human camera height, got ${pdy}`);
  assert.ok(Math.hypot(pdx, pdz) >= 18.0 && Math.hypot(pdx, pdz) <= 26.0);

  // Adjacent LowPolyHouse rise, hold, retract & vanish (55.4 -> 62.0)
  const fHouseStart = evaluateTwinPoleTimeline(55.4);
  const fHouseHold = evaluateTwinPoleTimeline(58.8);
  const fHouseRetract = evaluateTwinPoleTimeline(61.4);
  const fHouseGone = evaluateTwinPoleTimeline(62.1);

  assert.equal(fHouseStart.house.visible, true);
  assert.ok(fHouseStart.house.offsetY < -6.0);
  assert.equal(fHouseHold.house.offsetY, 0);
  assert.ok(fHouseHold.house.position.z < -170, `Expected House on north-west-collector street, got z=${fHouseHold.house.position.z}`);
  assert.ok(fHouseHold.house.hologramOpacity > 0.35 && fHouseHold.house.hologramOpacity < 0.7);
  assert.ok(fHouseRetract.house.offsetY < -1.0, 'House sinks back underground as camera departs');
  assert.equal(fHouseGone.house.visible, false, 'House disappears completely after retracting');

  const hdy = fHouseHold.camera.position.y - fHouseHold.house.position.y;
  assert.ok(Math.abs(hdy - POLICE_HOUSE_CAMERA_OFFSET.dy) < 1e-4);
});

test('Finale spawns sedan on same street in front of House, camera follows smoothly to Eastern Bridge, then glides continuously under East, Main, and West bridges with zero pauses', () => {
  const fHouse = evaluateTwinPoleTimeline(58.8);
  const fCarSpawn = evaluateTwinPoleTimeline(61.0);
  const fCarChase = evaluateTwinPoleTimeline(63.8);
  const fCarMid = evaluateTwinPoleTimeline(70.8);
  const fCarEnd = evaluateTwinPoleTimeline(79.6);

  assert.equal(fCarSpawn.checkpointCar.visible, true);
  // Spawns right on north-west-collector street directly in front of the House plot (x=-84, z=-177 -> road z=-156.4)
  assert.ok(
    Math.abs(fCarSpawn.checkpointCar.position.x - fHouse.house.position.x) < 1.5,
    `Expected same-street X near ${fHouse.house.position.x}, got ${fCarSpawn.checkpointCar.position.x}`
  );
  assert.ok(
    Math.abs(fCarSpawn.checkpointCar.position.z - -156.4) < 1.5,
    `Expected north-west-collector street Z ~ -156.4, got ${fCarSpawn.checkpointCar.position.z}`
  );

  // Camera smoothly swings behind the car on the street and tracks East along North collector roads
  const distCamToCar = Math.hypot(
    fCarChase.camera.position.x - fCarChase.checkpointCar.position.x,
    fCarChase.camera.position.z - fCarChase.checkpointCar.position.z
  );
  assert.ok(distCamToCar > 6.0 && distCamToCar < 15.0, `Expected tight behind-car chase, got ${distCamToCar}`);

  // Balanced eastbound cruise along North collector road before curving to Eastern Bridge
  assert.ok(fCarMid.checkpointCar.speedMps > 20.0 && fCarMid.checkpointCar.speedMps < 48.0, 'Car drives at balanced cruise speed');
  assert.ok(fCarEnd.checkpointCar.position.x > 455 && fCarEnd.checkpointCar.position.x < 475);
  assert.ok(fCarEnd.checkpointCar.position.z < -35 && fCarEnd.checkpointCar.position.z > -60);
  assert.ok(fCarEnd.checkpointCar.wheelSpinRad > 500, 'Car wheels visibly spin along full route');

  // Continuous zero-stop river glide: camera passes cleanly UNDER all 3 bridges in order (East -> Main -> West)
  const fUnderEast = evaluateTwinPoleTimeline(82.28);
  const fUnderMain = evaluateTwinPoleTimeline(88.38);
  const fUnderWest = evaluateTwinPoleTimeline(94.70);
  const fEnd = evaluateTwinPoleTimeline(TWIN_POLE_DURATION_SECONDS);

  // Under East Bridge: above water (-0.55), below girder bottom (+1.55)
  assert.ok(Math.hypot(fUnderEast.camera.position.x - 482.43, fUnderEast.camera.position.z - 39.16) < 3.0);
  assert.ok(fUnderEast.camera.position.y > -0.35 && fUnderEast.camera.position.y < 1.35);

  // Under Main Central Bridge: above water (-0.55), below raised central spine (+0.54)
  assert.ok(Math.hypot(fUnderMain.camera.position.x - 20.0, fUnderMain.camera.position.z - 9.87) < 2.0);
  assert.ok(fUnderMain.camera.position.y > -0.35 && fUnderMain.camera.position.y < 0.25);

  // Under West Bridge: above water (-0.55), below soffit (+2.89)
  assert.ok(Math.hypot(fUnderWest.camera.position.x - -460.0, fUnderWest.camera.position.z - -23.72) < 2.0);
  assert.ok(fUnderWest.camera.position.y > 0.0 && fUnderWest.camera.position.y < 2.4);

  // Zero-stop invariant across river glide (81.2s -> 95.5s): no intermediate pause/stall points
  const speeds: number[] = [];
  for (let t = 81.2; t < 95.5; t += 0.25) {
    const a = evaluateTwinPoleTimeline(t).camera.position;
    const b = evaluateTwinPoleTimeline(t + 0.25).camera.position;
    speeds.push(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.25);
  }
  const meanSpeed = speeds.reduce((acc, s) => acc + s, 0) / speeds.length;
  const minSpeed = Math.min(...speeds);
  assert.ok(
    minSpeed >= meanSpeed * 0.7,
    `Under-bridge glide must be continuous without pauses (min=${minSpeed.toFixed(2)}, mean=${meanSpeed.toFixed(2)})`
  );

  assert.equal(fEnd.scene.id, 'river-under-bridges');
  assert.ok(fEnd.camera.position.x < -500);
});
