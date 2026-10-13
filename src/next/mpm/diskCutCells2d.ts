import type { CutCellMacTransfer2dInput } from './cutCellMacTransfer2d';

/** Bounded f64 disk cut geometry for the CPU MAC/body reference.
 * Integrates the clipped circle chord; half-cell quadratures are reconciled
 * against the full cell mass and their raw error is returned to the caller.
 */
export interface DiskCutCells2dInput {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly cellSize: number;
  readonly origin: readonly [number, number];
  readonly center: readonly [number, number];
  readonly radius: number;
  readonly waterDensity: number;
}

export interface DiskCutCells2dResult {
  readonly cells: CutCellMacTransfer2dInput;
  readonly waterMass: number;
  readonly maximumRawPartitionError: number;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

const simpson = (a: number, b: number, fa: number, fm: number, fb: number): number =>
  (b - a) * (fa + 4 * fm + fb) / 6;

function integrate(f: (x: number) => number, a: number, b: number, tolerance: number): number {
  if (b <= a) return 0;
  const fa = f(a), fb = f(b), mid = (a + b) / 2, fm = f(mid);
  const recurse = (left: number, right: number, fLeft: number, fMid: number,
    fRight: number, whole: number, remaining: number, depth: number): number => {
    const middle = (left + right) / 2;
    const quarter = (left + middle) / 2, threeQuarter = (middle + right) / 2;
    const fQuarter = f(quarter), fThreeQuarter = f(threeQuarter);
    const first = simpson(left, middle, fLeft, fQuarter, fMid);
    const second = simpson(middle, right, fMid, fThreeQuarter, fRight);
    const correction = first + second - whole;
    if (depth === 0 || Math.abs(correction) <= 15 * remaining) {
      return first + second + correction / 15;
    }
    return recurse(left, middle, fLeft, fQuarter, fMid, first, remaining / 2, depth - 1)
      + recurse(middle, right, fMid, fThreeQuarter, fRight, second, remaining / 2, depth - 1);
  };
  return recurse(a, b, fa, fm, fb, simpson(a, b, fa, fm, fb), tolerance, 22);
}

export function diskCellWaterArea2d(x0: number, y0: number, x1: number, y1: number,
  cx: number, cy: number, radius: number): number {
  if (![x0, y0, x1, y1, cx, cy, radius].every(Number.isFinite)
    || !(x1 > x0) || !(y1 > y0) || !(radius > 0)) {
    throw new RangeError('Invalid disk cut-cell geometry');
  }
  const cellArea = (x1 - x0) * (y1 - y0);
  const closestX = clamp(cx, x0, x1), closestY = clamp(cy, y0, y1);
  const minimumRadius = Math.hypot(closestX - cx, closestY - cy);
  const maximumRadius = Math.max(
    Math.hypot(x0 - cx, y0 - cy), Math.hypot(x1 - cx, y0 - cy),
    Math.hypot(x0 - cx, y1 - cy), Math.hypot(x1 - cx, y1 - cy));
  let blockedArea = 0;
  if (maximumRadius <= radius) blockedArea = cellArea;
  else if (minimumRadius < radius) {
    const left = Math.max(x0, cx - radius), right = Math.min(x1, cx + radius);
    const section = (x: number): readonly [number, number] | null => {
      const halfChord = Math.sqrt(Math.max(0, radius * radius - (x - cx) ** 2));
      const lower = Math.max(y0, cy - halfChord), upper = Math.min(y1, cy + halfChord);
      return upper > lower ? [lower, upper] : null;
    };
    blockedArea = integrate(x => {
      const interval = section(x);
      return interval ? interval[1] - interval[0] : 0;
    }, left, right, Math.max(1e-15, cellArea * 1e-10));
  }
  blockedArea = clamp(blockedArea, 0, cellArea);
  return cellArea - blockedArea;
}

export function rasterizeDiskCutCells2d(input: DiskCutCells2dInput): DiskCutCells2dResult {
  const { cellWidth: nx, cellHeight: ny, cellSize: dx, origin, center, radius,
    waterDensity: rho } = input;
  if (!Number.isSafeInteger(nx) || !Number.isSafeInteger(ny)
    || nx < 2 || ny < 2 || nx > 257 || ny > 257
    || ![dx, radius, rho].every(value => Number.isFinite(value) && value > 0)
    || origin.length !== 2 || center.length !== 2
    || ![...origin, ...center].every(Number.isFinite)) {
    throw new RangeError('Invalid disk cut-cell lattice');
  }
  const count = nx * ny;
  const cellMass = new Float64Array(count), leftMass = new Float64Array(count);
  const rightMass = new Float64Array(count), bottomMass = new Float64Array(count);
  const topMass = new Float64Array(count), cellVelocity = new Float64Array(2 * count);
  let waterMass = 0, maximumRawPartitionError = 0;
  const water = (left: number, bottom: number, right: number, top: number): number =>
    rho * diskCellWaterArea2d(left, bottom, right, top, center[0], center[1], radius);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = y * nx + x, left = origin[0] + x * dx, bottom = origin[1] + y * dx;
    const right = left + dx, top = bottom + dx;
    cellMass[i] = water(left, bottom, right, top);
    leftMass[i] = water(left, bottom, (left + right) / 2, top);
    rightMass[i] = water((left + right) / 2, bottom, right, top);
    bottomMass[i] = water(left, bottom, right, (bottom + top) / 2);
    topMass[i] = water(left, (bottom + top) / 2, right, top);
    for (const [a, b] of [[leftMass, rightMass], [bottomMass, topMass]]) {
      const total = a[i] + b[i], error = Math.abs(total - cellMass[i]);
      maximumRawPartitionError = Math.max(maximumRawPartitionError, error);
      if (error > Math.max(1e-8, cellMass[i] * 1e-6)) {
        throw new RangeError('Disk cut-cell quadrature partition exceeds its budget');
      }
      if (total > 0) {
        const scale = cellMass[i] / total;
        a[i] *= scale; b[i] *= scale;
      } else {
        if (cellMass[i] > 1e-12) throw new RangeError('Disk cut-cell halves missed water');
        a[i] = b[i] = cellMass[i] / 2;
      }
    }
    waterMass += cellMass[i];
  }
  return { cells: { cellWidth: nx, cellHeight: ny, cellMass,
    leftMass, rightMass, bottomMass, topMass, cellVelocity },
  waterMass, maximumRawPartitionError };
}
