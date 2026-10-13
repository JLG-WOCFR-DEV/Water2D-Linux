import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-cut-cell-hydrostatic.mjs <output.json>');
const rho = 1000, g = 9.81, dt = 1 / 120, depth = 1, radius = 0.12;
function solve(dx, ratio, phaseX = 0, phaseY = 0,
  coupling = 'contact', faceMass = 'aperture', pressureMoment = 'constant') {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx);
  const xEdges = Array.from({ length: nx + 1 }, (_, i) => -0.4 + i * dx);
  const yEdges = Array.from({ length: ny + 1 }, (_, i) => -0.36 + i * dx);
  const cx = phaseX * dx, cy = phaseY * dx;
  const geometry = [], wetIndex = new Int32Array(nx * ny).fill(-1), wetCellIndex = [];
  let displacedArea = 0, wetCells = 0, cutCells = 0;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const cell = circleCellGeometry(xEdges[x], yEdges[y],
      xEdges[x + 1], yEdges[y + 1], cx, cy, radius);
    geometry.push(cell);
    displacedArea += cell.blockedArea;
    if (cell.fluidArea > 1e-12) {
      wetCellIndex.push(y * nx + x);
      wetIndex[y * nx + x] = wetCells++;
      if (cell.blockedArea > 1e-12) cutCells++;
    }
  }
  const rows = Array.from({ length: wetCells }, () => ({ terms: [], wallX: 0, wallY: 0 }));
  const contacts = [], masses = [], initial = [], directionX = [], directionY = [];
  const addDof = (mass, velocity, nxFace, nyFace) => {
    const id = masses.length;
    masses.push(mass); initial.push(velocity);
    directionX.push(nxFace); directionY.push(nyFace);
    return id;
  };
  const add = (row, dof, coefficient) => rows[row].terms.push({ dof, coefficient });
  const bodyX = -2, bodyY = -1;
  let maximumFaceMismatch = 0;
  // Each interior face has one open length and one velocity shared by its cells.
  for (let y = 0; y < ny; y++) for (let x = 0; x <= nx; x++) {
    const leftCell = x > 0 ? y * nx + x - 1 : -1;
    const rightCell = x < nx ? y * nx + x : -1;
    const left = leftCell >= 0 ? wetIndex[leftCell] : -1;
    const right = rightCell >= 0 ? wetIndex[rightCell] : -1;
    if (leftCell >= 0 && rightCell >= 0) maximumFaceMismatch = Math.max(maximumFaceMismatch,
      Math.abs(geometry[leftCell].rightOpen - geometry[rightCell].leftOpen));
    const aperture = leftCell >= 0 ? geometry[leftCell].rightOpen : geometry[rightCell].leftOpen;
    if (aperture <= 1e-12) continue;
    if (x === 0 || x === nx) {
      const row = x === 0 ? right : left;
      if (row < 0) throw Error('Open wall face without wet cell');
      rows[row].wallX += (x === 0 ? -1 : 1) * aperture / geometry[x === 0 ? rightCell : leftCell].fluidArea;
    } else {
      if (left < 0 || right < 0) throw Error('Open interior face without two wet cells');
      const dualArea = faceMass === 'dual' ? circleCellGeometry(
        (xEdges[x - 1] + xEdges[x]) / 2, yEdges[y],
        (xEdges[x] + xEdges[x + 1]) / 2, yEdges[y + 1], cx, cy, radius).fluidArea
        : aperture * dx;
      const dof = addDof(rho * dualArea * depth, 0, 1, 0);
      add(left, dof, aperture / geometry[leftCell].fluidArea);
      add(right, dof, -aperture / geometry[rightCell].fluidArea);
    }
  }
  for (let y = 0; y <= ny; y++) for (let x = 0; x < nx; x++) {
    const belowCell = y > 0 ? (y - 1) * nx + x : -1;
    const aboveCell = y < ny ? y * nx + x : -1;
    const below = belowCell >= 0 ? wetIndex[belowCell] : -1;
    const above = aboveCell >= 0 ? wetIndex[aboveCell] : -1;
    if (belowCell >= 0 && aboveCell >= 0) maximumFaceMismatch = Math.max(maximumFaceMismatch,
      Math.abs(geometry[belowCell].topOpen - geometry[aboveCell].bottomOpen));
    const aperture = belowCell >= 0 ? geometry[belowCell].topOpen : geometry[aboveCell].bottomOpen;
    if (aperture <= 1e-12) continue;
    const dualArea = faceMass === 'dual' ? circleCellGeometry(
      xEdges[x], y === 0 ? yEdges[0] : (yEdges[y - 1] + yEdges[y]) / 2,
      xEdges[x + 1], y === ny ? yEdges[ny] : (yEdges[y] + yEdges[y + 1]) / 2,
      cx, cy, radius).fluidArea : aperture * (y === 0 || y === ny ? dx / 2 : dx);
    if (y === 0) {
      if (above < 0) throw Error('Open bottom face without wet cell');
      rows[above].wallY -= aperture / geometry[aboveCell].fluidArea;
    } else if (y === ny) {
      if (below < 0) throw Error('Open top face without wet cell');
      const dof = addDof(rho * dualArea * depth, -g * dt, 0, 1);
      add(below, dof, aperture / geometry[belowCell].fluidArea);
    } else {
      if (below < 0 || above < 0) throw Error('Open interior face without two wet cells');
      const dof = addDof(rho * dualArea * depth, -g * dt, 0, 1);
      add(below, dof, aperture / geometry[belowCell].fluidArea);
      add(above, dof, -aperture / geometry[aboveCell].fluidArea);
    }
  }
  let interfaceFaces = 0;
  for (let cellIndex = 0; cellIndex < geometry.length; cellIndex++) {
    const row = wetIndex[cellIndex], cell = geometry[cellIndex];
    if (row < 0 || cell.blockedArea <= 1e-12) continue;
    const nxIntegral = cell.bodyNormalIntegralX, nyIntegral = cell.bodyNormalIntegralY;
    const length = Math.hypot(nxIntegral, nyIntegral);
    if (length <= 1e-12) continue;
    const nxFace = nxIntegral / length, nyFace = nyIntegral / length;
    if (coupling === 'substitute') {
      add(row, bodyX, nxIntegral / cell.fluidArea);
      add(row, bodyY, nyIntegral / cell.fluidArea);
      if (pressureMoment === 'linear-y') {
        // Transpose of a linear pressure reconstruction on the circular arc.
        // For p = p0 + dp/dy * (y - cell center), the arc first moment follows
        // from the divergence theorem on the *fluid* part of this cell.
        const x = cellIndex % nx, y = Math.floor(cellIndex / nx);
        const momentY = cell.fluidArea - dx * (cell.bottomOpen + cell.topOpen) / 2;
        const below = y > 0 ? wetIndex[(y - 1) * nx + x] : -1;
        const above = y + 1 < ny ? wetIndex[(y + 1) * nx + x] : -1;
        const gradient = below >= 0 && above >= 0
          ? [[below, -1 / (2 * dx)], [above, 1 / (2 * dx)]]
          : above >= 0 ? [[row, -1 / dx], [above, 1 / dx]]
            : below >= 0 ? [[below, -1 / dx], [row, 1 / dx]] : null;
        if (!gradient) throw Error('Cut cell has no wet neighbor for pressure reconstruction');
        for (const [neighbor, weight] of gradient) {
          const area = geometry[wetCellIndex[neighbor]].fluidArea;
          add(neighbor, bodyY, momentY * weight / area);
        }
      }
    } else {
      const mass = rho * length * dx * depth / 2;
      const dof = addDof(mass, -g * dt * nyFace, nxFace, nyFace);
      add(row, dof, length / cell.fluidArea);
      contacts.push({ terms: [{ dof, coefficient: 1 },
        { dof: bodyX, coefficient: -nxFace }, { dof: bodyY, coefficient: -nyFace }],
      wallX: 0, wallY: 0 });
    }
    interfaceFaces++;
  }
  const diskX = masses.length, diskY = diskX + 1;
  const diskMass = ratio * rho * Math.PI * radius * radius * depth;
  addDof(diskMass, 0, 1, 0); addDof(diskMass, -g * dt, 0, 1);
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
    if (!(diagonal[i] > 0)) throw Error('Singular cut-cell constraint row');
  }
  const impulse = new Float64Array(masses.length);
  const apply = (source, target) => {
    impulse.fill(0);
    for (let i = 0; i < rowCount; i++) for (const term of rows[i].terms) {
      impulse[term.dof] += term.coefficient * source[i];
    }
    for (let i = 0; i < rowCount; i++) {
      let value = 0;
      for (const term of rows[i].terms) value += term.coefficient * impulse[term.dof] / masses[term.dof];
      target[i] = value;
    }
  };
  const dot = (a, b) => { let value = 0; for (let i = 0; i < a.length; i++) value += a[i] * b[i]; return value; };
  const solution = new Float64Array(rowCount), residual = Float64Array.from(rhs);
  const preconditioned = Float64Array.from(rhs, (value, i) => value / diagonal[i]);
  const direction = Float64Array.from(preconditioned), applied = new Float64Array(rowCount);
  const rhsNorm = Math.sqrt(dot(rhs, rhs));
  let rz = dot(residual, preconditioned), iterations = 0;
  while (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-10 && iterations < 8192) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0)) throw Error('Cut-cell operator lost positive definiteness');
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
  if (!(relativeResidual < 1e-8)) throw Error('Cut-cell solve did not converge: ' + relativeResidual);
  impulse.fill(0);
  let wallImpulseX = 0, wallImpulseY = 0;
  for (let i = 0; i < rowCount; i++) {
    for (const term of rows[i].terms) impulse[term.dof] += term.coefficient * solution[i];
    wallImpulseX -= rows[i].wallX * solution[i];
    wallImpulseY -= rows[i].wallY * solution[i];
  }
  const final = Float64Array.from(initial, (velocity, dof) => velocity + impulse[dof] / masses[dof]);
  let maxDivergence = 0, maxSlip = 0;
  for (let i = 0; i < wetCells; i++) {
    let value = 0;
    for (const term of rows[i].terms) value += term.coefficient * final[term.dof];
    maxDivergence = Math.max(maxDivergence, Math.abs(value));
  }
  for (const row of contacts) {
    let value = 0;
    for (const term of row.terms) value += term.coefficient * final[term.dof];
    maxSlip = Math.max(maxSlip, Math.abs(value));
  }
  let fluidImpulseX = 0, fluidImpulseY = 0, kineticBefore = 0, kineticAfter = 0;
  let fluidYInertiaArea = 0;
  for (let dof = 0; dof < masses.length; dof++) {
    if (dof < diskX) {
      fluidImpulseX += impulse[dof] * directionX[dof];
      fluidImpulseY += impulse[dof] * directionY[dof];
      fluidYInertiaArea += masses[dof] * directionY[dof] ** 2 / (rho * depth);
    }
    kineticBefore += 0.5 * masses[dof] * initial[dof] ** 2;
    kineticAfter += 0.5 * masses[dof] * final[dof] ** 2;
  }
  return { dx, ratio, phaseX, phaseY, coupling, faceMass, ...(pressureMoment === 'constant' ? {} : { pressureMoment }),
    wetCells, cutCells, interfaceFaces, fluidYInertiaArea,
    displacedArea, areaRelativeError: (displacedArea - Math.PI * radius * radius) / (Math.PI * radius * radius),
    maximumFaceMismatch, bodyVelocityY: final[diskY], bodyImpulseY: impulse[diskY],
    horizontalMomentumResidual: impulse[diskX] + fluidImpulseX - wallImpulseX,
    verticalMomentumResidual: impulse[diskY] + fluidImpulseY - wallImpulseY,
    maxDivergence, maxSlip, relativeResidual, kineticBefore, kineticAfter, iterations };
}
if (process.argv[3] === '--pressure-moment') {
  const cases = [0.02, 0.01, 0.005].flatMap(dx => [0, 0.25].flatMap(phaseY =>
    ['aperture', 'dual'].flatMap(faceMass => ['constant', 'linear-y']
      .map(pressureMoment => solve(dx, 1, 0, phaseY, 'substitute', faceMass, pressureMoment)))));
  for (const item of cases) {
    assert.ok(Number.isFinite(item.bodyVelocityY) && Number.isFinite(item.verticalMomentumResidual)
      && Number.isFinite(item.maxDivergence));
  }
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ kind: 'rf24-cut-cell-pressure-moment',
    verdict: cases.some(item => Math.abs(item.verticalMomentumResidual) >= 1e-8) ? 'nonconservative' : 'conservative', cases,
    scope: 'One-step diagnostic: linear-y pressure reconstruction on body arc only; deliberately omits its reciprocal fluid-face correction. Not a candidate for integration.' }, null, 2) + '\n');
  console.log(JSON.stringify(cases.filter(item => item.dx === 0.01 && item.phaseY === 0.25)
    .map(item => ({ faceMass: item.faceMass, pressureMoment: item.pressureMoment ?? 'constant',
      bodyVelocityY: item.bodyVelocityY, momentumResidualY: item.verticalMomentumResidual,
      relativeResidual: item.relativeResidual }))));
  process.exit(0);
}
const cases = [0.04, 0.02, 0.01].flatMap(dx => [0.5, 1, 2].map(ratio => solve(dx, ratio)));
const substituted = [0.04, 0.02, 0.01].map(dx => solve(dx, 1, 0, 0, 'substitute'));
const dualNeutral = [0.04, 0.02, 0.01].flatMap(dx => ['substitute', 'contact']
  .map(coupling => solve(dx, 1, 0, 0, coupling, 'dual')));
const dualDensity = [0.04, 0.02, 0.01].flatMap(dx => [0.5, 1, 2]
  .map(ratio => solve(dx, ratio, 0, 0, 'substitute', 'dual')));
const shiftedNeutral = [0.02, 0.01].flatMap(dx => [[0, 0], [0.25, 0], [0, 0.25], [0.25, 0.25]]
  .flatMap(([phaseX, phaseY]) => [solve(dx, 1, phaseX, phaseY),
    solve(dx, 1, phaseX, phaseY, 'substitute')]));
const dualShiftedNeutral = [0.02, 0.01].flatMap(dx => [[0, 0], [0.25, 0], [0, 0.25], [0.25, 0.25]]
  .map(([phaseX, phaseY]) => solve(dx, 1, phaseX, phaseY, 'substitute', 'dual')));
const fineDualNeutral = [0, 0.25].map(phaseY => solve(0.005, 1, 0, phaseY, 'substitute', 'dual'));
const report = { kind: 'rf24-cut-cell-hydrostatic', parameters: { rho, g, dt, depth, radius },
  cases, substituted, dualNeutral, dualDensity, shiftedNeutral, dualShiftedNeutral,
  fineDualNeutral,
  scope: 'One f64 2D step, analytic face apertures and numerically integrated cut volumes; no advection, rotations, GPU or backend.' };
for (const result of [...cases, ...substituted, ...dualNeutral, ...dualDensity,
  ...shiftedNeutral, ...dualShiftedNeutral, ...fineDualNeutral]) {
  assert.ok(Math.abs(result.areaRelativeError) < 1e-7);
  assert.ok(result.maximumFaceMismatch < 1e-12);
  assert.ok(Math.abs(result.horizontalMomentumResidual) < 1e-8);
  assert.ok(Math.abs(result.verticalMomentumResidual) < 1e-8);
  assert.ok(result.maxDivergence < 1e-7 && result.maxSlip < 1e-8);
  assert.ok(result.kineticAfter <= result.kineticBefore + 1e-8);
}
for (const dx of [0.04, 0.02, 0.01]) {
  assert.ok(dualDensity.find(value => value.dx === dx && value.ratio === 0.5).bodyVelocityY > 0);
  assert.ok(dualDensity.find(value => value.dx === dx && value.ratio === 2).bodyVelocityY < 0);
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ kind: report.kind,
  centered: cases.map(value => ({ dx: value.dx, ratio: value.ratio,
    bodyVelocityY: value.bodyVelocityY })),
  substituted: substituted.map(value => ({ dx: value.dx, bodyVelocityY: value.bodyVelocityY })),
  dualNeutral: dualNeutral.map(value => ({ dx: value.dx, coupling: value.coupling,
    bodyVelocityY: value.bodyVelocityY, fluidYInertiaArea: value.fluidYInertiaArea })),
  dualDensity: dualDensity.map(value => ({ dx: value.dx, ratio: value.ratio,
    bodyVelocityY: value.bodyVelocityY })),
  dualShiftedNeutral: dualShiftedNeutral.map(value => ({ dx: value.dx,
    phaseX: value.phaseX, phaseY: value.phaseY, bodyVelocityY: value.bodyVelocityY })),
  fineDualNeutral: fineDualNeutral.map(value => ({ dx: value.dx,
    phaseY: value.phaseY, bodyVelocityY: value.bodyVelocityY,
    iterations: value.iterations })),
  shiftedNeutral: shiftedNeutral.map(value => ({ dx: value.dx, phaseX: value.phaseX,
    phaseY: value.phaseY, coupling: value.coupling, bodyVelocityY: value.bodyVelocityY })) }));
