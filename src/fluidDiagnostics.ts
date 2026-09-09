/** Diagnostics C5 : le volume N·s^d conserve le compte, pas l’incompressibilité. */

export const PARTICLE_MASS = 1;
export const MAX_CELL_CANDIDATES = 64;

export interface InteriorDensityReport {
  particleSamples: number;
  interiorParticleSamples: number;
  meanDensity: number;
  interiorMeanDensity: number;
  interiorMeanSignedRelativeError: number;
  interiorMeanAbsoluteRelativeError: number;
  interiorP95AbsoluteRelativeError: number;
  interiorMaximumRelativeError: number;
}

export interface NeighborSaturationReport {
  particleCount: number;
  neighborCap: number;
  particlesAtNeighborCap: number;
  neighborsOmitted: number;
  cellsOverCandidateCap: number;
  cellCandidateCap: number;
  saturatesComparison: boolean;
}

export function referenceVolume(particleCount: number, spacing: number, dimensions: 2 | 3): number {
  if (!(particleCount >= 0) || !(spacing > 0)) return 0;
  return particleCount * spacing ** dimensions;
}

/** Volume occupé estimé par la densité intérieure : indépendant de N·s^d. */
export function occupiedVolumeFromInteriorDensity(
  reference: number,
  restDensity: number,
  meanInteriorDensity: number,
): number | null {
  if (!(reference > 0) || !(restDensity > 0) || !(meanInteriorDensity > 0)
      || !Number.isFinite(reference) || !Number.isFinite(restDensity) || !Number.isFinite(meanInteriorDensity)) {
    return null;
  }
  return reference * (restDensity / meanInteriorDensity);
}

export function percentileSorted(sorted: readonly number[], quantile: number): number {
  if (!sorted.length) return 0;
  const q = Math.min(1, Math.max(0, quantile));
  const rank = (sorted.length - 1) * q;
  const lo = Math.floor(rank), hi = Math.ceil(rank);
  const a = sorted[lo] ?? 0, b = sorted[hi] ?? a;
  return a + (b - a) * (rank - lo);
}

export function interiorDensityReport(
  densities: readonly number[],
  neighborCounts: ArrayLike<number>,
  restDensity: number,
  interiorNeighborFloor: number,
): InteriorDensityReport {
  const empty: InteriorDensityReport = {
    particleSamples: 0,
    interiorParticleSamples: 0,
    meanDensity: 0,
    interiorMeanDensity: 0,
    interiorMeanSignedRelativeError: 0,
    interiorMeanAbsoluteRelativeError: 0,
    interiorP95AbsoluteRelativeError: 0,
    interiorMaximumRelativeError: 0,
  };
  if (!(restDensity > 0) || densities.length === 0) return empty;
  let sum = 0;
  let interiorSum = 0;
  let signed = 0;
  let abs = 0;
  let maxAbs = 0;
  let interior = 0;
  const absErrors: number[] = [];
  const floor = Math.max(0, interiorNeighborFloor | 0);
  for (let i = 0; i < densities.length; i++) {
    const rho = densities[i];
    if (!Number.isFinite(rho)) continue;
    sum += rho;
    const n = neighborCounts[i] ?? 0;
    if (n < floor) continue;
    interior++;
    interiorSum += rho;
    const err = rho / restDensity - 1;
    signed += err;
    const a = Math.abs(err);
    abs += a;
    maxAbs = Math.max(maxAbs, a);
    absErrors.push(a);
  }
  absErrors.sort((a, b) => a - b);
  const n = densities.length;
  return {
    particleSamples: n,
    interiorParticleSamples: interior,
    meanDensity: n > 0 ? sum / n : 0,
    interiorMeanDensity: interior > 0 ? interiorSum / interior : 0,
    interiorMeanSignedRelativeError: interior > 0 ? signed / interior : 0,
    interiorMeanAbsoluteRelativeError: interior > 0 ? abs / interior : 0,
    interiorP95AbsoluteRelativeError: percentileSorted(absErrors, 0.95),
    interiorMaximumRelativeError: maxAbs,
  };
}

export function neighborSaturationReport(
  neighborCounts: ArrayLike<number>,
  particleCount: number,
  neighborCap: number,
  neighborsOmitted: number,
  cellCounts: ArrayLike<number>,
  cellCandidateCap = MAX_CELL_CANDIDATES,
): NeighborSaturationReport {
  const n = Math.max(0, particleCount | 0);
  const cap = Math.max(1, neighborCap | 0);
  const cellCap = Math.max(1, cellCandidateCap | 0);
  let atCap = 0;
  for (let i = 0; i < n; i++) if ((neighborCounts[i] ?? 0) >= cap) atCap++;
  let cellsOver = 0;
  for (let i = 0; i < cellCounts.length; i++) if ((cellCounts[i] ?? 0) > cellCap) cellsOver++;
  const omitted = Math.max(0, neighborsOmitted);
  return {
    particleCount: n,
    neighborCap: cap,
    particlesAtNeighborCap: atCap,
    neighborsOmitted: omitted,
    cellsOverCandidateCap: cellsOver,
    cellCandidateCap: cellCap,
    saturatesComparison: omitted > 0 || atCap > 0 || cellsOver > 0,
  };
}
