import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { makeRimChannelConstraints3d, maximumRimChannelVelocityJump3d,
  projectRimChannelVelocity3d } from './oracles/mpmRimChannelConstraint3d';

const node = (x: number, y: number, z: number) => (z * 7 + y) * 7 + x;

describe('open-rim internal normal coupling prototype', () => {
  it('equalizes the two channels without external impulse or energy gain', () => {
    const masses = new Float64Array(2 * 7 ** 3);
    const velocity = new Float64Array(3 * masses.length);
    const first = 2 * node(4, 3, 2), second = first + 1;
    masses[first] = 2; masses[second] = 1;
    velocity[3 * first + 1] = 1;
    velocity[3 * second + 1] = -1;
    const rows = makeRimChannelConstraints3d({
      nodeDimensions: [7, 7, 7], origin: [0, 0, 0], dx: 1, nodeMass: masses,
      walls: { min: [1, 1, 1], max: [3, 3, 3], openTop: true },
    });
    expect(rows).toHaveLength(1);
    const before = 2 * velocity[3 * first + 1] + velocity[3 * second + 1];
    const impulseFirst = projectRimChannelVelocity3d(velocity, rows);
    const after = 2 * velocity[3 * first + 1] + velocity[3 * second + 1];
    expect(impulseFirst).toBeCloseTo(-4 / 3, 12);
    expect(after).toBeCloseTo(before, 12);
    expect(maximumRimChannelVelocityJump3d(velocity, rows)).toBe(0);
    expect(velocity[3 * first + 1]).toBeCloseTo(1 / 3, 12);
  });

  it('keeps the cross-rim exchange internal through both pressure passes', () => {
    const solver = new MpmReference({ dimension: 3, cells: [30, 30, 30],
      origin: [0, 0, 0], dx: 0.1, gravity: [0, 0, 0], bulkModulus: 0,
      volumeUpdate: 'determinant', deformationIntegrator: 'exponential',
      jBounds: [0.2, 2], openRimNode: true, tankBoundaryMode: 'face',
      rimPressureCoupling: true,
      walls: { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true },
      nodalProjection3d: { fluidCellThreshold: 0.001,
        tolerance: 1e-8, maxIterations: 256 },
      particleDivergenceProjection3d: { tolerance: 1e-8, maxIterations: 256 },
    }, [
      { position: [1.6, 1.52, 1.2], velocity: [0, 1, 0],
        mass: 0.2, restVolume: 0.0002 },
      { position: [1.6, 1.48, 1.2], velocity: [0, -1, 0],
        mass: 0.2, restVolume: 0.0002 },
    ]);
    const audit = solver.step(0.001);
    expect(audit.rimChannelOverlap?.activeNodes).toBeGreaterThan(0);
    expect(audit.nodalProjection3d?.maxRimChannelVelocityJump).toBeLessThan(1e-10);
    expect(audit.particleProjection3d?.maxRimChannelVelocityJump).toBeLessThan(1e-10);
    expect(Math.abs(audit.nodalProjection3d?.rimInternalImpulseKgMPerSecond ?? 0))
      .toBeGreaterThan(0);
    expect(Math.max(...audit.momentumResidual.map(Math.abs))).toBeLessThan(1e-10);
    expect(Math.abs(audit.wallImpulse[1])).toBeLessThan(1e-10);
  });
});
