import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createInitialLivePlayerState,
  restartLivePlayer,
  seekLivePlayer,
  selectLivePlayerTarget,
  setLivePlaybackSpeed,
  setLivePlayerCameraMode,
  setLivePlayerLightingMode,
  setLivePlayerLoop,
  stepLivePlayback,
  stopLivePlayer,
  toggleLivePlayPause,
} from './LiveAnimationPlayer';

test('LiveAnimationPlayer module contains zero Three.js or DOM imports', () => {
  const content = fs.readFileSync(
    path.resolve('src/elements/shared/LiveAnimationPlayer.ts'),
    'utf-8'
  );
  assert.equal(/from\s+['"]three/.test(content), false);
  assert.equal(/\b(window|document)\b/.test(content), false);
});

test('LiveAnimationPlayer steps, scales speed, wraps on loop, and stops cleanly when non-looping', () => {
  let state = createInitialLivePlayerState();
  state = selectLivePlayerTarget(
    state,
    { id: 'cinematic-tour', name: 'Cinematic World Tour', isCameraDirector: true, durationSeconds: 10 },
    true
  );
  assert.equal(state.active, true);
  assert.equal(state.playing, true);
  assert.equal(state.currentTimeSeconds, 0);

  state = setLivePlaybackSpeed(state, 2);
  state = stepLivePlayback(state, 0.25); // 0.25 * 2 = 0.5s
  assert.ok(Math.abs(state.currentTimeSeconds - 0.5) < 1e-6);

  // Seek near end and step past with loop enabled
  state = seekLivePlayer(state, 9.8);
  state = stepLivePlayback(state, 0.2); // +0.4s -> 10.2 wraps to 0.2s
  assert.equal(state.playing, true);
  assert.ok(Math.abs(state.currentTimeSeconds - 0.2) < 1e-6);

  // Disable loop and verify playback clamps at duration and pauses
  state = setLivePlayerLoop(state, false);
  state = seekLivePlayer(state, 9.9);
  state = stepLivePlayback(state, 0.2);
  assert.equal(state.currentTimeSeconds, 10);
  assert.equal(state.playing, false);

  // Toggling play at end restarts from 0 cleanly
  state = toggleLivePlayPause(state);
  assert.equal(state.playing, true);
  assert.equal(state.currentTimeSeconds, 0);
});

test('LiveAnimationPlayer handles camera/lighting toggles, restart, and stop cleanly', () => {
  let state = createInitialLivePlayerState();
  state = selectLivePlayerTarget(
    state,
    { id: 'cafe-01', name: 'Canal Cafe', isCameraDirector: false, durationSeconds: 8 },
    false
  );
  assert.equal(state.playing, false);
  state = setLivePlayerCameraMode(state, 'free');
  state = setLivePlayerLightingMode(state, 'night');
  state = restartLivePlayer(state);
  assert.equal(state.playing, true);
  assert.equal(state.cameraMode, 'free');
  assert.equal(state.lightingMode, 'night');

  state = stopLivePlayer(state);
  assert.equal(state.active, false);
  assert.equal(state.playing, false);
  assert.equal(state.currentTimeSeconds, 0);
});
