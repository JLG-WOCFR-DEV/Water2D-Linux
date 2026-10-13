import { gatherMacFacesToCutCells2d, scatterCutCellsToMacFaces2d,
  type CutCellMacTransfer2dInput } from './cutCellMacTransfer2d';

/** Fixed-geometry f64 reference for one immersed body. Side/bottom walls are
 * fixed; top pressure is zero. No geometry, particle or surface advection. */
export interface CutCellBodyProjection2dInput {
  readonly cells: CutCellMacTransfer2dInput;
  readonly cellSize: number;
  readonly timeStep: number;
  readonly waterDensity: number;
  readonly gravity: number;
  readonly bodyMass: number;
  readonly bodyVelocity: readonly [number, number];
  /** Optional velocity state already remapped onto the current full MAC lattice. */
  readonly xFaceVelocity?: Float64Array;
  readonly yFaceVelocity?: Float64Array;
}

export interface CutCellBodyProjection2dResult {
  readonly cellVelocity: Float64Array;
  readonly xFaceVelocity: Float64Array;
  readonly yFaceVelocity: Float64Array;
  readonly bodyVelocity: readonly [number, number];
  readonly pressureImpulse: Float64Array;
  readonly relativeResidual: number;
  readonly iterations: number;
  readonly waterMass: number;
  readonly wallPressureImpulse: readonly [number, number];
  readonly wallClampImpulse: readonly [number, number];
  readonly bottomGravitySupportImpulse: number;
  /** MAC-water + body momentum change minus gravity and measured wall impulses. */
  readonly momentumResidual: readonly [number, number];
  readonly gatherMomentumResidual: readonly [number, number];
}

interface Face {
  axis: 'x' | 'y';
  index: number;
  low: number;
  high: number;
  a: number;
  b: number;
  area: number;
  initial: number;
}

const dot = (a: Float64Array, b: Float64Array): number => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

export function projectCutCellBody2d(input: CutCellBodyProjection2dInput): CutCellBodyProjection2dResult {
  const { cells, cellSize: dx, timeStep: dt, waterDensity: rho, gravity: g,
    bodyMass, bodyVelocity } = input;
  if (![dx, dt, rho, bodyMass].every(value => Number.isFinite(value) && value > 0)
    || !Number.isFinite(g) || g < 0 || bodyVelocity.length !== 2
    || !bodyVelocity.every(Number.isFinite)) {
    throw new RangeError('Invalid cut-cell body projection parameters');
  }
  const transfer = scatterCutCellsToMacFaces2d(cells);
  const nx = cells.cellWidth, ny = cells.cellHeight, count = nx * ny;
  if ((input.xFaceVelocity === undefined) !== (input.yFaceVelocity === undefined)
    || (input.xFaceVelocity && (input.xFaceVelocity.length !== transfer.xFaceMass.length
      || input.xFaceVelocity.some(value => !Number.isFinite(value))))
    || (input.yFaceVelocity && (input.yFaceVelocity.length !== transfer.yFaceMass.length
      || input.yFaceVelocity.some(value => !Number.isFinite(value))))) {
    throw new RangeError('Invalid remapped MAC velocity state');
  }
  const xVelocity = Float64Array.from(input.xFaceVelocity ?? transfer.xFaceVelocity);
  const yVelocity = Float64Array.from(input.yFaceVelocity ?? transfer.yFaceVelocity);
  let beforeX = bodyMass * bodyVelocity[0], beforeY = bodyMass * bodyVelocity[1];
  for (let i = 0; i < xVelocity.length; i++) beforeX += transfer.xFaceMass[i] * xVelocity[i];
  for (let i = 0; i < yVelocity.length; i++) beforeY += transfer.yFaceMass[i] * yVelocity[i];
  const faces: Face[] = [], bodyX = new Float64Array(count);
  const bodyY = new Float64Array(count), rhs = new Float64Array(count);
  const diagonal = new Float64Array(count);
  const bodyPreX = bodyVelocity[0], bodyPreY = bodyVelocity[1] - g * dt;
  let wallClampX = 0, wallClampY = 0, bottomMass = 0;
  const addFace = (axis: 'x' | 'y', index: number, low: number, high: number,
    distance: number, fullArea: number, mass: number, initial: number) => {
    const area = mass / rho;
    if (!(area >= 0) || area > fullArea + Math.max(1e-13, fullArea * 1e-9)) {
      throw new RangeError('MAC face mass exceeds its dual volume');
    }
    const solidArea = Math.max(0, fullArea - area);
    const a = -1 / distance, b = high < 0 ? 0 : 1 / distance;
    const body = axis === 'x' ? bodyX : bodyY;
    body[low] -= solidArea * a;
    if (high >= 0) body[high] -= solidArea * b;
    diagonal[low] += area * a * a / rho;
    if (high >= 0) diagonal[high] += area * b * b / rho;
    rhs[low] += area * initial * a;
    if (high >= 0) rhs[high] += area * initial * b;
    faces.push({ axis, index, low, high, a, b, area, initial });
  };
  for (let y = 0; y < ny; y++) for (let x = 0; x <= nx; x++) {
    const i = y * (nx + 1) + x;
    if (x === 0 || x === nx) {
      wallClampX -= transfer.xFaceMass[i] * xVelocity[i];
      xVelocity[i] = 0;
    } else {
      addFace('x', i, y * nx + x - 1, y * nx + x, dx, dx * dx,
        transfer.xFaceMass[i], xVelocity[i]);
    }
  }
  for (let y = 0; y <= ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * nx + x;
    if (y === 0) {
      bottomMass += transfer.yFaceMass[i];
      wallClampY -= transfer.yFaceMass[i] * yVelocity[i];
      yVelocity[i] = 0;
    } else {
      addFace('y', i, (y - 1) * nx + x, y === ny ? -1 : y * nx + x,
        y === ny ? dx / 2 : dx, y === ny ? dx * dx / 2 : dx * dx,
        transfer.yFaceMass[i], yVelocity[i] - g * dt);
    }
  }
  const active = new Uint8Array(count), parent = new Int32Array(count).fill(-1);
  const queue = new Int32Array(count);
  let tail = 0;
  for (let i = 0; i < count; i++) {
    if (cells.cellMass[i] > 1e-12) {
      active[i] = 1; parent[i] = i; queue[tail++] = i;
    }
    rhs[i] -= bodyX[i] * bodyPreX + bodyY[i] * bodyPreY;
    diagonal[i] += (bodyX[i] ** 2 + bodyY[i] ** 2) / bodyMass;
  }
  if (!tail) throw new RangeError('Cut-cell body projection needs water');
  // E copies a dry correction from its nearest wet cell; Eᵀ restricts the
  // residual, retaining a symmetric positive reduced pressure operator.
  for (let head = 0; head < tail; head++) {
    const cell = queue[head], x = cell % nx, y = Math.floor(cell / nx);
    const neighbors = [x > 0 ? cell - 1 : -1, x + 1 < nx ? cell + 1 : -1,
      y > 0 ? cell - nx : -1, y + 1 < ny ? cell + nx : -1];
    for (const neighbor of neighbors) if (neighbor >= 0 && parent[neighbor] < 0) {
      parent[neighbor] = parent[cell]; queue[tail++] = neighbor;
    }
  }
  const reducedDiagonal = new Float64Array(count);
  for (let i = 0; i < count; i++) reducedDiagonal[parent[i]] += diagonal[i];
  for (let i = 0; i < count; i++) {
    if (active[i] && !(reducedDiagonal[i] > 0)) throw new RangeError('Wet pressure cell has no support');
    if (!active[i]) reducedDiagonal[i] = 1;
  }
  const restrict = (full: Float64Array, reduced: Float64Array) => {
    reduced.fill(0);
    for (let i = 0; i < count; i++) reduced[parent[i]] += full[i];
  };
  const expand = (reduced: Float64Array, full: Float64Array) => {
    for (let i = 0; i < count; i++) full[i] = reduced[parent[i]];
  };
  const applyFull = (source: Float64Array, target: Float64Array) => {
    target.fill(0);
    for (const face of faces) {
      const gradient = face.a * source[face.low]
        + (face.high < 0 ? 0 : face.b * source[face.high]);
      const weighted = face.area * gradient / rho;
      target[face.low] += face.a * weighted;
      if (face.high >= 0) target[face.high] += face.b * weighted;
    }
    const jx = dot(bodyX, source) / bodyMass, jy = dot(bodyY, source) / bodyMass;
    for (let i = 0; i < count; i++) target[i] += bodyX[i] * jx + bodyY[i] * jy;
  };
  const expanded = new Float64Array(count), fullApplied = new Float64Array(count);
  const apply = (source: Float64Array, target: Float64Array) => {
    expand(source, expanded); applyFull(expanded, fullApplied);
    restrict(fullApplied, target);
  };
  const hydrostatic = Float64Array.from({ length: count }, (_, i) =>
    rho * g * (ny - Math.floor(i / nx) - 0.5) * dx * dt);
  applyFull(hydrostatic, fullApplied);
  const fullResidual = Float64Array.from(rhs, (value, i) => value - fullApplied[i]);
  const reducedRhs = new Float64Array(count), residual = new Float64Array(count);
  restrict(rhs, reducedRhs); restrict(fullResidual, residual);
  const rhsNorm = Math.sqrt(dot(reducedRhs, reducedRhs));
  const correction = new Float64Array(count), applied = new Float64Array(count);
  const preconditioned = Float64Array.from(residual, (value, i) => value / reducedDiagonal[i]);
  const direction = Float64Array.from(preconditioned);
  let rz = dot(residual, preconditioned), iterations = 0;
  while (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-8
    && iterations < (dx <= 0.005 ? 1024 : 512)) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0)) throw new RangeError('Cut-cell projection operator is not positive');
    const alpha = rz / denominator;
    for (let i = 0; i < count; i++) {
      correction[i] += alpha * direction[i];
      residual[i] -= alpha * applied[i];
      preconditioned[i] = residual[i] / reducedDiagonal[i];
    }
    const nextRz = dot(residual, preconditioned), beta = nextRz / rz;
    for (let i = 0; i < count; i++) direction[i] = preconditioned[i] + beta * direction[i];
    rz = nextRz; iterations++;
  }
  expand(correction, expanded);
  const pressureImpulse = Float64Array.from(hydrostatic, (value, i) => value + expanded[i]);
  applyFull(pressureImpulse, fullApplied);
  for (let i = 0; i < count; i++) fullResidual[i] = rhs[i] - fullApplied[i];
  restrict(fullResidual, residual);
  const relativeResidual = rhsNorm ? Math.sqrt(dot(residual, residual)) / rhsNorm : 0;
  if (!(relativeResidual < 1e-7)) throw new RangeError('Cut-cell pressure projection did not converge');
  const bodyAfter: readonly [number, number] = [
    bodyPreX + dot(bodyX, pressureImpulse) / bodyMass,
    bodyPreY + dot(bodyY, pressureImpulse) / bodyMass,
  ];
  for (const face of faces) {
    const gradient = face.a * pressureImpulse[face.low]
      + (face.high < 0 ? 0 : face.b * pressureImpulse[face.high]);
    const velocity = face.initial - gradient / rho;
    if (face.axis === 'x') xVelocity[face.index] = velocity;
    else yVelocity[face.index] = velocity;
  }
  const gathered = gatherMacFacesToCutCells2d(cells, transfer, xVelocity, yVelocity);
  let afterX = bodyMass * bodyAfter[0], afterY = bodyMass * bodyAfter[1];
  for (let i = 0; i < count; i++) {
    afterX += cells.cellMass[i] * gathered.cellVelocity[2 * i];
    afterY += cells.cellMass[i] * gathered.cellVelocity[2 * i + 1];
  }
  let wallPressureX = 0, wallPressureY = 0;
  for (let y = 0; y < ny; y++) {
    wallPressureX += dx * (pressureImpulse[y * nx] - pressureImpulse[y * nx + nx - 1]);
  }
  for (let x = 0; x < nx; x++) wallPressureY += dx * pressureImpulse[x];
  const bottomGravitySupportImpulse = bottomMass * g * dt;
  const gravityImpulse = -(transfer.waterMass + bodyMass) * g * dt;
  return { cellVelocity: gathered.cellVelocity, xFaceVelocity: xVelocity,
    yFaceVelocity: yVelocity, bodyVelocity: bodyAfter, pressureImpulse,
    relativeResidual, iterations, waterMass: transfer.waterMass,
    wallPressureImpulse: [wallPressureX, wallPressureY],
    wallClampImpulse: [wallClampX, wallClampY], bottomGravitySupportImpulse,
    momentumResidual: [afterX - beforeX - wallPressureX - wallClampX,
      afterY - beforeY - gravityImpulse - wallPressureY - wallClampY
        - bottomGravitySupportImpulse],
    gatherMomentumResidual: gathered.momentumResidual };
}
