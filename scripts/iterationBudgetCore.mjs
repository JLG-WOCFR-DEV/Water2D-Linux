const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

export const ITERATION_BUDGET_THRESHOLDS = Object.freeze({
  minimumWallP95GainPct: 10,
  maximumDensityDeltaPoints: 2,
  requiredSteadyWindows: 30,
  requiredLongrunSteps: 10_000,
});

const environmentIdentity = (report, crossProject = false) => {
  const adapter = crossProject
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

const sameEnvironment = identities => {
  if (!identities.length) return false;
  const normalized = identities.map(identity => JSON.stringify(identity));
  return new Set(normalized).size === 1;
};

const extractCross = report => {
  const steady = report?.comparison?.commonScene?.steadyState;
  const wall = steady?.water2dSolverWallMs;
  const quality = steady?.water2dQuality;
  return {
    contractPassed: report?.contract?.passed === true,
    iterations: report?.environment?.waterConstraintIterations
      ?? report?.implementations?.water2d?.runtime?.constraintIterations
      ?? null,
    adaptiveIterations: report?.implementations?.water2d?.runtime?.adaptiveIterations ?? null,
    windowCount: steady?.windowCount ?? 0,
    wallMs: wall ?? null,
    gpuTotalMs: steady?.water2dGpuPassTiming?.totalGpuMs ?? null,
    quality: quality ?? null,
    jeanControlWallP50Ms: steady?.jeanTimexSolverWallMs?.p50 ?? null,
    environment: environmentIdentity(report, true),
  };
};

const expectedLongrunIds = [
  'gpu-longrun-rest-3d-pbf',
  'gpu-longrun-dam-break-3d-pbf',
  'gpu-longrun-rotation-3d-pbf',
  'gpu-longrun-impact-3d-pbf',
];

const extractLongruns = report => ({
  environment: environmentIdentity(report, false),
  totals: report?.totals ?? null,
  scenes: expectedLongrunIds.map(id => {
    const scene = report?.scenes?.find(candidate => candidate?.id === id);
    const run = scene?.runs?.find(candidate => candidate?.ok === true);
    const result = run?.gpuLongrun;
    return {
      id,
      succeeded: scene?.succeeded ?? 0,
      failed: scene?.failed ?? 0,
      iterations: result?.constraintIterations ?? run?.constraintIterations ?? null,
      adaptiveIterations: result?.adaptiveIterations ?? run?.adaptiveIterations ?? null,
      steps: result?.steps ?? null,
      particles: result?.particles ?? null,
      runtimeMs: round(result?.runtimeMs),
      finite: result?.finite === true,
      countConserved: result?.countConserved === true,
      failures: Array.isArray(result?.failures) ? result.failures : null,
      interiorMeanDensityP95: round(
        result?.densityPostProjectionInteriorMeanAbsoluteRelativeError?.p95,
      ),
      interiorMaximumDensityP95: round(
        result?.densityPostProjectionInteriorMaximumRelativeError?.p95,
      ),
    };
  }),
});

export function evaluateIterationBudgetCandidate({
  baselineCross,
  candidateCross,
  baselineLongrun,
  candidateLongrun,
  thresholds = ITERATION_BUDGET_THRESHOLDS,
}) {
  const baseline = extractCross(baselineCross);
  const candidate = extractCross(candidateCross);
  const baselineLong = extractLongruns(baselineLongrun);
  const candidateLong = extractLongruns(candidateLongrun);
  const percentageGain = (before, after) => Number.isFinite(before) && before > 0 && Number.isFinite(after)
    ? round((before - after) / before * 100)
    : null;
  const deltaPoints = (before, after) => Number.isFinite(before) && Number.isFinite(after)
    ? round((after - before) * 100)
    : null;

  const coreDeltaPoints = deltaPoints(
    baseline.quality?.coreAbsoluteRelativeErrorP95?.p95,
    candidate.quality?.coreAbsoluteRelativeErrorP95?.p95,
  );
  const surfaceDeltaPoints = deltaPoints(
    baseline.quality?.surfaceAbsoluteRelativeErrorP95?.p95,
    candidate.quality?.surfaceAbsoluteRelativeErrorP95?.p95,
  );
  const longrunScenes = baselineLong.scenes.map((baselineScene, index) => {
    const candidateScene = candidateLong.scenes[index];
    return {
      id: baselineScene.id,
      baseline: baselineScene,
      candidate: candidateScene,
      runtimeGainPct: percentageGain(baselineScene.runtimeMs, candidateScene.runtimeMs),
      interiorMeanDensityDeltaPoints: deltaPoints(
        baselineScene.interiorMeanDensityP95,
        candidateScene.interiorMeanDensityP95,
      ),
      interiorMaximumDensityDeltaPoints: deltaPoints(
        baselineScene.interiorMaximumDensityP95,
        candidateScene.interiorMaximumDensityP95,
      ),
    };
  });
  const environmentComparable = sameEnvironment([
    baseline.environment,
    candidate.environment,
    baselineLong.environment,
    candidateLong.environment,
  ]);
  const realChromium = [
    baseline.environment,
    candidate.environment,
    baselineLong.environment,
    candidateLong.environment,
  ].every(environment => environment.headed && !environment.software && Boolean(environment.executable));
  const fixedBudgets = baseline.iterations === 3 && baseline.adaptiveIterations === false
    && candidate.iterations === 2 && candidate.adaptiveIterations === false
    && baselineLong.scenes.every(scene => scene.iterations === 3 && scene.adaptiveIterations === false)
    && candidateLong.scenes.every(scene => scene.iterations === 2 && scene.adaptiveIterations === false);
  const longrunsConservative = candidateLong.scenes.every(scene => (
    scene.succeeded >= 1
    && scene.failed === 0
    && scene.steps === thresholds.requiredLongrunSteps
    && scene.finite
    && scene.countConserved
    && Array.isArray(scene.failures)
    && scene.failures.length === 0
  ));
  const longrunDensityBounded = longrunScenes.every(scene => (
    Number.isFinite(scene.interiorMeanDensityDeltaPoints)
    && scene.interiorMeanDensityDeltaPoints <= thresholds.maximumDensityDeltaPoints
  ));
  const wallP95GainPct = percentageGain(baseline.wallMs?.p95, candidate.wallMs?.p95);
  const gates = {
    environmentComparable,
    realChromium,
    crossContractsPassed: baseline.contractPassed && candidate.contractPassed,
    fixedBudgets,
    steadyWindowCoverage: baseline.windowCount >= thresholds.requiredSteadyWindows
      && candidate.windowCount >= thresholds.requiredSteadyWindows,
    wallP95Gain: Number.isFinite(wallP95GainPct)
      && wallP95GainPct >= thresholds.minimumWallP95GainPct,
    coreDensityBounded: Number.isFinite(coreDeltaPoints)
      && coreDeltaPoints <= thresholds.maximumDensityDeltaPoints,
    surfaceDensityBounded: Number.isFinite(surfaceDeltaPoints)
      && surfaceDeltaPoints <= thresholds.maximumDensityDeltaPoints,
    candidateLongrunsConservative: longrunsConservative,
    longrunInteriorDensityBounded: longrunDensityBounded,
  };
  const reasons = [];
  if (!gates.environmentComparable) reasons.push('environnements Chromium/GPU non identiques');
  if (!gates.realChromium) reasons.push('campagne non exécutée dans un Chromium système visible');
  if (!gates.crossContractsPassed) reasons.push('contrat croisé Water2D/Jean Timex en échec');
  if (!gates.fixedBudgets) reasons.push('budgets 3/2 non verrouillés pendant toute la campagne');
  if (!gates.steadyWindowCoverage) reasons.push('moins de 30 fenêtres établies par variante');
  if (!gates.wallP95Gain) reasons.push(`gain p95 mur inférieur à ${thresholds.minimumWallP95GainPct} %`);
  if (!gates.coreDensityBounded) reasons.push(`densité cœur dégradée de plus de ${thresholds.maximumDensityDeltaPoints} points`);
  if (!gates.surfaceDensityBounded) reasons.push(`densité surface dégradée de plus de ${thresholds.maximumDensityDeltaPoints} points`);
  if (!gates.candidateLongrunsConservative) reasons.push('un long-run candidat ne conserve pas ses invariants');
  if (!gates.longrunInteriorDensityBounded) reasons.push(`densité intérieure 3D dégradée de plus de ${thresholds.maximumDensityDeltaPoints} points`);
  const passed = Object.values(gates).every(Boolean);
  return {
    schemaVersion: 1,
    thresholds,
    baseline,
    candidate,
    comparison: {
      wallP50GainPct: percentageGain(baseline.wallMs?.p50, candidate.wallMs?.p50),
      wallP95GainPct,
      gpuP50GainPct: percentageGain(baseline.gpuTotalMs?.p50, candidate.gpuTotalMs?.p50),
      coreDensityDeltaPoints: coreDeltaPoints,
      surfaceDensityDeltaPoints: surfaceDeltaPoints,
      jeanControlP50DeltaMs: Number.isFinite(baseline.jeanControlWallP50Ms)
        && Number.isFinite(candidate.jeanControlWallP50Ms)
        ? round(candidate.jeanControlWallP50Ms - baseline.jeanControlWallP50Ms)
        : null,
    },
    longruns: longrunScenes,
    gates,
    decision: {
      passed,
      recommendation: passed ? 'accept-fixed-2' : 'keep-fixed-3',
      reasons,
    },
  };
}
