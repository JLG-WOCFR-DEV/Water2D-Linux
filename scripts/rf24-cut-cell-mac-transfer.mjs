#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { scatterCutCellsToMacFaces2d, gatherMacFacesToCutCells2d } from '../src/next/mpm/cutCellMacTransfer2d.ts';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-cut-cell-mac-transfer.mjs <output.json>');
const rho = 1000, radius = 0.12, x0 = -0.4, y0 = -0.36;
const cases = [];
for (const dx of [0.02, 0.01]) for (const center of [[0, 0], [0.005, 0.003], [0.01, -0.004]]) {
  const width = Math.round(0.8 / dx), height = Math.round(0.64 / dx);
  const count = width * height;
  const cellMass = new Float64Array(count), leftMass = new Float64Array(count);
  const rightMass = new Float64Array(count), bottomMass = new Float64Array(count);
  const topMass = new Float64Array(count), cellVelocity = new Float64Array(2 * count);
  let maximumCellPartitionError = 0, maximumWholeCellError = 0;
  const water = (left, bottom, right, top) => rho * circleCellGeometry(
    left, bottom, right, top, center[0], center[1], radius).fluidArea;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, left = x0 + x * dx, bottom = y0 + y * dx;
    const right = left + dx, top = bottom + dx;
    cellMass[i] = water(left, bottom, right, top);
    leftMass[i] = water(left, bottom, (left + right) / 2, top);
    rightMass[i] = water((left + right) / 2, bottom, right, top);
    bottomMass[i] = water(left, bottom, right, (bottom + top) / 2);
    topMass[i] = water(left, (bottom + top) / 2, right, top);
    maximumCellPartitionError = Math.max(maximumCellPartitionError,
      Math.abs(leftMass[i] + rightMass[i] - bottomMass[i] - topMass[i]));
    maximumWholeCellError = Math.max(maximumWholeCellError,
      Math.abs(leftMass[i] + rightMass[i] - cellMass[i]),
      Math.abs(bottomMass[i] + topMass[i] - cellMass[i]));
    cellVelocity[2 * i] = 0.21 + 0.37 * (left + right) / 2;
    cellVelocity[2 * i + 1] = -0.12 + 0.29 * (bottom + top) / 2;
  }
  const input = { cellWidth: width, cellHeight: height, cellMass,
    leftMass, rightMass, bottomMass, topMass, cellVelocity };
  const p2g = scatterCutCellsToMacFaces2d(input);
  let maximumXFaceMassError = 0, maximumYFaceMassError = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x <= width; x++) {
    const cx = x0 + x * dx, bottom = y0 + y * dx;
    const left = Math.max(x0, cx - dx / 2), right = Math.min(x0 + width * dx, cx + dx / 2);
    const expected = water(left, bottom, right, bottom + dx);
    maximumXFaceMassError = Math.max(maximumXFaceMassError,
      Math.abs(expected - p2g.xFaceMass[y * (width + 1) + x]));
  }
  for (let y = 0; y <= height; y++) for (let x = 0; x < width; x++) {
    const cy = y0 + y * dx, left = x0 + x * dx;
    const bottom = Math.max(y0, cy - dx / 2);
    const top = Math.min(y0 + height * dx, cy + dx / 2);
    const expected = water(left, bottom, left + dx, top);
    maximumYFaceMassError = Math.max(maximumYFaceMassError,
      Math.abs(expected - p2g.yFaceMass[y * width + x]));
  }
  const g2p = gatherMacFacesToCutCells2d(input, p2g,
    p2g.xFaceVelocity, p2g.yFaceVelocity);
  let originalEnergy = 0;
  for (let i = 0; i < count; i++) originalEnergy += 0.5 * cellMass[i]
    * (cellVelocity[2 * i] ** 2 + cellVelocity[2 * i + 1] ** 2);
  const physicalMass = rho * (width * dx * height * dx - Math.PI * radius * radius);
  const boundaryXMass = Array.from({ length: height }, (_, y) =>
    p2g.xFaceMass[y * (width + 1)] + p2g.xFaceMass[y * (width + 1) + width])
    .reduce((sum, mass) => sum + mass, 0);
  const bottomYMass = p2g.yFaceMass.slice(0, width)
    .reduce((sum, mass) => sum + mass, 0);
  const massError = p2g.waterMass - physicalMass;
  assert.ok(Math.abs(boundaryXMass - rho * height * dx * dx) < 1e-9);
  assert.ok(Math.abs(bottomYMass - rho * width * dx * dx / 2) < 1e-9);
  assert.ok(Math.abs(massError) < 1e-8);
  assert.ok(maximumCellPartitionError < 1e-9 && maximumWholeCellError < 1e-9);
  assert.ok(maximumXFaceMassError < 1e-9 && maximumYFaceMassError < 1e-9);
  assert.ok(Math.max(...p2g.massResidual.map(Math.abs)) < 1e-8);
  assert.ok(Math.max(...p2g.momentumResidual.map(Math.abs)) < 1e-8);
  assert.ok(Math.max(...g2p.momentumResidual.map(Math.abs)) < 1e-8);
  assert.ok(g2p.cellKineticEnergy <= p2g.faceKineticEnergy + 1e-8);
  assert.ok(p2g.faceKineticEnergy <= originalEnergy + 1e-8);
  cases.push({ dx, center, cells: count, waterMass: p2g.waterMass, massError,
    boundaryXMass, bottomYMass,
    maximumCellPartitionError, maximumWholeCellError,
    maximumXFaceMassError, maximumYFaceMassError,
    p2gMassResidual: p2g.massResidual,
    p2gMomentumResidual: p2g.momentumResidual,
    g2pMomentumResidual: g2p.momentumResidual,
    originalEnergy, faceEnergy: p2g.faceKineticEnergy,
    gatheredEnergy: g2p.cellKineticEnergy });
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-cut-cell-mac-transfer',
  verdict: 'bounded-finite-volume-reference', qualified: false, rho, radius, cases,
  scope: 'One 2D primal-cell-to-complete-MAC-face transfer using exact half-cell fluid areas, including boundary half dual volumes. Cell carriers are finite-volume parcels, not advected MPM particles. No pressure solve, body impulse, advection, free surface, 3D or GPU.' }, null, 2) + '\n');
console.log(JSON.stringify({ cases: cases.length,
  maximumFaceMassError: Math.max(...cases.flatMap(item => [item.maximumXFaceMassError,
    item.maximumYFaceMassError])),
  maximumMomentumResidual: Math.max(...cases.flatMap(item => [
    ...item.p2gMomentumResidual.map(Math.abs), ...item.g2pMomentumResidual.map(Math.abs)])) }));
