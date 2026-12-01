import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBakedBodies } from '../src/next/render/core/bodies/visuals';
import {
  shapeSurfaceTriangles,
  shapeTractionQuadrature,
  SHAPE_TRACTION_SAMPLES,
} from '../src/next/liquid/apic/shapeQuadrature';
import { immersedMeshFraction } from '../src/next/dev/shapeMetrics';

const file = readFileSync(new URL('../src/next/render/core/bodies/assets/bodies.sdf', import.meta.url));
const baked = parseBakedBodies(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));

describe('dense baked-SDF traction quadrature', () => {
  it('preserves Archimedes force for any linear pressure, with positive areas and unit normals', () => {
    const dense = shapeTractionQuadrature(baked),
      gradient = [0.7, -9.81, 1.2];
    for (let shape = 0; shape < baked.count; shape++) {
      let volume = 0;
      const force = [0, 0, 0];
      for (let k = 0; k < baked.samplesPerShape; k++) {
        const o = (shape * baked.samplesPerShape + k) * 8;
        for (let a = 0; a < 3; a++)
          volume += (baked.samples[o + a] * baked.samples[o + 4 + a] * baked.samples[o + 3]) / 3;
      }
      for (let k = 0; k < SHAPE_TRACTION_SAMPLES; k++) {
        const o = (shape * SHAPE_TRACTION_SAMPLES + k) * 8,
          area = dense[o + 3];
        expect(area).toBeGreaterThan(0);
        expect(Math.hypot(...dense.slice(o + 4, o + 7))).toBeCloseTo(1, 6);
        const pressure = 12 + gradient.reduce((sum, g, a) => sum + g * dense[o + a], 0);
        for (let a = 0; a < 3; a++) force[a] -= pressure * area * dense[o + 4 + a];
      }
      for (let a = 0; a < 3; a++) expect(force[a]).toBeCloseTo(-gradient[a] * volume, 5);
    }
    expect(shapeTractionQuadrature(baked)).toBe(dense);
  });
  it('closes the full SDF surface and its complementary planar cuts', () => {
    for (let shape = 0; shape < baked.count; shape++) {
      const mesh = shapeSurfaceTriangles(baked, shape);
      expect(immersedMeshFraction(mesh, [0, 1, 0], -3)).toBe(0);
      expect(immersedMeshFraction(mesh, [0, 1, 0], 3)).toBeCloseTo(1, 12);
      const normal = [0.4, 0.7, 0.2];
      expect(
        immersedMeshFraction(mesh, normal, 0.31) +
          immersedMeshFraction(
            mesh,
            normal.map((v) => -v),
            -0.31,
          ),
      ).toBeCloseTo(1, 10);
    }
    expect(immersedMeshFraction(shapeSurfaceTriangles(baked, 1), [0.3, 0.7, 0.2], 0)).toBeCloseTo(0.5, 8);
  });
  it('resolves partial hydrostatic buoyancy to 2% against the full clipped SDF volume', () => {
    const dense = shapeTractionQuadrature(baked);
    for (let shape = 0; shape < baked.count; shape++) {
      const mesh = shapeSurfaceTriangles(baked, shape);
      let volume = 0;
      for (let k = 0; k < SHAPE_TRACTION_SAMPLES; k++) {
        const o = (shape * SHAPE_TRACTION_SAMPLES + k) * 8;
        volume += dense[o + 1] * dense[o + 5] * dense[o + 3];
      }
      for (const height of [-0.4, -0.2, 0, 0.2, 0.4]) {
        let up = 0;
        for (let k = 0; k < SHAPE_TRACTION_SAMPLES; k++) {
          const o = (shape * SHAPE_TRACTION_SAMPLES + k) * 8;
          up -= Math.max(0, height - dense[o + 1]) * dense[o + 5] * dense[o + 3];
        }
        const expected = volume * immersedMeshFraction(mesh, [0, 1, 0], height);
        expect(Math.abs(up / expected - 1)).toBeLessThan(0.02);
      }
    }
  });
});
