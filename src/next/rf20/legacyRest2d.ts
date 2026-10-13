import { HRAD, S, Sim, TUNE } from '../../sim';
import { sampleParticleSurface2d } from '../dev/particleSurface2d';
import { RF20_MANIFEST } from './manifest';

const DT = 1 / 120;
const COLUMNS = 32;
const ROWS = 16;
const TUNE_BASE = { vortEps: 4, cohK: 45 } as const;

export interface Rf20LegacyRestOptions { seed: number; steps: number }

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

/** Exact scale for the 32×16 rest lattice in the 1 m × 0.5 m SI fixture. */
export function rf20LegacyRestCalibration() {
  const dxMetres = RF20_MANIFEST.particleSpacingMetres.twoD[0];
  const metresPerWorldUnit = dxMetres / S;
  const basinWidthWorldUnits = RF20_MANIFEST.referenceLengthMetres / metresPerWorldUnit;
  const basinHeightWorldUnits = RF20_MANIFEST.basin.max[1] / metresPerWorldUnit;
  return { dxMetres, metresPerWorldUnit, basinWidthWorldUnits, basinHeightWorldUnits,
    viewportWidthWorldUnits: basinWidthWorldUnits / 0.94,
    viewportHeightWorldUnits: basinHeightWorldUnits / 0.62,
    gravityWorldUnitsPerSecondSquared:
      RF20_MANIFEST.referenceGravityMetresPerSecondSquared / metresPerWorldUnit,
    kernelRadiusMetres: HRAD * metresPerWorldUnit,
    particleMassKg: RF20_MANIFEST.referenceDensityKgPerCubicMetre * dxMetres ** 2
      * RF20_MANIFEST.twoDExtrusionDepthMetres };
}

function checkpoint(sim: Sim, step: number, initialCount: number,
  calibration: ReturnType<typeof rf20LegacyRestCalibration>) {
  const { metresPerWorldUnit: scale, dxMetres, particleMassKg } = calibration;
  const physical = sim.getPhysicalState();
  let centerX = 0, centerY = 0, momentumX = 0, momentumY = 0;
  let kinetic = 0, potential = 0, maximumSpeed = 0, insideByCenter = 0;
  const particles = Array.from({ length: sim.N }, (_, index) => {
    const x = (sim.px[index] - sim.tank.L) * scale;
    const y = (sim.tank.floor - sim.py[index]) * scale;
    const vx = sim.vx[index] * scale, vy = -sim.vy[index] * scale;
    const speedSquared = vx * vx + vy * vy;
    centerX += x; centerY += y;
    momentumX += particleMassKg * vx; momentumY += particleMassKg * vy;
    kinetic += 0.5 * particleMassKg * speedSquared;
    potential += particleMassKg * RF20_MANIFEST.referenceGravityMetresPerSecondSquared * y;
    maximumSpeed = Math.max(maximumSpeed, Math.sqrt(speedSquared));
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) insideByCenter++;
    return { position: [x, y], restVolume: dxMetres * dxMetres };
  });
  const surface = sampleParticleSurface2d({ particles, particleSpacing: dxMetres,
    sampleSpacing: dxMetres / 4, tank: { min: [0, 0], max: [1, 1] } });
  return { step, simulatedSeconds: step * DT, particles: sim.N,
    massKg: sim.N * particleMassKg, massResidualKg: (sim.N - initialCount) * particleMassKg,
    nominalVolumeCubicMetres: sim.N * dxMetres ** 2 * RF20_MANIFEST.twoDExtrusionDepthMetres,
    reconstructedVolumeCandidateCubicMetres: surface.reconstructedArea * RF20_MANIFEST.twoDExtrusionDepthMetres,
    insideTankVolumeCandidateCubicMetres: surface.insideTankArea,
    outsideTankVolumeCandidateCubicMetres: surface.outsideTankArea,
    aboveRimVolumeCandidateCubicMetres: surface.aboveRimArea,
    discUnionAreaSquareMetres: surface.discUnionArea,
    insideTankByCenter: insideByCenter, outsideTankByCenter: sim.N - insideByCenter,
    centerOfMassMetres: [centerX / sim.N, centerY / sim.N],
    momentumKilogramMetresPerSecond: [momentumX, momentumY],
    kineticEnergyJoules: kinetic, gravitationalPotentialEnergyJoules: potential,
    maximumSpeedMetresPerSecond: maximumSpeed,
    interiorDensityMeanRelativeError: physical.interiorParticleSamples
      ? physical.interiorMeanSignedRelativeError ?? null : null,
    interiorDensitySamples: physical.interiorParticleSamples ?? 0,
    neighborsOmitted: physical.neighborsOmitted ?? 0,
    finite: physical.finitePositions === true && physical.finiteVelocities === true
      && Number.isFinite(kinetic) && Number.isFinite(potential) };
}

/** SI-calibrated geometry/force fixture over the unchanged legacy CPU PBF. */
export function runRf20LegacyRest2d(options: Rf20LegacyRestOptions = { seed: 0x20_2026, steps: 7200 }) {
  if (!Number.isSafeInteger(options.seed) || options.seed < 1 || options.seed > 0xffff_ffff
    || !Number.isSafeInteger(options.steps) || options.steps < 1 || options.steps > 7200) {
    throw new RangeError('RF-20 rest fixture out of bounds');
  }
  const calibration = rf20LegacyRestCalibration();
  const previousRandom = Math.random;
  const previousTune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  Math.random = seededRandom(options.seed);
  Object.assign(TUNE, { grav: calibration.gravityWorldUnitsPerSecondSquared, ...TUNE_BASE });
  try {
    const sim = new Sim(calibration.viewportWidthWorldUnits, calibration.viewportHeightWorldUnits);
    sim.maxN = COLUMNS * ROWS;
    sim.spawn(1);
    if (sim.N !== COLUMNS * ROWS) throw new Error('Legacy particle capacity below SI rest fixture');
    sim.hole.w = 0; sim.tap.on = false;
    for (let row = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++) {
      const index = row * COLUMNS + column;
      sim.px[index] = sim.tank.L + (column + 0.5) * S;
      sim.py[index] = sim.tank.floor - (row + 0.5) * S;
      sim.vx[index] = 0; sim.vy[index] = 0;
    }
    const initialCount = sim.N;
    const start = checkpoint(sim, 0, initialCount, calibration);
    for (let step = 0; step < Math.floor(options.steps / 2); step++) sim.step(DT);
    const midpoint = checkpoint(sim, Math.floor(options.steps / 2), initialCount, calibration);
    for (let step = Math.floor(options.steps / 2); step < options.steps; step++) sim.step(DT);
    const end = checkpoint(sim, options.steps, initialCount, calibration);
    const checkpoints = [start, midpoint, end];
    const valid = checkpoints.every(item => item.finite && item.massResidualKg === 0);
    return { schemaVersion: 1,
      measurementStatus: valid ? 'preliminary' as const : 'invalid' as const,
      physicsVerdict: 'not-assessed' as const,
      fixture: { manifestVersion: RF20_MANIFEST.schemaVersion,
        manifestStatus: RF20_MANIFEST.protocolStatus, backend: 'legacy CPU PBF 2D',
        seed: options.seed, dtSeconds: DT, steps: options.steps,
        dimensions: [COLUMNS, ROWS], nominalInitialVolumeCubicMetres: 0.5,
        gravityMetresPerSecondSquared: RF20_MANIFEST.referenceGravityMetresPerSecondSquared,
        vorticityCoefficient: TUNE_BASE.vortEps, cohesionCoefficient: TUNE_BASE.cohK,
        ...calibration },
      checkpoints,
      notMeasured: ['pressure work, wall impulses and viscous dissipation',
        'certified liquid volume and free-surface roughness',
        '3D rest scene and resolution convergence',
        'GPU costs and approved RF-20 thresholds'],
      limits: [
        'SI coordinates, gravity and carrier mass are calibrated; the historical PBF coefficients remain empirical.',
        'The Zhu–Bridson candidate surface has no certified volume error and cannot by itself qualify incompressibility.',
        'Energy includes kinetic and gravitational potential but lacks wall work and numerical dissipation.',
        'This 2D CPU observation is one variant of the rest family, not an RF-20 or G-SOLVER pass.',
      ] };
  } finally {
    Math.random = previousRandom;
    Object.assign(TUNE, previousTune);
  }
}
