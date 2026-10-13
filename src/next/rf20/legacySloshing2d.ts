/** Particle-motion baseline for RF-20, over the unchanged legacy CPU PBF. */
import { HRAD, S, Sim, TUNE } from '../../sim';
import { sampleParticleSurface2d } from '../dev/particleSurface2d';
import { rf20LegacyRestCalibration } from './legacyRest2d';
import { RF20_MANIFEST, rf20LinearWavePeriod } from './manifest';

const DT = 1 / 120;
const COLUMNS = 32;
const ROWS = 16;
const SAMPLE_EVERY = 10;
const BASE_TUNE = { vortEps: 4, cohK: 45 } as const;

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

/** Top carrier height in several separate columns; robust against one splash. */
function sideHeight(sim: Sim, side: 'left' | 'right', scale: number): number | null {
  const topByColumn = new Map<number, number>();
  for (let i = 0; i < sim.N; i++) {
    const x = (sim.px[i] - sim.tank.L) * scale;
    if (side === 'left' ? x < 0.05 || x >= 0.20 : x <= 0.80 || x > 0.95) continue;
    const column = Math.floor(x * COLUMNS);
    const height = (sim.tank.floor - sim.py[i]) * scale;
    topByColumn.set(column, Math.max(topByColumn.get(column) ?? -Infinity, height));
  }
  if (topByColumn.size < 3) return null;
  const top = median([...topByColumn.values()]);
  return top === null ? null : top + RF20_MANIFEST.particleSpacingMetres.twoD[0] / 2;
}

function sample(sim: Sim, step: number, scale: number) {
  let centerX = 0, centerY = 0, maximumSpeed = 0;
  let finite = sim.N === COLUMNS * ROWS;
  for (let i = 0; i < sim.N; i++) {
    const x = (sim.px[i] - sim.tank.L) * scale;
    const y = (sim.tank.floor - sim.py[i]) * scale;
    const speed = Math.hypot(sim.vx[i], sim.vy[i]) * scale;
    centerX += x; centerY += y;
    maximumSpeed = Math.max(maximumSpeed, speed);
    finite &&= Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(speed);
  }
  const left = sideHeight(sim, 'left', scale);
  const right = sideHeight(sim, 'right', scale);
  return { step, seconds: step * DT, particleCount: sim.N,
    centerOfMassMetres: [centerX / sim.N, centerY / sim.N],
    sideHeightMetres: { left, right, differenceRightMinusLeft: left === null || right === null ? null : right - left },
    maximumSpeedMetresPerSecond: maximumSpeed, finite };
}

/** Full-period estimate from like-directed crossings, without fitting the theoretical value. */
export function rf20CrossingPeriods(samples: readonly { seconds: number; displacementMetres: number }[]): number[] {
  const crossings: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const before = samples[i - 1], after = samples[i];
    if (!(after.seconds > before.seconds) || !Number.isFinite(before.displacementMetres)
      || !Number.isFinite(after.displacementMetres)) throw new RangeError('Invalid sloshing series');
    if (before.displacementMetres > 0 && after.displacementMetres <= 0) {
      const fraction = before.displacementMetres
        / (before.displacementMetres - after.displacementMetres);
      crossings.push(before.seconds + fraction * (after.seconds - before.seconds));
    }
  }
  return crossings.slice(1).map((crossing, index) => crossing - crossings[index]);
}

export interface Rf20LegacySloshingOptions {
  seed: number;
  steps: number;
  settleSteps: number;
  iterations: 1 | 2 | 3 | 4;
  kicksMetresPerSecond: readonly number[];
}

export function runRf20LegacySloshing2d(options: Rf20LegacySloshingOptions = {
  seed: 0x20_2026, steps: 600, settleSteps: 240, iterations: 3,
  kicksMetresPerSecond: [0.05, 0.35],
}) {
  if (!Number.isSafeInteger(options.seed) || options.seed < 1 || options.seed > 0xffff_ffff
    || !Number.isSafeInteger(options.steps) || options.steps < 60 || options.steps > 1200
    || options.steps % SAMPLE_EVERY !== 0
    || !Number.isSafeInteger(options.settleSteps) || options.settleSteps < 0 || options.settleSteps > 600
    || ![1, 2, 3, 4].includes(options.iterations)
    || options.kicksMetresPerSecond.length < 1 || options.kicksMetresPerSecond.length > 3
    || options.kicksMetresPerSecond.some(kick => !Number.isFinite(kick) || kick <= 0 || kick > 0.5)) {
    throw new RangeError('RF-20 sloshing fixture out of bounds');
  }
  const calibration = rf20LegacyRestCalibration();
  const scale = calibration.metresPerWorldUnit;
  const previousRandom = Math.random;
  const previousTune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  Math.random = seededRandom(options.seed);
  Object.assign(TUNE, { grav: calibration.gravityWorldUnitsPerSecondSquared, ...BASE_TUNE });
  try {
    const cases = options.kicksMetresPerSecond.map(kick => {
      const sim = new Sim(calibration.viewportWidthWorldUnits, calibration.viewportHeightWorldUnits);
      sim.iters = options.iterations;
      sim.maxN = COLUMNS * ROWS;
      sim.spawn(1);
      if (sim.N !== COLUMNS * ROWS) throw new Error('Legacy particle capacity below SI sloshing fixture');
      sim.hole.w = 0; sim.tap.on = false;
      for (let row = 0; row < ROWS; row++) for (let column = 0; column < COLUMNS; column++) {
        const index = row * COLUMNS + column;
        sim.px[index] = sim.tank.L + (column + 0.5) * S;
        sim.py[index] = sim.tank.floor - (row + 0.5) * S;
        sim.vx[index] = 0; sim.vy[index] = 0;
      }
      const snapshotArea = () => {
        const particles = Array.from({ length: sim.N }, (_, i) => ({
          position: [(sim.px[i] - sim.tank.L) * scale, (sim.tank.floor - sim.py[i]) * scale],
          restVolume: calibration.dxMetres ** 2,
        }));
        return sampleParticleSurface2d({ particles, particleSpacing: calibration.dxMetres,
          sampleSpacing: calibration.dxMetres / 4, tank: { min: [0, 0], max: [1, 1] } }).reconstructedArea;
      };
      const freshArea = snapshotArea();
      for (let step = 0; step < options.settleSteps; step++) sim.step(DT);
      const settledArea = snapshotArea();
      const settledSample = sample(sim, 0, scale);
      for (let i = 0; i < sim.N; i++) {
        sim.vx[i] = kick / scale;
        sim.vy[i] = 0;
      }
      const samples = [sample(sim, 0, scale)];
      for (let step = 1; step <= options.steps; step++) {
        sim.step(DT);
        if (step % SAMPLE_EVERY === 0) samples.push(sample(sim, step, scale));
      }
      const finalArea = snapshotArea();
      const periods = rf20CrossingPeriods(samples.map(point => ({ seconds: point.seconds,
        displacementMetres: point.centerOfMassMetres[0] - 0.5 })));
      const observed = median(periods);
      const theory = rf20LinearWavePeriod(0.5, 9.81);
      const physical = sim.getPhysicalState();
      return { kickMetresPerSecond: kick, samples, periodsSeconds: periods,
        medianPeriodSeconds: observed, theoreticalLinearPeriodSeconds: theory,
        relativePeriodDifference: observed === null ? null : observed / theory - 1,
        reconstructedAreaCandidateSquareMetres: { fresh: freshArea, settled: settledArea, final: finalArea },
        settledCenterOfMassMetres: settledSample.centerOfMassMetres,
        settledSurfaceHeightMetres: settledSample.sideHeightMetres,
        finalInteriorDensityMeanRelativeError: physical.interiorParticleSamples
          ? physical.interiorMeanSignedRelativeError ?? null : null,
        finalInteriorDensitySamples: physical.interiorParticleSamples ?? 0,
        finalNeighborsOmitted: physical.neighborsOmitted ?? 0,
        finite: samples.every(point => point.finite) && physical.finitePositions === true
          && physical.finiteVelocities === true };
    });
    return { schemaVersion: 1,
      measurementStatus: cases.every(item => item.finite) ? 'preliminary' as const : 'invalid' as const,
      physicsVerdict: 'not-assessed' as const,
      fixture: { backend: 'legacy CPU PBF 2D', seed: options.seed,
        dtSeconds: DT, steps: options.steps, settleSteps: options.settleSteps,
        constraintIterations: options.iterations,
        sampleEverySteps: SAMPLE_EVERY,
        particles: COLUMNS * ROWS, dimensions: [COLUMNS, ROWS],
        initialWaterHeightMetres: 0.5, gravityMetresPerSecondSquared: 9.81,
        smoothingRadiusMetres: HRAD * scale, vorticityCoefficient: BASE_TUNE.vortEps,
        cohesionCoefficient: BASE_TUNE.cohK, ...calibration },
      cases,
      notMeasured: ['3D or GPU PBF wave period', 'reflection coefficient or wall work',
        'certified free-surface height/volume', 'resolution convergence and approved RF-20 thresholds'],
      limits: [
        'The lattice is allowed to settle before the kick; particle velocities are then reset to a uniform horizontal kick.',
        'The initial condition is a uniform horizontal velocity, not a moving piston.',
        'The flank height is a median of highest particle centers plus half-spacing, not a signed surface.',
        'The linear seiche period is a reference for the small kick only; the 0.35 m/s case is nonlinear.',
        'The PBF kernel and dissipation remain historical; this result does not qualify RF-20 or G-SOLVER.',
      ] };
  } finally {
    Math.random = previousRandom;
    Object.assign(TUNE, previousTune);
  }
}
