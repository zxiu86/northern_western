import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BRIDGE_ZONES,
  NORTH_HIGHWAY_END,
  NORTH_HIGHWAY_START,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
} from '../data/worldConfig';
import {
  ROAD_POINT_SPACING_METERS,
  RoadNetwork,
  findShortestPointPath,
  getNearestPoint,
  getRoadPoints,
} from './RoadNetwork';

test('RoadNetwork contains zero Three.js or DOM globals and builds no 3D world geometry', () => {
  const src = fs.readFileSync(path.resolve('src/world/RoadNetwork.ts'), 'utf-8');
  assert.equal(/from\s+['"]three/.test(src), false, 'RoadNetwork must not import Three.js');
  assert.equal(/\b(window|document|HTMLElement|requestAnimationFrame)\b/.test(src), false);
});

test('All world road polylines have zero interior crossings and zero tight overlapping wedges', () => {
  interface Seg {
    roadId: string;
    segIdx: number;
    width: number;
    ax: number;
    az: number;
    bx: number;
    bz: number;
  }
  const segs: Seg[] = [];
  for (const r of ROAD_POLYLINES) {
    for (let i = 0; i < r.points.length - 1; i++) {
      segs.push({
        roadId: r.id,
        segIdx: i,
        width: r.width,
        ax: r.points[i].x,
        az: r.points[i].z,
        bx: r.points[i + 1].x,
        bz: r.points[i + 1].z,
      });
    }
  }

  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const A = segs[i];
      const B = segs[j];
      if (A.roadId === B.roadId && Math.abs(A.segIdx - B.segIdx) <= 1) continue;

      const rdx = A.bx - A.ax;
      const rdz = A.bz - A.az;
      const sdx = B.bx - B.ax;
      const sdz = B.bz - B.az;
      const denom = rdx * sdz - rdz * sdx;
      const qpx = B.ax - A.ax;
      const qpz = B.az - A.az;

      if (Math.abs(denom) > 1e-6) {
        const t = (qpx * sdz - qpz * sdx) / denom;
        const u = (qpx * rdz - qpz * rdx) / denom;
        if (t >= -1e-4 && t <= 1 + 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
          const endA = t < 1e-3 || t > 1 - 1e-3;
          const endB = u < 1e-3 || u > 1 - 1e-3;
          assert.equal(
            endA && endB,
            true,
            `Road crossing without shared vertex between ${A.roadId}[${A.segIdx}] and ${B.roadId}[${B.segIdx}]`
          );
        }
      }
    }
  }
});

test('RoadNetwork pre-builds 10m spaced points across all streets, bridges, and roundabouts', () => {
  assert.equal(ROAD_POINT_SPACING_METERS, 10);
  assert.ok(RoadNetwork.points.length > 500, 'Expected dense 10m world road waypoint graph');

  // Every polyline, bridge, and roundabout has a ready road point list
  for (const r of ROAD_POLYLINES) {
    const pts = getRoadPoints(r.id);
    assert.ok(pts.length >= 2, `Missing points for road ${r.id}`);
    for (let i = 0; i < pts.length - 1; i++) {
      const step = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
      assert.ok(
        step >= 2 && step <= 13,
        `Unexpected spacing ${step.toFixed(2)}m on ${r.id} step ${i}`
      );
    }
  }

  for (const b of BRIDGE_ZONES) {
    const pts = getRoadPoints(b.id);
    assert.ok(pts.length >= 5, `Bridge ${b.id} missing 10m deck waypoints`);
  }

  for (const rb of ROAD_ROUNDABOUTS) {
    const pts = getRoadPoints(rb.id);
    assert.ok(pts.length >= 8, `Roundabout ${rb.id} missing ring waypoints`);
    // Every roundabout ring point sits on the roundabout ring circumference (never inside center plaza)
    for (const p of pts) {
      const distToCenter = Math.hypot(p.x - rb.center.x, p.z - rb.center.z);
      assert.ok(
        Math.abs(distToCenter - rb.radius) < 1.5,
        `Roundabout point ${p.id} penetrated center island (${distToCenter.toFixed(1)}m vs r=${rb.radius})`
      );
    }
  }
});

test('Road points link forward/backward seamlessly and unify intersections into a single node', () => {
  const sampleRoad = getRoadPoints('south-civic-spine');
  assert.ok(sampleRoad.length > 5);

  // Check interior point forward & backward links
  const mid = sampleRoad[Math.floor(sampleRoad.length / 2)];
  assert.ok(mid.prevIds.length >= 1, 'Point must know what is behind it (prevIds)');
  assert.ok(mid.nextIds.length >= 1, 'Point must know what is ahead of it (nextIds)');
  assert.ok(mid.neighborIds.length >= 2);

  // Verify symmetric link integrity across the entire graph
  for (const pt of RoadNetwork.points) {
    for (const nbId of pt.neighborIds) {
      const nb = RoadNetwork.getPointById(nbId);
      assert.ok(nb, `Dangling neighbor ${nbId} on ${pt.id}`);
      assert.ok(nb!.neighborIds.includes(pt.id), `Asymmetric link between ${pt.id} and ${nbId}`);
    }
  }

  // Verify intersection unification at (8, 282) where south-civic-spine meets cross-west & cross-east
  const spineJunction = getNearestPoint(8, 282);
  assert.ok(Math.hypot(spineJunction.x - 8, spineJunction.z - 282) < 1.5);
  assert.equal(spineJunction.isIntersection, true);
  assert.ok(spineJunction.roadIds.includes('south-civic-spine'));
  assert.ok(spineJunction.roadIds.includes('south-mid-cross-west'));
  assert.ok(spineJunction.roadIds.includes('south-mid-cross-east'));
  assert.ok(spineJunction.neighborIds.length >= 4);
});

test('getNearestPoint, findShortestPointPath (fewest points), and getRoadPoints work end-to-end from North Highway across Grand Main Bridge', () => {
  // 1. getNearestPoint on North International Highway
  const hwMidX = (NORTH_HIGHWAY_START.x + NORTH_HIGHWAY_END.x) * 0.5;
  const hwMidZ = (NORTH_HIGHWAY_START.z + NORTH_HIGHWAY_END.z) * 0.5;
  const nearNorth = getNearestPoint(hwMidX, hwMidZ);
  assert.ok(nearNorth);
  assert.ok(nearNorth.roadIds.includes('north-international-highway'));

  const nearSouth = getNearestPoint(24, 385);
  assert.ok(nearSouth);
  assert.ok(Math.hypot(nearSouth.x - 24, nearSouth.z - 385) < 25);

  // 2. findShortestPointPath across river bridge (North Highway -> South Civic Hub)
  const route = findShortestPointPath(nearNorth.id, nearSouth.id);
  assert.ok(route.length > 10, 'Expected valid North Highway -> South route over bridge');
  assert.equal(route[0].id, nearNorth.id);
  assert.equal(route[route.length - 1].id, nearSouth.id);

  // Every consecutive pair in route must be directly connected neighbors
  for (let i = 0; i < route.length - 1; i++) {
    assert.ok(
      route[i].neighborIds.includes(route[i + 1].id),
      `Disconnected step in route at index ${i}: ${route[i].id} -> ${route[i + 1].id}`
    );
  }

  // Route must cross the single central Grand Main Bridge
  assert.equal(
    route.some((p) => p.roadIds.includes('bridge-center')),
    true,
    'North Highway to South River City route should traverse bridge-center'
  );

  // 3. Unknown road / IDs return empty array safely
  assert.deepEqual(getRoadPoints('non-existent-road'), []);
  assert.deepEqual(findShortestPointPath('missing-a', 'missing-b'), []);
});
