import { describe, expect, it } from 'vitest';
import { createApicBenchmarkReport } from '../scripts/apicBenchmarkCore.mjs';

const summary = (value: number) => ({ count: 1, min: value, p50: value, p95: value, max: value, mean: value });
const quality = (core = 0.1, surface = 0.2) => ({
  finite: true,
  outsideDomain: 0,
  maximumBoundaryOvershoot: 0,
  escapedOpenTop: 50,
  densityRelativeError: {
    all: { particleCount: 2860, absoluteRelativeError: summary(0.25) },
    core: { particleCount: 200, absoluteRelativeError: summary(core) },
    surface: { particleCount: 2660, absoluteRelativeError: summary(surface) },
  },
});
const physical = (override = {}) => ({
  particleCount: 2860,
  totalMass: 2860,
  finite: true,
  outsideDomain: 0,
  escapedOpenTop: 50,
  maximumSpeed: 12,
  gridDivergence: { meanAbsolute: 0.005, maximumAbsolute: 0.03 },
  ...override,
});
const runs = (apic: boolean, override: Record<string, unknown> = {}) => Array.from({ length: 3 }, (_, index) => ({
  index,
  attempt: 1,
  attemptFailures: [] as Array<{ attempt: number; error: string }>,
  ok: true,
  initialInjection: { passed: true, maxPositionDelta: 0, maxVelocityDelta: 0 },
  transferAudit: apic ? {
    reference: 'interior-affine-lattice-v1',
    transfer: 'apic',
    finite: true,
    relativeLinearMomentumError: 1e-12,
    relativeAngularMomentumError: 1e-12,
    relativeKineticEnergyChange: -1e-12,
  } : null,
  primeWallMs: 10,
  settlingWindows: [],
  windows: Array.from({ length: 30 }, (_, window) => ({
    index: window,
    warmupWallMs: 20,
    solverWallMs: (apic ? 3000 : 100) + index * 0.1,
    quality: quality(),
    physical: physical(apic ? {} : {
      gridDivergence: { meanAbsolute: 0, maximumAbsolute: 0, unavailableForPbf: true },
    }),
  })),
  visual: { lumaStddev: 20 },
  screenshot: `run-${index}.png`,
  ...override,
}));

const input = () => ({
  environment: {
    executable: '/usr/bin/chromium', headed: true, software: false, sameBrowserContext: true,
    adapter: { vendor: 'nvidia', architecture: 'pascal' },
  },
  revisions: { water2d: { commit: 'abc' }, jeanTimex: { commit: '9daf3ae' } },
  jeanAudit: { commit: '9daf3ae', clean: true },
  scene: {
    id: 'dam-break-open-top-v1', scenario: 'dam-break', particleCount: 2860, spacing: 11 / 70,
  },
  configuration: { transfer: 'apic' },
  pbfRuns: runs(false),
  apicRuns: runs(true),
});

describe('gate APIC/PBF 2D', () => {
  it('accepte l’oracle expérimental conservatif et interdit les ratios croisés', () => {
    const report = createApicBenchmarkReport(input());
    expect(report.decision).toMatchObject({
      passed: true,
      recommendation: 'keep-apic-as-qualified-experimental-oracle',
    });
    expect(report.comparison).toMatchObject({ speedRatio: null, throughputRatio: null, qualityRatio: null });
    expect(report.variants.pbf.physical.gridDivergenceAvailable).toBe(false);
    expect(report.variants.apic.physical.gridDivergenceAvailable).toBe(true);
    expect(report.gates).toMatchObject({
      apicTransferAngularMomentum: true,
      apicTransferEnergyPreserved: true,
      transferAuditMatchesMode: true,
      apicFiniteAndConservative: true,
      noCrossSolverRatios: true,
    });
  });

  it('rejette une perte de moment et une sortie de domaine', () => {
    const candidate = input();
    candidate.apicRuns = runs(true).map(run => ({
      ...run,
      transferAudit: { ...run.transferAudit!, relativeAngularMomentumError: 0.1 },
      windows: run.windows.map(window => ({
        ...window,
        physical: physical({ outsideDomain: 1 }),
      })),
    }));
    const report = createApicBenchmarkReport(candidate);
    expect(report.decision.recommendation).toBe('keep-apic-isolated');
    expect(report.gates).toMatchObject({
      apicTransferAngularMomentum: false,
      apicFiniteAndConservative: false,
    });
  });

  it('rejette une dissipation du champ affine masquée par le seul critère de non-croissance', () => {
    const candidate = input();
    candidate.apicRuns = runs(true).map(run => ({
      ...run,
      transferAudit: { ...run.transferAudit!, relativeKineticEnergyChange: -0.1 },
    }));
    const report = createApicBenchmarkReport(candidate);
    expect(report.decision.recommendation).toBe('keep-apic-isolated');
    expect(report.gates.apicTransferEnergyPreserved).toBe(false);
  });

  it('sépare la qualité du transfert de la couverture d’une prévisualisation', () => {
    const candidate = input();
    candidate.pbfRuns = candidate.pbfRuns.slice(0, 1);
    candidate.apicRuns = candidate.apicRuns.slice(0, 1);
    const report = createApicBenchmarkReport(candidate);
    expect(report.gates).toMatchObject({
      runCoverage: false,
      apicTransferAuditCoverage: false,
      apicTransferLinearMomentum: true,
      apicTransferAngularMomentum: true,
      apicTransferEnergyPreserved: true,
    });
  });

  it('publie la provenance des reprises sans mélanger une tentative abandonnée', () => {
    const candidate = input();
    candidate.pbfRuns[0] = {
      ...candidate.pbfRuns[0], attempt: 2, attemptFailures: [{ attempt: 1, error: 'renderer fermé' }],
    };
    candidate.apicRuns[0] = {
      ...candidate.apicRuns[0], attempt: 2, attemptFailures: [{ attempt: 1, error: 'renderer fermé' }],
    };
    const report = createApicBenchmarkReport(candidate);
    expect(report.variants.pbf.runs[0]).toMatchObject({
      attempt: 2,
      attemptFailures: [{ attempt: 1, error: 'renderer fermé' }],
      ok: true,
    });
    expect(report.variants.apic.measuredWindows).toBe(90);
  });

  it('impose zéro éjection au repos au PBF comme au candidat', () => {
    const candidate = input();
    candidate.scene = { ...candidate.scene, id: 'rest-open-top-v1', scenario: 'rest' };
    const atRest = (source: ReturnType<typeof runs>) => source.map(run => ({
      ...run,
      windows: run.windows.map(window => ({
        ...window,
        quality: { ...window.quality, escapedOpenTop: 0 },
        physical: { ...window.physical, escapedOpenTop: 0 },
      })),
    }));
    candidate.pbfRuns = atRest(candidate.pbfRuns);
    candidate.apicRuns = atRest(candidate.apicRuns);
    expect(createApicBenchmarkReport(candidate).gates.openTopBounded).toBe(true);

    candidate.pbfRuns[0].windows[0].physical.escapedOpenTop = 1;
    expect(createApicBenchmarkReport(candidate).gates.openTopBounded).toBe(false);
  });

  it('ne promeut pas une exploration PIC ou FLIP sous le verdict APIC', () => {
    const candidate = input();
    candidate.configuration = { transfer: 'flip' };
    candidate.apicRuns = runs(true).map(run => ({
      ...run,
      transferAudit: { ...run.transferAudit!, transfer: 'flip' },
    }));
    const report = createApicBenchmarkReport(candidate);
    expect(report.variants.apic.name).toContain('FLIP');
    expect(report.gates.apicModeQualified).toBe(false);
    expect(report.decision.recommendation).toBe('keep-flip-experimental');
  });

  it('qualifie les quatre contrats de scène V13 et verrouille leur provenance', () => {
    for (const [scenario, id] of [
      ['rest', 'rest-open-top-v1'],
      ['dam-break', 'dam-break-open-top-v1'],
      ['rotation', 'rigid-rotation-open-top-v1'],
      ['impact', 'slug-impact-open-top-v1'],
    ]) {
      const candidate = input();
      candidate.scene = { ...candidate.scene, id, scenario };
      expect(createApicBenchmarkReport(candidate).gates.qualifiedScene).toBe(true);
    }

    const wrongScene = input();
    wrongScene.scene = { ...wrongScene.scene, id: 'rest-open-top-v2', scenario: 'rest' };
    expect(createApicBenchmarkReport(wrongScene).gates.qualifiedScene).toBe(false);

    const wrongAudit = input();
    wrongAudit.apicRuns = runs(true).map(run => ({
      ...run,
      transferAudit: { ...run.transferAudit!, transfer: 'pic' },
    }));
    const report = createApicBenchmarkReport(wrongAudit);
    expect(report.gates.transferAuditMatchesMode).toBe(false);
    expect(report.decision.passed).toBe(false);
  });
});
