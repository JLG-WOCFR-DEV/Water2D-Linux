import { describe, expect, it } from 'vitest';
import { particleAreaProxy2d } from './oracles/particleAreaProxy2d';

describe('RF-20 independent 2D disc-union area proxy', () => {
  const particle = (x: number, y: number) => ({ position: [x, y], restVolume: 0.01 });

  it('approximates one disc area and adds two disjoint discs', () => {
    const single = particleAreaProxy2d([particle(0, 0)], 0.002);
    const separate = particleAreaProxy2d([particle(0, 0), particle(0.3, 0)], 0.002);
    expect(Math.abs(single.area / single.nominalArea - 1)).toBeLessThan(0.01);
    expect(Math.abs(separate.area / (2 * single.area) - 1)).toBeLessThan(0.01);
  });

  it('reports less occupied area for overlapping particles without changing nominal area', () => {
    const separate = particleAreaProxy2d([particle(0, 0), particle(0.2, 0)], 0.002);
    const overlap = particleAreaProxy2d([particle(0, 0), particle(0.04, 0)], 0.002);
    expect(overlap.nominalArea).toBe(separate.nominalArea);
    expect(overlap.area).toBeLessThan(separate.area);
  });

  it('rejects an unbounded diagnostic grid', () => {
    expect(() => particleAreaProxy2d([particle(0, 0)], 0.000001)).toThrow(/exceeds budget/);
  });
});
