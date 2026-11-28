import * as THREE from 'three';
import { BRIDGE_ZONES } from '../data/worldConfig';

export interface BridgesBuildResult {
  group: THREE.Group;
  setShowProtectedZones: (visible: boolean) => void;
  updateNight: (nightFactor: number) => void;
  dispose: () => void;
}

/**
 * Three Protected Bridges connecting North City and South City.
 * Non-buildable infrastructure owned exclusively by Core/World.
 */
export function createBridges(): BridgesBuildResult {
  const group = new THREE.Group();
  group.name = 'world-bridges';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const exclusionOverlays: THREE.Mesh[] = [];

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c9385', roughness: 0.85, metalness: 0.05 });
  const deckMat = new THREE.MeshStandardMaterial({ color: '#56595e', roughness: 0.78, metalness: 0.08 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#27303f', roughness: 0.35, metalness: 0.75 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: '#fef08a',
    emissive: '#f59e0b',
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });
  const zoneMat = new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const zoneBorderMat = new THREE.LineBasicMaterial({ color: '#f87171' });

  mats.push(stoneMat, deckMat, ironMat, lampMat, zoneMat, zoneBorderMat);

  for (const bridge of BRIDGE_ZONES) {
    const bGroup = new THREE.Group();
    bGroup.position.set(bridge.centerX, 0, 0);

    const w = bridge.deckWidth;
    const len = bridge.deckLength;

    // 1. Gently arched multi-segment roadway deck
    const archSegments = 7;
    const segLen = len / archSegments;
    const segGeo = new THREE.BoxGeometry(w, 0.55, segLen + 0.15);
    const curbGeo = new THREE.BoxGeometry(0.45, 0.78, segLen + 0.12);
    geos.push(segGeo, curbGeo);

    for (let i = 0; i < archSegments; i++) {
      const t = (i + 0.5) / archSegments; // 0..1
      const z = -len / 2 + t * len;
      const archY = 1.05 + Math.sin(t * Math.PI) * 1.35;
      const slope = Math.cos(t * Math.PI) * 0.14;

      const deckSeg = new THREE.Mesh(segGeo, deckMat);
      deckSeg.position.set(0, archY, z);
      deckSeg.rotation.x = -slope;
      deckSeg.castShadow = true;
      deckSeg.receiveShadow = true;
      bGroup.add(deckSeg);

      // Left & Right Stone Parapets
      for (const side of [-1, 1]) {
        const parapet = new THREE.Mesh(curbGeo, stoneMat);
        parapet.position.set(side * (w / 2 - 0.22), archY + 0.52, z);
        parapet.rotation.x = -slope;
        parapet.castShadow = true;
        bGroup.add(parapet);
      }
    }

    // 2. Riverbed Structural Piers
    const pierGeo = new THREE.BoxGeometry(w + 0.6, 3.8, 2.2);
    const capGeo = new THREE.BoxGeometry(w + 1.0, 0.4, 2.6);
    geos.push(pierGeo, capGeo);

    for (const pz of [-7.2, 7.2]) {
      const pier = new THREE.Mesh(pierGeo, stoneMat);
      pier.position.set(0, 0.1, pz);
      pier.castShadow = true;
      pier.receiveShadow = true;
      const cap = new THREE.Mesh(capGeo, stoneMat);
      cap.position.set(0, 2.0, pz);
      bGroup.add(pier, cap);
    }

    // 3. Decorative Arch Ironwork & Bridge Lamps
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 2.4, 8);
    const globeGeo = new THREE.SphereGeometry(0.22, 10, 10);
    geos.push(poleGeo, globeGeo);

    for (const lz of [-8.5, 0, 8.5]) {
      const t = (lz + len / 2) / len;
      const baseY = 1.05 + Math.sin(t * Math.PI) * 1.35 + 0.7;
      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(poleGeo, ironMat);
        pole.position.set(side * (w / 2 - 0.24), baseY + 1.1, lz);
        const globe = new THREE.Mesh(globeGeo, lampMat);
        globe.position.set(side * (w / 2 - 0.24), baseY + 2.35, lz);
        bGroup.add(pole, globe);
      }
    }

    // 4. Protected Exclusion Zone Overlay (hidden by default, toggleable in Settings)
    const ex = bridge.exclusionBounds;
    const exW = ex.maxX - ex.minX;
    const exD = ex.maxZ - ex.minZ;
    const zoneGeo = new THREE.PlaneGeometry(exW, exD);
    zoneGeo.rotateX(-Math.PI / 2);
    geos.push(zoneGeo);

    const zoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
    zoneMesh.position.set(0, 0.42, 0);
    zoneMesh.visible = false;
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(exW, 3.2, exD));
    geos.push(edges);
    const wire = new THREE.LineSegments(edges, zoneBorderMat);
    wire.position.set(0, 1.6, 0);
    zoneMesh.add(wire);

    bGroup.add(zoneMesh);
    exclusionOverlays.push(zoneMesh);

    group.add(bGroup);
  }

  return {
    group,
    setShowProtectedZones: (visible: boolean) => {
      for (const mesh of exclusionOverlays) {
        mesh.visible = visible;
      }
    },
    updateNight: (nightFactor: number) => {
      lampMat.emissiveIntensity = 0.35 + nightFactor * 2.1;
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
