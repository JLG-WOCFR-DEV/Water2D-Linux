import { describe, expect, it } from 'vitest';
import { sphereHydrostaticBoundary3d } from '../src/next/mpm/sphereHydrostaticBoundary3d';

const density = 1000, gravity = 9.81, dt = 1 / 120, radius = 0.12;
const grid = { originMetres: [0, 0, 0] as const,
  dimensions: [8, 8, 8] as const, cellSizeMetres: 0.05 };
const sphereVolume = 4 * Math.PI * radius ** 3 / 3;
const run = (center: readonly [number, number, number], surface: number) =>
  sphereHydrostaticBoundary3d({ centerMetres: center, radiusMetres: radius,
    freeSurfaceYMetres: surface, waterDensityKgPerM3: density,
    gravityMPerSecond2: gravity, stepSeconds: dt, grid });

const relative = (actual: number, expected: number): number =>
  Math.abs(actual - expected) / Math.max(Math.abs(expected), 1e-15);

describe('RF-24 bounded 3D sphere pressure boundary', () => {
  it('derives full immersion traction from cut-cell volume and face moments', () => {
    const result = run([0.2, 0.2, 0.2], 0.4);
    const expectedImpulse = density * gravity * dt * sphereVolume;
    expect(relative(result.displacedVolumeCubicMetres, sphereVolume)).toBeLessThan(1e-5);
    expect(relative(result.bodyPressureImpulseKgMPerSecond[1], expectedImpulse)).toBeLessThan(1e-5);
    expect(Math.abs(result.bodyPressureImpulseKgMPerSecond[0])).toBeLessThan(1e-8);
    expect(Math.abs(result.bodyPressureImpulseKgMPerSecond[2])).toBeLessThan(1e-8);
    for (let axis = 0; axis < 3; axis++) {
      expect(result.bodyPressureImpulseKgMPerSecond[axis]
        + result.fluidBoundaryImpulseKgMPerSecond[axis]).toBeCloseTo(0, 12);
    }
  });
  it('keeps a half-immersed sphere neutral at half density across a subcell shift', () => {
    for (const center of [[0.2, 0.2, 0.2], [0.217, 0.205, 0.213]] as const) {
      const result = run(center, center[1]);
      const expected = sphereVolume / 2;
      expect(relative(result.displacedVolumeCubicMetres, expected)).toBeLessThan(1e-5);
      expect(relative(result.bodyPressureImpulseKgMPerSecond[1],
        density * gravity * dt * expected)).toBeLessThan(1e-5);
      const neutralMass = density * sphereVolume / 2;
      expect(Math.abs(result.bodyPressureImpulseKgMPerSecond[1]
        - neutralMass * gravity * dt)).toBeLessThan(1e-5);
      const fluidCells = result.cellFluidBoundaryImpulseKgMPerSecond;
      const bodyCells = result.cellBodyPressureImpulseKgMPerSecond;
      for (let i = 0; i < bodyCells.length; i++) {
        expect(bodyCells[i] + fluidCells[i]).toBe(0);
      }
    }
  });
  it('distinguishes light, neutral and heavy bodies without applying buoyancy twice', () => {
    const result = run([0.2, 0.2, 0.2], 0.4);
    const pressure = result.bodyPressureImpulseKgMPerSecond[1];
    const net = (ratio: number) => pressure - density * sphereVolume * ratio * gravity * dt;
    expect(net(0.5)).toBeGreaterThan(0);
    expect(Math.abs(net(1))).toBeLessThan(1e-5);
    expect(net(2)).toBeLessThan(0);
    const dry = run([0.2, 0.27, 0.2], 0.1);
    expect(dry.bodyPressureImpulseKgMPerSecond[1]).toBe(0);
    expect(dry.displacedVolumeCubicMetres).toBe(0);
  });
  it('refuses a sphere crossing the unmodelled world boundary', () => {
    expect(() => run([0.05, 0.2, 0.2], 0.4)).toThrow(RangeError);
  });
});
