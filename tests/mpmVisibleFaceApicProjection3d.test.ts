import { describe, expect, it } from 'vitest';
import { openTankIntegratedDivergence3d } from './oracles/mpmOpenTankFaceOperator3d';
import { openTankSupportTopology3d } from './oracles/mpmOpenTankSupportTopology3d';
import { projectVisibleFaceApic3d } from './oracles/mpmVisibleFaceApicProjection3d';
import { visibleFaceTrace3d,
  visibleFaceVelocity3d } from './oracles/mpmVisibleFaceCoupling3d';
import { p2gVisibleNode3d } from './oracles/mpmVisibleNodeTransfer3d';
import type { ThreeRegionParticle3d } from './oracles/mpmThreeRegionTransfer3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const particles = [
  { position: [1.5, 1.49, 1.2], velocity: [0.2, 0.3, -0.1], mass: 8.1,
    affine: [0.2, 0.05, 0, -0.03, -0.1, 0, 0, 0, 0.04] },
  { position: [1.5, 1.51, 1.2], velocity: [0.4, 0.1, 0.1], mass: 8.1,
    affine: [0.03, 0.07, 0, 0.05, 0.1, 0, 0, 0, -0.02] },
  { position: [1.56, 1.49, 1.2], velocity: [-0.1, 0.2, 0.2], mass: 5.4,
    affine: [-0.1, 0.02, 0, 0.04, -0.07, 0, 0, 0, 0.03] },
  { position: [1.56, 1.51, 1.2], velocity: [0.6, -0.3, -0.2], mass: 5.4,
    affine: [0.15, -0.05, 0, 0.06, 0.08, 0, 0, 0, -0.01] },
] as const;
const setup = (fluidCell?: Uint8Array) => {
  const topology = openTankSupportTopology3d([1.5, 1.5, 1.2],
    dx, walls);
  const wet = fluidCell ?? new Uint8Array(
    topology.cellVolumeCubicMetres.length).fill(1);
  const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  const trace = visibleFaceTrace3d({ topology, fluidCell: wet, transfer,
    particles, dimensions, origin, dx });
  return { topology, fluidCell: wet, transfer, trace };
};

describe('fixed-pose APIC to physical-face projection', () => {
  it('closes the fresh P2G flux while accounting for affine stencil energy', () => {
    const { topology, fluidCell, transfer, trace } = setup();
    const before = openTankIntegratedDivergence3d(topology,
      visibleFaceVelocity3d(trace, transfer.velocity));
    expect(Math.max(...before.map(Math.abs))).toBeGreaterThan(1e-4);
    const projection = projectVisibleFaceApic3d({ trace, particles,
      dimensions, origin, dx });
    expect(projection.rank).toBe(3);
    expect(projection.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(projection.stencilEnergyAfterJ)
      .toBeLessThan(projection.stencilEnergyBeforeJ);
    expect(projection.stencilEnergyBeforeJ
      - projection.stencilEnergyAfterJ)
      .toBeCloseTo(projection.correctionEnergyJ, 12);
    const directStencilEnergy = (cloud: readonly ThreeRegionParticle3d[]) =>
      cloud.reduce((energy, particle, index) => energy
        + transfer.stencils[index].reduce((part, term) => {
          const node = transfer.slotNode[term.slot];
          const indices = [node % dimensions[0],
            Math.floor(node / dimensions[0]) % dimensions[1],
            Math.floor(node / (dimensions[0] * dimensions[1]))];
          const offset = indices.map((value, axis) => origin[axis]
            + value * dx - particle.position[axis]);
          const speedSquared = particle.velocity.reduce((sum, speed, axis) => {
            const sampled = speed + offset.reduce((value, distance, column) =>
              value + (particle.affine?.[3 * axis + column] ?? 0)
                * distance, 0);
            return sum + sampled * sampled;
          }, 0);
          return part + 0.5 * particle.mass * term.weight * speedSquared;
        }, 0), 0);
    expect(projection.stencilEnergyBeforeJ)
      .toBeCloseTo(directStencilEnergy(particles), 12);
    expect(projection.particles.some((particle, index) =>
      particle.affine!.some((value, component) =>
        Math.abs(value - particles[index].affine[component]) > 1e-8)))
      .toBe(true);
    const fresh = p2gVisibleNode3d({ dimensions, origin, dx, walls,
      particles: projection.particles, partition: 'convex-cover' });
    expect(projection.stencilEnergyAfterJ)
      .toBeCloseTo(directStencilEnergy(projection.particles), 12);
    for (let axis = 0; axis < 3; axis++) {
      const impulse = transfer.mass.reduce((sum, mass, slot) => sum + mass
        * (fresh.velocity[3 * slot + axis]
          - transfer.velocity[3 * slot + axis]), 0);
      expect(impulse).toBeCloseTo(
        projection.momentumImpulseKgMetresPerSecond[axis], 11);
    }
    const freshTrace = visibleFaceTrace3d({ topology, fluidCell,
      transfer: fresh, particles: projection.particles,
      dimensions, origin, dx });
    const after = openTankIntegratedDivergence3d(topology,
      visibleFaceVelocity3d(freshTrace, fresh.velocity));
    expect(Math.max(...after.map(Math.abs))).toBeLessThan(1e-12);
    const repeated = projectVisibleFaceApic3d({ trace: freshTrace,
      particles: projection.particles, dimensions, origin, dx });
    expect(repeated.stencilEnergyBeforeJ
      - repeated.stencilEnergyAfterJ).toBeLessThan(1e-12);
    expect(repeated.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    for (let index = 0; index < particles.length; index++) {
      for (let axis = 0; axis < 3; axis++)
        expect(Math.abs(repeated.particles[index].velocity[axis]
          - projection.particles[index].velocity[axis]))
          .toBeLessThan(1e-12);
      for (let component = 0; component < 9; component++)
        expect(Math.abs(repeated.particles[index].affine![component]
          - projection.particles[index].affine![component]))
          .toBeLessThan(1e-12);
    }
  });

  it('allows balanced motion through a water-air face without opening the wall', () => {
    const { topology, transfer } = setup();
    const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length);
    fluidCell[2] = 1;
    const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles, dimensions, origin, dx });
    const projection = projectVisibleFaceApic3d({ trace, particles,
      dimensions, origin, dx });
    expect(projection.rank).toBe(1);
    expect(projection.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(topology.faces.some((face, index) => trace.rows[index].length
      && Math.abs(projection.faceVelocityAfter[index]) > 1e-5)).toBe(true);
    expect(topology.faces.every((face, index) => face.open
      || projection.faceVelocityAfter[index] === 0)).toBe(true);
  });

  it('projects z-facing flux with xz/yz/zx/zy affine shear', () => {
    const sideWalls = { ...walls, max: [1.5, 1.5, 1.53] } as const;
    const sideParticles = [
      { position: [1.2, 1.49, 1.5], velocity: [0.1, 0.3, 0.2], mass: 8.1,
        affine: [0, 0, 0.3, 0, 0, -0.4, 0.2, 0.1, 0] },
      { position: [1.2, 1.51, 1.5], velocity: [-0.2, 0.1, 0.4], mass: 8.1,
        affine: [0, 0, -0.2, 0, 0, 0.3, -0.1, 0.2, 0] },
      { position: [1.2, 1.49, 1.56], velocity: [0.3, 0.2, -0.1], mass: 5.4,
        affine: [0, 0, 0.1, 0, 0, 0.2, 0.3, -0.2, 0] },
      { position: [1.2, 1.51, 1.56], velocity: [0.2, -0.3, 0.6], mass: 5.4,
        affine: [0, 0, -0.3, 0, 0, -0.1, 0.1, 0.4, 0] },
    ] as const;
    const topology = openTankSupportTopology3d([1.2, 1.5, 1.5],
      dx, sideWalls);
    const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length)
      .fill(1);
    const transfer = p2gVisibleNode3d({ dimensions, origin, dx,
      walls: sideWalls, particles: sideParticles,
      partition: 'convex-cover' });
    const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles: sideParticles, dimensions, origin, dx });
    expect(topology.faces.some(face => face.axis === 2 && face.open))
      .toBe(true);
    expect(topology.faces.some(face => face.axis === 2 && !face.open))
      .toBe(true);
    const zeroShear = sideParticles.map(particle => ({ ...particle,
      affine: Array(9).fill(0) }));
    const noShearTransfer = p2gVisibleNode3d({ dimensions, origin, dx,
      walls: sideWalls, particles: zeroShear, partition: 'convex-cover' });
    const noShearTrace = visibleFaceTrace3d({ topology, fluidCell,
      transfer: noShearTransfer, particles: zeroShear,
      dimensions, origin, dx });
    const shearedFace = visibleFaceVelocity3d(trace, transfer.velocity);
    const plainFace = visibleFaceVelocity3d(noShearTrace,
      noShearTransfer.velocity);
    expect(Math.max(...shearedFace.map((value, index) =>
      Math.abs(value - plainFace[index])))).toBeGreaterThan(1e-5);
    const projection = projectVisibleFaceApic3d({ trace,
      particles: sideParticles, dimensions, origin, dx });
    expect(projection.rank).toBeGreaterThan(0);
    expect(projection.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(projection.stencilEnergyBeforeJ
      - projection.stencilEnergyAfterJ)
      .toBeCloseTo(projection.correctionEnergyJ, 12);
  });

  it('rebuilds modified face rows and rejects stale particle state', () => {
    const { trace } = setup();
    const tampered = { ...trace, rows: trace.rows.map(() => []) };
    expect(projectVisibleFaceApic3d({ trace: tampered, particles,
      dimensions, origin, dx }).rank).toBeGreaterThan(0);
    const moved = particles.map((particle, index) => ({ ...particle,
      position: index === 2 ? [1.56, 1.495, 1.2] as const
        : particle.position }));
    expect(() => projectVisibleFaceApic3d({ trace, particles: moved,
      dimensions, origin, dx })).toThrow(/Stale/);
  });

  it('rejects missing faces, altered areas and an all-dry mask', () => {
    const { trace, topology, transfer } = setup();
    expect(() => projectVisibleFaceApic3d({ trace: { ...trace,
      topology: { ...topology, faces: [] } }, particles,
    dimensions, origin, dx })).toThrow(/topology/);
    expect(() => projectVisibleFaceApic3d({ trace: { ...trace,
      topology: { ...topology, faces: topology.faces.map(face => ({
        ...face, areaSquareMetres: 0 })) } }, particles,
    dimensions, origin, dx })).toThrow(/topology/);
    const dry = new Uint8Array(topology.cellVolumeCubicMetres.length);
    const dryTrace = visibleFaceTrace3d({ topology, fluidCell: dry,
      transfer, particles, dimensions, origin, dx });
    expect(() => projectVisibleFaceApic3d({ trace: dryTrace, particles,
      dimensions, origin, dx })).toThrow(/no wet cells/);
    const baseline = projectVisibleFaceApic3d({ trace, particles,
      dimensions, origin, dx });
    const roundingScaleMutation = { ...trace, topology: { ...topology,
      faces: topology.faces.map(face => ({ ...face,
        areaSquareMetres: face.areaSquareMetres + 1e-12,
        plane: face.plane + 1e-12 })) } };
    const canonical = projectVisibleFaceApic3d({
      trace: roundingScaleMutation, particles, dimensions, origin, dx });
    expect(canonical.particles).toEqual(baseline.particles);
    expect(canonical.faceVelocityAfter).toEqual(baseline.faceVelocityAfter);
  });

  it('keeps physical flux resolved across strongly unequal particle masses', () => {
    const topology = openTankSupportTopology3d([1.5, 1.5, 1.2],
      dx, walls);
    const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length)
      .fill(1);
    for (const factors of [[1e-4, 1e4, 1, 1],
      [1e4, 1e-4, 1, 1]]) {
      const unequal = particles.map((particle, index) => ({ ...particle,
        mass: particle.mass * factors[index] }));
      const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
        particles: unequal, partition: 'convex-cover' });
      const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
        particles: unequal, dimensions, origin, dx });
      const projected = projectVisibleFaceApic3d({ trace,
        particles: unequal, dimensions, origin, dx });
      expect(projected.rank).toBe(3);
      expect(projected.maximumFluidFluxResidualCubicMetresPerSecond)
        .toBeLessThan(1e-12);
      expect(Math.abs(projected.stencilEnergyBeforeJ
        - projected.stencilEnergyAfterJ
        - projected.correctionEnergyJ))
        .toBeLessThan(1e-7);
    }
  });
});
