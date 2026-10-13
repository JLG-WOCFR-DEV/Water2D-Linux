/** Bounded RF-23 experiment: alternating the existing exact cell and APIC
 * projectors until both residuals are measured on the same final velocity. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { measureMpmNodalCellDivergence3d,
  projectMpmNodalDivergence3d } from '../tests/oracles/mpmNodalProjection3d';
import { projectMpmParticleDivergence3d } from '../tests/oracles/mpmParticleDivergence3d';
import { makeTankFaceConstraints3d } from '../tests/oracles/mpmTankFaceConstraint3d';
import { makeRimChannelConstraints3d } from '../tests/oracles/mpmRimChannelConstraint3d';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dx = 0.1;
const origin = [0, 0, 0] as const;
const dimensions = [31, 31, 31] as const;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5], openTop: true } as const;
const initial = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
  [-0.03, 0.03].map(z => ({ position: [1.8 + x, 1.5 + y, 1.2 + z],
    velocity: [0, y < 0 ? 0.2 : -0.2, 0],
    mass: 0.064, restVolume: 0.000064 }))));
const quadraticWeights = (fraction: number) => [
  0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2,
  0.5 * (fraction - 0.5) ** 2,
];
const cases = [];
for (const mode of ['single', 'split', 'coupled'] as const) {
  const channels = mode === 'single' ? 1 : 2;
  const solver = new MpmReference({ dimension: 3, cells: [30, 30, 30],
    origin, dx, gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2],
    ...(channels === 2 ? { walls, openRimNode: true } : {}),
  }, initial);
  const grid = solver.nodeKinematicSnapshot();
  const source = solver.snapshot().particles;
  const particles = source.map(particle => ({
    position: particle.position, mass: particle.mass,
    restVolume: particle.restVolume,
    channel: channels === 1 || particle.position[1] > walls.max[1] ? 0 : 1,
  }));
  const tankFaceConstraints = channels === 2 ? makeTankFaceConstraints3d({
    nodeDimensions: dimensions, origin, dx, channels, walls,
  }) : undefined;
  const rimChannelConstraints = mode === 'coupled' ? makeRimChannelConstraints3d({
    nodeDimensions: dimensions, origin, dx, nodeMass: grid.mass, walls,
  }) : undefined;
  let velocity = grid.velocity;
  const initialMomentum = [0, 1, 2].map(axis => grid.mass.reduce((sum, mass, slot) =>
    sum + mass * velocity[3 * slot + axis], 0));
  const kinetic = (values: Float64Array) => grid.mass.reduce((sum, mass, slot) =>
    sum + 0.5 * mass * (values[3 * slot] ** 2 + values[3 * slot + 1] ** 2
      + values[3 * slot + 2] ** 2), 0);
  const initialKinetic = kinetic(velocity);
  const trace = [];
  for (let cycle = 1; cycle <= 64; cycle++) {
    const cell = projectMpmNodalDivergence3d({
      nodeDimensions: dimensions, origin, dx, channels,
      particles, nodeMass: grid.mass, nodeVelocity: velocity,
      fluidCellThreshold: 0.001, tolerance: 1e-8,
      maxIterations: 256,
      ...(channels === 2 ? { walls, tankFaceConstraints } : {}),
      rimChannelConstraints,
    });
    const particle = projectMpmParticleDivergence3d({
      nodeDimensions: dimensions, origin, dx, channels,
      particles, nodeMass: grid.mass, nodeVelocity: cell.velocity,
      lockedNormalOwner: cell.lockedNormalOwner, tankFaceConstraints,
      rimChannelConstraints, tolerance: 1e-8, maxIterations: 256,
    });
    velocity = particle.velocity;
    const finalCell = measureMpmNodalCellDivergence3d({
      nodeDimensions: dimensions, dx, channels,
      fluidMask: cell.fluidMask, velocity,
    });
    const momentum = [0, 1, 2].map(axis => grid.mass.reduce((sum, mass, slot) =>
      sum + mass * velocity[3 * slot + axis], 0));
    const momentumResidual = Math.max(...momentum.map((value, axis) =>
      Math.abs(value - initialMomentum[axis])));
    const energy = kinetic(velocity);
    assert.ok(energy <= initialKinetic + 1e-10, 'Alternating projections increased grid kinetic energy');
    assert.ok(momentumResidual < 1e-10, 'Artificial interface created an external impulse');
    trace.push({ cycle, cellAfterCell: cell.maxDivergenceError,
      apicBeforeApic: particle.maxDivergenceBefore,
      cellAfterApic: finalCell.maximum,
      apicAfterApic: particle.maxDivergenceAfter,
      cellIterations: cell.iterations, apicIterations: particle.iterations,
      kineticEnergyJoules: energy, momentumResidual });
    if (finalCell.maximum <= 1e-6 && particle.maxDivergenceAfter <= 1e-6) break;
  }
  const finalParticleVelocities = particles.map(particle => {
    const gridPosition = particle.position.map(value => value / dx);
    const base = gridPosition.map(value => Math.floor(value - 0.5));
    const weights = gridPosition.map((value, axis) => quadraticWeights(value - base[axis]));
    const sampled = [0, 0, 0];
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
      for (let ox = 0; ox < 3; ox++) {
        const slot = (((base[2] + oz) * dimensions[1] + base[1] + oy)
          * dimensions[0] + base[0] + ox) * channels + particle.channel;
        const weight = weights[0][ox] * weights[1][oy] * weights[2][oz];
        for (let axis = 0; axis < 3; axis++) sampled[axis] += weight * velocity[3 * slot + axis];
      }
    }
    return sampled;
  });
  cases.push({ mode, initialKinetic, trace, finalParticleVelocities });
}
const reference = cases[0].finalParticleVelocities;
const comparisons = cases.map(item => ({ mode: item.mode,
  maximumParticleVelocityDifferenceMPerSecond: Math.max(...item.finalParticleVelocities.map(
    (velocity, index) => Math.hypot(...velocity.map((value, axis) =>
      value - reference[index][axis])))),
}));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ task: 'RF-23 alternating cell/APIC constraints',
  dx, targetDivergencePerSecond: 1e-6, cases, comparisons }, null, 2));
console.log(JSON.stringify(cases.map(item => ({ mode: item.mode,
  initialKinetic: item.initialKinetic,
  first: item.trace[0], last: item.trace.at(-1),
}))));
console.log(JSON.stringify(comparisons));
