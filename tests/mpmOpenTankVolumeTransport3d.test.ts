import { describe, expect, it } from 'vitest';
import { advanceOpenTankWorldVolume3d,
  reconstructOpenTankPlicNormals3d } from './oracles/mpmOpenTankVolumeTransport3d';
import { openTankWorldCells3d } from './oracles/mpmOpenTankWorldProjection3d';
import { plicWaterVolumeInBox3d } from './oracles/mpmPlicBox3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const world = () => openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
const cell = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
const faceBetween = (topology: ReturnType<typeof world>, first: number,
  second: number) => topology.faces.findIndex(face =>
  face.firstCell === first && face.secondCell === second);
const state = (topology: ReturnType<typeof world>) => ({
  volumeCubicMetres: new Float64Array(topology.cellVolumeCubicMetres.length),
  massKg: new Float64Array(topology.cellVolumeCubicMetres.length),
  faceVelocityMetresPerSecond: new Float64Array(topology.faces.length),
});
const advance = (topology: ReturnType<typeof world>,
  initial: ReturnType<typeof state>, dtSeconds = 0.1) =>
  advanceOpenTankWorldVolume3d({ topology, ...initial, dtSeconds });

describe('bounded open-tank water-volume transport', () => {
  it('carries water and its mass over the open rim into exterior cells', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
    const rim = faceBetween(topology, inside, outside);
    expect(rim).toBeGreaterThanOrEqual(0);
    expect(topology.faces[rim].open).toBe(true);
    initial.volumeCubicMetres[inside] = 0.2;
    initial.massKg[inside] = 200;
    initial.faceVelocityMetresPerSecond[rim] = 0.3;
    const result = advance(topology, initial);
    const expectedWater = 0.3 * topology.faces[rim].areaSquareMetres
      * 0.1 * 0.2 / topology.cellVolumeCubicMetres[inside];
    expect(result.faceWaterTransferCubicMetres[rim])
      .toBeCloseTo(expectedWater, 12);
    expect(result.faceMassTransferKg[rim])
      .toBeCloseTo(1000 * expectedWater, 10);
    expect(result.volumeCubicMetres[inside])
      .toBeCloseTo(0.2 - expectedWater, 12);
    expect(result.volumeCubicMetres[outside])
      .toBeCloseTo(expectedWater, 12);
    expect(result.insideTankAfterCubicMetres)
      .toBeCloseTo(0.2 - expectedWater, 12);
    expect(result.outsideTankAfterCubicMetres)
      .toBeCloseTo(expectedWater, 12);
    expect(result.volumeAfterCubicMetres).toBeCloseTo(0.2, 12);
    expect(result.massAfterKg).toBeCloseTo(200, 10);
    expect(result.partiallyFilledCells).toBe(2);
    expect(result.liquidFraction[outside]).toBeGreaterThan(0);
    expect(result.liquidFraction[outside]).toBeLessThan(1);
    expect(result.massKg[inside] / result.volumeCubicMetres[inside])
      .toBeCloseTo(1000, 10);
    expect(result.massKg[outside] / result.volumeCubicMetres[outside])
      .toBeCloseTo(1000, 10);
  });

  it('cannot cross the solid side wall or a forged open wall', () => {
    const topology = world(), initial = state(topology);
    const wall = faceBetween(topology, cell(1, 1, 1), cell(2, 1, 1));
    expect(topology.faces[wall].open).toBe(false);
    initial.volumeCubicMetres[cell(1, 1, 1)] = 0.2;
    initial.massKg[cell(1, 1, 1)] = 200;
    initial.faceVelocityMetresPerSecond[wall] = 0.2;
    expect(() => advance(topology, initial)).toThrow(/solid face/);
    initial.faceVelocityMetresPerSecond[wall] = 0;
    expect(advance(topology, initial).outsideTankAfterCubicMetres).toBe(0);
    const forged = { ...topology, faces: topology.faces.map((face, index) =>
      index === wall ? { ...face, open: true } : face) };
    expect(() => advance(forged, initial)).toThrow(/canonical cut cells/);
    const forgedConductance = { ...topology,
      faces: topology.faces.map((face, index) => index === wall
        ? { ...face, conductanceMetres: 1 } : face) };
    expect(() => advance(forgedConductance, initial))
      .toThrow(/canonical cut cells/);
  });

  it('uses simultaneous donor states and conserves mixed-cell mass', () => {
    const topology = world(), initial = state(topology);
    const first = cell(0, 2, 1), middle = cell(1, 2, 1), last = cell(2, 2, 1);
    const incoming = faceBetween(topology, first, middle);
    const outgoing = faceBetween(topology, middle, last);
    initial.volumeCubicMetres[first] = topology.cellVolumeCubicMetres[first];
    initial.massKg[first] = 800 * initial.volumeCubicMetres[first];
    initial.volumeCubicMetres[middle] = 0.1;
    initial.massKg[middle] = 110;
    initial.faceVelocityMetresPerSecond[incoming] = 0.2;
    initial.faceVelocityMetresPerSecond[outgoing] = 0.2;
    const result = advance(topology, initial);
    const sweptIn = 0.2 * topology.faces[incoming].areaSquareMetres * 0.1;
    const sweptOut = 0.2 * topology.faces[outgoing].areaSquareMetres * 0.1;
    const waterOut = sweptOut * 0.1
      / topology.cellVolumeCubicMetres[middle];
    expect(result.faceWaterTransferCubicMetres[incoming])
      .toBeCloseTo(sweptIn, 12);
    expect(result.faceWaterTransferCubicMetres[outgoing])
      .toBeCloseTo(waterOut, 12);
    expect(result.faceMassTransferKg[incoming])
      .toBeCloseTo(800 * sweptIn, 10);
    expect(result.faceMassTransferKg[outgoing])
      .toBeCloseTo(1100 * waterOut, 10);
    expect(result.volumeAfterCubicMetres)
      .toBeCloseTo(result.volumeBeforeCubicMetres, 12);
    expect(result.massAfterKg).toBeCloseTo(result.massBeforeKg, 10);
  });

  it('rejects donor CFL and receiver overfill instead of silently clipping', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
    const rim = faceBetween(topology, inside, outside);
    initial.volumeCubicMetres[inside] = topology.cellVolumeCubicMetres[inside];
    initial.massKg[inside] = 1000 * initial.volumeCubicMetres[inside];
    initial.faceVelocityMetresPerSecond[rim] = 100;
    expect(() => advance(topology, initial)).toThrow(/capacity or CFL/);
    initial.faceVelocityMetresPerSecond[rim] = 0.2;
    initial.volumeCubicMetres[outside] =
      topology.cellVolumeCubicMetres[outside] - 0.001;
    initial.massKg[outside] = 1000 * initial.volumeCubicMetres[outside];
    expect(() => advance(topology, initial)).toThrow(/capacity or CFL/);
    expect(initial.volumeCubicMetres[inside])
      .toBe(topology.cellVolumeCubicMetres[inside]);
    expect(initial.volumeCubicMetres[outside])
      .toBe(topology.cellVolumeCubicMetres[outside] - 0.001);
  });

  it('sums simultaneous donor exits and receiver arrivals before admission', () => {
    const topology = world(), initial = state(topology);
    const middle = cell(0, 2, 0), right = cell(1, 2, 0);
    const below = cell(0, 1, 0);
    const xFace = faceBetween(topology, middle, right);
    const yFace = faceBetween(topology, below, middle);
    const capacity = topology.cellVolumeCubicMetres[middle];
    initial.volumeCubicMetres[middle] = capacity;
    initial.massKg[middle] = 1000 * capacity;
    initial.faceVelocityMetresPerSecond[xFace] =
      0.6 * capacity / (0.1 * topology.faces[xFace].areaSquareMetres);
    initial.faceVelocityMetresPerSecond[yFace] =
      -0.6 * capacity / (0.1 * topology.faces[yFace].areaSquareMetres);
    expect(() => advance(topology, initial)).toThrow(/capacity or CFL/);
    initial.faceVelocityMetresPerSecond.fill(0);
    initial.volumeCubicMetres.fill(0);
    initial.massKg.fill(0);
    initial.volumeCubicMetres[right] =
      topology.cellVolumeCubicMetres[right];
    initial.volumeCubicMetres[below] =
      topology.cellVolumeCubicMetres[below];
    initial.massKg[right] = 1000 * initial.volumeCubicMetres[right];
    initial.massKg[below] = 1000 * initial.volumeCubicMetres[below];
    initial.faceVelocityMetresPerSecond[xFace] =
      -0.6 * capacity / (0.1 * topology.faces[xFace].areaSquareMetres);
    initial.faceVelocityMetresPerSecond[yFace] =
      0.6 * capacity / (0.1 * topology.faces[yFace].areaSquareMetres);
    expect(() => advance(topology, initial)).toThrow(/capacity or CFL/);
  });

  it('accepts a full cell receiving and sending the same water volume', () => {
    const topology = world(), initial = state(topology);
    const middle = cell(0, 2, 0), right = cell(1, 2, 0);
    const below = cell(0, 1, 0);
    const xFace = faceBetween(topology, middle, right);
    const yFace = faceBetween(topology, below, middle);
    const capacity = topology.cellVolumeCubicMetres[middle];
    initial.volumeCubicMetres[middle] = capacity;
    initial.massKg[middle] = 1000 * capacity;
    initial.volumeCubicMetres[right] =
      topology.cellVolumeCubicMetres[right];
    initial.massKg[right] = 1000 * initial.volumeCubicMetres[right];
    initial.faceVelocityMetresPerSecond[xFace] =
      -0.04 / (0.1 * topology.faces[xFace].areaSquareMetres);
    initial.faceVelocityMetresPerSecond[yFace] =
      -0.04 / (0.1 * topology.faces[yFace].areaSquareMetres);
    const result = advance(topology, initial);
    expect(result.volumeCubicMetres[middle]).toBeCloseTo(capacity, 12);
    expect(result.volumeCubicMetres[below]).toBeCloseTo(0.04, 12);
    expect(result.volumeAfterCubicMetres)
      .toBeCloseTo(result.volumeBeforeCubicMetres, 12);
  });

  it('moves no liquid from a dry donor and rejects invalid carried mass', () => {
    const topology = world(), initial = state(topology);
    const rim = faceBetween(topology, cell(1, 1, 1), cell(1, 2, 1));
    initial.faceVelocityMetresPerSecond[rim] = 0.2;
    const result = advance(topology, initial);
    expect(result.faceWaterTransferCubicMetres[rim]).toBe(0);
    expect(result.volumeAfterCubicMetres).toBe(0);
    initial.massKg[cell(1, 1, 1)] = 1;
    expect(() => advance(topology, initial)).toThrow(/carried mass/);
  });

  it('uses the prescribed interface location for flux through the rim', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
    const rim = faceBetween(topology, inside, outside);
    const capacity = topology.cellVolumeCubicMetres[inside];
    initial.volumeCubicMetres[inside] = capacity / 2;
    initial.massKg[inside] = 1000 * capacity / 2;
    initial.faceVelocityMetresPerSecond[rim] = 0.3;
    const homogeneous = advance(topology, initial);
    expect(homogeneous.faceWaterTransferCubicMetres[rim])
      .toBeCloseTo(0.3 * topology.faces[rim].areaSquareMetres * 0.1 / 2, 12);
    const normals = new Float64Array(topology.cellVolumeCubicMetres.length * 3);
    normals[3 * inside + 1] = 1;
    const below = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceNormalByCell: normals, dtSeconds: 0.1 });
    expect(below.faceWaterTransferCubicMetres[rim]).toBe(0);
    expect(below.outsideTankAfterCubicMetres).toBe(0);
    expect(below.reconstructedInterfaceOffsetMetresByCell?.[inside])
      .toBeCloseTo((topology.breaks[1][2]
        - topology.breaks[1][1]) / 2, 12);
    normals[3 * inside + 1] = -1;
    const above = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceNormalByCell: normals, dtSeconds: 0.1 });
    expect(above.faceWaterTransferCubicMetres[rim])
      .toBeCloseTo(0.3 * topology.faces[rim].areaSquareMetres * 0.1, 12);
    expect(above.volumeAfterCubicMetres).toBeCloseTo(capacity / 2, 12);
    expect(above.massAfterKg).toBeCloseTo(500 * capacity, 10);
    expect(above.volumeCubicMetres[outside]).toBeGreaterThan(0);
  });

  it('refuses a rim interface whose transverse slope is hidden by walls', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
    const rim = faceBetween(topology, inside, outside);
    const capacity = topology.cellVolumeCubicMetres[inside];
    initial.volumeCubicMetres[inside] = capacity / 2;
    initial.massKg[inside] = 1000 * capacity / 2;
    initial.faceVelocityMetresPerSecond[rim] = 0.3;
    expect(() => reconstructOpenTankPlicNormals3d(topology,
      initial.volumeCubicMetres)).toThrow(/underdetermined/);
    expect(() => advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceReconstruction: 'fractions', dtSeconds: 0.1 }))
      .toThrow(/underdetermined/);
    expect(initial.volumeCubicMetres[inside]).toBe(capacity / 2);
    expect(initial.faceVelocityMetresPerSecond[rim]).toBe(0.3);
  });

  it('does not infer an air normal through a solid wall or flat neighborhood', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1), acrossWall = cell(2, 1, 1);
    const above = cell(1, 2, 1);
    initial.volumeCubicMetres[inside] =
      topology.cellVolumeCubicMetres[inside] / 2;
    initial.volumeCubicMetres[above] =
      topology.cellVolumeCubicMetres[above] / 2;
    expect(initial.volumeCubicMetres[acrossWall]).toBe(0);
    expect(() => reconstructOpenTankPlicNormals3d(topology,
      initial.volumeCubicMetres)).toThrow(/underdetermined/);
    expect(() => advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceReconstruction: 'fractions', dtSeconds: 0.1 }))
      .toThrow(/underdetermined/);
  });

  it('recovers the direction of an oblique interface on nonuniform cut cells', () => {
    const topology = world();
    const volumes = new Float64Array(topology.cellVolumeCubicMetres.length);
    for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) {
        volumes[cell(x, y, z)] = plicWaterVolumeInBox3d(
          [1, 1, 0], 3.6,
          [topology.breaks[0][x], topology.breaks[1][y],
            topology.breaks[2][z]],
          [topology.breaks[0][x + 1], topology.breaks[1][y + 1],
            topology.breaks[2][z + 1]]);
      }
    const normals = reconstructOpenTankPlicNormals3d(topology, volumes);
    const middle = cell(2, 2, 1);
    const x = normals[3 * middle], y = normals[3 * middle + 1];
    expect(volumes[middle]).toBeGreaterThan(0);
    expect(volumes[middle]).toBeLessThan(topology.cellVolumeCubicMetres[middle]);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    expect(normals[3 * middle + 2]).toBe(0);
    expect((x + y) / (Math.SQRT2 * Math.hypot(x, y)))
      .toBeGreaterThan(0.9);
  });

  it('keeps a horizontal interface axial despite fraction-division roundoff', () => {
    const topology = world(), initial = state(topology);
    for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++)
      for (let x = 0; x < 3; x++) {
        const index = cell(x, y, z);
        const fraction = y === 2 ? 0.1 : 1;
        initial.volumeCubicMetres[index] =
          fraction * topology.cellVolumeCubicMetres[index];
        initial.massKg[index] = 1000 * initial.volumeCubicMetres[index];
      }
    const normals = reconstructOpenTankPlicNormals3d(topology,
      initial.volumeCubicMetres);
    for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) {
      const index = cell(x, 2, z);
      expect(normals[3 * index]).toBe(0);
      expect(normals[3 * index + 2]).toBe(0);
    }
    const result = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceReconstruction: 'fractions', dtSeconds: 0.1 });
    expect(result.volumeAfterCubicMetres)
      .toBeCloseTo(result.volumeBeforeCubicMetres, 12);
  });

  it('transfers nonzero mass through an observable reconstructed interface', () => {
    const topology = world(), initial = state(topology);
    for (let index = 0; index < initial.volumeCubicMetres.length; index++) {
      const x = index % 3, y = Math.floor(index / 3) % 3;
      const fraction = y < 2 || x === 0 ? 1 : x === 1 ? 0.95 : 0;
      initial.volumeCubicMetres[index] = fraction
        * topology.cellVolumeCubicMetres[index];
      initial.massKg[index] = 1000 * initial.volumeCubicMetres[index];
    }
    const donor = cell(1, 2, 1), receiver = cell(2, 2, 1);
    const face = faceBetween(topology, donor, receiver);
    initial.faceVelocityMetresPerSecond[face] = 0.3;
    const result = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceReconstruction: 'fractions', dtSeconds: 0.1 });
    const sweep = 0.03 * topology.faces[face].areaSquareMetres;
    expect(result.faceWaterTransferCubicMetres[face]).toBeGreaterThan(0);
    expect(result.faceWaterTransferCubicMetres[face]).toBeLessThan(sweep);
    expect(result.faceMassTransferKg[face])
      .toBeCloseTo(1000 * result.faceWaterTransferCubicMetres[face], 10);
    expect(result.volumeCubicMetres[receiver])
      .toBeCloseTo(result.faceWaterTransferCubicMetres[face], 12);
    expect(result.volumeAfterCubicMetres)
      .toBeCloseTo(result.volumeBeforeCubicMetres, 12);
  });

  it('rejects the oblique rim counterexample instead of inventing zero overflow', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1), outside = cell(1, 2, 1);
    const rim = faceBetween(topology, inside, outside);
    initial.volumeCubicMetres[inside] = plicWaterVolumeInBox3d(
      [1, 1, 0], 2.4,
      [topology.breaks[0][1], topology.breaks[1][1], topology.breaks[2][1]],
      [topology.breaks[0][2], topology.breaks[1][2], topology.breaks[2][2]]);
    initial.massKg[inside] = 1000 * initial.volumeCubicMetres[inside];
    initial.faceVelocityMetresPerSecond[rim] = 0.3;
    const prescribed = new Float64Array(initial.volumeCubicMetres.length * 3);
    prescribed[3 * inside] = prescribed[3 * inside + 1] = 1;
    const analytic = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceNormalByCell: prescribed, dtSeconds: 0.1 });
    expect(analytic.faceWaterTransferCubicMetres[rim])
      .toBeCloseTo(0.01245, 12);
    expect(() => advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceReconstruction: 'fractions', dtSeconds: 0.1 }))
      .toThrow(/underdetermined/);
  });

  it('rejects conflicting normal sources and preserves the input fractions', () => {
    const topology = world(), initial = state(topology);
    const inside = cell(1, 1, 1);
    initial.volumeCubicMetres[inside] =
      topology.cellVolumeCubicMetres[inside] / 2;
    const before = Float64Array.from(initial.volumeCubicMetres);
    expect(() => advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceReconstruction: 'fractions',
      interfaceNormalByCell: new Float64Array(before.length * 3),
      dtSeconds: 0.1 })).toThrow(/normal source/);
    expect(() => reconstructOpenTankPlicNormals3d(topology,
      initial.volumeCubicMetres)).toThrow(/underdetermined/);
    expect(initial.volumeCubicMetres).toEqual(before);
  });

  it('refuses overlapping geometric outflow prisms on two axes', () => {
    const topology = world(), initial = state(topology);
    const donor = cell(0, 2, 0);
    const xFace = faceBetween(topology, donor, cell(1, 2, 0));
    const yFace = faceBetween(topology, cell(0, 1, 0), donor);
    initial.volumeCubicMetres[donor] =
      topology.cellVolumeCubicMetres[donor] / 2;
    initial.massKg[donor] = 1000 * initial.volumeCubicMetres[donor];
    initial.faceVelocityMetresPerSecond[xFace] = 0.1;
    initial.faceVelocityMetresPerSecond[yFace] = -0.1;
    const normals = new Float64Array(topology.cellVolumeCubicMetres.length * 3);
    normals[3 * donor] = normals[3 * donor + 1] = 1;
    expect(() => advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceNormalByCell: normals, dtSeconds: 0.1 }))
      .toThrow(/multi-axis/);
    expect(initial.volumeCubicMetres[donor])
      .toBe(topology.cellVolumeCubicMetres[donor] / 2);
  });

  it('keeps geometric flux invariant when the whole world is translated', () => {
    const baseline = world();
    const shifted = openTankWorldCells3d([10, 10, 10], [12, 12, 12], {
      min: [10.5, 10.8, 10.5], max: [11.53, 11.5, 11.5],
      openTop: true,
    });
    const run = (topology: ReturnType<typeof world>) => {
      const initial = state(topology), donor = cell(1, 1, 1);
      const rim = faceBetween(topology, donor, cell(1, 2, 1));
      initial.volumeCubicMetres[donor] =
        topology.cellVolumeCubicMetres[donor] / 2;
      initial.massKg[donor] = 1000 * initial.volumeCubicMetres[donor];
      initial.faceVelocityMetresPerSecond[rim] = 0.3;
      const normals = new Float64Array(topology.cellVolumeCubicMetres.length * 3);
      normals[3 * donor + 1] = -1;
      return advanceOpenTankWorldVolume3d({ topology, ...initial,
        interfaceNormalByCell: normals, dtSeconds: 0.1 });
    };
    const first = run(baseline), second = run(shifted);
    expect(second.outsideTankAfterCubicMetres)
      .toBeCloseTo(first.outsideTankAfterCubicMetres, 12);
    expect(second.massAfterKg).toBeCloseTo(first.massAfterKg, 10);
  });

  it('drains a partial donor exactly and leaves a state valid for the next step', () => {
    const topology = world(), initial = state(topology);
    const donor = cell(1, 1, 1), rim = faceBetween(topology,
      donor, cell(1, 2, 1));
    const capacity = topology.cellVolumeCubicMetres[donor];
    initial.volumeCubicMetres[donor] = capacity / 2;
    initial.massKg[donor] = 1000 * capacity / 2;
    const width = topology.breaks[1][2] - topology.breaks[1][1];
    initial.faceVelocityMetresPerSecond[rim] = width / 0.1;
    const normals = new Float64Array(topology.cellVolumeCubicMetres.length * 3);
    normals[3 * donor] = normals[3 * donor + 1] = 1;
    const drained = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceNormalByCell: normals, dtSeconds: 0.1 });
    expect(drained.volumeCubicMetres[donor]).toBe(0);
    expect(drained.massKg[donor]).toBe(0);
    expect(drained.faceWaterTransferCubicMetres[rim])
      .toBeCloseTo(capacity / 2, 12);
    const next = advanceOpenTankWorldVolume3d({ topology,
      volumeCubicMetres: drained.volumeCubicMetres,
      massKg: drained.massKg,
      faceVelocityMetresPerSecond: new Float64Array(topology.faces.length),
      dtSeconds: 0.1,
    });
    expect(next.volumeAfterCubicMetres).toBeCloseTo(capacity / 2, 12);
  });

  it('resolves a tiny positive-face prism from its exit face', () => {
    const topology = world(), initial = state(topology);
    const donor = cell(1, 1, 1), rim = faceBetween(topology,
      donor, cell(1, 2, 1));
    initial.volumeCubicMetres[donor] =
      topology.cellVolumeCubicMetres[donor] / 2;
    initial.massKg[donor] = 1000 * initial.volumeCubicMetres[donor];
    const width = topology.breaks[1][2] - topology.breaks[1][1];
    initial.faceVelocityMetresPerSecond[rim] =
      Number.EPSILON * width / 4 / 0.1;
    const normals = new Float64Array(topology.cellVolumeCubicMetres.length * 3);
    normals[3 * donor + 1] = -1;
    const result = advanceOpenTankWorldVolume3d({ topology, ...initial,
      interfaceNormalByCell: normals, dtSeconds: 0.1 });
    const swept = initial.faceVelocityMetresPerSecond[rim]
      * topology.faces[rim].areaSquareMetres * 0.1;
    expect(result.faceWaterTransferCubicMetres[rim]).toBe(swept);
    expect(result.volumeAfterCubicMetres)
      .toBeCloseTo(initial.volumeCubicMetres[donor], 12);
  });

  it('refuses totals that overflow despite finite cell masses', () => {
    const topology = world(), initial = state(topology);
    for (const donor of [cell(0, 1, 0), cell(1, 1, 1)]) {
      initial.volumeCubicMetres[donor] =
        topology.cellVolumeCubicMetres[donor];
      initial.massKg[donor] = 1e308;
    }
    expect(() => advance(topology, initial)).toThrow(/totals overflow/);
  });
});
