import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';

const output = process.argv[2];
const dt = Number(process.argv[3] ?? 0.0015);
const dx = Number(process.argv[4] ?? 0.1);
const cells = Number(process.argv[5] ?? (dx === 0.1 ? 25 : dx === 0.075 ? 32 : 50));
const fluidCellThreshold = Number(process.argv[6] ?? 0.01);
const scenario = process.argv[7] ?? 'all';
const maximumVolumeError = process.argv[8] === undefined ? null : Number(process.argv[8]);
const constraintMode = process.argv[9] ?? 'cell';
const tankMode = process.argv[10] ?? 'tank';
const tankWallBandFactor = Number(process.argv[11] ?? 1);
const tankBoundaryPasses = process.argv[12] ?? 'both';
const tankBoundaryMode = process.argv[13] ?? 'band';
const tankMaxX = Number(process.argv[14] ?? 1.5);
const rimMode = process.argv[15] ?? 'split';
if (!output?.startsWith('output/') || ![0.0015, 0.00075].includes(dt)
  || ![0.1, 0.075, 0.06].includes(dx)
  || !Number.isSafeInteger(cells) || cells < 25 || cells > 50
  || !Number.isFinite(fluidCellThreshold) || fluidCellThreshold <= 0 || fluidCellThreshold >= 1
  || !['all', 'projected1', 'projected8', 'projected27',
    'refined8', 'refined27', 'refined64'].includes(scenario)
  || !['cell', 'cell-particle', 'cell-particle-exp'].includes(constraintMode)
  || !['tank', 'no-tank'].includes(tankMode)
  || !Number.isFinite(tankWallBandFactor)
  || tankWallBandFactor <= 0 || tankWallBandFactor > 1
  || !['both', 'nodal-only', 'pressure-only', 'particle-only'].includes(tankBoundaryPasses)
  || !['band', 'face'].includes(tankBoundaryMode)
  || ![1.5, 1.53].includes(tankMaxX)
  || !['split', 'coupled'].includes(rimMode)
  || rimMode === 'coupled' && (tankMode !== 'tank' || tankBoundaryMode !== 'face')
  || tankBoundaryMode === 'face' && (tankMode !== 'tank' || tankBoundaryPasses !== 'both')
  || maximumVolumeError !== null && (!Number.isFinite(maximumVolumeError)
    || maximumVolumeError < 0 || maximumVolumeError >= 1)) {
  throw Error('Usage: vite-node scripts/rf23-plateau-pressure-oracle.ts output/result.json [0.0015|0.00075] [0.1|0.075|0.06] [cells] [fluidCellThreshold] [all|projected1|projected8|projected27|refined8|refined27|refined64] [maximumVolumeError] [cell|cell-particle|cell-particle-exp] [tank|no-tank] [tankWallBandFactor] [both|nodal-only|pressure-only|particle-only] [band|face] [tankMaxX=1.5|1.53] [split|coupled]');
}
const durationSeconds = 0.9;
const steps = Math.round(durationSeconds / dt);
const tank = { min: [0.5, 0.8, 0.5], max: [tankMaxX, 1.5, 1.5], openTop: true } as const;
const plateau = { id: 'plateau', min: [0.3, 0.25, 0.3], max: [2.1, 0.45, 2.1] } as const;
const cases = [];
const refinedGrid = scenario === 'refined8' ? 2 : scenario === 'refined27' ? 3
  : scenario === 'refined64' ? 4 : null;
for (const particleGrid of refinedGrid ? [refinedGrid]
  : [1, 2, ...(scenario === 'projected27' ? [3] : [])])
  for (const projected of refinedGrid ? [true] : [false, true]) {
  if ((scenario === 'projected8' && (particleGrid !== 2 || !projected))
    || (scenario === 'projected1' && (particleGrid !== 1 || !projected))
    || (scenario === 'projected27' && (particleGrid !== 3 || !projected))) continue;
  const offsets = refinedGrid ? Array.from({ length: particleGrid }, (_, index) =>
    -0.03 + 0.06 * index / (particleGrid - 1)) : particleGrid === 1 ? [0]
    : particleGrid === 2 ? [-0.03, 0.03] : [-0.04, 0, 0.04];
  const initial = offsets.flatMap(x => offsets.flatMap(y => offsets.map(z => ({
    position: [1.45 + x, 1.45 + y, 1.2 + z], velocity: [0.7, 2, 0],
    mass: refinedGrid ? 0.512 / particleGrid ** 3 : particleGrid === 1 ? 0.2 : 0.064,
    restVolume: refinedGrid ? 0.000512 / particleGrid ** 3
      : particleGrid === 1 ? 0.0002 : 0.000064,
  }))));
  const initialVolume = initial.reduce((sum, particle) => sum + particle.restVolume, 0);
  const initialMassKg = initial.reduce((sum, particle) => sum + particle.mass, 0);
  const solver = new MpmReference({ dimension: 3, cells: [cells, cells, cells],
    origin: [0, 0, 0], dx, gravity: [0, -9.81, 0],
    bulkModulus: 10_000, volumeUpdate: 'determinant',
    openRimNode: tankMode === 'tank',
    tankWallBandFactor, tankBoundaryMode: tankBoundaryMode as 'band' | 'face',
    rimPressureCoupling: rimMode === 'coupled',
    tankNodalContact: tankBoundaryPasses === 'both' || tankBoundaryPasses === 'nodal-only',
    tankPressureBoundary: tankBoundaryPasses === 'both' || tankBoundaryPasses === 'pressure-only',
    deformationIntegrator: projected && constraintMode === 'cell-particle-exp'
      ? 'exponential' : 'euler',
    jBounds: [0.2, 2], walls: tankMode === 'tank' ? tank : undefined,
    exteriorBox: plateau,
    nodalProjection3d: projected ? { fluidCellThreshold,
      tolerance: 1e-8, maxIterations: 256 } : undefined,
    particleDivergenceProjection3d: projected && constraintMode !== 'cell'
      ? { tolerance: 1e-8, maxIterations: refinedGrid === 4 ? 1024 : 256 } : undefined }, initial);
  const checkpoints = new Set([0, steps / 6, steps / 3, steps / 2, 2 * steps / 3, 5 * steps / 6, steps]);
  const samples = [];
  let minCurrentToRestRatio = 1, maxCurrentToRestRatio = 1;
  let minVolumeStep = 0, maxVolumeStep = 0;
  let minVolumeTankImpulseY = 0, minVolumeExteriorBoxImpulseY = 0;
  let minVolumeStepDelta = 0;
  let minVolumeParticleAffineTrace: number[] = [];
  let minVolumeExcludedCellMassFraction = 0, minVolumeDivergenceError = 0;
  let previousVolumeRatio = 1;
  let maxMomentumResidual = 0, maxMassRelativeError = 0;
  let maxDivergenceError = 0, maxExcludedCellMassFraction = 0;
  let maxFinalCellDivergence = 0, maxFinalCellDivergenceRms = 0;
  let maxTankFaceNormalVelocity = 0;
  let maxParticleDivergenceAfter = 0, maxParticleProjectionKineticGainJoules = -Infinity;
  let maxParticleProjectionIterations = 0;
  let maxProjectionKineticGainJoules = -Infinity;
  let firstNearPlateauStep: number | null = null;
  let firstParticleContactStep: number | null = null;
  let totalParticleWallContacts = 0;
  let totalWallImpulseY = 0;
  let totalTankWallImpulseY = 0, totalExteriorBoxImpulseY = 0;
  let totalTankParticleContacts = 0, totalExteriorBoxParticleContacts = 0;
  let firstExteriorBoxImpulseStep: number | null = null;
  let firstRimOverlapStep: number | null = null;
  let rimOverlapSteps = 0, maxRimOverlapNodes = 0;
  let maxRimSharedMassKg = 0, maxRimPotentialExchangeKgMPerSecond = 0;
  let maxRimNormalVelocityJumpMPerSecond = 0;
  let maxRimPostProjectionJumpMPerSecond = 0;
  let maxRimInternalImpulseKgMPerSecond = 0;
  let failure: { step: number; detail: string } | null = null;
  for (let step = 0; step <= steps; step++) {
    if (checkpoints.has(step)) {
      const state = solver.snapshot();
      const currentVolume = state.particles.reduce((sum, particle) =>
        sum + particle.restVolume * particle.J, 0);
      samples.push({ step, elapsedSeconds: step * dt,
        currentToRestRatio: currentVolume / initialVolume,
        minY: Math.min(...state.particles.map(particle => particle.position[1])),
        particles: state.particles.map(particle => ({
          position: particle.position, velocity: particle.velocity, J: particle.J })),
        tankMass: state.tankMass,
        wallImpulseYSoFar: totalWallImpulseY,
        tankWallImpulseYSoFar: totalTankWallImpulseY,
        exteriorBoxImpulseYSoFar: totalExteriorBoxImpulseY });
    }
    if (step === steps) break;
    try {
      const audit = solver.step(dt);
      const state = solver.snapshot();
      const currentVolume = state.particles.reduce((sum, particle) =>
        sum + particle.restVolume * particle.J, 0);
      const volumeRatio = currentVolume / initialVolume;
      if (volumeRatio < minCurrentToRestRatio) {
        minCurrentToRestRatio = volumeRatio;
        minVolumeStep = step + 1;
        minVolumeTankImpulseY = audit.wallImpulseByBoundary.tank[1];
        minVolumeExteriorBoxImpulseY = audit.wallImpulseByBoundary.exteriorBox[1];
        minVolumeStepDelta = volumeRatio - previousVolumeRatio;
        minVolumeParticleAffineTrace = state.particles.map(item =>
          item.affine[0] + item.affine[4] + item.affine[8]);
        minVolumeExcludedCellMassFraction = audit.nodalProjection3d
          ? audit.nodalProjection3d.excludedCellMass / audit.nodalProjection3d.particleMass : 0;
        minVolumeDivergenceError = audit.nodalProjection3d?.maxDivergenceError ?? 0;
      }
      if (volumeRatio > maxCurrentToRestRatio) {
        maxCurrentToRestRatio = volumeRatio;
        maxVolumeStep = step + 1;
      }
      maxMomentumResidual = Math.max(maxMomentumResidual, ...audit.momentumResidual.map(Math.abs));
      maxMassRelativeError = Math.max(maxMassRelativeError,
        Math.abs(audit.massAfter / audit.massBefore - 1));
      totalWallImpulseY += audit.wallImpulse[1];
      totalTankWallImpulseY += audit.wallImpulseByBoundary.tank[1];
      totalExteriorBoxImpulseY += audit.wallImpulseByBoundary.exteriorBox[1];
      assert.ok(Math.abs(audit.wallImpulse[1] - audit.wallImpulseByBoundary.tank[1]
        - audit.wallImpulseByBoundary.exteriorBox[1]) < 1e-10,
      'Tank and exterior reactions do not close');
      if (audit.rimChannelOverlap && audit.rimChannelOverlap.activeNodes > 0) {
        firstRimOverlapStep ??= step + 1;
        rimOverlapSteps++;
        maxRimOverlapNodes = Math.max(maxRimOverlapNodes,
          audit.rimChannelOverlap.activeNodes);
        maxRimSharedMassKg = Math.max(maxRimSharedMassKg,
          audit.rimChannelOverlap.sharedMassKg);
        maxRimPotentialExchangeKgMPerSecond = Math.max(maxRimPotentialExchangeKgMPerSecond,
          audit.rimChannelOverlap.potentialNormalExchangeKgMPerSecond);
        maxRimNormalVelocityJumpMPerSecond = Math.max(maxRimNormalVelocityJumpMPerSecond,
          audit.rimChannelOverlap.maxNormalVelocityJumpMPerSecond);
      }
      totalParticleWallContacts += audit.particleWallContacts;
      totalTankParticleContacts += audit.particleContactsByBoundary.tank;
      totalExteriorBoxParticleContacts += audit.particleContactsByBoundary.exteriorBox;
      if (firstExteriorBoxImpulseStep === null
        && Math.abs(audit.wallImpulseByBoundary.exteriorBox[1]) > 1e-12)
        firstExteriorBoxImpulseStep = step + 1;
      if (firstParticleContactStep === null && audit.particleWallContacts > 0)
        firstParticleContactStep = step + 1;
      if (firstNearPlateauStep === null && state.particles.some(particle =>
        particle.position[1] < plateau.max[1] + 1.5 * dx)
        && audit.wallImpulseByBoundary.exteriorBox[1] > 0) firstNearPlateauStep = step + 1;
      if (audit.nodalProjection3d) {
        maxFinalCellDivergence = Math.max(maxFinalCellDivergence,
          audit.finalCellDivergence3d?.maximum ?? 0);
        maxFinalCellDivergenceRms = Math.max(maxFinalCellDivergenceRms,
          audit.finalCellDivergence3d?.rms ?? 0);
        maxRimPostProjectionJumpMPerSecond = Math.max(maxRimPostProjectionJumpMPerSecond,
          audit.nodalProjection3d.maxRimChannelVelocityJump ?? 0,
          audit.particleProjection3d?.maxRimChannelVelocityJump ?? 0);
        maxRimInternalImpulseKgMPerSecond = Math.max(maxRimInternalImpulseKgMPerSecond,
          Math.abs((audit.nodalProjection3d.rimInternalImpulseKgMPerSecond ?? 0)
            + (audit.particleProjection3d?.rimInternalImpulseKgMPerSecond ?? 0)));
        maxTankFaceNormalVelocity = Math.max(maxTankFaceNormalVelocity,
          audit.nodalProjection3d.maxTankFaceNormalVelocity ?? 0,
          audit.particleProjection3d?.maxTankFaceNormalVelocity ?? 0);
        maxDivergenceError = Math.max(maxDivergenceError,
          audit.nodalProjection3d.maxDivergenceError);
        maxExcludedCellMassFraction = Math.max(maxExcludedCellMassFraction,
          audit.nodalProjection3d.excludedCellMass / audit.nodalProjection3d.particleMass);
        maxProjectionKineticGainJoules = Math.max(maxProjectionKineticGainJoules,
          audit.nodalProjection3d.gridKineticAfter - audit.nodalProjection3d.gridKineticBefore);
      }
      if (audit.particleProjection3d) {
        maxParticleDivergenceAfter = Math.max(maxParticleDivergenceAfter,
          audit.particleProjection3d.maxDivergenceAfter);
        maxParticleProjectionKineticGainJoules = Math.max(
          maxParticleProjectionKineticGainJoules,
          audit.particleProjection3d.gridKineticAfter
            - audit.particleProjection3d.gridKineticBefore);
        maxParticleProjectionIterations = Math.max(maxParticleProjectionIterations,
          audit.particleProjection3d.iterations);
      }
      previousVolumeRatio = volumeRatio;
    } catch (error) {
      failure = { step: step + 1, detail: String(error) };
      break;
    }
  }
  assert.ok(maxMomentumResidual < 1e-10 && maxMassRelativeError < 1e-12,
    'Accepted plateau steps lost the mass or momentum ledger');
  cases.push({ label: `${initial.length}p-${projected ? 'projected' : 'plain'}`,
    particleCount: initial.length, initialMassKg, projected, minCurrentToRestRatio, minVolumeStep,
    maxCurrentToRestRatio, maxVolumeStep, maxMomentumResidual, maxMassRelativeError,
    minVolumeTankImpulseY, minVolumeExteriorBoxImpulseY,
    minVolumeStepDelta, minVolumeParticleAffineTrace,
    minVolumeExcludedCellMassFraction, minVolumeDivergenceError,
    maxDivergenceError, maxFinalCellDivergence, maxFinalCellDivergenceRms,
    maxExcludedCellMassFraction, maxTankFaceNormalVelocity,
    maxParticleDivergenceAfter,
    maxParticleProjectionKineticGainJoules: constraintMode !== 'cell'
      ? maxParticleProjectionKineticGainJoules : null,
    maxParticleProjectionIterations,
    maxProjectionKineticGainJoules: projected ? maxProjectionKineticGainJoules : null,
    firstNearPlateauStep, firstExteriorBoxImpulseStep,
    firstRimOverlapStep, rimOverlapSteps, maxRimOverlapNodes,
    maxRimSharedMassKg, maxRimPotentialExchangeKgMPerSecond,
    maxRimNormalVelocityJumpMPerSecond, maxRimPostProjectionJumpMPerSecond,
    maxRimInternalImpulseKgMPerSecond,
    firstParticleContactStep, totalParticleWallContacts,
    totalTankParticleContacts, totalExteriorBoxParticleContacts,
    totalWallImpulseY, totalTankWallImpulseY, totalExteriorBoxImpulseY,
    failure, samples });
}
const report = { task: 'RF-20/23 bounded f64 rim-to-plateau pressure prototype',
  dt, dx, cells, fluidCellThreshold, scenario, maximumVolumeError,
  constraintMode, tankMode, tankWallBandFactor, tankBoundaryPasses, tankBoundaryMode, tankMaxX, rimMode,
  steps, durationSeconds, tank, plateau, cases,
  limitation: 'Static AABB and sparse f64 particles; no GPU, moving body, surface or performance qualification.' };
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(cases.map(({ label, minCurrentToRestRatio, minVolumeStep,
  maxCurrentToRestRatio, maxVolumeStep, firstNearPlateauStep, firstParticleContactStep,
  firstExteriorBoxImpulseStep, totalParticleWallContacts,
  totalTankParticleContacts, totalExteriorBoxParticleContacts,
  minVolumeTankImpulseY, minVolumeExteriorBoxImpulseY, failure, samples }) => ({ label,
  minCurrentToRestRatio, minVolumeStep, maxCurrentToRestRatio, maxVolumeStep,
  firstNearPlateauStep, firstExteriorBoxImpulseStep,
  firstParticleContactStep, totalParticleWallContacts,
  totalTankParticleContacts, totalExteriorBoxParticleContacts,
  minVolumeTankImpulseY, minVolumeExteriorBoxImpulseY, failure,
  final: samples.at(-1)?.currentToRestRatio }))));
if (maximumVolumeError !== null) {
  for (const result of cases) {
    assert.equal(result.failure, null, `${result.label} did not reach the target duration`);
    assert.ok(Math.max(1 - result.minCurrentToRestRatio,
      result.maxCurrentToRestRatio - 1) <= maximumVolumeError,
    `${result.label} material-volume error exceeds the diagnostic bound ${maximumVolumeError}`);
  }
}
