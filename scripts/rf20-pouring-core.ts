/** Deterministic, bounded RF-20 observation of the unchanged legacy CPU PBF emitter. */
import { Sim, S, TUNE } from '../src/sim';
import { particleAreaProxy2d } from '../tests/oracles/particleAreaProxy2d';

const DT = 1 / 120;
const PBF_TUNE = { grav: 1500, vortEps: 4, cohK: 45 } as const;
const SOURCE_FRACTION_PER_SECOND = 0.01;

export interface Rf20PouringOptions {
  seed: number;
  initialParticles: number;
  pourSteps: number;
  restSteps: number;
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

function checkpoint(sim: Sim, step: number, emitted: number, removed: number, initial: number) {
  const physical = sim.getPhysicalState();
  const particles = Array.from({ length: sim.N }, (_, i) => ({
    position: [sim.px[i], sim.py[i]], restVolume: S * S,
  }));
  const spatial = particleAreaProxy2d(particles, S / 2);
  let inside = 0, px = 0, py = 0, cx = 0, cy = 0;
  for (let i = 0; i < sim.N; i++) {
    const x = sim.px[i], y = sim.py[i];
    if (x >= sim.tank.L && x <= sim.tank.R && y >= sim.tank.top && y <= sim.tank.floor) inside++;
    px += sim.vx[i]; py += sim.vy[i]; cx += x; cy += y;
  }
  return {
    step, simulatedSeconds: step * DT, particles: sim.N,
    emittedParticles: emitted, removedParticles: removed,
    particleBalanceResidual: sim.N - initial - emitted + removed,
    insideTankByCenter: inside, outsideTankByCenter: sim.N - inside,
    nominalAreaWorldUnitsSquared: physical.referenceVolume,
    spatialDiscUnionAreaWorldUnitsSquared: spatial.area,
    spatialToNominalAreaRatio: spatial.area / spatial.nominalArea,
    interiorDensityAreaEstimateWorldUnitsSquared: physical.occupiedVolume ?? null,
    interiorDensitySamples: physical.interiorParticleSamples ?? 0,
    kineticEnergyUnitMass: physical.kineticEnergy,
    momentumUnitMass: [px, py],
    centerOfMassWorldUnits: [cx / sim.N, cy / sim.N],
    finite: physical.finitePositions === true && physical.finiteVelocities === true,
  };
}

export function runRf20PouringProbe(options: Rf20PouringOptions = {
  seed: 0x20_2026, initialParticles: 256, pourSteps: 1200, restSteps: 1200,
}) {
  if (!Number.isSafeInteger(options.seed) || options.seed < 1 || options.seed > 0xffff_ffff
    || !Number.isInteger(options.initialParticles) || options.initialParticles < 64 || options.initialParticles > 1024
    || !Number.isInteger(options.pourSteps) || options.pourSteps < 1 || options.pourSteps > 1200
    || !Number.isInteger(options.restSteps) || options.restSteps < 1 || options.restSteps > 1200) {
    throw new RangeError('RF-20 pouring fixture out of bounds');
  }
  const priorRandom = Math.random;
  const priorTune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  Math.random = seededRandom(options.seed);
  Object.assign(TUNE, PBF_TUNE);
  try {
    const sim = new Sim(960, 600);
    sim.maxN = options.initialParticles;
    sim.spawn(1);
    sim.hole.w = 0;
    sim.tap = { on: true, x: 0.5, rate: sim.N * SOURCE_FRACTION_PER_SECOND, acc: 0 };
    const initial = sim.N;
    let emitted = 0, removed = 0;
    const start = checkpoint(sim, 0, emitted, removed, initial);
    for (let step = 0; step < options.pourSteps; step++) {
      const beforeCount = sim.N, beforeAcc = sim.tap.acc;
      sim.step(DT);
      const births = Math.round(beforeAcc + sim.tap.rate * DT - sim.tap.acc);
      if (births < 0 || births > 1 || Math.abs(beforeAcc + sim.tap.rate * DT - sim.tap.acc - births) > 1e-8) {
        throw new Error('Emitter count could not be reconstructed');
      }
      const culled = beforeCount + births - sim.N;
      if (culled < 0) throw new Error('Negative removal count');
      emitted += births; removed += culled;
    }
    const fractionalSourceAccumulator = sim.tap.acc;
    const afterPour = checkpoint(sim, options.pourSteps, emitted, removed, initial);
    sim.tap.on = false;
    for (let step = 0; step < options.restSteps; step++) {
      const beforeCount = sim.N;
      sim.step(DT);
      const culled = beforeCount - sim.N;
      if (culled < 0) throw new Error('Unexpected birth with source disabled');
      removed += culled;
    }
    const afterRest = checkpoint(sim, options.pourSteps + options.restSteps, emitted, removed, initial);
    const expectedSourceParticles = sim.tap.rate * options.pourSteps * DT;
    const checkpoints = [start, afterPour, afterRest];
    const valid = checkpoints.every(item => item.finite && item.particleBalanceResidual === 0)
      && Math.abs(emitted + fractionalSourceAccumulator - expectedSourceParticles) < 1e-8
      && sim.tap.acc === 0;
    return {
      schemaVersion: 1,
      measurementStatus: valid ? 'preliminary' as const : 'invalid' as const,
      physicsVerdict: 'not-assessed' as const,
      fixture: { backend: 'legacy CPU PBF 2D', seed: options.seed,
        requestedInitialParticles: options.initialParticles, actualInitialParticles: initial,
        dtSeconds: DT, pourSteps: options.pourSteps, restSteps: options.restSteps,
        sourceParticlesPerSecond: sim.tap.rate,
        sourceFractionOfInitialPerSecond: SOURCE_FRACTION_PER_SECOND,
        sourceXFractionOfViewport: sim.tap.x, drainWidthWorldUnits: sim.hole.w,
        gravityWorldUnitsPerSecondSquared: PBF_TUNE.grav,
        vorticityCoefficient: PBF_TUNE.vortEps, cohesionCoefficient: PBF_TUNE.cohK,
        spacingWorldUnits: S, legacyMetresPerWorldUnit: null },
      source: { expectedContinuousParticleCount: expectedSourceParticles,
        acceptedWholeParticles: emitted, fractionalAccumulatorAtStop: fractionalSourceAccumulator,
        fractionalAccumulatorAfterRest: sim.tap.acc,
        unrealizedRequestedParticleEquivalent: expectedSourceParticles - emitted,
        removedOutsidePaddedViewport: removed },
      checkpoints,
      notMeasured: ['SI volume/flux conversion and RF-20 thresholds',
        'water crossing the tank rim as a physical boundary flux',
        'emitter, wall and gravity impulses and energy work',
        '3D GPU backend and free-surface volume'],
      limits: [
        'Particle balance uses emitter accumulator and count deltas; it is not an independent geometric volume integral.',
        'Disc-union area is an independent spatial proxy, but overlaps and gaps make it unsuitable as a liquid-volume verdict.',
        'Tank counts classify particle centers, not finite particle volumes or a watertight rim crossing.',
        'This diagnostic does not qualify the RF-20 pouring scenario or any gate.',
      ],
    };
  } finally {
    Math.random = priorRandom;
    Object.assign(TUNE, priorTune);
  }
}
