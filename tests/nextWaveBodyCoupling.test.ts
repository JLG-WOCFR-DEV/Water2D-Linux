import { expect, it } from 'vitest';
import { waveBodyImpulse, type WaveBodySample } from '../src/next/water/waveBodyCoupling';
const sample: WaveBodySample = { radius: 22, y: 100, level: 100, height: 0, gradient: [0.1, 0],
  ratio: 0.45, held: false, gravity: 1400, dt: 1 / 120 };

it('pushes an immersed ball down the pressure gradient with acceleration set by displaced volume and mass', () => {
  const light = waveBodyImpulse(sample), dense = waveBodyImpulse({ ...sample, ratio: 2.8 });
  // Half a sphere is immersed: a = -g * 0.5 / rho * grad(surface).
  expect(light[0]).toBeCloseTo(-1400 * 0.5 / 0.45 * 0.1 / 120, 10);
  expect(light[0] / dense[0]).toBeCloseTo(2.8 / 0.45, 10);
  expect(light.slice(1)).toEqual([0, 0]);
  expect(waveBodyImpulse({ ...sample, gradient: [0, -0.1] })[2]).toBeCloseTo(-light[0], 10);
});

it('changes buoyancy with the local crest or trough while leaving the flat-water force to the existing solver', () => {
  expect(waveBodyImpulse({ ...sample, height: 8 })[1]).toBeGreaterThan(0);
  expect(waveBodyImpulse({ ...sample, height: -8 })[1]).toBeLessThan(0);
  expect(waveBodyImpulse({ ...sample, height: 0 })[1]).toBe(0);
});

it('does not apply a wave force to a held, dry, paused or invalid ball', () => {
  for (const override of [{ held: true }, { y: 125 }, { dt: 0 }, { ratio: 0 }, { height: NaN }])
    expect(waveBodyImpulse({ ...sample, ...override })).toEqual([0, 0, 0]);
  expect(waveBodyImpulse({ ...sample, gradient: [0, 0], height: 0 })).toEqual([0, 0, 0]);
});

it('integrates a fixed field by physical time, independently of frame partitions', () => {
  const totals = [120, 240].map(hz => Array.from({ length: hz }, () => waveBodyImpulse({ ...sample, dt: 1 / hz })[0]).reduce((a, b) => a + b, 0));
  expect(totals[0]).toBeLessThan(0); expect(totals[0]).toBeCloseTo(totals[1], 9);
});
