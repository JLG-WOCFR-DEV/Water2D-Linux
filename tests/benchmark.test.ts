import { describe, expect, it } from 'vitest';
import { mappedFloat32, measurePhysicalDrift, summarizeTimings } from '../src/benchmark';

describe('summarizeTimings', () => {
  it('résume les temps sans muter les échantillons', () => {
    const samples = [10, 0, 30, 20];

    expect(summarizeTimings(samples)).toMatchObject({ count: 4, min: 0, p50: 15, max: 30, mean: 15 });
    expect(summarizeTimings(samples).p95).toBeCloseTo(28.5);
    expect(samples).toEqual([10, 0, 30, 20]);
  });

  it('interpole les percentiles sur un échantillon pair', () => {
    const summary = summarizeTimings([4, 1, 3, 2]);
    expect(summary.p50).toBe(2.5);
    expect(summary.p95).toBeCloseTo(3.85);
  });

  it('ignore les durées négatives ou non finies', () => {
    expect(summarizeTimings([-1, Number.NaN, Number.POSITIVE_INFINITY, 3])).toEqual({
      count: 1,
      min: 3,
      p50: 3,
      p95: 3,
      max: 3,
      mean: 3,
    });
  });

  it('retourne un résumé neutre pour une entrée absente ou entièrement invalide', () => {
    expect(summarizeTimings(null)).toEqual({ count: 0, min: 0, p50: 0, p95: 0, max: 0, mean: 0 });
    expect(summarizeTimings([Number.NaN, -3])).toEqual({ count: 0, min: 0, p50: 0, p95: 0, max: 0, mean: 0 });
  });
});

describe('mappedFloat32', () => {
  it('demande exactement la plage préalablement mappée', () => {
    const calls: Array<[number | undefined, number | undefined]> = [];
    const backing = new ArrayBuffer(64);
    const buffer = {
      getMappedRange(offset?: number, size?: number) {
        calls.push([offset, size]);
        if (offset !== 0 || size !== 16) throw new Error('plage invalide');
        return backing.slice(0, size);
      },
    } as Pick<GPUBuffer, 'getMappedRange'>;

    expect(mappedFloat32(buffer, 16)).toHaveLength(4);
    expect(calls).toEqual([[0, 16]]);
  });
});

describe('measurePhysicalDrift', () => {
  it('mesure nombre, volume, densité et énergie', () => {
    expect(
      measurePhysicalDrift(
        { particleCount: 100, totalVolume: 20, meanDensity: 1_000, kineticEnergy: 50 },
        { particleCount: 95, totalVolume: 19.5, meanDensity: 1_010, kineticEnergy: 40 },
      ),
    ).toEqual({
      particleCount: { initial: 100, final: 95, delta: -5, relativeDelta: -0.05 },
      totalVolume: { initial: 20, final: 19.5, delta: -0.5, relativeDelta: -0.025 },
      meanDensity: { initial: 1_000, final: 1_010, delta: 10, relativeDelta: 0.01 },
      kineticEnergy: { initial: 50, final: 40, delta: -10, relativeDelta: -0.2 },
    });
  });

  it('signale un ratio indéfini depuis zéro sans produire Infinity', () => {
    const report = measurePhysicalDrift({ particleCount: 0, totalVolume: 0 }, { particleCount: 2, totalVolume: 1 });

    expect(report.particleCount).toEqual({ initial: 0, final: 2, delta: 2, relativeDelta: null });
    expect(report.totalVolume).toEqual({ initial: 0, final: 1, delta: 1, relativeDelta: null });
  });

  it('omet les métriques optionnelles partielles ou invalides', () => {
    const report = measurePhysicalDrift(
      { particleCount: 2.5, totalVolume: Number.NaN, meanDensity: 1_000, kineticEnergy: -1 },
      { particleCount: -2, totalVolume: 3, meanDensity: Number.POSITIVE_INFINITY, kineticEnergy: 2 },
    );

    expect(report).toEqual({ particleCount: { initial: 0, final: 0, delta: 0, relativeDelta: null } });
    expect('totalVolume' in report).toBe(false);
    expect('meanDensity' in report).toBe(false);
    expect('kineticEnergy' in report).toBe(false);
  });

  it('accepte des snapshots absents', () => {
    expect(measurePhysicalDrift(undefined, null)).toEqual({
      particleCount: { initial: 0, final: 0, delta: 0, relativeDelta: null },
    });
  });
});
