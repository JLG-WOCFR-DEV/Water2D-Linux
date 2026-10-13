import { expect, it } from 'vitest';
import { WaterPiston } from '../src/waterPiston';
import type { HeightfieldDisturbance3D } from '../src/heightfieldSurface3d';
import { stepWavePiston } from '../src/next/water/waveDrive';
import { waveCompression } from '../src/next/water/interaction';
import { WavePiston } from '../src/next/water/WavePiston';
import { coherentWaterShade } from '../src/next/water/renderer';
import { shade3Program } from '../src/wgsl3d';

it('uses one optical path for a selected sheet and refuses an incompatible historical shader seam', () => {
  const next = coherentWaterShade();
  expect(next).not.toContain('0.0,underwater || !candidate)');
  expect(next.replace('0.0,true)', '0.0,underwater || !candidate)')).toBe(shade3Program);
  expect(() => coherentWaterShade('changed historical shader')).toThrow('seam changed');
  expect(() => coherentWaterShade(shade3Program + shade3Program)).toThrow('seam changed');
});

it('reaches the requested 20% / 1 Hz excursion at fixed physical steps without a frame-rate limit', () => {
  for (const hz of [120, 240]) {
    const piston = new WavePiston(), bounds = { left: -220, right: 220 };
    for (let tick = 0; tick <= hz; tick++) {
      const target = waveCompression(tick / hz, 20, 1);
      piston.request(target, bounds); bounds.right = piston.advance(1 / hz, bounds);
      expect(piston.percent).toBeCloseTo(target, 10);
    }
    expect(bounds.right).toBeCloseTo(220, 10);
  }
});

it('does not generate waves from a requested target while paused or from a stationary wall', () => {
  const piston = new WavePiston(), bounds = { left: -220, right: 220 };
  const disturbances: HeightfieldDisturbance3D[] = [];
  const surface = { minZ: -220, maxZ: 220, disturbWorld: (wave: HeightfieldDisturbance3D) => { disturbances.push(wave); return true; } };
  expect(stepWavePiston(piston, bounds, 20, 0, surface)).toBe(220);
  expect(stepWavePiston(piston, bounds, 0, 1 / 120, surface)).toBe(220);
  expect(disturbances).toEqual([]);
});

it('reconciles a reset and never compresses a vessel narrower than its minimum width', () => {
  const piston = new WavePiston(), bounds = { left: -220, right: 220 };
  piston.request(20, bounds); bounds.right = piston.advance(1 / 120, bounds);
  expect(piston.percent).toBeGreaterThan(0);
  bounds.right = 220; piston.reconcile(bounds); expect(piston.percent).toBe(0);
  const narrow = { left: 0, right: 100 }; piston.request(20, narrow);
  expect(piston.advance(1 / 120, narrow)).toBe(100);
});

it('transmits actual piston travel to the visible surface along the wall, including its return', () => {
  const piston = new WaterPiston(), bounds = { left: -220, right: 220 };
  const disturbances: HeightfieldDisturbance3D[] = [];
  const surface = { minZ: -220, maxZ: 220, disturbWorld: (wave: HeightfieldDisturbance3D) => { disturbances.push(wave); return true; } };
  for (let tick = 0; tick < 240; tick++) bounds.right = stepWavePiston(piston, bounds, waveCompression(tick / 120, 12, 0.4), 1 / 120, surface);
  expect(bounds.right).toBeLessThan(220);
  expect(disturbances.some(wave => wave.strength > 0)).toBe(true);
  expect(disturbances.some(wave => wave.strength < 0)).toBe(true);
  expect(Math.min(...disturbances.map(wave => wave.z))).toBeLessThan(-150);
  expect(Math.max(...disturbances.map(wave => wave.z))).toBeGreaterThan(150);
});
