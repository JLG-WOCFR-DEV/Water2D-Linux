/** RF-21: independent f64 transfer comparison for the measured SI GPU rest case. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { particleLagrangianArea2d } from '../tests/oracles/particleLagrangianArea2d';
import { sampleParticleSurface2d } from '../src/next/dev/particleSurface2d';

const [gpuPath, output, secondsArg, projectionArg, maskArg] = process.argv.slice(2);
if (!gpuPath || !output) throw new Error('Usage: rf21-rest-oracle-compare.ts GPU_JSON OUTPUT_JSON [2|5|60] [project] [cell-mass|particle-field]');
const seconds = secondsArg === undefined ? 2 : Number(secondsArg);
if (![2, 5, 60].includes(seconds)) throw new RangeError('Oracle comparison duration must be 2, 5 or 60 s');
if (projectionArg !== undefined && projectionArg !== 'project') throw new RangeError('Unknown pressure prototype');
const surfaceMask = maskArg ?? 'cell-mass';
if (!['cell-mass', 'particle-field'].includes(surfaceMask)
  || (projectionArg !== 'project' && maskArg !== undefined)) {
  throw new RangeError('Unsupported pressure surface mask');
}
const gpu = JSON.parse(await readFile(gpuPath, 'utf8')) as {
  fixture: { dx: number; dt: number; bulkModulusPa: number; resolution?: number;
    particles: number; grid: [number, number];
    nodeOccupancyMax: number; targetSeconds: number };
  first: { rejection: unknown; observations: { step: number; seconds: number;
    mass: number; materialVolumeFromJ: number; reconstructedVolume: number;
    centerOfMassY: number; sheetSignedArea: number; sheetInvertedQuads: number }[] };
};
const { dx, dt, bulkModulusPa } = gpu.fixture;
const resolution = gpu.fixture.resolution ?? (gpu.fixture.particles === 512
  && gpu.fixture.grid[0] === 37 && gpu.fixture.grid[1] === 37 ? 32 : NaN);
if (resolution !== 32 || dx !== 1 / 32 || dt !== 0.001 || bulkModulusPa !== 50_000
  || gpu.fixture.targetSeconds !== 60 || gpu.first.rejection
  || !gpu.first.observations.some(observation => observation.step === seconds / dt)) {
  throw new RangeError('Expected the admitted 1/32, 50 kPa, 60 s GPU rest fixture');
}

const particles = Array.from({ length: resolution * resolution / 2 }, (_, index) => ({
  position: [(index % resolution + 0.5) * dx, (Math.floor(index / resolution) + 0.5) * dx],
  velocity: [0, 0], mass: 1000 * dx * dx, restVolume: dx * dx, J: 1,
  affine: [0, 0, 0, 0],
}));
const oracle = new MpmReference({ dimension: 2, cells: [resolution + 4, resolution + 4],
  origin: [-2 * dx, -2 * dx], dx, gravity: [0, -9.81], bulkModulus: bulkModulusPa,
  jBounds: [0.5, 1.5], walls: { min: [0, 0], max: [1, 1], openTop: true },
  nodalProjection: projectionArg === 'project' ? { relaxationFraction: 0,
    compressionThreshold: 0, fluidCellThreshold: 0.2,
    surfaceMask: surfaceMask as 'cell-mass' | 'particle-field' } : undefined }, particles);
const gpuAt = new Map(gpu.first.observations.map(observation => [observation.step, observation]));
const checkpoints = [0, 250, 500, 1000, 2000, 5000, 60000].filter(step => step <= seconds / dt);
let maximumMomentumResidual = 0, totalGravityImpulseY = 0, totalWallImpulseY = 0;
const measure = (step: number) => {
  const state = oracle.snapshot();
  const sheet = particleLagrangianArea2d(state.particles, resolution);
  const surface = sampleParticleSurface2d({ particles: state.particles,
    particleSpacing: dx, sampleSpacing: dx / 4, tank: { min: [0, 0], max: [1, 1] } });
  const source = gpuAt.get(step);
  if (!source) throw new Error(`Missing GPU checkpoint ${step}`);
  const oracleMetrics = { mass: state.mass,
    materialVolumeFromJ: state.particles.reduce((sum, particle) =>
      sum + particle.restVolume * particle.J, 0),
    reconstructedVolume: surface.reconstructedArea,
    centerOfMassY: state.particles.reduce((sum, particle) =>
      sum + particle.mass * particle.position[1], 0) / state.mass,
    sheetSignedArea: sheet.signedArea, sheetInvertedQuads: sheet.invertedQuads,
    jMin: Math.min(...state.particles.map(particle => particle.J)),
    jMax: Math.max(...state.particles.map(particle => particle.J)),
    momentumY: state.momentum[1], kineticEnergy: state.kineticEnergy };
  return { step, seconds: step * dt, oracle: oracleMetrics,
    gpu: { mass: source.mass, materialVolumeFromJ: source.materialVolumeFromJ,
      reconstructedVolume: source.reconstructedVolume,
      centerOfMassY: source.centerOfMassY, sheetSignedArea: source.sheetSignedArea,
      sheetInvertedQuads: source.sheetInvertedQuads },
    delta: { materialVolumeFromJ: oracleMetrics.materialVolumeFromJ - source.materialVolumeFromJ,
      reconstructedVolume: oracleMetrics.reconstructedVolume - source.reconstructedVolume,
      centerOfMassY: oracleMetrics.centerOfMassY - source.centerOfMassY,
      sheetSignedArea: oracleMetrics.sheetSignedArea - source.sheetSignedArea,
      sheetInvertedQuads: oracleMetrics.sheetInvertedQuads - source.sheetInvertedQuads } };
};
const observations = [measure(0)];
let rejection: { step: number; message: string } | null = null;
for (let step = 1; step <= seconds / dt; step++) {
  try {
    const audit = oracle.step(dt);
    maximumMomentumResidual = Math.max(maximumMomentumResidual,
      ...audit.momentumResidual.map(Math.abs));
    totalGravityImpulseY += audit.gravityImpulse[1];
    totalWallImpulseY += audit.wallImpulse[1];
    if (checkpoints.includes(step)) observations.push(measure(step));
  } catch (error) {
    rejection = { step, message: error instanceof Error ? error.message : String(error) };
    break;
  }
}
const result = { fixture: gpu.fixture, pressurePrototype: projectionArg ?? 'none',
  surfaceMask, rejection, observations,
  maximumMomentumResidual, totalGravityImpulseY, totalWallImpulseY };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ output, rejection,
  comparisonAt2s: observations.find(observation => observation.step === 2000)?.delta,
  comparisonAt5s: observations.find(observation => observation.step === 5000)?.delta,
  comparisonAt60s: observations.find(observation => observation.step === 60000)?.delta,
  maximumMomentumResidual }));
if (rejection) process.exitCode = 1;
