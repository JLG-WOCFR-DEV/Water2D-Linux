import { describe, expect, it } from 'vitest';
import type { GravityField } from '../src/next/scene-v2/types';
import { packPreviewGravityFields, PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT as scale,
  PREVIEW_GRAVITY_LIMITS, radialGravityWgsl } from '../src/next/water/radialGravity';

const world = { min: [-220, 0, -220], max: [220, 300, 220] } as const;
const tank = { min: [-200, 0, -200], max: [200, 300, 200] } as const;
const domain = { world, tank };
const field = (patch: Partial<GravityField> = {}): GravityField => ({ id: 'one', kind: 'attractor',
  centerMetres: [0.1, 0.35, 0], rangeMetres: 0.4, softeningMetres: 0.04,
  maxAccelerationMPerSecond2: 12, profile: 'softened-quadratic-v1', contribution: 'external',
  affectOutsideTank: false, affectFluid: true, affectBodies: true, enabled: true, ...patch });

describe('bounded next preview gravity adapter', () => {
  it('converts SI positions and acceleration to declared legacy world units without changing scopes', () => {
    const packed = packPreviewGravityFields([field(), field({ id: 'two', kind: 'repulsor',
      affectBodies: false, affectOutsideTank: true, enabled: false })], domain);
    expect(packed).toHaveLength(PREVIEW_GRAVITY_LIMITS.maxFields * 12);
    expect(packed[0]).toBeCloseTo(0.1 / scale);
    expect(packed[1]).toBeCloseTo(0.35 / scale);
    expect(packed[3]).toBeCloseTo(0.4 / scale);
    expect(packed[4]).toBeCloseTo(0.04 / scale);
    expect(packed[5]).toBeCloseTo(12 / scale);
    expect(packed[6]).toBe(-1);
    expect(Array.from(packed.slice(8, 12))).toEqual([1, 1, 0, 1]);
    expect(packed[18]).toBe(1);
    expect(Array.from(packed.slice(20, 24))).toEqual([1, 0, 1, 0]);
  });
  it('rejects unsupported field budgets, unbounded inputs and malformed domains before GPU allocation', () => {
    expect(() => packPreviewGravityFields(Array.from({ length: 5 }, (_, index) => field({ id: String(index) })), domain)).toThrow();
    expect(() => packPreviewGravityFields([field(), field()], domain)).toThrow();
    expect(() => packPreviewGravityFields([field({ softeningMetres: 0 })], domain)).toThrow();
    expect(() => packPreviewGravityFields([field({ maxAccelerationMPerSecond2: 21 })], domain)).toThrow();
    expect(() => packPreviewGravityFields([field({ centerMetres: [3, 0.35, 0] })], domain)).toThrow();
    expect(() => packPreviewGravityFields([field()], { world: tank, tank: world })).toThrow();
  });
  it('keeps each GPU impulse accumulator below signed 32-bit overflow at the declared budgets', () => {
    expect(radialGravityWgsl).toContain(`const LEDGER_GROUPS = ${PREVIEW_GRAVITY_LIMITS.ledgerGroups}u;`);
    const acceleration = PREVIEW_GRAVITY_LIMITS.maxFields * PREVIEW_GRAVITY_LIMITS.maxAccelerationMPerSecond2;
    const particleMass = 1000 * (16 * scale) ** 3;
    const maxBodyMass = 2.8 * 1000 * 4 * Math.PI / 3 * (30 * scale) ** 3;
    const worstFirstGroupImpulse = (64 * particleMass + PREVIEW_GRAVITY_LIMITS.maxBodies * maxBodyMass)
      * acceleration / 120;
    expect(worstFirstGroupImpulse * PREVIEW_GRAVITY_LIMITS.impulseFixedPoint).toBeLessThan(2 ** 31 - 1);
  });
});
