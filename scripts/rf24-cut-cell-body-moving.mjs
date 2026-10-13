#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { sweptVolumeFluxRemap2d } from '../src/next/mpm/sweptVolumeFlux2d.ts';
import { projectCutCellBody2d } from '../src/next/mpm/cutCellBodyProjection2d.ts';
import { scatterCutCellsToMacFaces2d } from '../src/next/mpm/cutCellMacTransfer2d.ts';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-cut-cell-body-moving.mjs <output.json>');
const rho = 1000, g = 9.81, dx = 0.01;
const dt = process.argv.includes('--quarter-dt') ? 1 / 480
  : process.argv.includes('--half-dt') ? 1 / 240 : 1 / 120;
const stepsPerRun = Math.round(0.2 / dt), radius = 0.12;
const x0 = -0.4, y0 = -0.36, nx = 80, ny = 64, count = nx * ny;
let maximumQuadraturePartitionError = 0;
function geometry(center) {
  const cellMass = new Float64Array(count), leftMass = new Float64Array(count);
  const rightMass = new Float64Array(count), bottomMass = new Float64Array(count);
  const topMass = new Float64Array(count), cellVelocity = new Float64Array(2 * count);
  const water = (left, bottom, right, top) => rho * circleCellGeometry(
    left, bottom, right, top, center[0], center[1], radius).fluidArea;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * nx + x, left = x0 + x * dx, bottom = y0 + y * dx;
    const right = left + dx, top = bottom + dx;
    cellMass[i] = water(left, bottom, right, top);
    leftMass[i] = water(left, bottom, (left + right) / 2, top);
    rightMass[i] = water((left + right) / 2, bottom, right, top);
    bottomMass[i] = water(left, bottom, right, (bottom + top) / 2);
    topMass[i] = water(left, (bottom + top) / 2, right, top);
    // Independent adaptive quadratures may differ near a circle tangent.
    // Normalize only their two half-cell partitions to the same full mass.
    for (const [a, b] of [[leftMass, rightMass], [bottomMass, topMass]]) {
      const total = a[i] + b[i];
      maximumQuadraturePartitionError = Math.max(maximumQuadraturePartitionError,
        Math.abs(total - cellMass[i]));
      if (total > 0) {
        const scale = cellMass[i] / total;
        a[i] *= scale; b[i] *= scale;
      } else {
        a[i] = b[i] = cellMass[i] / 2;
      }
    }
  }
  return { cellWidth: nx, cellHeight: ny, cellMass,
    leftMass, rightMass, bottomMass, topMass, cellVelocity };
}
function momentum(transfer, xVelocity, yVelocity, bodyMass, bodyVelocity) {
  let px = bodyMass * bodyVelocity[0], py = bodyMass * bodyVelocity[1];
  for (let i = 0; i < xVelocity.length; i++) px += transfer.xFaceMass[i] * xVelocity[i];
  for (let i = 0; i < yVelocity.length; i++) py += transfer.yFaceMass[i] * yVelocity[i];
  return [px, py];
}
function remap(axis, oldTransfer, nextTransfer, oldVelocity, oldCenter, newCenter) {
  const width = axis === 'x' ? nx - 1 : nx, height = ny;
  const oldArea = new Float64Array(width * height);
  const newArea = new Float64Array(width * height);
  const velocity = new Float64Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const compact = y * width + x;
    const full = axis === 'x' ? y * (nx + 1) + x + 1 : (y + 1) * nx + x;
    oldArea[compact] = (axis === 'x' ? oldTransfer.xFaceMass[full]
      : oldTransfer.yFaceMass[full]) / rho;
    newArea[compact] = (axis === 'x' ? nextTransfer.xFaceMass[full]
      : nextTransfer.yFaceMass[full]) / rho;
    velocity[compact] = oldVelocity[full];
  }
  let result;
  try {
    result = sweptVolumeFluxRemap2d({ oldArea, newArea, oldVelocity: velocity,
      width, height, origin: [x0, y0], dx, dt, radius,
      oldCenter, newCenter, axis });
  } catch (error) {
    throw new Error(JSON.stringify({ axis, oldCenter, newCenter, dt }), { cause: error });
  }
  const fullVelocity = new Float64Array(axis === 'x'
    ? (nx + 1) * ny : nx * (ny + 1));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const full = axis === 'x' ? y * (nx + 1) + x + 1 : (y + 1) * nx + x;
    fullVelocity[full] = result.velocity[y * width + x];
  }
  return { fullVelocity, ...result };
}
const scenarios = [
  { name: 'neutral-rest', ratio: 1, initialVelocity: [0, 0] },
  { name: 'neutral-moving', ratio: 1, initialVelocity: [0.06, 0.025] },
  { name: 'light-moving', ratio: 0.5, initialVelocity: [0.04, 0] },
  { name: 'heavy-moving', ratio: 2, initialVelocity: [0.04, 0] },
];
const runs = [];
for (const scenario of scenarios) {
  const bodyMass = scenario.ratio * rho * Math.PI * radius * radius;
  let center = [0, 0], cells = geometry(center);
  let transfer = scatterCutCellsToMacFaces2d(cells);
  let state = { xFaceVelocity: transfer.xFaceVelocity,
    yFaceVelocity: transfer.yFaceVelocity, bodyVelocity: scenario.initialVelocity };
  const steps = [];
  let maxWholeStepResidual = 0, maxRemapResidual = 0;
  let maxVolumeResidual = 0, maxResolvedOutgoing = 0, maxEdgeSpeed = 0;
  let maxIgnoredDustArea = 0, totalIgnoredDustArea = 0;
  let maxWaterMassChange = 0;
  let maxPressureResidual = 0;
  for (let step = 0; step < stepsPerRun; step++) {
    const nextCenter = [center[0] + state.bodyVelocity[0] * dt,
      center[1] + state.bodyVelocity[1] * dt];
    const nextCells = geometry(nextCenter);
    let nextTransfer;
    try { nextTransfer = scatterCutCellsToMacFaces2d(nextCells); }
    catch (error) {
      const i = Number(/cell (\d+)/.exec(error.message)?.[1] ?? -1);
      throw new Error(JSON.stringify({ scenario: scenario.name, step, nextCenter, i,
        mass: nextCells.cellMass[i],
        leftRight: nextCells.leftMass[i] + nextCells.rightMass[i],
        bottomTop: nextCells.bottomMass[i] + nextCells.topMass[i] }), { cause: error });
    }
    const waterMassChange = Math.abs(nextTransfer.waterMass - transfer.waterMass);
    maxWaterMassChange = Math.max(maxWaterMassChange, waterMassChange);
    assert.ok(waterMassChange < 1e-8);
    const oldMomentum = momentum(transfer, state.xFaceVelocity,
      state.yFaceVelocity, bodyMass, state.bodyVelocity);
    const x = remap('x', transfer, nextTransfer, state.xFaceVelocity, center, nextCenter);
    const y = remap('y', transfer, nextTransfer, state.yFaceVelocity, center, nextCenter);
    const remappedMomentum = momentum(nextTransfer, x.fullVelocity, y.fullVelocity,
      bodyMass, state.bodyVelocity);
    const remapResidual = Math.max(Math.abs(remappedMomentum[0] - oldMomentum[0]),
      Math.abs(remappedMomentum[1] - oldMomentum[1]));
    const next = projectCutCellBody2d({ cells: nextCells, cellSize: dx,
      timeStep: dt, waterDensity: rho, gravity: g, bodyMass,
      bodyVelocity: state.bodyVelocity,
      xFaceVelocity: x.fullVelocity, yFaceVelocity: y.fullVelocity });
    const newMomentum = momentum(nextTransfer, next.xFaceVelocity,
      next.yFaceVelocity, bodyMass, next.bodyVelocity);
    const wholeStepResidual = [
      newMomentum[0] - oldMomentum[0] - next.wallPressureImpulse[0]
        - next.wallClampImpulse[0],
      newMomentum[1] - oldMomentum[1] + (next.waterMass + bodyMass) * g * dt
        - next.wallPressureImpulse[1] - next.wallClampImpulse[1]
        - next.bottomGravitySupportImpulse,
    ];
    maxWholeStepResidual = Math.max(maxWholeStepResidual,
      ...wholeStepResidual.map(Math.abs));
    maxRemapResidual = Math.max(maxRemapResidual, remapResidual);
    maxVolumeResidual = Math.max(maxVolumeResidual,
      x.maximumVolumeResidual, y.maximumVolumeResidual);
    maxResolvedOutgoing = Math.max(maxResolvedOutgoing,
      x.maximumResolvedOutgoingFraction, y.maximumResolvedOutgoingFraction);
    maxEdgeSpeed = Math.max(maxEdgeSpeed, x.maximumEdgeSpeed, y.maximumEdgeSpeed);
    maxIgnoredDustArea = Math.max(maxIgnoredDustArea, x.ignoredDustArea, y.ignoredDustArea);
    totalIgnoredDustArea += x.ignoredDustArea + y.ignoredDustArea;
    maxPressureResidual = Math.max(maxPressureResidual, next.relativeResidual);
    assert.ok(remapResidual < 1e-8 && maxWholeStepResidual < 1e-8);
    assert.ok(next.relativeResidual < 1e-7);
    steps.push({ step: step + 1, center: nextCenter,
      bodyVelocity: next.bodyVelocity, wholeStepResidual, remapResidual,
      pressureResidual: next.relativeResidual,
      maximumVolumeResidual: Math.max(x.maximumVolumeResidual, y.maximumVolumeResidual),
      maximumResolvedOutgoingFraction: Math.max(
        x.maximumResolvedOutgoingFraction, y.maximumResolvedOutgoingFraction) });
    center = nextCenter; cells = nextCells; transfer = nextTransfer; state = next;
  }
  if (scenario.name === 'neutral-rest') {
    assert.ok(Math.abs(state.bodyVelocity[1]) < 1e-8);
  }
  if (scenario.name === 'light-moving') assert.ok(state.bodyVelocity[1] > 0);
  if (scenario.name === 'heavy-moving') assert.ok(state.bodyVelocity[1] < 0);
  runs.push({ scenario: scenario.name, finalCenter: center,
    finalVelocity: state.bodyVelocity, maxWholeStepResidual, maxRemapResidual,
    maxVolumeResidual, maxResolvedOutgoing, maxEdgeSpeed, maxPressureResidual,
    maxIgnoredDustArea, totalIgnoredDustArea, maxWaterMassChange, steps });
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-cut-cell-body-moving',
  verdict: 'bounded-moving-face-reference', qualified: false, dx, dt, stepsPerRun, radius,
  maximumIgnoredDustArea: Math.max(...runs.map(run => run.maxIgnoredDustArea)),
  maximumWaterMassChange: Math.max(...runs.map(run => run.maxWaterMassChange)),
  maximumQuadraturePartitionError, runs,
  scope: 'Fixed 0.2 s trajectories with moving-geometry remaps between projections. Exact disk area on full MAC lattices, product f64 swept-volume remap of interior faces, pressure/body/gather. No advected particles, APIC/FLIP, free-surface motion, 3D or GPU.' }, null, 2) + '\n');
console.log(JSON.stringify({ runs: runs.length, steps: runs.reduce((n, run) => n + run.steps.length, 0),
  maximumWholeStepResidual: Math.max(...runs.map(run => run.maxWholeStepResidual)),
  maximumRemapResidual: Math.max(...runs.map(run => run.maxRemapResidual)),
  maximumVolumeResidual: Math.max(...runs.map(run => run.maxVolumeResidual)),
  maximumResolvedOutgoing: Math.max(...runs.map(run => run.maxResolvedOutgoing)),
  maximumEdgeSpeed: Math.max(...runs.map(run => run.maxEdgeSpeed)),
  maximumIgnoredDustArea: Math.max(...runs.map(run => run.maxIgnoredDustArea)),
  maximumWaterMassChange: Math.max(...runs.map(run => run.maxWaterMassChange)),
  maximumQuadraturePartitionError }));
