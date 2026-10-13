import { describe, expect, it } from 'vitest';
import { createMpmFixedPointPlan, packMpmP2gFixture,
  type MpmP2gFixture } from '../src/next/mpm/fixedPoint';

const fixture: MpmP2gFixture = {
  width: 21, height: 21, origin: [0, 0], gravity: [0, -9.81],
  limits: { particleCapacity: 3, massMax: 2, speedMax: 2, affineMax: 1,
    restVolumeMax: 0.002, bulkModulus: 1000, jBounds: [0.5, 1.5],
    dx: 0.1, dt: 0.001 },
  particles: [{ position: [1, 1], velocity: [0.25, -0.125], mass: 1,
    restVolume: 0.001, J: 0.9, affine: [0.5, 0, 0, -0.25] }],
};

describe('RF-21 fixed-point P2G admission', () => {
  it('bounds every possible signed atomic prefix with headroom', () => {
    const plan = createMpmFixedPointPlan(fixture.limits);
    expect(plan.massScale).toBeGreaterThan(0);
    expect(plan.momentumScale).toBeGreaterThan(0);
    expect(plan.nodeOccupancyMax).toBe(3);
    expect(fixture.limits.massMax * plan.massScale + 1).toBeLessThan(2 ** 23);
    expect(4 * (plan.massAbsolutePerNode * plan.massScale + 9 * fixture.limits.particleCapacity))
      .toBeLessThan(2_147_483_647);
    expect(4 * (plan.momentumAbsolutePerNode * plan.momentumScale + 9 * fixture.limits.particleCapacity))
      .toBeLessThan(2_147_483_647);
    expect(plan.momentumQuantizationError).toBe(9 * 3 / plan.momentumScale);
  });

  it('rejects unrepresentable capacity instead of overflowing atomics', () => {
    expect(() => createMpmFixedPointPlan({ ...fixture.limits,
      particleCapacity: 1_000_000, massMax: 1_000_000 })).toThrow(/capacity exceeded/);
  });

  it('packs an admitted stencil and refuses velocity, J and border violations', () => {
    const packed = packMpmP2gFixture(fixture);
    expect(packed.particles).toHaveLength(12);
    expect(new DataView(packed.params).getUint32(8, true)).toBe(1);
    expect(new DataView(packed.params).getUint32(12, true)).toBe(3);
    expect(new DataView(packed.params).getFloat32(28, true)).toBe(packed.plan.massScale);
    expect(new DataView(packed.params).getFloat32(52, true)).toBeCloseTo(-9.81, 5);
    expect(new DataView(packed.params).getFloat32(64, true)).toBe(fixture.limits.speedMax);
    expect(new DataView(packed.params).getFloat32(68, true)).toBe(fixture.limits.affineMax);
    expect(new DataView(packed.params).getFloat32(72, true)).toBe(0);
    const first = fixture.particles[0];
    expect(() => packMpmP2gFixture({ ...fixture, particles: [{ ...first, velocity: [3, 0] }] }))
      .toThrow(/bounds/);
    expect(() => packMpmP2gFixture({ ...fixture, particles: [{ ...first, J: 2 }] }))
      .toThrow(/bounds/);
    expect(() => packMpmP2gFixture({ ...fixture, particles: [{ ...first, position: [0, 1] }] }))
      .toThrow(/stencil/);
    expect(() => packMpmP2gFixture({ ...fixture, gravity: [Infinity, 0] }))
      .toThrow(/gravity/);
    expect(() => createMpmFixedPointPlan({ ...fixture.limits, dx: Number.MIN_VALUE }))
      .toThrow(/positive in f32/);
  });

  it('admits a basin inside a larger world and rejects walls without stencil margins', () => {
    const walls = { min: [0.5, 0.5], max: [1.5, 1.5], openTop: true } as const;
    const packed = packMpmP2gFixture({ ...fixture, walls });
    const view = new DataView(packed.params);
    expect(view.getFloat32(72, true)).toBe(1);
    expect(view.getFloat32(76, true)).toBe(1);
    expect(view.getFloat32(80, true)).toBe(0.5);
    expect(view.getFloat32(92, true)).toBe(1.5);
    expect(() => packMpmP2gFixture({ ...fixture,
      walls: { ...walls, min: [0.1, 0.5] } })).toThrow(/grid margins/);
  });

  it('admits local occupancy independently of the total particle capacity', () => {
    const global = createMpmFixedPointPlan({ ...fixture.limits, particleCapacity: 100_000 });
    const local = createMpmFixedPointPlan({ ...fixture.limits,
      particleCapacity: 100_000, nodeOccupancyMax: 256 });
    expect(local.massScale).toBeGreaterThan(global.massScale);
    expect(local.momentumScale).toBeGreaterThan(global.momentumScale);
    expect(local.massAbsolutePerNode).toBe(256 * fixture.limits.massMax);
    expect(local.nodeOccupancyMax).toBe(256);
    expect(4 * (local.massAbsolutePerNode * local.massScale + 9 * 256))
      .toBeLessThan(2_147_483_647);
    expect(() => createMpmFixedPointPlan({ ...fixture.limits,
      particleCapacity: 100_000, nodeOccupancyMax: 100_001 })).toThrow(/nodeOccupancyMax/);
  });
});
