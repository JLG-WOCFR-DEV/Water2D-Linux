/** RF-23: one mass-orthogonal projection of cell, APIC and rim rows. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { projectMpmNodalDivergence3d } from '../tests/oracles/mpmNodalProjection3d';
import { projectMpmJointDivergence3d } from '../tests/oracles/mpmJointDivergence3d';
import { makeTankFaceConstraints3d } from '../tests/oracles/mpmTankFaceConstraint3d';
import { makeRimChannelConstraints3d } from '../tests/oracles/mpmRimChannelConstraint3d';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dx = 0.1;
const origin = [0, 0, 0] as const;
const nodeDimensions = [31, 31, 31] as const;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true } as const;
const initial = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
  [-0.03, 0.03].map(z => ({ position: [1.8 + x, 1.5 + y, 1.2 + z],
    velocity: [0, y < 0 ? 0.2 : -0.2, 0],
    mass: 0.064, restVolume: 0.000064 }))));
const weights = (fraction: number) => [0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2, 0.5 * (fraction - 0.5) ** 2];
const cases = [];
for (const mode of ['single', 'split', 'coupled'] as const) {
  const channels = mode === 'single' ? 1 : 2;
  const solver = new MpmReference({ dimension: 3, cells: [30, 30, 30],
    origin, dx, gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2],
    ...(channels === 2 ? { walls, openRimNode: true } : {}),
  }, initial);
  const grid = solver.nodeKinematicSnapshot();
  const particles = solver.snapshot().particles.map(particle => ({
    position: particle.position, mass: particle.mass,
    restVolume: particle.restVolume,
    channel: channels === 1 || particle.position[1] > walls.max[1] ? 0 : 1,
  }));
  const tankFaceConstraints = channels === 2 ? makeTankFaceConstraints3d({
    nodeDimensions, origin, dx, channels, walls,
  }) : undefined;
  const rimChannelConstraints = mode === 'coupled' ? makeRimChannelConstraints3d({
    nodeDimensions, origin, dx, nodeMass: grid.mass, walls,
  }) : undefined;
  // The legacy cell solve is used only to reproduce its occupancy mask and
  // static lock ownership. Its corrected velocity is deliberately discarded.
  const maskProbe = projectMpmNodalDivergence3d({
    nodeDimensions, origin, dx, channels, particles,
    nodeMass: grid.mass, nodeVelocity: grid.velocity,
    fluidCellThreshold: 0.001, tolerance: 1e-8, maxIterations: 256,
    ...(channels === 2 ? { walls, tankFaceConstraints } : {}),
    rimChannelConstraints,
  });
  const result = projectMpmJointDivergence3d({
    nodeDimensions, origin, dx, channels, particles,
    nodeMass: grid.mass, nodeVelocity: grid.velocity,
    fluidMask: maskProbe.fluidMask,
    lockedNormalOwner: maskProbe.lockedNormalOwner,
    tankFaceConstraints, rimChannelConstraints,
  });
  const again = projectMpmJointDivergence3d({
    nodeDimensions, origin, dx, channels, particles,
    nodeMass: grid.mass, nodeVelocity: result.velocity,
    fluidMask: maskProbe.fluidMask,
    lockedNormalOwner: maskProbe.lockedNormalOwner,
    tankFaceConstraints, rimChannelConstraints,
  });
  let idempotenceError = 0;
  for (let index = 0; index < again.velocity.length; index++) {
    idempotenceError = Math.max(idempotenceError,
      Math.abs(again.velocity[index] - result.velocity[index]));
  }
  assert.ok(result.residualByKind.cell < 1e-8
    && result.residualByKind.apic < 1e-8
    && result.residualByKind.rim < 1e-10
    && result.residualByKind.tank < 1e-10
    && Math.abs(result.energyIdentityError) < 1e-10
    && idempotenceError < 1e-10,
  'Joint projection failed the simultaneous constraints or orthogonality');
  assert.ok(Math.max(...result.momentumImpulse.map(Math.abs)) < 1e-10,
    'Artificial interface created an external impulse');
  const particleVelocity = particles.map(particle => {
    const gridPosition = particle.position.map(value => value / dx);
    const base = gridPosition.map(value => Math.floor(value - 0.5));
    const axisWeights = gridPosition.map((value, axis) => weights(value - base[axis]));
    const sampled = [0, 0, 0];
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
      for (let ox = 0; ox < 3; ox++) {
        const slot = (((base[2] + oz) * nodeDimensions[1] + base[1] + oy)
          * nodeDimensions[0] + base[0] + ox) * channels + particle.channel;
        const weight = axisWeights[0][ox] * axisWeights[1][oy] * axisWeights[2][oz];
        for (let axis = 0; axis < 3; axis++) sampled[axis] += weight * result.velocity[3 * slot + axis];
      }
    }
    return sampled;
  });
  const { velocity: _velocity, ...metrics } = result;
  cases.push({ mode, metrics, idempotenceError, particleVelocity });
}
const reference = cases[0].particleVelocity;
const comparisons = cases.map(item => ({ mode: item.mode,
  maximumParticleVelocityDifferenceMPerSecond: Math.max(...item.particleVelocity.map(
    (velocity, index) => Math.hypot(...velocity.map((value, axis) =>
      value - reference[index][axis])))),
}));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ task: 'RF-23 simultaneous joint f64 projection',
  dx, cases, comparisons }, null, 2));
console.log(JSON.stringify({ cases: cases.map(item => ({ mode: item.mode,
  metrics: item.metrics, idempotenceError: item.idempotenceError })), comparisons }));
