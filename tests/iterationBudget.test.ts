import { describe, expect, it } from 'vitest';
import { evaluateIterationBudgetCandidate } from '../scripts/iterationBudgetCore.mjs';

const environment = {
  browser: '151', executable: '/usr/bin/chromium', headed: true, software: false,
  adapter: { vendor: 'nvidia', architecture: 'pascal' },
};

const cross = (iterations: number, p95: number, core: number, surface: number) => ({
  environment: { ...environment, waterConstraintIterations: iterations },
  contract: { passed: true },
  implementations: {
    water2d: {
      adapter: environment.adapter,
      runtime: { constraintIterations: iterations, adaptiveIterations: false },
    },
  },
  comparison: { commonScene: { steadyState: {
    windowCount: 30,
    water2dSolverWallMs: { p50: p95 - 2, p95 },
    water2dGpuPassTiming: { totalGpuMs: { p50: p95 / 100 } },
    jeanTimexSolverWallMs: { p50: 486 },
    water2dQuality: {
      coreAbsoluteRelativeErrorP95: { p95: core },
      surfaceAbsoluteRelativeErrorP95: { p95: surface },
    },
  } } },
});

const longrun = (iterations: number, density: number) => ({
  environment: { ...environment, constraintIterationsOverride: iterations },
  totals: { scenes: 4, runs: 4, succeeded: 4, failed: 0 },
  scenes: ['rest', 'dam-break', 'rotation', 'impact'].map(name => ({
    id: `gpu-longrun-${name}-3d-pbf`, succeeded: 1, failed: 0,
    runs: [{ ok: true, constraintIterations: iterations, adaptiveIterations: false, gpuLongrun: {
      constraintIterations: iterations, adaptiveIterations: false, steps: 10_000, particles: 6_000,
      runtimeMs: iterations === 3 ? 10_000 : 8_000, finite: true, countConserved: true, failures: [],
      densityPostProjectionInteriorMeanAbsoluteRelativeError: { p95: density },
      densityPostProjectionInteriorMaximumRelativeError: { p95: density * 2 },
    } }],
  })),
});

describe('gate A/B du budget d’itérations', () => {
  it('accepte un gain supérieur à 10 % quand toutes les densités restent à +2 points', () => {
    const result = evaluateIterationBudgetCandidate({
      baselineCross: cross(3, 100, 0.3, 0.2),
      candidateCross: cross(2, 85, 0.31, 0.21),
      baselineLongrun: longrun(3, 0.22),
      candidateLongrun: longrun(2, 0.23),
    });
    expect(result.decision).toMatchObject({ passed: true, recommendation: 'accept-fixed-2' });
    expect(result.gates).toMatchObject({ wallP95Gain: true, coreDensityBounded: true });
  });

  it('rejette une variante rapide qui dégrade la densité', () => {
    const result = evaluateIterationBudgetCandidate({
      baselineCross: cross(3, 100, 0.3, 0.2),
      candidateCross: cross(2, 80, 0.7, 0.3),
      baselineLongrun: longrun(3, 0.22),
      candidateLongrun: longrun(2, 0.31),
    });
    expect(result.decision.recommendation).toBe('keep-fixed-3');
    expect(result.gates).toMatchObject({ wallP95Gain: true, coreDensityBounded: false });
    expect(result.decision.reasons).toEqual(expect.arrayContaining([
      expect.stringContaining('densité cœur'),
      expect.stringContaining('densité intérieure 3D'),
    ]));
  });
});
