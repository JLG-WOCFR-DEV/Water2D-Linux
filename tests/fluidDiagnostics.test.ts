import { describe, expect, it } from 'vitest';
import {
  MAX_CELL_CANDIDATES, interiorDensityReport, neighborSaturationReport,
  occupiedVolumeFromInteriorDensity, referenceVolume,
} from '../src/fluidDiagnostics';

describe('diagnostics de fluide C5', () => {
  it('sépare le volume de compte N·s^d du volume occupé par densité intérieure', () => {
    const reference = referenceVolume(100, 11, 2);
    expect(reference).toBe(100 * 11 * 11);
    expect(referenceVolume(10, 16, 3)).toBe(10 * 16 ** 3);
    const occupied = occupiedVolumeFromInteriorDensity(reference, 1, 1.25);
    expect(occupied).toBeCloseTo(reference / 1.25, 12);
    expect(occupied).not.toBe(reference);
    expect(occupiedVolumeFromInteriorDensity(reference, 1, 0)).toBeNull();
  });

  it('mesure la densité intérieure sans se laisser dominer par la surface', () => {
    const densities = [1, 1, 0.2, 1.04];
    const neighbors = [20, 18, 3, 19];
    const report = interiorDensityReport(densities, neighbors, 1, 12);
    expect(report.particleSamples).toBe(4);
    expect(report.interiorParticleSamples).toBe(3);
    expect(report.interiorMeanDensity).toBeCloseTo(1.013333, 5);
    expect(report.meanDensity).toBeLessThan(report.interiorMeanDensity);
    expect(report.interiorMaximumRelativeError).toBeCloseTo(0.04, 12);
  });

  it('signale quand le plafond de voisins ou de cellules invalide une comparaison', () => {
    const sat = neighborSaturationReport([40, 12, 40], 3, 40, 7, [10, 80, 3], MAX_CELL_CANDIDATES);
    expect(sat.particlesAtNeighborCap).toBe(2);
    expect(sat.neighborsOmitted).toBe(7);
    expect(sat.cellsOverCandidateCap).toBe(1);
    expect(sat.saturatesComparison).toBe(true);
    expect(neighborSaturationReport([4], 1, 40, 0, [2], 64).saturatesComparison).toBe(false);
  });
});
