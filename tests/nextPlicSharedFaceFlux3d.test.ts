import { describe, expect, it } from 'vitest';
import { plicSharedFaceAffineFlux3d } from
  '../src/next/mpm/plicSharedFaceFlux3d';

const unit = [1, 1, 1] as const;
const lower = { kind: 'partial' as const, plane: {
  normalUnit: [0, 1, 0] as const, offsetMetres: 0.5,
} };
const upper = { kind: 'partial' as const, plane: {
  normalUnit: [0, -1, 0] as const, offsetMetres: -0.25,
} };

describe('one affine normal flux on a shared PLIC face', () => {
  it('balances a distinct internal patch and two atmospheric patches', () => {
    // uₓ=2+y+2z. Integrals over y=[1/4,1/2], [0,1/4], [1/2,1]
    // are 27/32, 25/32 and 15/8 m³/s respectively.
    const flux = plicSharedFaceAffineFlux3d(lower, unit, upper,
      unit, 0, { atTangentialOriginMetresPerSecond: 2,
        tangentialGradientPerSecond: [1, 2] });
    expect(flux.waterWaterCubicMetresPerSecond).toBe(27 / 32);
    expect(flux.waterAirCubicMetresPerSecond).toBe(25 / 32);
    expect(flux.airWaterCubicMetresPerSecond).toBe(15 / 8);
    expect(flux.airAirCubicMetresPerSecond).toBe(0);
    expect(flux.internalWaterOutflowByCellCubicMetresPerSecond)
      .toEqual([27 / 32, -27 / 32]);
    expect(flux.liquidOutflowByCellCubicMetresPerSecond)
      .toEqual([13 / 8, -87 / 32]);
    expect(flux.fullFaceFluxCubicMetresPerSecond).toBe(7 / 2);
  });

  it('reverses the pair without creating another internal face DOF', () => {
    const forward = plicSharedFaceAffineFlux3d(lower, unit, upper,
      unit, 0, { atTangentialOriginMetresPerSecond: 2,
        tangentialGradientPerSecond: [1, 2] });
    const reverse = plicSharedFaceAffineFlux3d(upper, unit, lower,
      unit, 0, { atTangentialOriginMetresPerSecond: -2,
        tangentialGradientPerSecond: [-1, -2] });
    expect(reverse.waterWaterCubicMetresPerSecond)
      .toBe(-forward.waterWaterCubicMetresPerSecond);
    expect(reverse.waterAirCubicMetresPerSecond)
      .toBe(-forward.airWaterCubicMetresPerSecond);
    expect(reverse.airWaterCubicMetresPerSecond)
      .toBe(-forward.waterAirCubicMetresPerSecond);
    expect(reverse.liquidOutflowByCellCubicMetresPerSecond)
      .toEqual([...forward.liquidOutflowByCellCubicMetresPerSecond]
        .reverse());
  });

  it('has no internal water flux when wet traces do not overlap', () => {
    const topHalf = { kind: 'partial' as const, plane: {
      normalUnit: [0, -1, 0] as const, offsetMetres: -0.5,
    } };
    const flux = plicSharedFaceAffineFlux3d(lower, unit, topHalf,
      unit, 0, { atTangentialOriginMetresPerSecond: 1,
        tangentialGradientPerSecond: [0, 0] });
    expect(flux.internalWaterOutflowByCellCubicMetresPerSecond)
      .toEqual([0, 0]);
    expect(flux.waterAirCubicMetresPerSecond).toBe(0.5);
    expect(flux.airWaterCubicMetresPerSecond).toBe(0.5);
    expect(flux.liquidOutflowByCellCubicMetresPerSecond)
      .toEqual([0.5, -0.5]);
  });

  it('integrates a translated oblique triangle in a common face frame', () => {
    const scale = 1 / Math.sqrt(3);
    const first = { kind: 'partial' as const, plane: {
      normalUnit: [scale, scale, scale] as const,
      offsetMetres: 1.25 * scale,
    } };
    const second = { kind: 'partial' as const, plane: {
      normalUnit: [scale, scale, scale] as const,
      offsetMetres: 1.25 * scale - scale,
    } };
    const flux = plicSharedFaceAffineFlux3d(first, unit, second,
      unit, 0, { atTangentialOriginMetresPerSecond: 0,
        tangentialGradientPerSecond: [1, 2] });
    expect(flux.waterWaterCubicMetresPerSecond).toBeCloseTo(1 / 128, 12);
    expect(flux.waterAirCubicMetresPerSecond).toBe(0);
    expect(flux.airWaterCubicMetresPerSecond).toBe(0);
    expect(flux.fullFaceFluxCubicMetresPerSecond).toBeCloseTo(1.5, 12);
  });

  it('rejects invalid and ill-conditioned face velocities', () => {
    expect(() => plicSharedFaceAffineFlux3d(lower, unit, upper,
      unit, 0, { atTangentialOriginMetresPerSecond: NaN,
        tangentialGradientPerSecond: [0, 0] }))
      .toThrow(/Invalid shared-face/);
    expect(() => plicSharedFaceAffineFlux3d(lower, unit, upper,
      unit, 0, { atTangentialOriginMetresPerSecond: 1e16,
        tangentialGradientPerSecond: [1, 0] }))
      .toThrow(/unresolved/);
  });
});
