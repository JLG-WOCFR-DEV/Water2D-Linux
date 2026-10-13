import { describe, expect, it } from 'vitest';
import { MpmReference } from './oracles/mpmReference';
import { projectMpmParticleDivergence3d } from './oracles/mpmParticleDivergence3d';

describe('particle-gradient pressure floor', () => {
  it('does not amplify roundoff in a uniform 27-particle translation', () => {
    const offsets = [-0.03, 0, 0.03];
    const particles = offsets.flatMap(x => offsets.flatMap(y => offsets.map(z => ({
      position: [1.45 + x, 1.45 + y, 1.2 + z],
      velocity: [0.7, 2, 0], mass: 0.512 / 27, restVolume: 0.000512 / 27,
    }))));
    const solver = new MpmReference({ dimension: 3, cells: [40, 40, 40],
      origin: [0, 0, 0], dx: 0.075, gravity: [0, 0, 0],
      bulkModulus: 0, jBounds: [0.2, 2] }, particles);
    const grid = solver.nodeKinematicSnapshot();
    const result = projectMpmParticleDivergence3d({
      nodeDimensions: [grid.dimensions[0], grid.dimensions[1], grid.dimensions[2]],
      origin: [0, 0, 0], dx: 0.075, channels: 1,
      particles: particles.map(particle => ({ position: particle.position, channel: 0 })),
      nodeMass: grid.mass, nodeVelocity: grid.velocity,
      lockedNormalOwner: new Uint8Array(grid.velocity.length),
      tolerance: 1e-8, maxIterations: 256,
    });
    expect(result.maxDivergenceBefore).toBeGreaterThan(0);
    expect(result.maxDivergenceBefore).toBeLessThan(1e-10);
    expect(result.iterations).toBe(0);
    expect(result.velocity).toEqual(grid.velocity);
    expect(result.momentumImpulse).toEqual([0, 0, 0]);
    expect(result.gridKineticAfter).toBe(result.gridKineticBefore);
  });
});
