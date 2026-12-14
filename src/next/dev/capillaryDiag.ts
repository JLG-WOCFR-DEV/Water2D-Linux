import type { ApicLayout } from '../liquid/apic/layout';
import { levelSetCurvature } from '../liquid/apic/surfaceTension';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../liquid/apic/particleLayout';

export interface CurvatureComparison {
  readonly interfaceCells: number;
  readonly radiusCells: number;
  readonly analyticCurvaturePerM: number;
  readonly oracleMeanPerM: number;
  readonly gpuMeanPerM: number;
  readonly gpuMedianPerM: number;
  readonly gpuStdPerM: number;
  readonly rmseVsAnalyticPerM: number;
  readonly rmseVsOraclePerM: number;
  readonly relativeBiasPct: number;
  readonly relativeRmsePct: number;
}

export interface DropStateMetrics {
  readonly centerMetres: [number, number, number];
  readonly centerDriftMm: number;
  /** Equivalent ellipsoid semi-axes (a_x, a_y, a_z) in metres from particle second moments: a_k = sqrt(5 * Var(x_k)). */
  readonly semiAxesMetres: [number, number, number];
  readonly equivalentRadiusMetres: number;
  readonly axisRatio: number;
  readonly maxSpeedMPerS: number;
  readonly p99SpeedMPerS: number;
  readonly rmsSpeedMPerS: number;
  /** Median gauge pressure in the deep core (r <= 0.5 R) minus median outside pressure (Pa). */
  readonly measuredLaplacePa: number;
  /** Theoretical Young-Laplace jump 2 * sigma / R (Pa). */
  readonly expectedLaplacePa: number;
  readonly laplaceRelativeErrorPct: number;
  readonly corePressureSamples: number;
  readonly nonFinite: number;
}

/** Rayleigh fundamental (l = 2) oscillation period of an inviscid free liquid drop in vacuum (seconds).
 * Lamb, Hydrodynamics §275: omega_2^2 = 8 * sigma / (rho * R^3).
 */
export function rayleighDropPeriodSeconds(radiusMetres: number, rhoKgPerM3: number, sigmaNPerM: number): number {
  return (2 * Math.PI) / Math.sqrt((8 * sigmaNPerM) / (rhoKgPerM3 * radiusMetres ** 3));
}

/**
 * Compares GPU CSF curvature (`cells^-1`) on interface cells (`|phi| <= bandCells`) against both the exact analytic
 * sphere curvature `2 / R` and the discrete centred-stencil CPU oracle `levelSetCurvature`.
 */
export function compareSphereCurvature(
  phi: Float32Array,
  gpuCurvatureCells: Float32Array,
  layout: ApicLayout,
  centerMetres: readonly [number, number, number],
  radiusMetres: number,
  bandCells = 1.0,
): CurvatureComparison {
  const [nx, ny, nz] = layout.dims;
  const dx = layout.dxMetres;
  const analyticPerM = 2 / radiusMetres;
  const analyticPhi = (x: number, y: number, z: number) =>
    Math.hypot(x - centerMetres[0], y - centerMetres[1], z - centerMetres[2]) - radiusMetres;

  const gpuVals: number[] = [];
  const oracleVals: number[] = [];
  let sumSqAnalytic = 0;
  let sumSqOracle = 0;

  for (let z = 2; z < nz - 2; z++) {
    for (let y = 2; y < ny - 2; y++) {
      for (let x = 2; x < nx - 2; x++) {
        const i = x + nx * (y + ny * z);
        if (Math.abs(phi[i]) > bandCells) continue;
        const px = layout.originMetres[0] + (x + 0.5) * dx;
        const py = layout.originMetres[1] + (y + 0.5) * dx;
        const pz = layout.originMetres[2] + (z + 0.5) * dx;
        const kGpu = gpuCurvatureCells[i] / dx;
        const kOracle = levelSetCurvature(analyticPhi, [px, py, pz], dx);
        gpuVals.push(kGpu);
        oracleVals.push(kOracle);
        sumSqAnalytic += (kGpu - analyticPerM) ** 2;
        sumSqOracle += (kGpu - kOracle) ** 2;
      }
    }
  }

  const n = gpuVals.length;
  if (n === 0) {
    return {
      interfaceCells: 0,
      radiusCells: radiusMetres / dx,
      analyticCurvaturePerM: analyticPerM,
      oracleMeanPerM: 0,
      gpuMeanPerM: 0,
      gpuMedianPerM: 0,
      gpuStdPerM: 0,
      rmseVsAnalyticPerM: 0,
      rmseVsOraclePerM: 0,
      relativeBiasPct: 0,
      relativeRmsePct: 0,
    };
  }
  const gpuMean = gpuVals.reduce((s, v) => s + v, 0) / n;
  const oracleMean = oracleVals.reduce((s, v) => s + v, 0) / n;
  const variance = gpuVals.reduce((s, v) => s + (v - gpuMean) ** 2, 0) / n;
  const sorted = [...gpuVals].sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const gpuMedian = n % 2 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
  const rmseAnalytic = Math.sqrt(sumSqAnalytic / n);
  const rmseOracle = Math.sqrt(sumSqOracle / n);

  return {
    interfaceCells: n,
    radiusCells: radiusMetres / dx,
    analyticCurvaturePerM: analyticPerM,
    oracleMeanPerM: oracleMean,
    gpuMeanPerM: gpuMean,
    gpuMedianPerM: gpuMedian,
    gpuStdPerM: Math.sqrt(variance),
    rmseVsAnalyticPerM: rmseAnalytic,
    rmseVsOraclePerM: rmseOracle,
    relativeBiasPct: ((gpuMean - analyticPerM) / analyticPerM) * 100,
    relativeRmsePct: (rmseAnalytic / analyticPerM) * 100,
  };
}

/** Computes drop centre drift, ellipsoid semi-axes, spurious currents, and Young-Laplace core pressure jump. */
export function measureDropState(
  particlesBuf: ArrayBuffer,
  pressureBuf: ArrayBuffer,
  phi: Float32Array,
  count: number,
  layout: ApicLayout,
  initialCenterMetres: readonly [number, number, number],
  rhoKgPerM3: number,
  sigmaNPerM: number,
): DropStateMetrics {
  const f = new Float32Array(particlesBuf);
  const p = new Float32Array(pressureBuf);
  const dx = layout.dxMetres;
  const [ox, oy, oz] = layout.originMetres;
  const [nx, ny, nz] = layout.dims;
  const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;

  let cx = 0,
    cy = 0,
    cz = 0;
  let nonFinite = 0;
  const speeds = new Float64Array(count);
  let sumV2 = 0;
  let maxSpeed = 0;

  for (let i = 0; i < count; i++) {
    const o = i * stride;
    const x = ox + f[o] * dx;
    const y = oy + f[o + 1] * dx;
    const z = oz + f[o + 2] * dx;
    const vx = f[o + 4] * dx;
    const vy = f[o + 5] * dx;
    const vz = f[o + 6] * dx;
    if (![x, y, z, vx, vy, vz].every(Number.isFinite)) nonFinite++;
    cx += x;
    cy += y;
    cz += z;
    const v2 = vx * vx + vy * vy + vz * vz;
    sumV2 += v2;
    const sp = Math.sqrt(v2);
    speeds[i] = sp;
    if (sp > maxSpeed) maxSpeed = sp;
  }
  cx /= count;
  cy /= count;
  cz /= count;

  let varX = 0,
    varY = 0,
    varZ = 0;
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    const rx = ox + f[o] * dx - cx;
    const ry = oy + f[o + 1] * dx - cy;
    const rz = oz + f[o + 2] * dx - cz;
    varX += rx * rx;
    varY += ry * ry;
    varZ += rz * rz;
  }
  const ax = Math.sqrt((5 * varX) / count);
  const ay = Math.sqrt((5 * varY) / count);
  const az = Math.sqrt((5 * varZ) / count);
  const eqR = Math.cbrt(ax * ay * az);
  const maxAxis = Math.max(ax, ay, az);
  const minAxis = Math.min(ax, ay, az);

  speeds.sort();
  const p99Speed = speeds[Math.min(count - 1, Math.floor(count * 0.99))];

  // Core gauge pressure: deep interior cells (distance from centre <= 0.55 R and phi < -1.5 cells).
  const corePressures: number[] = [];
  const paScale = rhoKgPerM3 * dx * dx;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const i = x + nx * (y + ny * z);
        if (phi[i] > -1.5) continue;
        const px = ox + (x + 0.5) * dx;
        const py = oy + (y + 0.5) * dx;
        const pz = oz + (z + 0.5) * dx;
        if (Math.hypot(px - cx, py - cy, pz - cz) <= 0.55 * eqR) {
          const val = p[i] * paScale;
          if (Number.isFinite(val)) corePressures.push(val);
        }
      }
    }
  }
  corePressures.sort((a, b) => a - b);
  const measuredLaplacePa = corePressures.length
    ? corePressures[Math.floor(corePressures.length / 2)]
    : 0;
  const expectedLaplacePa = (2 * sigmaNPerM) / eqR;

  return {
    centerMetres: [cx, cy, cz],
    centerDriftMm:
      Math.hypot(cx - initialCenterMetres[0], cy - initialCenterMetres[1], cz - initialCenterMetres[2]) * 1000,
    semiAxesMetres: [ax, ay, az],
    equivalentRadiusMetres: eqR,
    axisRatio: minAxis > 0 ? maxAxis / minAxis : 0,
    maxSpeedMPerS: maxSpeed,
    p99SpeedMPerS: p99Speed,
    rmsSpeedMPerS: Math.sqrt(sumV2 / count),
    measuredLaplacePa,
    expectedLaplacePa,
    laplaceRelativeErrorPct:
      expectedLaplacePa > 0 ? ((measuredLaplacePa - expectedLaplacePa) / expectedLaplacePa) * 100 : 0,
    corePressureSamples: corePressures.length,
    nonFinite,
  };
}
