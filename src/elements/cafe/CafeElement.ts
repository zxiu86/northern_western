import * as THREE from 'three';
import { ElementContext, ElementInstance, ElementManifest, EnvironmentUpdateState } from '../../api/APIContract';
import {
  ElementResourceTracker,
  createPlasterBumpTexture,
  createSignTexture,
  createStripedAwningTexture,
  enableCastReceiveShadows,
} from '../shared/materialUtils';

/**
 * CafeElement — Self-Contained Architectural Cafe Plugin
 * ---------------------------------------------------------------------------
 * Demonstrates a complete plugin owning its geometry, procedural textures,
 * visible interior furnishings, outdoor seating patio, animated lantern &
 * rising steam wisps, day/night lighting response, and clean disposal.
 */
export function createCafeElement(manifest: ElementManifest): ElementInstance {
  const tracker = new ElementResourceTracker();
  const root = new THREE.Group();
  root.name = `element-${manifest.id}`;

  let lanternPivot: THREE.Group | null = null;
  let doorMesh: THREE.Mesh | null = null;
  let windowEmissiveMat: THREE.MeshStandardMaterial | null = null;
  let signMat: THREE.MeshStandardMaterial | null = null;
  let lanternBulbMat: THREE.MeshStandardMaterial | null = null;
  const steamWisps: Array<{ mesh: THREE.Mesh; phase: number; baseY: number }> = [];
  let isDoorHovered = false;
  let meshCount = 0;
  let triangleEstimate = 0;

  return {
    id: manifest.id,

    build(ctx: ElementContext): THREE.Group {
      const sizeScale = ctx.settings.size === 'large' ? 1.12 : ctx.settings.size === 'small' ? 0.88 : 1.0;
      const wallHex = ctx.settings.color || '#d8b48a';
      const accentHex = ctx.settings.accentColor || '#9a3412';

      const bumpMap = tracker.trackTex(createPlasterBumpTexture());
      const awningTex = tracker.trackTex(createStripedAwningTexture(accentHex, '#fef3c7'));
      const signTex = tracker.trackTex(
        createSignTexture(ctx.name, ctx.variant === 'waterfront' ? 'CORNICHE ROASTERY' : 'ARTISAN COFFEE', '#261810', '#fef3c7', '#f59e0b')
      );

      // Materials (varied roughness >= 0.25 between adjacent parts)
      const plinthMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#6b6761', roughness: 0.9, metalness: 0.05, bumpMap, bumpScale: 0.03 })
      );
      const wallMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: wallHex, roughness: 0.82, metalness: 0.02, bumpMap, bumpScale: 0.02 })
      );
      const woodMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#5c3a21', roughness: 0.65, metalness: 0.05 })
      );
      const roofMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#473024', roughness: 0.78, metalness: 0.08 })
      );
      const brassMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#d4a34a', roughness: 0.28, metalness: 0.85 })
      );
      const glassMat = tracker.trackMat(
        new THREE.MeshPhysicalMaterial({
          color: '#cfe8f3',
          roughness: 0.08,
          metalness: 0.05,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        })
      );
      windowEmissiveMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fde68a',
          emissive: '#f59e0b',
          emissiveIntensity: 0.35,
          roughness: 0.4,
        })
      );
      const awningMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#ffffff', map: awningTex, roughness: 0.72, side: THREE.DoubleSide })
      );
      signMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#ffffff',
          map: signTex,
          emissive: '#fbbf24',
          emissiveMap: signTex,
          emissiveIntensity: 0.25,
          roughness: 0.45,
        })
      );
      lanternBulbMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#fef08a',
          emissive: '#f59e0b',
          emissiveIntensity: 0.6,
          roughness: 0.2,
        })
      );

      const buildingGroup = new THREE.Group();

      // 1. Stone Plinth & Terrace Deck (bottom at y=0)
      const plinth = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.6, 0.3, 4.8)), plinthMat);
      plinth.position.set(0, 0.15, 0.3);
      buildingGroup.add(plinth);

      // Wooden outdoor patio deck in front (+Z is front facing street/river)
      const deck = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.4, 0.14, 1.8)), woodMat);
      deck.position.set(0, 0.23, 1.85);
      buildingGroup.add(deck);

      // 2. Main Cafe Structural Walls (recessed open front bay for visible interior)
      const backWall = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.2, 2.6, 0.25)), wallMat);
      backWall.position.set(0, 1.6, -1.75);
      buildingGroup.add(backWall);

      const leftWall = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.25, 2.6, 2.8)), wallMat);
      leftWall.position.set(-1.97, 1.6, -0.45);
      buildingGroup.add(leftWall);

      const rightWall = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.25, 2.6, 2.8)), wallMat);
      rightWall.position.set(1.97, 1.6, -0.45);
      buildingGroup.add(rightWall);

      // Front facade pillars + lintel framing entrance & storefront window
      const frontPillarL = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.32, 2.6, 0.28)), wallMat);
      frontPillarL.position.set(-1.94, 1.6, 0.88);
      buildingGroup.add(frontPillarL);

      const frontPillarMid = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.28, 2.6, 0.28)), wallMat);
      frontPillarMid.position.set(-0.55, 1.6, 0.88);
      buildingGroup.add(frontPillarMid);

      const frontPillarR = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.32, 2.6, 0.28)), wallMat);
      frontPillarR.position.set(1.94, 1.6, 0.88);
      buildingGroup.add(frontPillarR);

      const frontLintel = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.55, 0.3)), wallMat);
      frontLintel.position.set(0, 2.62, 0.88);
      buildingGroup.add(frontLintel);

      // Lower sill wall beneath large storefront window
      const windowSill = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.3, 0.68, 0.24)), woodMat);
      windowSill.position.set(0.68, 0.64, 0.88);
      buildingGroup.add(windowSill);

      // Transparent glass storefront window (showing interior!)
      const storeWindow = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.2, 1.38)), glassMat);
      storeWindow.position.set(0.68, 1.66, 0.9);
      storeWindow.renderOrder = 2;
      buildingGroup.add(storeWindow);

      // Side glowing arched/rectangular windows
      const sideWinGeo = tracker.trackGeo(new THREE.BoxGeometry(0.08, 1.1, 1.2));
      const sideWinL = new THREE.Mesh(sideWinGeo, windowEmissiveMat);
      sideWinL.position.set(-2.08, 1.65, -0.45);
      buildingGroup.add(sideWinL);

      const sideWinR = new THREE.Mesh(sideWinGeo, windowEmissiveMat);
      sideWinR.position.set(2.08, 1.65, -0.45);
      buildingGroup.add(sideWinR);

      // 3. Visible Interior Details (counter, espresso machine, warm hanging glow, indoor tables)
      const interiorFloor = new THREE.Mesh(
        tracker.trackGeo(new THREE.BoxGeometry(3.8, 0.08, 2.6)),
        tracker.trackMat(new THREE.MeshStandardMaterial({ color: '#8f6b4a', roughness: 0.7 }))
      );
      interiorFloor.position.set(0, 0.32, -0.42);
      buildingGroup.add(interiorFloor);

      // Espresso Bar Counter
      const counter = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.9, 0.9, 0.65)), woodMat);
      counter.position.set(0.55, 0.78, -1.05);
      buildingGroup.add(counter);

      // Espresso machine on counter
      const espressoBody = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.42, 0.4)), brassMat);
      espressoBody.position.set(0.75, 1.44, -1.05);
      buildingGroup.add(espressoBody);

      // Warm glowing interior back-bar light strip
      const interiorGlowBar = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.16, 0.12)), windowEmissiveMat);
      interiorGlowBar.position.set(0.4, 2.15, -1.55);
      buildingGroup.add(interiorGlowBar);

      // Indoor Table + 2 Chairs visible through storefront glass
      const indoorTableTop = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 16)), woodMat);
      indoorTableTop.position.set(0.65, 1.0, 0.15);
      buildingGroup.add(indoorTableTop);
      const indoorTableLeg = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.05, 0.08, 0.68, 10)), brassMat);
      indoorTableLeg.position.set(0.65, 0.66, 0.15);
      buildingGroup.add(indoorTableLeg);

      // Animated Entrance Door (pivoted at jamb)
      const doorGroup = new THREE.Group();
      doorGroup.position.set(-1.76, 0.32, 0.88);
      doorMesh = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(1.0, 1.98, 0.08)), woodMat);
      doorMesh.position.set(0.5, 0.99, 0);
      const doorGlass = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.6, 0.9, 0.1)), windowEmissiveMat);
      doorGlass.position.set(0.5, 1.32, 0);
      doorGroup.add(doorMesh, doorGlass);
      buildingGroup.add(doorGroup);

      // 4. Striped Slanted Awning
      const awningGeo = tracker.trackGeo(new THREE.BoxGeometry(4.15, 0.08, 1.15));
      const awning = new THREE.Mesh(awningGeo, awningMat);
      awning.position.set(0, 2.38, 1.45);
      awning.rotation.x = 0.28;
      buildingGroup.add(awning);

      // 5. Roof Structure + Trim + Rooftop Signboard
      const roof = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.5, 0.28, 3.35)), roofMat);
      roof.position.set(0, 3.04, -0.45);
      buildingGroup.add(roof);

      const parapet = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(4.62, 0.18, 3.48)), plinthMat);
      parapet.position.set(0, 3.22, -0.45);
      buildingGroup.add(parapet);

      // Rooftop Signboard
      const signBack = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(2.6, 0.78, 0.14)), woodMat);
      signBack.position.set(0, 3.68, 0.82);
      const signFace = new THREE.Mesh(tracker.trackGeo(new THREE.PlaneGeometry(2.44, 0.66)), signMat);
      signFace.position.set(0, 3.68, 0.9);
      buildingGroup.add(signBack, signFace);

      // 6. Outdoor Patio Bistro Tables, Chairs & Umbrella
      const chairMat = tracker.trackMat(new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.55, metalness: 0.2 }));
      const tablePositions = [-1.15, 1.15];
      for (const tx of tablePositions) {
        const tTop = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 16)), woodMat);
        tTop.position.set(tx, 0.98, 2.05);
        const tLeg = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.05, 0.12, 0.68, 10)), brassMat);
        tLeg.position.set(tx, 0.64, 2.05);
        buildingGroup.add(tTop, tLeg);

        for (const side of [-1, 1]) {
          const seat = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.06, 0.32)), chairMat);
          seat.position.set(tx + side * 0.55, 0.66, 2.05);
          const back = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.42, 0.32)), chairMat);
          back.position.set(tx + side * 0.68, 0.88, 2.05);
          buildingGroup.add(seat, back);
        }
      }

      // Patio Umbrella over right table
      const pole = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 8)), brassMat);
      pole.position.set(1.15, 1.4, 2.05);
      const canopy = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(1.05, 0.45, 8)), awningMat);
      canopy.position.set(1.15, 2.48, 2.05);
      buildingGroup.add(pole, canopy);

      // 7. Hanging Brass Lantern (animated sway)
      lanternPivot = new THREE.Group();
      lanternPivot.position.set(-1.32, 2.35, 1.25);
      const chain = new THREE.Mesh(tracker.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 6)), brassMat);
      chain.position.y = -0.13;
      const lanternCap = new THREE.Mesh(tracker.trackGeo(new THREE.ConeGeometry(0.14, 0.1, 6)), brassMat);
      lanternCap.position.y = -0.28;
      const lanternGlobe = new THREE.Mesh(tracker.trackGeo(new THREE.SphereGeometry(0.11, 10, 10)), lanternBulbMat);
      lanternGlobe.position.y = -0.4;
      lanternPivot.add(chain, lanternCap, lanternGlobe);
      buildingGroup.add(lanternPivot);

      // 8. Chimney & Animated Coffee Steam Wisps
      const chimney = new THREE.Mesh(tracker.trackGeo(new THREE.BoxGeometry(0.45, 0.9, 0.45)), plinthMat);
      chimney.position.set(1.45, 3.6, -1.25);
      buildingGroup.add(chimney);

      const steamGeo = tracker.trackGeo(new THREE.SphereGeometry(0.14, 8, 8));
      const steamMat = tracker.trackMat(
        new THREE.MeshStandardMaterial({ color: '#f8fafc', transparent: true, opacity: 0.45, roughness: 1 })
      );
      for (let i = 0; i < 3; i++) {
        const wisp = new THREE.Mesh(steamGeo, steamMat);
        wisp.position.set(1.45, 4.15 + i * 0.35, -1.25);
        buildingGroup.add(wisp);
        steamWisps.push({ mesh: wisp, phase: i * 2.1, baseY: 4.15 });
      }

      buildingGroup.scale.setScalar(sizeScale);
      enableCastReceiveShadows(buildingGroup);
      root.add(buildingGroup);

      meshCount = 0;
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount += 1;
      });
      triangleEstimate = meshCount * 28;

      return root;
    },

    update(_deltaSeconds: number, elapsedSeconds: number, env: EnvironmentUpdateState): void {
      const speed = manifest.animation?.speed ?? 1;
      if (lanternPivot) {
        lanternPivot.rotation.z = Math.sin(elapsedSeconds * 1.9 * speed) * 0.09;
        lanternPivot.rotation.x = Math.cos(elapsedSeconds * 1.4 * speed) * 0.04;
      }

      if (doorMesh && doorMesh.parent) {
        const targetAngle = isDoorHovered ? -0.65 : 0;
        doorMesh.parent.rotation.y += (targetAngle - doorMesh.parent.rotation.y) * 0.1;
      }

      // Gentle rising steam wisps
      for (const wisp of steamWisps) {
        const t = ((elapsedSeconds * 0.45 * speed + wisp.phase) % 1 + 1) % 1;
        wisp.mesh.position.y = wisp.baseY + t * 1.1;
        wisp.mesh.position.x = 1.45 + Math.sin(elapsedSeconds * 1.5 + wisp.phase) * 0.12;
        const s = 0.7 + t * 0.8;
        wisp.mesh.scale.setScalar(s);
      }

      // Day/Night emissive glow response
      const nightBoost = 0.3 + env.nightFactor * 1.35;
      if (windowEmissiveMat) windowEmissiveMat.emissiveIntensity = nightBoost;
      if (signMat) signMat.emissiveIntensity = 0.2 + env.nightFactor * 0.95;
      if (lanternBulbMat) lanternBulbMat.emissiveIntensity = 0.45 + env.nightFactor * 1.8;
    },

    onInteract(action: string): void {
      if (action === 'select' || action === 'toggle-door') {
        isDoorHovered = !isDoorHovered;
      }
    },

    dispose(): void {
      tracker.disposeAll();
      root.clear();
    },

    getStats() {
      return { meshCount, triangleEstimate };
    },
  };
}
