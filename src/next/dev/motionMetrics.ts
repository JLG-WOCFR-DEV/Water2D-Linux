import type { ApicLayout } from '../liquid/apic/layout';

export interface SurfaceColumn {
  x: number;
  z: number;
  height: number;
}
/** Outermost upward linear phi=0 crossing, cell-centred data; two-cell wall band excluded. */
export function motionSurface(phi: Float32Array, layout: ApicLayout): SurfaceColumn[] {
  const {
      dims: [nx, ny, nz],
      dxMetres: dx,
      originMetres: o,
      tank,
    } = layout,
    out: SurfaceColumn[] = [];
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      const sx = o[0] + (x + 0.5) * dx,
        sz = o[2] + (z + 0.5) * dx;
      if (
        sx < tank.min[0] + 2 * dx ||
        sx > tank.max[0] - 2 * dx ||
        sz < tank.min[2] + 2 * dx ||
        sz > tank.max[2] - 2 * dx
      )
        continue;
      let height: number | null = null;
      for (let y = 0; y + 1 < ny; y++) {
        const a = phi[x + nx * (y + ny * z)],
          b = phi[x + nx * (y + 1 + ny * z)];
        const sy = o[1] + (y + 0.5) * dx;
        if (sy < tank.min[1] || sy > tank.max[1]) continue;
        if (a < 0 && b >= 0 && Number.isFinite(a + b)) height = sy + (dx * a) / (a - b);
      }
      if (height !== null) out.push({ x: sx, z: sz, height });
    }
  return out;
}

export const bucketRise = (omega: number, radius: number, gravity = 9.81) =>
  (omega ** 2 * radius ** 2) / (2 * gravity);
/** Fit only the unknown volume intercept; slope error is independently reported against omega²/2g. */
export function bucketProfile(
  columns: readonly SurfaceColumn[],
  omega: number,
  center: readonly number[],
  gravity = 9.81,
) {
  if (columns.length < 3) throw new Error('Insufficient phi-zero surface columns');
  const samples = columns.map((p) => ({
    radiusSquared: (p.x - center[0]) ** 2 + (p.z - center[2]) ** 2,
    heightM: p.height,
  }));
  const n = samples.length,
    meanR2 = samples.reduce((s, p) => s + p.radiusSquared, 0) / n,
    meanH = samples.reduce((s, p) => s + p.heightM, 0) / n;
  const referenceSlope = omega ** 2 / (2 * gravity),
    interceptM = meanH - referenceSlope * meanR2;
  const slope =
    samples.reduce((s, p) => s + (p.radiusSquared - meanR2) * (p.heightM - meanH), 0) /
    samples.reduce((s, p) => s + (p.radiusSquared - meanR2) ** 2, 0);
  const rmsErrorM = Math.sqrt(
    samples.reduce((s, p) => s + (p.heightM - interceptM - referenceSlope * p.radiusSquared) ** 2, 0) / n,
  );
  const r2max = Math.max(...samples.map((p) => p.radiusSquared)),
    r2min = Math.min(...samples.map((p) => p.radiusSquared));
  const spanM = referenceSlope * (r2max - r2min);
  const profile = Array.from({ length: 10 }, (_, bin) => {
    const selected = samples.filter(
      (p) => Math.min(9, Math.floor((10 * (p.radiusSquared - r2min)) / (r2max - r2min))) === bin,
    );
    const r2 = selected.reduce((s, p) => s + p.radiusSquared, 0) / selected.length;
    return {
      radiusM: Math.sqrt(r2),
      heightM: selected.reduce((s, p) => s + p.heightM, 0) / selected.length,
      referenceHeightM: interceptM + referenceSlope * r2,
      columns: selected.length,
    };
  });
  const radialRmsErrorM = Math.sqrt(
    profile.reduce((s, p) => s + (p.heightM - p.referenceHeightM) ** 2, 0) / profile.length,
  );
  const radialMaxErrorM = Math.max(...profile.map((p) => Math.abs(p.heightM - p.referenceHeightM)));
  return {
    slope,
    referenceSlope,
    slopeRelativeError: Math.abs(slope / referenceSlope - 1),
    interceptM,
    rmsErrorM,
    shapeRelativeError: rmsErrorM / spanM,
    radialRmsErrorM,
    radialRelativeError: radialRmsErrorM / spanM,
    radialMaxRelativeError: radialMaxErrorM / spanM,
    spanM,
    columns: n,
    profile,
  };
}

/** Modal heights retain the sign of the wave (RMS alone would double the frequency). */
export function surfaceModes(
  columns: readonly SurfaceColumn[],
  length: number,
  width: number,
  minX: number,
  minZ: number,
): number[] {
  const modes: number[] = [];
  for (let mx = 0; mx <= 8; mx++)
    for (let mz = 0; mz <= 6; mz++) {
      if (mx === 0 && mz === 0) continue;
      let sum = 0,
        norm = 0;
      const mean = columns.reduce((s, p) => s + p.height, 0) / columns.length;
      for (const p of columns) {
        const basis =
          Math.cos((mx * Math.PI * (p.x - minX)) / length) * Math.cos((mz * Math.PI * (p.z - minZ)) / width);
        sum += basis * (p.height - mean);
        norm += basis * basis;
      }
      modes.push(sum / norm);
    }
  return modes;
}
/** Sum of independently windowed modal height spectra, no presumption of a subharmonic. */
export function heightSpectrum(samples: readonly (readonly number[])[], sampleHz: number, maxHz: number) {
  const n = samples.length,
    resolutionHz = sampleHz / n;
  const means = samples[0].map((_, j) => samples.reduce((s, row) => s + row[j], 0) / n);
  const spectrum = [];
  for (let k = 1; k <= Math.floor(maxHz / resolutionHz); k++) {
    let powerM2 = 0;
    for (let j = 0; j < means.length; j++) {
      let re = 0,
        im = 0;
      for (let i = 0; i < n; i++) {
        const value = (samples[i][j] - means[j]) * 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1))),
          phase = (2 * Math.PI * k * i) / n;
        re += value * Math.cos(phase);
        im -= value * Math.sin(phase);
      }
      powerM2 += (16 * (re * re + im * im)) / (n * n);
    }
    spectrum.push({ frequencyHz: k * resolutionHz, powerM2 });
  }
  const dominant = spectrum.reduce((a, b) => (a.powerM2 >= b.powerM2 ? a : b));
  return { dominantHz: dominant.frequencyHz, resolutionHz, spectrum };
}
