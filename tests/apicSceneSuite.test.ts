import { describe, expect, it } from 'vitest';
import { createApicSceneSuiteReport } from '../scripts/apicSceneSuiteCore.mjs';
import { APIC_SCENE_CONTRACTS, APIC_SCENE_IDS } from '../scripts/apicSceneMatrixCore.mjs';

const summary = (value: number) => ({ count: 90, min: value, p50: value, p95: value, max: value, mean: value });

const matrix = (scenario: string) => ({
  schemaVersion: 2,
  sceneContract: APIC_SCENE_CONTRACTS[scenario],
  environment: {
    browser: '151.0.7922.173', executable: '/usr/bin/chromium', headed: true, software: false,
    adapter: { vendor: 'nvidia', architecture: 'pascal' },
  },
  jeanAudit: { clean: true, commit: '9daf3ae' },
  thresholds: { requiredRuns: 3, requiredWindows: 90 },
  absoluteMetrics: Object.fromEntries(['apic', 'pic', 'flip'].map(mode => [mode, {
    solverWallMs: summary(2900), timingCvPct: 1,
    coreDensityAbsoluteP95: summary(0.1), surfaceDensityAbsoluteP95: summary(0.2),
    escapedOpenTop: summary(0), maximumParticleSpeed: summary(1),
    meanGridDivergence: summary(0.001), maximumGridDivergence: summary(0.01),
  }])),
  transferAudits: Object.fromEntries(['apic', 'pic', 'flip'].map(mode => [mode,
    Array.from({ length: 3 }, () => ({ transfer: mode, finite: true })),
  ])),
  ratios: { speed: null, throughput: null, quality: null },
  gates: Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`gate${index}`, true])),
  decision: { passed: true, recommendation: 'keep-apic-oracle-and-pic-flip-experimental' },
});

describe('gate de suite APIC/PIC/FLIP quatre scènes', () => {
  it('qualifie quatre matrices homogènes sans ratios croisés', () => {
    const report = createApicSceneSuiteReport({ matrices: APIC_SCENE_IDS.map(matrix) });
    expect(report.coverage).toEqual({
      matrices: 4,
      modesPerScene: 3,
      minimumLogicalRuns: 36,
      minimumCandidateWindows: 1080,
      transferAudits: 36,
      matrixGatesPassed: 96,
      matrixGateTotal: 96,
    });
    expect(Object.values(report.gates).every(Boolean)).toBe(true);
    expect(report.decision).toEqual({
      passed: true,
      recommendation: 'keep-apic-oracle-and-pic-flip-experimental-across-four-scenes',
      reasons: [],
    });
  });

  it('rejette une scène absente ou dupliquée', () => {
    const matrices = APIC_SCENE_IDS.map(matrix);
    matrices[3] = matrix('rest');
    const report = createApicSceneSuiteReport({ matrices });
    expect(report.gates.sceneCoverage).toBe(false);
    expect(report.decision.passed).toBe(false);
  });

  it('rejette un environnement différent, un gate rouge ou un ratio inventé', () => {
    const matrices = APIC_SCENE_IDS.map(matrix);
    matrices[1].environment.adapter.architecture = 'ada';
    matrices[2].gates.gate4 = false;
    (matrices[3].ratios as { speed: number | null }).speed = 2;
    const report = createApicSceneSuiteReport({ matrices });
    expect(report.gates).toMatchObject({
      realChromiumSameEnvironment: false,
      matricesQualified: false,
      ratiosAbsent: false,
      matrixGateCoverage: false,
    });
  });
});
