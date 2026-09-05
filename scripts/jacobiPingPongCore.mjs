const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

export const JACOBI_PING_PONG_THRESHOLDS = Object.freeze({
  minimumWallP95GainPct: 8,
  maximumDensityDeltaPoints: 2,
  requiredSteadyWindows: 30,
  requiredLongrunSteps: 10_000,
  requiredCorrections: 3,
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

const sameEnvironment = identities => (
  identities.length > 0 && new Set(identities.map(identity => JSON.stringify(identity))).size === 1
);

const extractCross = report => {
  const water = report?.implementations?.water2d;
  const common = water?.runtime?.commonScene;
  const steady = report?.comparison?.commonScene?.steadyState;
  const passNames = Object.keys(steady?.water2dGpuPassTiming?.passes ?? {});
  return {
    contractPassed: report?.contract?.passed === true,
    jacobiPingPong: water?.runtime?.jacobiPingPong ?? null,
    iterations: water?.runtime?.constraintIterations ?? null,
    adaptiveIterations: water?.runtime?.adaptiveIterations ?? null,
    parity: common?.jacobiPingPongParity ?? null,
    windowCount: steady?.windowCount ?? 0,
    wallMs: steady?.water2dSolverWallMs ?? null,
    gpuTotalMs: steady?.water2dGpuPassTiming?.totalGpuMs ?? null,
    quality: steady?.water2dQuality ?? null,
    passNames,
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
  scenes: expectedLongrunIds.map(id => {
    const scene = report?.scenes?.find(candidate => candidate?.id === id);
    const run = scene?.runs?.find(candidate => candidate?.ok === true);
    const result = run?.gpuLongrun;
    return {
      id,
      succeeded: scene?.succeeded ?? 0,
      failed: scene?.failed ?? 0,
      jacobiPingPong: result?.jacobiPingPong ?? run?.jacobiPingPong ?? null,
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
    };
  }),
});

const percentageGain = (before, after) => Number.isFinite(before) && before > 0 && Number.isFinite(after)
  ? round((before - after) / before * 100)
  : null;

const deltaPoints = (before, after) => Number.isFinite(before) && Number.isFinite(after)
  ? round((after - before) * 100)
  : null;

const hasThreePasses = (names, base) => (
  names.includes(base) && names.includes(`${base}#2`) && names.includes(`${base}#3`)
);

export function evaluateJacobiPingPongCandidate({
  baselineCross,
  candidateCross,
  baselineLongrun,
  candidateLongrun,
  thresholds = JACOBI_PING_PONG_THRESHOLDS,
}) {
  const baseline = extractCross(baselineCross);
  const candidate = extractCross(candidateCross);
  const baselineLong = extractLongruns(baselineLongrun);
  const candidateLong = extractLongruns(candidateLongrun);
  const coreDensityDeltaPoints = deltaPoints(
    baseline.quality?.coreAbsoluteRelativeErrorP95?.p95,
    candidate.quality?.coreAbsoluteRelativeErrorP95?.p95,
  );
  const surfaceDensityDeltaPoints = deltaPoints(
    baseline.quality?.surfaceAbsoluteRelativeErrorP95?.p95,
    candidate.quality?.surfaceAbsoluteRelativeErrorP95?.p95,
  );
  const longruns = baselineLong.scenes.map((baselineScene, index) => {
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
    };
  });
  const environments = [
    baseline.environment,
    candidate.environment,
    baselineLong.environment,
    candidateLong.environment,
  ];
  const realChromium = environments.every(environment => (
    environment.headed && !environment.software && Boolean(environment.executable)
  ));
  const fixedCorrections = baseline.iterations === thresholds.requiredCorrections
    && candidate.iterations === thresholds.requiredCorrections
    && baseline.adaptiveIterations === false
    && candidate.adaptiveIterations === false
    && baselineLong.scenes.every(scene => (
      scene.iterations === thresholds.requiredCorrections && scene.adaptiveIterations === false
    ))
    && candidateLong.scenes.every(scene => (
      scene.iterations === thresholds.requiredCorrections && scene.adaptiveIterations === false
    ));
  const variantsSelected = baseline.jacobiPingPong === false
    && candidate.jacobiPingPong === true
    && baselineLong.scenes.every(scene => scene.jacobiPingPong === false)
    && candidateLong.scenes.every(scene => scene.jacobiPingPong === true);
  const dispatchGraph = hasThreePasses(baseline.passNames, 'lambda')
    && hasThreePasses(baseline.passNames, 'deltaCalc')
    && hasThreePasses(baseline.passNames, 'deltaApply')
    && hasThreePasses(candidate.passNames, 'lambda')
    && hasThreePasses(candidate.passNames, 'deltaCalc')
    && !candidate.passNames.some(name => name === 'deltaApply' || name.startsWith('deltaApply#'));
  const candidateLongrunsConservative = candidateLong.scenes.every(scene => (
    scene.succeeded >= 1
    && scene.failed === 0
    && scene.steps === thresholds.requiredLongrunSteps
    && scene.finite
    && scene.countConserved
    && Array.isArray(scene.failures)
    && scene.failures.length === 0
  ));
  const longrunDensityEquivalent = longruns.every(scene => (
    Number.isFinite(scene.interiorMeanDensityDeltaPoints)
    && Math.abs(scene.interiorMeanDensityDeltaPoints) <= thresholds.maximumDensityDeltaPoints
  ));
  const wallP95GainPct = percentageGain(baseline.wallMs?.p95, candidate.wallMs?.p95);
  const gates = {
    environmentComparable: sameEnvironment(environments),
    realChromium,
    crossContractsPassed: baseline.contractPassed && candidate.contractPassed,
    variantsSelected,
    fixedCorrections,
    candidateParity: candidate.parity?.passed === true,
    dispatchGraph,
    steadyWindowCoverage: baseline.windowCount >= thresholds.requiredSteadyWindows
      && candidate.windowCount >= thresholds.requiredSteadyWindows,
    wallP95Gain: Number.isFinite(wallP95GainPct)
      && wallP95GainPct >= thresholds.minimumWallP95GainPct,
    coreDensityEquivalent: Number.isFinite(coreDensityDeltaPoints)
      && Math.abs(coreDensityDeltaPoints) <= thresholds.maximumDensityDeltaPoints,
    surfaceDensityEquivalent: Number.isFinite(surfaceDensityDeltaPoints)
      && Math.abs(surfaceDensityDeltaPoints) <= thresholds.maximumDensityDeltaPoints,
    candidateLongrunsConservative,
    longrunInteriorDensityEquivalent: longrunDensityEquivalent,
  };
  const reasons = [];
  if (!gates.environmentComparable) reasons.push('environnements Chromium/GPU non identiques');
  if (!gates.realChromium) reasons.push('campagne non exécutée dans un Chromium système visible');
  if (!gates.crossContractsPassed) reasons.push('contrat croisé Water2D/Jean Timex en échec');
  if (!gates.variantsSelected) reasons.push('variantes legacy/ping-pong non verrouillées');
  if (!gates.fixedCorrections) reasons.push('trois corrections PBF fixes non conservées');
  if (!gates.candidateParity) reasons.push('parité deltaApply/ping-pong non démontrée');
  if (!gates.dispatchGraph) reasons.push('graphe attendu 21→18 passes non démontré');
  if (!gates.steadyWindowCoverage) reasons.push('moins de 30 fenêtres établies par variante');
  if (!gates.wallP95Gain) reasons.push(`gain p95 mur inférieur à ${thresholds.minimumWallP95GainPct} %`);
  if (!gates.coreDensityEquivalent) reasons.push('densité cœur hors enveloppe de répétabilité');
  if (!gates.surfaceDensityEquivalent) reasons.push('densité surface hors enveloppe de répétabilité');
  if (!gates.candidateLongrunsConservative) reasons.push('un long-run candidat ne conserve pas ses invariants');
  if (!gates.longrunInteriorDensityEquivalent) reasons.push('densité intérieure 3D hors enveloppe de répétabilité');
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
      coreDensityDeltaPoints,
      surfaceDensityDeltaPoints,
      jeanControlP50DeltaMs: Number.isFinite(baseline.jeanControlWallP50Ms)
        && Number.isFinite(candidate.jeanControlWallP50Ms)
        ? round(candidate.jeanControlWallP50Ms - baseline.jeanControlWallP50Ms)
        : null,
      activePassCount: {
        baseline: baseline.passNames.length,
        candidate: candidate.passNames.length,
        removed: baseline.passNames.length - candidate.passNames.length,
      },
    },
    longruns,
    gates,
    decision: {
      passed,
      recommendation: passed ? 'accept-jacobi-ping-pong' : 'keep-legacy-delta-apply',
      reasons,
    },
  };
}
