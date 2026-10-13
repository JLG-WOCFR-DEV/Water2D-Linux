#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-variational-hydrostatic.mjs <output.json>');
const rho = 1000, gravity = 9.81, dt = 1 / 120, radius = 0.12;
const dot = (a, b) => { let value = 0; for (let i = 0; i < a.length; i++) value += a[i] * b[i]; return value; };

function solve(dx, densityRatio, phaseX, phaseY) {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx), count = nx * ny;
  const x0 = -0.4, y0 = -0.36, cx = phaseX * dx, cy = phaseY * dx;
  const diskArea = Math.PI * radius * radius, diskMass = rho * densityRatio * diskArea;
  const faces = [], bodyX = new Float64Array(count), bodyY = new Float64Array(count);
  const diagonal = new Float64Array(count), rhs = new Float64Array(count);
  let solidAreaX = 0, solidAreaY = 0;
  const addFace = (axis, low, high, distance, xMin, yMin, xMax, yMax, initial) => {
    const width = xMax - xMin, height = yMax - yMin, fullArea = width * height;
    const solidArea = circleCellGeometry(xMin, yMin, xMax, yMax, cx, cy, radius).blockedArea;
    const fluidArea = fullArea - solidArea;
    const a = -1 / distance, b = high < 0 ? 0 : 1 / distance;
    const body = axis === 'x' ? bodyX : bodyY;
    body[low] -= solidArea * a;
    if (high >= 0) body[high] -= solidArea * b;
    const fluidWeight = fluidArea / rho;
    diagonal[low] += fluidWeight * a * a;
    rhs[low] += fluidArea * initial * a;
    if (high >= 0) {
      diagonal[high] += fluidWeight * b * b;
      rhs[high] += fluidArea * initial * b;
    }
    if (axis === 'x') solidAreaX += solidArea;
    else solidAreaY += solidArea;
    faces.push({ axis, low, high, a, b, fluidArea, solidArea, initial });
  };
  // Each MAC velocity owns the actual fluid/solid partition of its dual box.
  for (let y = 0; y < ny; y++) for (let x = 1; x < nx; x++) {
    const atX = x0 + x * dx, atY = y0 + (y + 0.5) * dx;
    addFace('x', y * nx + x - 1, y * nx + x, dx,
      atX - dx / 2, atY - dx / 2, atX + dx / 2, atY + dx / 2, 0);
  }
  for (let y = 1; y <= ny; y++) for (let x = 0; x < nx; x++) {
    const atX = x0 + (x + 0.5) * dx, atY = y0 + y * dx;
    const low = (y - 1) * nx + x, high = y === ny ? -1 : y * nx + x;
    addFace('y', low, high, y === ny ? dx / 2 : dx,
      atX - dx / 2, atY - dx / 2,
      atX + dx / 2, atY + (y === ny ? 0 : dx / 2), -gravity * dt);
  }
  const active = new Uint8Array(count);
  let inactivePressureCells = 0;
  for (let i = 0; i < count; i++) {
    const x = i % nx, y = Math.floor(i / nx);
    const fluidArea = circleCellGeometry(x0 + x * dx, y0 + y * dx,
      x0 + (x + 1) * dx, y0 + (y + 1) * dx, cx, cy, radius).fluidArea;
    active[i] = fluidArea > 1e-12 ? 1 : 0;
    rhs[i] += gravity * dt * bodyY[i];
    diagonal[i] += (bodyX[i] ** 2 + bodyY[i] ** 2) / diskMass;
    if (!active[i]) {
      // Do not solve an independent pressure inside the disk: hold its
      // hydrostatic extension fixed for this bounded diagnostic.
      rhs[i] = 0;
      diagonal[i] = 1;
      inactivePressureCells++;
    } else if (!(diagonal[i] > 0)) throw Error('Active pressure cell has no velocity support');
  }
  const apply = (source, target) => {
    target.fill(0);
    for (const face of faces) {
      const gradient = face.a * source[face.low] + (face.high < 0 ? 0 : face.b * source[face.high]);
      const weighted = face.fluidArea / rho * gradient;
      target[face.low] += face.a * weighted;
      if (face.high >= 0) target[face.high] += face.b * weighted;
    }
    const jx = dot(bodyX, source) / diskMass, jy = dot(bodyY, source) / diskMass;
    for (let i = 0; i < count; i++) target[i] = active[i] ? target[i] + bodyX[i] * jx + bodyY[i] * jy : 0;
  };
  const pressureImpulse = Float64Array.from({ length: count }, (_, index) => {
    const y = Math.floor(index / nx);
    return rho * gravity * (y0 + ny * dx - (y0 + (y + 0.5) * dx)) * dt;
  });
  const applied = new Float64Array(count);
  apply(pressureImpulse, applied);
  const initialResidual = Float64Array.from(rhs, (value, index) => value - applied[index]);
  const hydrostaticRelativeResidual = Math.sqrt(dot(initialResidual, initialResidual)) / Math.sqrt(dot(rhs, rhs));
  const solution = Float64Array.from(pressureImpulse), residual = Float64Array.from(initialResidual);
  const preconditioned = Float64Array.from(residual, (value, index) => value / diagonal[index]);
  const direction = Float64Array.from(preconditioned);
  const rhsNorm = Math.sqrt(dot(rhs, rhs));
  let rz = dot(residual, preconditioned), iterations = 0;
  while (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-8 && iterations < (dx <= 0.005 ? 1024 : 512)) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0)) throw Error('Variational operator lost positive definiteness');
    const alpha = rz / denominator;
    for (let i = 0; i < count; i++) {
      solution[i] += alpha * direction[i];
      residual[i] -= alpha * applied[i];
      preconditioned[i] = residual[i] / diagonal[i];
    }
    const nextRz = dot(residual, preconditioned), beta = nextRz / rz;
    for (let i = 0; i < count; i++) direction[i] = preconditioned[i] + beta * direction[i];
    rz = nextRz; iterations++;
  }
  apply(solution, applied);
  const relativeResidual = Math.sqrt(applied.reduce((sum, value, index) => sum + (rhs[index] - value) ** 2, 0)) / rhsNorm;
  const diskVelocityX = dot(bodyX, solution) / diskMass;
  const diskVelocityY = -gravity * dt + dot(bodyY, solution) / diskMass;
  let fluidImpulseX = 0, fluidImpulseY = 0, fluidKineticBefore = 0, fluidKineticAfter = 0;
  let hydrostaticFluidSpeed = 0, wallImpulseX = 0, wallImpulseY = 0;
  for (const face of faces) {
    const gradient = face.a * solution[face.low] + (face.high < 0 ? 0 : face.b * solution[face.high]);
    const velocity = face.initial - gradient / rho;
    const mass = rho * face.fluidArea;
    if (face.axis === 'x') fluidImpulseX -= face.fluidArea * gradient;
    else fluidImpulseY -= face.fluidArea * gradient;
    fluidKineticBefore += 0.5 * mass * face.initial ** 2;
    fluidKineticAfter += 0.5 * mass * velocity ** 2;
    if (face.fluidArea > 1e-12) hydrostaticFluidSpeed = Math.max(hydrostaticFluidSpeed, Math.abs(velocity));
  }
  for (let y = 0; y < ny; y++) {
    wallImpulseX += dx * (solution[y * nx] - solution[y * nx + nx - 1]);
  }
  for (let x = 0; x < nx; x++) wallImpulseY += dx * solution[x];
  const bodyImpulseX = diskMass * diskVelocityX;
  const bodyImpulseY = diskMass * (diskVelocityY + gravity * dt);
  const kineticBefore = fluidKineticBefore + 0.5 * diskMass * (gravity * dt) ** 2;
  const kineticAfter = fluidKineticAfter + 0.5 * diskMass * (diskVelocityX ** 2 + diskVelocityY ** 2);
  return { dx, densityRatio, phaseX, phaseY, pressureCells: count, inactivePressureCells, faces: faces.length,
    solidAreaX, solidAreaY, solidAreaRelativeErrorX: (solidAreaX - diskArea) / diskArea,
    solidAreaRelativeErrorY: (solidAreaY - diskArea) / diskArea,
    hydrostaticRelativeResidual, relativeResidual, iterations,
    maxPressureImpulse: Math.max(...solution.map(Math.abs)),
    diskVelocityX, diskVelocityY, maximumFluidSpeed: hydrostaticFluidSpeed,
    bodyImpulseX, bodyImpulseY, fluidImpulseX, fluidImpulseY, wallImpulseX, wallImpulseY,
    horizontalMomentumResidual: bodyImpulseX + fluidImpulseX - wallImpulseX,
    verticalMomentumResidual: bodyImpulseY + fluidImpulseY - wallImpulseY,
    kineticBefore, kineticAfter };
}

const cases = process.argv[3] === '--fine'
  ? [0, 0.25].flatMap(phaseY => [0.5, 1, 2].map(ratio => solve(0.005, ratio, 0, phaseY)))
  : [0.02, 0.01].flatMap(dx => [[0, 0], [0, 0.25], [0.25, 0.25]]
    .flatMap(([phaseX, phaseY]) => [0.5, 1, 2].map(ratio => solve(dx, ratio, phaseX, phaseY))));
for (const item of cases) {
  assert.ok(Math.abs(item.solidAreaRelativeErrorX) < 1e-8 && Math.abs(item.solidAreaRelativeErrorY) < 1e-8);
  assert.ok(item.relativeResidual < 1e-7 && item.iterations < (item.dx <= 0.005 ? 1024 : 512));
  assert.ok(Math.abs(item.horizontalMomentumResidual) < 1e-8 && Math.abs(item.verticalMomentumResidual) < 1e-8);
  assert.ok(item.kineticAfter <= item.kineticBefore + 1e-8);
  if (item.densityRatio === 1) {
    assert.ok(Math.abs(item.diskVelocityX) < 1e-8 && Math.abs(item.diskVelocityY) < 1e-8);
    assert.ok(item.maximumFluidSpeed < 1e-8);
  } else if (item.densityRatio < 1) assert.ok(item.diskVelocityY > 0);
  else assert.ok(item.diskVelocityY < 0);
}
const report = { kind: 'rf24-variational-hydrostatic', verdict: 'bounded-prototype', qualified: false,
  parameters: { rho, gravity, dt, radius }, cases,
  scope: 'One f64 2D pressure projection with exact fluid/solid MAC dual areas, dry top, fixed sides/bottom and a freely moving disk. Fully solid cell pressure corrections are fixed to zero around a hydrostatic extension; no advection, rotation, contact, particles or GPU.' };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(cases.map(({ dx, phaseX, phaseY, densityRatio, diskVelocityY,
  maximumFluidSpeed, relativeResidual, verticalMomentumResidual, iterations }) =>
  ({ dx, phaseX, phaseY, densityRatio, diskVelocityY, maximumFluidSpeed,
    relativeResidual, verticalMomentumResidual, iterations }))));
