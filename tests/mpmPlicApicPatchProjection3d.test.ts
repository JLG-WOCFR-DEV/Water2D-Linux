import { describe, expect, it } from 'vitest';
import { plicFacePartitionGeometry3d, plicFreeFacet3d,
  plicWetFaceGeometry3d } from '../src/next/mpm/plicWetFaceArea3d';
import { p2gVisibleNode3d } from './oracles/mpmVisibleNodeTransfer3d';
import type { ThreeRegionParticle3d } from './oracles/mpmThreeRegionTransfer3d';
import { plicWaterVolumeInBox3d } from './oracles/mpmPlicBox3d';
import { projectPlicApicP2g3d,
  type PlicApicPatchGeometry3d } from
  './oracles/mpmPlicApicPatchProjection3d';

const dimensions = [9, 9, 9] as const;
const origin = [-3, -3, -3] as const;
const dx = 1;
const walls = { min: [-10, -10, -10], max: [10, 10, 10],
  openTop: true } as const;
const normal = [1 / Math.sqrt(3), 1 / Math.sqrt(3),
  1 / Math.sqrt(3)] as const;
const cellOrigin = [0.6, 0.6, 0.6] as const;
const cellWidths = [0.4, 0.4, 0.4] as const;
const plane = { normalUnit: normal,
  offsetMetres: 0.7 / Math.sqrt(3) };
const volume = plicWaterVolumeInBox3d(normal, plane.offsetMetres,
  [0, 0, 0], cellWidths);
const mass = 1000 * volume;
const toWorld = (local: readonly number[], at: readonly number[]) =>
  local.map((value, axis) => value + at[axis]) as
  [number, number, number];
const axisNormal = (axis: number) => [0, 1, 2].map(index =>
  index === axis ? 1 : 0) as [number, number, number];
const particle = (affine: readonly number[], particleMass = mass) => ({
  position: [0.8, 0.8, 0.8] as const,
  velocity: [0.4, -0.2, 0.1] as const,
  mass: particleMass, affine,
});
function oneCellPatches(): PlicApicPatchGeometry3d[] {
  const patches: PlicApicPatchGeometry3d[] = [];
  for (let axis = 0; axis < 3; axis++)
    for (const side of ['min', 'max'] as const) {
      const face = plicWetFaceGeometry3d(plane, cellWidths,
        axis as 0 | 1 | 2, side);
      if (!face.centroidLocalMetres) continue;
      patches.push({ firstCell: side === 'max' ? 0 : null,
        secondCell: side === 'min' ? 0 : null,
        areaSquareMetres: face.areaSquareMetres,
        centroidMetres: toWorld(face.centroidLocalMetres, cellOrigin),
        normalUnit: axisNormal(axis) });
    }
  const facet = plicFreeFacet3d(plane, cellWidths);
  patches.push({ firstCell: 0, secondCell: null,
    areaSquareMetres: facet.areaSquareMetres,
    centroidMetres: toWorld(facet.centroidLocalMetres, cellOrigin),
    normalUnit: normal });
  return patches;
}
const source = (cloud: readonly ReturnType<typeof particle>[]) =>
  p2gVisibleNode3d({ dimensions, origin, dx, walls, particles: cloud,
    partition: 'convex-cover' });
const project = (affine: readonly number[], patches = oneCellPatches()) => {
  const particles = [particle(affine)];
  const transfer = source(particles);
  return { particles, transfer,
    result: projectPlicApicP2g3d({ cellCount: 1, patches,
      cellWaterVolumeCubicMetres: Float64Array.of(volume), particles,
      transfer, dimensions, origin, dx, walls, dtSeconds: 1 / 120 }) };
};
const directEnergy = (cloud: readonly ThreeRegionParticle3d[],
  transfer: ReturnType<typeof source>) => cloud.reduce((energy,
  current, index) => energy + transfer.stencils[index].reduce((part,
  entry) => {
    const node = transfer.slotNode[entry.slot];
    const position = [origin[0] + node % dimensions[0] * dx,
      origin[1] + Math.floor(node / dimensions[0])
        % dimensions[1] * dx,
      origin[2] + Math.floor(node
        / (dimensions[0] * dimensions[1])) * dx];
    const offset = position.map((value, axis) =>
      value - current.position[axis]);
    const speed2 = current.velocity.reduce((sum, value, axis) => {
      const sampled = value + offset.reduce((term, distance, column) =>
        term + (current.affine?.[3 * axis + column] ?? 0)
          * distance, 0);
      return sum + sampled ** 2;
    }, 0);
    return part + 0.5 * current.mass * entry.weight * speed2;
  }, 0), 0);

const directMomenta = (cloud: readonly ThreeRegionParticle3d[],
  transfer: ReturnType<typeof p2gVisibleNode3d>,
  nodeDimensions = dimensions, nodeOrigin = origin, spacing = dx) => {
  const linear = [0, 0, 0];
  const angular = [0, 0, 0];
  cloud.forEach((current, particle) => {
    for (const entry of transfer.stencils[particle]) {
      const node = transfer.slotNode[entry.slot];
      const position = [nodeOrigin[0] + node % nodeDimensions[0] * spacing,
        nodeOrigin[1] + Math.floor(node / nodeDimensions[0])
          % nodeDimensions[1] * spacing,
        nodeOrigin[2] + Math.floor(node
          / (nodeDimensions[0] * nodeDimensions[1])) * spacing];
      const velocity = current.velocity.map((value, axis) => value
        + position.reduce((sum, coordinate, column) => sum
          + (current.affine?.[3 * axis + column] ?? 0)
            * (coordinate - current.position[column]), 0));
      const weighted = velocity.map(value => value
        * current.mass * entry.weight);
      for (let axis = 0; axis < 3; axis++) linear[axis] += weighted[axis];
      angular[0] += position[1] * weighted[2]
        - position[2] * weighted[1];
      angular[1] += position[2] * weighted[0]
        - position[0] * weighted[2];
      angular[2] += position[0] * weighted[1]
        - position[1] * weighted[0];
    }
  });
  return { linear, angular };
};

describe('PLIC centroid flux from verified P2G and APIC energy', () => {
  it('keeps translation, rotation and trace-free shear on an oblique facet', () => {
    expect(volume).toBeGreaterThan(0);
    const states = [
      Array(9).fill(0),
      [0, -0.3, 0.1, 0.3, 0, -0.2, -0.1, 0.2, 0],
      [0.1, 0.2, 0, 0, -0.1, 0.1, 0, 0, 0],
    ];
    for (const affine of states) {
      const { particles, transfer, result } = project(affine);
      expect(result.pressureRank).toBeGreaterThanOrEqual(0);
      expect(result.maximumP2gReconstructionErrorMetresPerSecond)
        .toBeLessThan(1e-12);
      expect(Math.max(...result.divergenceBeforeCubicMetresPerSecond
        .map(Math.abs))).toBeLessThan(1e-12);
      expect(result.energyBeforeJ).toBeCloseTo(
        directEnergy(particles, transfer), 10);
      expect(result.energyAfterJ).toBeCloseTo(
        directEnergy(result.particles, result.transfer), 10);
      for (let axis = 0; axis < 3; axis++)
        expect(result.particles[0].velocity[axis])
          .toBeCloseTo(particles[0].velocity[axis], 12);
      for (let index = 0; index < 9; index++)
        expect(result.particles[0].affine![index])
          .toBeCloseTo(affine[index], 12);
    }
  });

  it('projects compressive APIC affine flow with analytic flux, energy and pressure', () => {
    const affine = [0.3, 0.07, 0, 0.04, -0.1, 0, 0, 0, 0.2];
    const trace = 0.4;
    const { particles, transfer, result } = project(affine);
    expect(result.pressureRank).toBe(1);
    expect(result.divergenceBeforeCubicMetresPerSecond[0])
      .toBeCloseTo(volume * trace, 12);
    expect(result.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.energyBeforeJ).toBeCloseTo(
      directEnergy(particles, transfer), 10);
    expect(result.energyAfterJ).toBeCloseTo(
      directEnergy(result.particles, result.transfer), 10);
    expect(result.energyBeforeJ - result.energyAfterJ)
      .toBeCloseTo(mass * dx ** 2 * trace ** 2 / 24, 10);
    expect(result.pressurePaByCell[0])
      .toBeCloseTo(-mass * dx ** 2 * trace
        / (12 * volume * (1 / 120)), 8);
    for (let axis = 0; axis < 3; axis++) {
      expect(result.particles[0].velocity[axis])
        .toBeCloseTo(particles[0].velocity[axis], 12);
      expect(result.particles[0].affine![4 * axis])
        .toBeCloseTo(affine[4 * axis] - trace / 3, 12);
    }
    const again = projectPlicApicP2g3d({ cellCount: 1,
      patches: oneCellPatches(),
      cellWaterVolumeCubicMetres: Float64Array.of(volume),
      particles: result.particles,
      transfer: result.transfer, dimensions, origin, dx, walls,
      dtSeconds: 1 / 120 });
    expect(again.maximumFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.energyAfterJ - again.energyAfterJ)
      .toBeLessThan(1e-12);
  });

  it('projects a blended two-particle P2G field with unequal masses', () => {
    const cloud = [
      { position: [0.77, 0.82, 0.81] as const,
        velocity: [0.3, -0.2, 0.1] as const, mass: mass / 10,
        affine: [0.2, 0.03, 0, 0, 0.1, 0.02, 0, 0, -0.05] },
      { position: [0.84, 0.78, 0.79] as const,
        velocity: [-0.1, 0.4, -0.2] as const, mass: 0.9 * mass,
        affine: [-0.1, 0, 0.04, 0.05, 0.2, 0, 0, 0, 0.1] },
    ];
    const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
      particles: cloud, partition: 'convex-cover' });
    const input = { cellCount: 1, patches: oneCellPatches(),
      cellWaterVolumeCubicMetres: Float64Array.of(volume),
      particles: cloud, transfer, dimensions, origin, dx, walls,
      dtSeconds: 1 / 120 };
    const result = projectPlicApicP2g3d(input);
    expect(Math.abs(result.divergenceBeforeCubicMetresPerSecond[0]))
      .toBeGreaterThan(1e-5);
    expect(result.pressureRank).toBe(1);
    expect(result.maximumFreshP2gFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.energyBeforeJ).toBeCloseTo(
      directEnergy(cloud, transfer), 10);
    expect(result.energyAfterJ).toBeCloseTo(
      directEnergy(result.particles, result.transfer), 10);
    expect(result.energyAfterJ).toBeLessThan(result.energyBeforeJ);
    const beforeMomentum = directMomenta(cloud, transfer);
    const afterMomentum = directMomenta(result.particles,
      result.transfer);
    for (let axis = 0; axis < 3; axis++) {
      expect(afterMomentum.linear[axis])
        .toBeCloseTo(beforeMomentum.linear[axis], 9);
      expect(afterMomentum.angular[axis])
        .toBeCloseTo(beforeMomentum.angular[axis], 9);
    }
    const again = projectPlicApicP2g3d({ ...input,
      particles: result.particles, transfer: result.transfer });
    expect(Math.abs(again.energyAfterJ - result.energyAfterJ))
      .toBeLessThan(1e-10);
  });

  it('uses one shared wet patch across two oblique cells of unequal volume', () => {
    const dimensions = [9, 9, 9] as const;
    const origin = [-12, -12, -12] as const;
    const dx = 4;
    const walls = { min: [-20, -20, -20], max: [20, 20, 20],
      openTop: true } as const;
    const widths = [1, 1, 1] as const;
    const origins = [[3, 3, 3], [4, 3, 3]] as const;
    const planes = [{ normalUnit: normal,
      offsetMetres: 1.25 / Math.sqrt(3) },
    { normalUnit: normal,
      offsetMetres: 1.25 / Math.sqrt(3) - normal[0] }] as const;
    const volumes = planes.map(current => plicWaterVolumeInBox3d(
      normal, current.offsetMetres, [0, 0, 0], widths));
    expect(volumes[0] / volumes[1]).toBeCloseTo(122, 9);
    const shared = plicFacePartitionGeometry3d(
      { kind: 'partial', plane: planes[0] }, widths,
      { kind: 'partial', plane: planes[1] }, widths, 0);
    expect(shared.waterWater.areaSquareMetres)
      .toBeCloseTo(1 / 32, 12);
    const patches: PlicApicPatchGeometry3d[] = [];
    for (let cell = 0; cell < 2; cell++) {
      for (let axis = 0; axis < 3; axis++)
        for (const side of ['min', 'max'] as const) {
          if (axis === 0 && (cell === 0 && side === 'max'
            || cell === 1 && side === 'min')) continue;
          const face = plicWetFaceGeometry3d(planes[cell], widths,
            axis as 0 | 1 | 2, side);
          if (!face.centroidLocalMetres) continue;
          patches.push({ firstCell: side === 'max' ? cell : null,
            secondCell: side === 'min' ? cell : null,
            areaSquareMetres: face.areaSquareMetres,
            centroidMetres: toWorld(face.centroidLocalMetres,
              origins[cell]), normalUnit: axisNormal(axis) });
        }
      const facet = plicFreeFacet3d(planes[cell], widths);
      patches.push({ firstCell: cell, secondCell: null,
        areaSquareMetres: facet.areaSquareMetres,
        centroidMetres: toWorld(facet.centroidLocalMetres, origins[cell]),
        normalUnit: normal });
    }
    patches.push({ firstCell: 0, secondCell: 1,
      areaSquareMetres: shared.waterWater.areaSquareMetres,
      centroidMetres: toWorld(shared.waterWater.centroidLocalMetres!,
        origins[0]), normalUnit: [1, 0, 0] });
    const affine = [0.3, 0.02, 0.01, -0.04, -0.1, 0.05,
      0.03, 0.02, 0.2];
    const cloud = [{ position: [3.75, 3.2, 3.2] as const,
      velocity: [0.4, -0.2, 0.1] as const,
      mass: 1000 * (volumes[0] + volumes[1]), affine }];
    const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
      particles: cloud, partition: 'convex-cover' });
    const result = projectPlicApicP2g3d({ cellCount: 2, patches,
      cellWaterVolumeCubicMetres: Float64Array.from(volumes),
      particles: cloud, transfer, dimensions, origin, dx, walls,
      dtSeconds: 1 / 120 });
    expect(result.pressureRank).toBe(1);
    for (let cell = 0; cell < 2; cell++)
      expect(result.divergenceBeforeCubicMetresPerSecond[cell])
        .toBeCloseTo(0.4 * volumes[cell], 12);
    expect(result.maximumFreshP2gFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(result.energyBeforeJ - result.energyAfterJ)
      .toBeCloseTo(cloud[0].mass * dx ** 2 * 0.4 ** 2 / 24, 9);
    for (let axis = 0; axis < 3; axis++)
      expect(result.particles[0].affine![4 * axis])
        .toBeCloseTo(affine[4 * axis] - 0.4 / 3, 12);
    const base = { cellCount: 2, patches, particles: cloud,
      transfer, dimensions, origin, dx, walls, dtSeconds: 1 / 120 };
    expect(() => projectPlicApicP2g3d({ ...base,
      cellWaterVolumeCubicMetres: Float64Array.from(volumes),
      patches: [...patches, patches[patches.length - 1]] }))
      .toThrow(/boundary is not closed/);
    expect(() => projectPlicApicP2g3d({ ...base,
      cellWaterVolumeCubicMetres:
        Float64Array.of(volumes[0] * 1.01, volumes[1]) }))
      .toThrow(/boundary moment disagrees with volume/);
  });

  it('rejects stale provenance, incomplete support and disconnected liquid', () => {
    const particles = [particle(Array(9).fill(0))];
    const transfer = source(particles);
    const base = { cellCount: 1, patches: oneCellPatches(),
      cellWaterVolumeCubicMetres: Float64Array.of(volume), particles,
      transfer, dimensions, origin, dx, walls, dtSeconds: 1 / 120 };
    expect(() => projectPlicApicP2g3d({ ...base,
      particles: [particle([0.1, ...Array(8).fill(0)])] }))
      .toThrow(/Stale/);
    expect(() => projectPlicApicP2g3d({ ...base,
      patches: base.patches.map(patch => ({ ...patch,
        centroidMetres: [patch.centroidMetres[0] + 1,
          patch.centroidMetres[1], patch.centroidMetres[2]] as const })) }))
      .toThrow(/complete support/);
    expect(() => projectPlicApicP2g3d({ ...base,
      patches: base.patches.slice(0, -1) }))
      .toThrow(/boundary is not closed/);
    const nearWalls = { min: [-2, -2, -2], max: [2, 2, 2],
      openTop: true } as const;
    const nearTransfer = p2gVisibleNode3d({ dimensions, origin, dx,
      walls: nearWalls, particles, partition: 'convex-cover' });
    expect(() => projectPlicApicP2g3d({ ...base,
      walls: nearWalls, transfer: nearTransfer }))
      .toThrow(/approaches a solid wall/);
    expect(() => projectPlicApicP2g3d({ ...base, cellCount: 2,
      cellWaterVolumeCubicMetres: Float64Array.of(volume, volume),
      patches: [...base.patches, { ...base.patches[0],
        firstCell: 1, secondCell: null }] }))
      .toThrow(/must be connected/);
  });
});
