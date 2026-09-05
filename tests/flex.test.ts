import { describe, expect, it } from 'vitest';
import { FLEX_MU, dampTangential, resolveDisks2, sphereInertia } from '../src/flex';

describe('Flex unifié (Macklin 2014, contacts)', () => {
  it('Coulomb atténue la tangente sans toucher la normale', () => {
    const n: [number, number, number] = [0, 1, 0];
    const vrel: [number, number, number] = [10, 4, 0];
    const out = dampTangential(vrel, n, 1);
    expect(out[1]).toBeCloseTo(4);
    expect(out[0]).toBeCloseTo(0);
    expect(out[2]).toBeCloseTo(0);
  });

  it('mu 0 laisse la vitesse relative', () => {
    const out = dampTangential([3, 0, 4], [0, 1, 0], 0);
    expect(out[0]).toBeCloseTo(3);
    expect(out[2]).toBeCloseTo(4);
  });

  it('FLEX_MU est dans (0, 1)', () => {
    expect(FLEX_MU).toBeGreaterThan(0);
    expect(FLEX_MU).toBeLessThan(1);
  });

  it('inertie sphère croît comme r^4', () => {
    expect(sphereInertia(20)).toBeGreaterThan(sphereInertia(10));
    expect(sphereInertia(20) / sphereInertia(10)).toBeCloseTo(16);
  });

  it('disques 2D : sépare une pénétration et inverse la normale', () => {
    const h = resolveDisks2(0, 0, 10, 0, 20, 10, 0, -10, 0, 20);
    expect(Math.hypot(h.bx - h.ax, h.by - h.ay)).toBeGreaterThan(41.9);
    expect(h.avx).toBeLessThan(10);
    expect(h.bvx).toBeGreaterThan(-10);
  });
});
