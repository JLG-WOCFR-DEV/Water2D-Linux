import type { Vec3 } from '../contracts/common';
import { diskCellWaterArea2d } from './diskCutCells2d';

/** f64 reference for a single sphere, horizontal free surface and hydrostatic
 * pressure. It records one pressure-traction impulse and its opposite fluid
 * boundary ledger; it does not add a second analytic buoyancy force. */
export interface SphereHydrostaticBoundary3dInput {
  readonly centerMetres: Vec3;
  readonly radiusMetres: number;
  readonly freeSurfaceYMetres: number;
  readonly waterDensityKgPerM3: number;
  readonly gravityMPerSecond2: number;
  readonly stepSeconds: number;
  readonly grid: {
    readonly originMetres: Vec3;
    readonly dimensions: readonly [number, number, number];
    readonly cellSizeMetres: number;
  };
}

export interface SphereHydrostaticBoundary3dResult {
  readonly bodyPressureImpulseKgMPerSecond: Vec3;
  readonly fluidBoundaryImpulseKgMPerSecond: Vec3;
  readonly cellBodyPressureImpulseKgMPerSecond: Float64Array;
  readonly cellFluidBoundaryImpulseKgMPerSecond: Float64Array;
  readonly fluidVolumeCubicMetres: number;
  readonly displacedVolumeCubicMetres: number;
  /** Independent sphere-cap oracle, not a force applied to the body. */
  readonly analyticImmersedVolumeCubicMetres: number;
  readonly volumeErrorCubicMetres: number;
  readonly hydrostaticImpulseErrorKgMPerSecond: number;
}

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));
const simpson = (a: number, b: number, fa: number, fm: number, fb: number): number =>
  (b - a) * (fa + 4 * fm + fb) / 6;

function integrate(f: (x: number) => number, a: number, b: number,
  tolerance: number): number {
  if (b <= a) return 0;
  const fa = f(a), fb = f(b), m = (a + b) / 2, fm = f(m);
  const recurse = (lo: number, hi: number, flo: number, fmid: number,
    fhi: number, whole: number, budget: number, depth: number): number => {
    const mid = (lo + hi) / 2, q1 = (lo + mid) / 2, q3 = (mid + hi) / 2;
    const fq1 = f(q1), fq3 = f(q3);
    const left = simpson(lo, mid, flo, fq1, fmid);
    const right = simpson(mid, hi, fmid, fq3, fhi);
    const error = left + right - whole;
    if (depth === 0 || Math.abs(error) <= 15 * budget) {
      return left + right + error / 15;
    }
    return recurse(lo, mid, flo, fq1, fmid, left, budget / 2, depth - 1)
      + recurse(mid, hi, fmid, fq3, fhi, right, budget / 2, depth - 1);
  };
  return recurse(a, b, fa, fm, fb, simpson(a, b, fa, fm, fb), tolerance, 20);
}

function faceFluidAreaAndYMoment(fixed: number, centerFixed: number,
  horizontalLow: number, horizontalHigh: number, centerHorizontal: number,
  yLow: number, yHigh: number, centerY: number, radius: number): readonly [number, number] {
  const width = horizontalHigh - horizontalLow;
  const openWidth = (y: number): number => {
    const square = radius * radius - (fixed - centerFixed) ** 2 - (y - centerY) ** 2;
    if (square <= 0) return width;
    const half = Math.sqrt(square);
    const blocked = Math.max(0, Math.min(horizontalHigh, centerHorizontal + half)
      - Math.max(horizontalLow, centerHorizontal - half));
    return width - blocked;
  };
  const area = integrate(openWidth, yLow, yHigh,
    Math.max(1e-15, width * (yHigh - yLow) * 1e-10));
  const moment = integrate(y => y * openWidth(y), yLow, yHigh,
    Math.max(1e-15, width * (yHigh - yLow)
      * Math.max(1, Math.abs(yLow), Math.abs(yHigh)) * 1e-10));
  return [area, moment];
}

function analyticSphereCap(radius: number, heightFromCenter: number): number {
  const h = clamp(heightFromCenter, -radius, radius);
  return Math.PI * (radius * radius * h - h ** 3 / 3 + 2 * radius ** 3 / 3);
}

export function sphereHydrostaticBoundary3d(
  input: SphereHydrostaticBoundary3dInput): SphereHydrostaticBoundary3dResult {
  const { centerMetres: c, radiusMetres: r, freeSurfaceYMetres: surface,
    waterDensityKgPerM3: rho, gravityMPerSecond2: g, stepSeconds: dt, grid } = input;
  const { originMetres: origin, dimensions: dims, cellSizeMetres: dx } = grid;
  const count = dims?.[0] * dims?.[1] * dims?.[2];
  if (!Array.isArray(c) || c.length !== 3 || !Array.isArray(origin) || origin.length !== 3
    || !Array.isArray(dims) || dims.length !== 3
    || !dims.every(value => Number.isSafeInteger(value) && value >= 2 && value <= 64)
    || !Number.isSafeInteger(count) || count > 4096
    || ![...c, ...origin, r, surface, rho, g, dt, dx].every(Number.isFinite)
    || r <= 0 || rho <= 0 || g < 0 || dt <= 0 || dx <= 0
    || surface < origin[1] || surface > origin[1] + dims[1] * dx
    || [0, 1, 2].some(axis => c[axis] - r <= origin[axis]
      || c[axis] + r >= origin[axis] + dims[axis] * dx)) {
    throw new RangeError('Invalid or unbounded sphere hydrostatic lattice');
  }
  const bodyCells = new Float64Array(count * 3), fluidCells = new Float64Array(count * 3);
  const totalBody: [number, number, number] = [0, 0, 0];
  const totalFluid: [number, number, number] = [0, 0, 0];
  let totalVolume = 0, displacedVolume = 0;
  const square = r * r;
  for (let iz = 0; iz < dims[2]; iz++) for (let iy = 0; iy < dims[1]; iy++) {
    const y0 = origin[1] + iy * dx, y1 = Math.min(y0 + dx, surface);
    if (y1 <= y0) continue;
    for (let ix = 0; ix < dims[0]; ix++) {
      const x0 = origin[0] + ix * dx, x1 = x0 + dx;
      const z0 = origin[2] + iz * dx, z1 = z0 + dx;
      const index = (iz * dims[1] + iy) * dims[0] + ix;
      const fullVolume = dx * dx * (y1 - y0);
      const nearestSquared = [
        c[0] < x0 ? (x0 - c[0]) ** 2 : c[0] > x1 ? (c[0] - x1) ** 2 : 0,
        c[1] < y0 ? (y0 - c[1]) ** 2 : c[1] > y1 ? (c[1] - y1) ** 2 : 0,
        c[2] < z0 ? (z0 - c[2]) ** 2 : c[2] > z1 ? (c[2] - z1) ** 2 : 0,
      ].reduce((sum, value) => sum + value, 0);
      if (nearestSquared >= square) { totalVolume += fullVolume; continue; }
      const farthestSquared = Math.max((x0 - c[0]) ** 2, (x1 - c[0]) ** 2)
        + Math.max((y0 - c[1]) ** 2, (y1 - c[1]) ** 2)
        + Math.max((z0 - c[2]) ** 2, (z1 - c[2]) ** 2);
      if (farthestSquared <= square) { displacedVolume += fullVolume; continue; }
      const areaAtY = (y: number): number => {
        const slice = square - (y - c[1]) ** 2;
        return slice <= 0 ? dx * dx : diskCellWaterArea2d(x0, z0, x1, z1,
          c[0], c[2], Math.sqrt(slice));
      };
      const fluidVolume = clamp(integrate(areaAtY, y0, y1,
        Math.max(1e-15, fullVolume * 1e-10)), 0, fullVolume);
      const xMinus = faceFluidAreaAndYMoment(x0, c[0], z0, z1, c[2], y0, y1, c[1], r);
      const xPlus = faceFluidAreaAndYMoment(x1, c[0], z0, z1, c[2], y0, y1, c[1], r);
      const zMinus = faceFluidAreaAndYMoment(z0, c[2], x0, x1, c[0], y0, y1, c[1], r);
      const zPlus = faceFluidAreaAndYMoment(z1, c[2], x0, x1, c[0], y0, y1, c[1], r);
      const yMinusArea = areaAtY(y0), yPlusArea = areaAtY(y1);
      const areaVector: Vec3 = [xPlus[0] - xMinus[0], yPlusArea - yMinusArea,
        zPlus[0] - zMinus[0]];
      const yMomentVector: Vec3 = [xPlus[1] - xMinus[1],
        y1 * yPlusArea - y0 * yMinusArea, zPlus[1] - zMinus[1]];
      const scale = rho * g * dt;
      const body: Vec3 = [
        scale * (-surface * areaVector[0] + yMomentVector[0]),
        scale * (-surface * areaVector[1] - fluidVolume + yMomentVector[1]),
        scale * (-surface * areaVector[2] + yMomentVector[2]),
      ];
      for (let axis = 0; axis < 3; axis++) {
        bodyCells[index * 3 + axis] = body[axis];
        fluidCells[index * 3 + axis] = -body[axis];
        totalBody[axis] += body[axis];
        totalFluid[axis] -= body[axis];
      }
      totalVolume += fluidVolume;
      displacedVolume += fullVolume - fluidVolume;
    }
  }
  const analytic = analyticSphereCap(r, surface - c[1]);
  return { bodyPressureImpulseKgMPerSecond: totalBody,
    fluidBoundaryImpulseKgMPerSecond: totalFluid,
    cellBodyPressureImpulseKgMPerSecond: bodyCells,
    cellFluidBoundaryImpulseKgMPerSecond: fluidCells,
    fluidVolumeCubicMetres: totalVolume,
    displacedVolumeCubicMetres: displacedVolume,
    analyticImmersedVolumeCubicMetres: analytic,
    volumeErrorCubicMetres: displacedVolume - analytic,
    hydrostaticImpulseErrorKgMPerSecond: totalBody[1] - rho * g * dt * analytic };
}
