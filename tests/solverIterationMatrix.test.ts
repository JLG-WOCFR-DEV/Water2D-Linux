import { describe, expect, it } from 'vitest';
import { createSolverIterationMatrix } from '../scripts/solverIterationMatrixCore.mjs';

const baseEnvironment = {
  browser: '151.0.7922.173',
  executable: '/usr/bin/chromium',
  headed: true,
  software: false,
  adapter: { vendor: 'nvidia', architecture: 'pascal' },
};

type FixtureOptions = {
  core?: number;
  surface?: number;
  wall?: number;
  longrun?: number;
  speed?: number;
  energy?: number;
  scale?: number;
};

const namedPasses = (prefix: string, budget: number) => Object.fromEntries(
  Array.from({ length: budget }, (_, index) => [index === 0 ? prefix : `${prefix}#${index + 1}`, { p95: 0.1 }]),
);

function crossReport(budget: number, options: FixtureOptions) {
  return {
    environment: { ...baseEnvironment, adapter: undefined, waterConstraintIterations: budget },
    implementations: {
      water2d: { adapter: baseEnvironment.adapter, runtime: { constraintIterations: budget, adaptiveIterations: false } },
    },
    contract: { passed: true },
    comparison: { commonScene: { steadyState: {
      windowCount: 30,
      water2dSolverWallMs: { p50: options.wall, p95: options.wall },
      water2dSolverWallMsVariation: { cvPct: 1 },
      water2dGpuPassTiming: { passes: {
        ...namedPasses('lambda', budget),
        ...namedPasses('deltaCalc', budget),
      } },
      water2dQuality: {
        finiteAll: true,
        outsideDomain: { max: 0 },
        coreAbsoluteRelativeErrorP95: { p95: options.core },
        surfaceAbsoluteRelativeErrorP95: { p95: options.surface },
      },
      jeanTimexSolverWallMs: { p50: 490 },
      jeanTimexQuality: { finiteAll: true, outsideDomain: { max: 0 } },
    } } },
  };
}

function longrunReport(budget: number, density: number) {
  return {
    environment: baseEnvironment,
    scenes: ['rest', 'dam-break', 'rotation', 'impact'].map(scene => ({
      id: scene,
      runs: [{
        ok: true,
        constraintIterations: budget,
        adaptiveIterations: false,
        gpuLongrun: {
          scene,
          steps: 10_000,
          particles: 6000,
          runtimeMs: 10_000,
          constraintIterations: budget,
          adaptiveIterations: false,
          finite: true,
          countConserved: true,
          failures: [],
          final: { outsideDomain: 0 },
          settlingRatio: 0,
          densityPostProjectionInteriorMeanAbsoluteRelativeError: { p95: density },
        },
      }],
    })),
  };
}

function tractionReport(budget: number, speed: number, energy: number, clamped = false) {
  const curve = {
    finite: true,
    countConserved: true,
    domainConserved: true,
    strainRecovery: clamped ? 0 : 0.01,
    effectiveSpecificStiffness: clamped ? 0 : 3,
    peakKineticEnergyPerParticle: clamped ? 0 : energy,
    maximumParticleSpeed: clamped ? 0 : speed,
    maximumSevereClumpRatio: clamped ? 0 : 0.1,
    finalInteriorDensityRatio: 1.02,
  };
  return {
    environment: baseEnvironment,
    scenes: [{
      id: 'gpu-traction-3d-pbf',
      succeeded: 3,
      failed: 0,
      runs: Array.from({ length: 3 }, () => ({
        ok: true,
        constraintIterations: budget,
        adaptiveIterations: false,
        gpuTraction: { steps: 240, particles: 4096, failures: [], curve },
      })),
    }],
  };
}

function scaleReport(budget: number, p95: number) {
  return {
    environment: baseEnvironment,
    scenes: [{
      id: 'scale-100k-3d-pbf',
      succeeded: 3,
      failed: 0,
      frameTimeMs: { p50: p95 - 1, p95 },
      runs: Array.from({ length: 3 }, () => ({
        ok: true,
        constraintIterations: budget,
        adaptiveIterations: false,
        capacity: 100_000,
      })),
    }],
  };
}

function budgetEvidence(budget: number, options: FixtureOptions) {
  return {
    cross: crossReport(budget, options),
    longrun: longrunReport(budget, options.longrun ?? 0.22),
    tractionPbf: tractionReport(budget, options.speed ?? 200, options.energy ?? 2000),
    tractionClamped: tractionReport(budget, 0, 0, true),
    scale: scaleReport(budget, options.scale ?? 19),
  };
}

const defaultEvidence = () => ({
  2: budgetEvidence(2, { core: 0.7, surface: 0.4, wall: 80, longrun: 0.31, speed: 100, energy: 1000, scale: 17.8 }),
  3: budgetEvidence(3, { core: 0.3, surface: 0.25, wall: 100, longrun: 0.22, speed: 200, energy: 2000, scale: 19.3 }),
  4: budgetEvidence(4, { core: 0.2, surface: 0.18, wall: 120, longrun: 0.17, speed: 1900, energy: 3000, scale: 22.2 }),
});

describe('matrice de décision des itérations solveur', () => {
  it('garde 3 quand 2 dégrade la densité et 4 casse traction et 100 k', () => {
    const report = createSolverIterationMatrix({ evidence: defaultEvidence(), generatedAt: '2026-09-01T00:00:00.000Z' });
    expect(report.decision).toMatchObject({ passed: true, recommendation: 'keep-fixed-3', productDefaultIterations: 3 });
    expect(report.candidates.lower2.accepted).toBe(false);
    expect(report.candidates.lower2.gates.density.passed).toBe(false);
    expect(report.candidates.higher4.accepted).toBe(false);
    expect(report.candidates.higher4.gates.traction.passed).toBe(false);
    expect(report.candidates.higher4.gates.scale.passed).toBe(false);
  });

  it('recommande 2 si le gain de coût ne sacrifie aucun gate physique', () => {
    const evidence = defaultEvidence();
    evidence[2] = budgetEvidence(2, { core: 0.31, surface: 0.26, wall: 80, longrun: 0.23, speed: 150, energy: 1500, scale: 17.8 });
    const report = createSolverIterationMatrix({ evidence });
    expect(report.candidates.lower2.accepted).toBe(true);
    expect(report.decision.recommendation).toBe('adopt-fixed-2');
  });

  it('recommande 4 si le gain physique est net et les budgets restent sûrs', () => {
    const evidence = defaultEvidence();
    evidence[4] = budgetEvidence(4, { core: 0.27, surface: 0.22, wall: 120, longrun: 0.19, speed: 300, energy: 2500, scale: 19.5 });
    const report = createSolverIterationMatrix({ evidence });
    expect(report.candidates.higher4.accepted).toBe(true);
    expect(report.decision.recommendation).toBe('adopt-fixed-4');
  });

  it('refuse une matrice mêlant plusieurs environnements', () => {
    const evidence = defaultEvidence();
    evidence[4].scale.environment = { ...baseEnvironment, browser: '152.0.0.0' };
    const report = createSolverIterationMatrix({ evidence });
    expect(report.evidence.environment.passed).toBe(false);
    expect(report.decision.passed).toBe(false);
  });

  it('refuse une preuve dont le budget mesuré n’est pas celui annoncé', () => {
    const evidence = defaultEvidence();
    evidence[2].scale.scenes[0].runs[0].constraintIterations = 3;
    const report = createSolverIterationMatrix({ evidence });
    expect(report.budgets[2].evidence.scale.passed).toBe(false);
    expect(report.evidence.budget2.passed).toBe(false);
    expect(report.decision.passed).toBe(false);
  });

  it('accepte la preuve 100 k historique du défaut fixe 3 sans champ adaptatif', () => {
    const evidence = defaultEvidence();
    Object.assign(evidence[3].scale.environment, { constraintIterationsOverride: null });
    for (const run of evidence[3].scale.scenes[0].runs) Reflect.deleteProperty(run, 'adaptiveIterations');
    const report = createSolverIterationMatrix({ evidence });
    expect(report.budgets[3].evidence.scale.passed).toBe(true);
    expect(report.decision.passed).toBe(true);
  });
});
