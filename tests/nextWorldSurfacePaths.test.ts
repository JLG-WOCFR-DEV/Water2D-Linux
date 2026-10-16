import { describe, expect, it } from 'vitest';
import { decodeWorldPaths, isolateCubicRoots, WORLD_PATH_BYTES } from '../src/next/render/core/world/paths';

const samples = (fn: (u: number) => number) => [0, 1 / 3, 2 / 3, 1].map(fn) as [number, number, number, number];
describe('M13 cell roots and actual GPU path wire format, CPU publication', () => {
  it('isolates three known roots in one trilinear ray cell, even when endpoint signs miss two crossings', () => {
    const roots = isolateCubicRoots(samples(u => (u - 0.2) * (u - 0.5) * (u - 0.8))); if (!roots.ok) throw new Error(roots.detail);
    expect(roots.value).toHaveLength(3); roots.value.forEach((root, i) => expect(root).toBeCloseTo([0.2, 0.5, 0.8][i], 8));
  });
  it('handles linear, quadratic, endpoint and empty cells without fabricating a tangent crossing', () => {
    for (const expected of [0, 0.37, 1]) { const result = isolateCubicRoots(samples(u => u - expected)); expect(result.ok && result.value[0]).toBeCloseTo(expected, 8); }
    expect(isolateCubicRoots(samples(u => (u - 0.5) ** 2))).toMatchObject({ code: 'unresolved' });
    expect(isolateCubicRoots([0, 0, 0, 0])).toMatchObject({ code: 'unresolved' });
    expect(isolateCubicRoots([1, 1, 1, 1])).toEqual({ ok: true, value: [] });
    expect(isolateCubicRoots([NaN, 0, 1, 2])).toMatchObject({ code: 'invalid-input' });
  });
  it('does not turn an exactly bisected interior root into a false endpoint root', () => {
    const result = isolateCubicRoots(samples(u => (u - 0.25) * (u - 0.75)));
    if (!result.ok) throw new Error(result.detail);
    expect(result.value).toHaveLength(2); expect(result.value[0]).toBeCloseTo(0.25, 8); expect(result.value[1]).toBeCloseTo(0.75, 8);
  });
  it('validates a synthetic six-interface air/glass/water/air/water/glass/air packet with its exact GPU layout', () => {
    const bytes = new ArrayBuffer(WORLD_PATH_BYTES), f = new Float32Array(bytes), u = new Uint32Array(bytes);
    f.set([0, 0, 1, 0]); u.set([6, 0, 20, 30], 4);
    const kinds = [0, 1, 2, 0, 2, 1, 0];
    for (let hit = 0; hit < 6; hit++) { const at = 8 + hit * 8; f.set([(hit + 1) / 10, 1, 0, 0], at); u.set([kinds[hit], 0, kinds[hit + 1], 0], at + 4); }
    expect(decodeWorldPaths(bytes, 1, 1e-6)[0]).toMatchObject({ pixel: [20, 30], validation: { ok: true }, path: { interfaces: { length: 6 } } });
    expect(decodeWorldPaths(bytes, 1, 1e-6, 4)[0].validation).toMatchObject({ code: 'overflow' });
    u[5] = 1; expect(decodeWorldPaths(bytes, 1, 1e-6)[0].validation).toMatchObject({ code: 'overflow' });
    u[5] = 2 + (3 << 4) + (8 << 16); expect(decodeWorldPaths(bytes, 1, 1e-6)[0]).toMatchObject({ status: 2, reflections: 3, reason: 8, validation: { code: 'unresolved' } });
    u[5] = 0; u[8 + 4] = 2; expect(decodeWorldPaths(bytes, 1, 1e-6)[0].validation).toMatchObject({ code: 'unresolved' });
  });
});
