#!/usr/bin/env node
// RF-21 bounded f64 Galerkin V-cycle prototype on captured GPU pressure data.
// Original checkerboard parity remains separate at every aggregation level.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';

const [inputPath, outputPath, dumpFlag, dumpPath] = process.argv.slice(2);
if (!inputPath || !outputPath || ![4, 6].includes(process.argv.length)
  || process.argv.length === 6 && (dumpFlag !== '--dump-hierarchy' || !dumpPath)) {
  throw Error('Usage: rf21-multilevel-prototype.mjs GPU_JSON OUTPUT_JSON [--dump-hierarchy OUTPUT_JSON]');
}
const source = JSON.parse(await readFile(inputPath, 'utf8'));
const encode = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength).toString('base64');

function decode(base64, count, integer = false) {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length !== count * 4) throw RangeError('Captured buffer length mismatch');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: count }, (_, index) => integer
    ? view.getUint32(index * 4, true) : view.getFloat32(index * 4, true));
}

function multiply(matrix, x, out) {
  const { offsets, columns, values, size } = matrix;
  for (let row = 0; row < size; row++) {
    let sum = 0;
    for (let slot = offsets[row]; slot < offsets[row + 1]; slot++) {
      sum += values[slot] * x[columns[slot]];
    }
    out[row] = sum;
  }
}

function compress(rows, x, y, parity, width, height) {
  const size = rows.length, offsets = new Int32Array(size + 1);
  for (let row = 0; row < size; row++) offsets[row + 1] = offsets[row] + rows[row].size;
  const columns = new Int32Array(offsets[size]);
  const values = new Float64Array(offsets[size]);
  const diagonal = new Float64Array(size);
  for (let row = 0; row < size; row++) {
    let slot = offsets[row];
    for (const [column, value] of [...rows[row]].sort((a, b) => a[0] - b[0])) {
      columns[slot] = column; values[slot] = value;
      if (column === row) diagonal[row] = value;
      slot++;
    }
    if (!(diagonal[row] > 0)) throw RangeError('Non-positive pressure diagonal at ' + row);
  }
  return { size, width, height, x, y, parity, offsets, columns, values, diagonal };
}

function firstLevel(data) {
  const width = data.cellWidth, height = data.cellHeight;
  const nodeWidth = width + 1, nodeHeight = height + 1, cellCount = width * height;
  if (data.nodeWidth !== nodeWidth || data.nodeHeight !== nodeHeight || !(data.dx > 0)) {
    throw RangeError('Invalid captured geometry');
  }
  const mask = decode(data.maskU32Base64, cellCount, true);
  const rhsFull = decode(data.rhsF32Base64, cellCount);
  const mass = decode(data.nodeMassF32Base64, nodeWidth * nodeHeight);
  const inverseX = new Float64Array(mass.length), inverseY = new Float64Array(mass.length);
  const { origin, walls, dx } = data;
  for (let y = 0; y < nodeHeight; y++) for (let x = 0; x < nodeWidth; x++) {
    const node = y * nodeWidth + x, m = mass[node];
    if (m <= 1e-12) continue;
    const px = origin[0] + x * dx, py = origin[1] + y * dx;
    const wallZone = py <= walls.max[1] + dx;
    const lockedX = wallZone && (Math.abs(px - walls.min[0]) <= dx
      || Math.abs(px - walls.max[0]) <= dx);
    const lockedY = wallZone && (Math.abs(py - walls.min[1]) <= dx
      || !walls.openTop && Math.abs(py - walls.max[1]) <= dx);
    inverseX[node] = lockedX ? 0 : 1 / m;
    inverseY[node] = lockedY ? 0 : 1 / m;
  }
  // D M^-1 D^T assembled from four cell coefficients at each MPM node.
  const coefficients = new Float64Array(cellCount * 9);
  const halfSquared = (0.5 / dx) ** 2;
  for (let y = 0; y < nodeHeight; y++) for (let x = 0; x < nodeWidth; x++) {
    const node = y * nodeWidth + x, ix = inverseX[node], iy = inverseY[node];
    if (ix === 0 && iy === 0) continue;
    const adjacent = [];
    for (const [cx, cy, sx, sy] of [
      [x - 1, y - 1, 1, 1], [x, y - 1, -1, 1],
      [x - 1, y, 1, -1], [x, y, -1, -1],
    ]) {
      if (cx >= 0 && cy >= 0 && cx < width && cy < height
        && mask[cy * width + cx]) adjacent.push({ x: cx, y: cy, sx, sy });
    }
    for (const row of adjacent) for (const column of adjacent) {
      const slot = (column.y - row.y + 1) * 3 + column.x - row.x + 1;
      coefficients[(row.y * width + row.x) * 9 + slot] += halfSquared
        * (row.sx * column.sx * ix + row.sy * column.sy * iy);
    }
  }
  const cellToRow = new Int32Array(cellCount).fill(-1);
  const xs = [], ys = [], parities = [], rhs = [];
  let zeroRows = 0;
  for (let cell = 0; cell < cellCount; cell++) {
    if (!mask[cell]) continue;
    if (!(coefficients[cell * 9 + 4] > 0)) {
      if (Math.abs(rhsFull[cell]) > 1e-8) throw RangeError('Nonzero RHS on null row ' + cell);
      zeroRows++;
      continue;
    }
    const x = cell % width, y = Math.floor(cell / width);
    cellToRow[cell] = xs.length;
    xs.push(x); ys.push(y); parities.push((x + y) & 1); rhs.push(rhsFull[cell]);
  }
  const rows = Array.from({ length: xs.length }, () => new Map());
  for (let row = 0; row < xs.length; row++) {
    const x = xs[row], y = ys[row], cell = y * width + x;
    for (let dy = -1; dy <= 1; dy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = x + ox, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const column = cellToRow[ny * width + nx];
      if (column < 0) continue;
      const value = coefficients[cell * 9 + (dy + 1) * 3 + ox + 1];
      if (value !== 0) rows[row].set(column, value);
    }
  }
  return { matrix: compress(rows, Int32Array.from(xs), Int32Array.from(ys),
    Uint8Array.from(parities), width, height), rhs: Float64Array.from(rhs), zeroRows,
    inverseX, inverseY, cellToRow };
}

function coarseLevel(fine, block = 2) {
  const width = Math.ceil(fine.width / block), height = Math.ceil(fine.height / block);
  const keys = new Map(), mapping = new Int32Array(fine.size);
  const xs = [], ys = [], parity = [];
  for (let row = 0; row < fine.size; row++) {
    const x = Math.floor(fine.x[row] / block), y = Math.floor(fine.y[row] / block);
    const classId = fine.parity[row], key = (y * width + x) * 2 + classId;
    let coarse = keys.get(key);
    if (coarse === undefined) {
      coarse = xs.length; keys.set(key, coarse);
      xs.push(x); ys.push(y); parity.push(classId);
    }
    mapping[row] = coarse;
  }
  const rows = Array.from({ length: xs.length }, () => new Map());
  for (let row = 0; row < fine.size; row++) {
    const coarseRow = mapping[row], target = rows[coarseRow];
    for (let slot = fine.offsets[row]; slot < fine.offsets[row + 1]; slot++) {
      const coarseColumn = mapping[fine.columns[slot]];
      target.set(coarseColumn, (target.get(coarseColumn) ?? 0) + fine.values[slot]);
    }
  }
  return { matrix: compress(rows, Int32Array.from(xs), Int32Array.from(ys),
    Uint8Array.from(parity), width, height), mapping };
}

function denseCholesky(matrix) {
  const n = matrix.size, a = new Float64Array(n * n), lower = new Float64Array(n * n);
  for (let row = 0; row < n; row++) {
    for (let slot = matrix.offsets[row]; slot < matrix.offsets[row + 1]; slot++) {
      a[row * n + matrix.columns[slot]] = matrix.values[slot];
    }
  }
  for (let row = 0; row < n; row++) for (let column = 0; column <= row; column++) {
    let sum = a[row * n + column];
    for (let k = 0; k < column; k++) sum -= lower[row * n + k] * lower[column * n + k];
    if (row === column) {
      if (!(sum > 0)) throw RangeError('Coarsest matrix is not SPD at ' + row);
      lower[row * n + column] = Math.sqrt(sum);
    } else lower[row * n + column] = sum / lower[column * n + column];
  }
  return rhs => {
    const intermediate = new Float64Array(n), result = new Float64Array(n);
    for (let row = 0; row < n; row++) {
      let sum = rhs[row];
      for (let column = 0; column < row; column++) {
        sum -= lower[row * n + column] * intermediate[column];
      }
      intermediate[row] = sum / lower[row * n + row];
    }
    for (let row = n - 1; row >= 0; row--) {
      let sum = intermediate[row];
      for (let column = row + 1; column < n; column++) {
        sum -= lower[column * n + row] * result[column];
      }
      result[row] = sum / lower[row * n + row];
    }
    return result;
  };
}

function hierarchy(finest, firstBlock = 2) {
  const levels = [{ matrix: finest }];
  while (levels.at(-1).matrix.size > 64) {
    const { matrix, mapping } = coarseLevel(levels.at(-1).matrix,
      levels.length === 1 ? firstBlock : 2);
    if (matrix.size >= levels.at(-1).matrix.size) throw RangeError('Coarsening stalled');
    levels.at(-1).mapping = mapping;
    levels.push({ matrix });
  }
  levels.at(-1).exactSolve = denseCholesky(levels.at(-1).matrix);
  return levels;
}

function vCycle(levels, index, rhs, sweeps = 2) {
  const level = levels[index], matrix = level.matrix;
  if (level.exactSolve) return level.exactSolve(rhs);
  const x = new Float64Array(matrix.size), ax = new Float64Array(matrix.size);
  const smooth = () => {
    for (let sweep = 0; sweep < sweeps; sweep++) {
      multiply(matrix, x, ax);
      for (let row = 0; row < matrix.size; row++) {
        x[row] += 0.65 * (rhs[row] - ax[row]) / matrix.diagonal[row];
      }
    }
  };
  smooth();
  multiply(matrix, x, ax);
  const coarseRhs = new Float64Array(levels[index + 1].matrix.size);
  for (let row = 0; row < matrix.size; row++) {
    coarseRhs[level.mapping[row]] += rhs[row] - ax[row];
  }
  const correction = vCycle(levels, index + 1, coarseRhs, sweeps);
  for (let row = 0; row < matrix.size; row++) x[row] += correction[level.mapping[row]];
  smooth();
  return x;
}

function solvePcg(levels, rhs, sweeps = 2, maxIterations = 512) {
  const matrix = levels[0].matrix, n = matrix.size;
  const dot = (a, b) => {
    let sum = 0;
    for (let row = 0; row < n; row++) sum += a[row] * b[row];
    return sum;
  };
  const pressure = new Float64Array(n), residual = Float64Array.from(rhs);
  let z = vCycle(levels, 0, residual, sweeps), direction = Float64Array.from(z);
  const product = new Float64Array(n), actual = new Float64Array(n);
  const initialSquared = dot(rhs, rhs);
  let rho = dot(residual, z), squared = initialSquared, iterations = 0;
  if (!(rho > 0)) throw RangeError('Initial V-cycle is not positive');
  const started = performance.now();
  for (; iterations < maxIterations && Math.sqrt(squared / initialSquared) > 1e-5;
    iterations++) {
    multiply(matrix, direction, product);
    const denominator = dot(direction, product);
    if (!(denominator > 0)) throw RangeError('PCG lost positivity at ' + iterations);
    const alpha = rho / denominator;
    for (let row = 0; row < n; row++) {
      pressure[row] += alpha * direction[row];
      residual[row] -= alpha * product[row];
    }
    squared = dot(residual, residual);
    if (Math.sqrt(squared / initialSquared) <= 1e-5) { iterations++; break; }
    z = vCycle(levels, 0, residual, sweeps);
    const nextRho = dot(residual, z);
    if (!(nextRho > 0)) throw RangeError('V-cycle lost positivity at ' + iterations);
    const beta = nextRho / rho;
    for (let row = 0; row < n; row++) direction[row] = z[row] + beta * direction[row];
    rho = nextRho;
  }
  const elapsedMs = performance.now() - started;
  multiply(matrix, pressure, actual);
  let trueSquared = 0;
  for (let row = 0; row < n; row++) trueSquared += (rhs[row] - actual[row]) ** 2;
  return { sweeps, iterations, relativeResidual: Math.sqrt(squared / initialSquared),
    trueRelativeResidual: Math.sqrt(trueSquared / initialSquared), elapsedMs };
}

function verifyCapturedOperator(prepared, data) {
  const { matrix, inverseX, inverseY, cellToRow } = prepared;
  const width = data.cellWidth, height = data.cellHeight, nodeWidth = width + 1;
  const nodeHeight = height + 1, half = 0.5 / data.dx;
  const probe = Float64Array.from({ length: matrix.size }, (_, index) =>
    Math.sin(index * 0.123) + Math.cos(index * 0.071));
  const image = new Float64Array(matrix.size);
  multiply(matrix, probe, image);
  const full = new Float64Array(width * height);
  for (let cell = 0; cell < full.length; cell++) {
    if (cellToRow[cell] >= 0) full[cell] = probe[cellToRow[cell]];
  }
  const nodeX = new Float64Array(nodeWidth * nodeHeight);
  const nodeY = new Float64Array(nodeX.length);
  for (let y = 0; y < nodeHeight; y++) for (let x = 0; x < nodeWidth; x++) {
    const node = y * nodeWidth + x;
    const ll = x > 0 && y > 0 ? full[(y - 1) * width + x - 1] : 0;
    const lr = x < width && y > 0 ? full[(y - 1) * width + x] : 0;
    const ul = x > 0 && y < height ? full[y * width + x - 1] : 0;
    const ur = x < width && y < height ? full[y * width + x] : 0;
    nodeX[node] = half * (ll + ul - lr - ur) * inverseX[node];
    nodeY[node] = half * (ll + lr - ul - ur) * inverseY[node];
  }
  let largest = 0, error = 0, energy = 0, symmetryError = 0;
  for (let row = 0; row < matrix.size; row++) {
    const x = matrix.x[row], y = matrix.y[row];
    const ll = y * nodeWidth + x, lr = ll + 1, ul = ll + nodeWidth, ur = ul + 1;
    const expected = half * (nodeX[lr] + nodeX[ur] - nodeX[ll] - nodeX[ul]
      + nodeY[ul] + nodeY[ur] - nodeY[ll] - nodeY[lr]);
    largest = Math.max(largest, Math.abs(expected));
    error = Math.max(error, Math.abs(image[row] - expected));
    energy += probe[row] * image[row];
    for (let slot = matrix.offsets[row]; slot < matrix.offsets[row + 1]; slot++) {
      const column = matrix.columns[slot];
      let reverse = NaN;
      for (let other = matrix.offsets[column]; other < matrix.offsets[column + 1];
        other++) {
        if (matrix.columns[other] === row) { reverse = matrix.values[other]; break; }
      }
      symmetryError = Math.max(symmetryError, Math.abs(matrix.values[slot] - reverse));
    }
  }
  const relativeError = error / Math.max(largest, 1);
  if (!(energy > 0) || !Number.isFinite(symmetryError)
    || symmetryError > 1e-8 || relativeError > 1e-10) {
    throw RangeError('Galerkin source fails operator check: '
      + JSON.stringify({ energy, symmetryError, relativeError }));
  }
  return { energy, symmetryError, relativeError };
}

const cases = [], hierarchyDump = [];
for (const item of source.largePreparations ?? []) {
  const data = item.fullStep?.operatorInput;
  if (!data) throw Error('Captured GPU operator input is missing');
  const prepared = firstLevel(data);
  const verification = verifyCapturedOperator(prepared, data);
  const alternatives = [];
  for (const firstBlock of [2, 4]) {
    const levels = hierarchy(prepared.matrix, firstBlock);
    if (firstBlock === 4 && dumpPath) {
      const packedLevels = levels.map((level, index) => {
        const matrix = level.matrix;
        const result = { size: matrix.size,
          offsetsU32Base64: encode(Uint32Array.from(matrix.offsets)),
          columnsU32Base64: encode(Uint32Array.from(matrix.columns)),
          valuesF32Base64: encode(Float32Array.from(matrix.values)),
          diagonalF32Base64: encode(Float32Array.from(matrix.diagonal)) };
        if (index + 1 < levels.length) {
          const mapping = level.mapping, counts = new Uint32Array(levels[index + 1].matrix.size);
          for (const coarse of mapping) counts[coarse]++;
          const offsets = new Uint32Array(counts.length + 1);
          for (let coarse = 0; coarse < counts.length; coarse++) {
            offsets[coarse + 1] = offsets[coarse] + counts[coarse];
          }
          const next = Uint32Array.from(offsets);
          const fineRows = new Uint32Array(mapping.length);
          for (let row = 0; row < mapping.length; row++) {
            fineRows[next[mapping[row]]++] = row;
          }
          Object.assign(result, { mappingU32Base64: encode(Uint32Array.from(mapping)),
            restrictOffsetsU32Base64: encode(offsets),
            restrictFineRowsU32Base64: encode(fineRows) });
        } else {
          const inverse = new Float32Array(matrix.size * matrix.size);
          for (let column = 0; column < matrix.size; column++) {
            const basis = new Float64Array(matrix.size);
            basis[column] = 1;
            const solution = level.exactSolve(basis);
            for (let row = 0; row < matrix.size; row++) {
              inverse[row * matrix.size + column] = solution[row];
            }
          }
          result.inverseF32Base64 = encode(inverse);
        }
        return result;
      });
      const expected = vCycle(levels, 0, prepared.rhs, 1);
      hierarchyDump.push({ particles: item.particleCount,
        rhsF32Base64: encode(Float32Array.from(prepared.rhs)),
        expectedF32Base64: encode(Float32Array.from(expected)),
        levels: packedLevels });
    }
    const probeA = Float64Array.from({ length: prepared.matrix.size }, (_, index) =>
      Math.sin(index * 0.019) + Math.cos(index * 0.031));
    const probeB = Float64Array.from({ length: prepared.matrix.size }, (_, index) =>
      Math.sin(index * 0.053) - Math.cos(index * 0.011));
    const preA = vCycle(levels, 0, probeA), preB = vCycle(levels, 0, probeB);
    let aPreB = 0, bPreA = 0, preEnergy = 0;
    for (let row = 0; row < prepared.matrix.size; row++) {
      aPreB += probeA[row] * preB[row];
      bPreA += probeB[row] * preA[row];
      preEnergy += probeA[row] * preA[row];
    }
    const preSymmetry = Math.abs(aPreB - bPreA)
      / Math.max(1, Math.abs(aPreB), Math.abs(bPreA));
    if (!(preEnergy > 0) || preSymmetry > 1e-10) {
      throw RangeError('V-cycle is not an SPD preconditioner: '
        + JSON.stringify({ firstBlock, preEnergy, preSymmetry }));
    }
    const variants = [1, 2, 3].map(sweeps => solvePcg(levels, prepared.rhs, sweeps));
    const fineNonzeros = prepared.matrix.values.length;
    const totalNonzeros = levels.reduce((sum, level) => sum + level.matrix.values.length, 0);
    const workProxy = variants.map(result => ({ sweeps: result.sweeps,
      fineSpmvEquivalents: result.iterations
        * (1 + (2 * result.sweeps + 1) * totalNonzeros / fineNonzeros) }));
    const checkerPressure = Float64Array.from({ length: prepared.matrix.size }, (_, row) =>
      prepared.matrix.parity[row] ? -1 : 1);
    const checkerRhs = new Float64Array(checkerPressure.length);
    multiply(prepared.matrix, checkerPressure, checkerRhs);
    const checkerSolve = solvePcg(levels, checkerRhs, 2);
    alternatives.push({ firstBlock,
      levels: levels.map(level => ({ cells: level.matrix.size,
        nonzeros: level.matrix.values.length })),
      preconditionerCheck: { preEnergy, preSymmetry },
      variants, workProxy, checkerSolve });
  }
  cases.push({ particles: item.particleCount, grid: [data.cellWidth, data.cellHeight],
    activeCells: prepared.matrix.size, zeroRows: prepared.zeroRows,
    verification, alternatives,
    gpuNodal: { iterations: item.fullStep.iterations,
      trueRelativeResidual: item.fullStep.trueRelativeResidual,
      accepted: item.fullStep.accepted } });
}
const report = {
  scope: 'captured GPU mask/RHS/masses/walls, f64 Galerkin V-cycle PCG',
  smoother: 'one/two/three weighted Jacobi sweeps before and after each correction, weight 0.65',
  coarseSpace: 'piecewise constant 2x2 or initial 4x4 aggregates separated by original checkerboard parity',
  caveat: 'CPU prototype only; no GPU timing, transfer, 3D, body, surface or production acceptance',
  cases,
};
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n');
if (dumpPath) {
  await mkdir(dirname(dumpPath), { recursive: true });
  await writeFile(dumpPath, JSON.stringify({ cases: hierarchyDump }) + '\n');
}
console.log(JSON.stringify({ output: outputPath, cases }));
