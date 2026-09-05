import { APIC_SCENE_CONTRACTS, APIC_SCENE_IDS } from './apicSceneMatrixCore.mjs';

const MODES = Object.freeze(['apic', 'pic', 'flip']);

const environmentSignature = environment => JSON.stringify({
  browser: environment?.browser,
  executable: environment?.executable,
  headed: environment?.headed,
  software: environment?.software,
  vendor: environment?.adapter?.vendor,
  architecture: environment?.adapter?.architecture,
});

const finiteSummary = summary => summary
  && Number.isFinite(summary.count)
  && summary.count >= 90
  && ['min', 'p50', 'p95', 'max', 'mean'].every(key => Number.isFinite(summary[key]));

export function createApicSceneSuiteReport({ matrices }) {
  const provided = Array.isArray(matrices) ? matrices.filter(Boolean) : [];
  const byScenario = {};
  const duplicates = [];
  for (const matrix of provided) {
    const scenario = matrix?.sceneContract?.scenario;
    if (!scenario) continue;
    if (byScenario[scenario]) duplicates.push(scenario);
    else byScenario[scenario] = matrix;
  }
  const ordered = APIC_SCENE_IDS.map(scenario => byScenario[scenario]).filter(Boolean);
  const reference = byScenario['dam-break'] ?? ordered[0] ?? null;
  const expectedEnvironment = environmentSignature(reference?.environment);
  const expectedJeanCommit = reference?.jeanAudit?.commit;
  const matrixGateTotal = ordered.reduce((sum, matrix) => sum + Object.keys(matrix?.gates ?? {}).length, 0);
  const matrixGatesPassed = ordered.reduce(
    (sum, matrix) => sum + Object.values(matrix?.gates ?? {}).filter(Boolean).length,
    0,
  );
  const transferAuditCount = ordered.reduce((sum, matrix) => sum + MODES.reduce(
    (modeSum, mode) => modeSum + (matrix?.transferAudits?.[mode]?.length ?? 0),
    0,
  ), 0);
  const gates = {
    sceneCoverage: APIC_SCENE_IDS.every(scenario => Boolean(byScenario[scenario]))
      && duplicates.length === 0
      && provided.length === APIC_SCENE_IDS.length,
    sceneContractsLocked: APIC_SCENE_IDS.every(scenario => {
      const expected = APIC_SCENE_CONTRACTS[scenario];
      const actual = byScenario[scenario]?.sceneContract;
      return actual?.id === expected.id
        && actual?.particleCount === expected.particleCount
        && actual?.maximumEscapedOpenTopRatio === expected.maximumEscapedOpenTopRatio;
    }),
    matricesQualified: APIC_SCENE_IDS.every(scenario => {
      const matrix = byScenario[scenario];
      return matrix?.decision?.passed === true
        && matrix.decision.recommendation === 'keep-apic-oracle-and-pic-flip-experimental'
        && Object.values(matrix?.gates ?? {}).length > 0
        && Object.values(matrix.gates).every(Boolean);
    }),
    realChromiumSameEnvironment: ordered.length === APIC_SCENE_IDS.length
      && reference?.environment?.executable === '/usr/bin/chromium'
      && reference?.environment?.headed === true
      && reference?.environment?.software === false
      && ordered.every(matrix => environmentSignature(matrix.environment) === expectedEnvironment),
    jeanReferenceLocked: typeof expectedJeanCommit === 'string'
      && expectedJeanCommit.length >= 7
      && ordered.every(matrix => matrix?.jeanAudit?.clean === true
        && matrix.jeanAudit.commit === expectedJeanCommit),
    transferCoverage: APIC_SCENE_IDS.every(scenario => MODES.every(mode => (
      (byScenario[scenario]?.transferAudits?.[mode]?.length ?? 0) >= 3
      && byScenario[scenario].transferAudits[mode].every(audit => (
        audit?.transfer === mode && audit?.finite === true
      ))
    ))),
    absoluteMetricCoverage: APIC_SCENE_IDS.every(scenario => MODES.every(mode => {
      const metrics = byScenario[scenario]?.absoluteMetrics?.[mode];
      return finiteSummary(metrics?.solverWallMs)
        && Number.isFinite(metrics?.timingCvPct)
        && finiteSummary(metrics?.coreDensityAbsoluteP95)
        && finiteSummary(metrics?.surfaceDensityAbsoluteP95)
        && finiteSummary(metrics?.escapedOpenTop)
        && finiteSummary(metrics?.maximumParticleSpeed)
        && finiteSummary(metrics?.meanGridDivergence)
        && finiteSummary(metrics?.maximumGridDivergence);
    })),
    ratiosAbsent: APIC_SCENE_IDS.every(scenario => {
      const ratios = byScenario[scenario]?.ratios;
      return ratios?.speed === null && ratios?.throughput === null && ratios?.quality === null;
    }),
    matrixGateCoverage: matrixGateTotal >= APIC_SCENE_IDS.length * 24
      && matrixGatesPassed === matrixGateTotal,
  };
  const reasons = Object.entries(gates).filter(([, passed]) => !passed).map(([gate]) => gate);
  const passed = reasons.length === 0;
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scenarios: [...APIC_SCENE_IDS],
    environment: reference?.environment ?? null,
    jeanAudit: reference?.jeanAudit ?? null,
    coverage: {
      matrices: ordered.length,
      modesPerScene: MODES.length,
      minimumLogicalRuns: ordered.length * MODES.length * 3,
      minimumCandidateWindows: ordered.length * MODES.length * 90,
      transferAudits: transferAuditCount,
      matrixGatesPassed,
      matrixGateTotal,
    },
    sceneContracts: Object.fromEntries(APIC_SCENE_IDS.map(scenario => [
      scenario,
      byScenario[scenario]?.sceneContract ?? null,
    ])),
    absoluteMetrics: Object.fromEntries(APIC_SCENE_IDS.map(scenario => [
      scenario,
      byScenario[scenario]?.absoluteMetrics ?? null,
    ])),
    ratios: { speed: null, throughput: null, quality: null },
    gates,
    decision: {
      passed,
      recommendation: passed
        ? 'keep-apic-oracle-and-pic-flip-experimental-across-four-scenes'
        : 'keep-four-scene-suite-unqualified',
      reasons,
    },
  };
}
