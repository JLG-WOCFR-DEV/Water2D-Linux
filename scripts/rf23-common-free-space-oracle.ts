/** RF-23: merge channel momenta before pressure where no solid separates them. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { projectMpmNodalDivergence3d } from '../tests/oracles/mpmNodalProjection3d';
import { projectMpmJointDivergence3d } from '../tests/oracles/mpmJointDivergence3d';
import { mergeMpmFreeSpaceChannels3d } from '../tests/oracles/mpmSharedFreeSpace3d';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dx = 0.1;
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const positions = [-0.03, 0.03].flatMap(x => [-0.03, 0.03].flatMap(y =>
  [-0.03, 0.03].map(z => [1.8 + x, 1.5 + y, 1.2 + z] as const)));
const weights = (fraction: number) => [0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2, 0.5 * (fraction - 0.5) ** 2];
const sample = (velocity: Float64Array, position: readonly number[]) => {
  const grid = position.map(value => value / dx);
  const base = grid.map(value => Math.floor(value - 0.5));
  const axisWeights = grid.map((value, axis) => weights(value - base[axis]));
  const sampled = [0, 0, 0];
  for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
    for (let ox = 0; ox < 3; ox++) {
      const node = ((base[2] + oz) * dimensions[1] + base[1] + oy)
        * dimensions[0] + base[0] + ox;
      const weight = axisWeights[0][ox] * axisWeights[1][oy] * axisWeights[2][oz];
      for (let axis = 0; axis < 3; axis++)
        sampled[axis] += weight * velocity[3 * node + axis];
    }
  }
  return sampled;
};
const results = [];
for (const mode of ['translation', 'shear', 'compression'] as const) {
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
  const config = { dimension: 3 as const, cells: [30, 30, 30], origin, dx,
    gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2] as const };
  const single = new MpmReference(config, initial).nodeKinematicSnapshot();
  const dual = new MpmReference({ ...config, walls, openRimNode: true },
    initial).nodeKinematicSnapshot();
  const shared = mergeMpmFreeSpaceChannels3d({ dimensions, origin, dx,
    mass: dual.mass, velocity: dual.velocity, walls });
  let maximumMassDifferenceKg = 0, maximumMomentumDifferenceKgMPerSecond = 0;
  let dualKineticJ = 0, sharedKineticJ = 0, expectedMixingLossJ = 0;
  for (let node = 0; node < single.mass.length; node++) {
    maximumMassDifferenceKg = Math.max(maximumMassDifferenceKg,
      Math.abs(shared.mass[node] - single.mass[node]));
    for (let axis = 0; axis < 3; axis++) {
      maximumMomentumDifferenceKgMPerSecond = Math.max(
        maximumMomentumDifferenceKgMPerSecond,
        Math.abs(shared.mass[node] * shared.velocity[3 * node + axis]
          - single.mass[node] * single.velocity[3 * node + axis]));
      const common = shared.velocity[3 * node + axis];
      sharedKineticJ += 0.5 * shared.mass[node] * common ** 2;
      for (let channel = 0; channel < 2; channel++) {
        const channelMass = dual.mass[2 * node + channel];
        const channelVelocity = dual.velocity[6 * node + 3 * channel + axis];
        dualKineticJ += 0.5 * channelMass * channelVelocity ** 2;
        expectedMixingLossJ += 0.5 * channelMass * (channelVelocity - common) ** 2;
      }
    }
  }
  const particles = initial.map(particle => ({ position: particle.position,
    channel: 0, mass: particle.mass, restVolume: particle.restVolume }));
  const projected = [single, shared].map(grid => {
    const mask = projectMpmNodalDivergence3d({ nodeDimensions: dimensions,
      origin, dx, channels: 1, particles,
      nodeMass: grid.mass, nodeVelocity: grid.velocity,
      fluidCellThreshold: 0.001, tolerance: 1e-8, maxIterations: 256 });
    const joint = projectMpmJointDivergence3d({ nodeDimensions: dimensions,
      origin, dx, channels: 1, particles,
      nodeMass: grid.mass, nodeVelocity: grid.velocity,
      fluidMask: mask.fluidMask, lockedNormalOwner: mask.lockedNormalOwner });
    return { mask: mask.fluidMask, joint };
  });
  let differingCells = 0, maximumFinalGridVelocityDifferenceMPerSecond = 0;
  for (let cell = 0; cell < projected[0].mask.length; cell++) {
    if (projected[0].mask[cell] !== projected[1].mask[cell]) differingCells++;
  }
  for (let component = 0; component < projected[0].joint.velocity.length; component++) {
    maximumFinalGridVelocityDifferenceMPerSecond = Math.max(
      maximumFinalGridVelocityDifferenceMPerSecond,
      Math.abs(projected[0].joint.velocity[component]
        - projected[1].joint.velocity[component]));
  }
  const maximumG2pDifferenceMPerSecond = Math.max(...positions.map(position => {
    const reference = sample(projected[0].joint.velocity, position);
    const merged = sample(projected[1].joint.velocity, position);
    return Math.hypot(...reference.map((value, axis) => value - merged[axis]));
  }));
  assert.ok(maximumMassDifferenceKg < 1e-12
    && maximumMomentumDifferenceKgMPerSecond < 1e-12
    && differingCells === 0
    && maximumFinalGridVelocityDifferenceMPerSecond < 1e-10
    && maximumG2pDifferenceMPerSecond < 1e-10
    && Math.abs(dualKineticJ - sharedKineticJ - expectedMixingLossJ) < 1e-12,
  'Free-space shared field differs from the one-channel reference');
  results.push({ mode, minimumSolidClearanceM: shared.minimumSolidClearance,
    maximumMassDifferenceKg, maximumMomentumDifferenceKgMPerSecond,
    differingCells, maximumFinalGridVelocityDifferenceMPerSecond,
    maximumG2pDifferenceMPerSecond,
    mixingEnergyLossJ: dualKineticJ - sharedKineticJ,
    mixingEnergyIdentityErrorJ: dualKineticJ - sharedKineticJ - expectedMixingLossJ,
    cellResidualPerSecond: projected[1].joint.residualByKind.cell,
    apicResidualPerSecond: projected[1].joint.residualByKind.apic });
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ task: 'RF-23 common free-space P2G field',
  dx, results }, null, 2));
console.log(JSON.stringify(results));
