import { describe, expect, it } from 'vitest';
import { JACOBI_MOMENTUM_BETA, clampStep, jacobiMomentumCorrect } from '../src/jacobiMomentum';
import {
  IPBF_JACOBI_RELAXATION,
  ipbfDampingScale,
  ipbfEnergyTerm3,
  ipbfNewtonStep3,
  poly6Derivatives3,
  solveSymmetricPositive3,
} from '../src/ipbf';
import { kDeltaApply as kDeltaApply2, kDeltaCalc as kDeltaCalc2 } from '../src/wgslComp';
import {
  kDeltaApply as kDeltaApply3,
  kDeltaCalc as kDeltaCalc3,
  kIpbfApply,
  kIpbfApplyDamped,
  kIpbfConstraint,
  kIpbfFinalizeDamped,
  kIpbfNewton,
  kIpbfNewtonDamped,
} from '../src/wgsl3d';

describe('momentum Jacobi PBF historique', () => {
  it('au premier passage x_prev = x : pas de momentum', () => {
    expect(jacobiMomentumCorrect(10, 10, 2, JACOBI_MOMENTUM_BETA)).toBeCloseTo(12);
  });

  it('ajoute un terme heavy-ball borné', () => {
    const cur = 10, prev = 8, delta = 1;
    expect(jacobiMomentumCorrect(cur, prev, delta, 0.5)).toBeCloseTo(10 + 1 + 0.5 * (10 - 8));
  });

  it('assainit les non-finis', () => {
    expect(Number.isFinite(jacobiMomentumCorrect(Number.NaN, 1, 2))).toBe(true);
    expect(Number.isFinite(jacobiMomentumCorrect(1, Number.NaN, 0))).toBe(true);
  });

  it('borne le pas combiné', () => {
    const [dx, dy] = clampStep(30, 40, 0, 10);
    expect(Math.hypot(dx, dy)).toBeCloseTo(10);
  });

  it('les kernels GPU appliquent qPrev et un nom sans ambiguïté IPBF', () => {
    expect(kDeltaApply2).toContain('qPrev');
    expect(kDeltaCalc2).toContain('JACOBI_MOMENTUM_BETA');
    expect(kDeltaCalc2).toContain('var<storage, read_write> qPrev');
    expect(kDeltaCalc2).toContain('qPrev[i] = qq[i]');
    expect(kDeltaApply3).toContain('qPrev[i] = qq[i]');
    expect(kDeltaCalc3).toContain('(xi - qPrev[i].xyz) * JACOBI_MOMENTUM_BETA');
    expect(kDeltaCalc3).toContain('var<storage, read_write> qPrev');
    expect(kDeltaCalc3).toContain('qPrev[i] = qq[i]');
  });
});

describe('IPBF implicite — oracle CPU', () => {
  it('dispose de passes GPU distinctes du PBF et conformes au papier', () => {
    expect(kIpbfConstraint).toContain('constraint[i] = select(max(signedError, 0.0), signedError, keepInteriorTension)');
    expect(kIpbfNewton).toContain('poly6Grad(dxyz) * invRho0');
    expect(kIpbfNewton).toContain('poly6Hessian(dxyz) * invRho0');
    expect(kIpbfNewton).toContain('ipbfHessianTerm(cj, gradCj, hessCj)');
    expect(kIpbfNewton).toContain('solveIpbf3(energyHess, -energyGrad) * IPBF_RELAX');
    expect(kIpbfApply).not.toContain('qPrev');
    expect(kIpbfNewtonDamped).toContain('IPBF_DAMP_ALPHA / max(P.dt * P.dt, 1e-8)');
    expect(kIpbfApplyDamped).toContain('softPos[i] = vec4f(projectBoxIpbfDamped');
    expect(kIpbfFinalizeDamped).toContain('dampingWeight * (vel2 - softVel2) / vel2');
  });

  it('dérive le noyau poly6 comme la densité', () => {
    const h = 2, k = 0.25;
    const x = 0.6, y = -0.3, z = 0.2;
    const analytical = poly6Derivatives3(x, y, z, h, k);
    const eps = 1e-5;
    const value = (px: number, py: number, pz: number) => poly6Derivatives3(px, py, pz, h, k).value;
    expect(analytical.gradient[0]).toBeCloseTo((value(x + eps, y, z) - value(x - eps, y, z)) / (2 * eps), 5);
    expect(analytical.gradient[1]).toBeCloseTo((value(x, y + eps, z) - value(x, y - eps, z)) / (2 * eps), 5);
    expect(analytical.hessian[0]).toBeCloseTo(
      (poly6Derivatives3(x + eps, y, z, h, k).gradient[0]
        - poly6Derivatives3(x - eps, y, z, h, k).gradient[0]) / (2 * eps),
      4,
    );
    expect(analytical.hessian[1]).toBeCloseTo(
      (poly6Derivatives3(x, y + eps, z, h, k).gradient[0]
        - poly6Derivatives3(x, y - eps, z, h, k).gradient[0]) / (2 * eps),
      4,
    );
  });

  it('annule pression et Hessienne aux surfaces sous-denses', () => {
    expect(ipbfEnergyTerm3(-0.2, [1, 2, 3], [4, 1, 2, 5, 3, 6])).toEqual({
      gradient: [0, 0, 0], hessian: [0, 0, 0, 0, 0, 0],
    });
  });

  it('conserve une traction signée uniquement quand la variante cœur la demande', () => {
    const clamped = ipbfEnergyTerm3(-0.2, [1, 2, 3], [4, 1, 2, 5, 3, 6]);
    const interior = ipbfEnergyTerm3(-0.2, [1, 2, 3], [4, 1, 2, 5, 3, 6], true);
    expect(clamped.gradient).toEqual([0, 0, 0]);
    expect(interior.gradient).toEqual([-0.2, -0.4, -0.6000000000000001]);
    expect(interior.hessian[0]).toBeGreaterThan(1);
    expect(interior.hessian[3]).toBeGreaterThan(4);
    expect(interior.hessian[5]).toBeGreaterThan(9);
  });

  it('construit une Hessienne positive avec la diagonale géométrique', () => {
    const term = ipbfEnergyTerm3(0.4, [1, -2, 0.5], [-4, 3, -2, 1, 5, -6]);
    expect(term.gradient).toEqual([0.4, -0.8, 0.2]);
    expect(term.hessian[0]).toBeGreaterThan(1);
    expect(term.hessian[3]).toBeGreaterThan(4);
    expect(term.hessian[5]).toBeGreaterThan(0.25);
    const quadratic = (v: readonly [number, number, number]) => {
      const [xx, xy, xz, yy, yz, zz] = term.hessian;
      return xx*v[0]*v[0] + 2*xy*v[0]*v[1] + 2*xz*v[0]*v[2]
        + yy*v[1]*v[1] + 2*yz*v[1]*v[2] + zz*v[2]*v[2];
    };
    expect(quadratic([1, 0, 0])).toBeGreaterThan(0);
    expect(quadratic([1, -3, 2])).toBeGreaterThan(0);
  });

  it('résout un système SPD et applique exactement la relaxation 1/2', () => {
    const matrix = [4, 1, 0, 3, 0, 2] as const;
    const rhs = [1, 2, -2] as const;
    const solved = solveSymmetricPositive3(matrix, rhs, 1e-12);
    expect(4 * solved[0] + solved[1]).toBeCloseTo(1, 8);
    expect(solved[0] + 3 * solved[1]).toBeCloseTo(2, 8);
    expect(2 * solved[2]).toBeCloseTo(-2, 8);
    const step = ipbfNewtonStep3([-1, -2, 2], matrix);
    expect(step[0]).toBeCloseTo(IPBF_JACOBI_RELAXATION * solved[0], 5);
    expect(step[1]).toBeCloseTo(IPBF_JACOBI_RELAXATION * solved[1], 5);
    expect(step[2]).toBeCloseTo(IPBF_JACOBI_RELAXATION * solved[2], 5);
  });

  it('reproduit le facteur énergétique des équations 17–18', () => {
    expect(ipbfDampingScale(0, 28, 10, 6)).toBeCloseTo(0.6);
    expect(ipbfDampingScale(60 * 28, 28, 10, 1)).toBe(1);
    expect(ipbfDampingScale(0, 28, 10, 12)).toBe(1);
    expect(ipbfDampingScale(Number.NaN, 28, Number.POSITIVE_INFINITY, 0)).toBe(1);
  });
});
