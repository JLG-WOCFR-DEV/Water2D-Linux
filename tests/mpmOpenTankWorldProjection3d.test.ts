import { describe, expect, it } from 'vitest';
import { openTankSupportTopology3d } from './oracles/mpmOpenTankSupportTopology3d';
import { openTankWorldCells3d,
  projectOpenTankWorldFaces3d } from './oracles/mpmOpenTankWorldProjection3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const cell = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
const world = () => openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
const seededVelocity = (topology: ReturnType<typeof world>) =>
  Float64Array.from(topology.faces, (face, index) =>
    face.open ? Math.sin(index + 1) : 0);
const project = (topology: ReturnType<typeof world>, fluidCell: Uint8Array,
  initialFaceVelocity: Float64Array, densityKgPerCubicMetre = 1000,
  dtSeconds = 1 / 120) => projectOpenTankWorldFaces3d({ topology, fluidCell,
  initialFaceVelocity, densityKgPerCubicMetre, dtSeconds });

describe('one disjoint-world cut-cell pressure projection', () => {
  it('tiles the world once and enforces water divergence without gaining face energy', () => {
    const topology = world();
    expect(topology.intervalDimensions).toEqual([3, 3, 3]);
    expect(topology.cellVolumeCubicMetres.reduce((sum, value) => sum + value,
      0)).toBeCloseTo(8, 12);
    const fluid = new Uint8Array(topology.cellVolumeCubicMetres.length).fill(1);
    const initial = seededVelocity(topology);
    const result = project(topology, fluid, initial);
    expect(result.pinnedComponents).toBe(1);
    expect(result.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.kineticEnergyAfterJ)
      .toBeLessThan(result.kineticEnergyBeforeJ);
    expect(result.kineticEnergyBeforeJ - result.kineticEnergyAfterJ)
      .toBeCloseTo(result.pressureWorkJ, 10);
    expect(topology.faces.every((face, index) => face.open
      || result.faceVelocity[index] === 0)).toBe(true);
    const again = project(topology, fluid, result.faceVelocity);
    expect(Math.max(...again.faceVelocity.map((value, index) =>
      Math.abs(value - result.faceVelocity[index])))).toBeLessThan(1e-12);
  });

  it('rejects a velocity through the side wall below the open rim', () => {
    const topology = world();
    const wallFace = topology.faces.findIndex(face => face.axis === 0
      && face.plane === walls.max[0] && face.firstCell === cell(1, 1, 1)
      && face.secondCell === cell(2, 1, 1));
    expect(wallFace).toBeGreaterThanOrEqual(0);
    expect(topology.faces[wallFace].open).toBe(false);
    const invalid = new Float64Array(topology.faces.length);
    invalid[wallFace] = 0.01;
    expect(() => project(topology,
      new Uint8Array(topology.cellVolumeCubicMetres.length).fill(1), invalid))
      .toThrow(/solid face/);
  });

  it('uses air pressure zero at the free surface without a tank-top cap', () => {
    const topology = world();
    const fluid = new Uint8Array(topology.cellVolumeCubicMetres.length);
    fluid[cell(1, 1, 1)] = 1;
    const topFace = topology.faces.findIndex(face => face.axis === 1
      && face.plane === walls.max[1]
      && face.firstCell === cell(1, 1, 1)
      && face.secondCell === cell(1, 2, 1));
    expect(topFace).toBeGreaterThanOrEqual(0);
    expect(topology.faces[topFace].open).toBe(true);
    const initial = new Float64Array(topology.faces.length);
    initial[topFace] = 0.3;
    const result = project(topology, fluid, initial);
    expect(result.pinnedComponents).toBe(0);
    expect(result.faceMassKg[topFace]).toBeCloseTo(1000
      * topology.faces[topFace].areaSquareMetres
      * (topology.breaks[1][2] - topology.breaks[1][1]) / 2, 10);
    expect(result.fluidDivergenceBeforeCubicMetresPerSecond[cell(1, 1, 1)])
      .toBeGreaterThan(0);
    expect(result.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.pressurePa[cell(1, 2, 1)]).toBe(0);
    expect(result.pressurePa[cell(1, 1, 1)]).toBeLessThan(0);
    expect(result.pressurePa[cell(1, 1, 1)]).toBeCloseTo(-12600, 8);
    expect(result.kineticEnergyBeforeJ).toBeCloseTo(16.2225, 8);
    expect(result.kineticEnergyAfterJ)
      .toBeLessThan(result.kineticEnergyBeforeJ);
    // The Dirichlet boundary is at the rim face, independent of the
    // arbitrary size of the dry cell above it.
    const taller = openTankWorldCells3d([0, 0, 0], [2.2, 2.2, 2.2], walls);
    const tallFluid = new Uint8Array(taller.cellVolumeCubicMetres.length);
    tallFluid[cell(1, 1, 1)] = 1;
    const tallFace = taller.faces.findIndex(face => face.axis === 1
      && face.plane === walls.max[1]
      && face.firstCell === cell(1, 1, 1));
    const tallInitial = new Float64Array(taller.faces.length);
    tallInitial[tallFace] = 0.3;
    const tallResult = project(taller, tallFluid, tallInitial);
    expect(tallResult.pressurePa[cell(1, 1, 1)])
      .toBeCloseTo(result.pressurePa[cell(1, 1, 1)], 8);
  });

  it('permits balanced motion over the rim through the exterior', () => {
    const topology = world();
    const fluid = new Uint8Array(topology.cellVolumeCubicMetres.length);
    fluid[cell(1, 2, 1)] = 1;
    const left = topology.faces.findIndex(face => face.axis === 0
      && face.firstCell === cell(0, 2, 1)
      && face.secondCell === cell(1, 2, 1));
    const right = topology.faces.findIndex(face => face.axis === 0
      && face.firstCell === cell(1, 2, 1)
      && face.secondCell === cell(2, 2, 1));
    expect(topology.faces[left].open && topology.faces[right].open).toBe(true);
    expect(topology.faces[left].areaSquareMetres)
      .toBe(topology.faces[right].areaSquareMetres);
    const initial = new Float64Array(topology.faces.length);
    initial[left] = initial[right] = 0.4;
    const result = project(topology, fluid, initial);
    expect(result.pinnedComponents).toBe(0);
    expect(result.faceVelocity[left]).toBeCloseTo(0.4, 12);
    expect(result.faceVelocity[right]).toBeCloseTo(0.4, 12);
    expect(result.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
  });

  it('pins isolated Neumann components and preserves SI pressure scaling', () => {
    // A local cubic subdomain is also one disjoint partition; its side wall
    // and front wall isolate the inside from three connected outside cells.
    const topology = openTankSupportTopology3d([1.5, 1.2, 0.5], 0.1,
      walls);
    const fluid = new Uint8Array(topology.cellVolumeCubicMetres.length)
      .fill(1);
    const initial = seededVelocity(topology);
    const baseline = project(topology, fluid, initial);
    const doubleDensity = project(topology, fluid, initial, 2000);
    const doubleDt = project(topology, fluid, initial, 1000, 1 / 60);
    expect(baseline.pinnedComponents).toBe(2);
    expect(Math.max(...baseline.fluidDivergenceBeforeCubicMetresPerSecond
      .map(Math.abs))).toBeGreaterThan(0);
    expect(Math.max(...baseline.pressurePa.map(Math.abs)))
      .toBeGreaterThan(0);
    expect(baseline.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(topology.faces.every((face, index) => face.open
      || baseline.faceVelocity[index] === 0)).toBe(true);
    baseline.pressurePa.forEach((value, index) => {
      expect(doubleDensity.pressurePa[index]).toBeCloseTo(2 * value, 9);
      expect(doubleDt.pressurePa[index]).toBeCloseTo(value / 2, 9);
    });
    baseline.faceVelocity.forEach((value, index) => {
      expect(doubleDensity.faceVelocity[index]).toBeCloseTo(value, 12);
      expect(doubleDt.faceVelocity[index]).toBeCloseTo(value, 12);
    });
  });

  it('rejects dry-face water motion and invalid occupancy', () => {
    const topology = world();
    const empty = project(topology,
      new Uint8Array(topology.cellVolumeCubicMetres.length),
      new Float64Array(topology.faces.length));
    expect(empty.kineticEnergyBeforeJ).toBe(0);
    expect(empty.kineticEnergyAfterJ).toBe(0);
    expect(empty.faceMassKg.every(mass => mass === 0)).toBe(true);
    const fluid = new Uint8Array(topology.cellVolumeCubicMetres.length);
    fluid[cell(1, 1, 1)] = 1;
    const dryFace = topology.faces.findIndex(face => face.open
      && !fluid[face.firstCell] && !fluid[face.secondCell]);
    const initial = new Float64Array(topology.faces.length);
    initial[dryFace] = 0.2;
    expect(() => project(topology, fluid, initial)).toThrow(/dry face/);
    fluid[0] = 2;
    expect(() => project(topology, fluid,
      new Float64Array(topology.faces.length))).toThrow(/Invalid/);
  });
});
