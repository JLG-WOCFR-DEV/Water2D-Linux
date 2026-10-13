import { describe, expect, it } from 'vitest';
import { openTankIntegratedDivergence3d } from './oracles/mpmOpenTankFaceOperator3d';
import { openTankSupportTopology3d } from './oracles/mpmOpenTankSupportTopology3d';
import { openTankWorldCells3d } from './oracles/mpmOpenTankWorldProjection3d';
import { traceTankWallSegment3d } from './oracles/mpmTankSweep3d';
import { visibleFacePressureTranspose3d, visibleFaceTrace3d,
  visibleFaceVelocity3d, projectVisibleFaceSlots3d,
  projectVisibleFaceParticles3d } from './oracles/mpmVisibleFaceCoupling3d';
import { g2pVisibleNodePic3d,
  p2gVisibleNode3d } from './oracles/mpmVisibleNodeTransfer3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const particles = [
  { position: [1.5, 1.49, 1.2], velocity: [0.2, 0.3, 0], mass: 8.1 },
  { position: [1.5, 1.51, 1.2], velocity: [0.4, 0.1, 0], mass: 8.1 },
  { position: [1.56, 1.49, 1.2], velocity: [-0.1, 0.2, 0], mass: 5.4 },
  { position: [1.56, 1.51, 1.2], velocity: [0.6, -0.3, 0], mass: 5.4 },
] as const;
const setup = () => {
  const topology = openTankSupportTopology3d([1.5, 1.5, 1.2],
    dx, walls);
  const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length)
    .fill(1);
  return { topology, transfer, fluidCell,
    trace: visibleFaceTrace3d({ topology, fluidCell, transfer, particles,
      dimensions, origin, dx }) };
};

describe('convex-cover P2G to disjoint open-tank faces', () => {
  it('reconstructs only open faces with an exactly adjoint pressure trace', () => {
    const { topology, transfer, trace } = setup();
    expect(topology.cellVolumeCubicMetres.length).toBe(4);
    expect(particles.reduce((sum, particle) => sum + particle.mass, 0))
      .toBeCloseTo(1000 * topology.cellVolumeCubicMetres.reduce(
        (sum, volume) => sum + volume, 0), 11);
    expect(topology.faces.some(face => !face.open)).toBe(true);
    expect(topology.faces.some(face => face.open)).toBe(true);
    expect(topology.faces.every((face, index) => face.open
      ? trace.rows[index].length > 0 : trace.rows[index].length === 0))
      .toBe(true);
    const [nx, ny] = topology.intervalDimensions;
    topology.faces.forEach((face, index) => {
      const cell = face.firstCell;
      const indices = [cell % nx, Math.floor(cell / nx) % ny,
        Math.floor(cell / (nx * ny))];
      const center = indices.map((coordinate, axis) => axis === face.axis
        ? face.plane : 0.5 * (topology.breaks[axis][coordinate]
          + topology.breaks[axis][coordinate + 1]));
      for (const term of trace.rows[index])
        for (const particle of transfer.slotContributors[term.slot])
          expect(traceTankWallSegment3d(particles[particle].position,
            center, walls)).toHaveLength(0);
    });
    for (const row of trace.rows) if (row.length)
      expect(row.reduce((sum, term) => sum + term.weight, 0))
        .toBeCloseTo(1, 12);
    const cellPressure = Float64Array.from(topology.cellVolumeCubicMetres,
      (_, cell) => 0.17 * cell - 0.2);
    const faceVelocity = visibleFaceVelocity3d(trace, transfer.velocity);
    const divergence = openTankIntegratedDivergence3d(topology,
      faceVelocity);
    const transpose = visibleFacePressureTranspose3d(trace, cellPressure);
    const left = cellPressure.reduce((sum, pressure, cell) => sum
      + pressure * divergence[cell], 0);
    const right = transpose.reduce((sum, impulse, component) => sum
      + impulse * transfer.velocity[component], 0);
    expect(Math.abs(left - right)).toBeLessThan(1e-12);
    const impulse = Float64Array.from(trace.rows,
      (_, face) => 0.2 * face - 0.1);
    const slotCorrection = new Float64Array(transfer.velocity.length);
    trace.rows.forEach((row, face) => {
      for (const term of row) slotCorrection[3 * term.slot
        + topology.faces[face].axis] += term.weight * impulse[face]
          / transfer.mass[term.slot];
    });
    const faceCorrection = visibleFaceVelocity3d(trace, slotCorrection);
    trace.faceInverseMassCouplingPerKg.forEach((row, face) => {
      const expected = row.reduce((sum, value, other) => sum
        + value * impulse[other], 0);
      expect(faceCorrection[face]).toBeCloseTo(expected, 12);
      expect(row[face]).toBeGreaterThanOrEqual(0);
      row.forEach((value, other) => expect(value).toBeCloseTo(
        trace.faceInverseMassCouplingPerKg[other][face], 12));
    });
    expect(Math.max(...trace.faceFirstMomentErrorMetres))
      .toBeGreaterThan(1e-4);
  });

  it('projects face flux in the same slot-mass metric returned to particles', () => {
    const { topology, transfer, trace } = setup();
    const projection = projectVisibleFaceSlots3d(trace);
    expect(projection.rank).toBeGreaterThan(0);
    expect(projection.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(projection.kineticEnergyAfterJ)
      .toBeLessThan(projection.kineticEnergyBeforeJ);
    expect(projection.kineticEnergyBeforeJ
      - projection.kineticEnergyAfterJ)
      .toBeCloseTo(projection.correctionEnergyJ, 12);
    expect(topology.faces.every((face, index) => face.open
      || projection.faceVelocityAfter[index] === 0)).toBe(true);
    const afterTransfer = { ...transfer, velocity: projection.velocity };
    for (let axis = 0; axis < 3; axis++) {
      const particleImpulse = particles.reduce((sum, particle, index) => sum
        + particle.mass * (g2pVisibleNodePic3d(afterTransfer, index)[axis]
          - g2pVisibleNodePic3d(transfer, index)[axis]), 0);
      expect(particleImpulse).toBeCloseTo(
        projection.momentumImpulseKgMetresPerSecond[axis], 12);
    }
  });

  it('keeps wet-cell flux closed after a fresh PIC particle P2G', () => {
    const { topology, fluidCell, transfer, trace } = setup();
    const slotOnly = projectVisibleFaceSlots3d(trace);
    const picParticles = particles.map((particle, index) => ({ ...particle,
      velocity: g2pVisibleNodePic3d({ ...transfer,
        velocity: slotOnly.velocity }, index) }));
    const picTransfer = p2gVisibleNode3d({ dimensions, origin, dx,
      walls, particles: picParticles, partition: 'convex-cover' });
    const picFlux = openTankIntegratedDivergence3d(topology,
      visibleFaceVelocity3d(trace, picTransfer.velocity));
    expect(Math.max(...picFlux.map(Math.abs))).toBeGreaterThan(1e-4);

    const projected = projectVisibleFaceParticles3d({ trace, particles,
      dimensions, origin, dx });
    expect(projected.rank).toBeGreaterThan(0);
    expect(projected.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(projected.kineticEnergyAfterJ)
      .toBeLessThan(projected.kineticEnergyBeforeJ);
    expect(projected.kineticEnergyBeforeJ
      - projected.kineticEnergyAfterJ)
      .toBeCloseTo(projected.correctionEnergyJ, 12);
    const corrected = particles.map((particle, index) => ({ ...particle,
      velocity: [projected.velocity[3 * index],
        projected.velocity[3 * index + 1],
        projected.velocity[3 * index + 2]] as const }));
    const fresh = p2gVisibleNode3d({ dimensions, origin, dx, walls,
      particles: corrected, partition: 'convex-cover' });
    const freshTrace = visibleFaceTrace3d({ topology, fluidCell,
      transfer: fresh, particles: corrected, dimensions, origin, dx });
    const flux = openTankIntegratedDivergence3d(topology,
      visibleFaceVelocity3d(freshTrace, fresh.velocity));
    expect(Math.max(...flux.map(Math.abs))).toBeLessThan(1e-12);
    const repeated = projectVisibleFaceParticles3d({ trace: freshTrace,
      particles: corrected, dimensions, origin, dx });
    expect(Math.max(...repeated.velocity.map((value, index) =>
      Math.abs(value - projected.velocity[index])))).toBeLessThan(1e-12);
  });

  it('rejects affine velocities until the APIC operator is included', () => {
    const { topology, fluidCell } = setup();
    const affine = particles.map((particle, index) => ({ ...particle,
      affine: index === 0 ? Array(9).fill(0) : undefined }));
    const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
      particles: affine, partition: 'convex-cover' });
    const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles: affine, dimensions, origin, dx });
    expect(() => projectVisibleFaceParticles3d({ trace, particles: affine,
      dimensions, origin, dx })).toThrow(/non-affine/);
  });

  it('rebuilds a caller-mutated face trace before constraining particles', () => {
    const { trace } = setup();
    const tampered = { ...trace, rows: trace.rows.map(() => []) };
    const projected = projectVisibleFaceParticles3d({ trace: tampered,
      particles, dimensions, origin, dx });
    expect(projected.rank).toBeGreaterThan(0);
    expect(projected.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
  });

  it('constrains a second wall orientation and keeps water-air motion', () => {
    const sideWalls = { ...walls, max: [1.5, 1.5, 1.53] } as const;
    const sideParticles = [
      { position: [1.2, 1.49, 1.5], velocity: [0, 0.3, 0.2], mass: 8.1 },
      { position: [1.2, 1.51, 1.5], velocity: [0, 0.1, 0.4], mass: 8.1 },
      { position: [1.2, 1.49, 1.56], velocity: [0, 0.2, -0.1], mass: 5.4 },
      { position: [1.2, 1.51, 1.56], velocity: [0, -0.3, 0.6], mass: 5.4 },
    ] as const;
    const topology = openTankSupportTopology3d([1.2, 1.5, 1.5],
      dx, sideWalls);
    const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length);
    const wet = topology.cellVolumeCubicMetres.findIndex((_, cell) => {
      const [nx, ny] = topology.intervalDimensions;
      const y = Math.floor(cell / nx) % ny;
      const z = Math.floor(cell / (nx * ny));
      return topology.breaks[1][y] >= sideWalls.max[1]
        && topology.breaks[2][z] < sideWalls.max[2];
    });
    expect(wet).toBeGreaterThanOrEqual(0);
    fluidCell[wet] = 1;
    const transfer = p2gVisibleNode3d({ dimensions, origin, dx,
      walls: sideWalls, particles: sideParticles, partition: 'convex-cover' });
    const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles: sideParticles, dimensions, origin, dx });
    expect(topology.faces.some((face, index) => face.axis === 2
      && !face.open && trace.rows[index].length === 0)).toBe(true);
    const projected = projectVisibleFaceParticles3d({ trace,
      particles: sideParticles, dimensions, origin, dx });
    expect(projected.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    expect(topology.faces.some((face, index) => trace.rows[index].length
      && Math.abs(projected.faceVelocityAfter[index]) > 1e-5)).toBe(true);
  });

  it('rejects a coarse wet face without a visible P2G support', () => {
    const { transfer } = setup();
    const topology = openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
    const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length)
      .fill(1);
    expect(() => visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles, dimensions, origin, dx })).toThrow(/lacks visible P2G/);
  });

  it('keeps nonzero balanced water-air flux and is idempotent', () => {
    const { topology, transfer } = setup();
    const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length);
    fluidCell[2] = 1; // inside, above the rim; two air-facing open faces
    const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles, dimensions, origin, dx });
    const first = projectVisibleFaceSlots3d(trace);
    expect(first.rank).toBe(1);
    expect(first.maximumFluidFluxResidualCubicMetresPerSecond)
      .toBeLessThan(1e-12);
    const active = topology.faces.flatMap((face, index) =>
      trace.rows[index].length ? [index] : []);
    expect(active).toHaveLength(2);
    expect(active.every(face => Math.abs(first.faceVelocityAfter[face])
      > 1e-5)).toBe(true);
    const second = projectVisibleFaceSlots3d(trace, first.velocity);
    expect(Math.max(...second.velocity.map((value, index) =>
      Math.abs(value - first.velocity[index])))).toBeLessThan(1e-12);
  });

  it('rejects changed particle mass before reconstructing face momentum', () => {
    const { topology, transfer, fluidCell } = setup();
    const stale = particles.map((particle, index) => ({ ...particle,
      mass: particle.mass * (index === 0 ? 2 : 1) }));
    expect(() => visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles: stale, dimensions, origin, dx })).toThrow(/Stale/);
  });

  it('keeps face velocity continuous when an exterior particle crosses the rim', () => {
    const measure = (offset: number) => {
      const shifted = particles.map((particle, index) => ({ ...particle,
        position: index === 2 ? [1.56, 1.5 + offset, 1.2] as const
          : particle.position }));
      const topology = openTankSupportTopology3d([1.5, 1.5, 1.2],
        dx, walls);
      const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
        particles: shifted, partition: 'convex-cover' });
      const trace = visibleFaceTrace3d({ topology,
        fluidCell: new Uint8Array(topology.cellVolumeCubicMetres.length)
          .fill(1), transfer, particles: shifted, dimensions, origin, dx });
      const face = topology.faces.findIndex(candidate => candidate.axis === 1
        && candidate.plane === walls.max[1]
        && candidate.areaSquareMetres > 0.05);
      return visibleFaceVelocity3d(trace, transfer.velocity)[face];
    };
    expect(Math.abs(measure(1e-6) - measure(-1e-6)))
      .toBeLessThan(1e-3);
  });

  it('rejects a changed source pose even when particle masses are identical', () => {
    const { topology, transfer, fluidCell } = setup();
    const shifted = particles.map((particle, index) => ({ ...particle,
      position: index === 2 ? [1.56, 1.505, 1.2] as const
        : particle.position }));
    expect(() => visibleFaceTrace3d({ topology, fluidCell, transfer,
      particles: shifted, dimensions, origin, dx })).toThrow(/Stale/);
  });
});
