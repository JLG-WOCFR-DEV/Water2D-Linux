import { describe, expect, it } from 'vitest';
import { immersedMeshFraction, shapeOracle, type ShapePose } from '../src/next/dev/shapeMetrics';
import type { BakedBodies } from '../src/next/render/core/bodies/visuals';

// Plane x=0: exact signed distances at the four x texel centres, encoded as IEEE half floats.
const plane: BakedBodies = {
  n: 4,
  count: 1,
  extent: 1,
  samplesPerShape: 256,
  distances: Uint16Array.from({ length: 64 }, (_, i) => [0xba00, 0xb400, 0x3400, 0x3a00][i % 4]),
  materials: new Uint8Array(64),
  samples: new Float32Array(2048),
  inertia: new Float32Array(9),
};
const sphere: ShapePose = {
  centerMetres: [0, 0, 0],
  radiusMetres: 0.03,
  orientation: [0, 0, 0, 1],
  shape: 0,
  massOffset: [0, 0, 0],
};

describe('independent shape contact readback oracle', () => {
  it('interpolates the signed zero rather than the closest voxel or the traction samples', () => {
    const oracle = shapeOracle(plane);
    expect(oracle.localDistance(1, [0.125, 0.17, -0.23])).toBeCloseTo(0.125, 12);
    expect(oracle.localDistance(1, [-0.375, 0.3, 0.1])).toBeCloseTo(-0.375, 12);
    expect(oracle.surface({ ...sphere, shape: 1 }).every((p) => Math.abs(p[0]) < 1e-12)).toBe(true);
  });
  it('measures a rotated and ballasted shape in metres', () => {
    const body: ShapePose = {
      ...sphere,
      centerMetres: [0.1, 0.2, 0.3],
      shape: 1,
      radiusMetres: 0.04,
      orientation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
      massOffset: [0.25, 0, 0],
    };
    // Local x=0.5 => distance 0.02 m. COM shift makes the world point y=0.21 m.
    expect(shapeOracle(plane).distance(body, [0.1, 0.21, 0.3])).toBeCloseTo(0.02, 12);
  });
  it('distinguishes penetration from a gap and reports support heights', () => {
    const oracle = shapeOracle(plane),
      penetrating = oracle.pair(sphere, { ...sphere, centerMetres: [0, 0.058, 0] });
    expect(penetrating.penetrationMetres).toBeCloseTo(0.002, 4);
    const separated = oracle.pair(sphere, { ...sphere, centerMetres: [0, 0.065, 0] });
    expect(separated.penetrationMetres).toBe(0);
    expect(separated.signedGapMetres).toBeCloseTo(0.005, 4);
    expect(separated.upperBottomMetres - separated.lowerTopMetres).toBeCloseTo(0.005, 4);
  });
});

describe('continuous submerged volume', () => {
  const triangles: { a: number[]; b: number[]; c: number[]; normal: number[] }[] = [];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map((pair) => {
        const p = [0, 0, 0];
        p[axis] = sign;
        p[(axis + 1) % 3] = pair[0];
        p[(axis + 2) % 3] = pair[1];
        return p;
      });
      const normal = [0, 0, 0];
      normal[axis] = sign;
      triangles.push(
        { a: corners[0], b: corners[1], c: corners[2], normal },
        { a: corners[0], b: corners[2], c: corners[3], normal },
      );
    }
  it('clips partial cells continuously, including a flat face exactly at the waterline', () => {
    for (const [height, expected] of [
      [-2, 0],
      [-1, 0],
      [-0.5, 0.25],
      [0, 0.5],
      [0.8, 0.9],
      [1, 1],
      [2, 1],
    ]) {
      expect(immersedMeshFraction(triangles, [0, 1, 0], height)).toBeCloseTo(expected, 12);
    }
  });
  it('matches analytic triangular and tetrahedral cuts, independent of triangle winding', () => {
    expect(immersedMeshFraction(triangles, [1, 1, 0], -1)).toBeCloseTo(1 / 8, 12);
    expect(immersedMeshFraction(triangles, [1, 1, 1], -2)).toBeCloseTo(1 / 48, 12);
    expect(
      immersedMeshFraction(
        triangles.map((t) => ({ ...t, b: t.c, c: t.b })),
        [1, 1, 1],
        -2,
      ),
    ).toBeCloseTo(1 / 48, 12);
  });
});
