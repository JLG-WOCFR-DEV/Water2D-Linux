import { describe, expect, it } from 'vitest';
import { PBF_LAMBDA_EPSILON, pbfCompressionConstraint, pbfDensityConstraint, pbfLambda } from '../src/pbfConstraint';

describe('oracle PBF (Macklin / Müller)', () => {
  it('le liquide à surface libre ne génère pas de traction en déficit de densité', () => {
    expect(pbfDensityConstraint(0.5, 1)).toBe(-0.5);
    expect(pbfLambda(pbfCompressionConstraint(0.5, 1), 2.5)).toBeCloseTo(0, 12);
    expect(pbfLambda(pbfCompressionConstraint(1.1, 1), 2.5)).toBeCloseTo(-0.1 / 2.505, 12);
  });
  it('annule lambda à la densité de repos', () => {
    expect(pbfDensityConstraint(12, 12)).toBe(0);
    expect(pbfLambda(0, 4, PBF_LAMBDA_EPSILON)).toBeCloseTo(0, 12);
  });

  it('retrouve λ = −C / (|∇C|² + ε) sans changer le gradient', () => {
    const rho = 1.1, rho0 = 1, grad2 = 2.5;
    const constraint = pbfDensityConstraint(rho, rho0);
    expect(constraint).toBeCloseTo(0.1, 12);
    expect(pbfLambda(constraint, grad2, 0.005)).toBeCloseTo(-0.1 / 2.505, 12);
  });

  it('refuse les densités de repos invalides sans NaN', () => {
    expect(pbfDensityConstraint(1, 0)).toBe(0);
    expect(pbfLambda(Number.NaN, 1)).toBe(0);
    expect(Number.isFinite(pbfLambda(0.2, Number.POSITIVE_INFINITY))).toBe(true);
  });
});
