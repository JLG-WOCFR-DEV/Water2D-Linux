import { describe, expect, it } from 'vitest';
import { resolveBenchTier } from '../src/next/dev/benchTier';
import { DEFAULT_TIER, TIERS } from '../src/next/liquid/apic/layout';

describe('resolveBenchTier (N2a)', () => {
  it('preserves DEFAULT_TIER settings on legacy calls without ?profile=', () => {
    const res = resolveBenchTier(new URLSearchParams('counts=262144'), 262144);
    expect(res.profile).toBe('legacy');
    expect(res.tier.targetParticles).toBe(262144);
    expect(res.tier.flipRatio).toBe(DEFAULT_TIER.flipRatio);
    expect(res.tier.surfaceFlipRatio).toBe(DEFAULT_TIER.surfaceFlipRatio);
    expect(res.tier.quantumSeconds).toBeUndefined();
    expect(res.overrides).toEqual({ targetParticles: 262144 });
  });

  it('initializes from runtime TIERS when ?profile= is provided', () => {
    const high = resolveBenchTier(new URLSearchParams('profile=high'));
    expect(high.profile).toBe('high');
    expect(high.tier.targetParticles).toBe(TIERS.high.targetParticles);
    expect(high.tier.quantumSeconds).toBe(TIERS.high.quantumSeconds);
    expect(high.tier.flipRatio).toBe(TIERS.high.flipRatio);
    expect(high.tier.surfaceFlipRatio).toBe(TIERS.high.surfaceFlipRatio);
    expect(high.overrides).toEqual({});

    const ultra = resolveBenchTier(new URLSearchParams('profile=ultra'));
    expect(ultra.profile).toBe('ultra');
    expect(ultra.tier.targetParticles).toBe(524_288);
    expect(ultra.tier.quantumSeconds).toBe(1 / 60);
  });

  it('records explicit overrides on top of a product profile', () => {
    const res = resolveBenchTier(new URLSearchParams('profile=high&flip=0.35&substeps=4&quantum=120'));
    expect(res.profile).toBe('high');
    expect(res.tier.flipRatio).toBe(0.35);
    expect(res.tier.surfaceFlipRatio).toBe(TIERS.high.surfaceFlipRatio);
    expect(res.tier.substepsPerQuantum).toBe(4);
    expect(res.tier.quantumSeconds).toBeCloseTo(1 / 120, 9);
    expect(res.overrides).toEqual({
      flipRatio: 0.35,
      quantumSeconds: 1 / 120,
      substepsPerQuantum: 4,
    });
  });

  it('rejects unknown profile names', () => {
    expect(() => resolveBenchTier(new URLSearchParams('profile=extreme'))).toThrow(/Invalid profile/);
  });

  it('parses and validates N2b/N2c densityMode parameters and records them in overrides', () => {
    const p = resolveBenchTier(
      new URLSearchParams('profile=default&densityMode=pressure&pressureDensityRate=3'),
    );
    expect(p.tier.densityMode).toBe('pressure');
    expect(p.tier.pressureDensityRate).toBe(3);
    expect(p.overrides).toEqual({ densityMode: 'pressure', pressureDensityRate: 3 });

    const r = resolveBenchTier(
      new URLSearchParams(
        'profile=high&densityMode=residual&pressureDensityRate=5&residualThreshold=0.02&residualCadence=4',
      ),
    );
    expect(r.tier.densityMode).toBe('residual');
    expect(r.tier.pressureDensityRate).toBe(5);
    expect(r.tier.densityResidualThreshold).toBe(0.02);
    expect(r.tier.densityResidualCadence).toBe(4);
    expect(r.overrides).toEqual({
      densityMode: 'residual',
      pressureDensityRate: 5,
      densityResidualThreshold: 0.02,
      densityResidualCadence: 4,
    });

    expect(() => resolveBenchTier(new URLSearchParams('densityMode=magic'))).toThrow(/Invalid densityMode/);
    expect(() => resolveBenchTier(new URLSearchParams('pressureDensityRate=-1'))).toThrow(
      /Invalid pressureDensityRate/,
    );
    expect(() => resolveBenchTier(new URLSearchParams('residualThreshold=-0.01'))).toThrow(
      /Invalid residualThreshold/,
    );
    expect(() => resolveBenchTier(new URLSearchParams('residualCadence=0'))).toThrow(
      /Invalid residualCadence/,
    );
  });

  it('leaves the E1 switches out of the tier until asked, and records them', () => {
    const off = resolveBenchTier(new URLSearchParams('profile=default'));
    for (const key of [
      'advection',
      'centredAffine',
      'bowlDamping',
      'sloshDamping',
      'slowViscosity',
      'shiftAfterMove',
      'energyBudget',
    ])
      expect(off.tier).not.toHaveProperty(key);
    const on = resolveBenchTier(
      new URLSearchParams(
        'profile=default&advection=grid_rk2&affine=centred&bowlDamping=0&slowViscosity=0&shiftOrder=after&energyBudget=1',
      ),
    );
    expect(on.tier).toMatchObject({
      advection: 'grid_rk2',
      centredAffine: true,
      bowlDamping: 0,
      slowViscosity: 0,
      shiftAfterMove: true,
      energyBudget: 1,
    });
    expect(on.overrides).toEqual({
      shiftOrder: 'after',
      energyBudget: 1,
      advection: 'grid_rk2',
      affine: 'centred',
      bowlDamping: 0,
      slowViscosity: 0,
    });
    expect(() => resolveBenchTier(new URLSearchParams('advection=rk4'))).toThrow(/Invalid advection/);
    expect(() => resolveBenchTier(new URLSearchParams('bowlDamping=-1'))).toThrow(/Invalid bowlDamping/);
  });
});
