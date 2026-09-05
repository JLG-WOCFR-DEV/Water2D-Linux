import { APIC_SCENE_CONTRACTS, isQualifiedApicScene } from './apicSceneMatrixCore.mjs';

export const APIC_TRANSFER_MATRIX_THRESHOLDS = Object.freeze({
  requiredRuns: 3,
  requiredWindows: 90,
  maximumTimingCvPct: 5,
  maximumLinearMomentumError: 1e-8,
  maximumApicAngularMomentumError: 1e-8,
  maximumApicEnergyError: 1e-8,
  maximumPicAngularMomentumError: 0.01,
  maximumPicEnergyLoss: 0.02,
  maximumFlipAngularMomentumError: 0.005,
  maximumFlipEnergyLoss: 0.01,
  maximumMeanGridDivergence: 0.02,
  maximumGridDivergence: 0.1,
  maximumParticleSpeed: 50,
  maximumEscapedOpenTopRatio: 0.2,
  maximumBoundaryOvershootSpacingRatio: 0.25,
  maximumAllDensityErrorP95: 0.5,
  maximumCoreDensityErrorP95: 0.45,
  maximumSurfaceDensityErrorP95: 0.45,
});

const MODES = Object.freeze(['apic', 'pic', 'flip']);

const finiteAtMost = (value, maximum) => Number.isFinite(value) && value <= maximum;
const between = (value, minimum, maximum) => (
  Number.isFinite(value) && value >= minimum && value <= maximum
);

const candidateWindows = report => (report?.variants?.apic?.runs ?? [])
  .flatMap(run => run?.windows ?? []);

const audits = report => (report?.variants?.apic?.runs ?? [])
  .map(run => run?.transferAudit)
  .filter(Boolean);

const sceneSignature = scene => JSON.stringify({
  id: scene?.id,
  scenario: scene?.scenario,
  particleCount: scene?.particleCount,
  spacing: scene?.spacing,
  timestep: scene?.timestep,
  gravity: scene?.gravity,
  bounds: scene?.bounds,
  initialCondition: scene?.initialCondition,
});

const absoluteCandidate = report => ({
  solverWallMs: report.variants.apic.solverWallMs,
  timingCvPct: report.variants.apic.solverWallMsVariation.cvPct,
  coreDensityAbsoluteP95: report.variants.apic.quality.coreAbsoluteRelativeErrorP95,
  surfaceDensityAbsoluteP95: report.variants.apic.quality.surfaceAbsoluteRelativeErrorP95,
  escapedOpenTop: report.variants.apic.physical.escapedOpenTop,
  maximumParticleSpeed: report.variants.apic.physical.maximumParticleSpeed,
  meanGridDivergence: report.variants.apic.physical.meanGridDivergence,
  maximumGridDivergence: report.variants.apic.physical.maximumGridDivergence,
});

export function createApicTransferMatrixReport({ reports, thresholds = APIC_TRANSFER_MATRIX_THRESHOLDS }) {
  const byMode = Object.fromEntries(MODES.map(mode => [mode, reports?.[mode] ?? null]));
  const present = MODES.map(mode => byMode[mode]).filter(Boolean);
  const modeMatches = MODES.every(mode => byMode[mode]?.configuration?.transfer === mode);
  const reference = byMode.apic;
  const referenceSceneSignature = sceneSignature(reference?.scene);
  const sameScene = present.length === MODES.length && present.every(
    report => sceneSignature(report.scene) === referenceSceneSignature,
  );
  const sceneContract = APIC_SCENE_CONTRACTS[reference?.scene?.scenario] ?? null;
  const sameEnvironment = present.length === MODES.length && present.every(report => (
    report.environment?.browser === reference?.environment?.browser
      && report.environment?.executable === '/usr/bin/chromium'
      && report.environment?.headed === true
      && report.environment?.software === false
      && report.environment?.adapter?.vendor === reference?.environment?.adapter?.vendor
      && report.environment?.adapter?.architecture === reference?.environment?.adapter?.architecture
  ));
  const sameJeanReference = present.length === MODES.length && present.every(
    report => report.jeanAudit?.clean === true
      && report.jeanAudit?.commit === reference?.jeanAudit?.commit,
  );
  const allAudits = Object.fromEntries(MODES.map(mode => [mode, audits(byMode[mode])]));
  const allWindows = Object.fromEntries(MODES.map(mode => [mode, candidateWindows(byMode[mode])]));
  const eachMode = predicate => MODES.every(mode => predicate(byMode[mode], mode));
  const eachAudit = predicate => MODES.every(mode => (
    allAudits[mode].length >= thresholds.requiredRuns
      && allAudits[mode].every(audit => audit.transfer === mode && audit.finite === true && predicate(audit, mode))
  ));
  const densityMaximum = (report, region) => Math.max(
    0,
    ...candidateWindows(report).map(
      window => window?.quality?.densityRelativeError?.[region]?.absoluteRelativeError?.p95,
    ).filter(Number.isFinite),
  );
  const coreMinimum = report => Math.min(
    Infinity,
    ...candidateWindows(report).map(
      window => window?.quality?.densityRelativeError?.core?.particleCount,
    ).filter(Number.isFinite),
  );
  const gates = {
    modeCoverage: present.length === MODES.length && modeMatches,
    realChromiumSameEnvironment: sameEnvironment,
    sameQualifiedScene: sameScene && isQualifiedApicScene(reference?.scene),
    jeanReferenceLocked: sameJeanReference,
    runCoverage: eachMode(report => report?.variants?.apic?.succeeded >= thresholds.requiredRuns),
    windowCoverage: eachMode(report => report?.variants?.apic?.measuredWindows >= thresholds.requiredWindows),
    initialIdentity: eachMode(report => report?.variants?.apic?.initialInjectionPassed === true),
    finiteMassAndDomain: eachMode(report => report?.variants?.apic?.physical?.finiteAll === true
      && report?.variants?.apic?.physical?.countConserved === true
      && report?.variants?.apic?.physical?.outsideDomain?.max === 0),
    pbfReferencesValid: eachMode(report => report?.variants?.pbf?.physical?.finiteAll === true
      && report?.variants?.pbf?.physical?.countConserved === true
      && report?.variants?.pbf?.physical?.outsideDomain?.max === 0),
    boundaryOvershootBounded: eachMode(report => (
      finiteAtMost(report?.variants?.apic?.physical?.maximumBoundaryOvershoot?.max,
        report.scene.spacing * thresholds.maximumBoundaryOvershootSpacingRatio)
        && finiteAtMost(report?.variants?.pbf?.physical?.maximumBoundaryOvershoot?.max,
          report.scene.spacing * thresholds.maximumBoundaryOvershootSpacingRatio)
    )),
    transferAuditCoverage: MODES.every(mode => allAudits[mode].length >= thresholds.requiredRuns),
    linearMomentumConserved: eachAudit(
      audit => finiteAtMost(audit.relativeLinearMomentumError, thresholds.maximumLinearMomentumError),
    ),
    apicAffineConserved: allAudits.apic.length >= thresholds.requiredRuns
      && allAudits.apic.every(audit => (
        finiteAtMost(audit.relativeAngularMomentumError, thresholds.maximumApicAngularMomentumError)
          && finiteAtMost(Math.abs(audit.relativeKineticEnergyChange), thresholds.maximumApicEnergyError)
      )),
    picDissipationBounded: allAudits.pic.length >= thresholds.requiredRuns
      && allAudits.pic.every(audit => (
        finiteAtMost(audit.relativeAngularMomentumError, thresholds.maximumPicAngularMomentumError)
          && between(audit.relativeKineticEnergyChange, -thresholds.maximumPicEnergyLoss, 1e-8)
      )),
    flipHybridDissipationBounded: allAudits.flip.length >= thresholds.requiredRuns
      && allAudits.flip.every(audit => (
        finiteAtMost(audit.relativeAngularMomentumError, thresholds.maximumFlipAngularMomentumError)
          && between(audit.relativeKineticEnergyChange, -thresholds.maximumFlipEnergyLoss, 1e-8)
      )),
    incompressibilityBounded: eachMode(report => (
      finiteAtMost(report?.variants?.apic?.physical?.meanGridDivergence?.max,
        thresholds.maximumMeanGridDivergence)
        && finiteAtMost(report?.variants?.apic?.physical?.maximumGridDivergence?.max,
          thresholds.maximumGridDivergence)
    )),
    speedBounded: eachMode(report => finiteAtMost(
      report?.variants?.apic?.physical?.maximumParticleSpeed?.max,
      thresholds.maximumParticleSpeed,
    )),
    openTopBounded: eachMode(report => {
      const maximumRatio = APIC_SCENE_CONTRACTS[report?.scene?.scenario]
        ?.maximumEscapedOpenTopRatio ?? thresholds.maximumEscapedOpenTopRatio;
      const maximum = report.scene.particleCount * maximumRatio;
      return finiteAtMost(report?.variants?.apic?.physical?.escapedOpenTop?.max, maximum)
        && finiteAtMost(report?.variants?.pbf?.physical?.escapedOpenTop?.max, maximum);
    }),
    densityCoverage: eachMode(report => (
      allWindows[report.configuration.transfer].length >= thresholds.requiredWindows
        && coreMinimum(report) >= 1
    )),
    densityBounded: eachMode(report => (
      densityMaximum(report, 'all') <= thresholds.maximumAllDensityErrorP95
        && densityMaximum(report, 'core') <= thresholds.maximumCoreDensityErrorP95
        && densityMaximum(report, 'surface') <= thresholds.maximumSurfaceDensityErrorP95
    )),
    timingRepeatable: eachMode(report => report?.variants?.apic?.solverWallMsVariation?.stable === true
      && report.variants.apic.solverWallMsVariation.cvPct <= thresholds.maximumTimingCvPct),
    visualEvidence: eachMode(report => report?.variants?.apic?.visualPassed === true),
    ratiosAbsent: eachMode(report => report?.comparison?.speedRatio === null
      && report?.comparison?.throughputRatio === null
      && report?.comparison?.qualityRatio === null),
    productStatusHonest: byMode.apic?.decision?.passed === true
      && byMode.apic?.decision?.recommendation === 'keep-apic-as-qualified-experimental-oracle'
      && byMode.pic?.decision?.passed === false
      && byMode.pic?.decision?.recommendation === 'keep-pic-experimental'
      && byMode.flip?.decision?.passed === false
      && byMode.flip?.decision?.recommendation === 'keep-flip-experimental',
  };
  const reasons = Object.entries(gates).filter(([, passed]) => !passed).map(([gate]) => gate);
  const passed = reasons.length === 0;
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    scene: reference?.scene ?? null,
    sceneContract,
    environment: reference?.environment ?? null,
    jeanAudit: reference?.jeanAudit ?? null,
    thresholds,
    absoluteMetrics: Object.fromEntries(MODES.map(mode => [
      mode,
      byMode[mode] ? absoluteCandidate(byMode[mode]) : null,
    ])),
    transferAudits: Object.fromEntries(MODES.map(mode => [mode, allAudits[mode]])),
    ratios: { speed: null, throughput: null, quality: null },
    gates,
    decision: {
      passed,
      recommendation: passed
        ? 'keep-apic-oracle-and-pic-flip-experimental'
        : 'keep-transfer-matrix-unqualified',
      reasons,
    },
  };
}
