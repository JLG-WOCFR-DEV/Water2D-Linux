import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { measureMpmNodalCellDivergence3d, projectMpmNodalDivergence3d } from './oracles/mpmNodalProjection3d';

const particle = { position: [1.45, 1.45, 1.2], velocity: [0, 0, 0],
  mass: 0.2, restVolume: 0.0002 };
const config = { dimension: 3 as const, cells: [25, 25, 25], origin: [0, 0, 0],
  dx: 0.1, gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2] as const };

describe('bounded 3D mass-weighted nodal projection', () => {
  it('measures the same cell operator after a later velocity pass', () => {
    const dimensions = [7, 7, 7] as const;
    const mask = new Uint8Array(6 ** 3);
    mask[0] = 1;
    const velocity = new Float64Array(3 * 7 ** 3);
    for (let z = 0; z < 7; z++) for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const node = (z * 7 + y) * 7 + x;
        velocity[3 * node] = 2 * x;
      }
    }
    expect(measureMpmNodalCellDivergence3d({ nodeDimensions: dimensions,
      dx: 1, channels: 1, fluidMask: mask, velocity })).toEqual({ maximum: 2, rms: 2 });
  });
  it('removes an expanding mode without injecting momentum or energy', () => {
    const solver = new MpmReference(config, [particle]);
    const grid = solver.nodeKinematicSnapshot();
    const velocity = Float64Array.from(grid.velocity);
    for (let z = 0; z < grid.dimensions[2]; z++) for (let y = 0; y < grid.dimensions[1]; y++) {
      for (let x = 0; x < grid.dimensions[0]; x++) {
        const node = (z * grid.dimensions[1] + y) * grid.dimensions[0] + x;
        if (grid.mass[node] === 0) continue;
        velocity[3 * node] = 0.2 * (x * grid.dx - particle.position[0]);
        velocity[3 * node + 1] = 0.2 * (y * grid.dx - particle.position[1]);
        velocity[3 * node + 2] = 0.2 * (z * grid.dx - particle.position[2]);
      }
    }
    const result = projectMpmNodalDivergence3d({
      nodeDimensions: [grid.dimensions[0], grid.dimensions[1], grid.dimensions[2]],
      origin: [0, 0, 0], dx: 0.1, channels: 1,
      particles: [{ ...particle, channel: 0 }], nodeMass: grid.mass,
      nodeVelocity: velocity, fluidCellThreshold: 0.01,
    });
    expect(result.fluidCells).toBeGreaterThan(0);
    expect(result.iterations).toBeGreaterThan(0);
    expect(result.relativeResidual).toBeLessThan(1e-8);
    expect(result.maxDivergenceError).toBeLessThan(1e-8);
    expect(Math.max(...result.momentumImpulse.map(Math.abs))).toBeLessThan(1e-10);
    expect(result.gridKineticAfter).toBeLessThanOrEqual(result.gridKineticBefore + 1e-12);
  });

  it('books the normal impulse against the wall on the same nodal grid', () => {
    const walls = { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5], openTop: true } as const;
    const moving = { ...particle, velocity: [0.7, 0, 0] };
    const solver = new MpmReference({ ...config, walls }, [moving]);
    const grid = solver.nodeKinematicSnapshot();
    const beforeX = grid.mass.reduce((sum, mass, slot) =>
      sum + mass * grid.velocity[3 * slot], 0);
    const result = projectMpmNodalDivergence3d({
      nodeDimensions: [grid.dimensions[0], grid.dimensions[1], grid.dimensions[2]],
      origin: [0, 0, 0], dx: 0.1, channels: 2,
      particles: [{ ...moving, channel: 0 }], nodeMass: grid.mass,
      nodeVelocity: grid.velocity, fluidCellThreshold: 0.01, walls,
    });
    const afterX = grid.mass.reduce((sum, mass, slot) =>
      sum + mass * result.velocity[3 * slot], 0);
    expect(result.wallImpulse[0]).toBeLessThan(0);
    expect(afterX - beforeX).toBeCloseTo(result.wallImpulse[0], 10);
    expect(result.maxDivergenceError).toBeLessThan(1e-8);
  });

  it('reduces material-volume drift during a bounded rim crossing', () => {
    const walls = { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5], openTop: true } as const;
    const initial = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
      [-0.03, 0.03].map(z => ({ position: [1.45 + x, 1.45 + y, 1.2 + z],
        velocity: [0.7, 2, 0], mass: 0.064, restVolume: 0.000064 }))));
    const base = { ...config, gravity: [0, -9.81, 0], bulkModulus: 10_000,
      volumeUpdate: 'determinant' as const, openRimNode: true, walls };
    const plain = new MpmReference(base, initial);
    const projected = new MpmReference({ ...base, nodalProjection3d: {
      fluidCellThreshold: 0.01, tolerance: 1e-8, maxIterations: 256,
    } }, initial);
    let maxResidual = 0;
    for (let step = 0; step < 400; step++) {
      plain.step(0.0015);
      const audit = projected.step(0.0015);
      maxResidual = Math.max(maxResidual, ...audit.momentumResidual.map(Math.abs));
      expect(audit.nodalProjection3d?.gridKineticAfter).toBeLessThanOrEqual(
        (audit.nodalProjection3d?.gridKineticBefore ?? 0) + 1e-10);
    }
    const ratio = (solver: MpmReference) => solver.snapshot().particles.reduce((sum, item) =>
      sum + item.restVolume * item.J, 0) / 0.000512;
    expect(ratio(plain)).toBeLessThan(0.94);
    expect(ratio(projected)).toBeGreaterThan(0.99);
    expect(ratio(projected)).toBeLessThan(1.01);
    expect(projected.snapshot().tankMass?.outside).toBeGreaterThan(0);
    expect(maxResidual).toBeLessThan(1e-10);
  }, 15_000);

  it('accounts for a static exterior plateau reaction in the pressure step', () => {
    const solver = new MpmReference({ ...config, gravity: [0, -9.81, 0],
      volumeUpdate: 'determinant',
      walls: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5], openTop: true },
      exteriorBox: { id: 'plateau', min: [0.3, 0.25, 0.3], max: [2.1, 0.45, 2.1] },
      nodalProjection3d: { fluidCellThreshold: 0.01,
        tolerance: 1e-8, maxIterations: 256 } }, [
      { position: [1.8, 0.52, 1.2], velocity: [0, -1, 0], mass: 0.2, restVolume: 0.0002 },
    ]);
    const audit = solver.step(0.0015);
    expect(audit.wallImpulse[1]).toBeGreaterThan(0);
    expect(audit.wallImpulseByBoundary.exteriorBox[1]).toBeGreaterThan(0);
    expect(audit.wallImpulseByBoundary.tank[1]
      + audit.wallImpulseByBoundary.exteriorBox[1]).toBeCloseTo(audit.wallImpulse[1], 12);
    expect(audit.particleContactsByBoundary.tank
      + audit.particleContactsByBoundary.exteriorBox).toBe(audit.particleWallContacts);
    expect(Math.max(...audit.momentumResidual.map(Math.abs))).toBeLessThan(1e-10);
    expect(solver.snapshot().particles[0].position[1]).toBeGreaterThan(0.45);
    expect(audit.nodalProjection3d?.gridKineticAfter).toBeLessThanOrEqual(
      (audit.nodalProjection3d?.gridKineticBefore ?? 0) + 1e-10);
  });

  it('rejects an exterior plateau overlapping the tank', () => {
    expect(() => new MpmReference({ ...config,
      walls: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5], openTop: true },
      exteriorBox: { id: 'overlap', min: [0.3, 0.7, 0.3], max: [2.1, 0.9, 2.1] },
    }, [particle])).toThrow(/clearance/);
  });

  it('preserves material volume across a plateau impact with the APIC gradient constraint', () => {
    const solver = new MpmReference({ ...config, gravity: [0, -9.81, 0],
      bulkModulus: 10_000, volumeUpdate: 'determinant',
      deformationIntegrator: 'exponential',
      walls: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5], openTop: true },
      exteriorBox: { id: 'plateau', min: [0.3, 0.25, 0.3], max: [2.1, 0.45, 2.1] },
      nodalProjection3d: { fluidCellThreshold: 0.001,
        tolerance: 1e-8, maxIterations: 256 },
      particleDivergenceProjection3d: { tolerance: 1e-8, maxIterations: 256 },
    }, [{ position: [1.8, 0.52, 1.2], velocity: [0, -1, 0],
      mass: 0.2, restVolume: 0.0002 }]);
    let maximumVolumeError = 0;
    let exteriorImpulse = 0;
    for (let step = 0; step < 80; step++) {
      const audit = solver.step(0.0015);
      const state = solver.snapshot().particles[0];
      maximumVolumeError = Math.max(maximumVolumeError, Math.abs(state.J - 1));
      exteriorImpulse += audit.wallImpulseByBoundary.exteriorBox[1];
      expect(Math.abs(state.affine[0] + state.affine[4] + state.affine[8])).toBeLessThan(1e-7);
      expect(Math.max(...audit.momentumResidual.map(Math.abs))).toBeLessThan(1e-10);
      expect(audit.particleProjection3d?.gridKineticAfter).toBeLessThanOrEqual(
        (audit.particleProjection3d?.gridKineticBefore ?? 0) + 1e-10);
    }
    expect(maximumVolumeError).toBeLessThan(1e-9);
    expect(exteriorImpulse).toBeGreaterThan(0);
  }, 15_000);
});
