import { describe, expect, it } from 'vitest';
import type { Aabb, Vec3 } from '../src/next/contracts/common';
import { DEFAULT_SCENE, SCENE_UNIFORM_FLOATS, packSceneUniforms } from '../src/next/render/core/scene/environment';
import { bevelNormal, boxPlaneOcclusion, frameAt, frameBounds, paneBevelNormal } from '../src/next/render/core/scene/geometry';

const bounds: Aabb = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] };
function cosineRayOracle(point: Vec3, count = 32768): number {
  let hits = 0;
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count, angle = 2 * Math.PI * ((i * 0.6180339887498949) % 1);
    const direction = [Math.sqrt(u) * Math.cos(angle), Math.sqrt(1 - u), Math.sqrt(u) * Math.sin(angle)];
    let near = 0, far = Infinity;
    for (let axis = 0; axis < 3; axis++) {
      if (Math.abs(direction[axis]) < 1e-12) { if (point[axis] < bounds.min[axis] || point[axis] > bounds.max[axis]) far = -1; continue; }
      const a = (bounds.min[axis] - point[axis]) / direction[axis], b = (bounds.max[axis] - point[axis]) / direction[axis];
      near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    }
    if (far > near) hits++;
  }
  return hits / count;
}

describe('tank scene environment (M5)', () => {
  it('keeps the four prescribed pane/profile values and separates neutral visual colours from physical data', () => {
    expect(DEFAULT_SCENE.glass).toEqual({ ior: 1.5, thicknessMetres: 0.008, bevelMetres: 0.001 });
    expect(DEFAULT_SCENE.frame.widthMetres).toBe(0.006);
    expect(new Set(DEFAULT_SCENE.table.colorLinear).size).toBe(1); expect(new Set(DEFAULT_SCENE.floor.colorLinear).size).toBe(1);
    expect(DEFAULT_SCENE.directSunIntensity).toBe(0);
  });
  it('packs finite aligned uniforms and normalizes both extended source directions', () => {
    const packed = packSceneUniforms();
    expect(packed.length).toBe(SCENE_UNIFORM_FLOATS); expect(packed.length % 4).toBe(0); expect([...packed].every(Number.isFinite)).toBe(true);
    expect(Math.hypot(...packed.slice(24, 27))).toBeCloseTo(1, 6);
    expect([...packed.slice(32, 35)]).toEqual([0, 1, 0]);
    expect(packed[0]).toBe(1.5); expect(packed[1]).toBeCloseTo(0.001, 9); expect(packed[2]).toBeCloseTo(0.006, 9);
    expect(() => packSceneUniforms({ ...DEFAULT_SCENE, window: { ...DEFAULT_SCENE.window, direction: [0, 0, 0] } })).toThrow();
    expect(packSceneUniforms()).not.toBe(packed);
  });
  it('keeps flat panes flat and computes symmetric rounded edge and corner normals', () => {
    expect(bevelNormal([-0.3, 0.2, 0], bounds, 0.001)).toEqual([-1, 0, 0]);
    const edge = bevelNormal([-0.3, 0.4, 0], bounds, 0.001);
    expect(edge[0]).toBeCloseTo(-Math.SQRT1_2, 12); expect(edge[1]).toBeCloseTo(Math.SQRT1_2, 12);
    expect(Math.hypot(...bevelNormal([0.3, 0.4, 0.2], bounds, 0.001))).toBeCloseTo(1, 12);
    expect(() => bevelNormal([0, 0.2, 0], bounds, 0)).toThrow();
  });
  it('limits the frame to the specified edge profile rather than painting a whole pane', () => {
    expect(frameAt([-0.3, 0.4, 0], bounds, 0.006)).toBe(true);
    expect(frameAt([-0.3, 0.395, 0], bounds, 0.006)).toBe(true);
    expect(frameAt([-0.3, 0.393, 0], bounds, 0.006)).toBe(false);
    expect(frameAt([-0.3, 0.2, 0], bounds, 0.006)).toBe(false);
  });
  it('leaves a visible one-millimetre pane bevel just inside the six-millimetre frame', () => {
    expect(paneBevelNormal([-0.3, 0.2, 0], bounds, 0.001, 0.006)).toEqual([-1, 0, 0]);
    const bevel = paneBevelNormal([-0.3, 0.3935, 0], bounds, 0.001, 0.006);
    expect(bevel[0]).toBeCloseTo(-2 / Math.sqrt(5), 10); expect(bevel[1]).toBeCloseTo(1 / Math.sqrt(5), 10);
    expect(frameAt([-0.3, 0.3935, 0], bounds, 0.006)).toBe(false);
    expect(paneBevelNormal([-0.3, 0.3995, 0], bounds, 0.001, 0)[0]).toBeCloseTo(-2 / Math.sqrt(5), 10);
  });
  it('uses one frame outside the eight-millimetre pane, with no extra profile on its inner wall', () => {
    const envelope = frameBounds(bounds, 0.008);
    expect(envelope).toEqual({ min: [-0.308, -0.008, -0.20800000000000002], max: [0.308, 0.4, 0.20800000000000002] });
    expect(frameAt([0.308, 0.4, 0], envelope, 0.006)).toBe(true);
    expect(frameAt([0.3, 0.4, 0], envelope, 0.006)).toBe(false);
  });
  it('integrates the box occlusion with symmetry, contact and far-field limits', () => {
    expect(boxPlaneOcclusion([0, -0.0001, 0], bounds)).toBeGreaterThan(0.999);
    const near = boxPlaneOcclusion([0.4, -0.0001, 0.1], bounds);
    expect(near).toBeGreaterThan(0); expect(near).toBeLessThan(1);
    expect(boxPlaneOcclusion([-0.4, -0.0001, -0.1], bounds)).toBeCloseTo(near, 12);
    expect(boxPlaneOcclusion([20, -0.0001, 20], bounds)).toBeLessThan(0.001);
    expect(() => boxPlaneOcclusion([0, 0.1, 0], bounds)).toThrow();
  });
  it('agrees with independent cosine-weighted ray/box quadrature at four table positions', () => {
    for (const point of [[0.4, -0.0001, 0], [0.5, -0.0001, 0.5], [-0.35, -0.0001, 0.22], [0.8, -0.0001, -0.1]] as const) {
      expect(Math.abs(boxPlaneOcclusion(point, bounds) - cosineRayOracle(point)), `${point}`).toBeLessThan(0.005);
    }
  });
});
