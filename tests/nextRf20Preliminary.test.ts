import { expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { geometricSphereWetFraction, runRf20Preliminary } from '../src/next/water/rf20Preliminary';

it('uses exact geometric wet fractions at dry, half-submerged and immersed poses', () => {
  expect(geometricSphereWetFraction(22, 123, 100)).toBe(0);
  expect(geometricSphereWetFraction(22, 100, 100)).toBeCloseTo(0.5, 14);
  expect(geometricSphereWetFraction(22, 77, 100)).toBe(1);
});

it('repeats the bounded PBF and wave/body observation exactly and keeps missing balances explicit', () => {
  const options = { seed: 7, particles: 512, steps: 8 };
  const first = runRf20Preliminary(options), second = runRf20Preliminary(options);
  expect(first).toEqual(second);
  expect(first.pbf.actualParticles).toBe(512);
  expect(first.pbf.nominalAreaRelativeDrift).toBe(0);
  expect(first.pbf.occupiedAreaEstimateRelativeDrift).not.toBe(first.pbf.nominalAreaRelativeDrift);
  expect(first.immersion).toHaveLength(9);
  expect(first.immersion.find(sample => sample.densityRatio === 0.45 && sample.centerOffsetRadii === 0)?.wavePassVelocityDeltaWorldUnitsPerSecond[1]).toBeGreaterThan(0);
  expect(first.notMeasured).toContain('fluid counter-impulse and total momentum');
  expect(first.physicsVerdict).toBe('not-assessed');
  expect(first.fixture.pbf).toMatchObject({ positiveY: 'down', gravityWorldUnitsPerSecondSquared: 1500 });
  expect(first.fixture.wavePass).toMatchObject({ positiveY: 'up', gravityWorldUnitsPerSecondSquared: 1400 });
});

it('pins the PBF tune for reproducibility and restores an external tune after sampling', () => {
  const options = { seed: 17, particles: 256, steps: 4 };
  const baseline = runRf20Preliminary(options);
  const previous = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  try {
    Object.assign(TUNE, { grav: 10, vortEps: 0, cohK: 0 });
    expect(runRf20Preliminary(options)).toEqual(baseline);
    expect({ grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK }).toEqual({ grav: 10, vortEps: 0, cohK: 0 });
  } finally {
    Object.assign(TUNE, previous);
  }
});

it('marks interior-density error unavailable when a small fixture has no interior samples', () => {
  const result = runRf20Preliminary({ seed: 1, particles: 64, steps: 1 });
  expect(result.pbf.interiorSamplesStart).toBe(0);
  expect(result.pbf.interiorMeanDensityStartRelativeError).toBeNull();
  if (result.pbf.interiorSamplesEnd === 0) expect(result.pbf.interiorMeanDensityEndRelativeError).toBeNull();
});

it('rejects an unbounded fixture instead of silently changing its duration or resolution', () => {
  expect(() => runRf20Preliminary({ seed: 1, particles: 63, steps: 1 })).toThrow('out of bounds');
  expect(() => runRf20Preliminary({ seed: 1, particles: 64, steps: 1201 })).toThrow('out of bounds');
  for (const seed of [0, -1, 0x1_0000_0000]) {
    expect(() => runRf20Preliminary({ seed, particles: 64, steps: 1 })).toThrow('out of bounds');
  }
  expect(runRf20Preliminary({ seed: 0xffff_ffff, particles: 64, steps: 1 }).fixture.seed).toBe(0xffff_ffff);
});
