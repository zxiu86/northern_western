import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { CameraPose, ElementContext, ElementManifest } from '../../api/APIContract';
import budgetCommentaryFilmDefinition, {
  evaluateBudgetCommentaryTimeline,
} from './BudgetCommentaryFilmElement.js';

const testManifest: ElementManifest = {
  id: budgetCommentaryFilmDefinition.id,
  type: budgetCommentaryFilmDefinition.type,
  name: budgetCommentaryFilmDefinition.name,
  region: 'north',
  neighborhood: 'north-market',
  role: 'urban',
  variant: 'financial-montage',
  footprint: { width: 2.4, depth: 2.4 },
  settings: {},
  metadata: {},
  animation: {
    riseOnMount: false,
    ambientMotion: false,
    speed: 1,
    hasAnimation: true,
    visibilityPolicy: 'always-active',
    importance: 'critical',
    boundingRadius: 950,
    durationSeconds: 23,
  },
  interaction: budgetCommentaryFilmDefinition.interaction as ElementManifest['interaction'],
  implementation: budgetCommentaryFilmDefinition.create as ElementManifest['implementation'],
};

function createMockContext(): ElementContext & { readonly activePose: CameraPose | null } {
  let activePose: CameraPose | null = null;
  let owner: string | null = null;
  return {
    get activePose() {
      return activePose;
    },
    id: testManifest.id,
    type: testManifest.type,
    name: testManifest.name,
    variant: testManifest.variant ?? 'financial-montage',
    placement: {
      slotId: 'north-market-slot-1',
      region: 'north',
      neighborhood: 'north-market',
      position: { x: 185, y: 2.2, z: -260 },
      rotationY: 0.3,
      footprint: { width: 2.4, depth: 2.4 },
    },
    settings: {},
    metadata: {},
    animation: testManifest.animation!,
    getGroundHeight: () => 2.0,
    setAnimationActive: () => {},
    reportError: (reason: string) => {
      throw new Error(reason);
    },
    camera: {
      acquire: (id: string) => {
        owner = id;
        return true;
      },
      release: (id: string) => {
        if (owner === id) owner = null;
      },
      isOwner: (id: string) => owner === id,
      setPose: (_id: string, pose: CameraPose) => {
        activePose = pose;
        return true;
      },
      getPose: () => activePose,
    },
  };
}

test('budget commentary film manifest defines 23s JS camera director metadata cleanly', () => {
  assert.equal(budgetCommentaryFilmDefinition.id, 'budget-commentary-film-01');
  assert.equal(budgetCommentaryFilmDefinition.type, 'budget-commentary-film');
  assert.equal(budgetCommentaryFilmDefinition.interaction?.isCameraDirector, true);
  assert.equal(budgetCommentaryFilmDefinition.animation?.durationSeconds, 23);
});

test('timeline transitions continuously through all 4 acts from 0s to 23s', () => {
  const act1 = evaluateBudgetCommentaryTimeline(2.5);
  assert.equal(act1.actId, 'north-opening');
  assert.ok(act1.north.budget > 0 && act1.north.budget <= 150000);
  assert.equal(act1.commentCard.alpha, 0);

  const act2 = evaluateBudgetCommentaryTimeline(7.5);
  assert.equal(act2.actId, 'south-comparison');
  assert.equal(act2.north.budget, 150000);
  assert.ok(act2.south.budget > 80000 && act2.south.budget <= 150000);
  assert.ok(act2.comparisonBridgeAlpha > 0.8);

  const act3PreClick = evaluateBudgetCommentaryTimeline(11.4);
  assert.equal(act3PreClick.actId, 'investor-comments');
  assert.ok(act3PreClick.commentCard.alpha > 0.9);
  assert.equal(act3PreClick.commentCard.northSelected, false);

  const act3Boost = evaluateBudgetCommentaryTimeline(15.4);
  assert.equal(act3Boost.actId, 'investor-comments');
  assert.equal(act3Boost.commentCard.northSelected, true);
  assert.equal(act3Boost.north.budget, 175000);
  assert.equal(act3Boost.south.budget, 150000);

  const act4 = evaluateBudgetCommentaryTimeline(21.0);
  assert.equal(act4.actId, 'projects-profits');
  assert.ok(act4.project.buildProgress > 0.9);
  assert.ok(act4.chart.alpha > 0.95);
  assert.ok(act4.chart.progress > 0.95);

  // Verify smooth camera motion across entire 23s track (no discontinuities) for both 16:9 and 9:16
  for (const aspect of [16 / 9, 9 / 16]) {
    let prev = evaluateBudgetCommentaryTimeline(0, aspect).camera.position;
    for (let t = 0.25; t <= 23.0; t += 0.25) {
      const sample = evaluateBudgetCommentaryTimeline(t, aspect);
      const cur = sample.camera.position;
      const stepDist = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
      assert.ok(
        stepDist < 48,
        `camera step too steep at t=${t} (aspect=${aspect.toFixed(2)}): ${stepDist.toFixed(2)}m`
      );
      if (aspect < 1) {
        assert.ok(sample.portraitFactor > 0.99);
        assert.ok(sample.camera.fov >= 56, `portrait fov should widen cleanly at t=${t}`);
      } else {
        assert.equal(sample.portraitFactor, 0);
      }
      prev = cur;
    }

    // Verify smooth C1 camera continuity: zero dead-stops (speed >= 5 m/s everywhere),
    // zero sudden backward snaps (forward velocity dot > 0.6), and bounded acceleration
    const dt = 0.1;
    let prevPos = evaluateBudgetCommentaryTimeline(0, aspect).camera.position;
    let prevVel: { x: number; y: number; z: number } | null = null;
    for (let t = dt; t <= 23.0 + 1e-6; t += dt) {
      const curPos = evaluateBudgetCommentaryTimeline(t, aspect).camera.position;
      const vx = (curPos.x - prevPos.x) / dt;
      const vy = (curPos.y - prevPos.y) / dt;
      const vz = (curPos.z - prevPos.z) / dt;
      const speed = Math.hypot(vx, vy, vz);
      assert.ok(
        speed >= 5.0,
        `camera stalled unexpectedly at t=${t.toFixed(1)} (aspect=${aspect.toFixed(2)}): ${speed.toFixed(2)}m/s`
      );
      if (prevVel) {
        const prevSpeed = Math.hypot(prevVel.x, prevVel.y, prevVel.z);
        const dot = (vx * prevVel.x + vy * prevVel.y + vz * prevVel.z) / (speed * prevSpeed);
        assert.ok(
          dot > 0.72,
          `abrupt camera direction snap/reversal at t=${t.toFixed(1)} (dot=${dot.toFixed(3)})`
        );
      }
      prevPos = curPos;
      prevVel = { x: vx, y: vy, z: vz };
    }
  }
});

test('element builds, evaluates out-of-order GOP timestamps in 16:9 & 9:16 headless mode, and disposes safely', () => {
  const ctx = createMockContext();
  const inst = budgetCommentaryFilmDefinition.create(testManifest);

  const root = inst.build(ctx);
  assert.ok(root instanceof THREE.Group);
  inst.mount?.(ctx);

  for (const aspect of [16 / 9, 9 / 16]) {
    for (const t of [21.5, 2.8, 12.8, 7.2, 19.2, 23.0]) {
      inst.evaluateAt?.(t, { nightFactor: 0, isNight: false, viewportAspect: aspect });
      assert.ok(ctx.activePose, `camera pose should be updated at t=${t}`);
      assert.ok(Number.isFinite(ctx.activePose.position.x));
      assert.ok(Number.isFinite(ctx.activePose.target.z));
      assert.equal(root.userData.budgetCommentaryState.portraitMode, aspect < 1);
    }
  }

  inst.onInteract?.('stop');
  inst.dispose();
});
