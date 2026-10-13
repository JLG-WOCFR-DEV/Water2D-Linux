import { describe, expect, it } from 'vitest';
import { TUNE } from '../src/sim';
import { runRf20LegacyBodyTransfer2d } from '../src/next/rf20/legacyBodyTransfer2d';

describe('RF-20 isolated historical body/water transfer', () => {
  it('measures the missing reciprocal water impulse in both driving directions', () => {
    const gravity = TUNE.grav;
    const result = runRf20LegacyBodyTransfer2d();
    expect(result).toEqual(runRf20LegacyBodyTransfer2d());
    expect(TUNE.grav).toBe(gravity);
    expect(result.measurementStatus).toBe('preliminary');
    const [waterDriven, bodyDriven] = result.cases;
    expect(waterDriven.bodyImpulseKilogramMetresPerSecond).toBeGreaterThan(0);
    expect(bodyDriven.bodyImpulseKilogramMetresPerSecond).toBeLessThan(0);
    for (const item of result.cases) {
      expect(item.distanceToWallsMetres).toBeGreaterThan(0);
      expect(item.waterImpulseKilogramMetresPerSecond).toBe(0);
      expect(Math.abs(item.internalMomentumResidualKilogramMetresPerSecond)).toBeGreaterThan(1e-4);
    }
  });
});
