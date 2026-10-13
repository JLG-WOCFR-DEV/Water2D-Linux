#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { projectCutCellBody2d } from '../src/next/mpm/cutCellBodyProjection2d.ts';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-cut-cell-body-projection.mjs <output.json>');
const rho = 1000, g = 9.81, dt = 1 / 120, radius = 0.12, x0 = -0.4, y0 = -0.36;
const cases = [];
for (const dx of [0.02, 0.01]) for (const center of [[0, 0], [0.005, 0.003], [0.01, -0.004]]) {
  const width = Math.round(0.8 / dx), height = Math.round(0.64 / dx);
  const count = width * height;
  const water = (left, bottom, right, top) => rho * circleCellGeometry(
    left, bottom, right, top, center[0], center[1], radius).fluidArea;
  const cellMass = new Float64Array(count), leftMass = new Float64Array(count);
  const rightMass = new Float64Array(count), bottomMass = new Float64Array(count);
  const topMass = new Float64Array(count), cellVelocity = new Float64Array(2 * count);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, left = x0 + x * dx, bottom = y0 + y * dx;
    const right = left + dx, top = bottom + dx;
    cellMass[i] = water(left, bottom, right, top);
    leftMass[i] = water(left, bottom, (left + right) / 2, top);
    rightMass[i] = water((left + right) / 2, bottom, right, top);
    bottomMass[i] = water(left, bottom, right, (bottom + top) / 2);
    topMass[i] = water(left, (bottom + top) / 2, right, top);
  }
  const cells = { cellWidth: width, cellHeight: height, cellMass,
    leftMass, rightMass, bottomMass, topMass, cellVelocity };
  for (const ratio of [0.5, 1, 2]) {
    const bodyMass = ratio * rho * Math.PI * radius * radius;
    const result = projectCutCellBody2d({ cells, cellSize: dx, timeStep: dt,
      waterDensity: rho, gravity: g, bodyMass, bodyVelocity: [0, 0] });
    assert.ok(result.relativeResidual < 1e-7);
    assert.ok(Math.max(...result.momentumResidual.map(Math.abs)) < 1e-8);
    assert.ok(Math.max(...result.gatherMomentumResidual.map(Math.abs)) < 1e-8);
    if (ratio === 0.5) assert.ok(result.bodyVelocity[1] > 0);
    if (ratio === 2) assert.ok(result.bodyVelocity[1] < 0);
    if (ratio === 1) assert.ok(Math.abs(result.bodyVelocity[1]) < 1e-7);
    cases.push({ dx, center, ratio, waterMass: result.waterMass,
      bodyVelocity: result.bodyVelocity, pressureIterations: result.iterations,
      pressureResidual: result.relativeResidual, momentumResidual: result.momentumResidual,
      gatherResidual: result.gatherMomentumResidual,
      wallPressureImpulse: result.wallPressureImpulse,
      wallClampImpulse: result.wallClampImpulse,
      bottomGravitySupportImpulse: result.bottomGravitySupportImpulse });
  }
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-cut-cell-body-projection',
  verdict: 'bounded-fixed-geometry-cpu-reference', qualified: false,
  cases, scope: 'Exact circle cut masses, one fixed-geometry finite-volume transfer/projection/gather step, gravity and wall ledger. No advected particles or body geometry, FLIP/APIC, moving free surface, 3D or GPU backend.' }, null, 2) + '\n');
console.log(JSON.stringify({ cases: cases.length,
  maximumMomentumResidual: Math.max(...cases.flatMap(row => row.momentumResidual.map(Math.abs))),
  maximumGatherResidual: Math.max(...cases.flatMap(row => row.gatherResidual.map(Math.abs))),
  maximumNeutralDrift: Math.max(...cases.filter(row => row.ratio === 1).map(row => Math.abs(row.bodyVelocity[1]))),
  maximumPressureResidual: Math.max(...cases.map(row => row.pressureResidual)) }));
