import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [coarsePath, finePath, outputPath] = process.argv.slice(2);
if (![coarsePath, finePath, outputPath].every(path => path?.startsWith('output/'))) {
  throw Error('Usage: node scripts/rf23-trajectory-compare.mjs output/coarse.json output/fine.json output/comparison.json');
}
const load = path => {
  const source = readFileSync(path);
  return { data: JSON.parse(source.toString('utf8')),
    sha256: createHash('sha256').update(source).digest('hex') };
};
const coarse = load(coarsePath), fine = load(finePath);
assert.equal(coarse.data.cases.length, 1);
assert.equal(fine.data.cases.length, 1);
assert.equal(coarse.data.dt, fine.data.dt);
assert.equal(coarse.data.durationSeconds, fine.data.durationSeconds);
assert.equal(coarse.data.constraintMode, fine.data.constraintMode);
assert.equal(coarse.data.tankMode, fine.data.tankMode);
assert.equal(coarse.data.tankWallBandFactor, fine.data.tankWallBandFactor);
assert.equal(coarse.data.tankBoundaryPasses, fine.data.tankBoundaryPasses);
assert.equal(coarse.data.tankBoundaryMode, fine.data.tankBoundaryMode);
assert.deepEqual(coarse.data.tank, fine.data.tank);
assert.deepEqual(coarse.data.plateau, fine.data.plateau);
const coarseCase = coarse.data.cases[0], fineCase = fine.data.cases[0];
assert.equal(coarseCase.label, fineCase.label);
assert.equal(coarseCase.failure, null);
assert.equal(fineCase.failure, null);
assert.equal(coarseCase.samples.length, fineCase.samples.length);
const tank = coarse.data.tank;
const channel = position => coarse.data.tankMode === 'no-tank' ? 0
  : tank.openTop && position[1] > tank.max[1] ? 0
  : position.every((value, axis) => value >= tank.min[axis]
    && value <= tank.max[axis]) ? 0 : 1;
const distanceSquared = (left, right) => left.reduce((sum, value, axis) =>
  sum + (value - right[axis]) ** 2, 0);
const checkpoints = coarseCase.samples.map((left, index) => {
  const right = fineCase.samples[index];
  assert.equal(left.step, right.step);
  assert.equal(left.elapsedSeconds, right.elapsedSeconds);
  assert.equal(left.particles.length, right.particles.length);
  let sumPositionSquared = 0, sumVelocitySquared = 0;
  let maxPositionDistance = 0, maxVelocityDistance = 0;
  const channelDifferences = [];
  for (let particle = 0; particle < left.particles.length; particle++) {
    const a = left.particles[particle], b = right.particles[particle];
    const positionDistance = Math.sqrt(distanceSquared(a.position, b.position));
    const velocityDistance = Math.sqrt(distanceSquared(a.velocity, b.velocity));
    sumPositionSquared += positionDistance ** 2;
    sumVelocitySquared += velocityDistance ** 2;
    maxPositionDistance = Math.max(maxPositionDistance, positionDistance);
    maxVelocityDistance = Math.max(maxVelocityDistance, velocityDistance);
    if (channel(a.position) !== channel(b.position)) channelDifferences.push({
      particle, coarseChannel: channel(a.position), fineChannel: channel(b.position),
      coarsePosition: a.position, finePosition: b.position,
      positionDistance,
    });
  }
  return { step: left.step, elapsedSeconds: left.elapsedSeconds,
    rmsPositionDistance: Math.sqrt(sumPositionSquared / left.particles.length),
    maxPositionDistance,
    rmsVelocityDistance: Math.sqrt(sumVelocitySquared / left.particles.length),
    maxVelocityDistance, channelDifferences,
    coarseTankMass: left.tankMass, fineTankMass: right.tankMass,
    coarseTankImpulseY: left.tankWallImpulseYSoFar,
    fineTankImpulseY: right.tankWallImpulseYSoFar,
    coarseExteriorImpulseY: left.exteriorBoxImpulseYSoFar,
    fineExteriorImpulseY: right.exteriorBoxImpulseYSoFar,
  };
});
const report = { task: 'RF-20/23 fixed-particle spatial trajectory comparison',
  coarse: { path: coarsePath, sha256: coarse.sha256, dx: coarse.data.dx,
    cells: coarse.data.cells },
  fine: { path: finePath, sha256: fine.sha256, dx: fine.data.dx,
    cells: fine.data.cells },
  dt: coarse.data.dt, durationSeconds: coarse.data.durationSeconds,
  tankBoundaryPasses: coarse.data.tankBoundaryPasses,
  tankBoundaryMode: coarse.data.tankBoundaryMode,
  coarseRimMode: coarse.data.rimMode ?? 'split',
  fineRimMode: fine.data.rimMode ?? 'split',
  particles: coarseCase.particleCount, checkpoints };
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(checkpoints.map(({ step, rmsPositionDistance,
  maxPositionDistance, channelDifferences }) => ({ step, rmsPositionDistance,
  maxPositionDistance, channelDifferences: channelDifferences.length }))));
