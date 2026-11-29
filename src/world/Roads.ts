import * as THREE from 'three';
import {
  BRIDGE_ZONES,
  Point2D,
  ROAD_POLYLINES,
  ROAD_ROUNDABOUTS,
  RoadPolylineDef,
  RoadTier,
} from '../data/worldConfig';
import { Core } from '../kernel/Core';

export interface RoadsBuildResult {
  group: THREE.Group;
  applyAppearance: (asphaltShade: number, islandGrassColor?: string) => void;
  setShowProtectedZones: (visible: boolean) => void;
  updateNight: (nightFactor: number) => void;
  dispose: () => void;
}

function createRoadAsphaltTexture(tier: RoadTier, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const baseHex = tier === 'arterial' ? '#2c323b' : tier === 'secondary' ? '#383f49' : '#474f59';
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    const grainBase = tier === 'arterial' ? 38 : tier === 'secondary' ? 48 : 62;
    for (let i = 0; i < 1800; i++) {
      const px = ((Math.sin(i * 19.31) * 43758.5) % 1 + 1) % 1 * 256;
      const py = ((Math.sin(i * 47.17) * 21893.7) % 1 + 1) % 1 * 256;
      const v = grainBase + (i % 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(px, py, 2, 2);
    }

    // Edge lines
    ctx.fillStyle = tier === 'local' ? 'rgba(203, 213, 225, 0.55)' : '#d9e2ec';
    ctx.fillRect(9, 0, tier === 'local' ? 3 : 4, 256);
    ctx.fillRect(243, 0, tier === 'local' ? 3 : 4, 256);

    // Center & lane markings matching bridge decks seamlessly
    if (tier === 'arterial') {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(123, 0, 3, 256);
      ctx.fillRect(130, 0, 3, 256);
      ctx.fillStyle = '#cbd5e1';
      for (let y = 12; y < 256; y += 64) {
        ctx.fillRect(68, y, 3, 34);
        ctx.fillRect(185, y, 3, 34);
      }
    } else if (tier === 'secondary') {
      ctx.fillStyle = '#e2e8f0';
      for (let y = 14; y < 256; y += 64) {
        ctx.fillRect(126, y, 4, 34);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function samplePolyline(points: Point2D[], stepDist = 12): Point2D[] {
  if (points.length < 2) return points;
  const out: Point2D[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / stepDist));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function buildRoadRibbonGeometry(
  def: RoadPolylineDef,
  yOffset: number
): { roadGeo: THREE.BufferGeometry; curbGeo: THREE.BufferGeometry; sampled: Point2D[] } {
  const sampled = samplePolyline(def.points, 12);
  const halfW = def.width / 2;
  const curbW = halfW + (def.tier === 'arterial' ? 1.0 : def.tier === 'secondary' ? 0.85 : 0.65);

  const roadPos: number[] = [];
  const roadUv: number[] = [];
  const roadIdx: number[] = [];

  const curbPos: number[] = [];
  const curbIdx: number[] = [];

  let accumDist = 0;

  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i];
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(sampled.length - 1, i + 1)];
    if (i > 0) {
      accumDist += Math.hypot(p.x - prev.x, p.z - prev.z);
    }

    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    const y = Core.geography.getGroundHeightAt(p.x, p.z) + yOffset;

    roadPos.push(
      p.x - nx * halfW, y, p.z - nz * halfW,
      p.x + nx * halfW, y, p.z + nz * halfW
    );
    roadUv.push(0, accumDist * 0.08, 1, accumDist * 0.08);

    curbPos.push(
      p.x - nx * curbW, y - 0.04, p.z - nz * curbW,
      p.x + nx * curbW, y - 0.04, p.z + nz * curbW
    );
  }

  for (let i = 0; i < sampled.length - 1; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    roadIdx.push(a, b, c, b, d, c);
    curbIdx.push(a, b, c, b, d, c);
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
  curbGeo.setIndex(curbIdx);
  curbGeo.computeVertexNormals();

  return { roadGeo, curbGeo, sampled };
}

export function createRoads(maxAnisotropy: number): RoadsBuildResult {
  const group = new THREE.Group();
  group.name = 'world-roads';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const arterialTex = createRoadAsphaltTexture('arterial', maxAnisotropy);
  const secondaryTex = createRoadAsphaltTexture('secondary', maxAnisotropy);
  const localTex = createRoadAsphaltTexture('local', maxAnisotropy);

  const arterialMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: arterialTex,
    roughness: 0.84,
    metalness: 0.03,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: secondaryTex,
    roughness: 0.86,
    metalness: 0.03,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const localMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: localTex,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.2,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const roundaboutSurfaceMat = new THREE.MeshStandardMaterial({
    color: '#323943',
    roughness: 0.85,
    metalness: 0.03,
    envMapIntensity: 0.22,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#889087',
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.18,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: 0,
  });
  const islandMat = new THREE.MeshStandardMaterial({
    color: '#4e7845',
    roughness: 0.94,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const islandRimMat = new THREE.MeshStandardMaterial({
    color: '#889087',
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  mats.push(arterialMat, secondaryMat, localMat, roundaboutSurfaceMat, curbMat, islandMat, islandRimMat);

  const lampPositions: Array<{ x: number; y: number; z: number }> = [];

  // 1. Hierarchical Road Ribbons (Arterial -> Secondary -> Local Neighborhood Streets)
  for (const def of ROAD_POLYLINES) {
    const tierOffset = def.tier === 'arterial' ? 0.24 : def.tier === 'secondary' ? 0.21 : 0.17;
    const roadMat =
      def.tier === 'arterial' ? arterialMat : def.tier === 'secondary' ? secondaryMat : localMat;
    const { roadGeo, curbGeo, sampled } = buildRoadRibbonGeometry(def, tierOffset);
    geos.push(roadGeo, curbGeo);

    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    group.add(curbMesh, roadMesh);

    for (let i = 0; i < sampled.length - 1; i++) {
      if ((def.tier === 'arterial' && i % 3 === 0) || (def.tier === 'secondary' && i % 5 === 0)) {
        const a = sampled[i];
        const b = sampled[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 2) continue;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        const nx = -dz / segLen;
        const nz = dx / segLen;
        const side = i % 2 === 0 ? 1 : -1;
        const lx = mx + nx * (def.width / 2 + 1.45) * side;
        const lz = mz + nz * (def.width / 2 + 1.45) * side;
        const ly = Core.geography.getGroundHeightAt(lx, lz);
        lampPositions.push({ x: lx, y: ly, z: lz });
      }
    }
  }

  // 2. Roundabout Junctions + Landscaped Center Islands
  for (const rb of ROAD_ROUNDABOUTS) {
    const cy = Core.geography.getGroundHeightAt(rb.center.x, rb.center.z) + 0.27;
    const innerR = Math.max(4, rb.radius - rb.roadWidth * 0.52);
    const outerR = rb.radius + rb.roadWidth * 0.52;

    const ringGeo = new THREE.RingGeometry(innerR, outerR, 48);
    ringGeo.rotateX(-Math.PI / 2);
    geos.push(ringGeo);
    const ringMesh = new THREE.Mesh(ringGeo, roundaboutSurfaceMat);
    ringMesh.position.set(rb.center.x, cy, rb.center.z);
    ringMesh.receiveShadow = true;
    group.add(ringMesh);

    const curbRingGeo = new THREE.RingGeometry(innerR - 0.85, outerR + 0.85, 48);
    curbRingGeo.rotateX(-Math.PI / 2);
    geos.push(curbRingGeo);
    const curbRing = new THREE.Mesh(curbRingGeo, curbMat);
    curbRing.position.set(rb.center.x, cy - 0.04, rb.center.z);
    curbRing.receiveShadow = true;
    group.add(curbRing);

    if (rb.hasIslandPlaza) {
      const islandRimGeo = new THREE.CylinderGeometry(innerR + 0.25, innerR + 0.45, 0.34, 40);
      const islandGeo = new THREE.CylinderGeometry(innerR - 0.45, innerR - 0.25, 0.54, 40);
      geos.push(islandRimGeo, islandGeo);

      const islandRim = new THREE.Mesh(islandRimGeo, islandRimMat);
      islandRim.position.set(rb.center.x, cy + 0.14, rb.center.z);
      islandRim.receiveShadow = true;

      const island = new THREE.Mesh(islandGeo, islandMat);
      island.position.set(rb.center.x, cy + 0.28, rb.center.z);
      island.receiveShadow = true;
      group.add(islandRim, island);
    }
  }

  // 3. Instanced Street Lamps along Arterials & Collectors
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.3,
    roughness: 0.2,
  });
  mats.push(lampBulbMat);

  if (lampPositions.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 5.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#27303f', roughness: 0.4, metalness: 0.7 });
    const bulbGeo = new THREE.SphereGeometry(0.32, 8, 8);
    geos.push(poleGeo, bulbGeo);
    mats.push(poleMat);

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampPositions.length);
    const dummy = new THREE.Object3D();

    lampPositions.forEach((lp, idx) => {
      dummy.position.set(lp.x, lp.y + 2.6, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(lp.x, lp.y + 5.35, lp.z);
      dummy.updateMatrix();
      bulbs.setMatrixAt(idx, dummy.matrix);
    });

    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    group.add(poles, bulbs);
  }

  // 4. Optional Protected Bridge Exclusion Zone Wireframe Overlays (Settings toggle)
  const zoneGroup = new THREE.Group();
  zoneGroup.name = 'bridge-exclusion-overlays';
  zoneGroup.visible = false;
  const zoneMat = new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const zoneBorderMat = new THREE.LineBasicMaterial({ color: '#f87171' });
  mats.push(zoneMat, zoneBorderMat);

  for (const b of BRIDGE_ZONES) {
    const planeGeo = new THREE.PlaneGeometry(b.deckWidth + 8, b.deckLength + 8);
    planeGeo.rotateX(-Math.PI / 2);
    const boxEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(b.deckWidth + 8, 12, b.deckLength + 8));
    geos.push(planeGeo, boxEdges);

    const mesh = new THREE.Mesh(planeGeo, zoneMat);
    mesh.position.set(b.centerX, b.deckElevation + 0.5, b.centerZ);
    mesh.rotation.y = b.rotationY;

    const wire = new THREE.LineSegments(boxEdges, zoneBorderMat);
    wire.position.y = 6;
    mesh.add(wire);
    zoneGroup.add(mesh);
  }
  group.add(zoneGroup);

  const baseRoundaboutColor = new THREE.Color('#323943');

  return {
    group,
    applyAppearance: (asphaltShade: number, islandGrassColor?: string) => {
      const shade = Math.max(0.5, Math.min(1.5, asphaltShade));
      arterialMat.color.setRGB(shade, shade, shade);
      secondaryMat.color.setRGB(shade, shade, shade);
      localMat.color.setRGB(shade, shade, shade);
      roundaboutSurfaceMat.color.copy(baseRoundaboutColor).multiplyScalar(shade);
      if (islandGrassColor) {
        islandMat.color.set(islandGrassColor);
      }
    },
    setShowProtectedZones: (visible: boolean) => {
      zoneGroup.visible = visible;
    },
    updateNight: (nightFactor: number) => {
      lampBulbMat.emissiveIntensity = 0.25 + nightFactor * 2.3;
    },
    dispose: () => {
      arterialTex.dispose();
      secondaryTex.dispose();
      localTex.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
