#!/usr/bin/env node
// Independent f64 summation of f32 nodal energies from an accepted Metal route.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--input' || !args[1].startsWith('output/')) {
  throw Error('Usage: rf23-projection-energy-audit.mjs --input output/path.json');
}
const document = JSON.parse(await readFile(args[1], 'utf8'));
const trace = document.result?.energyStepTrace;
assert.ok(Array.isArray(trace) && trace.length > 0);
assert.equal(trace.length, document.result.route.acceptedSteps);
assert.deepEqual(document.result.gpuErrors, []);
assert.deepEqual(document.result.scopeErrors, []);

let maximumWallGainJ = 0, maximumProjectionGainJ = 0;
let maximumIdentityErrorJ = 0, totalWallRemovalJ = 0, totalProjectionRemovalJ = 0;
let peakWallRemovalJ = 0, peakProjectionRemovalJ = 0;
for (const [index, step] of trace.entries()) {
  assert.equal(step.step, index + 1);
  const { beforeWallJ, afterWallJ, afterProjectionJ,
    predictedProjectionRemovalJ, activeWallRemovalJ = 0 } = step;
  assert.ok([beforeWallJ, afterWallJ, afterProjectionJ,
    predictedProjectionRemovalJ, activeWallRemovalJ]
    .every(Number.isFinite), `Nonfinite nodal energy at step ${step.step}`);
  const toleranceJ = 8 * 2 ** -24 * Math.max(1, beforeWallJ, afterWallJ, afterProjectionJ);
  const wallRemovalJ = beforeWallJ - afterWallJ;
  const projectionRemovalJ = afterWallJ - afterProjectionJ;
  const identityErrorJ = projectionRemovalJ - predictedProjectionRemovalJ
    - activeWallRemovalJ;
  assert.ok(wallRemovalJ >= -toleranceJ,
    `Static wall injected energy at step ${step.step}: ${wallRemovalJ} J`);
  assert.ok(projectionRemovalJ >= -toleranceJ,
    `APIC projection injected energy at step ${step.step}: ${projectionRemovalJ} J`);
  assert.ok(activeWallRemovalJ >= -toleranceJ,
    `Active wall removal is negative at step ${step.step}`);
  assert.ok(predictedProjectionRemovalJ >= -toleranceJ,
    `Variational removal is negative at step ${step.step}`);
  assert.ok(Math.abs(identityErrorJ) <= toleranceJ,
    `Projection energy identity failed at step ${step.step}: ${identityErrorJ} J`);
  maximumWallGainJ = Math.max(maximumWallGainJ, -wallRemovalJ);
  maximumProjectionGainJ = Math.max(maximumProjectionGainJ, -projectionRemovalJ);
  maximumIdentityErrorJ = Math.max(maximumIdentityErrorJ, Math.abs(identityErrorJ));
  totalWallRemovalJ += wallRemovalJ;
  totalProjectionRemovalJ += projectionRemovalJ;
  peakWallRemovalJ = Math.max(peakWallRemovalJ, wallRemovalJ);
  peakProjectionRemovalJ = Math.max(peakProjectionRemovalJ, projectionRemovalJ);
}
console.log(JSON.stringify({ particleGrid: document.particleGrid, steps: trace.length,
  maximumWallGainJ, maximumProjectionGainJ, maximumIdentityErrorJ,
  totalWallRemovalJ, totalProjectionRemovalJ,
  peakWallRemovalJ, peakProjectionRemovalJ }));
