#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-hydrostatic-balance.mjs <output.json>');
const rho = 1000, g = 9.81, dt = 1 / 120, radius = 0.12;
function measure(dx, phaseY, pressurePoint, faceMass) {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx);
  const xEdges = Array.from({ length: nx + 1 }, (_, i) => -0.4 + i * dx);
  const yEdges = Array.from({ length: ny + 1 }, (_, i) => -0.36 + i * dx);
  const cy = phaseY * dx, top = yEdges[ny];
  const cells = Array.from({ length: nx * ny }, (_, i) => {
    const x = i % nx, y = Math.floor(i / nx);
    return circleCellGeometry(xEdges[x], yEdges[y], xEdges[x + 1], yEdges[y + 1], 0, cy, radius);
  });
  const pressure = (x, y) => {
    const cell = cells[y * nx + x];
    const point = pressurePoint === 'centroid' ? cell.fluidCentroidY : (yEdges[y] + yEdges[y + 1]) / 2;
    return rho * g * (top - point);
  };
  let bodyPressureImpulse = 0, displacedArea = 0;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const cell = cells[y * nx + x];
    displacedArea += cell.blockedArea;
    if (cell.fluidArea > 1e-12) bodyPressureImpulse += pressure(x, y) * cell.bodyNormalIntegralY * dt;
  }
  let faceErrorL1 = 0, nearBodyErrorL1 = 0, faceErrorMax = 0, nearBodyFaces = 0;
  for (let y = 1; y < ny; y++) for (let x = 0; x < nx; x++) {
    const below = cells[(y - 1) * nx + x], above = cells[y * nx + x];
    const aperture = below.topOpen;
    if (aperture <= 1e-12) continue;
    const area = faceMass === 'dual' ? circleCellGeometry(xEdges[x], (yEdges[y - 1] + yEdges[y]) / 2,
      xEdges[x + 1], (yEdges[y] + yEdges[y + 1]) / 2, 0, cy, radius).fluidArea : aperture * dx;
    const pressureImpulse = (pressure(x, y - 1) - pressure(x, y)) * aperture * dt;
    const gravityImpulse = rho * area * g * dt;
    const error = pressureImpulse - gravityImpulse;
    faceErrorL1 += Math.abs(error);
    faceErrorMax = Math.max(faceErrorMax, Math.abs(error));
    if (below.blockedArea > 1e-12 || above.blockedArea > 1e-12) {
      nearBodyFaces++;
      nearBodyErrorL1 += Math.abs(error);
    }
  }
  const expectedBodyImpulse = rho * g * displacedArea * dt;
  return { dx, phaseY, pressurePoint, faceMass, expectedBodyImpulse, bodyPressureImpulse,
    bodyError: bodyPressureImpulse - expectedBodyImpulse, faceErrorL1, nearBodyErrorL1,
    faceErrorMax, nearBodyFaces };
}
const cases = [0.02, 0.01, 0.005].flatMap(dx => [0, 0.25].flatMap(phaseY =>
  ['center', 'centroid'].flatMap(pressurePoint => ['aperture', 'dual'].map(faceMass =>
    measure(dx, phaseY, pressurePoint, faceMass)))));
for (const item of cases) {
  assert.ok(Number.isFinite(item.bodyError) && Number.isFinite(item.faceErrorL1));
  assert.ok(item.nearBodyFaces > 0);
}
const report = { kind: 'rf24-hydrostatic-force-balance', parameters: { rho, g, dt, radius }, cases,
  scope: 'Prescribed linear hydrostatic pressure on one stationary 2D disk; compares discrete traction and face gravity to the exact displaced-water weight. No projection, dynamics or GPU.' };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(cases.filter(item => item.dx === 0.01 && item.phaseY === 0.25)));
