import { describe, expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { runRf20PouringProbe } from '../scripts/rf20-pouring-core';

describe('RF-20 legacy CPU pouring observation', () => {
  it('accounts for a fixed source, rest phase and particle removals without changing global settings', () => {
    const random = Math.random;
    const tune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
    const result = runRf20PouringProbe({ seed: 42, initialParticles: 256,
      pourSteps: 120, restSteps: 120 });
    expect(result.measurementStatus).toBe('preliminary');
    expect(result.physicsVerdict).toBe('not-assessed');
    expect(result.source.acceptedWholeParticles).toBe(2);
    expect(result.source.expectedContinuousParticleCount).toBeCloseTo(2.56, 12);
    expect(result.source.fractionalAccumulatorAtStop).toBeCloseTo(0.56, 12);
    expect(result.source.fractionalAccumulatorAfterRest).toBe(0);
    expect(result.source.unrealizedRequestedParticleEquivalent).toBeCloseTo(0.56, 12);
    expect(result.checkpoints.map(item => item.particleBalanceResidual)).toEqual([0, 0, 0]);
    expect(result.checkpoints[2].emittedParticles).toBe(2);
    expect(result.checkpoints.every(item => item.spatialDiscUnionAreaWorldUnitsSquared > 0)).toBe(true);
    expect(Math.random).toBe(random);
    expect({ grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK }).toEqual(tune);
  });

  it('repeats exactly for the same seed and rejects an unbounded fixture', () => {
    const fixture = { seed: 74, initialParticles: 64, pourSteps: 60, restSteps: 60 };
    expect(runRf20PouringProbe(fixture)).toEqual(runRf20PouringProbe(fixture));
    expect(() => runRf20PouringProbe({ ...fixture, pourSteps: 1201 })).toThrow(RangeError);
  });
});
