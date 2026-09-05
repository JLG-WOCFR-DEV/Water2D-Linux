import { summarizeNumbers, summarizeVariation } from './benchmarkCore.mjs';
import { summarizeCommonSceneWindowQuality } from './crossProjectBenchmarkCore.mjs';
import { APIC_SCENE_CONTRACTS, isQualifiedApicScene } from './apicSceneMatrixCore.mjs';

export const APIC_BENCHMARK_THRESHOLDS = Object.freeze({
  requiredRuns: 3,
  requiredWindowsPerRun: 30,
  maximumTimingCvPct: 5,
  maximumInitialDelta: 1e-5,
  maximumLinearMomentumError: 1e-8,
  maximumAngularMomentumError: 1e-8,
  maximumTransferEnergyRelativeError: 1e-8,
  maximumOutsideDomain: 0,
  maximumBoundaryOvershootSpacingRatio: 0.25,
  maximumEscapedOpenTopRatio: 0.2,
  maximumMeanGridDivergence: 0.02,
  maximumGridDivergence: 0.1,
  maximumParticleSpeed: 50,
  maximumAllDensityErrorP95: 0.5,
  maximumCoreDensityErrorP95: 0.2,
  maximumSurfaceDensityErrorP95: 0.45,
  minimumCoreParticles: 1,
  minimumVisualLumaStddev: 1,
});

const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

const compactWindow = window => ({
  index: window?.index ?? null,
  warmupWallMs: round(window?.warmupWallMs),
  solverWallMs: round(window?.solverWallMs),
  physical: window?.physical ?? null,
  quality: window?.quality ?? null,
});

const aggregateVariant = (name, runs, thresholds) => {
  const successful = runs.filter(run => run?.ok === true);
  const windows = successful.flatMap(run => Array.isArray(run.windows) ? run.windows : []);
  const timings = windows.map(window => window.solverWallMs).filter(Number.isFinite);
  const qualities = windows.map(window => window.quality).filter(Boolean);
  const physical = windows.map(window => window.physical).filter(Boolean);
  const gridPhysical = physical.filter(
    state => state.gridDivergence && state.gridDivergence.unavailableForPbf !== true,
  );
  const timingVariation = summarizeVariation(timings, thresholds.maximumTimingCvPct);
  return {
    name,
    runsRequested: runs.length,
    succeeded: successful.length,
    failed: runs.length - successful.length,
    measuredWindows: windows.length,
    discardedSettlingWindows: successful.reduce(
      (sum, run) => sum + (Array.isArray(run.settlingWindows) ? run.settlingWindows.length : 0), 0,
    ),
    solverWallMs: summarizeNumbers(timings),
    solverWallMsVariation: timingVariation,
    quality: summarizeCommonSceneWindowQuality(qualities),
    physical: {
      finiteAll: physical.length > 0 && physical.every(state => state.finite === true),
      countConserved: physical.length > 0 && physical.every(
        state => state.particleCount === state.totalMass && state.particleCount > 0,
      ),
      outsideDomain: summarizeNumbers(physical.map(state => state.outsideDomain)),
      maximumBoundaryOvershoot: summarizeNumbers(physical.map(state => state.maximumBoundaryOvershoot)),
      escapedOpenTop: summarizeNumbers(physical.map(state => state.escapedOpenTop)),
      gridDivergenceAvailable: gridPhysical.length > 0,
      meanGridDivergence: summarizeNumbers(gridPhysical.map(state => state.gridDivergence.meanAbsolute)),
      maximumGridDivergence: summarizeNumbers(gridPhysical.map(state => state.gridDivergence.maximumAbsolute)),
      maximumParticleSpeed: summarizeNumbers(physical.map(state => state.maximumSpeed)),
    },
    initialInjectionPassed: successful.length > 0 && successful.every(
      run => run.initialInjection?.passed === true,
    ),
    visualPassed: successful.length > 0 && successful.every(
      run => (run.visual?.lumaStddev ?? 0) >= thresholds.minimumVisualLumaStddev,
    ),
    runs: runs.map(run => ({
      index: run?.index ?? null,
      attempt: run?.attempt ?? null,
      attemptFailures: run?.attemptFailures ?? [],
      ok: run?.ok === true,
      error: run?.error ?? null,
      initialInjection: run?.initialInjection ?? null,
      transferAudit: run?.transferAudit ?? null,
      primeWallMs: round(run?.primeWallMs),
      settlingWindows: (run?.settlingWindows ?? []).map(compactWindow),
      windows: (run?.windows ?? []).map(compactWindow),
      visual: run?.visual ?? null,
      screenshot: run?.screenshot ?? null,
    })),
  };
};

export function createApicBenchmarkReport({
  environment,
  revisions,
  jeanAudit,
  scene,
  configuration,
  pbfRuns,
  apicRuns,
  thresholds = APIC_BENCHMARK_THRESHOLDS,
}) {
  const pbf = aggregateVariant('Water2D PBF 2D WebGPU', pbfRuns, thresholds);
  const selectedTransfer = String(configuration?.transfer ?? 'apic').toUpperCase();
  const apic = aggregateVariant(`Water2D ${selectedTransfer} 2D CPU Float64`, apicRuns, thresholds);
  const expectedWindows = thresholds.requiredRuns * thresholds.requiredWindowsPerRun;
  const audits = apic.runs.map(run => run.transferAudit).filter(Boolean);
  const apicQualityRuns = apic.runs.flatMap(run => run.windows.map(window => window.quality).filter(Boolean));
  const densityMetricMax = (region, metric) => Math.max(
    0,
    ...apicQualityRuns.map(quality => quality?.densityRelativeError?.[region]?.absoluteRelativeError?.[metric])
      .filter(Number.isFinite),
  );
  const coreParticleMinimum = apicQualityRuns.length > 0
    ? Math.min(...apicQualityRuns.map(quality => quality?.densityRelativeError?.core?.particleCount ?? 0))
    : 0;
  const comparison = {
    solverTimingMs: { pbf: pbf.solverWallMs, apic: apic.solverWallMs },
    coreDensityAbsoluteP95: {
      pbf: pbf.quality.coreAbsoluteRelativeErrorP95,
      apic: apic.quality.coreAbsoluteRelativeErrorP95,
    },
    surfaceDensityAbsoluteP95: {
      pbf: pbf.quality.surfaceAbsoluteRelativeErrorP95,
      apic: apic.quality.surfaceAbsoluteRelativeErrorP95,
    },
    escapedOpenTop: { pbf: pbf.physical.escapedOpenTop, apic: apic.physical.escapedOpenTop },
    speedRatio: null,
    throughputRatio: null,
    qualityRatio: null,
    reason: `PBF/Jacobi WebGPU et ${selectedTransfer}/MAC CPU Float64 exécutent des algorithmes et budgets différents; valeurs absolues homologues, ratios interdits.`,
  };
  const realChromium = environment?.executable === '/usr/bin/chromium'
    && environment?.headed === true
    && environment?.software === false
    && Boolean(environment?.adapter?.vendor)
    && Boolean(environment?.adapter?.architecture);
  const maximumEscapedOpenTop = scene.particleCount * (
    APIC_SCENE_CONTRACTS[scene?.scenario]?.maximumEscapedOpenTopRatio
      ?? thresholds.maximumEscapedOpenTopRatio
  );
  const gates = {
    realChromium,
    sameBrowserContext: environment?.sameBrowserContext === true,
    jeanReferenceLocked: jeanAudit?.clean === true && typeof jeanAudit?.commit === 'string'
      && jeanAudit.commit.length >= 7,
    qualifiedScene: isQualifiedApicScene(scene),
    apicModeQualified: configuration?.transfer === 'apic',
    runCoverage: pbf.succeeded >= thresholds.requiredRuns && apic.succeeded >= thresholds.requiredRuns,
    windowCoverage: pbf.measuredWindows >= expectedWindows && apic.measuredWindows >= expectedWindows,
    initialIdentity: pbf.initialInjectionPassed && apic.initialInjectionPassed,
    pbfFiniteAndConservative: pbf.physical.finiteAll && pbf.physical.countConserved
      && pbf.physical.outsideDomain.max <= thresholds.maximumOutsideDomain
      && pbf.physical.maximumBoundaryOvershoot.max
        <= scene.spacing * thresholds.maximumBoundaryOvershootSpacingRatio,
    apicFiniteAndConservative: apic.physical.finiteAll && apic.physical.countConserved
      && apic.physical.outsideDomain.max <= thresholds.maximumOutsideDomain
      && apic.physical.maximumBoundaryOvershoot.max
        <= scene.spacing * thresholds.maximumBoundaryOvershootSpacingRatio,
    apicTransferAuditCoverage: audits.length >= thresholds.requiredRuns,
    transferAuditMatchesMode: audits.length > 0 && audits.every(
      audit => audit.transfer === configuration?.transfer,
    ),
    apicTransferLinearMomentum: audits.length > 0 && audits.every(
      audit => audit.finite === true
        && audit.relativeLinearMomentumError <= thresholds.maximumLinearMomentumError,
    ),
    apicTransferAngularMomentum: audits.length > 0 && audits.every(
      audit => audit.relativeAngularMomentumError <= thresholds.maximumAngularMomentumError,
    ),
    apicTransferEnergyPreserved: audits.length > 0 && audits.every(
      audit => Math.abs(audit.relativeKineticEnergyChange) <= thresholds.maximumTransferEnergyRelativeError,
    ),
    apicGridDivergence: apic.physical.meanGridDivergence.max <= thresholds.maximumMeanGridDivergence
      && apic.physical.maximumGridDivergence.max <= thresholds.maximumGridDivergence,
    apicSpeedBounded: apic.physical.maximumParticleSpeed.max <= thresholds.maximumParticleSpeed,
    openTopBounded: apic.physical.escapedOpenTop.max <= maximumEscapedOpenTop
      && pbf.physical.escapedOpenTop.max <= maximumEscapedOpenTop,
    apicDensityCoverage: apicQualityRuns.length >= expectedWindows && coreParticleMinimum >= thresholds.minimumCoreParticles,
    apicDensityBounded: densityMetricMax('all', 'p95') <= thresholds.maximumAllDensityErrorP95
      && densityMetricMax('core', 'p95') <= thresholds.maximumCoreDensityErrorP95
      && densityMetricMax('surface', 'p95') <= thresholds.maximumSurfaceDensityErrorP95,
    timingRepeatable: pbf.solverWallMsVariation.stable === true
      && apic.solverWallMsVariation.stable === true,
    visualEvidence: pbf.visualPassed && apic.visualPassed,
    noCrossSolverRatios: comparison.speedRatio === null
      && comparison.throughputRatio === null && comparison.qualityRatio === null,
  };
  const reasons = [];
  if (!gates.realChromium) reasons.push('campagne non exécutée dans /usr/bin/chromium visible sur GPU matériel');
  if (!gates.sameBrowserContext) reasons.push('PBF et APIC ne partagent pas le même contexte navigateur');
  if (!gates.jeanReferenceLocked) reasons.push('référence Jean Timex absente, modifiée ou non verrouillée');
  if (!gates.qualifiedScene) reasons.push('la scène ne correspond pas à un contrat APIC V13 qualifié');
  if (!gates.apicModeQualified) reasons.push('la qualification individuelle porte sur APIC; PIC/FLIP restent des explorations');
  if (!gates.runCoverage) reasons.push(`moins de ${thresholds.requiredRuns} runs valides par variante`);
  if (!gates.windowCoverage) reasons.push(`moins de ${thresholds.requiredWindowsPerRun} fenêtres par run`);
  if (!gates.initialIdentity) reasons.push('état initial commun non reproduit à 1e-5');
  if (!gates.pbfFiniteAndConservative) reasons.push('PBF non fini, non conservatif ou hors domaine');
  if (!gates.apicFiniteAndConservative) reasons.push(`${selectedTransfer} non fini, non conservatif ou hors domaine`);
  if (!gates.apicTransferAuditCoverage) reasons.push(`moins de ${thresholds.requiredRuns} audits de transfert ${selectedTransfer}`);
  if (!gates.transferAuditMatchesMode) reasons.push('audit de transfert différent du mode réellement exécuté');
  if (!gates.apicTransferLinearMomentum) reasons.push(`quantité de mouvement ${selectedTransfer} non conservée au transfert`);
  if (!gates.apicTransferAngularMomentum) reasons.push(`moment angulaire ${selectedTransfer} non conservé selon le seuil APIC`);
  if (!gates.apicTransferEnergyPreserved) reasons.push(`énergie ${selectedTransfer} non conservée selon le seuil APIC`);
  if (!gates.apicGridDivergence) reasons.push(`divergence ${selectedTransfer} au-delà de l’enveloppe`);
  if (!gates.apicSpeedBounded) reasons.push(`vitesse ${selectedTransfer} non bornée`);
  if (!gates.openTopBounded) reasons.push('éjections par l’ouverture hors enveloppe de la scène');
  if (!gates.apicDensityCoverage) reasons.push(`métrique de densité cœur ${selectedTransfer} non couverte sur toutes les fenêtres requises`);
  if (!gates.apicDensityBounded) reasons.push(`erreur de densité ${selectedTransfer} hors enveloppe`);
  if (!gates.timingRepeatable) reasons.push(`CV timing supérieur à ${thresholds.maximumTimingCvPct} %`);
  if (!gates.visualEvidence) reasons.push('capture PBF/APIC absente ou uniforme');
  if (!gates.noCrossSolverRatios) reasons.push('ratio PBF/APIC trompeur publié');
  const passed = Object.values(gates).every(Boolean);
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    environment,
    revisions,
    jeanAudit,
    scene,
    configuration,
    candidateTransfer: configuration?.transfer ?? 'apic',
    thresholds,
    variants: { pbf, apic },
    comparison,
    gates,
    decision: {
      passed,
      recommendation: passed
        ? 'keep-apic-as-qualified-experimental-oracle'
        : configuration?.transfer === 'apic'
          ? 'keep-apic-isolated'
          : `keep-${configuration?.transfer ?? 'candidate'}-experimental`,
      reasons,
    },
  };
}
