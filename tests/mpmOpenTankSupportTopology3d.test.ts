import { describe, expect, it } from 'vitest';
import { openTankSupportComponent3d, openTankSupportTopology3d } from './oracles/mpmOpenTankSupportTopology3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const same = (center: readonly [number, number, number],
  first: readonly [number, number, number],
  second: readonly [number, number, number]) => {
  const topology = openTankSupportTopology3d(center, 0.1, walls);
  return openTankSupportComponent3d(topology, first)
    === openTankSupportComponent3d(topology, second);
};

describe('open-tank support components from exact face patches', () => {
  it('connects interior and above-rim particles through the open top', () => {
    expect(same([1.5, 1.5, 1.2], [1.5, 1.49, 1.2],
      [1.5, 1.51, 1.2])).toBe(true);
  });

  it('separates the two sides of a wall when the support does not reach the rim', () => {
    expect(same([1.5, 1.2, 1.2], [1.5, 1.2, 1.2],
      [1.56, 1.2, 1.2])).toBe(false);
  });

  it('connects the outside around the bottom corner, but excludes the interior', () => {
    const topology = openTankSupportTopology3d([1.5, 0.8, 1.2], 0.1, walls);
    const beside = openTankSupportComponent3d(topology, [1.56, 0.84, 1.2]);
    const below = openTankSupportComponent3d(topology, [1.49, 0.78, 1.2]);
    const interior = openTankSupportComponent3d(topology, [1.49, 0.84, 1.2]);
    expect(beside).toBe(below);
    expect(interior).not.toBe(beside);
    expect(topology.componentCount).toBe(2);
  });

  it('does not connect through a zero-width slit at the exact rim tangent', () => {
    const tangent = openTankSupportTopology3d([1.5, 1.35, 1.2], 0.1, walls);
    expect(openTankSupportComponent3d(tangent, [1.5, 1.4, 1.2]))
      .not.toBe(openTankSupportComponent3d(tangent, [1.56, 1.4, 1.2]));
    const open = openTankSupportTopology3d([1.5, 1.350001, 1.2], 0.1, walls);
    expect(openTankSupportComponent3d(open, [1.5, 1.4, 1.2]))
      .toBe(openTankSupportComponent3d(open, [1.56, 1.4, 1.2]));
  });

  it('gives the rim passage an aperture that vanishes with its width', () => {
    const aperture = (epsilon: number) => {
      const topology = openTankSupportTopology3d([1.5, 1.35 + epsilon,
        1.2], 0.1, walls);
      return topology.faces.filter(face => face.axis === 0
        && face.plane === 1.53 && face.open)
        .reduce((sum, face) => sum + face.areaSquareMetres, 0);
    };
    expect(aperture(0)).toBe(0);
    expect(aperture(1e-4)).toBeCloseTo(3e-5, 12);
    expect(aperture(1e-5)).toBeCloseTo(3e-6, 12);
  });

  it('records closed faces with zero conductance and positive area', () => {
    const topology = openTankSupportTopology3d([1.5, 1.2, 1.2], 0.1, walls);
    const wallPatches = topology.faces.filter(face => face.axis === 0
      && face.plane === 1.53);
    expect(wallPatches.length).toBeGreaterThan(0);
    expect(wallPatches.every(face => !face.open
      && face.areaSquareMetres > 0 && face.conductanceMetres === 0)).toBe(true);
  });

  it('classifies an ulp-wide interior patch by bounds rather than rounded midpoint', () => {
    const translatedWalls = { min: [0.5, 1, 0.5],
      max: [1.53, 2, 1.5], openTop: true } as const;
    const topology = openTankSupportTopology3d([1.5, 0.8500000000000002,
      1.2], 0.1, translatedWalls);
    const tiny = topology.faces.filter(face => face.axis === 0
      && face.plane === translatedWalls.max[0]
      && face.areaSquareMetres < 1e-15);
    expect(tiny.length).toBeGreaterThan(0);
    expect(tiny.every(face => !face.open
      && face.conductanceMetres === 0)).toBe(true);
  });

  it('refuses face areas that overflow floating-point resolution', () => {
    expect(() => openTankSupportTopology3d([1e308, 1e308, 1e308],
      1e307, { min: [5e307, 5e307, 5e307],
        max: [1.03e308, 1.5e308, 1.5e308], openTop: true }))
      .toThrow(/not resolved/);
  });

  it('rejects an out-of-support query', () => {
    const topology = openTankSupportTopology3d([1.5, 1.5, 1.2], 0.1, walls);
    expect(() => openTankSupportComponent3d(topology, [2, 1.5, 1.2]))
      .toThrow(/outside nodal support/);
    expect(() => openTankSupportComponent3d(topology, [1.65, 1.5, 1.2]))
      .toThrow(/outside nodal support/);
    const side = openTankSupportTopology3d([1.5, 1.2, 1.2], 0.1, walls);
    expect(() => openTankSupportComponent3d(side, [1.53, 1.2, 1.2]))
      .toThrow(/solid face/);
  });
});
