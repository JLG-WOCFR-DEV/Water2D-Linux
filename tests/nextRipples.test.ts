import { describe, expect, it } from 'vitest';
import { RIPPLE, pointerDrops, rippleGrid, rippleSubsteps } from '../src/next/render/core/ripples';
import { PRODUCT_TANK } from '../src/next/liquid/productTank';

describe('R1 ripples', () => {
  it('covers the product tank at 1.2 mm per texel, and a long channel at 640 texels', () => {
    const grid = rippleGrid(PRODUCT_TANK.bounds);
    expect(grid.texelMetres).toBe(RIPPLE.texelMetres);
    expect(grid.dims).toEqual([500, 334]);
    expect(grid.originMetres).toEqual([-0.3, -0.2]);
    const channel = rippleGrid({ min: [0, 0, 0], max: [0.9, 0.2, 0.1] });
    expect(channel.texelMetres).toBeCloseTo(0.9 / 640, 12);
    expect(channel.dims).toEqual([640, 72]);
  });

  it('steps simulated time within the Courant limit, frozen at zero, lagging past the substep cap', () => {
    const limit = (RIPPLE.courant * RIPPLE.texelMetres) / RIPPLE.speedMPerSecond;
    const frame = rippleSubsteps(1 / 30, RIPPLE.texelMetres);
    expect(frame.count).toBe(Math.ceil(1 / 30 / limit));
    expect(frame.count * frame.dtSeconds).toBeCloseTo(1 / 30, 12);
    expect(frame.dtSeconds).toBeLessThanOrEqual(limit);
    expect(rippleSubsteps(0, RIPPLE.texelMetres)).toEqual({ count: 0, dtSeconds: 0 });
    expect(rippleSubsteps(Number.NaN, RIPPLE.texelMetres)).toEqual({ count: 0, dtSeconds: 0 });
    const slow = rippleSubsteps(0.5, RIPPLE.texelMetres);
    expect(slow.count).toBe(RIPPLE.maxSubsteps);
    expect(slow.dtSeconds).toBe(limit);
  });

  it('dips once on a press and dents along a stroke, deeper with speed, at most eight per stroke', () => {
    expect(pointerDrops(null, [0.1, 0.02], 0)).toEqual([
      { xMetres: 0.1, zMetres: 0.02, radiusMetres: 0.01, depthMm: -3 },
    ]);
    const stroke = pointerDrops([0, 0], [0.03, 0], 0.5);
    expect(stroke).toHaveLength(5);
    expect(stroke.at(-1)).toMatchObject({ xMetres: 0.03, zMetres: 0 });
    expect(stroke[0].depthMm).toBeCloseTo(-2.25 / Math.sqrt(5), 12);
    expect(pointerDrops([0, 0], [0.2, 0], 3)).toHaveLength(8);
    expect(pointerDrops([0, 0], [0.2, 0], 3)[0].depthMm).toBeCloseTo(-3 / Math.sqrt(8), 12);
    expect(pointerDrops([0, 0], [0, 0], 0)).toHaveLength(1);
  });
});
