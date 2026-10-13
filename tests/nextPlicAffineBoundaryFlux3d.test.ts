import { describe, expect, it } from 'vitest';
import { plicAffineBoundaryFlux3d,
  type PlicAffineVelocity3d } from '../src/next/mpm/plicAffineBoundaryFlux3d';
import { plicWaterVolumeInBox3d } from './oracles/mpmPlicBox3d';

const zero = [0, 0, 0] as const;

describe('affine flux on the closed PLIC liquid boundary', () => {
  it('balances translation across physical faces and the internal facet', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    const field: PlicAffineVelocity3d = {
      velocityMetresPerSecond: [0.2, 3, -0.4],
      gradientPerSecond: [zero, zero, zero],
    };
    const result = plicAffineBoundaryFlux3d(plane, [2, 1, 3], field);
    const expected = [[-0.3, 0.3], [-18, 0], [0.4, -0.4]];
    for (let axis = 0; axis < 3; axis++) for (let side = 0; side < 2; side++)
      expect(result.wetFaceFluxCubicMetresPerSecond[axis][side])
        .toBeCloseTo(expected[axis][side], 12);
    expect(result.freeFacetFluxCubicMetresPerSecond).toBe(18);
    expect(result.netFluxCubicMetresPerSecond).toBeCloseTo(0, 12);
  });

  it('integrates affine divergence over a partly wet layer', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    const field: PlicAffineVelocity3d = {
      velocityMetresPerSecond: zero,
      gradientPerSecond: [[1, 0, 0], [0, 2, 0], [0, 0, -0.5]],
    };
    const result = plicAffineBoundaryFlux3d(plane, [2, 1, 3], field);
    const expected = [[0, 3], [0, 0], [0, -1.5]];
    for (let axis = 0; axis < 3; axis++) for (let side = 0; side < 2; side++)
      expect(result.wetFaceFluxCubicMetresPerSecond[axis][side])
        .toBeCloseTo(expected[axis][side], 12);
    expect(result.freeFacetFluxCubicMetresPerSecond).toBe(6);
    expect(result.netFluxCubicMetresPerSecond).toBe(7.5);
  });

  it.each([
    { coefficients: [1, 1, 1] as const, offset: 1,
      expectedVolume: 1 / 6 },
    { coefficients: [1, 1, 2] as const, offset: 1.5,
      expectedVolume: 25 / 96 },
    { coefficients: [-1, 1, 2] as const, offset: 0.5,
      expectedVolume: undefined },
  ])('matches an independent volume oracle for oblique cut %#', ({
    coefficients, offset, expectedVolume,
  }) => {
    const length = Math.hypot(...coefficients);
    const normal = coefficients.map(value => value / length) as
      [number, number, number];
    const plane = { normalUnit: normal, offsetMetres: offset / length };
    const volume = plicWaterVolumeInBox3d(normal, plane.offsetMetres,
      [0, 0, 0], [1, 1, 1]);
    if (expectedVolume !== undefined)
      expect(volume).toBeCloseTo(expectedVolume, 12);
    const field: PlicAffineVelocity3d = {
      velocityMetresPerSecond: [0.3, -0.7, 0.2],
      gradientPerSecond: [[1, 0.2, -0.4],
        [0.6, -0.25, 0.1], [-0.3, 0.5, 2]],
    };
    const result = plicAffineBoundaryFlux3d(plane, [1, 1, 1], field);
    expect(result.netFluxCubicMetresPerSecond)
      .toBeCloseTo(volume * (1 - 0.25 + 2), 12);
  });

  it('rejects invalid affine data', () => {
    expect(() => plicAffineBoundaryFlux3d({
      normalUnit: [0, 1, 0], offsetMetres: 0.5,
    }, [1, 1, 1], {
      velocityMetresPerSecond: [0, Number.NaN, 0],
      gradientPerSecond: [zero, zero, zero],
    })).toThrow(/Invalid PLIC affine velocity/);
  });

  it('refuses a velocity product lost before multiplication by a large facet', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 5e-151 };
    const widths = [1e150, 1e-150, 1] as const;
    // Exact volume is 0.5 m³. For u_y=10⁻²⁰⁰ y, the net flux is
    // 5×10⁻²⁰¹ m³/s, but the point velocity underflows to zero in f64.
    expect(() => plicAffineBoundaryFlux3d(plane, widths, {
      velocityMetresPerSecond: zero,
      gradientPerSecond: [zero, [0, 1e-200, 0], zero],
    })).toThrow(/unresolved/);
  });

  it('refuses an affine variation erased by a large translation', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    // The exact net flux is 0.5 m³/s. 10¹⁶+1 rounds to 10¹⁶ in f64.
    expect(() => plicAffineBoundaryFlux3d(plane, [1, 1, 1], {
      velocityMetresPerSecond: [1e16, 0, 0],
      gradientPerSecond: [[1, 0, 0], zero, zero],
    })).toThrow(/unresolved/);
  });

  it('refuses a constant term erased before large affine terms cancel', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    // At x-face centroids, u_x=1+2.5×10¹⁶−2.5×10¹⁶ = 1 exactly.
    expect(() => plicAffineBoundaryFlux3d(plane, [1, 1, 0.5], {
      velocityMetresPerSecond: [1, 0, 0],
      gradientPerSecond: [[0, 1e17, -1e17], zero, zero],
    })).toThrow(/unresolved/);
  });

  it('refuses partial rounding that changes a finite net divergence', () => {
    const plane = { normalUnit: [0, 1, 0] as const,
      offsetMetres: 0.5 };
    // Exact volume is 0.25 m³, trace(G)=1, net flux=0.25 m³/s.
    // 3+x+4e16*y-4e16*z rounds to 4 on both x faces, yielding zero.
    expect(() => plicAffineBoundaryFlux3d(plane, [1, 1, 0.5], {
      velocityMetresPerSecond: [3, 0, 0],
      gradientPerSecond: [[1, 4e16, -4e16], zero, zero],
    })).toThrow(/ill-conditioned/);
  });
});
