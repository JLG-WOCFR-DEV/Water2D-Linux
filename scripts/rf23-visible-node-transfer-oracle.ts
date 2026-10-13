/** RF-23: compare physical free paths and blocked face shortcuts at the rim. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { g2pVisibleNodePic3d, p2gVisibleNode3d } from '../tests/oracles/mpmVisibleNodeTransfer3d';
import { openTankSupportTopology3d } from '../tests/oracles/mpmOpenTankSupportTopology3d';
import { openTankPressureVelocity3d } from '../tests/oracles/mpmOpenTankFaceOperator3d';
import { traceTankWallSegment3d } from '../tests/oracles/mpmTankSweep3d';
import type { ThreeRegionParticle3d } from '../tests/oracles/mpmThreeRegionTransfer3d';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const make = (position: readonly [number, number, number],
  speed: number): ThreeRegionParticle3d => ({ position,
  velocity: [speed, 0, 0], mass: 0.064 });

const cases = [
  { name: 'free vertical link over rim', particles: [
    make([1.5, 1.49, 1.2], 0), make([1.5, 1.51, 1.2], 1)] },
  { name: 'separated side-face support below rim', particles: [
    make([1.5, 1.2, 1.2], 0), make([1.56, 1.215, 1.2], 1)] },
  { name: 'geometric exterior route around bottom corner', particles: [
    make([1.56, 0.84, 1.2], 0), make([1.49, 0.78, 1.2], 1)] },
  { name: 'same route with vanishing-mass tracer', particles: [
    make([1.56, 0.84, 1.2], 0),
    { ...make([1.56, 0.78, 1.2], 0), mass: 1e-12 },
    make([1.49, 0.78, 1.2], 1)] },
  { name: 'geometric route around open rim', particles: [
    make([1.5, 1.49, 1.2], 0), make([1.56, 1.505, 1.2], 1)] },
  { name: 'single channel on fully clear support', particles: [
    make([1.8, 1.49, 1.2], 0), make([1.8, 1.51, 1.2], 1)] },
] as const;
const rows = cases.map(testCase => {
  const particles = testCase.particles;
  const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls, particles });
  const fragment = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'fragment' });
  const feathered = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'feathered' });
  const cover = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  const pic = particles.map((_, index) => g2pVisibleNodePic3d(transfer, index));
  const fragmentPic = particles.map((_, index) =>
    g2pVisibleNodePic3d(fragment, index));
  const initialMomentum = particles.reduce((sum, particle) =>
    sum + particle.mass * particle.velocity[0], 0);
  const finalMomentum = particles.reduce((sum, particle, index) =>
    sum + particle.mass * pic[index][0], 0);
  return { name: testCase.name,
    activeNodes: transfer.activeNodes, splitNodes: transfer.splitNodes,
    mixedVisibleNodes: transfer.mixedVisibleNodes,
    indirectlyConnectedNodes: transfer.indirectlyConnectedNodes,
    maximumSlotsPerNode: transfer.maximumSlotsPerNode,
    directSolidCrossings: traceTankWallSegment3d(particles[0].position,
      particles[particles.length - 1].position, walls).length,
    firstParticlePicMPerSecond: pic[0][0],
    lastParticlePicMPerSecond: pic.at(-1)![0],
    firstParticleFragmentPicMPerSecond: fragmentPic[0][0],
    firstParticleFeatheredPicMPerSecond:
      g2pVisibleNodePic3d(feathered, 0)[0],
    firstParticleCoverPicMPerSecond: g2pVisibleNodePic3d(cover, 0)[0],
    coverMassResidualKg: cover.massResidual,
    coverMomentumResidualKgMPerSecond: cover.momentumResidual,
    fragmentSplitNodes: fragment.splitNodes,
    massResidualKg: transfer.massResidual,
    nodalMomentumResidualKgMPerSecond: transfer.momentumResidual,
    picMomentumResidualKgMPerSecond: finalMomentum - initialMomentum,
    maximumPartitionError: transfer.maximumPartitionError,
    maximumFirstMomentErrorMetres: transfer.maximumFirstMomentErrorMetres };
});
const tinyAperture = (epsilon: number) => {
  const shiftedOrigin = [0, 0.05 + epsilon, 0] as const;
  const particles = [make([1.5, 1.39, 1.2], 0),
    make([1.56, 1.39, 1.2], 1)];
  const transfer = p2gVisibleNode3d({ dimensions, origin: shiftedOrigin,
    dx, walls, particles });
  const fragment = p2gVisibleNode3d({ dimensions, origin: shiftedOrigin,
    dx, walls, particles, partition: 'fragment' });
  const feathered = p2gVisibleNode3d({ dimensions, origin: shiftedOrigin,
    dx, walls, particles, partition: 'feathered' });
  const cover = p2gVisibleNode3d({ dimensions, origin: shiftedOrigin,
    dx, walls, particles, partition: 'convex-cover' });
  const topology = openTankSupportTopology3d([1.5, 1.35 + epsilon,
    1.2], dx, walls);
  const openRimAreaSquareMetres = topology.faces.filter(face =>
    face.axis === 0 && face.plane === walls.max[0] && face.open)
    .reduce((sum, face) => sum + face.areaSquareMetres, 0);
  const pressure = Float64Array.from(topology.cellVolumeCubicMetres,
    (_, cell) => cell % topology.intervalDimensions[0] === 0 ? 1 : 0);
  const pressureVelocity = openTankPressureVelocity3d(topology, pressure,
    1 / 120, 1000);
  const pressureFluxCubicMetresPerSecond = topology.faces.reduce(
    (sum, face, index) => sum + (face.axis === 0
      && face.plane === walls.max[0]
      ? face.areaSquareMetres * pressureVelocity[index] : 0), 0);
  return { epsilonMetres: epsilon, openRimAreaSquareMetres,
    pressureFluxCubicMetresPerSecond,
    firstParticlePicMPerSecond: g2pVisibleNodePic3d(transfer, 0)[0],
    firstParticleFragmentPicMPerSecond: g2pVisibleNodePic3d(fragment, 0)[0],
    firstParticleFeatheredPicMPerSecond:
      g2pVisibleNodePic3d(feathered, 0)[0],
    firstParticleCoverPicMPerSecond: g2pVisibleNodePic3d(cover, 0)[0],
    splitNodes: transfer.splitNodes };
};
const apertureLimit = [tinyAperture(0), tinyAperture(1e-6),
  tinyAperture(1e-5)];
const freeRimCrossing = [1.5 - 1e-6, 1.5 + 1e-6].map(height => {
  const particles = [make([1.55, height, 1.2], 0),
    make([1.55, 1.51, 1.2], 1)];
  const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'fragment' });
  const feathered = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'feathered' });
  const cover = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  return { firstParticleHeightMetres: height,
    firstParticleFragmentPicMPerSecond:
      g2pVisibleNodePic3d(transfer, 0)[0],
    firstParticleFeatheredPicMPerSecond:
      g2pVisibleNodePic3d(feathered, 0)[0],
    firstParticleCoverPicMPerSecond:
      g2pVisibleNodePic3d(cover, 0)[0],
    splitNodes: transfer.splitNodes };
});
const freeSideCrossing = [walls.max[0] - 1e-6,
  walls.max[0] + 1e-6].map(horizontal => {
  const particles = [make([horizontal, 1.55, 1.2], 0),
    make([1.54, 1.55, 1.2], 1)];
  const fragment = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'fragment' });
  const feathered = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'feathered' });
  const cover = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  return { firstParticleXMetres: horizontal,
    firstParticleFragmentPicMPerSecond:
      g2pVisibleNodePic3d(fragment, 0)[0],
    firstParticleFeatheredPicMPerSecond:
      g2pVisibleNodePic3d(feathered, 0)[0],
    firstParticleCoverPicMPerSecond:
      g2pVisibleNodePic3d(cover, 0)[0] };
});
const nearLipSideCrossing = [walls.max[0] - 1e-6,
  walls.max[0] + 1e-6].map(horizontal => {
  const particles = [make([horizontal, 1.51, 1.2], 0),
    make([1.54, 1.51, 1.2], 1)];
  const feathered = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'feathered' });
  const cover = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  return { firstParticleXMetres: horizontal,
    firstParticleFeatheredPicMPerSecond:
      g2pVisibleNodePic3d(feathered, 0)[0],
    firstParticleCoverPicMPerSecond:
      g2pVisibleNodePic3d(cover, 0)[0] };
});
const shrinkingLip = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6].map(epsilon => {
  const pic = (sign: number) => {
    const particles = [make([walls.max[0] + sign * epsilon,
      walls.max[1] + epsilon, 1.2], 0),
    make([1.54, walls.max[1] + epsilon, 1.2], 1)];
    const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
      particles, partition: 'convex-cover' });
    return g2pVisibleNodePic3d(transfer, 0)[0];
  };
  const before = pic(-1), after = pic(1);
  return { epsilonMetres: epsilon,
    firstParticleBeforePicMPerSecond: before,
    firstParticleAfterPicMPerSecond: after,
    differenceMPerSecond: after - before };
});
let thinTankError: string | null = null;
let thinTankCoverMassResidualKg: number | null = null;
try {
  p2gVisibleNode3d({ dimensions, origin, dx,
    walls: { ...walls, max: [0.53, 1.5, 1.5] },
    particles: [make([0.515, 1.55, 1.2], 0)],
    partition: 'feathered' });
} catch (error) {
  thinTankError = error instanceof Error ? error.message : String(error);
}
thinTankCoverMassResidualKg = p2gVisibleNode3d({ dimensions, origin, dx,
  walls: { ...walls, max: [0.53, 1.5, 1.5] },
  particles: [make([0.515, 1.55, 1.2], 0)],
  partition: 'convex-cover' }).massResidual;
assert.ok(rows[0].directSolidCrossings === 0
  && rows[0].firstParticlePicMPerSecond > 0.4
  && rows[1].directSolidCrossings === 1
  && Math.abs(rows[1].firstParticlePicMPerSecond) < 1e-12
  && rows[2].directSolidCrossings === 2
  && rows[2].firstParticlePicMPerSecond > 0.1
  && rows[3].directSolidCrossings === 2
  && rows[3].indirectlyConnectedNodes > 0
  && Math.abs(rows[3].firstParticlePicMPerSecond
    - rows[2].firstParticlePicMPerSecond) < 1e-9
  && rows[4].directSolidCrossings === 1
  && rows[4].indirectlyConnectedNodes > 0
  && rows[5].directSolidCrossings === 0
  && rows[5].fragmentSplitNodes === 0
  && rows[5].firstParticleFragmentPicMPerSecond > 0.4
  && rows[0].firstParticleFeatheredPicMPerSecond > 0.1
  && Math.abs(rows[1].firstParticleFeatheredPicMPerSecond) < 1e-12
  && rows[5].firstParticleFeatheredPicMPerSecond > 0.4
  && Math.abs(rows[1].firstParticleCoverPicMPerSecond) < 1e-12
  && Math.abs(rows[5].firstParticleCoverPicMPerSecond
    - rows[5].firstParticlePicMPerSecond) < 1e-12
  && Math.abs(nearLipSideCrossing[1].firstParticleCoverPicMPerSecond
    - nearLipSideCrossing[0].firstParticleCoverPicMPerSecond) < 1e-3
  && thinTankError === 'Overlapping free-face transition bands'
  && Math.abs(thinTankCoverMassResidualKg) < 1e-12
  && apertureLimit[0].openRimAreaSquareMetres === 0
  && apertureLimit[1].openRimAreaSquareMetres > 0
  && apertureLimit[0].pressureFluxCubicMetresPerSecond === 0
  && Math.abs(apertureLimit[2].pressureFluxCubicMetresPerSecond
    / apertureLimit[1].pressureFluxCubicMetresPerSecond - 10) < 1e-2
  && apertureLimit[1].firstParticlePicMPerSecond
    - apertureLimit[0].firstParticlePicMPerSecond > 0.1
  && apertureLimit.every(row =>
    Math.abs(row.firstParticleFragmentPicMPerSecond) < 1e-12)
  && Math.abs(freeRimCrossing[1].firstParticleFeatheredPicMPerSecond
    - freeRimCrossing[0].firstParticleFeatheredPicMPerSecond) < 1e-3
  && rows.slice(0, 5).every(row =>
    Math.abs(row.firstParticleFragmentPicMPerSecond) < 1e-12)
  && rows.every(row => Math.abs(row.massResidualKg) < 1e-12
    && Math.max(...row.nodalMomentumResidualKgMPerSecond.map(Math.abs)) < 1e-12
    && Math.abs(row.picMomentumResidualKgMPerSecond) < 1e-12),
'Visible-node topology or conservation failed');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({ task: 'RF-23 local node visibility',
  dxMetres: dx, cases: rows, apertureLimit, freeRimCrossing,
  freeSideCrossing, nearLipSideCrossing, thinTankError,
  thinTankCoverMassResidualKg, shrinkingLip }, null, 2));
console.log(JSON.stringify({ cases: rows, apertureLimit, freeRimCrossing,
  freeSideCrossing, nearLipSideCrossing, thinTankError,
  thinTankCoverMassResidualKg, shrinkingLip }));
