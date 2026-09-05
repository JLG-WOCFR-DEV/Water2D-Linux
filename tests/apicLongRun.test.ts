import { describe, expect, it } from 'vitest';
import {
  APIC_LONG_RUN_MODES,
  APIC_LONG_RUN_SCENE_CONTRACTS,
  createApicLongRunReport,
  createApicLongRunSceneCase,
} from '../scripts/apicLongRunCore.mjs';
import { APIC_SCENE_IDS } from '../scripts/apicSceneMatrixCore.mjs';

const physical = (overrides: Record<string, unknown> = {}) => ({
  particleCount: 2860,
  totalMass: 2860,
  finite: true,
  outsideDomain: 0,
  escapedOpenTop: 0,
  maximumBoundaryOvershoot: 0,
  centreOfMass: { x: 0, y: 0 },
  linearMomentum: { x: 0, y: 0, magnitude: 0 },
  orbitalAngularMomentum: 10,
  kineticEnergy: 100,
  potentialEnergy: 900,
  mechanicalEnergy: 1000,
  maximumSpeed: 2,
  gridDivergence: { maximumAbsolute: 0.03, meanAbsolute: 0.004, fluidCellCount: 500 },
  gridVorticity: { maximumAbsolute: 3, meanAbsolute: 0.5, rms: 0.7, fluidCellCount: 500 },
  particleVelocityNoise: {
    maximumResidualSpeed: 0,
    meanResidualSpeed: 0,
    rmsResidualSpeed: 0,
    relativeKineticEnergy: 0,
    particleCount: 2860,
  },
  ...overrides,
});

const run = (scene: string, transfer: string) => ({
  ok: true,
  sceneContract: APIC_LONG_RUN_SCENE_CONTRACTS[scene],
  transfer,
  totalSteps: 10_000,
  checkpointStride: 250,
  solverWallMs: 100_000,
  checkpoints: [
    { step: 0, cumulativeWallMs: 0, physical: physical() },
    { step: 250, cumulativeWallMs: 2500, physical: physical() },
    { step: 10_000, cumulativeWallMs: 100_000, physical: physical({ mechanicalEnergy: 900 }) },
  ],
  screenshot: `/tmp/${scene}-${transfer}.png`,
  visual: { nonBlackPct: 25, lumaStddev: 10 },
});

const input = () => ({
  environment: {
    browser: '151.0.7922.173', executable: '/usr/bin/chromium', headed: true, software: false,
    viewport: '1280x720@1', adapter: { vendor: 'nvidia', architecture: 'pascal' },
  },
  revisions: { water2d: { commit: 'abc' }, jeanTimex: { commit: '9daf3ae' } },
  jeanAudit: { clean: true, commit: '9daf3ae' },
  runnerDiagnostics: { browserLaunches: 1, lifecycleEvents: [] },
  configuration: {
    steps: 10_000,
    checkpointStride: 250,
    ratios: { speed: null, throughput: null, quality: null },
    productIntegration: false,
  },
  runs: APIC_SCENE_IDS.flatMap(scene => APIC_LONG_RUN_MODES.map(transfer => run(scene, transfer))),
});

describe('gate APIC/PIC/FLIP long-run quatre scènes', () => {
  it('ferme seulement la rotation longue sans modifier les autres contrats', () => {
    expect(createApicLongRunSceneCase('rotation').scene).toMatchObject({
      id: 'rigid-rotation-closed-top-v2',
      bounds: { openTop: false },
      longRunBoundary: 'closed-top',
    });
    expect(createApicLongRunSceneCase('rest').scene).toMatchObject({
      id: 'rest-open-top-v1',
      bounds: { openTop: true },
    });
  });

  it('qualifie 12 trajectoires continues de 10 000 pas', () => {
    const report = createApicLongRunReport(input());
    expect(report.coverage).toEqual({
      scenes: 4,
      modesPerScene: 3,
      profiles: 12,
      cumulativeSteps: 120_000,
      checkpoints: 36,
      captures: 12,
    });
    expect(Object.values(report.gates).every(Boolean)).toBe(true);
    expect(report.decision).toEqual({
      passed: true,
      recommendation: 'defer-webgpu-port-keep-apic-oracle',
      reasons: [],
    });
  });

  it('rejette une trajectoire réinitialisée, courte ou dupliquée', () => {
    const candidate = input();
    candidate.runs[0].checkpoints[1].step = 0;
    candidate.runs[1].totalSteps = 9999;
    candidate.runs[2] = run('rest', 'pic');
    const report = createApicLongRunReport(candidate);
    expect(report.gates.profileCoverage).toBe(false);
    expect(report.gates.continuousHorizon).toBe(false);
    expect(report.decision.passed).toBe(false);
  });

  it('rejette injection d’énergie, bruit FLIP, fuite ou faux statut produit', () => {
    const candidate = input();
    candidate.runs[0].checkpoints[1].physical.mechanicalEnergy = 1100;
    candidate.runs.at(-1)!.checkpoints[1].physical.particleVelocityNoise.relativeKineticEnergy = 2;
    candidate.runs[3].checkpoints[1].physical.outsideDomain = 1;
    candidate.configuration.productIntegration = true;
    (candidate.configuration as Record<string, unknown>).thresholds = {
      maximumMechanicalEnergyGrowthRatio: 999,
    };
    const report = createApicLongRunReport(candidate);
    expect(report.gates).toMatchObject({
      mechanicalEnergyBounded: false,
      transferNoiseBounded: false,
      sideAndBottomBounded: false,
      productStatusHonest: false,
    });
  });
});
