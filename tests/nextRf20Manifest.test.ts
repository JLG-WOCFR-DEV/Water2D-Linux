import { describe, expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { RF20_MANIFEST, rf20LinearWavePeriod } from '../src/next/rf20/manifest';
import { rf20LegacyRestCalibration, runRf20LegacyRest2d } from '../src/next/rf20/legacyRest2d';

describe('RF-20 SI fixture and legacy rest calibration', () => {
  it('fixes seven scenario families and keeps the droplet below the open rim', () => {
    expect(Object.keys(RF20_MANIFEST.cases)).toHaveLength(7);
    const droplet = RF20_MANIFEST.cases.dropletImpact;
    const top = droplet.bathHeightMetres + droplet.initialBottomAboveBathMetres + 2 * droplet.radiusMetres;
    expect(top).toBeLessThan(RF20_MANIFEST.basin.max[1]);
    const period = rf20LinearWavePeriod(0.25, 9.81);
    expect(period).toBeGreaterThan(rf20LinearWavePeriod(0.5, 9.81));
    expect(period).toBeLessThan(rf20LinearWavePeriod(0.1, 9.81));
  });

  it('maps the 32×16 rest lattice, gravity, mass and water height to SI', () => {
    const calibration = rf20LegacyRestCalibration();
    expect(32 * 11 * calibration.metresPerWorldUnit).toBe(1);
    expect(16 * 11 * calibration.metresPerWorldUnit).toBe(0.5);
    expect(calibration.gravityWorldUnitsPerSecondSquared * calibration.metresPerWorldUnit).toBeCloseTo(9.81, 12);
    expect(512 * calibration.particleMassKg).toBe(500);
    const random = Math.random, previousGravity = TUNE.grav;
    const observed = runRf20LegacyRest2d({ seed: 42, steps: 120 });
    expect(observed.measurementStatus).toBe('preliminary');
    expect(observed.checkpoints[0].centerOfMassMetres[0]).toBeCloseTo(0.5, 7);
    expect(observed.checkpoints[0].centerOfMassMetres[1]).toBeCloseTo(0.25, 7);
    expect(observed.checkpoints[0].nominalVolumeCubicMetres).toBe(0.5);
    expect(observed.checkpoints.every(item => item.massResidualKg === 0 && item.finite)).toBe(true);
    expect(Math.random).toBe(random);
    expect(TUNE.grav).toBe(previousGravity);
  });

  it('replays a seeded short rest state and refuses an unbounded run', () => {
    const fixture = { seed: 74, steps: 60 };
    expect(runRf20LegacyRest2d(fixture)).toEqual(runRf20LegacyRest2d(fixture));
    expect(() => runRf20LegacyRest2d({ ...fixture, steps: 7201 })).toThrow(RangeError);
  });
});
