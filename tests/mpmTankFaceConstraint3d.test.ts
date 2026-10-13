import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { makeTankFaceConstraints3d, maximumTankFaceNormalVelocity3d,
  projectTankFaceVelocity3d } from './oracles/mpmTankFaceConstraint3d';

const dimensions = [7, 7, 7] as const;
const slot = (x: number, y: number, z: number) => (z * 7 + y) * 7 + x;

describe('geometric tank face constraint prototype', () => {
  it('interpolates an unaligned face and books exactly the lost normal momentum', () => {
    const rows = makeTankFaceConstraints3d({ nodeDimensions: dimensions,
      origin: [0, 0, 0], dx: 1, channels: 1,
      walls: { min: [2.25, 2.25, 2.25], max: [4.25, 4.25, 4.25], openTop: true } });
    const mass = new Float64Array(7 ** 3);
    const velocity = new Float64Array(3 * mass.length);
    const a = slot(2, 3, 3), b = slot(3, 3, 3);
    mass[a] = 2; mass[b] = 1;
    velocity[3 * a] = 1; velocity[3 * b] = 3;
    const beforeMomentum = 2 * velocity[3 * a] + velocity[3 * b];
    const beforeEnergy = velocity[3 * a] ** 2 + 0.5 * velocity[3 * b] ** 2;
    const impulse = projectTankFaceVelocity3d(velocity, mass, rows);
    const afterMomentum = 2 * velocity[3 * a] + velocity[3 * b];
    const afterEnergy = velocity[3 * a] ** 2 + 0.5 * velocity[3 * b] ** 2;
    expect(rows.some(row => row.indices.length === 2)).toBe(true);
    expect(maximumTankFaceNormalVelocity3d(velocity, rows)).toBeLessThan(1e-12);
    expect(afterMomentum - beforeMomentum).toBeCloseTo(impulse[0], 12);
    expect(afterEnergy).toBeLessThan(beforeEnergy);
    expect(impulse[1]).toBe(0);
  });

  it('uses an exact single node when the face aligns with the grid', () => {
    const rows = makeTankFaceConstraints3d({ nodeDimensions: dimensions,
      origin: [0, 0, 0], dx: 1, channels: 1,
      walls: { min: [2, 2, 2], max: [4, 4, 4], openTop: true } });
    const mass = new Float64Array(7 ** 3);
    const velocity = new Float64Array(3 * mass.length);
    const node = slot(2, 3, 3);
    mass[node] = 2; velocity[3 * node] = 1;
    const impulse = projectTankFaceVelocity3d(velocity, mass, rows);
    expect(velocity[3 * node]).toBe(0);
    expect(impulse[0]).toBe(-2);
    expect(maximumTankFaceNormalVelocity3d(velocity, rows)).toBe(0);
  });
});

describe('geometric face in the bounded MPM oracle', () => {
  it('preserves no flux and the external-impulse ledger on an unaligned wall', () => {
    const solver = new MpmReference({ dimension: 3, cells: [30, 30, 30],
      origin: [0, 0, 0], dx: 0.1, gravity: [0, -9.81, 0],
      bulkModulus: 10_000, jBounds: [0.2, 2],
      volumeUpdate: 'determinant', deformationIntegrator: 'exponential',
      tankBoundaryMode: 'face',
      walls: { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true },
      nodalProjection3d: { fluidCellThreshold: 0.001,
        tolerance: 1e-8, maxIterations: 256 },
      particleDivergenceProjection3d: { tolerance: 1e-8, maxIterations: 256 },
    }, [{ position: [1.48, 1.45, 1.2], velocity: [0.7, 2, 0],
      mass: 0.2, restVolume: 0.0002 }]);
    let tankImpulseX = 0;
    for (let step = 0; step < 16; step++) {
      const audit = solver.step(0.0015);
      expect(audit.nodalProjection3d?.maxTankFaceNormalVelocity).toBeLessThan(1e-9);
      expect(audit.particleProjection3d?.maxTankFaceNormalVelocity).toBeLessThan(1e-9);
      expect(Math.max(...audit.momentumResidual.map(Math.abs))).toBeLessThan(1e-10);
      tankImpulseX += audit.wallImpulseByBoundary.tank[0];
    }
    expect(tankImpulseX).toBeLessThan(0);
  });
});
