#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { advanceDiskWater2d, createDiskWaterState2d } from '../src/next/mpm/diskWaterStep2d.ts';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-disk-water-step-product.mjs <output.json> [--half-dt|--quarter-dt]');
const rho = 1000, g = 9.81, dx = 0.01, radius = 0.12;
const dt = process.argv.includes('--quarter-dt') ? 1 / 480
  : process.argv.includes('--half-dt') ? 1 / 240 : 1 / 120;
const stepsPerRun = Math.round(0.2 / dt);
const scenarios = [
  { name: 'neutral-rest', ratio: 1, initialVelocity: [0, 0] },
  { name: 'neutral-moving', ratio: 1, initialVelocity: [0.06, 0.025] },
  { name: 'light-moving', ratio: 0.5, initialVelocity: [0.04, 0] },
  { name: 'heavy-moving', ratio: 2, initialVelocity: [0.04, 0] },
];
const runs = [];
let maximumQuadraturePartitionError = 0;
for (const scenario of scenarios) {
  const config = { cellWidth: 80, cellHeight: 64, cellSize: dx,
    origin: [-0.4, -0.36], waterDensity: rho, gravity: g,
    radius, bodyMass: scenario.ratio * rho * Math.PI * radius * radius,
    timeStep: dt };
  let state = createDiskWaterState2d(config, [0, 0], scenario.initialVelocity);
  const steps = [];
  let maxWholeStepResidual = 0, maxRemapResidual = 0;
  let maxVolumeResidual = 0, maxResolvedOutgoing = 0, maxEdgeSpeed = 0;
  let maxIgnoredDustArea = 0, totalIgnoredDustArea = 0;
  let maxWaterMassChange = 0, maxPressureResidual = 0;
  for (let step = 0; step < stepsPerRun; step++) {
    const result = advanceDiskWater2d(config, state);
    const x = result.xRemap, y = result.yRemap;
    const wholeStepResidual = result.wholeStepMomentumResidual;
    const remapResidual = Math.max(...result.remapMomentumResidual.map(Math.abs));
    maxWholeStepResidual = Math.max(maxWholeStepResidual, ...wholeStepResidual.map(Math.abs));
    maxRemapResidual = Math.max(maxRemapResidual, remapResidual);
    maxVolumeResidual = Math.max(maxVolumeResidual,
      x.maximumVolumeResidual, y.maximumVolumeResidual);
    maxResolvedOutgoing = Math.max(maxResolvedOutgoing,
      x.maximumResolvedOutgoingFraction, y.maximumResolvedOutgoingFraction);
    maxEdgeSpeed = Math.max(maxEdgeSpeed, x.maximumEdgeSpeed, y.maximumEdgeSpeed);
    maxIgnoredDustArea = Math.max(maxIgnoredDustArea, x.ignoredDustArea, y.ignoredDustArea);
    totalIgnoredDustArea += x.ignoredDustArea + y.ignoredDustArea;
    maxWaterMassChange = Math.max(maxWaterMassChange, Math.abs(result.waterMassChange));
    maxPressureResidual = Math.max(maxPressureResidual, result.projection.relativeResidual);
    maximumQuadraturePartitionError = Math.max(
      maximumQuadraturePartitionError, result.maximumRawPartitionError);
    assert.ok(remapResidual < 1e-8 && maxWholeStepResidual < 1e-8);
    assert.ok(Math.abs(result.waterMassChange) < 1e-8);
    assert.ok(result.projection.relativeResidual < 1e-7);
    steps.push({ step: step + 1, center: result.state.bodyCenter,
      bodyVelocity: result.state.bodyVelocity, wholeStepResidual, remapResidual,
      pressureResidual: result.projection.relativeResidual,
      maximumVolumeResidual: Math.max(x.maximumVolumeResidual, y.maximumVolumeResidual),
      maximumResolvedOutgoingFraction: Math.max(
        x.maximumResolvedOutgoingFraction, y.maximumResolvedOutgoingFraction) });
    state = result.state;
  }
  if (scenario.name === 'neutral-rest') assert.ok(Math.abs(state.bodyVelocity[1]) < 1e-8);
  if (scenario.name === 'light-moving') assert.ok(state.bodyVelocity[1] > 0);
  if (scenario.name === 'heavy-moving') assert.ok(state.bodyVelocity[1] < 0);
  runs.push({ scenario: scenario.name, finalCenter: state.bodyCenter,
    finalVelocity: state.bodyVelocity, maxWholeStepResidual, maxRemapResidual,
    maxVolumeResidual, maxResolvedOutgoing, maxEdgeSpeed, maxPressureResidual,
    maxIgnoredDustArea, totalIgnoredDustArea, maxWaterMassChange, steps });
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-disk-water-step-product',
  verdict: 'bounded-integrated-cpu-reference', qualified: false, dx, dt, stepsPerRun, radius,
  maximumQuadraturePartitionError, runs }, null, 2) + '\n');
console.log(JSON.stringify({ runs: runs.length,
  steps: runs.reduce((n, run) => n + run.steps.length, 0),
  maximumWholeStepResidual: Math.max(...runs.map(run => run.maxWholeStepResidual)),
  maximumVolumeResidual: Math.max(...runs.map(run => run.maxVolumeResidual)),
  maximumWaterMassChange: Math.max(...runs.map(run => run.maxWaterMassChange)),
  maximumQuadraturePartitionError }));
