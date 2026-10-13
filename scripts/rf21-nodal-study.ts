/** Bounded f64 nodal projection study; not a GPU/production run. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MpmReference, type MpmReferenceConfig } from '../tests/oracles/mpmReference';
import { particleAreaProxy2d } from '../tests/oracles/particleAreaProxy2d';
import { particleLagrangianArea2d } from '../tests/oracles/particleLagrangianArea2d';
import { particleAnisotropicArea2d } from '../tests/oracles/particleAnisotropicArea2d';
import { particlePcaArea2d } from '../tests/oracles/particlePcaArea2d';
import { particleDeformationArea2d } from '../tests/oracles/particleDeformationArea2d';

const output = process.argv[2];
if (!output) throw new Error('Expected output JSON path');
const steps = Number(process.argv[3] ?? 100);
if (!Number.isSafeInteger(steps) || steps < 100 || steps > 10_000) {
  throw new RangeError('Expected 100–10000 study steps');
}
const mode = process.argv[4] ?? 'inconsistent';
if (!['inconsistent', 'affine', 'dynamic', 'reconciled', 'incompressible'].includes(mode)) throw new RangeError('Unknown compression mode');
const lattice = (spacing: number, initialJ: number, convergenceRate: number) =>
  Array.from({ length: 49 }, (_, index) => {
    const x = 1.2 + (index % 7 - 3) * spacing;
    return { position: [x, 1.2 + (Math.floor(index / 7) - 3) * 0.1],
      velocity: [-convergenceRate * (x - 1.2), 0],
      mass: 0.01, restVolume: 0.01, J: initialJ };
  });
const base: MpmReferenceConfig = {
  dimension: 2, cells: [30, 30], origin: [0, 0], dx: 0.1,
  gravity: [0, 0], bulkModulus: 0, jBounds: [0.6, 1.5],
};
const projection = { relaxationFraction: 0.1,
  compressionThreshold: 0.03, fluidCellThreshold: 0.45 };
const dt = 0.001;
interface CaseSpec { name: string; spacing: number; initialJ: number; modulus: number;
  projected: boolean; fluidThreshold: number; convergenceRate?: number;
  reconcileRate?: number; relaxationFraction?: number }
const cases: CaseSpec[] = mode === 'incompressible' ? [
  { name: 'regular-static', spacing: 0.1, initialJ: 1, modulus: 0,
    projected: false, fluidThreshold: 0.45 },
  { name: 'dynamic-eos-100', spacing: 0.1, initialJ: 1, modulus: 100,
    projected: false, fluidThreshold: 0.45, convergenceRate: 2 },
  ...[0, 10, 50, 100].map(modulus => ({ name: `dynamic-zero-divergence-eos-${modulus}`,
    spacing: 0.1, initialJ: 1, modulus, projected: true,
    fluidThreshold: 0.45, convergenceRate: 2, relaxationFraction: 0 })),
  ...[0.05, 0.2, 0.6].map(fluidThreshold => ({
    name: `dynamic-zero-divergence-mask-${fluidThreshold}`,
    spacing: 0.1, initialJ: 1, modulus: 100, projected: true,
    fluidThreshold, convergenceRate: 2, relaxationFraction: 0 })),
  { name: 'dynamic-positive-target-eos-100', spacing: 0.1, initialJ: 1, modulus: 100,
    projected: true, fluidThreshold: 0.45, convergenceRate: 2 },
] : mode === 'reconciled' ? [
  { name: 'dynamic-eos-100', spacing: 0.1, initialJ: 1, modulus: 100,
    projected: false, fluidThreshold: 0.45, convergenceRate: 2 },
  { name: 'dynamic-nodal-eos-100', spacing: 0.1, initialJ: 1, modulus: 100,
    projected: true, fluidThreshold: 0.45, convergenceRate: 2 },
  ...[20, 100, 500].map(reconcileRate => ({ name: `dynamic-nodal-eos-100-reconcile-${reconcileRate}`,
    spacing: 0.1, initialJ: 1, modulus: 100, projected: true,
    fluidThreshold: 0.45, convergenceRate: 2, reconcileRate })),
  { name: 'dynamic-nodal-eos-50-reconcile-100', spacing: 0.1, initialJ: 1,
    modulus: 50, projected: true, fluidThreshold: 0.45, convergenceRate: 2, reconcileRate: 100 },
  { name: 'dynamic-nodal-eos-0-reconcile-100', spacing: 0.1, initialJ: 1,
    modulus: 0, projected: true, fluidThreshold: 0.45, convergenceRate: 2, reconcileRate: 100 },
] : mode === 'dynamic' ? [
  { name: 'regular-projected', spacing: 0.1, initialJ: 1, modulus: 0,
    projected: true, fluidThreshold: 0.45 },
  ...[0, 10, 50, 100].flatMap(modulus => [
    { name: `dynamic-eos-${modulus}`, spacing: 0.1, initialJ: 1, modulus,
      projected: false, fluidThreshold: 0.45, convergenceRate: 2 },
    { name: `dynamic-nodal-eos-${modulus}`, spacing: 0.1, initialJ: 1, modulus,
      projected: true, fluidThreshold: 0.45, convergenceRate: 2 },
  ]),
] : mode === 'affine' ? [
  { name: 'regular-projected', spacing: 0.1, initialJ: 1, modulus: 0, projected: true, fluidThreshold: 0.45 },
  ...[0, 10, 50, 100].map(modulus => ({ name: `affine-eos-${modulus}`,
    spacing: 0.085, initialJ: 0.85, modulus, projected: false, fluidThreshold: 0.45 })),
  ...[0, 10, 50, 100].map(modulus => ({ name: `affine-nodal-eos-${modulus}`,
    spacing: 0.085, initialJ: 0.85, modulus, projected: true, fluidThreshold: 0.45 })),
] : [
  { name: 'regular-projected', spacing: 0.1, initialJ: 1, modulus: 0, projected: true, fluidThreshold: 0.45 },
  { name: 'compressed-uncorrected', spacing: 0.085, initialJ: 1, modulus: 0, projected: false, fluidThreshold: 0.45 },
  { name: 'compressed-eos-only', spacing: 0.085, initialJ: 1, modulus: 100, projected: false, fluidThreshold: 0.45 },
  { name: 'compressed-nodal-low-mask', spacing: 0.085, initialJ: 1, modulus: 0, projected: true, fluidThreshold: 0.2 },
  { name: 'compressed-nodal-only', spacing: 0.085, initialJ: 1, modulus: 0, projected: true, fluidThreshold: 0.45 },
  { name: 'compressed-nodal-high-mask', spacing: 0.085, initialJ: 1, modulus: 0, projected: true, fluidThreshold: 0.6 },
  { name: 'compressed-nodal-with-eos-10', spacing: 0.085, initialJ: 1, modulus: 10, projected: true, fluidThreshold: 0.45 },
  { name: 'compressed-nodal-with-eos-50', spacing: 0.085, initialJ: 1, modulus: 50, projected: true, fluidThreshold: 0.45 },
  { name: 'compressed-nodal-with-eos-100', spacing: 0.085, initialJ: 1, modulus: 100, projected: true, fluidThreshold: 0.45 },
];

const results = cases.map(spec => {
  const solverConfig = { ...base, bulkModulus: spec.modulus,
    nodalProjection: spec.projected ? { ...projection,
      relaxationFraction: spec.relaxationFraction ?? projection.relaxationFraction,
      fluidCellThreshold: spec.fluidThreshold } : undefined };
  let solver = new MpmReference(solverConfig,
    lattice(spec.spacing, spec.initialJ, spec.convergenceRate ?? 0));
  const initialMaterialArea = particleLagrangianArea2d(solver.snapshot().particles, 7).signedArea;
  const initialRatios = solver.densityRatios();
  const samples: object[] = [];
  let maximumMomentumResidual = 0, maximumProjectionDivergenceError = 0;
  let maximumPressureImpulse = 0, totalCompressedCells = 0;
  let maximumExcludedCellMassFraction = 0, maximumCellMassError = 0;
  let maximumProjectionKineticGain = 0, netProjectionKineticChange = 0;
  let maximumReconciliationJChange = 0, netReconciliationElasticChange = 0;
  let maximumDeformationJRelativeError = 0;
  const sample = (step: number) => {
    const state = solver.snapshot(), ratios = solver.densityRatios();
    const area = particleAreaProxy2d(state.particles, 0.005);
    const material = particleLagrangianArea2d(state.particles, 7);
    const anisotropic = particleAnisotropicArea2d(state.particles, 7, [0.1, 0.1], 0.005);
    const pca2 = particlePcaArea2d(state.particles, 0.1, 0.005);
    const pca3 = particlePcaArea2d(state.particles, 0.1, 0.005,
      { supportFactor: 3 });
    const deformation = particleDeformationArea2d(state.particles, 0.005);
    const consistency = state.particles.map((particle, index) =>
      particle.J * ratios[index] / (spec.initialJ * initialRatios[index]));
    const deformationDeterminants = state.particles.map(particle =>
      particle.deformation[0] * particle.deformation[3]
        - particle.deformation[1] * particle.deformation[2]);
    samples.push({ step, centerDensityRatio: ratios[24],
      centerJTimesDensityRatio: state.particles[24].J * ratios[24],
      maximumMaterialDensityMismatch: Math.max(...consistency.map(value => Math.abs(value - 1))),
      maximumDensityRatio: Math.max(...ratios),
      nominalArea: area.nominalArea, discUnionArea: area.area,
      anisotropicEllipseArea: anisotropic.area,
      ellipseTargetMaterialArea: anisotropic.targetMaterialArea,
      pcaEllipseAreaR2: pca2.area,
      pcaEllipseAreaR3: pca3.area,
      pcaFallbackR2: pca2.fallbackParticles,
      pcaFallbackR3: pca3.fallbackParticles,
      pcaCappedR2: pca2.cappedParticles,
      pcaCappedR3: pca3.cappedParticles,
      deformationEllipseArea: deformation.area,
      deformationTargetArea: deformation.targetDeformationArea,
      materialArea: material.signedArea,
      materialAreaRatio: material.signedArea / initialMaterialArea,
      materialInvertedQuads: material.invertedQuads,
      minimumMaterialQuadArea: material.minimumQuadArea,
      maximumMaterialQuadArea: material.maximumQuadArea,
      maximumMaterialShapeDistortion: material.maximumShapeDistortion,
      minimumAdjacentParticleDistance: material.minimumAdjacentDistance,
      maximumAdjacentParticleDistance: material.maximumAdjacentDistance,
      averageJ: state.particles.reduce((sum, particle) => sum + particle.J, 0) / state.particles.length,
      averageDeformationDeterminant: deformationDeterminants.reduce((sum, value) => sum + value, 0)
        / deformationDeterminants.length,
      maximumDeformationJMismatch: Math.max(...state.particles.map((particle, index) =>
        Math.abs(deformationDeterminants[index] / particle.J - 1))),
      centerDeformation: state.particles[24].deformation,
      minimumJ: Math.min(...state.particles.map(particle => particle.J)),
      maximumJ: Math.max(...state.particles.map(particle => particle.J)),
      kineticEnergy: state.kineticEnergy,
      elasticEnergy: 0.5 * spec.modulus * state.particles.reduce((sum, particle) =>
        sum + particle.restVolume * (particle.J - 1) ** 2, 0),
      mass: state.mass, momentum: state.momentum });
  };
  sample(0);
  let failure: { step: number; message: string; particle?: object } | null = null;
  for (let step = 1; step <= steps; step++) {
    try {
      const audit = solver.step(dt);
      maximumMomentumResidual = Math.max(maximumMomentumResidual,
        ...audit.momentumResidual.map(Math.abs));
      maximumDeformationJRelativeError = Math.max(maximumDeformationJRelativeError,
        audit.maximumDeformationJRelativeError);
      if (audit.nodalProjection) {
        totalCompressedCells += audit.nodalProjection.compressedCells;
        maximumProjectionDivergenceError = Math.max(maximumProjectionDivergenceError,
          audit.nodalProjection.maxDivergenceError);
        maximumPressureImpulse = Math.max(maximumPressureImpulse,
          ...audit.nodalProjection.momentumImpulse.map(Math.abs));
        maximumExcludedCellMassFraction = Math.max(maximumExcludedCellMassFraction,
          audit.nodalProjection.excludedCellMass / audit.nodalProjection.particleMass);
        maximumCellMassError = Math.max(maximumCellMassError,
          Math.abs(audit.nodalProjection.cellMass - audit.nodalProjection.particleMass));
        const kineticChange = audit.nodalProjection.gridKineticAfter
          - audit.nodalProjection.gridKineticBefore;
        netProjectionKineticChange += kineticChange;
        maximumProjectionKineticGain = Math.max(maximumProjectionKineticGain, kineticChange);
      }
      if (spec.reconcileRate) {
        const current = solver.snapshot(), ratios = solver.densityRatios();
        const relaxation = 1 - Math.exp(-spec.reconcileRate * dt);
        const particles = current.particles.map((particle, index) => {
          const targetJ = spec.initialJ * initialRatios[index] / ratios[index];
          if (!Number.isFinite(targetJ) || targetJ < base.jBounds[0]
            || targetJ > base.jBounds[1]) {
            throw new RangeError(`Reconciliation target for particle ${index} outside J bounds`);
          }
          const J = particle.J + relaxation * (targetJ - particle.J);
          maximumReconciliationJChange = Math.max(maximumReconciliationJChange,
            Math.abs(J - particle.J));
          netReconciliationElasticChange += 0.5 * spec.modulus * particle.restVolume
            * ((J - 1) ** 2 - (particle.J - 1) ** 2);
          // This rejected research mode resets deformation alongside its direct J edit;
          // it does not pretend that the material state stayed physically continuous.
          return { ...particle, J, deformation: undefined };
        });
        solver = new MpmReference(solverConfig, particles);
      }
      if ([1, 5, 20, 50, 100, 200, 500, steps].includes(step)) sample(step);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failure = { step, message };
      const match = /particle (\d+)/.exec(message);
      if (match) {
        const index = Number(match[1]), state = solver.snapshot().particles[index];
        const ratio = solver.densityRatios()[index];
        failure.particle = { index, position: state.position, velocity: state.velocity,
          J: state.J, ratio, initialRatio: initialRatios[index],
          targetJFromInitialDensity: spec.initialJ * initialRatios[index] / ratio };
      }
      if (![1, 5, 20, 50, 100, 200, 500, steps].includes(step - 1)) sample(step - 1);
      break;
    }
  }
  return { ...spec, failure, maximumMomentumResidual,
    maximumProjectionDivergenceError, maximumPressureImpulse,
    maximumExcludedCellMassFraction, maximumCellMassError,
    maximumProjectionKineticGain, netProjectionKineticChange,
    maximumReconciliationJChange, netReconciliationElasticChange,
    maximumDeformationJRelativeError,
    totalCompressedCells, samples };
});

const report = { status: 'prototype-only', mode, dx: base.dx, dt, steps,
  projection, cases: results };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
