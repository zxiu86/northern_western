import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  ElementResourceTracker,
  countObjectMeshAndTriangleStats,
  enableCastReceiveShadows,
  markSharedResource,
  mergeStaticMeshesByMaterial,
} from '../elements/shared/materialUtils';
import { SpatialGrid } from '../kernel/SpatialGrid';
import { createDistricts } from './Districts';
import { createRoads } from './Roads';
import { createTerrain } from './Terrain';

test('SpatialGrid queries positive and negative coordinates cleanly without duplicates', () => {
  const grid = new SpatialGrid(140);
  grid.insert('a', -520, -410, 12);
  grid.insert('b', -480, -390, 150);
  grid.insert('c', 620, 540, 20);
  grid.insert('d', 0, 0, 8);

  const out: string[] = [];
  grid.queryRadius(-500, -400, 160, out);
  assert.deepEqual([...out].sort(), ['a', 'b']);

  grid.queryRadius(0, 0, 2000, out);
  assert.deepEqual([...out].sort(), ['a', 'b', 'c', 'd']);

  grid.remove('b');
  grid.queryRadius(-500, -400, 160, out);
  assert.deepEqual(out, ['a']);

  grid.clear();
  grid.queryRadius(0, 0, 2000, out);
  assert.equal(out.length, 0);
});

test('mergeStaticMeshesByMaterial preserves skipObjects, slot groups, InstancedMesh, and mixed indexed/non-indexed meshes', () => {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();

  const stoneMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#999999' }));
  const glassMat = tracker.trackMat(
    new THREE.MeshStandardMaterial({ color: '#88ccff', transparent: true, opacity: 0.35 })
  );

  // Shared geometry that must NOT be disposed when merged
  const sharedBox = markSharedResource(new THREE.BoxGeometry(1, 1, 1));
  let sharedDisposed = false;
  sharedBox.dispose = () => {
    sharedDisposed = true;
  };

  // Indexed boxes + non-indexed dodecahedrons sharing stoneMat
  for (let i = 0; i < 4; i++) {
    const box = new THREE.Mesh(i === 0 ? sharedBox : tracker.trackGeo(new THREE.BoxGeometry(1, 2, 1)), stoneMat);
    box.position.set(i * 3, 1, 0);
    root.add(box);
  }
  const dodeca = new THREE.Mesh(tracker.trackGeo(new THREE.DodecahedronGeometry(0.6, 0)), stoneMat);
  dodeca.position.set(12, 1.5, 0);
  root.add(dodeca);

  // Transparent glass panes (receiveShadow false, castShadow false via enableCastReceiveShadows)
  for (let i = 0; i < 2; i++) {
    const pane = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2, 1)), glassMat);
    pane.position.set(i * 2, 1.5, 2);
    root.add(pane);
  }

  // Animated pivot skipped from static merge
  const pivot = new THREE.Group();
  pivot.position.set(0, 3, 0);
  const blade1 = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.2, 1, 0.2)), stoneMat);
  const blade2 = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1, 0.2, 0.2)), stoneMat);
  pivot.add(blade1, blade2);
  root.add(pivot);

  // Empty vehicle slot marker group + InstancedMesh must remain intact
  const slotGroup = new THREE.Group();
  slotGroup.userData.isVehicleSlot = true;
  slotGroup.position.set(-4, 0, 2);
  root.add(slotGroup);

  const inst = new THREE.InstancedMesh(tracker.trackGeo(new THREE.BoxGeometry(0.4, 0.4, 0.4)), stoneMat, 3);
  root.add(inst);

  enableCastReceiveShadows(root);
  const preStats = countObjectMeshAndTriangleStats(root);
  assert.equal(preStats.meshCount, 10);

  const beforeBox = new THREE.Box3().setFromObject(root);
  const batches = mergeStaticMeshesByMaterial(root, { tracker, skipObjects: new Set([pivot]) });
  const afterBox = new THREE.Box3().setFromObject(root);

  assert.equal(batches, 2); // stoneMat batch + glassMat batch
  assert.equal(sharedDisposed, false, 'Shared geometry must never be disposed by merge');
  assert.equal(pivot.children.length, 2, 'Animated pivot children must stay separate');
  assert.ok(root.children.includes(slotGroup), 'Slot marker group must stay attached');
  assert.ok(root.children.includes(inst), 'InstancedMesh must remain unmerged');

  const postStats = countObjectMeshAndTriangleStats(root);
  assert.equal(postStats.meshCount, 5); // 2 merged + 2 pivot + 1 instanced
  assert.ok(beforeBox.min.distanceTo(afterBox.min) < 1e-4);
  assert.ok(beforeBox.max.distanceTo(afterBox.max) < 1e-4);

  tracker.disposeAll();
});

test('Terrain, Roads, and Districts build cleanly in headless worker mode with reduced poly/draw-call budgets', () => {
  const terrain = createTerrain(1);
  const roads = createRoads(1);
  const districts = createDistricts(1);

  const terrainStats = countObjectMeshAndTriangleStats(terrain.group);
  const roadStats = countObjectMeshAndTriangleStats(roads.group);
  const districtStats = countObjectMeshAndTriangleStats(districts.group);

  assert.ok(terrainStats.triangleEstimate < 30000, `Expected terrain tris < 30k, got ${terrainStats.triangleEstimate}`);
  assert.ok(roadStats.meshCount <= 25, `Expected merged road meshCount <= 25, got ${roadStats.meshCount}`);

  let instancedRoadLampMeshes = 0;
  roads.group.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      instancedRoadLampMeshes += 1;
    }
  });
  assert.equal(instancedRoadLampMeshes, 3, 'Streetlamps should use 3 InstancedMesh batches (poles, arms, luminaires)');

  let instancedTreeMeshes = 0;
  districts.group.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      instancedTreeMeshes += 1;
    }
  });
  assert.equal(instancedTreeMeshes, 12, 'Trees should be partitioned into 4 spatial quadrants × 3 InstancedMesh layers');
  assert.ok(districtStats.meshCount <= 20, `Expected districts meshCount <= 20, got ${districtStats.meshCount}`);

  terrain.dispose();
  roads.dispose();
  districts.dispose();
});
