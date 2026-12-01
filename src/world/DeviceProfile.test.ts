import test from 'node:test';
import assert from 'node:assert/strict';
import { DynamicResolutionGovernor, detectDeviceHardwareProfile } from './DeviceProfile';

test('detectDeviceHardwareProfile tunes software WebGL vs desktop GPUs cleanly', () => {
  const sw = detectDeviceHardwareProfile(true, 'ANGLE (Google, SwiftShader)');
  assert.equal(sw.isLowMemoryDevice, true);
  assert.equal(sw.maxLiveShadowSize, 0);
  assert.equal(sw.preferLightweightWater, true);
  assert.equal(sw.castTreeShadows, false);
  assert.equal(sw.maxLivePixelRatio, 1);

  const desktop = detectDeviceHardwareProfile(false, 'ANGLE (NVIDIA, RTX 4070)');
  assert.equal(desktop.isMobile, false);
  assert.equal(desktop.maxLiveShadowSize, 2048);
  assert.equal(desktop.preferLightweightWater, false);
  assert.equal(desktop.castTreeShadows, true);
});

test('DynamicResolutionGovernor backs down cleanly under frame-time pressure and recovers smoothly', () => {
  const drs = new DynamicResolutionGovernor(0.8, 1.5, 1.25, 22);
  assert.equal(drs.getCurrentScale(), 1.25);

  // Ramp EMA above budget (>22ms)
  let lowestScale = drs.getCurrentScale();
  for (let i = 0; i < 6; i++) {
    const res = drs.recordFrame(38, 1000 + i * 250, false);
    if (res !== null) lowestScale = Math.min(lowestScale, res);
  }
  assert.ok(lowestScale < 1.25);

  // Steady fast frames (<14ms) finish EMA bleed-down and recover upward cleanly
  let recovered: number | null = null;
  for (let i = 0; i < 25; i++) {
    const res = drs.recordFrame(9, 4000 + i * 400, false);
    if (res !== null) {
      lowestScale = Math.min(lowestScale, res);
      recovered = res;
    }
  }
  assert.ok(recovered !== null && recovered > lowestScale);
});
