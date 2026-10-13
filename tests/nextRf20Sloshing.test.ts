import { describe, expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { rf20CrossingPeriods, runRf20LegacySloshing2d } from '../src/next/rf20/legacySloshing2d';

describe('RF-20 particle-motion sloshing baseline', () => {
  it('recovers the full period from like-directed crossings', () => {
    const samples = Array.from({ length: 161 }, (_, i) => ({
      seconds: i / 40,
      displacementMetres: Math.sin(2 * Math.PI * i / 40),
    }));
    expect(rf20CrossingPeriods(samples)).toEqual([1, 1, 1]);
    expect(() => rf20CrossingPeriods([
      { seconds: 0, displacementMetres: 1 },
      { seconds: 0, displacementMetres: -1 },
    ])).toThrow(RangeError);
  });

  it('keeps the calibrated seeded probe repeatable without changing global tuning', () => {
    const options = { seed: 91, settleSteps: 20, steps: 120,
      iterations: 3 as const, kicksMetresPerSecond: [0.05] };
    const random = Math.random;
    const tuning = { ...TUNE };
    const first = runRf20LegacySloshing2d(options);
    expect(first).toEqual(runRf20LegacySloshing2d(options));
    expect(first.measurementStatus).toBe('preliminary');
    expect(first.cases[0].samples[0].centerOfMassMetres[0]).toBeCloseTo(0.5, 6);
    expect(first.cases[0].samples[0].particleCount).toBe(512);
    expect(first.cases[0].reconstructedAreaCandidateSquareMetres.fresh).toBeGreaterThan(0);
    expect(Math.random).toBe(random);
    expect(TUNE).toEqual(tuning);
    expect(() => runRf20LegacySloshing2d({ ...options, settleSteps: 601 })).toThrow(RangeError);
  });
});
