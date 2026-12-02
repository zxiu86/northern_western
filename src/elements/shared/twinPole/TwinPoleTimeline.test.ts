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

test('Main bridge summit holds 5s stationary with 4 masked gesturing investors (5m apart), 4 guards behind, 4 luxury cars, and cigar smoke', () => {
  const fHoldStart = evaluateTwinPoleTimeline(13.5);
  const fHoldMid = evaluateTwinPoleTimeline(16.0);
  const fHoldEnd = evaluateTwinPoleTimeline(18.5);

  assert.equal(fHoldStart.scene.id, 'investors-hold');
  const drift5s = Math.hypot(
    fHoldEnd.camera.position.x - fHoldStart.camera.position.x,
    fHoldEnd.camera.position.y - fHoldStart.camera.position.y,
    fHoldEnd.camera.position.z - fHoldStart.camera.position.z
  );
  assert.ok(drift5s < 1e-6, `Investors 5s hold must stay stationary, drift=${drift5s}`);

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

  // Expressive hand gestures animate actively during the 5s stationary hold
  const pitchRange = [0, 1, 2, 3, 4, 5].map(
    (s) => evaluateTwinPoleTimeline(13.5 + s).investors[3].leftGesture.shoulderPitch
  );
  assert.ok(
    Math.max(...pitchRange) - Math.min(...pitchRange) > 0.35,
    'Investors must actively move & point hands during the 5s hold'
  );

  // Cigar smoker raises/lowers arm & emits smoke across sequence
  let minRaise = 1;
  let maxRaise = 0;
  let sawSmoke = false;
  for (let t = 13.5; t <= 24.5; t += 0.2) {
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
  // Police rise & hold
  const fPolStart = evaluateTwinPoleTimeline(28.0);
  const fPolHold = evaluateTwinPoleTimeline(31.5);
  const fPolRetract = evaluateTwinPoleTimeline(34.9);
  const fPolGone = evaluateTwinPoleTimeline(36.0);

  assert.equal(fPolStart.policeStation.visible, true);
  assert.ok(fPolStart.policeStation.offsetY < -8.0);
  assert.equal(fPolHold.policeStation.offsetY, 0);
  assert.ok(fPolHold.policeStation.hologramOpacity > 0.35 && fPolHold.policeStation.hologramOpacity < 0.7);
  assert.ok(fPolRetract.policeStation.offsetY < -1.0, 'Police Station sinks back underground when camera departs');
  assert.equal(fPolGone.policeStation.visible, false, 'Police Station disappears completely after retracting');

  // Verify semi-human angle (balanced elevation ~5.2m, ~22m horizontal, neither low nor high aerial)
  const pdx = fPolHold.camera.position.x - fPolHold.policeStation.position.x;
  const pdy = fPolHold.camera.position.y - fPolHold.policeStation.position.y;
  const pdz = fPolHold.camera.position.z - fPolHold.policeStation.position.z;
  assert.ok(Math.abs(pdy - POLICE_HOUSE_CAMERA_OFFSET.dy) < 1e-4);
  assert.ok(pdy >= 4.0 && pdy <= 7.0, `Expected semi-human camera height, got ${pdy}`);
  assert.ok(Math.hypot(pdx, pdz) >= 18.0 && Math.hypot(pdx, pdz) <= 26.0);

  // Adjacent LowPolyHouse rise, hold, retract & vanish
  const fHouseStart = evaluateTwinPoleTimeline(36.4);
  const fHouseHold = evaluateTwinPoleTimeline(40.0);
  const fHouseRetract = evaluateTwinPoleTimeline(43.2);
  const fHouseGone = evaluateTwinPoleTimeline(44.3);

  assert.equal(fHouseStart.house.visible, true);
  assert.ok(fHouseStart.house.offsetY < -6.0);
  assert.equal(fHouseHold.house.offsetY, 0);
  assert.ok(fHouseHold.house.hologramOpacity > 0.35 && fHouseHold.house.hologramOpacity < 0.7);
  assert.ok(fHouseRetract.house.offsetY < -1.0, 'House sinks back underground as camera departs');
  assert.equal(fHouseGone.house.visible, false, 'House disappears completely after retracting');

  const hdy = fHouseHold.camera.position.y - fHouseHold.house.position.y;
  assert.ok(Math.abs(hdy - POLICE_HOUSE_CAMERA_OFFSET.dy) < 1e-4);
});

test('Finale spawns sedan driving to Eastern Bridge checkpoint, then camera detaches and passes UNDER East, Main, and West bridges', () => {
  const fCarStart = evaluateTwinPoleTimeline(45.8);
  const fCarMid = evaluateTwinPoleTimeline(48.1);
  const fCarEnd = evaluateTwinPoleTimeline(51.6);

  assert.equal(fCarStart.checkpointCar.visible, true);
  // Car drives specifically along Eastern Bridge south approach (x near 490..515, NOT west -460 or center 20)
  assert.ok(fCarMid.checkpointCar.position.x > 460 && fCarMid.checkpointCar.position.x < 530);
  assert.ok(fCarMid.checkpointCar.speedMps > 6.0 && fCarMid.checkpointCar.speedMps < 16.0, 'Car moves at balanced moderate speed');
  // Advances North toward Eastern Bridge checkpoint (z decreases from ~166 toward ~98)
  assert.ok(fCarEnd.checkpointCar.position.z < fCarStart.checkpointCar.position.z - 25);
  assert.ok(fCarEnd.checkpointCar.wheelSpinRad > 50, 'Car wheels visibly spin while driving');

  // Camera passes cleanly UNDER all 3 bridges in order: East -> Main -> West
  const fUnderEast = evaluateTwinPoleTimeline(55.6);
  const fUnderMain = evaluateTwinPoleTimeline(61.5);
  const fUnderWest = evaluateTwinPoleTimeline(67.2);
  const fEnd = evaluateTwinPoleTimeline(TWIN_POLE_DURATION_SECONDS);

  // Under East Bridge: above water (-0.55), below girder bottom (+1.55)
  assert.ok(Math.hypot(fUnderEast.camera.position.x - 482.4, fUnderEast.camera.position.z - 39.1) < 3.0);
  assert.ok(fUnderEast.camera.position.y > -0.35 && fUnderEast.camera.position.y < 1.35);

  // Under Main Central Bridge: above water (-0.55), below raised central spine (+0.54)
  assert.ok(Math.hypot(fUnderMain.camera.position.x - 20.0, fUnderMain.camera.position.z - 9.87) < 2.0);
  assert.ok(fUnderMain.camera.position.y > -0.35 && fUnderMain.camera.position.y < 0.25);

  // Under West Bridge: above water (-0.55), below soffit (+2.89)
  assert.ok(Math.hypot(fUnderWest.camera.position.x - -460.0, fUnderWest.camera.position.z - -23.72) < 2.0);
  assert.ok(fUnderWest.camera.position.y > 0.0 && fUnderWest.camera.position.y < 2.4);

  assert.equal(fEnd.scene.id, 'river-under-bridges');
  assert.ok(fEnd.camera.position.x < -500);
});
