/** Bounded f64 RF-21/31 diagnostic. The pressure mask remains unchanged. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { sampleParticleSurface2d } from '../src/next/dev/particleSurface2d';
import { MpmReference, type MpmReferenceConfig } from '../tests/oracles/mpmReference';

const output = process.argv[2];
if (!output) throw new Error('Expected output JSON path');
const dx = 0.1, dt = 0.001, steps = 1000;
const config: MpmReferenceConfig = { dimension: 2, cells: [30, 30], origin: [0, 0], dx,
  gravity: [0, 0], bulkModulus: 100, jBounds: [0.6, 1.5] };
const cases = [
  { name: 'regular-static', spacing: 0.1, J: 1, convergence: 0, projected: false },
  { name: 'affine-static', spacing: 0.085, J: 0.85, convergence: 0, projected: false },
  { name: 'dynamic-eos', spacing: 0.1, J: 1, convergence: 2, projected: false },
  { name: 'dynamic-nodal-eos', spacing: 0.1, J: 1, convergence: 2, projected: true },
];
const snapshots = [0, 50, 100, 200, 281, 500, 1000];

function compareMasks(particles: readonly { position: readonly number[]; mass: number;
  restVolume: number }[], surface: ReturnType<typeof sampleParticleSurface2d>) {
  const cells = 30, mass = new Float64Array(cells * cells);
  const restDensity = particles[0].mass / particles[0].restVolume;
  const totalMass = particles.reduce((sum, particle) => sum + particle.mass, 0);
  for (const particle of particles) {
    const gx = particle.position[0] / dx - 0.5;
    const gy = particle.position[1] / dx - 0.5;
    const x = Math.floor(gx), y = Math.floor(gy), fx = gx - x, fy = gy - y;
    if (x < 0 || y < 0 || x + 1 >= cells || y + 1 >= cells) {
      throw new RangeError('Particle outside pressure-mask comparison grid');
    }
    mass[y * cells + x] += particle.mass * (1 - fx) * (1 - fy);
    mass[y * cells + x + 1] += particle.mass * fx * (1 - fy);
    mass[(y + 1) * cells + x] += particle.mass * (1 - fx) * fy;
    mass[(y + 1) * cells + x + 1] += particle.mass * fx * fy;
  }
  const [width, height] = surface.dimensions;
  const inside = (x: number, y: number) => {
    const ix = Math.floor((x - surface.origin[0]) / surface.sampleSpacing);
    const iy = Math.floor((y - surface.origin[1]) / surface.sampleSpacing);
    return ix >= 0 && ix < width && iy >= 0 && iy < height
      && surface.field[iy * width + ix] < 0;
  };
  let massMaskCells = 0, surfaceMaskCells = 0, disagreedCells = 0;
  let massOutsideMassMask = 0, massOutsideSurfaceMask = 0;
  let surfaceFractionArea = 0, massEquivalentArea = 0;
  let clippedMassEquivalentArea = 0, overfilledArea = 0;
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    const index = y * cells + x;
    let covered = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      if (inside((x + (sx + 0.5) / 4) * dx, (y + (sy + 0.5) / 4) * dx)) covered++;
    }
    const fraction = covered / 16;
    const byMass = mass[index] / dx ** 2 >= 0.45;
    const bySurface = fraction >= 0.5;
    const cellEquivalentArea = mass[index] / restDensity;
    massEquivalentArea += cellEquivalentArea;
    clippedMassEquivalentArea += Math.min(cellEquivalentArea, dx ** 2);
    overfilledArea += Math.max(0, cellEquivalentArea - dx ** 2);
    surfaceFractionArea += fraction * dx ** 2;
    if (byMass) massMaskCells++; else massOutsideMassMask += mass[index];
    if (bySurface) surfaceMaskCells++; else massOutsideSurfaceMask += mass[index];
    if (byMass !== bySurface) disagreedCells++;
  }
  const nominalArea = particles.reduce((sum, particle) => sum + particle.restVolume, 0);
  if (Math.abs(massEquivalentArea - nominalArea) > 1e-10
    || Math.abs(clippedMassEquivalentArea + overfilledArea - massEquivalentArea) > 1e-10) {
    throw new RangeError('Particle-to-cell area balance failed');
  }
  return { massMaskCells, surfaceMaskCells, disagreedCells,
    surfaceFractionArea, massEquivalentArea, clippedMassEquivalentArea, overfilledArea,
    massOutsideMassMaskFraction: massOutsideMassMask / totalMass,
    massOutsideSurfaceMaskFraction: massOutsideSurfaceMask / totalMass };
}

const results = cases.map(spec => {
  const initial = Array.from({ length: 49 }, (_, index) => {
    const x = 1.2 + (index % 7 - 3) * spec.spacing;
    return { position: [x, 1.2 + (Math.floor(index / 7) - 3) * 0.1],
      velocity: [-spec.convergence * (x - 1.2), 0],
      mass: 0.01, restVolume: 0.01, J: spec.J };
  });
  const solver = new MpmReference({ ...config,
    nodalProjection: spec.projected ? { relaxationFraction: 0.1,
      compressionThreshold: 0.03, fluidCellThreshold: 0.45 } : undefined }, initial);
  const samples: object[] = [];
  const sample = (step: number) => {
    const state = solver.snapshot();
    const surface = sampleParticleSurface2d({ particles: state.particles,
      particleSpacing: dx, sampleSpacing: 0.005 });
    samples.push({ step, nominalArea: surface.nominalArea,
      reconstructedArea: surface.reconstructedArea,
      discUnionArea: surface.discUnionArea,
      interfaceEdges: surface.interfaceEdges,
      centerDensityRatio: solver.densityRatios()[24],
      maximumJ: Math.max(...state.particles.map(particle => particle.J)),
      ...compareMasks(state.particles, surface) });
  };
  sample(0);
  let failure: { step: number; message: string } | null = null;
  for (let step = 1; step <= steps; step++) {
    try {
      solver.step(dt);
      if (snapshots.includes(step)) sample(step);
    } catch (error) {
      failure = { step, message: error instanceof Error ? error.message : String(error) };
      if (!snapshots.includes(step - 1)) sample(step - 1);
      break;
    }
  }
  return { ...spec, failure, samples };
});
const report = { status: 'diagnostic-only', dx, dt, steps, surfaceSampleSpacing: 0.005,
  surfaceSupportRadius: 2 * dx, surfaceParticleRadius: Math.sqrt(0.01 / Math.PI),
  cases: results };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
