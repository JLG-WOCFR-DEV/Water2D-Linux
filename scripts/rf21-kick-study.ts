/** RF-21: bounded f64 slosh probe from a declared horizontal initial impulse. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { particleLagrangianArea2d } from '../tests/oracles/particleLagrangianArea2d';
import { sampleParticleSurface2d } from '../src/next/dev/particleSurface2d';

const [output, durationArg, depthArg, gravityArg, modeArg, maskArg] = process.argv.slice(2);
if (!output) throw new Error('Usage: rf21-kick-study.ts OUTPUT_JSON [2|5] [0.25|0.5|0.75] [4.905|9.81|19.62] [current|projected|both] [cell-mass|particle-field]');
const duration = durationArg === undefined ? 2 : Number(durationArg);
if (![2, 5].includes(duration)) throw new RangeError('Kick duration must be 2 or 5 s');
const resolution = 32, dx = 1 / resolution, dt = 0.001, mass = 1000 * dx * dx;
const depth = depthArg === undefined ? 0.5 : Number(depthArg);
const gravity = gravityArg === undefined ? 9.81 : Number(gravityArg);
const modeSelection = modeArg ?? 'both';
const surfaceMask = maskArg ?? 'cell-mass';
if (![0.25, 0.5, 0.75].includes(depth)
  || ![4.905, 9.81, 19.62].includes(gravity)
  || !['current', 'projected', 'both'].includes(modeSelection)
  || !['cell-mass', 'particle-field'].includes(surfaceMask)) {
  throw new RangeError('Unsupported slosh fixture');
}
const rows = Math.round(depth / dx);
const kick = 0.35;
const initial = Array.from({ length: resolution * rows }, (_, index) => ({
  position: [(index % resolution + 0.5) * dx, (Math.floor(index / resolution) + 0.5) * dx],
  velocity: [kick, 0], mass, restVolume: dx * dx, J: 1,
  affine: [0, 0, 0, 0],
}));
const checkpoints = new Set(Array.from({ length: duration * 10 + 1 }, (_, index) => index * 100));
const runs = [];
for (const mode of (modeSelection === 'both' ? ['current', 'projected']
  : [modeSelection]) as ('current' | 'projected')[]) {
  const solver = new MpmReference({ dimension: 2,
    cells: [resolution + 4, resolution + 4], origin: [-2 * dx, -2 * dx],
    dx, gravity: [0, -gravity], bulkModulus: 50_000, jBounds: [0.5, 1.5],
    walls: { min: [0, 0], max: [1, 1], openTop: true },
    nodalProjection: mode === 'projected' ? { relaxationFraction: 0,
      compressionThreshold: 0, fluidCellThreshold: 0.2,
      surfaceMask: surfaceMask as 'cell-mass' | 'particle-field' } : undefined,
  }, initial);
  const observations = [];
  let rejection: { step: number; message: string } | null = null;
  let maximumMomentumResidual = 0, wallImpulseX = 0, wallImpulseY = 0;
  let maximumMaskDisagreements = 0;
  let latestMask: { fluidCells: number; massFluidCells: number;
    fieldFluidCells: number; maskDisagreements: number } | null = null;
  const measure = (step: number) => {
    const state = solver.snapshot();
    const sheet = particleLagrangianArea2d(state.particles, resolution);
    const surface = sampleParticleSurface2d({ particles: state.particles,
      particleSpacing: dx, sampleSpacing: dx / 4,
      tank: { min: [0, 0], max: [1, 1] } });
    const top = state.particles.slice(-resolution);
    const meanTopY = (start: number, end: number) => top.slice(start, end)
      .reduce((sum, particle) => sum + particle.position[1], 0) / (end - start);
    const leftTopY = meanTopY(0, resolution / 4);
    const rightTopY = meanTopY(3 * resolution / 4, resolution);
    return { step, seconds: step * dt, mass: state.mass,
      centerOfMass: [0, 1].map(axis => state.particles.reduce((sum, particle) =>
        sum + particle.mass * particle.position[axis], 0) / state.mass),
      momentum: state.momentum, kineticEnergy: state.kineticEnergy,
      materialVolumeFromJ: state.particles.reduce((sum, particle) =>
        sum + particle.restVolume * particle.J, 0),
      reconstructedVolume: surface.reconstructedArea,
      sheetSignedArea: sheet.signedArea, sheetInvertedQuads: sheet.invertedQuads,
      projectionMask: latestMask,
      leftTopY, rightTopY, surfaceTilt: rightTopY - leftTopY,
      topYRange: [Math.min(...top.map(particle => particle.position[1])),
        Math.max(...top.map(particle => particle.position[1]))],
      outsideCenters: state.particles.filter(particle => particle.position[0] < 0
        || particle.position[0] > 1 || particle.position[1] < 0
        || particle.position[1] > 1).length };
  };
  observations.push(measure(0));
  for (let step = 1; step <= duration / dt; step++) {
    try {
      const audit = solver.step(dt);
      maximumMomentumResidual = Math.max(maximumMomentumResidual,
        ...audit.momentumResidual.map(Math.abs));
      maximumMaskDisagreements = Math.max(maximumMaskDisagreements,
        audit.nodalProjection?.maskDisagreements ?? 0);
      latestMask = audit.nodalProjection ? {
        fluidCells: audit.nodalProjection.fluidCells,
        massFluidCells: audit.nodalProjection.massFluidCells,
        fieldFluidCells: audit.nodalProjection.fieldFluidCells,
        maskDisagreements: audit.nodalProjection.maskDisagreements,
      } : null;
      wallImpulseX += audit.wallImpulse[0]; wallImpulseY += audit.wallImpulse[1];
      if (checkpoints.has(step)) observations.push(measure(step));
    } catch (error) {
      rejection = { step, message: error instanceof Error ? error.message : String(error) };
      break;
    }
  }
  const crossings: number[] = [];
  for (let index = 1; index < observations.length; index++) {
    const previous = observations[index - 1], next = observations[index];
    if (previous.surfaceTilt * next.surfaceTilt >= 0) continue;
    crossings.push(previous.seconds + (next.seconds - previous.seconds)
      * Math.abs(previous.surfaceTilt)
      / (Math.abs(previous.surfaceTilt) + Math.abs(next.surfaceTilt)));
  }
  const periodEstimate = crossings.length >= 3
    ? 2 * (crossings.at(-1)! - crossings[0]) / (crossings.length - 1) : null;
  runs.push({ mode, rejection, maximumMomentumResidual,
    maximumMaskDisagreements, wallImpulse: [wallImpulseX, wallImpulseY],
    periodEstimate, crossings, observations });
}
const result = { fixture: { resolution, dx, dt, depth, gravity, mass: initial.length * mass,
  bulkModulusPa: 50_000, initialHorizontalVelocity: kick, duration, surfaceMask }, runs };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ output, runs: runs.map(run => ({ mode: run.mode,
  rejection: run.rejection, periodEstimate: run.periodEstimate,
  maximumMaskDisagreements: run.maximumMaskDisagreements,
  maximumMomentumResidual: run.maximumMomentumResidual,
  last: run.observations.at(-1) })) }));
if (runs.some(run => run.rejection)) process.exitCode = 1;
