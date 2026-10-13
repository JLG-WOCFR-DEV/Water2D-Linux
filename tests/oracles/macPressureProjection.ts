/** Bounded f64 pressure-projection oracle for the RF-21 density pass.
 * Pressure lives at cell centers, velocity on faces. Air has zero gauge
 * pressure; solid faces have zero normal velocity. Cell classification is an
 * explicit input so a particle splat cannot silently define the free surface.
 * This is not the nodal MLS-MPM product backend.
 */

export const enum CellKind { Air = 0, Fluid = 1, Solid = 2 }

export interface MacProjectionInput {
  readonly width: number;
  readonly height: number;
  readonly dx: number;
  readonly dt: number;
  readonly density: number;
  readonly cells: Uint8Array;
  /** Horizontal velocity at vertical faces, (width+1) × height. */
  readonly u: Float64Array;
  /** Vertical velocity at horizontal faces, width × (height+1). */
  readonly v: Float64Array;
  /** Required divergence in s^-1 at fluid cells; zero for pure projection. */
  readonly targetDivergence: Float64Array;
  readonly maxIterations?: number;
  readonly tolerance?: number;
}

export interface MacProjectionResult {
  readonly pressure: Float64Array;
  readonly u: Float64Array;
  readonly v: Float64Array;
  readonly iterations: number;
  readonly relativeResidual: number;
  readonly maxDivergenceError: number;
  readonly freeSurfaceFlux: number;
  readonly targetVolumeRate: number;
}

const finite = (value: number, name: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
};

export function projectMacPressure(input: MacProjectionInput): MacProjectionResult {
  const { width, height, dx, dt, density, cells, targetDivergence } = input;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 3 || height < 3 || width > 64 || height > 64) {
    throw new RangeError('MAC grid dimensions must be integers in [3, 64]');
  }
  const count = width * height;
  if (cells.length !== count || targetDivergence.length !== count
    || input.u.length !== (width + 1) * height || input.v.length !== width * (height + 1)) {
    throw new RangeError('MAC buffer lengths do not match grid dimensions');
  }
  if (finite(dx, 'dx') <= 0 || finite(dt, 'dt') <= 0 || finite(density, 'density') <= 0) {
    throw new RangeError('MAC dimensions, timestep and density must be positive');
  }
  const maxIterations = input.maxIterations ?? Math.min(4 * count, 4096);
  const tolerance = input.tolerance ?? 1e-10;
  if (!Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 16384
    || finite(tolerance, 'tolerance') <= 0 || tolerance >= 1) {
    throw new RangeError('Invalid MAC solver bound or tolerance');
  }
  for (let cell = 0; cell < count; cell++) {
    if (cells[cell] > CellKind.Solid) throw new RangeError(`Invalid MAC cell ${cell}`);
    finite(targetDivergence[cell], `targetDivergence[${cell}]`);
    if (cells[cell] !== CellKind.Fluid && targetDivergence[cell] !== 0) {
      throw new RangeError(`MAC target on non-fluid cell ${cell}`);
    }
  }
  for (let face = 0; face < input.u.length; face++) finite(input.u[face], `u[${face}]`);
  for (let face = 0; face < input.v.length; face++) finite(input.v[face], `v[${face}]`);

  const index = (x: number, y: number) => y * width + x;
  const kind = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height
    ? CellKind.Solid : cells[index(x, y)];
  const fluid = Array.from({ length: count }, (_, cell) => cell).filter(cell => cells[cell] === CellKind.Fluid);
  if (!fluid.length) throw new RangeError('MAC projection requires fluid cells');

  // Every pressure component needs a free surface to fix its pressure gauge.
  const seen = new Uint8Array(count);
  for (const start of fluid) {
    if (seen[start]) continue;
    seen[start] = 1;
    const queue = [start];
    let hasAirBoundary = false;
    for (let head = 0; head < queue.length; head++) {
      const cell = queue[head], x = cell % width, y = Math.floor(cell / width);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const neighbor = kind(nx, ny);
        if (neighbor === CellKind.Air) hasAirBoundary = true;
        if (neighbor !== CellKind.Fluid) continue;
        const slot = index(nx, ny);
        if (!seen[slot]) { seen[slot] = 1; queue.push(slot); }
      }
    }
    if (!hasAirBoundary) throw new RangeError('Closed fluid component needs a separate pressure gauge');
  }

  const u = Float64Array.from(input.u), v = Float64Array.from(input.v);
  const uIndex = (x: number, y: number) => y * (width + 1) + x;
  const vIndex = (x: number, y: number) => y * width + x;
  for (let y = 0; y < height; y++) for (let x = 0; x <= width; x++) {
    if (kind(x - 1, y) === CellKind.Solid || kind(x, y) === CellKind.Solid) {
      if (Math.abs(u[uIndex(x, y)]) > 1e-12) throw new RangeError('Nonzero normal velocity through solid face');
      u[uIndex(x, y)] = 0;
    }
  }
  for (let y = 0; y <= height; y++) for (let x = 0; x < width; x++) {
    if (kind(x, y - 1) === CellKind.Solid || kind(x, y) === CellKind.Solid) {
      if (Math.abs(v[vIndex(x, y)]) > 1e-12) throw new RangeError('Nonzero normal velocity through solid face');
      v[vIndex(x, y)] = 0;
    }
  }
  const divergence = (cell: number) => {
    const x = cell % width, y = Math.floor(cell / width);
    return (u[uIndex(x + 1, y)] - u[uIndex(x, y)]
      + v[vIndex(x, y + 1)] - v[vIndex(x, y)]) / dx;
  };
  const b = new Float64Array(count), pressure = new Float64Array(count);
  const residual = new Float64Array(count), direction = new Float64Array(count);
  const applied = new Float64Array(count);
  const scale = density * dx * dx / dt;
  for (const cell of fluid) {
    b[cell] = scale * (targetDivergence[cell] - divergence(cell));
    residual[cell] = b[cell];
    direction[cell] = b[cell];
  }
  const multiply = (source: Float64Array, destination: Float64Array) => {
    for (const cell of fluid) {
      const x = cell % width, y = Math.floor(cell / width);
      let sum = 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const neighbor = kind(nx, ny);
        if (neighbor === CellKind.Solid) continue;
        sum += source[cell];
        if (neighbor === CellKind.Fluid) sum -= source[index(nx, ny)];
      }
      destination[cell] = sum;
    }
  };
  const dot = (a: Float64Array, bVector: Float64Array) => fluid.reduce(
    (sum, cell) => sum + a[cell] * bVector[cell], 0);
  const initialNormSquared = dot(b, b);
  let residualSquared = initialNormSquared, iterations = 0;
  for (; iterations < maxIterations && Math.sqrt(residualSquared / initialNormSquared) > tolerance; iterations++) {
    multiply(direction, applied);
    const denominator = dot(direction, applied);
    if (!Number.isFinite(denominator) || denominator <= 0) throw new RangeError('MAC pressure operator is not positive definite');
    const alpha = residualSquared / denominator;
    for (const cell of fluid) {
      pressure[cell] += alpha * direction[cell];
      residual[cell] -= alpha * applied[cell];
    }
    const nextSquared = dot(residual, residual);
    const beta = nextSquared / residualSquared;
    for (const cell of fluid) direction[cell] = residual[cell] + beta * direction[cell];
    residualSquared = nextSquared;
  }
  // Recompute the true residual; the CG recurrence alone can hide roundoff.
  multiply(pressure, applied);
  const actualResidualSquared = fluid.reduce((sum, cell) => sum + (b[cell] - applied[cell]) ** 2, 0);
  const relativeResidual = initialNormSquared === 0 ? 0
    : Math.sqrt(actualResidualSquared / initialNormSquared);
  if (relativeResidual > tolerance) throw new RangeError('MAC pressure solve did not converge');

  const velocityScale = dt / (density * dx);
  for (let y = 0; y < height; y++) for (let x = 1; x < width; x++) {
    const left = kind(x - 1, y), right = kind(x, y);
    if (left === CellKind.Solid || right === CellKind.Solid
      || (left !== CellKind.Fluid && right !== CellKind.Fluid)) continue;
    u[uIndex(x, y)] -= velocityScale * (pressure[index(x, y)] - pressure[index(x - 1, y)]);
  }
  for (let y = 1; y < height; y++) for (let x = 0; x < width; x++) {
    const bottom = kind(x, y - 1), top = kind(x, y);
    if (bottom === CellKind.Solid || top === CellKind.Solid
      || (bottom !== CellKind.Fluid && top !== CellKind.Fluid)) continue;
    v[vIndex(x, y)] -= velocityScale * (pressure[index(x, y)] - pressure[index(x, y - 1)]);
  }
  let maxDivergenceError = 0, freeSurfaceFlux = 0, targetVolumeRate = 0;
  for (const cell of fluid) {
    const x = cell % width, y = Math.floor(cell / width);
    maxDivergenceError = Math.max(maxDivergenceError,
      Math.abs(divergence(cell) - targetDivergence[cell]));
    targetVolumeRate += targetDivergence[cell] * dx * dx;
    if (kind(x - 1, y) === CellKind.Air) freeSurfaceFlux -= u[uIndex(x, y)] * dx;
    if (kind(x + 1, y) === CellKind.Air) freeSurfaceFlux += u[uIndex(x + 1, y)] * dx;
    if (kind(x, y - 1) === CellKind.Air) freeSurfaceFlux -= v[vIndex(x, y)] * dx;
    if (kind(x, y + 1) === CellKind.Air) freeSurfaceFlux += v[vIndex(x, y + 1)] * dx;
  }
  return { pressure, u, v, iterations, relativeResidual,
    maxDivergenceError, freeSurfaceFlux, targetVolumeRate };
}
