import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { MpmReference } from '../tests/oracles/mpmReference';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Usage: vite-node scripts/rf23-volume-cause-oracle.ts output/result.json [0.0015|0.00075]');

const dt = Number(process.argv[3] ?? 0.0015);
if (dt !== 0.0015 && dt !== 0.00075) throw Error('Unsupported bounded oracle timestep');
const steps = Math.round(0.6 / dt);
const tank = { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5], openTop: true } as const;
const checkpoints = new Set([0, steps / 4, steps / 2, 3 * steps / 4, steps]);
const cases = [];

for (const particleGrid of [1, 2]) {
  const offsets = particleGrid === 1 ? [0] : [-0.03, 0.03];
  const initial = offsets.flatMap(x => offsets.flatMap(y => offsets.map(z => ({
    position: [1.45 + x, 1.45 + y, 1.2 + z],
    velocity: [0.7, 2, 0], mass: particleGrid === 1 ? 0.2 : 0.064,
    restVolume: particleGrid === 1 ? 0.0002 : 0.000064,
  }))));
  const channelAt = (position: readonly number[]) => position[1] > tank.max[1]
    || position.every((value, axis) => value >= tank.min[axis] && value <= tank.max[axis]) ? 0 : 1;
  for (const walls of [false, true]) for (const bulkModulus of [0, 10000]) for (
    const projected of walls && bulkModulus === 10000 ? [false, true] : [false]
  ) {
    const label = `${initial.length}p-${walls ? 'tank' : 'free'}-${bulkModulus}Pa${projected ? '-projected' : ''}`;
    const solver = new MpmReference({ dimension: 3, cells: [25, 25, 25],
      origin: [0, 0, 0], dx: 0.1, gravity: [0, -9.81, 0], bulkModulus,
      volumeUpdate: 'determinant', openRimNode: true,
      jBounds: [0.2, 2], walls: walls ? tank : undefined,
      nodalProjection3d: projected ? { fluidCellThreshold: 0.01,
        tolerance: 1e-8, maxIterations: 256 } : undefined }, initial);
    const initialVolume = initial.reduce((sum, particle) => sum + particle.restVolume, 0);
    const samples = [];
    let minCurrentToRestRatio = 1;
    let maxCurrentToRestRatio = 1;
    let firstWallImpulseStep: number | null = null;
    let firstVerticalWallImpulseStep: number | null = null;
    const totalWallImpulse = [0, 0, 0];
    let totalParticleWallContacts = 0;
    let maxMomentumResidual = 0;
    let maxMassRelativeError = 0;
    let maxDeformationJRelativeError = 0;
    let maxDivergenceError = 0;
    let maxProjectionIterations = 0;
    let minProjectedFluidCells = Infinity;
    let maxExcludedCellMassFraction = 0;
    let maxProjectionKineticGainJoules = -Infinity;
    let firstChannelChangeStep: number | null = null;
    let totalChannelChanges = 0;
    let maxRelativeVolumeJumpAtChange = 0;
    let maxRelativeVolumeJumpElsewhere = 0;
    let failure: { step: number; detail: string } | null = null;
    for (let step = 0; step <= steps; step++) {
      if (checkpoints.has(step)) {
        const state = solver.snapshot();
        const volume = state.particles.reduce((sum, particle) =>
          sum + particle.restVolume * particle.J, 0);
        samples.push({ step, elapsedSeconds: step * dt,
          currentVolumeM3: volume, currentToRestRatio: volume / initialVolume,
          minJ: Math.min(...state.particles.map(particle => particle.J)),
          maxJ: Math.max(...state.particles.map(particle => particle.J)),
          center: [0, 1, 2].map(axis => state.particles.reduce((sum, particle) =>
            sum + particle.position[axis] * particle.mass, 0) / state.mass),
          wallImpulseSoFar: [...totalWallImpulse] });
      }
      if (step === steps) break;
      try {
        const before = solver.snapshot();
        const audit = solver.step(dt);
        const after = solver.snapshot();
        if (firstWallImpulseStep === null && audit.wallImpulse.some(value => Math.abs(value) > 1e-12))
          firstWallImpulseStep = step + 1;
        if (firstVerticalWallImpulseStep === null && Math.abs(audit.wallImpulse[1]) > 1e-12)
          firstVerticalWallImpulseStep = step + 1;
        for (let axis = 0; axis < 3; axis++) totalWallImpulse[axis] += audit.wallImpulse[axis];
        totalParticleWallContacts += audit.particleWallContacts;
        maxMomentumResidual = Math.max(maxMomentumResidual, ...audit.momentumResidual.map(Math.abs));
        maxMassRelativeError = Math.max(maxMassRelativeError,
          Math.abs(audit.massAfter / audit.massBefore - 1));
        maxDeformationJRelativeError = Math.max(maxDeformationJRelativeError,
          audit.maximumDeformationJRelativeError);
        if (audit.nodalProjection3d) {
          maxDivergenceError = Math.max(maxDivergenceError,
            audit.nodalProjection3d.maxDivergenceError);
          maxProjectionIterations = Math.max(maxProjectionIterations,
            audit.nodalProjection3d.iterations);
          minProjectedFluidCells = Math.min(minProjectedFluidCells,
            audit.nodalProjection3d.fluidCells);
          maxExcludedCellMassFraction = Math.max(maxExcludedCellMassFraction,
            audit.nodalProjection3d.excludedCellMass / audit.nodalProjection3d.particleMass);
          maxProjectionKineticGainJoules = Math.max(maxProjectionKineticGainJoules,
            audit.nodalProjection3d.gridKineticAfter - audit.nodalProjection3d.gridKineticBefore);
        }
        const currentVolume = after.particles.reduce((sum, particle) =>
          sum + particle.restVolume * particle.J, 0);
        const previousVolume = before.particles.reduce((sum, particle) =>
          sum + particle.restVolume * particle.J, 0);
        const changes = walls ? after.particles.reduce((sum, particle, index) =>
          sum + Number(channelAt(particle.position) !== channelAt(before.particles[index].position)), 0) : 0;
        if (changes && firstChannelChangeStep === null) firstChannelChangeStep = step + 1;
        totalChannelChanges += changes;
        if (changes) maxRelativeVolumeJumpAtChange = Math.max(maxRelativeVolumeJumpAtChange,
          Math.abs(currentVolume - previousVolume) / initialVolume);
        else maxRelativeVolumeJumpElsewhere = Math.max(maxRelativeVolumeJumpElsewhere,
          Math.abs(currentVolume - previousVolume) / initialVolume);
        minCurrentToRestRatio = Math.min(minCurrentToRestRatio, currentVolume / initialVolume);
        maxCurrentToRestRatio = Math.max(maxCurrentToRestRatio, currentVolume / initialVolume);
      } catch (error) {
        failure = { step: step + 1, detail: String(error) };
        break;
      }
    }
    cases.push({ label, particleCount: initial.length, walls, bulkModulus, projected,
      minCurrentToRestRatio, maxCurrentToRestRatio,
      firstWallImpulseStep, firstVerticalWallImpulseStep, totalWallImpulse,
      totalParticleWallContacts, maxMomentumResidual, maxMassRelativeError,
      maxDeformationJRelativeError, maxDivergenceError, maxProjectionIterations,
      minProjectedFluidCells: projected ? minProjectedFluidCells : null,
      maxExcludedCellMassFraction: projected ? maxExcludedCellMassFraction : null,
      maxProjectionKineticGainJoules: projected ? maxProjectionKineticGainJoules : null,
      firstChannelChangeStep, totalChannelChanges,
      maxRelativeVolumeJumpAtChange, maxRelativeVolumeJumpElsewhere,
      failure, samples });
  }
}

const report = { task: 'RF-20/23 3D f64 controlled volume causes',
  dt, steps, tank, limitation: 'The oracle has tank wall planes but no exterior plateau; these are independent controlled cases, not GPU trajectory parity.',
  cases };
assert.ok(cases.every(item => item.maxMassRelativeError < 1e-12
  && item.maxMomentumResidual < 1e-12 && item.maxDeformationJRelativeError < 1e-12),
  'Controlled oracle lost its mass, momentum ledger or deformation/J consistency');
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(cases.map(({ label, firstWallImpulseStep,
  firstVerticalWallImpulseStep, totalParticleWallContacts, failure, samples }) => ({
  label, firstWallImpulseStep, firstVerticalWallImpulseStep, totalParticleWallContacts, failure,
  volumeRatios: samples.map(sample => [sample.step, sample.currentToRestRatio]),
}))));
