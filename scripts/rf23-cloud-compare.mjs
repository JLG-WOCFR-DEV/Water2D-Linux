import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const [coarsePath, finePath, outputPath] = process.argv.slice(2);
if (![coarsePath, finePath, outputPath].every(path => path?.startsWith('output/'))) {
  throw Error('Usage: node scripts/rf23-cloud-compare.mjs output/coarse.json output/fine.json output/comparison.json');
}
const load = path => {
  const source = readFileSync(path);
  return { data: JSON.parse(source.toString('utf8')),
    sha256: createHash('sha256').update(source).digest('hex') };
};
const coarse = load(coarsePath), fine = load(finePath);
for (const key of ['dt', 'durationSeconds', 'constraintMode', 'tankMode',
  'tankBoundaryMode', 'tankBoundaryPasses', 'tankMaxX', 'rimMode', 'fluidCellThreshold']) {
  assert.equal(coarse.data[key], fine.data[key], `Mismatched ${key}`);
}
assert.deepEqual(coarse.data.tank, fine.data.tank);
assert.deepEqual(coarse.data.plateau, fine.data.plateau);
assert.equal(coarse.data.cases.length, 1);
assert.equal(fine.data.cases.length, 1);
const a = coarse.data.cases[0], b = fine.data.cases[0];
assert.equal(a.failure, null);
assert.equal(b.failure, null);
assert.ok(coarse.data.scenario.startsWith('refined'));
assert.ok(fine.data.scenario.startsWith('refined'));
assert.ok(a.particleCount < b.particleCount);
assert.ok(Math.abs(a.initialMassKg - b.initialMassKg) < 1e-12);
assert.ok(Math.abs(a.initialMassKg - 0.512) < 1e-12);
assert.equal(a.samples.length, b.samples.length);
const directions = [[1, 0, 0], [0, 1, 0], [0, 0, 1],
  [1, 1, 0], [1, -1, 0], [1, 0, 1], [0, 1, 1],
  [1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, 1]]
  .map(vector => vector.map(value => value / Math.hypot(...vector)));
const gcd = (left, right) => right ? gcd(right, left % right) : left;
const lcm = a.particleCount * b.particleCount / gcd(a.particleCount, b.particleCount);
const projection = (particle, direction) => particle.position.reduce((sum, value, axis) =>
  sum + value * direction[axis], 0);
const slicedDistance = (left, right, direction) => {
  const x = left.map(particle => projection(particle, direction)).sort((u, v) => u - v);
  const y = right.map(particle => projection(particle, direction)).sort((u, v) => u - v);
  let sum = 0;
  for (let index = 0; index < lcm; index++) {
    sum += Math.abs(x[Math.floor(index * x.length / lcm)]
      - y[Math.floor(index * y.length / lcm)]);
  }
  return sum / lcm;
};
const center = particles => [0, 1, 2].map(axis =>
  particles.reduce((sum, particle) => sum + particle.position[axis], 0) / particles.length);
const norm = vector => Math.hypot(...vector);
const checkpoints = a.samples.map((left, index) => {
  const right = b.samples[index];
  assert.equal(left.step, right.step);
  assert.equal(left.elapsedSeconds, right.elapsedSeconds);
  assert.equal(left.particles.length, a.particleCount);
  assert.equal(right.particles.length, b.particleCount);
  const firstMoment = center(left.particles), secondMoment = center(right.particles);
  const distances = directions.map(direction => slicedDistance(left.particles,
    right.particles, direction));
  return { step: left.step, elapsedSeconds: left.elapsedSeconds,
    slicedW1MeanMetres: distances.reduce((sum, value) => sum + value, 0) / distances.length,
    slicedW1MaxMetres: Math.max(...distances),
    centerDistanceMetres: norm(firstMoment.map((value, axis) => value - secondMoment[axis])),
    coarseCenterMetres: firstMoment, fineCenterMetres: secondMoment,
    coarseTankMass: left.tankMass, fineTankMass: right.tankMass,
    coarseBelowRimOutsideKg: left.tankMass
      ? left.tankMass.outside - left.tankMass.aboveRim : null,
    fineBelowRimOutsideKg: right.tankMass
      ? right.tankMass.outside - right.tankMass.aboveRim : null,
    coarseCurrentToRestRatio: left.currentToRestRatio,
    fineCurrentToRestRatio: right.currentToRestRatio,
  };
});
const report = { task: 'RF-20/23 fixed-mass spatial cloud comparison',
  coarse: { path: coarsePath, sha256: coarse.sha256, dx: coarse.data.dx,
    cells: coarse.data.cells, particleCount: a.particleCount },
  fine: { path: finePath, sha256: fine.sha256, dx: fine.data.dx,
    cells: fine.data.cells, particleCount: b.particleCount },
  dt: coarse.data.dt, durationSeconds: coarse.data.durationSeconds,
  massKg: a.initialMassKg, directions, quantileSamples: lcm, checkpoints };
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(checkpoints.map(({ step, slicedW1MeanMetres,
  centerDistanceMetres, coarseBelowRimOutsideKg, fineBelowRimOutsideKg }) => ({ step,
  slicedW1MeanMetres, centerDistanceMetres,
  coarseBelowRimOutsideKg, fineBelowRimOutsideKg }))));
