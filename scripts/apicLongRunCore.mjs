import { summarizeNumbers } from './benchmarkCore.mjs';
import {
  APIC_SCENE_CONTRACTS,
  APIC_SCENE_IDS,
  createApicSceneCase,
} from './apicSceneMatrixCore.mjs';

export const APIC_LONG_RUN_MODES = Object.freeze(['apic', 'pic', 'flip']);

export const APIC_LONG_RUN_OPEN_TOP_RATIOS = Object.freeze({
  rest: 0,
  'dam-break': 0.2,
  rotation: 0,
  impact: 0.02,
});

export const APIC_LONG_RUN_SCENE_CONTRACTS = Object.freeze(Object.fromEntries(
  APIC_SCENE_IDS.map(scenario => {
    const base = APIC_SCENE_CONTRACTS[scenario];
    return [scenario, Object.freeze({
      ...base,
      id: scenario === 'rotation' ? 'rigid-rotation-closed-top-v2' : base.id,
      closedTop: scenario === 'rotation',
      maximumEscapedOpenTopRatio: APIC_LONG_RUN_OPEN_TOP_RATIOS[scenario],
    })];
  }),
));

export function createApicLongRunSceneCase(sceneId) {
  const { scene, state } = createApicSceneCase(sceneId);
  if (sceneId !== 'rotation') return { scene, state };
  return {
    scene: Object.freeze({
      ...scene,
      id: APIC_LONG_RUN_SCENE_CONTRACTS.rotation.id,
      bounds: Object.freeze({ ...scene.bounds, openTop: false }),
      longRunBoundary: 'closed-top',
    }),
    state,
  };
}

export const APIC_LONG_RUN_THRESHOLDS = Object.freeze({
  requiredSteps: 10_000,
  maximumBoundaryOvershoot: 0,
  maximumMechanicalEnergyGrowthRatio: 1.05,
  maximumMeanGridDivergence: 0.02,
  maximumGridDivergence: 0.12,
  maximumParticleSpeed: 50,
  maximumGridVorticity: 50,
  maximumMeanGridVorticity: 10,
  maximumFlipNoiseEnergyRatio: 1,
  maximumPicApicNoiseEnergyRatio: 1e-12,
});

const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

const environmentSignature = environment => JSON.stringify({
  browser: environment?.browser,
  executable: environment?.executable,
  headed: environment?.headed,
  software: environment?.software,
  viewport: environment?.viewport,
  vendor: environment?.adapter?.vendor,
  architecture: environment?.adapter?.architecture,
});

const strictlyIncreasingSteps = checkpoints => checkpoints.every((checkpoint, index) => (
  index === 0 || checkpoint.step > checkpoints[index - 1].step
));

const finitePhysical = physical => physical
  && physical.finite === true
  && [
    physical.particleCount,
    physical.totalMass,
    physical.outsideDomain,
    physical.escapedOpenTop,
    physical.maximumBoundaryOvershoot,
    physical.orbitalAngularMomentum,
    physical.kineticEnergy,
    physical.potentialEnergy,
    physical.mechanicalEnergy,
    physical.maximumSpeed,
    physical.gridDivergence?.maximumAbsolute,
    physical.gridDivergence?.meanAbsolute,
    physical.gridVorticity?.maximumAbsolute,
    physical.gridVorticity?.meanAbsolute,
    physical.gridVorticity?.rms,
    physical.particleVelocityNoise?.maximumResidualSpeed,
    physical.particleVelocityNoise?.rmsResidualSpeed,
    physical.particleVelocityNoise?.relativeKineticEnergy,
  ].every(Number.isFinite);

const summarizeProfile = run => {
  const checkpoints = Array.isArray(run?.checkpoints) ? run.checkpoints : [];
  const physical = checkpoints.map(checkpoint => checkpoint?.physical).filter(Boolean);
  const measured = physical.slice(1);
  const initial = physical[0] ?? null;
  const final = physical.at(-1) ?? null;
  const initialEnergy = initial?.mechanicalEnergy;
  const mechanicalEnergyRatio = Number.isFinite(initialEnergy) && initialEnergy > 0
    ? measured.map(state => state.mechanicalEnergy / initialEnergy)
    : [];
  const initialAngularScale = Math.max(Math.abs(initial?.orbitalAngularMomentum ?? 0), 1);
  return {
    scene: run?.sceneContract?.scenario ?? null,
    transfer: run?.transfer ?? null,
    totalSteps: run?.totalSteps ?? 0,
    checkpointStride: run?.checkpointStride ?? 0,
    checkpoints: checkpoints.length,
    solverWallMs: round(run?.solverWallMs),
    screenshot: run?.screenshot ?? null,
    visual: run?.visual ?? null,
    initial,
    final,
    metrics: {
      outsideDomain: summarizeNumbers(measured.map(state => state.outsideDomain)),
      escapedOpenTop: summarizeNumbers(measured.map(state => state.escapedOpenTop)),
      maximumBoundaryOvershoot: summarizeNumbers(measured.map(state => state.maximumBoundaryOvershoot)),
      mechanicalEnergy: summarizeNumbers(measured.map(state => state.mechanicalEnergy)),
      mechanicalEnergyRatio: summarizeNumbers(mechanicalEnergyRatio),
      finalMechanicalEnergyRatio: mechanicalEnergyRatio.length > 0 ? round(mechanicalEnergyRatio.at(-1)) : null,
      finalAngularMomentumRatio: final
        ? round(Math.abs(final.orbitalAngularMomentum) / initialAngularScale)
        : null,
      kineticEnergy: summarizeNumbers(measured.map(state => state.kineticEnergy)),
      maximumParticleSpeed: summarizeNumbers(measured.map(state => state.maximumSpeed)),
      meanGridDivergence: summarizeNumbers(measured.map(state => state.gridDivergence?.meanAbsolute)),
      maximumGridDivergence: summarizeNumbers(measured.map(state => state.gridDivergence?.maximumAbsolute)),
      meanGridVorticity: summarizeNumbers(measured.map(state => state.gridVorticity?.meanAbsolute)),
      rmsGridVorticity: summarizeNumbers(measured.map(state => state.gridVorticity?.rms)),
      maximumGridVorticity: summarizeNumbers(measured.map(state => state.gridVorticity?.maximumAbsolute)),
      velocityNoiseEnergyRatio: summarizeNumbers(
        measured.map(state => state.particleVelocityNoise?.relativeKineticEnergy),
      ),
      velocityNoiseRms: summarizeNumbers(measured.map(state => state.particleVelocityNoise?.rmsResidualSpeed)),
    },
    evidence: {
      ok: run?.ok === true,
      finite: physical.length > 1 && physical.every(finitePhysical),
      massConserved: physical.length > 1 && physical.every(state => (
        state.particleCount === run?.sceneContract?.particleCount
        && state.totalMass === run?.sceneContract?.particleCount
      )),
      continuous: checkpoints.length > 1
        && checkpoints[0]?.step === 0
        && checkpoints.at(-1)?.step === run?.totalSteps
        && strictlyIncreasingSteps(checkpoints),
    },
  };
};

export function createApicLongRunReport({
  environment,
  revisions,
  jeanAudit,
  configuration,
  runs,
  runnerDiagnostics,
}) {
  const rawRuns = Array.isArray(runs) ? runs : [];
  const profiles = rawRuns.map(summarizeProfile);
  const byKey = Object.fromEntries(profiles.map(profile => [`${profile.scene}/${profile.transfer}`, profile]));
  const requiredKeys = APIC_SCENE_IDS.flatMap(scene => (
    APIC_LONG_RUN_MODES.map(transfer => `${scene}/${transfer}`)
  ));
  const duplicates = profiles.length - Object.keys(byKey).length;
  const thresholds = { ...APIC_LONG_RUN_THRESHOLDS };
  const ordered = requiredKeys.map(key => byKey[key]).filter(Boolean);
  const referenceEnvironment = environmentSignature(environment);
  const gates = {
    profileCoverage: profiles.length === requiredKeys.length
      && ordered.length === requiredKeys.length
      && duplicates === 0,
    realChromiumHardware: environment?.executable === '/usr/bin/chromium'
      && environment?.headed === true
      && environment?.software === false
      && typeof environment?.browser === 'string'
      && environment.browser.length > 0
      && typeof environment?.adapter?.vendor === 'string'
      && environment.adapter.vendor.length > 0
      && typeof environment?.adapter?.architecture === 'string'
      && environment.adapter.architecture.length > 0
      && environmentSignature(environment) === referenceEnvironment,
    jeanReferenceLocked: jeanAudit?.clean === true
      && typeof jeanAudit?.commit === 'string'
      && jeanAudit.commit.length >= 7,
    sceneContractsLocked: rawRuns.every(run => {
      const expected = APIC_LONG_RUN_SCENE_CONTRACTS[run?.sceneContract?.scenario];
      return expected
        && run.sceneContract.id === expected.id
        && run.sceneContract.particleCount === expected.particleCount
        && run.sceneContract.closedTop === expected.closedTop
        && run.sceneContract.maximumEscapedOpenTopRatio === expected.maximumEscapedOpenTopRatio;
    }),
    continuousHorizon: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.evidence.continuous && profile.totalSteps >= thresholds.requiredSteps
    )),
    finiteAndConservative: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.evidence.ok && profile.evidence.finite && profile.evidence.massConserved
    )),
    sideAndBottomBounded: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.metrics.outsideDomain.max === 0
      && profile.metrics.maximumBoundaryOvershoot.max <= thresholds.maximumBoundaryOvershoot
    )),
    openTopBounded: ordered.length === requiredKeys.length && ordered.every(profile => {
      const contract = APIC_LONG_RUN_SCENE_CONTRACTS[profile.scene];
      return profile.metrics.escapedOpenTop.max
        <= contract.particleCount * APIC_LONG_RUN_OPEN_TOP_RATIOS[profile.scene];
    }),
    mechanicalEnergyBounded: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.metrics.mechanicalEnergyRatio.count > 0
      && profile.metrics.mechanicalEnergyRatio.max <= thresholds.maximumMechanicalEnergyGrowthRatio
    )),
    incompressibilityBounded: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.metrics.meanGridDivergence.max <= thresholds.maximumMeanGridDivergence
      && profile.metrics.maximumGridDivergence.max <= thresholds.maximumGridDivergence
    )),
    speedBounded: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.metrics.maximumParticleSpeed.max <= thresholds.maximumParticleSpeed
    )),
    vorticityBounded: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.metrics.meanGridVorticity.max <= thresholds.maximumMeanGridVorticity
      && profile.metrics.maximumGridVorticity.max <= thresholds.maximumGridVorticity
    )),
    transferNoiseBounded: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.metrics.velocityNoiseEnergyRatio.max <= (profile.transfer === 'flip'
        ? thresholds.maximumFlipNoiseEnergyRatio
        : thresholds.maximumPicApicNoiseEnergyRatio)
    )),
    visualEvidence: ordered.length === requiredKeys.length && ordered.every(profile => (
      profile.visual?.nonBlackPct > 0 && profile.visual?.lumaStddev > 0 && profile.screenshot
    )),
    ratiosAbsent: configuration?.ratios?.speed === null
      && configuration?.ratios?.throughput === null
      && configuration?.ratios?.quality === null,
    productStatusHonest: configuration?.productIntegration === false,
  };
  const reasons = Object.entries(gates).filter(([, passed]) => !passed).map(([gate]) => gate);
  const passed = reasons.length === 0;
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    environment,
    revisions,
    jeanAudit,
    runnerDiagnostics,
    configuration: {
      ...configuration,
      thresholds,
      maximumEscapedOpenTopRatios: APIC_LONG_RUN_OPEN_TOP_RATIOS,
      ratios: { speed: null, throughput: null, quality: null },
      productIntegration: false,
    },
    coverage: {
      scenes: new Set(ordered.map(profile => profile.scene)).size,
      modesPerScene: APIC_LONG_RUN_MODES.length,
      profiles: ordered.length,
      cumulativeSteps: ordered.reduce((sum, profile) => sum + profile.totalSteps, 0),
      checkpoints: ordered.reduce((sum, profile) => sum + profile.checkpoints, 0),
      captures: ordered.filter(profile => profile.screenshot).length,
    },
    runs: rawRuns,
    profiles: ordered,
    gates,
    decision: {
      passed,
      recommendation: passed
        ? 'defer-webgpu-port-keep-apic-oracle'
        : 'keep-long-run-unqualified',
      reasons,
    },
  };
}
