/** RF-23: an artificial transfer-channel plane away from every solid. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true } as const;
const positions = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
  [-0.03, 0.03].map(z => [1.8 + x, 1.5 + y, 1.2 + z] as const)));
const modes = ['translation', 'shear', 'compression'] as const;
const channels = ['single', 'split', 'coupled'] as const;
const results = [];
for (const mode of modes) {
  const initial = positions.map(position => {
    const y = position[1] - 1.5;
    return { position: [...position],
      velocity: mode === 'translation' ? [0.2, -0.1, 0.15]
        : mode === 'shear' ? [2 * y, -0.1, 0]
          : [0, y < 0 ? 0.2 : -0.2, 0],
      affine: mode === 'shear' ? [0, 2, 0, 0, 0, 0, 0, 0, 0]
        : Array<number>(9).fill(0),
      mass: 0.064, restVolume: 0.000064 };
  });
  const runs = channels.map(channel => {
    const solver = new MpmReference({
      dimension: 3, cells: [30, 30, 30], origin: [0, 0, 0], dx,
      gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2],
      volumeUpdate: 'determinant', deformationIntegrator: 'exponential',
      ...(channel === 'single' ? {} : {
        walls, openRimNode: true, tankBoundaryMode: 'face' as const,
        rimPressureCoupling: channel === 'coupled',
      }),
      nodalProjection3d: { fluidCellThreshold: 0.001,
        tolerance: 1e-8, maxIterations: 256 },
      particleDivergenceProjection3d: { tolerance: 1e-8, maxIterations: 256 },
    }, initial);
    const audit = solver.step(0.0015);
    const state = solver.snapshot();
    assert.ok(Math.max(...audit.momentumResidual.map(Math.abs)) < 1e-10);
    return { channel, audit: {
      cellBeforeApic: audit.nodalProjection3d?.maxDivergenceError,
      cellAfterApic: audit.finalCellDivergence3d?.maximum,
      apicAfter: audit.particleProjection3d?.maxDivergenceAfter,
      rimOverlapNodes: audit.rimChannelOverlap?.activeNodes ?? 0,
      rimPostJump: audit.particleProjection3d?.maxRimChannelVelocityJump ?? null,
      wallImpulse: audit.wallImpulse,
      momentumResidual: audit.momentumResidual,
    }, state: { kineticEnergy: state.kineticEnergy,
      particles: state.particles.map(particle => ({
        position: particle.position, velocity: particle.velocity, J: particle.J,
      })) } };
  });
  const reference = runs[0].state.particles;
  results.push({ mode, runs: runs.map(run => ({
    channel: run.channel, audit: run.audit,
    maximumPositionDifferenceM: Math.max(...run.state.particles.map((particle, index) =>
      Math.hypot(...particle.position.map((value, axis) =>
        value - reference[index].position[axis])))),
    maximumVelocityDifferenceMPerSecond: Math.max(...run.state.particles.map((particle, index) =>
      Math.hypot(...particle.velocity.map((value, axis) =>
        value - reference[index].velocity[axis])))),
    kineticDifferenceJoules: run.state.kineticEnergy - runs[0].state.kineticEnergy,
  })) });
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ task: 'RF-23 artificial interface invariance',
  dx, dt: 0.0015, results }, null, 2));
console.log(JSON.stringify(results));
