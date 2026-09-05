import { summarizeNumbers, summarizeVariation } from './benchmarkCore.mjs';

const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

export const IPBF_TRACTION_THRESHOLDS = Object.freeze({
  requiredRuns: 3,
  requiredSteps: 240,
  requiredParticles: 4096,
  requiredIterations: 3,
  imposedAxialStrain: 0.2,
  maximumInitialStrainError: 1e-4,
  maximumMetricCvPct: 5,
  maximumClampedStrainDrift: 0.001,
  maximumClampedKineticEnergyPerParticle: 1,
  maximumClampedSevereClumpRatio: 0.001,
  maximumClampedSpecificStiffness: 0.1,
  maximumCandidateSevereClumpRatio: 0.1,
  maximumCandidateCompressedPairRatio: 0.25,
  minimumCandidateNearestNeighborP05: 9.6,
  maximumCandidateNearestNeighborCv: 0.15,
  maximumCandidateStrainExcursion: 0.05,
  maximumCandidateEnergyRatioVsPbf: 2,
  maximumCandidateSpeedRatioVsPbf: 2,
  minimumCandidateDensityErrorReductionPct: 50,
});

const environmentIdentity = report => ({
  browser: report?.environment?.browser ?? null,
  executable: report?.environment?.executable ?? null,
  headed: report?.environment?.headed === true,
  software: report?.environment?.software === true,
  viewport: report?.environment?.viewport ?? null,
  adapterVendor: report?.environment?.adapter?.vendor ?? null,
  adapterArchitecture: report?.environment?.adapter?.architecture ?? null,
});

const sameEnvironment = identities => identities.length > 0
  && new Set(identities.map(identity => JSON.stringify(identity))).size === 1;

const metric = (runs, key, tolerancePct) => {
  const values = runs.map(run => run[key]).filter(Number.isFinite);
  if (key === 'strainRecovery') {
    const sorted = [...values].sort((a, b) => a - b);
    const percentile = quantile => {
      const rank = (sorted.length - 1) * quantile;
      const lo = Math.floor(rank), hi = Math.ceil(rank);
      return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
    };
    const mean = sorted.length > 0
      ? sorted.reduce((sum, value) => sum + value, 0) / sorted.length
      : 0;
    const variance = sorted.length > 0
      ? sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length
      : 0;
    const stddev = Math.sqrt(variance);
    const denominator = Math.abs(mean);
    const cvPct = denominator > 0 ? stddev / denominator * 100 : 0;
    const rangePct = denominator > 0
      ? (sorted[sorted.length - 1] - sorted[0]) / denominator * 100
      : 0;
    return {
      count: sorted.length,
      min: sorted.length > 0 ? round(sorted[0]) : 0,
      p50: sorted.length > 0 ? round(percentile(0.5)) : 0,
      p95: sorted.length > 0 ? round(percentile(0.95)) : 0,
      max: sorted.length > 0 ? round(sorted[sorted.length - 1]) : 0,
      mean: round(mean),
      variation: {
        count: sorted.length,
        mean: round(mean),
        stddev: round(stddev),
        cvPct: round(cvPct),
        rangePct: round(rangePct),
        tolerancePct,
        stable: sorted.length >= 2 ? cvPct <= tolerancePct : null,
      },
    };
  }
  return {
    ...summarizeNumbers(values),
    variation: summarizeVariation(values, tolerancePct),
  };
};

const extractVariant = (report, thresholds) => {
  const scene = report?.scenes?.find(candidate => candidate?.id === 'gpu-traction-3d-pbf');
  const runs = (Array.isArray(scene?.runs) ? scene.runs : []).map(run => {
    const traction = run?.gpuTraction;
    const curve = traction?.curve;
    const points = Array.isArray(curve?.points) ? curve.points : [];
    const initialStrain = traction?.initial?.axialStrain;
    const maximumStrainExcursion = Number.isFinite(initialStrain) && points.length > 0
      ? Math.max(...points.map(point => Math.abs(Number(point?.axialStrain) - initialStrain)))
      : null;
    const initialDensityError = Number.isFinite(traction?.initial?.interiorMeanDensityRatio)
      ? Math.abs(traction.initial.interiorMeanDensityRatio - 1) : null;
    const finalDensityError = Number.isFinite(traction?.final?.interiorMeanDensityRatio)
      ? Math.abs(traction.final.interiorMeanDensityRatio - 1) : null;
    return {
      index: run?.index ?? null,
      ok: run?.ok === true,
      error: run?.error ?? null,
      solver: run?.solver ?? null,
      iterations: run?.constraintIterations ?? null,
      adaptiveIterations: run?.adaptiveIterations ?? null,
      jacobiPingPong: run?.jacobiPingPong ?? null,
      ipbfInteriorTension: run?.ipbfInteriorTension ?? null,
      ipbfDamping: run?.ipbfDamping ?? null,
      steps: traction?.steps ?? null,
      particles: traction?.particles ?? null,
      dt: traction?.dt ?? null,
      imposedAxialStrain: traction?.imposedAxialStrain ?? null,
      isolatedForces: traction?.isolatedForces ?? null,
      sampleCount: Array.isArray(traction?.samples) ? traction.samples.length : 0,
      failures: Array.isArray(traction?.failures) ? traction.failures : null,
      finite: curve?.finite === true,
      countConserved: curve?.countConserved === true,
      domainConserved: curve?.domainConserved === true,
      initialStrain,
      finalStrain: curve?.finalAxialStrain ?? null,
      strainRecovery: curve?.strainRecovery ?? null,
      effectiveSpecificStiffness: curve?.effectiveSpecificStiffness ?? null,
      peakKineticEnergyPerParticle: curve?.peakKineticEnergyPerParticle ?? null,
      maximumSevereClumpRatio: curve?.maximumSevereClumpRatio ?? null,
      maximumCompressedPairRatio: curve?.maximumCompressedPairRatio ?? null,
      minimumNearestNeighborP05: curve?.minimumNearestNeighborP05 ?? null,
      maximumNearestNeighborCv: curve?.maximumNearestNeighborCv ?? null,
      maximumParticleSpeed: curve?.maximumParticleSpeed ?? null,
      maximumStrainExcursion: round(maximumStrainExcursion),
      initialDensityError: round(initialDensityError),
      finalDensityError: round(finalDensityError),
    };
  });
  const summaries = Object.fromEntries([
    'finalStrain',
    'strainRecovery',
    'effectiveSpecificStiffness',
    'peakKineticEnergyPerParticle',
    'maximumSevereClumpRatio',
    'maximumCompressedPairRatio',
    'minimumNearestNeighborP05',
    'maximumNearestNeighborCv',
    'maximumParticleSpeed',
    'maximumStrainExcursion',
    'initialDensityError',
    'finalDensityError',
  ].map(key => [key, metric(runs, key, thresholds.maximumMetricCvPct)]));
  const stableKeys = [
    'finalStrain', 'effectiveSpecificStiffness', 'peakKineticEnergyPerParticle',
    'maximumSevereClumpRatio', 'minimumNearestNeighborP05', 'maximumParticleSpeed',
  ];
  return {
    scene: scene?.id ?? null,
    declaredSucceeded: scene?.succeeded ?? 0,
    declaredFailed: scene?.failed ?? 0,
    environment: environmentIdentity(report),
    runs,
    summaries,
    measurementComplete: runs.length >= thresholds.requiredRuns && runs.every(run => (
      run.steps === thresholds.requiredSteps
      && run.particles === thresholds.requiredParticles
      && run.sampleCount >= 12
      && Number.isFinite(run.initialStrain)
      && Number.isFinite(run.finalStrain)
      && Number.isFinite(run.effectiveSpecificStiffness)
      && Number.isFinite(run.peakKineticEnergyPerParticle)
      && Number.isFinite(run.maximumSevereClumpRatio)
      && Number.isFinite(run.minimumNearestNeighborP05)
    )),
    repeatable: stableKeys.every(key => summaries[key].variation.count >= thresholds.requiredRuns
      && summaries[key].variation.stable === true),
  };
};

const variantContract = (variant, expected, thresholds) => variant.runs.length >= thresholds.requiredRuns
  && variant.runs.every(run => (
    run.solver === expected.solver
    && run.ipbfInteriorTension === expected.interior
    && run.ipbfDamping === expected.damping
    && run.iterations === thresholds.requiredIterations
    && run.adaptiveIterations === false
    && run.jacobiPingPong === false
    && run.steps === thresholds.requiredSteps
    && run.particles === thresholds.requiredParticles
    && Math.abs(run.imposedAxialStrain - thresholds.imposedAxialStrain) <= thresholds.maximumInitialStrainError
    && Math.abs(run.initialStrain - thresholds.imposedAxialStrain) <= thresholds.maximumInitialStrainError
    && run.isolatedForces?.gravity === 0
    && run.isolatedForces?.vorticity === 0
    && run.isolatedForces?.cohesion === 0
    && run.isolatedForces?.initialVelocity === 0
  ));

const physicalIntegrity = variant => variant.runs.every(run => (
  run.finite && run.countConserved && run.domainConserved
  && Array.isArray(run.failures) && run.failures.length === 0
));

export function evaluateIpbfTractionCandidate({
  pbfReport,
  clampedReport,
  interiorReport,
  thresholds = IPBF_TRACTION_THRESHOLDS,
}) {
  const pbf = extractVariant(pbfReport, thresholds);
  const clamped = extractVariant(clampedReport, thresholds);
  const interior = extractVariant(interiorReport, thresholds);
  const environments = [pbf.environment, clamped.environment, interior.environment];
  const realChromium = environments.every(environment => (
    environment.headed
    && !environment.software
    && environment.executable === '/usr/bin/chromium'
    && Boolean(environment.adapterVendor)
    && Boolean(environment.adapterArchitecture)
  ));
  const densityErrorReductionPct = Number.isFinite(clamped.summaries.finalDensityError.p50)
    && clamped.summaries.finalDensityError.p50 > 0
    && Number.isFinite(interior.summaries.finalDensityError.p50)
    ? round((clamped.summaries.finalDensityError.p50 - interior.summaries.finalDensityError.p50)
      / clamped.summaries.finalDensityError.p50 * 100)
    : null;
  const energyRatioVsPbf = Number.isFinite(pbf.summaries.peakKineticEnergyPerParticle.p95)
    && pbf.summaries.peakKineticEnergyPerParticle.p95 > 0
    ? round(interior.summaries.peakKineticEnergyPerParticle.p95
      / pbf.summaries.peakKineticEnergyPerParticle.p95)
    : null;
  const speedRatioVsPbf = Number.isFinite(pbf.summaries.maximumParticleSpeed.p95)
    && pbf.summaries.maximumParticleSpeed.p95 > 0
    ? round(interior.summaries.maximumParticleSpeed.p95 / pbf.summaries.maximumParticleSpeed.p95)
    : null;
  const gates = {
    environmentComparable: sameEnvironment(environments),
    realChromium,
    measurementCoverage: [pbf, clamped, interior].every(variant => variant.measurementComplete),
    variantsLocked: variantContract(pbf, { solver: 'pbf', interior: false, damping: false }, thresholds)
      && variantContract(clamped, { solver: 'ipbf', interior: false, damping: true }, thresholds)
      && variantContract(interior, { solver: 'ipbf', interior: true, damping: true }, thresholds),
    repeatableCurves: [pbf, clamped, interior].every(variant => variant.repeatable),
    pbfPhysicalIntegrity: physicalIntegrity(pbf),
    clampedPhysicalIntegrity: physicalIntegrity(clamped),
    clampedNoTensionControl: clamped.runs.every(run => (
      Math.abs(run.strainRecovery) <= thresholds.maximumClampedStrainDrift
      && run.peakKineticEnergyPerParticle <= thresholds.maximumClampedKineticEnergyPerParticle
      && run.maximumSevereClumpRatio <= thresholds.maximumClampedSevereClumpRatio
      && run.effectiveSpecificStiffness <= thresholds.maximumClampedSpecificStiffness
    )),
    candidateDensityBenefit: Number.isFinite(densityErrorReductionPct)
      && densityErrorReductionPct >= thresholds.minimumCandidateDensityErrorReductionPct,
    candidatePhysicalIntegrity: physicalIntegrity(interior),
    candidateSevereClumping: interior.summaries.maximumSevereClumpRatio.p95
      <= thresholds.maximumCandidateSevereClumpRatio,
    candidateCompressedPairs: interior.summaries.maximumCompressedPairRatio.p95
      <= thresholds.maximumCandidateCompressedPairRatio,
    candidatePairSpacing: interior.summaries.minimumNearestNeighborP05.min
      >= thresholds.minimumCandidateNearestNeighborP05,
    candidateDistributionRegularity: interior.summaries.maximumNearestNeighborCv.p95
      <= thresholds.maximumCandidateNearestNeighborCv,
    candidateStrainBounded: interior.summaries.maximumStrainExcursion.p95
      <= thresholds.maximumCandidateStrainExcursion,
    candidateEnergyBoundedVsPbf: Number.isFinite(energyRatioVsPbf)
      && energyRatioVsPbf <= thresholds.maximumCandidateEnergyRatioVsPbf,
    candidateSpeedBoundedVsPbf: Number.isFinite(speedRatioVsPbf)
      && speedRatioVsPbf <= thresholds.maximumCandidateSpeedRatioVsPbf,
  };
  const reasons = [];
  if (!gates.environmentComparable) reasons.push('environnements Chromium/GPU non identiques');
  if (!gates.realChromium) reasons.push('campagne non exécutée dans /usr/bin/chromium visible sur GPU matériel');
  if (!gates.measurementCoverage) reasons.push('moins de trois courbes complètes par variante');
  if (!gates.variantsLocked) reasons.push('solveurs, damping ou budget de trois itérations non verrouillés');
  if (!gates.repeatableCurves) reasons.push(`CV supérieur à ${thresholds.maximumMetricCvPct} % sur une métrique de courbe`);
  if (!gates.pbfPhysicalIntegrity) reasons.push('témoin PBF non conservatif ou non fini');
  if (!gates.clampedPhysicalIntegrity) reasons.push('témoin IPBF clampé non conservatif ou non fini');
  if (!gates.clampedNoTensionControl) reasons.push('le témoin clampé produit une réaction de traction');
  if (!gates.candidateDensityBenefit) reasons.push(`gain de densité inférieur à ${thresholds.minimumCandidateDensityErrorReductionPct} %`);
  if (!gates.candidatePhysicalIntegrity) reasons.push('candidat cœur signé non conservatif, non fini ou hors domaine');
  if (!gates.candidateSevereClumping) reasons.push(`agrégation sévère supérieure à ${thresholds.maximumCandidateSevereClumpRatio * 100} %`);
  if (!gates.candidateCompressedPairs) reasons.push(`paires comprimées supérieures à ${thresholds.maximumCandidateCompressedPairRatio * 100} %`);
  if (!gates.candidatePairSpacing) reasons.push(`p05 des voisins inférieur à ${thresholds.minimumCandidateNearestNeighborP05}`);
  if (!gates.candidateDistributionRegularity) reasons.push(`CV spatial supérieur à ${thresholds.maximumCandidateNearestNeighborCv}`);
  if (!gates.candidateStrainBounded) reasons.push(`excursion de déformation supérieure à ${thresholds.maximumCandidateStrainExcursion}`);
  if (!gates.candidateEnergyBoundedVsPbf) reasons.push(`énergie injectée supérieure à ${thresholds.maximumCandidateEnergyRatioVsPbf}× PBF`);
  if (!gates.candidateSpeedBoundedVsPbf) reasons.push(`vitesse maximale supérieure à ${thresholds.maximumCandidateSpeedRatioVsPbf}× PBF`);
  const passed = Object.values(gates).every(Boolean);
  return {
    schemaVersion: 1,
    thresholds,
    variants: { pbf, clamped, interior },
    comparison: { densityErrorReductionPct, energyRatioVsPbf, speedRatioVsPbf },
    gates,
    decision: {
      passed,
      recommendation: passed ? 'accept-ipbf-interior-tension' : 'keep-density-clamp',
      reasons,
    },
  };
}
