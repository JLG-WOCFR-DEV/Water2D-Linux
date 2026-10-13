#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { sweptVolumeFluxRemap } from './rf24-swept-volume-flux.mjs';
import { sweptVolumeFluxRemap2d } from '../src/next/mpm/sweptVolumeFlux2d.ts';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-swept-flux-product-parity.mjs <output.json>');
const origin = [-0.4, -0.36], radius = 0.12;
const cases = [
  { dx: 0.02, axis: 'x', oldCenter: [0, 0], newCenter: [0.004, -0.002] },
  { dx: 0.02, axis: 'y', oldCenter: [0, 0], newCenter: [0.004, -0.002] },
  { dx: 0.01, axis: 'x', oldCenter: [0, 0], newCenter: [0.0005, 0.0003] },
  { dx: 0.01, axis: 'y', oldCenter: [0, 0], newCenter: [0.0005, 0.0003] },
  { dx: 0.01, axis: 'y',
    oldCenter: [0.00464002092544574, -0.046396399825000656],
    newCenter: [0.004746511659182502, -0.04864179695794766] },
];
const rows = [];
for (const scenario of cases) {
  const { dx, axis, oldCenter, newCenter } = scenario;
  const nx = Math.round(0.8 / dx), height = Math.round(0.64 / dx);
  const width = axis === 'x' ? nx - 1 : nx, count = width * height;
  const oldArea = new Float64Array(count), newArea = new Float64Array(count);
  const oldVelocity = new Float64Array(count);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const cx = origin[0] + (x + (axis === 'x' ? 1 : 0.5)) * dx;
    const cy = origin[1] + (y + (axis === 'x' ? 0.5 : 1)) * dx;
    const left = cx - dx / 2, bottom = cy - dx / 2;
    const right = cx + dx / 2, top = cy + (axis === 'y' && y === height - 1 ? 0 : dx / 2);
    oldArea[i] = circleCellGeometry(left, bottom, right, top,
      oldCenter[0], oldCenter[1], radius).fluidArea;
    newArea[i] = circleCellGeometry(left, bottom, right, top,
      newCenter[0], newCenter[1], radius).fluidArea;
    oldVelocity[i] = 0.03 + 0.01 * Math.sin(i * 0.172);
  }
  const input = { oldArea, newArea, oldVelocity, width, height, origin, dx,
    dt: 1 / 240, radius, oldCenter, newCenter, axis };
  const reference = sweptVolumeFluxRemap(input);
  const product = sweptVolumeFluxRemap2d(input);
  assert.deepStrictEqual(product, reference);
  rows.push({ dx, axis, oldCenter, newCenter, faces: count,
    iterations: product.iterations, ignoredDustArea: product.ignoredDustArea,
    maximumVolumeResidual: product.maximumVolumeResidual,
    momentumResidual: product.momentumResidual });
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-swept-flux-product-parity',
  verdict: 'bit-exact-cpu-parity', qualified: false, cases: rows }, null, 2) + '\n');
console.log(JSON.stringify({ cases: rows.length,
  maximumVolumeResidual: Math.max(...rows.map(row => row.maximumVolumeResidual)),
  maximumMomentumResidual: Math.max(...rows.map(row => Math.abs(row.momentumResidual))) }));
