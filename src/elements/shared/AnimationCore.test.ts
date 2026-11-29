import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EASINGS,
  ElementAnimationController,
  clamp01,
  dampScalar,
} from './AnimationCore';

test('EASINGS stay bounded within [0, 1] and hit exact endpoints 0 -> 1', () => {
  for (const [name, fn] of Object.entries(EASINGS)) {
    assert.ok(Math.abs(fn(0)) < 1e-6, `${name}(0) expected 0, got ${fn(0)}`);
    assert.ok(Math.abs(fn(1) - 1) < 1e-6, `${name}(1) expected 1, got ${fn(1)}`);
    for (let i = 0; i <= 20; i++) {
      const y = fn(i / 20);
      assert.ok(Number.isFinite(y) && y >= -1e-6 && y <= 1 + 1e-6, `${name} out of range: ${y}`);
    }
  }
  assert.equal(clamp01(-0.5), 0);
  assert.equal(clamp01(1.5), 1);
});

test('ElementAnimationController supports play, pause, resume, stop, seek, and skips updates when paused', () => {
  const activeHistory: boolean[] = [];
  let updateCalls = 0;
  let completed = false;
  const controller = new ElementAnimationController({
    onActiveChange: (active) => activeHistory.push(active),
  });

  controller.addTrack({
    name: 'door-swing',
    duration: 2.0,
    loop: 'once',
    easing: 'linear',
    from: [0, 0, 0],
    to: [0, 10, 0],
    autoPlay: false,
    onUpdate: () => {
      updateCalls += 1;
    },
    onComplete: () => {
      completed = true;
    },
  });

  assert.equal(controller.isPlaying(), false);
  // Updating while paused must do zero track work
  assert.equal(controller.update(0.5), false);
  assert.equal(updateCalls, 0);

  controller.play('door-swing');
  assert.equal(controller.isPlaying('door-swing'), true);
  assert.equal(controller.update(1.0), true);
  assert.equal(updateCalls, 1);
  let st = controller.getTrackState('door-swing')!;
  assert.ok(Math.abs(st.value[1] - 5) < 1e-4);

  // Pause preserves elapsed state cleanly
  controller.pause('door-swing');
  assert.equal(controller.isPlaying('door-swing'), false);
  assert.equal(controller.update(1.0), false);
  assert.equal(updateCalls, 1);

  // Resume continues smoothly from saved elapsed time and completes at 2.0s
  controller.resume('door-swing');
  assert.equal(controller.update(1.0), true);
  st = controller.getTrackState('door-swing')!;
  assert.ok(Math.abs(st.value[1] - 10) < 1e-4);
  assert.equal(completed, true);
  assert.equal(controller.isPlaying('door-swing'), false);

  // Seek jumps cleanly and stop resets to start
  controller.seek('door-swing', 0.5);
  assert.ok(Math.abs(controller.getTrackState('door-swing')!.value[1] - 2.5) < 1e-4);

  controller.stop('door-swing');
  assert.equal(controller.isPlaying('door-swing'), false);
  assert.equal(controller.getTrackState('door-swing')!.elapsed, 0);
  assert.deepEqual(activeHistory, [false, true, false, true, false]);
});

test('ElementAnimationController supports pingpong, loop, transitionTo, and dampScalar stability', () => {
  const controller = new ElementAnimationController();

  controller.addTrack({
    name: 'pulse',
    duration: 1.0,
    loop: 'pingpong',
    easing: 'linear',
    from: 0,
    to: 100,
    autoPlay: true,
  });

  controller.update(0.5);
  assert.ok(Math.abs(controller.getTrackState('pulse')!.value[0] - 50) < 1e-4);
  controller.update(1.0); // total 1.5s => halfway back from 100 -> 0
  assert.ok(Math.abs(controller.getTrackState('pulse')!.value[0] - 50) < 1e-4);

  // Smooth transitionTo from mid-flight state without snap
  controller.addTrack({
    name: 'lift',
    duration: 2.0,
    loop: 'once',
    easing: 'linear',
    from: [0, 0, 0],
    to: [0, 20, 0],
    autoPlay: true,
  });
  controller.update(1.0); // current = [0, 10, 0]
  controller.transitionTo('lift', [0, 30, 0], 1.0, 'linear');
  controller.update(0.5);
  assert.ok(Math.abs(controller.getTrackState('lift')!.value[1] - 20) < 1e-4);

  // dampScalar remains finite even for zero or large dt
  assert.equal(dampScalar(10, 20, 5, 0), 10);
  const damped = dampScalar(10, 20, 5, 0.25);
  assert.ok(Number.isFinite(damped) && damped > 10 && damped < 20);
});

test('ElementAnimationController.evaluateAt produces identical deterministic values at any timestamp regardless of live state', () => {
  const controller = new ElementAnimationController();
  controller.addTrack({
    name: 'orbit',
    duration: 4.0,
    loop: 'loop',
    easing: 'linear',
    from: [0, 0, 0],
    to: [40, 20, 80],
    autoPlay: false,
  });

  // Even when paused, evaluateAt computes exact sample for timestamp t
  assert.equal(controller.evaluateAt(1.0), true);
  assert.deepEqual(controller.getTrackState('orbit')!.value, [10, 5, 20]);

  assert.equal(controller.evaluateAt(6.0), true); // wrapped 6 % 4 = 2.0s => 50%
  assert.deepEqual(controller.getTrackState('orbit')!.value, [20, 10, 40]);

  assert.equal(controller.evaluateAt(1.0), true); // seeking backwards stays identical
  assert.deepEqual(controller.getTrackState('orbit')!.value, [10, 5, 20]);
});
