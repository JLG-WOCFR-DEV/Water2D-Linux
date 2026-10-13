import { describe, expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { rf20TransientInitialPositions, runRf20LegacyTransient2d } from '../src/next/rf20/legacyTransient2d';

describe('RF-20 SI transient PBF baselines', () => {
  it('starts with the declared dam column and conserves carrier mass through a short release', () => {
    const points = rf20TransientInitialPositions('dam-break');
    expect(points).toHaveLength(128);
    expect(Math.max(...points.map(point => point[0]))).toBeLessThan(0.25);
    expect(Math.max(...points.map(point => point[1]))).toBeLessThan(0.5);
    const previousGravity = TUNE.grav, random = Math.random;
    const result = runRf20LegacyTransient2d({ scene: 'dam-break', seed: 42, steps: 60 });
    expect(result.measurementStatus).toBe('preliminary');
    expect(result.checkpoints[0].nominalVolumeCubicMetres).toBe(0.125);
    expect(result.checkpoints.every(item => item.massResidualKg === 0 && item.finite)).toBe(true);
    expect(result.checkpoints.at(-1)!.frontMaximumXMetres).toBeGreaterThan(result.checkpoints[0].frontMaximumXMetres!);
    expect(TUNE.grav).toBe(previousGravity);
    expect(Math.random).toBe(random);
  });

  it('places the drop below the rim and above the bath, then replays deterministically', () => {
    const points = rf20TransientInitialPositions('droplet-impact');
    expect(points).toHaveLength(544);
    const drop = points.slice(512);
    expect(Math.min(...drop.map(point => point[1]))).toBeGreaterThan(0.5);
    expect(Math.max(...drop.map(point => point[1]))).toBeLessThan(1);
    const fixture = { scene: 'droplet-impact' as const, seed: 74, steps: 60 };
    const first = runRf20LegacyTransient2d(fixture);
    expect(first.measurementStatus).toBe('preliminary');
    expect(first.checkpoints[0].nominalVolumeCubicMetres).toBe(0.53125);
    expect(runRf20LegacyTransient2d(fixture)).toEqual(first);
    expect(() => runRf20LegacyTransient2d({ ...fixture, steps: 1201 })).toThrow(RangeError);
  });
});
