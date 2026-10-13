#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { sweptVolumeFluxRemap2d } from '../src/next/mpm/sweptVolumeFlux2d.ts';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-swept-flux-dust.mjs <output.json>');
const dx = 0.01, dt = 1 / 240, radius = 0.12, width = 80, height = 64;
const origin = [-0.4, -0.36];
const oldCenter = [0.00464002092544574, -0.046396399825000656];
const newCenter = [0.004746511659182502, -0.04864179695794766];
const oldArea = new Float64Array(width * height);
const newArea = new Float64Array(width * height);
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const i = y * width + x, left = origin[0] + x * dx;
  const bottom = origin[1] + (y + 0.5) * dx;
  const top = origin[1] + (y === height - 1 ? height : y + 1.5) * dx;
  oldArea[i] = circleCellGeometry(left, bottom, left + dx, top,
    oldCenter[0], oldCenter[1], radius).fluidArea;
  newArea[i] = circleCellGeometry(left, bottom, left + dx, top,
    newCenter[0], newCenter[1], radius).fluidArea;
}
const result = sweptVolumeFluxRemap2d({ oldArea, newArea,
  oldVelocity: new Float64Array(width * height),
  width, height, origin, dx, dt, radius, oldCenter, newCenter, axis: 'y' });
assert.ok(result.ignoredDustArea > 0 && result.ignoredDustArea < 1e-11);
assert.ok(result.maximumVolumeResidual < 1e-9);
assert.ok(Math.abs(result.momentumResidual) < 1e-11);
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-swept-flux-dust',
  verdict: 'bounded-dust-source', qualified: false,
  dx, dt, radius, oldCenter, newCenter, axis: 'y',
  iterations: result.iterations, ignoredDustArea: result.ignoredDustArea,
  maximumVolumeResidual: result.maximumVolumeResidual,
  momentumResidual: result.momentumResidual }, null, 2) + '\n');
console.log(JSON.stringify({ iterations: result.iterations,
  ignoredDustArea: result.ignoredDustArea,
  maximumVolumeResidual: result.maximumVolumeResidual,
  momentumResidual: result.momentumResidual }));
