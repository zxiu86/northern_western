import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIDGE_ZONES,
  ROAD_ROUNDABOUTS,
  getRiverBankHalfWidth,
  getRiverCenterZ,
} from '../data/worldConfig';
import { computeRoadLampPlacements } from './RoadFurniturePlanner';

test('computeRoadLampPlacements places spaced roadside lamps avoiding river, bridges, roundabouts, and overlaps', () => {
  const lamps = computeRoadLampPlacements({
    spacingMeters: 54,
    minLampSpacing: 26,
    getGroundHeight: () => 1.4,
  });

  assert.ok(lamps.length >= 25 && lamps.length <= 180, `Expected 25..180 lamps, got ${lamps.length}`);

  for (let i = 0; i < lamps.length; i++) {
    const lamp = lamps[i];
    assert.ok(Number.isFinite(lamp.x) && Number.isFinite(lamp.y) && Number.isFinite(lamp.z));
    assert.ok(Number.isFinite(lamp.rotY));

    // Must not sit inside river channel
    const riverDist = Math.abs(lamp.z - getRiverCenterZ(lamp.x));
    assert.ok(
      riverDist >= getRiverBankHalfWidth(lamp.x) + 5.9,
      `Lamp ${i} too close to river (${riverDist.toFixed(2)}m)`
    );

    // Must not sit inside bridge exclusion zones
    for (const bz of BRIDGE_ZONES) {
      const bnd = bz.exclusionBounds;
      const inside =
        lamp.x >= bnd.minX - 5.9 &&
        lamp.x <= bnd.maxX + 5.9 &&
        lamp.z >= bnd.minZ - 5.9 &&
        lamp.z <= bnd.maxZ + 5.9;
      assert.equal(inside, false, `Lamp ${i} overlaps bridge exclusion ${bz.id}`);
    }

    // Must not sit inside roundabouts
    for (const rb of ROAD_ROUNDABOUTS) {
      const d = Math.hypot(lamp.x - rb.center.x, lamp.z - rb.center.z);
      assert.ok(
        d >= rb.radius + rb.roadWidth * 0.5 + 4.9,
        `Lamp ${i} too close to roundabout ${rb.id}`
      );
    }

    // Minimum spacing between lamps
    for (let j = i + 1; j < lamps.length; j++) {
      const other = lamps[j];
      const d = Math.hypot(lamp.x - other.x, lamp.z - other.z);
      assert.ok(d >= 25.9, `Lamps ${i} and ${j} too close (${d.toFixed(2)}m)`);
    }
  }
});

test('computeRoadLampPlacements is deterministic across repeated invocations', () => {
  const first = computeRoadLampPlacements({ getGroundHeight: () => 2.0 });
  const second = computeRoadLampPlacements({ getGroundHeight: () => 2.0 });
  assert.deepEqual(first, second);
});
