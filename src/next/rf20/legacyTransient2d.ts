/** SI-calibrated dynamic RF-20 fixtures over the unchanged legacy CPU PBF. */
import { Sim, TUNE } from '../../sim';
import { sampleParticleSurface2d } from '../dev/particleSurface2d';
import { RF20_MANIFEST } from './manifest';
import { rf20LegacyRestCalibration } from './legacyRest2d';

const DT = 1 / 120;
const BATH_COLUMNS = 32, BATH_ROWS = 16;
const DAM_COLUMNS = 8;
const TUNE_BASE = { vortEps: 4, cohK: 45 } as const;
export type Rf20TransientScene = 'dam-break' | 'droplet-impact';
export interface Rf20LegacyTransientOptions { scene: Rf20TransientScene; seed: number; steps: number }

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

export function rf20TransientInitialPositions(scene: Rf20TransientScene): readonly (readonly [number, number])[] {
  if (scene !== 'dam-break' && scene !== 'droplet-impact') throw new RangeError('Unknown RF-20 transient scene');
  const dx = RF20_MANIFEST.particleSpacingMetres.twoD[0];
  const width = scene === 'dam-break' ? DAM_COLUMNS : BATH_COLUMNS;
  const positions: [number, number][] = [];
  for (let row = 0; row < BATH_ROWS; row++) for (let column = 0; column < width; column++) {
    positions.push([(column + 0.5) * dx, (row + 0.5) * dx]);
  }
  if (scene === 'droplet-impact') {
    const { bathHeightMetres, initialBottomAboveBathMetres, radiusMetres } = RF20_MANIFEST.cases.dropletImpact;
    const centerY = bathHeightMetres + initialBottomAboveBathMetres + radiusMetres;
    for (let row = -3; row <= 2; row++) for (let column = -3; column <= 2; column++) {
      const x = 0.5 + (column + 0.5) * dx, y = centerY + (row + 0.5) * dx;
      if ((x - 0.5) ** 2 + (y - centerY) ** 2 < radiusMetres ** 2) positions.push([x, y]);
    }
  }
  return positions;
}

function checkpoint(sim: Sim, step: number, expectedCount: number,
  calibration: ReturnType<typeof rf20LegacyRestCalibration>) {
  const { metresPerWorldUnit: scale, dxMetres, particleMassKg } = calibration;
  const physical = sim.getPhysicalState();
  let centerX = 0, centerY = 0, momentumX = 0, momentumY = 0;
  let kinetic = 0, potential = 0, maximumSpeed = 0, insideCenters = 0;
  const xs: number[] = [];
  const particles = Array.from({ length: sim.N }, (_, index) => {
    const x = (sim.px[index] - sim.tank.L) * scale;
    const y = (sim.tank.floor - sim.py[index]) * scale;
    const vx = sim.vx[index] * scale, vy = -sim.vy[index] * scale;
    const speedSquared = vx * vx + vy * vy;
    xs.push(x); centerX += x; centerY += y;
    momentumX += particleMassKg * vx; momentumY += particleMassKg * vy;
    kinetic += 0.5 * particleMassKg * speedSquared;
    potential += particleMassKg * RF20_MANIFEST.referenceGravityMetresPerSecondSquared * y;
    maximumSpeed = Math.max(maximumSpeed, Math.sqrt(speedSquared));
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) insideCenters++;
    return { position: [x, y], restVolume: dxMetres * dxMetres };
  });
  xs.sort((a, b) => a - b);
  const surface = sampleParticleSurface2d({ particles, particleSpacing: dxMetres,
    sampleSpacing: dxMetres / 4, tank: { min: [0, 0], max: [1, 1] } });
  return { step, simulatedSeconds: step * DT, particles: sim.N,
    massKg: sim.N * particleMassKg,
    massResidualKg: (sim.N - expectedCount) * particleMassKg,
    nominalVolumeCubicMetres: sim.N * dxMetres ** 2 * RF20_MANIFEST.twoDExtrusionDepthMetres,
    reconstructedVolumeCandidateCubicMetres: surface.reconstructedArea * RF20_MANIFEST.twoDExtrusionDepthMetres,
    insideTankVolumeCandidateCubicMetres: surface.insideTankArea,
    outsideTankVolumeCandidateCubicMetres: surface.outsideTankArea,
    aboveRimVolumeCandidateCubicMetres: surface.aboveRimArea,
    insideTankByCenter: insideCenters, outsideTankByCenter: sim.N - insideCenters,
    frontMaximumXMetres: xs.at(-1), frontP95XMetres: xs[Math.ceil(0.95 * xs.length) - 1],
    centerOfMassMetres: [centerX / sim.N, centerY / sim.N],
    momentumKilogramMetresPerSecond: [momentumX, momentumY],
    kineticEnergyJoules: kinetic, gravitationalPotentialEnergyJoules: potential,
    maximumSpeedMetresPerSecond: maximumSpeed,
    interiorDensityMeanRelativeError: physical.interiorParticleSamples
      ? physical.interiorMeanSignedRelativeError ?? null : null,
    interiorDensitySamples: physical.interiorParticleSamples ?? 0,
    finite: physical.finitePositions === true && physical.finiteVelocities === true
      && Number.isFinite(kinetic) && Number.isFinite(potential) };
}

export function runRf20LegacyTransient2d(options: Rf20LegacyTransientOptions) {
  if ((options.scene !== 'dam-break' && options.scene !== 'droplet-impact')
    || !Number.isSafeInteger(options.seed) || options.seed < 1 || options.seed > 0xffff_ffff
    || !Number.isSafeInteger(options.steps) || options.steps < 1 || options.steps > 1200) {
    throw new RangeError('RF-20 transient fixture out of bounds');
  }
  const calibration = rf20LegacyRestCalibration();
  const initial = rf20TransientInitialPositions(options.scene);
  const previousRandom = Math.random;
  const previousTune = { grav: TUNE.grav, vortEps: TUNE.vortEps, cohK: TUNE.cohK };
  Math.random = seededRandom(options.seed);
  Object.assign(TUNE, { grav: calibration.gravityWorldUnitsPerSecondSquared, ...TUNE_BASE });
  try {
    const sim = new Sim(calibration.viewportWidthWorldUnits, calibration.viewportHeightWorldUnits);
    sim.maxN = initial.length;
    sim.spawn(1);
    if (sim.N !== initial.length) throw new Error('Legacy particle capacity below transient fixture');
    sim.hole.w = 0; sim.tap.on = false;
    initial.forEach(([x, y], index) => {
      sim.px[index] = sim.tank.L + x / calibration.metresPerWorldUnit;
      sim.py[index] = sim.tank.floor - y / calibration.metresPerWorldUnit;
      sim.vx[index] = 0; sim.vy[index] = 0;
    });
    const requestedSamples = options.scene === 'dam-break'
      ? [0, 30, 60, 120, 240, 1200] : [0, 20, 30, 60, 120, 1200];
    const sampleSteps = new Set([...requestedSamples.filter(step => step <= options.steps), options.steps]);
    const checkpoints = [checkpoint(sim, 0, initial.length, calibration)];
    for (let step = 1; step <= options.steps; step++) {
      sim.step(DT);
      if (sampleSteps.has(step)) checkpoints.push(checkpoint(sim, step, initial.length, calibration));
    }
    const valid = checkpoints.every(item => item.finite && item.massResidualKg === 0);
    return { schemaVersion: 1,
      measurementStatus: valid ? 'preliminary' as const : 'invalid' as const,
      physicsVerdict: 'not-assessed' as const,
      fixture: { manifestVersion: RF20_MANIFEST.schemaVersion,
        manifestStatus: RF20_MANIFEST.protocolStatus, backend: 'legacy CPU PBF 2D',
        scene: options.scene, seed: options.seed, dtSeconds: DT, steps: options.steps,
        initialParticles: initial.length,
        initialNominalVolumeCubicMetres: initial.length * calibration.dxMetres ** 2,
        analyticDropletVolumeCubicMetres: options.scene === 'droplet-impact'
          ? Math.PI * RF20_MANIFEST.cases.dropletImpact.radiusMetres ** 2
            * RF20_MANIFEST.twoDExtrusionDepthMetres : null,
        gravityMetresPerSecondSquared: RF20_MANIFEST.referenceGravityMetresPerSecondSquared,
        vorticityCoefficient: TUNE_BASE.vortEps, cohesionCoefficient: TUNE_BASE.cohK,
        ...calibration },
      checkpoints,
      notMeasured: ['certified free-surface volume and front convergence',
        'wall impulse, pressure work and viscous dissipation',
        '3D version, resolution convergence and GPU cost',
        'approved RF-20 thresholds'],
      limits: [
        'Dam break is initialized as a column at t=0; the removed divider has no impulse in this fixture.',
        'Droplet circles are discretized by full-mass carriers; their initial nominal volume differs from the analytic disk.',
        'The surface candidate is sampled from these particles but lacks a certified volume error.',
        'Neither dynamic fixture qualifies RF-20 or G-SOLVER.',
      ] };
  } finally {
    Math.random = previousRandom;
    Object.assign(TUNE, previousTune);
  }
}
