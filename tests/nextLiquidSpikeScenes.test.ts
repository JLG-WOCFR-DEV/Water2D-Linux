import { describe, expect, it } from 'vitest';
import { substepsFor } from '../src/next/liquid/spike/mpmSpike3d';
import {
  DAM, GRAVITY, MARTIN_MOYCE, PARTICLES_PER_CELL, cellSizeFor, damBreakError, gridLayout, interpolate, percentile,
  seedParticles, sloshPeriod, spikeScene, zeroCrossingPeriod,
} from '../src/next/liquid/spike/scenes';

describe('V2-04 spike scenes and metrics', () => {
  it('computes the linear first sloshing mode of the 0.4 m tank at 0.1 m depth', () => {
    const k = Math.PI / 0.4;
    expect(sloshPeriod(0.4, 0.1)).toBeCloseTo(2 * Math.PI / Math.sqrt(GRAVITY * k * Math.tanh(k * 0.1)), 12);
    expect(sloshPeriod(0.4, 0.1)).toBeCloseTo(0.8839, 3);
    expect(sloshPeriod(0.4, 10)).toBeLessThan(sloshPeriod(0.4, 0.1)); // deeper water: faster mode
  });

  it('recovers the period of a sampled sine from zero crossings', () => {
    const times = Array.from({ length: 600 }, (_, i) => i / 120);
    const values = times.map(t => 3 + 0.2 * Math.sin(2 * Math.PI * t / 0.9 + 0.3));
    expect(zeroCrossingPeriod(times, values)).toBeCloseTo(0.9, 3);
    expect(zeroCrossingPeriod([0, 1], [1, 2])).toBeNull();
    expect(zeroCrossingPeriod(times, times.map(() => 1))).toBeNull();
  });

  it('scores a front that follows Martin & Moyce exactly as zero error and ignores T > 2.5', () => {
    const scale = Math.sqrt(2 * GRAVITY / DAM.width);
    const times = MARTIN_MOYCE.map(([T]) => T / scale);
    const exact = damBreakError(times, MARTIN_MOYCE.map(([, Z]) => Z * DAM.width));
    expect(exact.maxRelativeError).toBeCloseTo(0, 12);
    expect(exact.points).toBe(MARTIN_MOYCE.filter(([T]) => T <= 2.5).length);
    const late = damBreakError(times, MARTIN_MOYCE.map(([, Z]) => Z * DAM.width * 1.1));
    expect(late.maxRelativeError).toBeCloseTo(0.1, 9);
    expect(interpolate(MARTIN_MOYCE, 0.1)).toBeNull();
    expect(interpolate(MARTIN_MOYCE, 0.625)).toBeCloseTo((1.11 + 1.22) / 2, 2);
  });

  it('seeds about eight particles per fluid cell, inside the tank walls', () => {
    const scene = spikeScene('dam');
    const layout = gridLayout(scene, cellSizeFor(scene, 4096));
    const seeded = seedParticles(scene, layout);
    const count = seeded.length / 3;
    expect(count).toBeGreaterThan(4096 * 0.9);
    expect(count).toBeLessThan(4096 * 1.1);
    for (let i = 0; i < seeded.length; i++) {
      const axis = i % 3;
      expect(seeded[i]).toBeGreaterThanOrEqual(layout.lo[axis]);
      expect(seeded[i]).toBeLessThanOrEqual(layout.hi[axis]);
    }
    expect(Array.from(seeded)).toEqual(Array.from(seedParticles(scene, layout))); // deterministic
    expect(PARTICLES_PER_CELL).toBe(8);
  });

  it('derives explicit substeps from the sound speed and keeps PB substeps fixed', () => {
    expect(substepsFor({ kind: 'mls', soundSpeedMPerSecond: 20, cfl: 0.4, tension: 0 }, 0.01)).toBe(Math.ceil((1 / 120) / (0.4 / (20 / 0.01))));
    expect(substepsFor({ kind: 'mls', soundSpeedMPerSecond: 10, cfl: 0.4, tension: 0 }, 0.01))
      .toBeLessThan(substepsFor({ kind: 'mls', soundSpeedMPerSecond: 20, cfl: 0.4, tension: 0 }, 0.01));
    expect(substepsFor({ kind: 'pb', substepsPerQuantum: 2, iterations: 5, relaxation: 1.5, viscosity: 0.01, gridVolumeMix: 0 }, 0.001)).toBe(2);
  });

  it('interpolates percentiles', () => {
    expect(percentile([3, 1, 2, 4], 0)).toBe(1);
    expect(percentile([3, 1, 2, 4], 1)).toBe(4);
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
  });
});
