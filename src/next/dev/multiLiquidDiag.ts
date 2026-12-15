import type { ApicLayout } from '../liquid/apic/layout';
import { MATERIAL_IDS, particleLitres } from '../liquid/apic/materials';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../liquid/apic/particleLayout';

export type MaterialId = (typeof MATERIAL_IDS)[number];

export interface MaterialVolumeRow {
  readonly id: MaterialId;
  readonly code: number;
  readonly seededCount: number;
  readonly injectedCount: number;
  readonly activeCount: number;
  readonly overflowedCount: number;
  readonly retiredCount: number;
  readonly seededLitres: number;
  readonly injectedLitres: number;
  readonly activeLitres: number;
  readonly overflowedLitres: number;
  readonly retiredLitres: number;
  readonly conservationDiffParticles: number;
}

export interface ColumnTransition {
  readonly ix: number;
  readonly iz: number;
  readonly xMetres: number;
  readonly zMetres: number;
  /** 10-90% transition thickness on the particle profile (metres and cells), or null if no 10-90% crossing exists. */
  readonly particleThicknessMetres: number | null;
  readonly particleThicknessCells: number | null;
  readonly particleMidYMetres: number | null;
  /** 10-90% transition thickness on the cell-centred material grid field (metres and cells). */
  readonly fieldThicknessMetres: number | null;
  readonly fieldThicknessCells: number | null;
  readonly fieldMidYMetres: number | null;
  /** Exact 0.5-crossing interface height computed by the oil renderer (`05-field.wgsl`), in metres. */
  readonly oilRendererHeightMetres: number | null;
}

export type MeasuredMaterialId = 'huile-tournesol' | 'miel' | 'eau-salee';

export interface InterfaceSummary {
  readonly materialId: MeasuredMaterialId;
  readonly direction: 'rising' | 'falling';
  readonly validColumns: number;
  readonly meanParticleThicknessMm: number | null;
  readonly meanParticleThicknessCells: number | null;
  readonly meanFieldThicknessMm: number | null;
  readonly meanFieldThicknessCells: number | null;
  readonly meanMidDeltaMm: number | null;
  readonly columns: readonly ColumnTransition[];
}

/**
 * Counts seeded, injected, active, overflowed, and retired particles/litres per material.
 * `codes` is the `Uint32Array` from `MaterialSystem.snapshot().codes` (0 = inactive/retired/reserve, 1..4 = MATERIAL_IDS).
 * `overflow` is the `Uint32Array` from `MaterialSystem.snapshot().overflow` (slots 0..3 = overflowed exits per material).
 */
export function censusMaterialVolumes(
  seededCounts: readonly [number, number, number, number],
  injectedCounts: readonly [number, number, number, number],
  codes: Uint32Array,
  overflow: Uint32Array,
  dxMetres: number,
): readonly MaterialVolumeRow[] {
  const active = [0, 0, 0, 0];
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i];
    if (c >= 1 && c <= 4) active[c - 1]++;
  }
  const perParticleL = particleLitres(dxMetres);
  return MATERIAL_IDS.map((id, idx) => {
    const seededCount = seededCounts[idx];
    const injectedCount = injectedCounts[idx];
    const activeCount = active[idx];
    const overflowedCount = overflow[idx] ?? 0;
    const totalExpected = seededCount + injectedCount;
    const retiredCount = Math.max(0, totalExpected - activeCount - overflowedCount);
    const conservationDiffParticles = activeCount + overflowedCount - totalExpected;
    return {
      id,
      code: idx + 1,
      seededCount,
      injectedCount,
      activeCount,
      overflowedCount,
      retiredCount,
      seededLitres: seededCount * perParticleL,
      injectedLitres: injectedCount * perParticleL,
      activeLitres: activeCount * perParticleL,
      overflowedLitres: overflowedCount * perParticleL,
      retiredLitres: retiredCount * perParticleL,
      conservationDiffParticles,
    };
  });
}

/** Finds linear crossing height `y` for threshold `level` in a 1D profile `(ys, vals)`. */
function findTransition(
  ys: readonly number[],
  vals: readonly number[],
  direction: 'rising' | 'falling',
): { y10: number; y50: number; y90: number } | null {
  if (ys.length < 2) return null;
  // Locate the 0.5 crossing first, then walk outward to find the nearest 0.1 and 0.9 crossings of the same interface.
  let crossIdx = -1;
  for (let i = 0; i < vals.length - 1; i++) {
    const a = vals[i];
    const b = vals[i + 1];
    if (direction === 'rising' ? a <= 0.5 && b >= 0.5 && b > a : a >= 0.5 && b <= 0.5 && a > b) {
      crossIdx = i;
      break;
    }
  }
  if (crossIdx === -1) return null;

  const interp = (i: number, target: number) => {
    const a = vals[i];
    const b = vals[i + 1];
    const t = (target - a) / (b - a);
    return ys[i] + Math.min(1, Math.max(0, t)) * (ys[i + 1] - ys[i]);
  };
  const y50 = interp(crossIdx, 0.5);

  const searchLevel = (target: number, goUp: boolean): number | null => {
    if (goUp) {
      for (let i = crossIdx; i < vals.length - 1; i++) {
        const a = vals[i];
        const b = vals[i + 1];
        if ((a <= target && b >= target) || (a >= target && b <= target)) {
          if (Math.abs(b - a) > 1e-9) return interp(i, target);
        }
      }
    } else {
      for (let i = crossIdx; i >= 0; i--) {
        const a = vals[i];
        const b = vals[i + 1];
        if ((a <= target && b >= target) || (a >= target && b <= target)) {
          if (Math.abs(b - a) > 1e-9) return interp(i, target);
        }
      }
    }
    return null;
  };

  const y10 = searchLevel(0.1, direction === 'falling');
  const y90 = searchLevel(0.9, direction === 'rising');
  if (y10 === null || y90 === null) return null;
  return { y10, y50, y90 };
}

/**
 * Measures the 10-90% vertical interface transition thickness on the same `(ix, iz)` columns for:
 * 1) the sub-cell particle distribution (binned at `0.5 dx`),
 * 2) the cell-centred GPU material field (`fractions` texture: r = oil, g = honey),
 * 3) the oil renderer's exact 0.5-crossing height (`05-field.wgsl`).
 */
export function measureInterfaceThickness(
  particlesBuf: ArrayBuffer,
  codes: Uint32Array,
  fractions: Float32Array,
  layout: ApicLayout,
  columns: readonly (readonly [number, number])[],
  materialId: MeasuredMaterialId,
  direction: 'rising' | 'falling',
): InterfaceSummary {
  const targetCode = materialId === 'huile-tournesol' ? 4 : materialId === 'miel' ? 3 : 2;
  const channel = materialId === 'huile-tournesol' ? 0 : materialId === 'miel' ? 1 : 2;
  const [nx, ny, nz] = layout.dims;
  const dx = layout.dxMetres;
  const [ox, oy, oz] = layout.originMetres;
  const f = new Float32Array(particlesBuf);
  const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
  const totalParticles = Math.min(codes.length, Math.floor(f.length / stride));

  // Pre-bin active particles into 0.5-cell vertical bins for each requested column.
  const binsPerCell = 2;
  const numBins = ny * binsPerCell;
  const colMap = new Map<number, { target: Float64Array; total: Float64Array }>();
  for (const [ix, iz] of columns) {
    colMap.set(ix + nx * iz, { target: new Float64Array(numBins), total: new Float64Array(numBins) });
  }

  for (let i = 0; i < totalParticles; i++) {
    const c = codes[i];
    if (c === 0) continue;
    const o = i * stride;
    const px = f[o];
    const py = f[o + 1];
    const pz = f[o + 2];
    const ix = Math.floor(px);
    const iz = Math.floor(pz);
    if (ix < 0 || ix >= nx || iz < 0 || iz >= nz) continue;
    const entry = colMap.get(ix + nx * iz);
    if (!entry) continue;
    const bin = Math.floor(py * binsPerCell);
    if (bin < 0 || bin >= numBins) continue;
    entry.total[bin]++;
    if (materialId === 'eau-salee') {
      if (c <= 2) entry.target[bin] += Math.min(1, Math.max(0, f[o + 19]));
    } else if (c === targetCode) {
      entry.target[bin]++;
    }
  }

  const results: ColumnTransition[] = [];
  for (const [ix, iz] of columns) {
    const entry = colMap.get(ix + nx * iz)!;
    const pYs: number[] = [];
    const pVals: number[] = [];
    for (let b = 0; b < numBins; b++) {
      if (entry.total[b] <= 0) continue;
      pYs.push(oy + ((b + 0.5) / binsPerCell) * dx);
      pVals.push(entry.target[b] / entry.total[b]);
    }
    const pTrans = findTransition(pYs, pVals, direction);

    // Material grid field profile (skip empty air cells above water by using occupied cells only)
    const fYs: number[] = [];
    const fVals: number[] = [];
    let oilRendererHeightMetres: number | null = null;
    let prevOil = 0;
    let prevOilY = -0.5;
    let hasPrevOil = false;
    for (let y = 0; y < ny; y++) {
      const hasWater = entry.total[y * 2] + entry.total[y * 2 + 1] > 0;
      const idx = ((iz * ny + y) * nx + ix) * 4;
      const val = fractions[idx + channel];
      if (hasWater) {
        fYs.push(oy + (y + 0.5) * dx);
        fVals.push(val);
      }
      // Exact match with src/next/render/core/water/05-field.wgsl (R6: skip unoccupied cells via m.a < 0.5)
      if (materialId === 'huile-tournesol' && fractions[idx + 3] >= 0.5) {
        const oil = fractions[idx];
        const yCenter = y + 0.5;
        if (oil > 0.5 && prevOil <= 0.5) {
          const prevCenter = hasPrevOil ? prevOilY : y - 0.5;
          const t = (0.5 - prevOil) / Math.max(oil - prevOil, 1e-6);
          oilRendererHeightMetres = oy + (prevCenter + (yCenter - prevCenter) * t) * dx;
        }
        prevOil = oil;
        prevOilY = yCenter;
        hasPrevOil = true;
      }
    }
    const fTrans = findTransition(fYs, fVals, direction);

    results.push({
      ix,
      iz,
      xMetres: ox + (ix + 0.5) * dx,
      zMetres: oz + (iz + 0.5) * dx,
      particleThicknessMetres: pTrans ? Math.abs(pTrans.y90 - pTrans.y10) : null,
      particleThicknessCells: pTrans ? Math.abs(pTrans.y90 - pTrans.y10) / dx : null,
      particleMidYMetres: pTrans ? pTrans.y50 : null,
      fieldThicknessMetres: fTrans ? Math.abs(fTrans.y90 - fTrans.y10) : null,
      fieldThicknessCells: fTrans ? Math.abs(fTrans.y90 - fTrans.y10) / dx : null,
      fieldMidYMetres: fTrans ? fTrans.y50 : null,
      oilRendererHeightMetres,
    });
  }

  const pValid = results.filter((r) => r.particleThicknessMetres !== null);
  const fValid = results.filter((r) => r.fieldThicknessMetres !== null);
  const both = results.filter((r) => r.particleMidYMetres !== null && r.fieldMidYMetres !== null);
  const avg = (arr: number[]) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);

  return {
    materialId,
    direction,
    validColumns: Math.min(pValid.length, fValid.length),
    meanParticleThicknessMm: avg(pValid.map((r) => r.particleThicknessMetres! * 1000)),
    meanParticleThicknessCells: avg(pValid.map((r) => r.particleThicknessCells!)),
    meanFieldThicknessMm: avg(fValid.map((r) => r.fieldThicknessMetres! * 1000)),
    meanFieldThicknessCells: avg(fValid.map((r) => r.fieldThicknessCells!)),
    meanMidDeltaMm: avg(both.map((r) => (r.fieldMidYMetres! - r.particleMidYMetres!) * 1000)),
    columns: results,
  };
}
