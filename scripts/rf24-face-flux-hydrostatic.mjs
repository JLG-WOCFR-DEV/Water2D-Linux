import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import assert from 'node:assert/strict';

// Research-only f64 comparison: one pressure per wet cell, one normal velocity
// per wet/wet face, and one translating disk replacing wet/solid face velocities.
const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-face-flux-hydrostatic.mjs <output.json>');
const rho = 1000, g = 9.81, dt = 1 / 120, depth = 1, radius = 0.12;
const spacings = [0.04, 0.02, 0.01];
function solve(dx, ratio, massRule, centerX = 0, centerY = 0, coupling = 'substitute') {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx);
  const solid = new Uint8Array(nx * ny), wetIndex = new Int32Array(nx * ny).fill(-1);
  let solidCells = 0, wetCells = 0;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const cx = -0.4 + (x + 0.5) * dx, cy = -0.36 + (y + 0.5) * dx;
    if (Math.hypot(cx - centerX, cy - centerY) < radius) { solid[y * nx + x] = 1; solidCells++; }
    else wetIndex[y * nx + x] = wetCells++;
  }
  const rasterArea = solidCells * dx * dx;
  const circleArea = Math.PI * radius * radius;
  const bodyMass = ratio * rho * (massRule === 'circle' ? circleArea : rasterArea) * depth;
  const rows = Array.from({ length: wetCells }, () => ({ terms: [], wallX: 0, wallY: 0 }));
  const contacts = [];
  const masses = [], initial = [], axes = [];
  const addFace = (axis, half = false) => {
    const id = masses.length;
    masses.push(rho * dx * dx * depth * (half ? 0.5 : 1));
    initial.push(axis === 1 ? -g * dt : 0);
    axes.push(axis);
    return id;
  };
  const add = (row, dof, coefficient) => rows[row].terms.push({ dof, coefficient });
  const addDiskFace = (row, axis, coefficient) => {
    const bodyDof = axis === 0 ? bodyX : bodyY;
    if (coupling === 'substitute') add(row, bodyDof, coefficient);
    else {
      const faceDof = addFace(axis, true);
      add(row, faceDof, coefficient);
      contacts.push({ terms: [{ dof: faceDof, coefficient: 1 },
        { dof: bodyDof, coefficient: -1 }], wallX: 0, wallY: 0 });
    }
  };
  const bodyX = -2, bodyY = -1, invDx = 1 / dx;
  // Vertical faces: left/right cell normal velocity, or a solid/wall boundary.
  for (let y = 0; y < ny; y++) for (let x = 0; x <= nx; x++) {
    const left = x > 0 ? wetIndex[y * nx + x - 1] : -1;
    const right = x < nx ? wetIndex[y * nx + x] : -1;
    if (left < 0 && right < 0) continue;
    if (left >= 0 && right >= 0) {
      const dof = addFace(0);
      add(left, dof, invDx); add(right, dof, -invDx);
    } else {
      const row = left >= 0 ? left : right;
      const coefficient = (left >= 0 ? 1 : -1) * invDx;
      if (x === 0 || x === nx) rows[row].wallX += coefficient;
      else addDiskFace(row, 0, coefficient);
    }
  }
  // Horizontal faces: bottom wall, water/water, disk, or open top.
  for (let y = 0; y <= ny; y++) for (let x = 0; x < nx; x++) {
    const below = y > 0 ? wetIndex[(y - 1) * nx + x] : -1;
    const above = y < ny ? wetIndex[y * nx + x] : -1;
    if (below < 0 && above < 0) continue;
    if (below >= 0 && above >= 0) {
      const dof = addFace(1);
      add(below, dof, invDx); add(above, dof, -invDx);
    } else {
      const row = below >= 0 ? below : above;
      const coefficient = (below >= 0 ? 1 : -1) * invDx;
      if (y === 0) rows[row].wallY += coefficient;
      else if (y === ny) add(row, addFace(1, true), coefficient);
      else addDiskFace(row, 1, coefficient);
    }
  }
  const diskX = masses.length, diskY = diskX + 1;
  masses.push(bodyMass, bodyMass); initial.push(0, -g * dt); axes.push(0, 1);
  rows.push(...contacts);
  for (const row of rows) for (const term of row.terms) {
    if (term.dof === bodyX) term.dof = diskX;
    if (term.dof === bodyY) term.dof = diskY;
  }
  const rowCount = rows.length;
  const rhs = new Float64Array(rowCount), diagonal = new Float64Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    for (const term of rows[i].terms) {
      rhs[i] -= term.coefficient * initial[term.dof];
      diagonal[i] += term.coefficient ** 2 / masses[term.dof];
    }
    if (!(diagonal[i] > 0)) throw Error('Unconstrained wet cell');
  }
  const momentum = new Float64Array(masses.length);
  const apply = (source, target) => {
    momentum.fill(0);
    for (let i = 0; i < rowCount; i++) for (const term of rows[i].terms) {
      momentum[term.dof] += term.coefficient * source[i];
    }
    for (let i = 0; i < rowCount; i++) {
      let value = 0;
      for (const term of rows[i].terms) value += term.coefficient * momentum[term.dof] / masses[term.dof];
      target[i] = value;
    }
  };
  const dot = (a, b) => { let value = 0; for (let i = 0; i < a.length; i++) value += a[i] * b[i]; return value; };
  const solution = new Float64Array(rowCount), residual = Float64Array.from(rhs);
  const preconditioned = Float64Array.from(rhs, (value, i) => value / diagonal[i]);
  const direction = Float64Array.from(preconditioned), applied = new Float64Array(rowCount);
  const rhsNorm = Math.sqrt(dot(rhs, rhs));
  let rz = dot(residual, preconditioned), iterations = 0;
  while (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-10 && iterations < 4096) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0)) throw Error('Operator lost positive definiteness');
    const alpha = rz / denominator;
    for (let i = 0; i < rowCount; i++) {
      solution[i] += alpha * direction[i];
      residual[i] -= alpha * applied[i];
      preconditioned[i] = residual[i] / diagonal[i];
    }
    const nextRz = dot(residual, preconditioned), beta = nextRz / rz;
    for (let i = 0; i < rowCount; i++) direction[i] = preconditioned[i] + beta * direction[i];
    rz = nextRz; iterations++;
  }
  apply(solution, applied);
  let errorSquared = 0;
  for (let i = 0; i < rowCount; i++) errorSquared += (rhs[i] - applied[i]) ** 2;
  const relativeResidual = rhsNorm ? Math.sqrt(errorSquared) / rhsNorm : 0;
  if (!(relativeResidual < 1e-9)) throw Error('Solve did not converge: ' + relativeResidual);
  momentum.fill(0);
  let wallImpulseX = 0, wallImpulseY = 0;
  for (let i = 0; i < rowCount; i++) {
    for (const term of rows[i].terms) momentum[term.dof] += term.coefficient * solution[i];
    wallImpulseX -= rows[i].wallX * solution[i];
    wallImpulseY -= rows[i].wallY * solution[i];
  }
  const final = Float64Array.from(initial, (velocity, dof) => velocity + momentum[dof] / masses[dof]);
  let maxDivergence = 0, fluidImpulseX = 0, fluidImpulseY = 0;
  for (const row of rows.slice(0, wetCells)) {
    let divergence = 0;
    for (const term of row.terms) divergence += term.coefficient * final[term.dof];
    maxDivergence = Math.max(maxDivergence, Math.abs(divergence));
  }
  let maxSlip = 0;
  for (const row of contacts) {
    let slip = 0;
    for (const term of row.terms) slip += term.coefficient * final[term.dof];
    maxSlip = Math.max(maxSlip, Math.abs(slip));
  }
  for (let i = 0; i < diskX; i++) {
    if (axes[i] === 0) fluidImpulseX += momentum[i];
    else fluidImpulseY += momentum[i];
  }
  let kineticBefore = 0, kineticAfter = 0;
  for (let i = 0; i < masses.length; i++) {
    kineticBefore += 0.5 * masses[i] * initial[i] ** 2;
    kineticAfter += 0.5 * masses[i] * final[i] ** 2;
  }
  return { dx, ratio, massRule, coupling, centerX, centerY, wetCells, solidCells,
    contactFaces: contacts.length, rasterArea, circleArea, bodyMass,
    bodyVelocityY: final[diskY], bodyImpulseY: momentum[diskY],
    wallImpulseY, horizontalMomentumResidual: momentum[diskX] + fluidImpulseX - wallImpulseX,
    verticalMomentumResidual: momentum[diskY] + fluidImpulseY - wallImpulseY,
    kineticBefore, kineticAfter, maxDivergence, maxSlip, relativeResidual, iterations };
}
const cases = spacings.flatMap(dx => [0.5, 1, 2].flatMap(ratio =>
  ['circle', 'raster'].map(massRule => solve(dx, ratio, massRule))));
const contactCases = spacings.flatMap(dx => [0.5, 1, 2].map(ratio =>
  solve(dx, ratio, 'circle', 0, 0, 'contact')));
const contactRasterNeutral = spacings.map(dx => solve(dx, 1, 'raster', 0, 0, 'contact'));
const shiftedNeutral = [0.02, 0.01].flatMap(dx => [[0, 0], [0.25, 0], [0, 0.25], [0.25, 0.25]]
  .map(([x, y]) => solve(dx, 1, 'circle', x * dx, y * dx)));
const shiftedContactNeutral = [0.02, 0.01].flatMap(dx => [[0, 0], [0.25, 0], [0, 0.25], [0.25, 0.25]]
  .map(([x, y]) => solve(dx, 1, 'circle', x * dx, y * dx, 'contact')));
const shiftedContactRasterNeutral = [0.02, 0.01].flatMap(dx => [[0, 0], [0.25, 0], [0, 0.25], [0.25, 0.25]]
  .map(([x, y]) => solve(dx, 1, 'raster', x * dx, y * dx, 'contact')));
const report = { kind: 'rf24-face-flux-hydrostatic-raster-comparison',
  parameters: { rho, g, dt, depth, radius }, cases, contactCases, contactRasterNeutral,
  shiftedNeutral, shiftedContactNeutral, shiftedContactRasterNeutral,
  scope: 'One f64 2D projection, raster disk and shared face velocities. No cut-face fractions, advection, GPU or backend.' };
for (const result of [...cases, ...contactCases, ...contactRasterNeutral,
  ...shiftedNeutral, ...shiftedContactNeutral, ...shiftedContactRasterNeutral]) {
  assert.ok(result.relativeResidual < 1e-9 && result.maxDivergence < 1e-8);
  assert.ok(Math.abs(result.verticalMomentumResidual) < 1e-8);
  assert.ok(Math.abs(result.horizontalMomentumResidual) < 1e-8);
  assert.ok(result.maxSlip < 1e-8);
  assert.ok(result.kineticAfter <= result.kineticBefore + 1e-8);
}
for (const result of [...contactRasterNeutral, ...shiftedContactRasterNeutral]) {
  assert.ok(Math.abs(result.bodyVelocityY) < 1e-8,
    'Raster-neutral body must remain at rest with reciprocal face contact');
}
for (const dx of spacings) {
  const light = contactCases.find(value => value.dx === dx && value.ratio === 0.5);
  const neutral = contactCases.find(value => value.dx === dx && value.ratio === 1);
  const heavy = contactCases.find(value => value.dx === dx && value.ratio === 2);
  const substituted = cases.find(value => value.dx === dx && value.ratio === 1 && value.massRule === 'circle');
  assert.ok(light.bodyVelocityY > 0 && heavy.bodyVelocityY < 0);
  assert.ok(Math.abs(neutral.bodyVelocityY) < Math.abs(substituted.bodyVelocityY));
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ kind: report.kind,
  centered: cases.filter(value => value.massRule === 'circle').map(value => ({
    dx: value.dx, ratio: value.ratio, bodyVelocityY: value.bodyVelocityY,
    relativeResidual: value.relativeResidual, verticalMomentumResidual: value.verticalMomentumResidual })),
  contactCases: contactCases.map(value => ({ dx: value.dx, ratio: value.ratio,
    bodyVelocityY: value.bodyVelocityY, contactFaces: value.contactFaces,
    maxSlip: value.maxSlip, relativeResidual: value.relativeResidual })),
  contactRasterNeutral: contactRasterNeutral.map(value => ({ dx: value.dx,
    bodyVelocityY: value.bodyVelocityY })),
  shiftedNeutral: shiftedNeutral.map(value => ({ dx: value.dx, centerX: value.centerX,
    centerY: value.centerY, bodyVelocityY: value.bodyVelocityY, solidCells: value.solidCells })),
  shiftedContactNeutral: shiftedContactNeutral.map(value => ({ dx: value.dx,
    centerX: value.centerX, centerY: value.centerY,
    bodyVelocityY: value.bodyVelocityY, solidCells: value.solidCells })) }));
