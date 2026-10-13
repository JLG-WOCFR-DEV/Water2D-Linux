/** Bounded CPU study of compression-only density feedback for RF-21.
 * Run through Portly; this does not qualify the WebGPU backend. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MpmReference, type MpmReferenceConfig } from '../tests/oracles/mpmReference';

const output = process.argv[2];
if (!output) throw new Error('Expected output JSON path');

const lattice = (spacing: number) => Array.from({ length: 49 }, (_, index) => ({
  position: [1.2 + (index % 7 - 3) * spacing,
    1.2 + (Math.floor(index / 7) - 3) * 0.1],
  velocity: [0, 0], mass: 0.01, restVolume: 0.01,
}));
const base: MpmReferenceConfig = {
  dimension: 2, cells: [30, 30], origin: [0, 0], dx: 0.1,
  gravity: [0, 0], bulkModulus: 100, jBounds: [0.6, 1.5],
};
const dt = 0.001, steps = 100;
const cases = [
  { name: 'uniform-control', spacing: 0.1, relaxationRate: 1000 },
  { name: 'compressed-uncorrected', spacing: 0.085, relaxationRate: 0 },
  { name: 'compressed-corrected-100', spacing: 0.085, relaxationRate: 100 },
  { name: 'compressed-corrected-300', spacing: 0.085, relaxationRate: 300 },
  { name: 'compressed-corrected-1000', spacing: 0.085, relaxationRate: 1000 },
] as const;

const results = cases.map(spec => {
  const solver = new MpmReference({ ...base, densityCorrection: spec.relaxationRate
    ? { relaxationRate: spec.relaxationRate, compressionThreshold: 0.03 } : undefined }, lattice(spec.spacing));
  const samples: object[] = [];
  let maxMomentumResidual = 0;
  let totalCorrections = 0;
  const sample = (step: number) => {
    const ratios = solver.densityRatios();
    const state = solver.snapshot();
    samples.push({ step, centerDensityRatio: ratios[24], maxDensityRatio: Math.max(...ratios),
      minimumJ: Math.min(...state.particles.map(particle => particle.J)),
      maximumJ: Math.max(...state.particles.map(particle => particle.J)),
      momentum: state.momentum, kineticEnergy: state.kineticEnergy, mass: state.mass });
  };
  sample(0);
  for (let step = 1; step <= steps; step++) {
    const audit = solver.step(dt);
    totalCorrections += audit.densityCorrections;
    maxMomentumResidual = Math.max(maxMomentumResidual,
      ...audit.momentumResidual.map(Math.abs));
    if ([1, 5, 20, 50, 100].includes(step)) sample(step);
  }
  return { ...spec, maxMomentumResidual, totalCorrections, samples };
});

const report = { status: 'prototype-only', dimension: 2, dx: base.dx, dt,
  steps, bulkModulus: base.bulkModulus,
  compressionThreshold: 0.03, cases: results };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
