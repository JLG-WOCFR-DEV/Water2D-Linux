import { summarizeNumbers, summarizeVariation } from './benchmarkCore.mjs';

export const SOLVER_ITERATION_MATRIX_SCHEMA_VERSION = 1;

export const SOLVER_ITERATION_THRESHOLDS = Object.freeze({
  budgets: Object.freeze([2, 3, 4]),
  requiredSteadyWindows: 30,
  requiredLongrunSteps: 10_000,
  requiredLongrunScenes: Object.freeze(['rest', 'dam-break', 'rotation', 'impact']),
  requiredTractionRuns: 3,
  requiredTractionSteps: 240,
  requiredTractionParticles: 4096,
  requiredScaleRuns: 3,
  requiredScaleParticles: 100_000,
  maximumScaleFrameP95Ms: 20,
  minimumLowerWallP95GainPct: 10,
  maximumLowerDensityDegradationPoints: 2,
  minimumHigherDensityImprovementPoints: 2,
  maximumHigherWallP95CostPct: 25,
  maximumTractionEnergyRatio: 2,
  maximumTractionSpeedRatio: 2,
  maximumTractionCvPct: 5,
  maximumJeanControlDeltaPct: 3,
});

const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;
const passed = (reason, metrics = {}) => ({ passed: true, reason, metrics });
const failed = (reason, metrics = {}) => ({ passed: false, reason, metrics });

const environmentIdentity = (report, cross = false) => {
  const adapter = cross
    ? report?.implementations?.water2d?.adapter
    : report?.environment?.adapter;
  return {
    browser: report?.environment?.browser ?? null,
    executable: report?.environment?.executable ?? null,
    headed: report?.environment?.headed === true,
    software: report?.environment?.software === true,
    adapterVendor: adapter?.vendor ?? null,
    adapterArchitecture: adapter?.architecture ?? null,
  };
};

const environmentValid = environment => environment.headed
  && !environment.software
  && /(chromium|chrome)/i.test(String(environment.executable ?? ''))
  && Boolean(environment.browser)
  && Boolean(environment.adapterVendor)
  && Boolean(environment.adapterArchitecture);

const percentage = (numerator, denominator) => Number.isFinite(numerator)
  && Number.isFinite(denominator) && denominator > 0
  ? round(numerator / denominator * 100)
  : null;

const deltaPoints = (reference, candidate) => Number.isFinite(reference) && Number.isFinite(candidate)
  ? round((candidate - reference) * 100)
  : null;

const extractCross = (report, expectedBudget, thresholds) => {
  const steady = report?.comparison?.commonScene?.steadyState;
  const passes = steady?.water2dGpuPassTiming?.passes ?? {};
  const countPass = prefix => Object.keys(passes)
    .filter(name => name === prefix || name.startsWith(`${prefix}#`)).length;
  const iterations = report?.environment?.waterConstraintIterations
    ?? report?.implementations?.water2d?.runtime?.constraintIterations
    ?? null;
  const windows = Number(steady?.windowCount ?? 0);
  const metrics = {
    iterations,
    adaptiveIterations: report?.implementations?.water2d?.runtime?.adaptiveIterations ?? null,
    windows,
    wallP50Ms: round(steady?.water2dSolverWallMs?.p50),
    wallP95Ms: round(steady?.water2dSolverWallMs?.p95),
    wallCvPct: round(steady?.water2dSolverWallMsVariation?.cvPct),
    coreDensityP95: round(steady?.water2dQuality?.coreAbsoluteRelativeErrorP95?.p95),
    surfaceDensityP95: round(steady?.water2dQuality?.surfaceAbsoluteRelativeErrorP95?.p95),
    jeanWallP50Ms: round(steady?.jeanTimexSolverWallMs?.p50),
    lambdaPasses: countPass('lambda'),
    deltaCalcPasses: countPass('deltaCalc'),
  };
  const reasons = [];
  if (report?.contract?.passed !== true) reasons.push('contrat Water2D ↔ Jean Timex refusé');
  if (iterations !== expectedBudget) reasons.push(`budget observé ${iterations} != ${expectedBudget}`);
  if (metrics.adaptiveIterations !== false) reasons.push('budget adaptatif actif ou non attesté');
  if (windows < thresholds.requiredSteadyWindows) reasons.push(`${windows} fenêtres < ${thresholds.requiredSteadyWindows}`);
  if (![metrics.wallP95Ms, metrics.coreDensityP95, metrics.surfaceDensityP95, metrics.jeanWallP50Ms].every(Number.isFinite)) {
    reasons.push('métriques steady-state incomplètes');
  }
  if (steady?.water2dQuality?.finiteAll !== true || steady?.water2dQuality?.outsideDomain?.max !== 0) {
    reasons.push('état Water2D non fini ou hors domaine');
  }
  if (steady?.jeanTimexQuality?.finiteAll !== true || steady?.jeanTimexQuality?.outsideDomain?.max !== 0) {
    reasons.push('témoin Jean Timex non fini ou hors domaine');
  }
  for (const [name, count] of [
    ['lambda', metrics.lambdaPasses],
    ['deltaCalc', metrics.deltaCalcPasses],
  ]) {
    if (count !== expectedBudget) reasons.push(`${name}: ${count} passes != ${expectedBudget}`);
  }
  return {
    environment: environmentIdentity(report, true),
    gate: reasons.length === 0 ? passed('comparatif Jean Timex homologué', metrics) : failed(reasons.join(' | '), metrics),
    metrics,
  };
};

const extractLongrun = (report, expectedBudget, thresholds) => {
  const scenes = thresholds.requiredLongrunScenes.map(name => {
    const scene = report?.scenes?.find(candidate => candidate?.runs?.some(
      run => run?.gpuLongrun?.scene === name,
    ));
    const run = scene?.runs?.find(candidate => candidate?.gpuLongrun?.scene === name);
    const result = run?.gpuLongrun;
    return {
      name,
      ok: run?.ok === true,
      iterations: result?.constraintIterations ?? run?.constraintIterations ?? null,
      adaptiveIterations: result?.adaptiveIterations ?? run?.adaptiveIterations ?? null,
      steps: result?.steps ?? null,
      particles: result?.particles ?? null,
      runtimeMs: round(result?.runtimeMs),
      finite: result?.finite === true,
      countConserved: result?.countConserved === true,
      outsideDomain: result?.final?.outsideDomain ?? null,
      settlingRatio: round(result?.settlingRatio),
      failures: Array.isArray(result?.failures) ? result.failures : null,
      interiorMeanDensityP95: round(
        result?.densityPostProjectionInteriorMeanAbsoluteRelativeError?.p95,
      ),
    };
  });
  const reasons = [];
  for (const scene of scenes) {
    if (!scene.ok) reasons.push(`${scene.name}: run invalide`);
    if (scene.iterations !== expectedBudget) reasons.push(`${scene.name}: budget ${scene.iterations} != ${expectedBudget}`);
    if (scene.adaptiveIterations !== false) reasons.push(`${scene.name}: budget non fixe`);
    if (scene.steps !== thresholds.requiredLongrunSteps) reasons.push(`${scene.name}: horizon ${scene.steps}`);
    if (!scene.finite || !scene.countConserved || scene.outsideDomain !== 0) reasons.push(`${scene.name}: invariant physique refusé`);
    if (scene.failures === null || scene.failures.length > 0) reasons.push(`${scene.name}: échecs présents ou absents du rapport`);
    if (!Number.isFinite(scene.interiorMeanDensityP95)) reasons.push(`${scene.name}: densité intérieure absente`);
    if (!Number.isFinite(scene.runtimeMs) || !Number.isFinite(scene.settlingRatio)) reasons.push(`${scene.name}: mesure de stabilité absente`);
  }
  const metrics = {
    scenes,
    totalRuntimeMs: round(scenes.reduce((sum, scene) => sum + (scene.runtimeMs ?? 0), 0)),
  };
  return {
    environment: environmentIdentity(report),
    gate: reasons.length === 0 ? passed('oracle PBF 4 × 10 000 pas valide', metrics) : failed(reasons.join(' | '), metrics),
    metrics,
  };
};

const extractTraction = (report, expectedBudget, thresholds, clamped) => {
  const scene = report?.scenes?.find(candidate => candidate?.id === 'gpu-traction-3d-pbf');
  const runs = Array.isArray(scene?.runs) ? scene.runs : [];
  const extracted = runs.map(run => {
    const traction = run?.gpuTraction;
    const curve = traction?.curve;
    return {
      ok: run?.ok === true,
      iterations: run?.constraintIterations ?? null,
      adaptiveIterations: run?.adaptiveIterations ?? null,
      steps: traction?.steps ?? null,
      particles: traction?.particles ?? null,
      failures: Array.isArray(traction?.failures) ? traction.failures : null,
      finite: curve?.finite === true,
      countConserved: curve?.countConserved === true,
      domainConserved: curve?.domainConserved === true,
      strainRecovery: round(curve?.strainRecovery),
      stiffness: round(curve?.effectiveSpecificStiffness),
      energy: round(curve?.peakKineticEnergyPerParticle),
      maximumSpeed: round(curve?.maximumParticleSpeed),
      maximumSevereClumpRatio: round(curve?.maximumSevereClumpRatio),
      finalInteriorDensityRatio: round(curve?.finalInteriorDensityRatio),
    };
  });
  const reasons = [];
  if (extracted.length < thresholds.requiredTractionRuns) reasons.push(`${extracted.length} runs < ${thresholds.requiredTractionRuns}`);
  for (const [index, run] of extracted.entries()) {
    if (!run.ok || !run.finite || !run.countConserved || !run.domainConserved) reasons.push(`run ${index + 1}: invariant refusé`);
    if (run.iterations !== expectedBudget || run.adaptiveIterations !== false) reasons.push(`run ${index + 1}: budget non fixe`);
    if (run.steps !== thresholds.requiredTractionSteps || run.particles !== thresholds.requiredTractionParticles) reasons.push(`run ${index + 1}: protocole traction incorrect`);
    if (run.failures === null || run.failures.length > 0) reasons.push(`run ${index + 1}: échecs présents ou absents du rapport`);
    if (![run.strainRecovery, run.stiffness, run.energy, run.maximumSpeed, run.maximumSevereClumpRatio, run.finalInteriorDensityRatio].every(Number.isFinite)) {
      reasons.push(`run ${index + 1}: métriques incomplètes`);
    }
    if (clamped && [run.strainRecovery, run.stiffness, run.energy, run.maximumSpeed, run.maximumSevereClumpRatio].some(value => Math.abs(value) > 1e-9)) {
      reasons.push(`run ${index + 1}: témoin no-tension non statique`);
    }
  }
  const summary = key => ({
    ...summarizeNumbers(extracted.map(run => run[key]).filter(Number.isFinite)),
    variation: summarizeVariation(
      extracted.map(run => run[key]).filter(Number.isFinite),
      thresholds.maximumTractionCvPct,
    ),
  });
  const metrics = {
    runs: extracted.length,
    strainRecovery: summary('strainRecovery'),
    stiffness: summary('stiffness'),
    energy: summary('energy'),
    maximumSpeed: summary('maximumSpeed'),
    maximumSevereClumpRatio: summary('maximumSevereClumpRatio'),
    finalInteriorDensityRatio: summary('finalInteriorDensityRatio'),
  };
  return {
    environment: environmentIdentity(report),
    gate: reasons.length === 0
      ? passed(clamped ? 'témoin no-tension statique valide' : 'traction PBF valide', metrics)
      : failed(reasons.join(' | '), metrics),
    metrics,
  };
};

const extractScale = (report, expectedBudget, thresholds) => {
  const scene = report?.scenes?.find(candidate => candidate?.id === 'scale-100k-3d-pbf');
  const runs = Array.isArray(scene?.runs) ? scene.runs : [];
  const p95 = round(scene?.frameTimeMs?.p95);
  const reasons = [];
  if (runs.length < thresholds.requiredScaleRuns || scene?.succeeded < thresholds.requiredScaleRuns || scene?.failed !== 0) {
    reasons.push(`${runs.length} runs, ${scene?.succeeded ?? 0} réussis, ${scene?.failed ?? 0} échecs`);
  }
  for (const [index, run] of runs.entries()) {
    if (run?.ok !== true) reasons.push(`run ${index + 1}: invalide`);
    const legacyFixedDefault = expectedBudget === 3
      && run?.adaptiveIterations == null
      && report?.environment?.constraintIterationsOverride == null;
    if (run?.constraintIterations !== expectedBudget
      || (run?.adaptiveIterations !== false && !legacyFixedDefault)) {
      reasons.push(`run ${index + 1}: budget non fixe`);
    }
    const particles = run?.physical?.final?.particleCount ?? run?.capacity;
    if (particles !== thresholds.requiredScaleParticles) reasons.push(`run ${index + 1}: ${particles} particules`);
  }
  if (!Number.isFinite(p95)) reasons.push('p95 image absent');
  const metrics = { runs: runs.length, frameP50Ms: round(scene?.frameTimeMs?.p50), frameP95Ms: p95 };
  return {
    environment: environmentIdentity(report),
    gate: reasons.length === 0 ? passed('preuve 100 k complète', metrics) : failed(reasons.join(' | '), metrics),
    metrics,
  };
};

function extractBudget(evidence, budget, thresholds) {
  const cross = extractCross(evidence?.cross, budget, thresholds);
  const longrun = extractLongrun(evidence?.longrun, budget, thresholds);
  const traction = extractTraction(evidence?.tractionPbf, budget, thresholds, false);
  const clamped = extractTraction(evidence?.tractionClamped, budget, thresholds, true);
  const scale = extractScale(evidence?.scale, budget, thresholds);
  return {
    budget,
    evidence: { cross: cross.gate, longrun: longrun.gate, traction: traction.gate, clamped: clamped.gate, scale: scale.gate },
    metrics: {
      cross: cross.metrics,
      longrun: longrun.metrics,
      traction: traction.metrics,
      clamped: clamped.metrics,
      scale: scale.metrics,
    },
    environments: [cross.environment, longrun.environment, traction.environment, clamped.environment, scale.environment],
  };
}

const gateAll = gates => Object.values(gates).every(gate => gate.passed === true);

export function createSolverIterationMatrix({
  evidence,
  thresholds = SOLVER_ITERATION_THRESHOLDS,
  generatedAt = new Date().toISOString(),
  sources = null,
}) {
  const budgets = Object.fromEntries(thresholds.budgets.map(budget => [budget, extractBudget(evidence?.[budget], budget, thresholds)]));
  const allEnvironments = Object.values(budgets).flatMap(result => result.environments);
  const environmentKeys = allEnvironments.map(environment => JSON.stringify(environment));
  const environmentGate = allEnvironments.length === thresholds.budgets.length * 5
    && allEnvironments.every(environmentValid)
    && new Set(environmentKeys).size === 1
    ? passed('15 preuves issues du même Chromium matériel headed', { identity: allEnvironments[0], reports: allEnvironments.length })
    : failed('environnements incomplets, non matériels ou différents', { identities: [...new Set(environmentKeys)].map(JSON.parse) });

  const jeanValues = thresholds.budgets.map(budget => budgets[budget].metrics.cross.jeanWallP50Ms);
  const jeanDeltaPct = jeanValues.every(Number.isFinite)
    ? percentage(Math.max(...jeanValues) - Math.min(...jeanValues), Math.min(...jeanValues))
    : null;
  const jeanGate = Number.isFinite(jeanDeltaPct) && jeanDeltaPct <= thresholds.maximumJeanControlDeltaPct
    ? passed('témoin Jean Timex cohérent entre les trois campagnes', { wallP50Ms: jeanValues, deltaPct: jeanDeltaPct })
    : failed(`dérive témoin Jean Timex ${jeanDeltaPct ?? 'absente'} %`, { wallP50Ms: jeanValues, deltaPct: jeanDeltaPct });

  const reference = budgets[3];
  const lower = budgets[2];
  const higher = budgets[4];
  const longrunComparisons = candidate => reference.metrics.longrun.scenes.map((scene, index) => ({
    scene: scene.name,
    deltaPoints: deltaPoints(scene.interiorMeanDensityP95, candidate.metrics.longrun.scenes[index]?.interiorMeanDensityP95),
  }));
  const tractionRatios = candidate => ({
    energy: round(candidate.metrics.traction.energy.p95 / reference.metrics.traction.energy.p95),
    maximumSpeed: round(candidate.metrics.traction.maximumSpeed.p95 / reference.metrics.traction.maximumSpeed.p95),
    energyCvPct: candidate.metrics.traction.energy.variation.cvPct,
    maximumSpeedCvPct: candidate.metrics.traction.maximumSpeed.variation.cvPct,
  });

  const lowerLongrun = longrunComparisons(lower);
  const lowerTraction = tractionRatios(lower);
  const lowerGates = {
    wall: (() => {
      const gainPct = percentage(reference.metrics.cross.wallP95Ms - lower.metrics.cross.wallP95Ms, reference.metrics.cross.wallP95Ms);
      return gainPct >= thresholds.minimumLowerWallP95GainPct
        ? passed('gain p95 solveur suffisant', { gainPct })
        : failed('gain p95 solveur insuffisant', { gainPct });
    })(),
    density: (() => {
      const coreDeltaPoints = deltaPoints(reference.metrics.cross.coreDensityP95, lower.metrics.cross.coreDensityP95);
      const surfaceDeltaPoints = deltaPoints(reference.metrics.cross.surfaceDensityP95, lower.metrics.cross.surfaceDensityP95);
      const worstLongrunDeltaPoints = Math.max(...lowerLongrun.map(item => item.deltaPoints));
      const ok = [coreDeltaPoints, surfaceDeltaPoints, worstLongrunDeltaPoints].every(
        value => Number.isFinite(value) && value <= thresholds.maximumLowerDensityDegradationPoints,
      );
      const metrics = { coreDeltaPoints, surfaceDeltaPoints, worstLongrunDeltaPoints, longrun: lowerLongrun };
      return ok ? passed('dégradation de densité contenue', metrics) : failed('dégradation de densité excessive', metrics);
    })(),
    traction: lowerTraction.energy <= thresholds.maximumTractionEnergyRatio
      && lowerTraction.maximumSpeed <= thresholds.maximumTractionSpeedRatio
      && lowerTraction.energyCvPct <= thresholds.maximumTractionCvPct
      && lowerTraction.maximumSpeedCvPct <= thresholds.maximumTractionCvPct
      ? passed('traction répétable dans l’enveloppe', lowerTraction)
      : failed('traction hors enveloppe ou non répétable', lowerTraction),
    scale: lower.metrics.scale.frameP95Ms <= thresholds.maximumScaleFrameP95Ms
      ? passed('100 k sous le budget p95', { frameP95Ms: lower.metrics.scale.frameP95Ms })
      : failed('100 k au-dessus du budget p95', { frameP95Ms: lower.metrics.scale.frameP95Ms }),
  };

  const higherLongrun = longrunComparisons(higher);
  const higherTraction = tractionRatios(higher);
  const higherGates = {
    wall: (() => {
      const costPct = percentage(higher.metrics.cross.wallP95Ms - reference.metrics.cross.wallP95Ms, reference.metrics.cross.wallP95Ms);
      return costPct <= thresholds.maximumHigherWallP95CostPct
        ? passed('surcoût p95 solveur contenu', { costPct })
        : failed('surcoût p95 solveur excessif', { costPct });
    })(),
    density: (() => {
      const coreImprovementPoints = -deltaPoints(reference.metrics.cross.coreDensityP95, higher.metrics.cross.coreDensityP95);
      const surfaceImprovementPoints = -deltaPoints(reference.metrics.cross.surfaceDensityP95, higher.metrics.cross.surfaceDensityP95);
      const worstLongrunImprovementPoints = Math.min(...higherLongrun.map(item => -item.deltaPoints));
      const ok = [coreImprovementPoints, surfaceImprovementPoints, worstLongrunImprovementPoints].every(
        value => Number.isFinite(value) && value >= thresholds.minimumHigherDensityImprovementPoints,
      );
      const metrics = { coreImprovementPoints, surfaceImprovementPoints, worstLongrunImprovementPoints, longrun: higherLongrun };
      return ok ? passed('gain de densité significatif', metrics) : failed('gain de densité insuffisant', metrics);
    })(),
    traction: higherTraction.energy <= thresholds.maximumTractionEnergyRatio
      && higherTraction.maximumSpeed <= thresholds.maximumTractionSpeedRatio
      && higherTraction.energyCvPct <= thresholds.maximumTractionCvPct
      && higherTraction.maximumSpeedCvPct <= thresholds.maximumTractionCvPct
      ? passed('traction répétable dans l’enveloppe', higherTraction)
      : failed('traction hors enveloppe ou non répétable', higherTraction),
    scale: higher.metrics.scale.frameP95Ms <= thresholds.maximumScaleFrameP95Ms
      ? passed('100 k sous le budget p95', { frameP95Ms: higher.metrics.scale.frameP95Ms })
      : failed('100 k au-dessus du budget p95', { frameP95Ms: higher.metrics.scale.frameP95Ms }),
  };

  const evidenceGates = {
    environment: environmentGate,
    jeanControl: jeanGate,
    budget2: gateAll(lower.evidence) ? passed('preuves 2 itérations complètes') : failed('preuves 2 itérations incomplètes'),
    budget3: gateAll(reference.evidence) ? passed('preuves 3 itérations complètes') : failed('preuves 3 itérations incomplètes'),
    budget4: gateAll(higher.evidence) ? passed('preuves 4 itérations complètes') : failed('preuves 4 itérations incomplètes'),
  };
  const referenceGates = {
    scale: reference.metrics.scale.frameP95Ms <= thresholds.maximumScaleFrameP95Ms
      ? passed('référence 3 sous le budget 100 k', { frameP95Ms: reference.metrics.scale.frameP95Ms })
      : failed('référence 3 au-dessus du budget 100 k', { frameP95Ms: reference.metrics.scale.frameP95Ms }),
    tractionRepeatability: reference.metrics.traction.energy.variation.cvPct <= thresholds.maximumTractionCvPct
      && reference.metrics.traction.maximumSpeed.variation.cvPct <= thresholds.maximumTractionCvPct
      ? passed('référence traction répétable', {
          energyCvPct: reference.metrics.traction.energy.variation.cvPct,
          maximumSpeedCvPct: reference.metrics.traction.maximumSpeed.variation.cvPct,
        })
      : failed('référence traction non répétable'),
  };
  const evidenceComplete = gateAll(evidenceGates);
  const referenceSafe = gateAll(referenceGates);
  const lowerAccepted = evidenceComplete && gateAll(lowerGates);
  const higherAccepted = evidenceComplete && gateAll(higherGates);
  const recommendation = lowerAccepted ? 'adopt-fixed-2' : higherAccepted ? 'adopt-fixed-4' : 'keep-fixed-3';
  const decisionPassed = evidenceComplete && referenceSafe;
  const identity = allEnvironments[0] ?? {};
  return {
    schemaVersion: SOLVER_ITERATION_MATRIX_SCHEMA_VERSION,
    generatedAt,
    environment: {
      browser: identity.browser ?? null,
      executable: identity.executable ?? null,
      headed: identity.headed === true,
      software: identity.software === true,
      adapter: {
        vendor: identity.adapterVendor ?? null,
        architecture: identity.adapterArchitecture ?? null,
      },
    },
    sources,
    thresholds,
    evidence: evidenceGates,
    reference: { budget: 3, safe: referenceSafe, gates: referenceGates },
    candidates: {
      lower2: { budget: 2, accepted: lowerAccepted, gates: lowerGates },
      higher4: { budget: 4, accepted: higherAccepted, gates: higherGates },
    },
    budgets: Object.fromEntries(Object.entries(budgets).map(([budget, result]) => [budget, {
      evidence: result.evidence,
      metrics: result.metrics,
    }])),
    decision: {
      passed: decisionPassed,
      recommendation,
      productDefaultIterations: recommendation === 'adopt-fixed-2' ? 2 : recommendation === 'adopt-fixed-4' ? 4 : 3,
      reasons: decisionPassed
        ? [
            lowerAccepted ? '2 itérations satisfait tous les gates' : '2 itérations rejeté par au moins un gate',
            higherAccepted ? '4 itérations satisfait tous les gates' : '4 itérations rejeté par au moins un gate',
            recommendation === 'keep-fixed-3' ? '3 itérations reste le meilleur compromis qualifié' : `nouveau défaut recommandé: ${recommendation}`,
          ]
        : ['preuves incomplètes ou référence 3 non sûre'],
    },
  };
}
