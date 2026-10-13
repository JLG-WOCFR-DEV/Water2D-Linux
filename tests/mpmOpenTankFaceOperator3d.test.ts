import { describe, expect, it } from 'vitest';
import { openTankIntegratedDivergence3d, openTankPressureTranspose3d,
  openTankPressureVelocity3d } from './oracles/mpmOpenTankFaceOperator3d';
import { openTankSupportTopology3d } from './oracles/mpmOpenTankSupportTopology3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;

describe('open-tank fragment divergence and pressure transpose', () => {
  it('keeps a closed wall impermeable and pressure correction zero there', () => {
    const topology = openTankSupportTopology3d([1.5, 1.2, 1.2], 0.1, walls);
    const pressure = Float64Array.from(topology.cellVolumeCubicMetres,
      (_, cell) => cell % topology.intervalDimensions[0] === 0 ? 1 : 0);
    const correction = openTankPressureVelocity3d(topology, pressure,
      0.01, 1000);
    const wallIndices = topology.faces.flatMap((face, index) => face.axis === 0
      && face.plane === 1.53 ? [index] : []);
    expect(wallIndices.length).toBeGreaterThan(0);
    expect(wallIndices.every(index => !topology.faces[index].open
      && correction[index] === 0)).toBe(true);
    const invalid = Float64Array.from(correction);
    invalid[wallIndices[0]] = 0.1;
    expect(() => openTankIntegratedDivergence3d(topology, invalid))
      .toThrow(/solid face/);
  });

  it('scales pressure flux with the exact free-rim aperture', () => {
    const measure = (epsilon: number) => {
      const topology = openTankSupportTopology3d([1.5, 1.35 + epsilon,
        1.2], 0.1, walls);
      const pressure = Float64Array.from(topology.cellVolumeCubicMetres,
        (_, cell) => cell % topology.intervalDimensions[0] === 0 ? 1 : 0);
      const velocity = openTankPressureVelocity3d(topology, pressure,
        0.01, 1000);
      return topology.faces.reduce((sum, face, index) => sum +
        (face.axis === 0 && face.plane === 1.53
          ? face.areaSquareMetres * velocity[index] : 0), 0);
    };
    expect(measure(0)).toBe(0);
    expect(measure(1e-4)).toBeGreaterThan(0);
    expect(measure(1e-4) / measure(1e-5)).toBeCloseTo(10, 3);
  });

  it('uses exactly adjoint area-weighted divergence and pressure columns', () => {
    const topology = openTankSupportTopology3d([1.5, 1.45, 1.2], 0.1, walls);
    const pressure = Float64Array.from(topology.cellVolumeCubicMetres,
      (_, index) => 0.3 * index - 0.1);
    const velocity = Float64Array.from(topology.faces,
      (face, index) => face.open ? Math.sin(index + 1) : 0);
    const divergence = openTankIntegratedDivergence3d(topology, velocity);
    const transpose = openTankPressureTranspose3d(topology, pressure);
    const left = pressure.reduce((sum, value, index) =>
      sum + value * divergence[index], 0);
    const right = transpose.reduce((sum, value, index) =>
      sum + value * velocity[index], 0);
    expect(Math.abs(left - right)).toBeLessThan(1e-12);
    expect(Math.abs(divergence.reduce((sum, value) => sum + value, 0)))
      .toBeLessThan(1e-12);
    expect(topology.cellVolumeCubicMetres.reduce((sum, value) => sum + value, 0))
      .toBeCloseTo(0.3 ** 3, 12);
  });
});
