import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ROAD_POLYLINES, getTerrainGroundHeight } from '../data/worldConfig';
import {
  DISTRICT_BY_ID,
  SOUTH_DISTRICTS,
  findStrictDistrictAtPoint,
  getDistrictAtPoint,
  getSouthOuterCrescentZAtX,
  pointInPolygon,
} from './DistrictDefinitions';
import {
  FRONT_GATE_LOCAL_AXIS,
  computeFrontGateEmergenceCamera,
  getDefaultHouseGroupLayout,
  relocateDynamicHouseGroup,
  relocateHouseCluster,
  solveFrontGateOrientation,
} from './HouseGateSolver';

test('DistrictDefinitions and HouseGateSolver keep zero Three.js or DOM imports', () => {
  for (const rel of ['src/world/DistrictDefinitions.ts', 'src/world/HouseGateSolver.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(src.includes("from 'three'"), false, `${rel} must not import three`);
    assert.equal(/\b(window|document)\b/.test(src), false, `${rel} must not touch DOM`);
  }
});

test('South city is partitioned into exact 8 named road-bounded districts including 3 roadless southern-end zones', () => {
  assert.equal(SOUTH_DISTRICTS.length, 8);
  const expectedIds = [
    'river-district',
    'left-wing-district',
    'west-central-district',
    'east-central-district',
    'right-wing-district',
    'south-end-west',
    'south-end-center',
    'south-end-east',
  ];
  assert.deepEqual(
    SOUTH_DISTRICTS.map((d) => d.id),
    expectedIds
  );

  // Verify each district's center resolves back to itself
  for (const d of SOUTH_DISTRICTS) {
    assert.ok(d.polygon.length >= 4, `District ${d.id} needs >=4 polygon vertices`);
    assert.equal(
      pointInPolygon(d.center.x, d.center.z, d.polygon),
      true,
      `District ${d.id} center (${d.center.x}, ${d.center.z}) must lie inside its polygon`
    );
    const hit = getDistrictAtPoint(d.center.x, d.center.z);
    assert.equal(hit.id, d.id, `Expected ${d.id} at (${d.center.x}, ${d.center.z}), got ${hit.id}`);
  }

  // Verify roadless southern-end districts truly have ZERO roads south of south-outer-crescent
  const southRoads = ROAD_POLYLINES.filter((r) => r.region === 'south');
  for (const road of southRoads) {
    for (const pt of road.points) {
      const crescentZ = getSouthOuterCrescentZAtX(pt.x);
      assert.ok(
        pt.z <= crescentZ + 2.5,
        `Road ${road.id} extends past south-outer-crescent at (${pt.x}, ${pt.z} > ${crescentZ})`
      );
    }
  }

  assert.equal(DISTRICT_BY_ID['south-end-west'].hasRoads, false);
  assert.equal(DISTRICT_BY_ID['south-end-center'].hasRoads, false);
  assert.equal(DISTRICT_BY_ID['south-end-east'].hasRoads, false);
  assert.equal(getDistrictAtPoint(-450, 620).id, 'south-end-west');
  assert.equal(getDistrictAtPoint(0, 650).id, 'south-end-center');
  assert.equal(getDistrictAtPoint(450, 620).id, 'south-end-east');
});

test('solveFrontGateOrientation aims local +Z front gate directly at the nearest street segment', () => {
  assert.deepEqual(FRONT_GATE_LOCAL_AXIS, { x: 0, y: 0, z: 1 });

  const samplePoints = [
    { x: -102, z: 76 },
    { x: -135, z: 295 },
    { x: 145, z: 320 },
    { x: -420, z: 290 },
    { x: 465, z: 315 },
    { x: 15, z: 655 },
  ];

  for (const pt of samplePoints) {
    const res = solveFrontGateOrientation(pt.x, pt.z, 'south');
    const dirX = res.streetPoint.x - pt.x;
    const dirZ = res.streetPoint.z - pt.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const dot = (dirX / len) * res.frontNormal.x + (dirZ / len) * res.frontNormal.z;
    assert.ok(
      dot > 0.999,
      `Front gate at (${pt.x}, ${pt.z}) missed nearest street ${res.nearestRoadId}: dot=${dot}`
    );
  }
});

test('relocateHouseCluster moves all 10 houses into any district, re-orients front gates, and fits inside emergence camera', () => {
  const def = getDefaultHouseGroupLayout();
  assert.equal(def.mode, 'default');
  assert.equal(def.districtId, 'river-district');
  assert.equal(def.houses.length, 10);

  const testTargets: Array<{ x: number; z: number; expectedDistrict: string }> = [
    { x: -120, z: 335, expectedDistrict: 'west-central-district' },
    { x: 145, z: 345, expectedDistrict: 'east-central-district' },
    { x: 470, z: 315, expectedDistrict: 'right-wing-district' },
    { x: 10, z: 655, expectedDistrict: 'south-end-center' },
  ];

  for (const tgt of testTargets) {
    const moved = relocateHouseCluster(tgt.x, tgt.z);
    assert.equal(moved.mode, 'relocated');
    assert.equal(moved.houses.length, 10);
    assert.equal(
      moved.districtId,
      tgt.expectedDistrict,
      `Expected ${tgt.expectedDistrict} around (${tgt.x}, ${tgt.z}), got ${moved.districtId}`
    );

    // Every house sits flush on terrain and faces its nearest street
    for (const h of moved.houses) {
      const ground = getTerrainGroundHeight(h.x, h.z);
      assert.ok(Math.abs(h.y - ground) < 0.05);
      const dx = h.streetPoint.x - h.x;
      const dz = h.streetPoint.z - h.z;
      const len = Math.hypot(dx, dz) || 1;
      const dot = (dx / len) * Math.sin(h.yaw) + (dz / len) * Math.cos(h.yaw);
      assert.ok(dot > 0.999, `House #${h.index} gate orientation off at (${h.x}, ${h.z})`);
    }

    // Emergence camera stands on the front-gate side and keeps all 10 houses inside the 16:9 FOV
    const cam = computeFrontGateEmergenceCamera(moved.houses, 16 / 9);
    const camDx = cam.target.x - cam.position.x;
    const camDy = cam.target.y - cam.position.y;
    const camDz = cam.target.z - cam.position.z;
    const camLen = Math.hypot(camDx, camDy, camDz) || 1;
    const fwdX = camDx / camLen;
    const fwdZ = camDz / camLen;
    // Camera looks toward houses (roughly opposite to frontNormal)
    const lookDotFront = fwdX * cam.frontNormal.x + fwdZ * cam.frontNormal.z;
    assert.ok(
      lookDotFront < -0.85,
      `Emergence camera should face front gates cleanly, got dot=${lookDotFront}`
    );

    // Project every house onto camera view axes to verify all 10 sit comfortably inside frame
    const vFov = (cam.fov * Math.PI) / 180;
    const tanHalfH = Math.tan(vFov / 2) * (16 / 9);
    // Horizontal camera right vector = cross(fwd, up) in XZ -> (-fwdZ, fwdX)
    const fLenXZ = Math.hypot(fwdX, fwdZ) || 1;
    const rx = -fwdZ / fLenXZ;
    const rz = fwdX / fLenXZ;

    for (const h of moved.houses) {
      const vx = h.x - cam.position.x;
      const vy = h.y - cam.position.y;
      const vz = h.z - cam.position.z;
      const depth = vx * (camDx / camLen) + vy * (camDy / camLen) + vz * (camDz / camLen);
      assert.ok(depth > 25, `House #${h.index} behind or too close to camera (depth=${depth})`);
      const lateral = Math.abs(vx * rx + vz * rz);
      assert.ok(
        lateral < depth * tanHalfH * 0.96,
        `House #${h.index} clipped horizontally at lateral=${lateral}, max=${depth * tanHalfH}`
      );
    }
  }
});

test('findStrictDistrictAtPoint strictly rejects non-district coordinates and river-north zones', () => {
  assert.equal(findStrictDistrictAtPoint(-740, 450), null);
  assert.equal(findStrictDistrictAtPoint(745, 450), null);
  assert.equal(findStrictDistrictAtPoint(0, 765), null);
  assert.equal(findStrictDistrictAtPoint(0, -200), null);
  assert.equal(findStrictDistrictAtPoint(145, 345)?.id, 'east-central-district');
  assert.equal(findStrictDistrictAtPoint(15, 650)?.id, 'south-end-center');
});

test('relocateDynamicHouseGroup moves 15 houses cleanly into south-end-center and rejects non-district drop', () => {
  const members = Array.from({ length: 15 }, (_, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    return {
      elementId: `house-dyn-${idx + 1}`,
      x: 110 + col * 24,
      z: 270 + row * 24,
      width: 14,
      depth: 12,
      region: 'south' as const,
    };
  });

  const movedValid = relocateDynamicHouseGroup(
    'grp-test-15',
    'Dynamic 15',
    members,
    15,
    650,
    { snapClearOfRoads: true }
  );

  assert.equal(movedValid.validPlacement, true);
  assert.equal(movedValid.houseCount, 15);
  assert.equal(movedValid.districtId, 'south-end-center');
  assert.equal(movedValid.members.length, 15);

  for (const m of movedValid.members) {
    assert.equal(m.clear, true);
    assert.equal(m.districtId, 'south-end-center');
    const dx = m.streetPoint.x - m.x;
    const dz = m.streetPoint.z - m.z;
    const len = Math.hypot(dx, dz) || 1;
    const dot = (dx / len) * Math.sin(m.yaw) + (dz / len) * Math.cos(m.yaw);
    assert.ok(dot > 0.999, `House ${m.elementId} gate orientation off after 15-house move`);
  }

  const movedRejected = relocateDynamicHouseGroup(
    'grp-test-15',
    'Dynamic 15',
    members,
    -740,
    450,
    { snapClearOfRoads: false }
  );
  assert.equal(movedRejected.validPlacement, false);
  assert.ok(movedRejected.rejectionReason && movedRejected.rejectionReason.length > 0);
});

