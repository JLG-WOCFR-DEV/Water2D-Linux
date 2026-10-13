import { Sim, S, TUNE } from '../../sim';
import { waveBodyImpulse } from './waveBodyCoupling';

/** A bounded pre-correction observation of the existing CPU PBF and wave/body preview. */
export interface Rf20PreliminaryOptions {
  seed: number;
  particles: number;
  steps: number;
}

const DT = 1 / 120;
const DENSITY_RATIOS = [0.45, 1, 2.8] as const;
const BODY_RADIUS = 22;
const WATER_LEVEL = 100;
const WAVE_HEIGHT = 12;
const BODY_GRAVITY = 1400;
const PBF_TUNE = { grav: 1500, vortEps: 4, cohK: 45 } as const;

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function createPbf(particles: number, seed: number): Sim {
  const random = Math.random;
  Math.random = seededRandom(seed);
  try {
    const sim = new Sim(960, 600);
    sim.maxN = particles;
    sim.spawn(1);
    sim.hole.w = 0;
    sim.tap.on = false;
    return sim;
  } finally {
    Math.random = random;
  }
}

function observePbf(particles: number, seed: number, steps: number) {
  const previous = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  Object.assign(TUNE, PBF_TUNE);
  try {
    const sim = createPbf(particles, seed);
    const initial = sim.getPhysicalState();
    for (let step = 0; step < steps; step++) sim.step(DT);
    return { initial, final: sim.getPhysicalState() };
  } finally {
    Object.assign(TUNE, previous);
  }
}

/** Exact sphere intersection with a horizontal half-space, independent of the preview's polynomial. */
export function geometricSphereWetFraction(radius: number, centerY: number, level: number): number {
  if (![radius, centerY, level].every(Number.isFinite) || radius <= 0) throw Error('Invalid sphere geometry');
  const depth = Math.max(0, Math.min(2 * radius, level - centerY + radius));
  if (depth === 0) return 0;
  if (depth === 2 * radius) return 1;
  const capVolume = Math.PI * depth ** 2 * (radius - depth / 3);
  return capVolume / (4 * Math.PI * radius ** 3 / 3);
}

function requiredFinite(value: number | undefined, name: string): number {
  if (value === undefined || !Number.isFinite(value)) throw Error(`Missing or non-finite ${name}`);
  return value;
}

export function runRf20Preliminary(options: Rf20PreliminaryOptions = { seed: 0x20_2026, particles: 256, steps: 120 }) {
  if (!Number.isSafeInteger(options.seed) || options.seed < 1 || options.seed > 0xffff_ffff
    || !Number.isInteger(options.particles) || options.particles < 64 || options.particles > 1024
    || !Number.isInteger(options.steps) || options.steps < 1 || options.steps > 1200) throw Error('Preliminary fixture out of bounds');

  const { initial, final } = observePbf(options.particles, options.seed, options.steps);
  const nominalStart = requiredFinite(initial.referenceVolume, 'initial referenceVolume');
  const nominalEnd = requiredFinite(final.referenceVolume, 'final referenceVolume');
  const occupiedStart = initial.occupiedVolume;
  const occupiedEnd = final.occupiedVolume;
  const occupiedMeasured = occupiedStart !== undefined && occupiedEnd !== undefined
    && Number.isFinite(occupiedStart) && Number.isFinite(occupiedEnd) && occupiedStart > 0;
  const finite = initial.finitePositions === true && initial.finiteVelocities === true
    && final.finitePositions === true && final.finiteVelocities === true;
  const interiorSamplesStart = initial.interiorParticleSamples ?? 0;
  const interiorSamplesEnd = final.interiorParticleSamples ?? 0;
  const pbf = {
    backend: 'legacy CPU PBF 2D',
    fixture: 'closed rest, no emitter or drain',
    requestedParticles: options.particles,
    actualParticles: initial.particleCount,
    finalParticles: final.particleCount,
    spacingWorldUnits: S,
    steps: options.steps,
    simulatedSeconds: options.steps * DT,
    nominalAreaStartWorldUnitsSquared: nominalStart,
    nominalAreaEndWorldUnitsSquared: nominalEnd,
    nominalAreaRelativeDrift: (nominalEnd - nominalStart) / nominalStart,
    occupiedAreaEstimateStartWorldUnitsSquared: occupiedMeasured ? occupiedStart : null,
    occupiedAreaEstimateEndWorldUnitsSquared: occupiedMeasured ? occupiedEnd : null,
    occupiedAreaEstimateRelativeDrift: occupiedMeasured ? (occupiedEnd - occupiedStart) / occupiedStart : null,
    interiorMeanDensityStartRelativeError: interiorSamplesStart > 0 ? initial.interiorMeanSignedRelativeError ?? null : null,
    interiorMeanDensityEndRelativeError: interiorSamplesEnd > 0 ? final.interiorMeanSignedRelativeError ?? null : null,
    interiorSamplesStart,
    interiorSamplesEnd,
    finite,
  };

  // The shader's additional wave-pressure pass uses this CPU twin. It is not the full PBF/body step.
  const immersion = DENSITY_RATIOS.flatMap(ratio => [-1.2, 0, 1.2].map(offsetRadii => {
    const centerY = WATER_LEVEL + offsetRadii * BODY_RADIUS;
    const levelWithWave = WATER_LEVEL + WAVE_HEIGHT;
    const velocityDelta = waveBodyImpulse({ radius: BODY_RADIUS, y: centerY, level: WATER_LEVEL,
      height: WAVE_HEIGHT, gradient: [0.1, 0], ratio, held: false, gravity: BODY_GRAVITY, dt: DT });
    return {
      densityRatio: ratio,
      centerOffsetRadii: offsetRadii,
      flatWetFractionGeometric: geometricSphereWetFraction(BODY_RADIUS, centerY, WATER_LEVEL),
      waveWetFractionGeometric: geometricSphereWetFraction(BODY_RADIUS, centerY, levelWithWave),
      wavePassVelocityDeltaWorldUnitsPerSecond: velocityDelta,
    };
  }));

  return {
    schemaVersion: 1,
    measurementStatus: finite ? 'preliminary' as const : 'invalid' as const,
    physicsVerdict: 'not-assessed' as const,
    fixture: { seed: options.seed, dtSeconds: DT, requestedSteps: options.steps, legacyMetresPerWorldUnit: null,
      pbf: { positiveY: 'down', gravityWorldUnitsPerSecondSquared: PBF_TUNE.grav,
        vorticityCoefficient: PBF_TUNE.vortEps, cohesionCoefficient: PBF_TUNE.cohK },
      wavePass: { positiveY: 'up', gravityWorldUnitsPerSecondSquared: BODY_GRAVITY,
        bodyRadiusWorldUnits: BODY_RADIUS, flatLevelWorldUnits: WATER_LEVEL,
        waveHeightWorldUnits: WAVE_HEIGHT, waveGradient: [0.1, 0] } },
    pbf,
    immersion,
    notMeasured: [...(occupiedMeasured ? [] : ['interior-density occupied-area estimate: no interior samples']),
      '3D PBF particle volume', 'independent occupied volume from a spatial integral',
      'wave period and wall reflection', 'fluid counter-impulse and total momentum',
      'body mass, full body trajectory and equilibrium', 'SI conversion and RF-20 thresholds'],
    limits: [
      'The PBF observation is a short 2D CPU rest fixture in legacy world units, not the GPU water preview.',
      'Nominal area follows particle count; occupied area is estimated from interior density, not reconstructed from a free surface.',
      'The immersion samples evaluate the preview wave/body CPU twin at fixed poses; they do not include the PBF step or a fluid counter-impulse.',
      'No RF-20 scenario is qualified by this diagnostic.',
    ],
  };
}
