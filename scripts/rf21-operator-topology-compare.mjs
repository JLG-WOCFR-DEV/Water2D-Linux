#!/usr/bin/env node
// RF-21 bounded f64 comparison: identical measured mask/RHS, unit masses,
// no walls, nodal diagonal coupling versus independent face-flux coupling.
// This is a spectral diagnosis, not an MPM/MAC transfer or performance result.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath || process.argv.length !== 4) {
  throw Error('Usage: rf21-operator-topology-compare.mjs GPU_JSON OUTPUT_JSON');
}
const source = JSON.parse(await readFile(inputPath, 'utf8'));
const snapshots = source.largePreparations?.map(item => ({
  particleCount: item.particleCount, gpu: item.fullStep, data: item.fullStep?.operatorInput,
}));
if (!snapshots?.length || snapshots.some(item => !item.data)) {
  throw Error('Input must contain the measured large-step GPU operator inputs');
}

function decode(base64, count, kind) {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length !== count * 4) throw RangeError(`Invalid ${kind} byte length`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: count }, (_, index) => kind === 'mask'
    ? view.getUint32(index * 4, true) : view.getFloat32(index * 4, true));
}

function solve(mask, rhs, width, height, dx, topology, measured = null,
  maxIterations = 1024) {
  const cells = width * height, scale = 1 / (dx * dx);
  const preconditioned = topology === 'measured-nodal-jacobi';
  const measuredNodal = topology === 'measured-nodal' || preconditioned;
  const b = Float64Array.from(rhs, (value, cell) => mask[cell] ? value : 0);
  const pressure = new Float64Array(cells), residual = Float64Array.from(b);
  const direction = Float64Array.from(b), product = new Float64Array(cells);
  const applied = new Float64Array(cells);
  const nodeWidth = width + 1, nodeHeight = height + 1;
  const nodeCount = nodeWidth * nodeHeight;
  const nodeX = measuredNodal ? new Float64Array(nodeCount) : null;
  const nodeY = measuredNodal ? new Float64Array(nodeCount) : null;
  const inverseX = measuredNodal ? new Float64Array(nodeCount) : null;
  const inverseY = measuredNodal ? new Float64Array(nodeCount) : null;
  const jacobiInverse = preconditioned ? new Float64Array(cells) : null;
  const z = preconditioned ? new Float64Array(cells) : null;
  let zeroDiagonalCells = 0;
  if (measured) {
    const { mass, origin, walls } = measured;
    if (mass.length !== nodeCount || origin.length !== 2 || !walls) {
      throw RangeError('Measured nodal mass or wall geometry is incomplete');
    }
    for (let y = 0; y < nodeHeight; y++) for (let x = 0; x < nodeWidth; x++) {
      const node = y * nodeWidth + x;
      const px = origin[0] + x * dx, py = origin[1] + y * dx;
      const wallZone = py <= walls.max[1] + dx;
      const lockedX = wallZone && (Math.abs(px - walls.min[0]) <= dx
        || Math.abs(px - walls.max[0]) <= dx);
      const lockedY = wallZone && (Math.abs(py - walls.min[1]) <= dx
        || !walls.openTop && Math.abs(py - walls.max[1]) <= dx);
      if (mass[node] > 1e-12) {
        inverseX[node] = lockedX ? 0 : 1 / mass[node];
        inverseY[node] = lockedY ? 0 : 1 / mass[node];
      }
    }
    if (preconditioned) {
      const coefficientSquared = (0.5 / dx) ** 2;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const cell = y * width + x;
        if (!mask[cell]) continue;
        const ll = y * nodeWidth + x, lr = ll + 1, ul = ll + nodeWidth, ur = ul + 1;
        const diagonal = coefficientSquared * [ll, lr, ul, ur].reduce((sum, node) =>
          sum + inverseX[node] + inverseY[node], 0);
        if (!(diagonal > 0)) {
          if (Math.abs(b[cell]) > 1e-8) {
            throw RangeError(`Nonzero RHS on null pressure row ${cell}`);
          }
          zeroDiagonalCells++;
          continue;
        }
        jacobiInverse[cell] = 1 / diagonal;
        z[cell] = residual[cell] * jacobiInverse[cell];
        direction[cell] = z[cell];
      }
    }
  }
  const multiply = (from, into) => {
    if (measuredNodal) {
      const half = 0.5 / dx;
      for (let y = 0; y < nodeHeight; y++) for (let x = 0; x < nodeWidth; x++) {
        const node = y * nodeWidth + x;
        const lowerLeft = x > 0 && y > 0 ? from[(y - 1) * width + x - 1] : 0;
        const lowerRight = x < width && y > 0 ? from[(y - 1) * width + x] : 0;
        const upperLeft = x > 0 && y < height ? from[y * width + x - 1] : 0;
        const upperRight = x < width && y < height ? from[y * width + x] : 0;
        nodeX[node] = half * (lowerLeft + upperLeft - lowerRight - upperRight)
          * inverseX[node];
        nodeY[node] = half * (lowerLeft + lowerRight - upperLeft - upperRight)
          * inverseY[node];
      }
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const cell = y * width + x;
        if (!mask[cell]) { into[cell] = 0; continue; }
        const ll = y * nodeWidth + x, lr = ll + 1, ul = ll + nodeWidth, ur = ul + 1;
        into[cell] = half * (nodeX[lr] + nodeX[ur] - nodeX[ll] - nodeX[ul]
          + nodeY[ul] + nodeY[ur] - nodeY[ll] - nodeY[lr]);
      }
      return;
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      if (!mask[cell]) { into[cell] = 0; continue; }
      if (topology === 'nodal') {
        // D M^-1 D^T with unit vertex masses: only diagonal neighbours.
        const diagonal = (x > 0 && y > 0 ? from[cell - width - 1] : 0)
          + (x + 1 < width && y > 0 ? from[cell - width + 1] : 0)
          + (x > 0 && y + 1 < height ? from[cell + width - 1] : 0)
          + (x + 1 < width && y + 1 < height ? from[cell + width + 1] : 0);
        into[cell] = scale * (2 * from[cell] - 0.5 * diagonal);
      } else {
        // D M_face^-1 D^T with unit, independent face masses.
        const axial = (x > 0 ? from[cell - 1] : 0)
          + (x + 1 < width ? from[cell + 1] : 0)
          + (y > 0 ? from[cell - width] : 0)
          + (y + 1 < height ? from[cell + width] : 0);
        into[cell] = scale * (4 * from[cell] - axial);
      }
    }
  };
  const dot = (left, right) => {
    let sum = 0;
    for (let cell = 0; cell < cells; cell++) sum += left[cell] * right[cell];
    return sum;
  };
  const initialSquared = dot(b, b);
  if (!(initialSquared > 0)) throw RangeError('Measured RHS is empty');
  let squared = initialSquared, rho = preconditioned ? dot(residual, z) : initialSquared;
  let iterations = 0;
  const checkpoints = [];
  const started = performance.now();
  for (; iterations < maxIterations; iterations++) {
    multiply(direction, product);
    const denominator = dot(direction, product);
    if (!(denominator > 0) || !Number.isFinite(denominator)) {
      throw RangeError(`${topology} lost positive definiteness at ${iterations}`);
    }
    const alpha = rho / denominator;
    for (let cell = 0; cell < cells; cell++) {
      pressure[cell] += alpha * direction[cell];
      residual[cell] -= alpha * product[cell];
    }
    const nextSquared = dot(residual, residual);
    if (preconditioned) {
      for (let cell = 0; cell < cells; cell++) z[cell] = residual[cell] * jacobiInverse[cell];
    }
    const nextRho = preconditioned ? dot(residual, z) : nextSquared;
    const beta = nextRho / rho;
    for (let cell = 0; cell < cells; cell++) {
      direction[cell] = (preconditioned ? z[cell] : residual[cell])
        + beta * direction[cell];
    }
    squared = nextSquared; rho = nextRho;
    if ([64, 128, 256, 512, 1024, 2048, 4096].includes(iterations + 1)) {
      checkpoints.push({ iteration: iterations + 1,
        recurrenceRelativeResidual: Math.sqrt(squared / initialSquared) });
    }
    if (Math.sqrt(squared / initialSquared) <= 1e-5) { iterations++; break; }
  }
  const elapsedMs = performance.now() - started;
  multiply(pressure, applied);
  let trueSquared = 0;
  for (let cell = 0; cell < cells; cell++) trueSquared += (b[cell] - applied[cell]) ** 2;
  return { topology, iterations,
    zeroDiagonalCells,
    convergedRecurrence: Math.sqrt(squared / initialSquared) <= 1e-5,
    recurrenceRelativeResidual: Math.sqrt(squared / initialSquared),
    trueRelativeResidual: Math.sqrt(trueSquared / initialSquared),
    elapsedMs, checkpoints };
}

const cases = [];
for (const { particleCount, gpu, data } of snapshots) {
  const { cellWidth: width, cellHeight: height, dx } = data;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8
    || !(dx > 0)) throw RangeError('Invalid measured grid geometry');
  const count = width * height;
  const mask = decode(data.maskU32Base64, count, 'mask');
  const rhs = decode(data.rhsF32Base64, count, 'rhs');
  if (mask.some(value => value !== 0 && value !== 1)
    || rhs.some(value => !Number.isFinite(value))) {
    throw RangeError('Invalid measured mask/RHS');
  }
  const fluidCells = mask.reduce((sum, value) => sum + value, 0);
  if (fluidCells !== particleCount) throw RangeError('Unexpected fluid occupancy');
  let constantDot = 0, checkerDot = 0, squared = 0;
  for (let cell = 0; cell < count; cell++) if (mask[cell]) {
    const value = rhs[cell];
    squared += value * value;
    constantDot += value;
    checkerDot += value * ((cell % width + Math.floor(cell / width)) % 2 ? -1 : 1);
  }
  const norm = Math.sqrt(squared * fluidCells);
  const nodal = solve(mask, rhs, width, height, dx, 'nodal');
  const faces = solve(mask, rhs, width, height, dx, 'faces');
  const nodeMass = decode(data.nodeMassF32Base64,
    data.nodeWidth * data.nodeHeight, 'mass');
  if (data.nodeWidth !== width + 1 || data.nodeHeight !== height + 1
    || nodeMass.some(value => !Number.isFinite(value) || value < 0)) {
    throw RangeError('Invalid measured nodal masses');
  }
  const measured = { mass: nodeMass, origin: data.origin, walls: data.walls };
  const measuredNodal = solve(mask, rhs, width, height, dx, 'measured-nodal', measured,
    4096);
  const measuredJacobi = solve(mask, rhs, width, height, dx,
    'measured-nodal-jacobi', measured, 4096);
  const supportedMass = nodeMass.filter(value => value > 1e-12).sort((a, b) => a - b);
  cases.push({ particleCount, grid: [width, height], dx, fluidCells,
    rhsNorm: Math.sqrt(squared), constantCorrelation: constantDot / norm,
    checkerCorrelation: checkerDot / norm,
    nodalMass: { supportedNodes: supportedMass.length,
      minimum: supportedMass[0], median: supportedMass[Math.floor(supportedMass.length / 2)],
      maximum: supportedMass.at(-1) },
    gpuNodal: { iterations: gpu.iterations,
      trueRelativeResidual: gpu.trueRelativeResidual, accepted: gpu.accepted },
    f64UnitMass: { nodal, faces }, f64MeasuredMass: measuredNodal,
    f64MeasuredMassJacobi: measuredJacobi });
}
const report = { scope: 'same measured GPU mask and RHS; f64 unit-mass and captured-mass operators',
  caveat: 'face-centered P2G/G2P, variable face masses and GPU cost not compared; f64 measured nodal operator uses captured masses and wall geometry',
  cases };
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ output: outputPath, cases }));
