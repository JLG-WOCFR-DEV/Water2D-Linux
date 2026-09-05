import { describe, expect, it } from 'vitest';
import { createApicTransferMatrixReport } from '../scripts/apicTransferMatrixCore.mjs';

const summary = (value: number) => ({ count: 90, min: value, p50: value, p95: value, max: value, mean: value });

const audit = (mode: 'apic' | 'pic' | 'flip') => ({
  reference: 'interior-affine-lattice-v1',
  transfer: mode,
  finite: true,
  relativeLinearMomentumError: 1e-12,
  relativeAngularMomentumError: mode === 'apic' ? 0 : mode === 'pic' ? 0.0017 : 0.00008,
  relativeKineticEnergyChange: mode === 'apic' ? 0 : mode === 'pic' ? -0.0034 : -0.00017,
});

const sceneId = (scenario: string) => ({
  rest: 'rest-open-top-v1',
  'dam-break': 'dam-break-open-top-v1',
  rotation: 'rigid-rotation-open-top-v1',
  impact: 'slug-impact-open-top-v1',
})[scenario];

const report = (mode: 'apic' | 'pic' | 'flip', scenario = 'dam-break') => ({
  environment: {
    browser: '151.0.7922.173', executable: '/usr/bin/chromium', headed: true, software: false,
    adapter: { vendor: 'nvidia', architecture: 'pascal' },
  },
  scene: {
    id: sceneId(scenario),
    scenario,
    particleCount: 2860,
    spacing: 11 / 70,
    timestep: 1 / 120,
    gravity: scenario === 'rotation' ? 0 : 12,
    bounds: { width: 12, height: 7, openTop: true },
    initialCondition: scenario,
  },
  jeanAudit: { clean: true, commit: '9daf3ae' },
  configuration: { transfer: mode },
  variants: {
    pbf: {
      physical: {
        finiteAll: true, countConserved: true, outsideDomain: summary(0),
        maximumBoundaryOvershoot: summary(0.01), escapedOpenTop: summary(scenario === 'dam-break' ? 50 : 0),
      },
    },
    apic: {
      succeeded: 3,
      measuredWindows: 90,
      initialInjectionPassed: true,
      visualPassed: true,
      solverWallMs: summary(2900),
      solverWallMsVariation: { stable: true, cvPct: 1 },
      quality: {
        coreAbsoluteRelativeErrorP95: summary(0.15),
        surfaceAbsoluteRelativeErrorP95: summary(0.3),
      },
      physical: {
        finiteAll: true,
        countConserved: true,
        outsideDomain: summary(0),
        maximumBoundaryOvershoot: summary(0.01),
        escapedOpenTop: summary(scenario === 'dam-break' ? 100 : 0),
        maximumParticleSpeed: summary(12),
        meanGridDivergence: summary(0.005),
        maximumGridDivergence: summary(0.03),
      },
      runs: Array.from({ length: 3 }, (_, index) => ({
        index,
        transferAudit: audit(mode),
        windows: Array.from({ length: 30 }, () => ({
          quality: {
            densityRelativeError: {
              all: { absoluteRelativeError: { p95: 0.3 } },
              core: { particleCount: 100, absoluteRelativeError: { p95: 0.15 } },
              surface: { absoluteRelativeError: { p95: 0.3 } },
            },
          },
        })),
      })),
    },
  },
  comparison: { speedRatio: null, throughputRatio: null, qualityRatio: null },
  decision: mode === 'apic'
    ? { passed: true, recommendation: 'keep-apic-as-qualified-experimental-oracle' }
    : { passed: false, recommendation: `keep-${mode}-experimental` },
});

describe('gate matrice APIC/PIC/FLIP', () => {
  it('qualifie les contrats propres aux trois transferts sans ratio croisé', () => {
    const matrix = createApicTransferMatrixReport({
      reports: { apic: report('apic'), pic: report('pic'), flip: report('flip') },
    });
    expect(matrix.decision).toEqual({
      passed: true,
      recommendation: 'keep-apic-oracle-and-pic-flip-experimental',
      reasons: [],
    });
    expect(Object.values(matrix.gates).every(Boolean)).toBe(true);
    expect(matrix.ratios).toEqual({ speed: null, throughput: null, quality: null });
  });

  it('rejette une injection d’énergie FLIP ou un ratio inventé', () => {
    const flip: any = report('flip');
    for (const run of flip.variants.apic.runs) run.transferAudit.relativeKineticEnergyChange = 0.1;
    flip.comparison.speedRatio = 2;
    const matrix = createApicTransferMatrixReport({
      reports: { apic: report('apic'), pic: report('pic'), flip },
    });
    expect(matrix.gates).toMatchObject({
      flipHybridDissipationBounded: false,
      ratiosAbsent: false,
    });
    expect(matrix.decision.passed).toBe(false);
  });

  it('qualifie un repos commun seulement sans éjection par le haut', () => {
    const reports = {
      apic: report('apic', 'rest'),
      pic: report('pic', 'rest'),
      flip: report('flip', 'rest'),
    };
    const matrix = createApicTransferMatrixReport({ reports });
    expect(matrix.gates).toMatchObject({ sameQualifiedScene: true, openTopBounded: true });
    expect(matrix.sceneContract).toMatchObject({ scenario: 'rest', maximumEscapedOpenTopRatio: 0 });
    expect(matrix.decision.passed).toBe(true);

    reports.flip.variants.apic.physical.escapedOpenTop = summary(1);
    expect(createApicTransferMatrixReport({ reports }).gates.openTopBounded).toBe(false);
  });

  it('rejette un mode mal étiqueté ou une scène différente', () => {
    const pic: any = report('pic');
    pic.configuration.transfer = 'apic';
    const flip: any = report('flip');
    flip.scene.id = 'rest-open-top-v1';
    const matrix = createApicTransferMatrixReport({ reports: { apic: report('apic'), pic, flip } });
    expect(matrix.gates).toMatchObject({ modeCoverage: false, sameQualifiedScene: false });
  });
});
