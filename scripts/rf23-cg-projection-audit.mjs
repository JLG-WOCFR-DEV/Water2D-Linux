#!/usr/bin/env node
// Independent audit of the bounded Gram/CG Metal projection against its unprojected control.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--projected' || args[2] !== '--control'
  || ![args[1], args[3]].every(path => path.startsWith('output/'))) {
  throw Error('Usage: --projected output/projected.json --control output/control.json');
}
const [projected, control] = await Promise.all([args[1], args[3]].map(async path =>
  JSON.parse(await readFile(path, 'utf8'))));
const grid = projected.particleGrid;
assert.ok(grid === 3 || grid === 4, 'This audit requires 27 or 64 particles');
assert.equal(control.particleGrid, grid);
const expectedCount = grid ** 3;
const run = projected.result, baseline = control.result;
assert.equal(run.control, 'detached-tank');
assert.equal(baseline.control, 'detached-tank');
assert.equal(run.route.acceptedSteps, 100);
assert.equal(baseline.route.acceptedSteps, 100);
assert.deepEqual(run.gpuErrors, []);
assert.deepEqual(run.scopeErrors, []);
assert.equal(run.volumeTrace[0].particles.length, expectedCount);
assert.equal(baseline.volumeTrace[0].particles.length, expectedCount);
assert.equal(run.energyStepTrace.length, 100);
assert.equal(run.volumeStepTrace.length, 100);
const initialVolume = run.volumeTrace[0].particles.reduce((sum, particle) =>
  sum + particle.currentVolumeM3, 0);
let maximumVolumeRelativeError = 0;
let maximumDivergencePerSecond = 0;
let maximumCgResidualPerSecond = 0;
let maximumIterations = 0;
let maximumEnergyIdentityErrorJ = 0;
for (let index = 0; index < 100; index++) {
  const volume = run.volumeStepTrace[index], energy = run.energyStepTrace[index];
  assert.equal(volume.step, index + 1);
  assert.equal(energy.step, index + 1);
  assert.ok([volume.volumeM3, energy.beforeWallJ, energy.afterWallJ,
    energy.afterProjectionJ, energy.predictedProjectionRemovalJ,
    energy.residualPerSecond, energy.initialResidualPerSecond,
    energy.iterations, energy.activeWallRemovalJ].every(Number.isFinite));
  const volumeError = Math.abs(volume.volumeM3 / initialVolume - 1);
  const divergence = Math.max(...volume.affineTracePerSecond.map(Math.abs));
  const toleranceJ = 8 * 2 ** -24 * Math.max(1, energy.afterWallJ);
  const identityError = Math.abs(energy.afterWallJ - energy.afterProjectionJ
    - energy.predictedProjectionRemovalJ - energy.activeWallRemovalJ);
  assert.ok(volumeError < 1e-6, `Volume drift at step ${index + 1}`);
  assert.ok(divergence < 1e-3, `APIC divergence at step ${index + 1}`);
  assert.ok(energy.residualPerSecond <= 1.01e-4, `CG residual at step ${index + 1}`);
  assert.ok(energy.iterations >= 0 && energy.iterations <= 128,
    `CG iteration count at step ${index + 1}`);
  assert.ok(energy.afterProjectionJ <= energy.afterWallJ + toleranceJ,
    `Projection added nodal energy at step ${index + 1}`);
  assert.ok(identityError <= toleranceJ, `Energy identity at step ${index + 1}`);
  maximumVolumeRelativeError = Math.max(maximumVolumeRelativeError, volumeError);
  maximumDivergencePerSecond = Math.max(maximumDivergencePerSecond, divergence);
  maximumCgResidualPerSecond = Math.max(maximumCgResidualPerSecond,
    energy.residualPerSecond);
  maximumIterations = Math.max(maximumIterations, energy.iterations);
  maximumEnergyIdentityErrorJ = Math.max(maximumEnergyIdentityErrorJ, identityError);
}
assert.ok(run.route.maxMomentumResidual < 3e-4,
  'Projected transfer exceeded bounded absolute momentum residual');
assert.ok(run.route.maxMomentumResidual <= baseline.route.maxMomentumResidual + 5e-5,
  'Projection increased the existing transfer momentum residual');
console.log(JSON.stringify({ particleCount: expectedCount, steps: 100,
  maximumVolumeRelativeError, maximumDivergencePerSecond,
  maximumCgResidualPerSecond, maximumIterations,
  maximumEnergyIdentityErrorJ, projectedMomentumResidual: run.route.maxMomentumResidual,
  unprojectedMomentumResidual: baseline.route.maxMomentumResidual }));
