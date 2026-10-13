/** Bounded 2D CPU tracer baseline; the historical 3D ink campaign is untouched. */
import { createHash } from 'node:crypto';
import { Sim, TUNE } from '../src/sim';
import type { InkProfile } from '../src/fluidMaterial';

const DT = 1 / 120;
const DYE_PROFILE: InkProfile = { schema: 1, speciesId: 1, reference: 'artistic-dilute',
  absorptionPerUnitAtReference: [0.04, 0.02, 0.01], diffusionPerSecond: 20 };
const PBF_TUNE = { grav: 1500, vortEps: 4, cohK: 45 } as const;

export interface Rf20DyeColumnOptions {
  seed: number;
  initialParticles: number;
  steps: number;
  diffusionPerSecond?: 0 | 20;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

async function checkpoint(sim: Sim, step: number, bathMidpoint: number) {
  const snapshot = await sim.readMaterialSnapshot();
  let minimum = Infinity, maximum = -Infinity, leftQ = 0, rightQ = 0;
  for (let i = 0; i < snapshot.liveCount; i++) {
    const concentration = snapshot.concentrations[i];
    minimum = Math.min(minimum, concentration);
    maximum = Math.max(maximum, concentration);
    if (snapshot.physical[i * 4] < bathMidpoint) leftQ += concentration;
    else rightQ += concentration;
  }
  const ledgerExpectedQ = snapshot.ledger.initialQ + snapshot.ledger.injectedQ
    + snapshot.ledger.emittedQ - snapshot.ledger.removedQ;
  const physicalBytes = new Uint8Array(snapshot.physical.buffer, snapshot.physical.byteOffset,
    snapshot.liveCount * 4 * Float32Array.BYTES_PER_ELEMENT);
  return { step, simulatedSeconds: step * DT, carrierCount: snapshot.liveCount,
    physicalStateSha256: createHash('sha256').update(physicalBytes).digest('hex'),
    dyeQ: snapshot.QLive, dyeLeftOfMidpointQ: leftQ, dyeRightOfMidpointQ: rightQ,
    minimumConcentration: minimum, maximumConcentration: maximum,
    ledgerExpectedQ, ledgerResidualQ: snapshot.QLive - ledgerExpectedQ,
    archivedLedgerEvents: snapshot.ledger.archivedEvents,
    diffusionState: sim.inkDiffusionState.state };
}

export async function runRf20DyeColumnProbe(options: Rf20DyeColumnOptions = {
  seed: 0x20_2026, initialParticles: 256, steps: 7200,
}) {
  if (!Number.isSafeInteger(options.seed) || options.seed < 1 || options.seed > 0xffff_ffff
    || !Number.isInteger(options.initialParticles) || options.initialParticles < 64 || options.initialParticles > 1024
    || !Number.isInteger(options.steps) || options.steps < 1 || options.steps > 7200
    || (options.diffusionPerSecond !== undefined && options.diffusionPerSecond !== 0
      && options.diffusionPerSecond !== 20)) {
    throw new RangeError('RF-20 dye-column fixture out of bounds');
  }
  const priorRandom = Math.random;
  const priorTune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  Math.random = seededRandom(options.seed);
  Object.assign(TUNE, PBF_TUNE);
  try {
    const sim = new Sim(960, 600);
    sim.maxN = options.initialParticles;
    sim.spawn(1);
    sim.hole.w = 0; sim.tap.on = false;
    const bathMidpoint = (sim.tank.L + sim.tank.R) / 2;
    const initialCarrierCount = sim.N;
    const diffusionPerSecond = options.diffusionPerSecond ?? DYE_PROFILE.diffusionPerSecond;
    const enabled = await sim.enablePassiveInk({ ...DYE_PROFILE, diffusionPerSecond });
    if (!enabled.ok) throw new Error(`Passive dye unavailable: ${enabled.reason}`);
    let dyedInitially = 0;
    for (let i = 0; i < sim.N; i++) {
      if (sim.px[i] >= bathMidpoint) continue;
      const added = sim.addInk({ epoch: enabled.epoch, center: [sim.px[i], sim.py[i]],
        radius: 1, dose01: 1 });
      if (!added.ok) throw new Error(`Dye initialization refused: ${added.reason}`);
      dyedInitially++;
      if (dyedInitially % 32 === 0) {
        const flushed = await sim.flushMaterialCommands();
        if (!flushed.ok) throw new Error(`Dye initialization failed: ${flushed.reason}`);
      }
    }
    const flushed = await sim.flushMaterialCommands();
    if (!flushed.ok) throw new Error(`Final dye initialization failed: ${flushed.reason}`);
    const start = await checkpoint(sim, 0, bathMidpoint);
    if (start.dyeQ !== dyedInitially) throw new Error('Initial half-column dye dose incomplete');
    for (let step = 0; step < Math.floor(options.steps / 2); step++) sim.step(DT);
    const midpoint = await checkpoint(sim, Math.floor(options.steps / 2), bathMidpoint);
    for (let step = Math.floor(options.steps / 2); step < options.steps; step++) sim.step(DT);
    const end = await checkpoint(sim, options.steps, bathMidpoint);
    const checkpoints = [start, midpoint, end];
    const valid = checkpoints.every(item => item.carrierCount === initialCarrierCount
      && item.minimumConcentration >= 0 && item.maximumConcentration <= 1
      && Math.abs(item.ledgerResidualQ) < 1e-3
      && Number.isFinite(item.dyeQ));
    return { schemaVersion: 1,
      measurementStatus: valid ? 'preliminary' as const : 'invalid' as const,
      physicsVerdict: 'not-assessed' as const,
      fixture: { backend: 'legacy CPU PBF 2D passive dye', seed: options.seed,
        initialParticles: initialCarrierCount, dtSeconds: DT, steps: options.steps,
        bathMidpointWorldUnits: bathMidpoint, initiallyDyedCarriers: dyedInitially,
        dyeInitialization: 'unit dose on every initial carrier left of the basin midpoint; radius 1 world unit',
        diffusionPerSecondWorldUnitsSquared: diffusionPerSecond,
        gravityWorldUnitsPerSecondSquared: PBF_TUNE.grav,
        vorticityCoefficient: PBF_TUNE.vortEps, cohesionCoefficient: PBF_TUNE.cohK,
        legacyMetresPerWorldUnit: null },
      checkpoints,
      notMeasured: ['SI dye diffusivity and RF-20 thresholds',
        'dye crossing by advection separately from molecular diffusion',
        '3D GPU dye and color-to-concentration validation',
        'geometric water volume and surface'],
      limits: [
        'Q is the sum of carrier concentration with unit carrier mass; it is not an SI mass.',
        'The initial colored half is selected on the particle lattice, not a continuum sharp interface.',
        'The closed CPU basin has no emitters, drains or bodies; this is not the frozen 3D ink campaign.',
        'This diagnostic does not qualify the RF-20 dye scenario or any gate.',
      ] };
  } finally {
    Math.random = priorRandom;
    Object.assign(TUNE, priorTune);
  }
}
