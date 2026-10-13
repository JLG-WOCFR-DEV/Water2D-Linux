/** Bounded CPU f64 RF-31 same-state comparison. None of these fields is yet a
 * product SDF, and CPU timings cannot qualify a GPU budget. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { sampleRf31Fields, summarizeRf31Field } from '../src/next/dev/rf31Fields';
import { MpmReference } from '../tests/oracles/mpmReference';
import { particleLagrangianVolume3d } from '../tests/oracles/particleLagrangianVolume3d';
import { sampleMaterialEllipsoidCoverage3d, sampleMaterialEllipsoidPotential3d,
  sampleMpmNodeMassPotential3d } from '../tests/oracles/rf31MpmFields3d';

const output = process.argv[2];
const voxelSize = Number(process.argv[3] ?? 0.025);
if (!output || !Number.isFinite(voxelSize) || voxelSize < 0.0125 || voxelSize > 0.05) {
  throw new RangeError('Expected output path and voxel size 0.0125–0.05 m');
}
const dx = 0.1, dt = 0.001, finalStep = 1000;
const bounds = { min: [0.8, 0.8, 0.8] as [number, number, number],
  max: [2.4, 2.4, 2.4] as [number, number, number] };
const initial = Array.from({ length: 125 }, (_, index) => {
  const x = 1.6 + (index % 5 - 2) * dx;
  const y = 1.6 + (Math.floor(index / 5) % 5 - 2) * dx;
  const z = 1.6 + (Math.floor(index / 25) - 2) * dx;
  return { position: [x, y, z], velocity: [-2 * (x - 1.6), y - 1.6, z - 1.6],
    mass: 0.001, restVolume: 0.001 };
});
const solver = new MpmReference({ dimension: 3, cells: [32, 32, 32], origin: [0, 0, 0],
  dx, gravity: [0, 0, 0], bulkModulus: 100, jBounds: [0.6, 1.5] }, initial);
const restMaterialVolume = particleLagrangianVolume3d(solver.snapshot().particles, [5, 5, 5]).signedVolume;
const sampleSteps = new Set([0, 250, 500, 750, finalStep]);
const samples: object[] = [];
let geometry: { dimensions: readonly number[]; min: readonly number[] } | null = null;
const sample = (step: number) => {
  const state = solver.snapshot(), material = particleLagrangianVolume3d(state.particles, [5, 5, 5]);
  const records = new Float64Array(state.particles.length * 7);
  state.particles.forEach((particle, index) => {
    records.set([...particle.position, Math.cbrt(3 * particle.restVolume / (4 * Math.PI)),
      ...particle.velocity], index * 7);
  });
  const start = performance.now();
  const base = sampleRf31Fields({ particleCount: state.particles.length,
    particleSpacing: dx, records, bounds }, voxelSize,
  { minimumVoxelFraction: 0.125 });
  const afterBase = performance.now();
  const common = { dimensions: base.dimensions, min: base.min, voxelSize: base.voxelSize };
  if (geometry && (geometry.dimensions.some((value, axis) => value !== base.dimensions[axis])
    || geometry.min.some((value, axis) => value !== base.min[axis]))) {
    throw new Error('RF-31 fields do not share fixed world coordinates');
  }
  geometry = { dimensions: base.dimensions, min: base.min };
  const ellipsoid = sampleMaterialEllipsoidPotential3d(common, state.particles);
  const afterEllipsoid = performance.now();
  const coverage = sampleMaterialEllipsoidCoverage3d(common, state.particles, 3);
  const afterCoverage = performance.now();
  const mass = sampleMpmNodeMassPotential3d(common, solver.nodeMassSnapshot(), 1);
  const afterMass = performance.now();
  const fields = { sphereProxy: base.sphereProxy, densityRaw: base.densityPotential,
    zhuIsotropic: base.zhuBridsonPotential, materialEllipsoid: ellipsoid,
    materialCoverageHalf: coverage.potential, mpmNodeMass: mass };
  const summaries = Object.fromEntries(Object.entries(fields).map(([name, field]) => {
    const summary = summarizeRf31Field(base, field, bounds);
    return [name, { insideVolume: summary.insideVolumeWorldUnitsCubed,
      insideCells: summary.insideCells, interfaceFaces: summary.interfaceFaces,
      disagreementWithSphereProxyCells: summary.disagreementWithSphereProxyCells }];
  }));
  samples.push({ step, simulatedSeconds: step * dt,
    materialVolume: material.signedVolume,
    materialVolumeRatio: material.signedVolume / restMaterialVolume,
    invertedTetrahedra: material.invertedTetrahedra,
    particleMass: state.mass,
    meanJ: state.particles.reduce((sum, particle) => sum + particle.J, 0) / state.particles.length,
    grid: { dimensions: base.dimensions, min: base.min, voxelSize,
      cells: base.sphereProxy.length, f32BytesPerField: base.sphereProxy.length * 4 },
    materialCoverage: { integratedVolume: coverage.integratedVolume,
      halfCoverageVolume: coverage.halfCoverageVolume,
      partiallyCoveredCells: coverage.partiallyCoveredCells,
      samplesPerAxis: coverage.samplesPerAxis },
    fields: summaries,
    cpuMsDiagnosticOnly: { legacyFields: afterBase - start,
      materialEllipsoid: afterEllipsoid - afterBase,
      materialCoverage: afterCoverage - afterEllipsoid,
      mpmNodeMass: afterMass - afterCoverage } });
};
sample(0);
let failure: { step: number; message: string } | null = null;
for (let step = 1; step <= finalStep; step++) {
  try {
    solver.step(dt);
    if (sampleSteps.has(step)) sample(step);
  } catch (error) {
    failure = { step, message: error instanceof Error ? error.message : String(error) };
    break;
  }
}
const report = { status: 'preliminary-common-grid', scenario: '5x5x5 divergence-free affine seed',
  methods: ['raw density splat', 'isotropic Zhu–Bridson', 'material ellipsoid proxy',
    'material ellipsoid 3x3x3 coverage', 'MPM nodal mass threshold'],
  voxelSize, dx, dt, finalStep, failure, samples,
  limits: ['Density is raw, without blur or redistance.',
    'Zhu–Bridson is isotropic; material ellipsoids are an extra anisotropic proxy, not its full replacement.',
    'Nodal mass has a fixed half-rest-density iso and native grid dx=0.1 m.',
    'Coverage integrates 27 subcells but its half-coverage iso can still lose small droplets.',
    'Cell counts and interface faces are voxel diagnostics, not marching-cubes fidelity.',
    'No isolated droplet in the dynamic scenario, wall contact, GPU cost, or product change.'] };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ output, status: report.status, failure,
  sampledSteps: samples.length, grid: geometry }));
