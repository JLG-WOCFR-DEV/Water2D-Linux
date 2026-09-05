import {
  ApicFlip2D,
  type ApicPhysicalState2D,
  type ApicTransferConservation2D,
  type ParticleGridTransfer2D,
} from './apicFlip2d';

export interface ApicCommonScene2D {
  particleCount: number;
  spacing: number;
  gravity: number;
  timestep: number;
  bounds: { width: number; height: number; openTop: boolean };
}

export interface ApicCommonInitialState2D {
  positions: ArrayLike<number>;
  velocities: ArrayLike<number>;
  particleCount: number;
}

export interface ApicBenchmarkConfiguration2D {
  transfer: ParticleGridTransfer2D;
  pressureIterations: number;
  particleSeparationIterations: number;
  overRelaxation: number;
  driftCompensation: number;
  flipRatio: number;
  damping: number;
}

export interface ApicBenchmarkWindow2D {
  configuration: ApicBenchmarkConfiguration2D;
  warmupSteps: number;
  measuredSteps: number;
  dt: number;
  warmupWallMs: number;
  solverWallMs: number;
  initial: ApicPhysicalState2D;
  final: ApicPhysicalState2D;
  positions: number[];
  velocities: number[];
}

export interface ApicLongRunCheckpoint2D {
  step: number;
  cumulativeWallMs: number;
  physical: ApicPhysicalState2D;
}

export interface ApicLongRunResult2D {
  configuration: ApicBenchmarkConfiguration2D;
  totalSteps: number;
  checkpointStride: number;
  dt: number;
  solverWallMs: number;
  checkpoints: ApicLongRunCheckpoint2D[];
  positions: number[];
  velocities: number[];
}

export const APIC_BENCHMARK_DEFAULTS_2D: Readonly<ApicBenchmarkConfiguration2D> = Object.freeze({
  transfer: 'apic',
  pressureIterations: 60,
  particleSeparationIterations: 2,
  overRelaxation: 1.7,
  driftCompensation: 0,
  flipRatio: 0.95,
  damping: 1,
});

const integer = (value: number, minimum: number, maximum: number, label: string): number => {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${label} must be an integer in [${minimum}, ${maximum}]`);
  }
  return value;
};

export function createApicCommonSceneSolver2D(
  state: ApicCommonInitialState2D,
  scene: ApicCommonScene2D,
  configuration: Partial<ApicBenchmarkConfiguration2D> = {},
): ApicFlip2D {
  if (state.particleCount !== scene.particleCount) {
    throw new RangeError(`common scene particle count ${state.particleCount} != ${scene.particleCount}`);
  }
  const selected = { ...APIC_BENCHMARK_DEFAULTS_2D, ...configuration };
  const halfWidth = scene.bounds.width * 0.5;
  const halfHeight = scene.bounds.height * 0.5;
  // La scène Jean place les particules à 0,6 cellule : h = espacement / 0,6.
  const cellSize = scene.spacing / 0.6;
  const solver = new ApicFlip2D({
    container: {
      minX: -halfWidth,
      maxX: halfWidth,
      minY: -halfHeight,
      openTopY: halfHeight,
      closedTop: scene.bounds.openTop === false,
      paddingCellsX: 8,
      paddingCellsTop: 18,
    },
    cellSize,
    particleRadius: scene.spacing * 0.5,
    particleCapacity: scene.particleCount,
    transfer: selected.transfer,
    flipRatio: selected.flipRatio,
    pressureIterations: selected.pressureIterations,
    particleSeparationIterations: selected.particleSeparationIterations,
    overRelaxation: selected.overRelaxation,
    driftCompensation: selected.driftCompensation,
    gravityX: 0,
    gravityY: -scene.gravity,
    damping: selected.damping,
  });
  solver.loadParticles(state);
  return solver;
}

export function runApicCommonSceneWindow2D(
  state: ApicCommonInitialState2D,
  scene: ApicCommonScene2D,
  warmupSteps: number,
  measuredSteps: number,
  configuration: Partial<ApicBenchmarkConfiguration2D> = {},
): ApicBenchmarkWindow2D {
  integer(warmupSteps, 0, 10_000, 'warmupSteps');
  integer(measuredSteps, 1, 100_000, 'measuredSteps');
  const selected = { ...APIC_BENCHMARK_DEFAULTS_2D, ...configuration };
  const solver = createApicCommonSceneSolver2D(state, scene, selected);
  const initial = solver.getPhysicalState();
  const warmupStarted = performance.now();
  solver.run(warmupSteps, scene.timestep);
  const warmupWallMs = performance.now() - warmupStarted;
  const measuredStarted = performance.now();
  solver.run(measuredSteps, scene.timestep);
  const solverWallMs = performance.now() - measuredStarted;
  const final = solver.getPhysicalState();
  const particles = solver.exportParticles();
  return {
    configuration: selected,
    warmupSteps,
    measuredSteps,
    dt: scene.timestep,
    warmupWallMs,
    solverWallMs,
    initial,
    final,
    positions: Array.from(particles.positions),
    velocities: Array.from(particles.velocities),
  };
}

export function runApicCommonSceneLongRun2D(
  state: ApicCommonInitialState2D,
  scene: ApicCommonScene2D,
  totalSteps: number,
  checkpointStride: number,
  configuration: Partial<ApicBenchmarkConfiguration2D> = {},
): ApicLongRunResult2D {
  integer(totalSteps, 1, 100_000, 'totalSteps');
  integer(checkpointStride, 1, totalSteps, 'checkpointStride');
  const selected = { ...APIC_BENCHMARK_DEFAULTS_2D, ...configuration };
  const solver = createApicCommonSceneSolver2D(state, scene, selected);
  const checkpoints: ApicLongRunCheckpoint2D[] = [{
    step: 0,
    cumulativeWallMs: 0,
    physical: solver.getPhysicalState(),
  }];
  const started = performance.now();
  let completedSteps = 0;
  while (completedSteps < totalSteps) {
    const chunk = Math.min(checkpointStride, totalSteps - completedSteps);
    solver.run(chunk, scene.timestep);
    completedSteps += chunk;
    checkpoints.push({
      step: completedSteps,
      cumulativeWallMs: performance.now() - started,
      physical: solver.getPhysicalState(),
    });
  }
  const particles = solver.exportParticles();
  return {
    configuration: selected,
    totalSteps,
    checkpointStride,
    dt: scene.timestep,
    solverWallMs: performance.now() - started,
    checkpoints,
    positions: Array.from(particles.positions),
    velocities: Array.from(particles.velocities),
  };
}

export function runApicTransferAudit2D(
  state: ApicCommonInitialState2D,
  scene: ApicCommonScene2D,
  transfer: ParticleGridTransfer2D = 'apic',
): ApicTransferConservation2D {
  // L'invariant de transfert est mesuré sans contact : réutiliser la scène de
  // repos placerait la première rangée sur le fond et mélangerait conservation
  // APIC et impulsion de paroi. Ce bloc intérieur est commun à tous les profils.
  const columns = state.particleCount % 65 === 0 ? 65 : Math.ceil(Math.sqrt(state.particleCount));
  const rows = Math.ceil(state.particleCount / columns);
  const auditPositions = new Float64Array(state.particleCount * 2);
  const auditVelocities = new Float64Array(auditPositions.length);
  for (let particle = 0; particle < state.particleCount; particle++) {
    const column = particle % columns;
    const row = Math.floor(particle / columns);
    auditPositions[particle * 2] = (column - (columns - 1) * 0.5) * scene.spacing;
    auditPositions[particle * 2 + 1] = (row - (rows - 1) * 0.5) * scene.spacing;
  }
  const solver = createApicCommonSceneSolver2D({
    positions: auditPositions,
    velocities: auditVelocities,
    particleCount: state.particleCount,
  }, scene, {
    transfer,
    pressureIterations: 1,
    particleSeparationIterations: 0,
    driftCompensation: 0,
  });
  const centre = solver.getPhysicalState().centreOfMass;
  solver.setRigidRotation(0.75, centre.x, centre.y);
  return solver.measureTransferRoundTrip();
}
