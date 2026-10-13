/** RF-23: partial common/split P2G topology adjacent to an open tank rim. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { aliasMpmHybridNodes3d, gatherMpmHybridPic3d } from '../tests/oracles/mpmHybridNodeAlias3d';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const positions = [1.55, 1.61].flatMap(x => [1.47, 1.53].flatMap(y =>
  [1.17, 1.23].map(z => [x, y, z] as const)));
const initial = positions.map(position => ({ position: [...position],
  velocity: [0, position[1] < walls.max[1] ? 0.2 : -0.2, 0],
  affine: Array<number>(9).fill(0), mass: 0.064, restVolume: 0.000064 }));
const config = { dimension: 3 as const, cells: [30, 30, 30], origin, dx,
  gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2] as const };
const single = new MpmReference(config, initial).nodeKinematicSnapshot();
const dual = new MpmReference({ ...config, walls, openRimNode: true },
  initial).nodeKinematicSnapshot();
const hybrid = aliasMpmHybridNodes3d({ dimensions, origin, dx,
  mass: dual.mass, velocity: dual.velocity, walls, particles: initial });
let maximumNodeMassDifferenceKg = 0, maximumNodeMomentumDifferenceKgMPerSecond = 0;
let dualKineticJ = 0, hybridKineticJ = 0, expectedMixingLossJ = 0;
for (let node = 0; node < single.mass.length; node++) {
  const beforeMass = dual.mass[2 * node] + dual.mass[2 * node + 1];
  const afterMass = hybrid.mass[2 * node] + hybrid.mass[2 * node + 1];
  maximumNodeMassDifferenceKg = Math.max(maximumNodeMassDifferenceKg,
    Math.abs(beforeMass - afterMass));
  for (let axis = 0; axis < 3; axis++) {
    let beforeMomentum = 0, afterMomentum = 0;
    for (let channel = 0; channel < 2; channel++) {
      const slot = 2 * node + channel;
      const beforeVelocity = dual.velocity[3 * slot + axis];
      const afterVelocity = hybrid.velocity[3 * slot + axis];
      beforeMomentum += dual.mass[slot] * beforeVelocity;
      afterMomentum += hybrid.mass[slot] * afterVelocity;
      dualKineticJ += 0.5 * dual.mass[slot] * beforeVelocity ** 2;
      hybridKineticJ += 0.5 * hybrid.mass[slot] * afterVelocity ** 2;
      const common = hybrid.shared[node] ? hybrid.velocity[6 * node + axis]
        : beforeVelocity;
      expectedMixingLossJ += 0.5 * dual.mass[slot] * (beforeVelocity - common) ** 2;
    }
    maximumNodeMomentumDifferenceKgMPerSecond = Math.max(
      maximumNodeMomentumDifferenceKgMPerSecond,
      Math.abs(beforeMomentum - afterMomentum));
  }
}
const singleAsDual = new Float64Array(6 * single.mass.length);
for (let node = 0; node < single.mass.length; node++) {
  for (let axis = 0; axis < 3; axis++)
    singleAsDual[6 * node + axis] = single.velocity[3 * node + axis];
}
const allShared = new Uint8Array(single.mass.length).fill(1);
const allSplit = new Uint8Array(single.mass.length);
const differences = positions.map(position => {
  const channel = position[1] > walls.max[1] ? 0 : 1;
  const gather = (shared: Uint8Array, velocity: Float64Array,
    particleChannel: 0 | 1) => gatherMpmHybridPic3d({ dimensions,
      origin, dx, position, channel: particleChannel, shared, velocity });
  const reference = gather(allShared, singleAsDual, 0);
  const separated = gather(allSplit, dual.velocity, channel);
  const partial = gather(hybrid.shared, hybrid.velocity, channel);
  return { channel, position,
    separatedFromSingleMPerSecond: Math.hypot(...separated.map((value, axis) =>
      value - reference[axis])),
    partialFromSingleMPerSecond: Math.hypot(...partial.map((value, axis) =>
      value - reference[axis])),
    separated, partial, reference };
});
const barrierParticles = [{ position: [1.5, 1.4, 1.2], velocity: [0, 0, 0],
  mass: 0.064, restVolume: 0.000064 },
{ position: [1.56, 1.4, 1.2], velocity: [1, 0, 0],
  mass: 0.064, restVolume: 0.000064 }];
const barrierGrid = new MpmReference({ ...config, walls, openRimNode: true },
  barrierParticles).nodeKinematicSnapshot();
const barrierHybrid = aliasMpmHybridNodes3d({ dimensions, origin, dx,
  mass: barrierGrid.mass, velocity: barrierGrid.velocity, walls,
  particles: barrierParticles });
const barrierInsideGather = gatherMpmHybridPic3d({ dimensions, origin, dx,
  position: barrierParticles[0].position, channel: 0,
  shared: barrierHybrid.shared, velocity: barrierHybrid.velocity });
const unequalParticles = positions.map((position, index) => ({
  position: [...position], mass: 0.032 + 0.008 * index,
  restVolume: (0.032 + 0.008 * index) / 1000,
  velocity: [0.05 + 0.01 * index,
    position[1] < walls.max[1] ? 0.12 : -0.18, 0.02 * (index % 3)],
}));
const unequalGrid = new MpmReference({ ...config, walls, openRimNode: true },
  unequalParticles).nodeKinematicSnapshot();
const unequalHybrid = aliasMpmHybridNodes3d({ dimensions, origin, dx,
  mass: unequalGrid.mass, velocity: unequalGrid.velocity, walls,
  particles: unequalParticles });
const unequalPicMomentumBefore = [0, 0, 0];
const unequalPicMomentumAfter = [0, 0, 0];
let unequalKineticBeforeJ = 0, unequalKineticAfterJ = 0;
for (const particle of unequalParticles) {
  const channel = particle.position[1] > walls.max[1] ? 0 : 1;
  const gathered = gatherMpmHybridPic3d({ dimensions, origin, dx,
    position: particle.position, channel,
    shared: unequalHybrid.shared, velocity: unequalHybrid.velocity });
  for (let axis = 0; axis < 3; axis++) {
    unequalPicMomentumBefore[axis] += particle.mass * particle.velocity[axis];
    unequalPicMomentumAfter[axis] += particle.mass * gathered[axis];
    unequalKineticBeforeJ += 0.5 * particle.mass * particle.velocity[axis] ** 2;
    unequalKineticAfterJ += 0.5 * particle.mass * gathered[axis] ** 2;
  }
}
const unequalPicMomentumResidualKgMPerSecond = Math.max(...unequalPicMomentumAfter.map(
  (value, axis) => Math.abs(value - unequalPicMomentumBefore[axis])));
const result = { task: 'RF-23 partial common/split rim transfer', dx,
  activeSharedNodes: hybrid.activeSharedNodes,
  mixedSharedNodes: hybrid.mixedSharedNodes,
  activeSplitNodes: hybrid.activeSplitNodes,
  maximumNodeMassDifferenceKg, maximumNodeMomentumDifferenceKgMPerSecond,
  mixingEnergyLossJ: dualKineticJ - hybridKineticJ,
  mixingEnergyIdentityErrorJ: dualKineticJ - hybridKineticJ - expectedMixingLossJ,
  maximumSeparatedG2pDifferenceMPerSecond: Math.max(...differences.map(
    value => value.separatedFromSingleMPerSecond)),
  maximumPartialG2pDifferenceMPerSecond: Math.max(...differences.map(
    value => value.partialFromSingleMPerSecond)),
  throughWallMixedSharedNodes: barrierHybrid.mixedSharedNodes,
  throughWallInsideGatherMPerSecond: barrierInsideGather,
  unequalPicMomentumResidualKgMPerSecond,
  unequalPicKineticChangeJ: unequalKineticAfterJ - unequalKineticBeforeJ,
  differences };
assert.ok(result.activeSharedNodes > 0 && result.mixedSharedNodes > 0
  && result.activeSplitNodes > 0
  && maximumNodeMassDifferenceKg < 1e-12
  && maximumNodeMomentumDifferenceKgMPerSecond < 1e-12
  && Math.abs(result.mixingEnergyIdentityErrorJ) < 1e-12
  && barrierHybrid.mixedSharedNodes === 0
  && Math.hypot(...barrierInsideGather) < 1e-12
  && unequalPicMomentumResidualKgMPerSecond < 1e-12
  && result.unequalPicKineticChangeJ <= 1e-12,
'Hybrid topology broke a local conservation invariant');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ...result, differences: undefined }));
