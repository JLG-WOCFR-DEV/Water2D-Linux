/** Bounded f64 3D material/surface study, never the production MPM backend. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { particleLagrangianVolume3d } from '../tests/oracles/particleLagrangianVolume3d';
import { particleDeformationVolume3d } from '../tests/oracles/particleDeformationVolume3d';

const output = process.argv[2], steps = Number(process.argv[3] ?? 500);
const voxelSize = Number(process.argv[4] ?? 0.01);
if (!output || !Number.isSafeInteger(steps) || steps < 100 || steps > 1000
  || !Number.isFinite(voxelSize) || voxelSize < 0.005 || voxelSize > 0.02) {
  throw new RangeError('Expected output path, 100–1000 steps and voxel 0.005–0.02 m');
}
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const particles = Array.from({ length: 125 }, (_, index) => {
  const x = 1.6 + (index % 5 - 2) * 0.1;
  const y = 1.6 + (Math.floor(index / 5) % 5 - 2) * 0.1;
  const z = 1.6 + (Math.floor(index / 25) - 2) * 0.1;
  return { position: [x, y, z], velocity: [-2 * (x - 1.6), y - 1.6, z - 1.6],
    mass: 0.001, restVolume: 0.001 };
});
const solver = new MpmReference({ dimension: 3, cells: [32, 32, 32], origin: [0, 0, 0],
  dx: 0.1, gravity: [0, 0, 0], bulkModulus: 100, jBounds: [0.6, 1.5] }, particles);
const dt = 0.001;
const firstMaterial = particleLagrangianVolume3d(solver.snapshot().particles, [5, 5, 5]).signedVolume;
const samples: object[] = [];
let lastFrameDeformedVolume = 0, lastFrameIsotropicVolume = 0;
let frameChangeCount = 0, deformedFrameChangeSquares = 0, isotropicFrameChangeSquares = 0;
let maximumDeformedFrameChange = 0, maximumIsotropicFrameChange = 0;
const sample = (step: number) => {
  const state = solver.snapshot();
  const material = particleLagrangianVolume3d(state.particles, [5, 5, 5]);
  const deformed = particleDeformationVolume3d(state.particles, voxelSize);
  const isotropic = particleDeformationVolume3d(state.particles.map(particle => {
    const scale = Math.cbrt(particle.J);
    return { ...particle, deformation: identity.map(value => value * scale) };
  }), voxelSize);
  if (step === 0) {
    lastFrameDeformedVolume = deformed.volume;
    lastFrameIsotropicVolume = isotropic.volume;
  } else if (step % 16 === 0) {
    const deformedChange = deformed.volume / lastFrameDeformedVolume - 1;
    const isotropicChange = isotropic.volume / lastFrameIsotropicVolume - 1;
    deformedFrameChangeSquares += deformedChange ** 2;
    isotropicFrameChangeSquares += isotropicChange ** 2;
    maximumDeformedFrameChange = Math.max(maximumDeformedFrameChange, Math.abs(deformedChange));
    maximumIsotropicFrameChange = Math.max(maximumIsotropicFrameChange, Math.abs(isotropicChange));
    lastFrameDeformedVolume = deformed.volume;
    lastFrameIsotropicVolume = isotropic.volume;
    frameChangeCount++;
  }
  samples.push({ step, materialVolume: material.signedVolume,
    materialVolumeRatio: material.signedVolume / firstMaterial,
    invertedTetrahedra: material.invertedTetrahedra,
    minimumSignedTetrahedronVolume: material.minimumSignedTetrahedronVolume,
    isotropicFootprintVolume: isotropic.volume,
    deformedFootprintVolume: deformed.volume,
    deformedFootprintTargetVolume: deformed.targetDeformationVolume,
    deformedGridCells: deformed.gridCells,
    nominalJVolume: deformed.targetJVolume,
    maximumDeformationJMismatch: deformed.maximumDeformationJMismatch,
    averageJ: state.particles.reduce((total, particle) => total + particle.J, 0)
      / state.particles.length,
    minimumJ: Math.min(...state.particles.map(particle => particle.J)),
    maximumJ: Math.max(...state.particles.map(particle => particle.J)),
    mass: state.mass, momentum: state.momentum, kineticEnergy: state.kineticEnergy });
};
sample(0);
let maximumMomentumResidual = 0, maximumDeformationJRelativeError = 0;
let failure: { step: number; message: string } | null = null;
for (let step = 1; step <= steps; step++) {
  try {
    const audit = solver.step(dt);
    maximumMomentumResidual = Math.max(maximumMomentumResidual,
      ...audit.momentumResidual.map(Math.abs));
    maximumDeformationJRelativeError = Math.max(maximumDeformationJRelativeError,
      audit.maximumDeformationJRelativeError);
    if (step % 16 === 0 || [1, 10, 50, 100, 250, 500, 750, steps].includes(step)) sample(step);
  } catch (error) {
    failure = { step, message: error instanceof Error ? error.message : String(error) };
    if ((step - 1) % 16 !== 0 && ![1, 10, 50, 100, 250, 500, 750, steps].includes(step - 1)) {
      sample(step - 1);
    }
    break;
  }
}
const report = { status: 'prototype-only', scenario: '5x5x5 divergence-free affine seed',
  dt, voxelSize, requestedSteps: steps, failure, maximumMomentumResidual,
  maximumDeformationJRelativeError, frameChangeCount,
  deformedFrameChangeRms: Math.sqrt(deformedFrameChangeSquares / Math.max(1, frameChangeCount)),
  isotropicFrameChangeRms: Math.sqrt(isotropicFrameChangeSquares / Math.max(1, frameChangeCount)),
  maximumDeformedFrameChange, maximumIsotropicFrameChange, samples };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
