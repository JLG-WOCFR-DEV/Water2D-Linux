import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { stepParticlesAndDisk2d, type ParticleDiskState2d,
  type ParticleDiskStep2dInput } from '../src/next/mpm/particleDiskStep2d';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output' || !args[1] || args[1].startsWith('--')) {
  throw Error('Usage: vite-node scripts/rf24-moving-disk-oracle.ts --output path');
}
const radius = 0.15, dx = 0.05;
const body = { center: [0, 0] as const, radius, mass: 2,
  velocity: [0, 0] as const };
const options = { dx, contactBand: dx, supportRadius: 0.15,
  tolerance: 1e-9 } as const;
const metrics = () => ({ maximumMomentumResidual: 0,
  maximumAngularResidual: 0, maximumEnergyResidual: 0,
  minimumSweptClearance: Infinity, totalInternalDissipation: 0,
  totalConstraintWork: 0, totalBodyInternalImpulse: [0, 0],
  totalFluidInternalImpulse: [0, 0], activeSteps: 0,
  maximumContactViolation: 0 });
function update(metric: ReturnType<typeof metrics>, result: ReturnType<typeof stepParticlesAndDisk2d>) {
  metric.maximumMomentumResidual = Math.max(metric.maximumMomentumResidual,
    ...result.ledger.momentumResidual.map(Math.abs));
  metric.maximumAngularResidual = Math.max(metric.maximumAngularResidual,
    Math.abs(result.ledger.angularResidual));
  metric.maximumEnergyResidual = Math.max(metric.maximumEnergyResidual,
    Math.abs(result.ledger.energyResidualJoules));
  metric.minimumSweptClearance = Math.min(metric.minimumSweptClearance,
    result.ledger.minimumSweptClearanceMetres);
  metric.totalInternalDissipation += result.ledger.internalDissipationJoules;
  metric.totalConstraintWork += result.projection?.constraintWork ?? 0;
  if (result.projection?.activeContactParticles.length) metric.activeSteps++;
  metric.maximumContactViolation = Math.max(metric.maximumContactViolation,
    result.projection?.maximumContactViolation ?? 0);
  for (let axis = 0; axis < 2; axis++) {
    metric.totalBodyInternalImpulse[axis] += result.projection?.bodyInternalImpulse[axis] ?? 0;
    metric.totalFluidInternalImpulse[axis] += result.projection?.fluidInternalImpulse[axis] ?? 0;
  }
}
function runImpact(dtSeconds: number, tangentialVelocity = 0) {
  let state: ParticleDiskState2d = { body, particles: [{
    position: [0.25, 0], mass: 0.25,
    velocity: [-0.5, tangentialVelocity] }] };
  const metric = metrics();
  const steps = Math.round(0.5 / dtSeconds);
  let firstResponseSeconds: number | null = null;
  let firstGeometricContactSeconds: number | null = null;
  for (let step = 0; step < steps; step++) {
    const result = stepParticlesAndDisk2d({ ...options, state, dtSeconds });
    if (result.projection?.activeContactParticles.length && firstResponseSeconds === null) {
      firstResponseSeconds = step * dtSeconds;
    }
    if (Math.hypot(result.state.particles[0].position[0] - result.state.body.center[0],
      result.state.particles[0].position[1] - result.state.body.center[1])
      <= radius + dx * 1e-9 && firstGeometricContactSeconds === null) {
      firstGeometricContactSeconds = (step + 1) * dtSeconds;
    }
    update(metric, result);
    state = result.state;
  }
  return { dtSeconds, steps, tangentialVelocity,
    firstResponseSeconds, firstGeometricContactSeconds,
    finalBodyCenter: state.body.center,
    finalBodyVelocity: state.body.velocity,
    finalParticlePosition: state.particles[0].position,
    finalParticleVelocity: state.particles[0].velocity,
    ...metric };
}
function runSustained() {
  const dtSeconds = 1 / 240, steps = 240;
  let state: ParticleDiskState2d = { body, particles: [{
    position: [radius + 1e-6, 0], mass: 0.25,
    velocity: [0, 0] }] };
  const metric = metrics();
  let totalExternalImpulse = [0, 0];
  for (let step = 0; step < steps; step++) {
    const result = stepParticlesAndDisk2d({ ...options, state, dtSeconds,
      bodyExternalForce: [0.1, 0], particleExternalForces: [[-0.2, 0]] });
    update(metric, result); state = result.state;
    for (let axis = 0; axis < 2; axis++) {
      totalExternalImpulse[axis] += result.ledger.externalImpulse[axis];
    }
  }
  return { dtSeconds, steps, totalExternalImpulse,
    finalBodyCenter: state.body.center,
    finalBodyVelocity: state.body.velocity,
    finalParticlePosition: state.particles[0].position,
    finalParticleVelocity: state.particles[0].velocity,
    ...metric };
}
function runCloud() {
  const dtSeconds = 1 / 240, steps = 12;
  const particles: ParticleDiskState2d['particles'][number][] = [];
  for (let iy = -6; iy <= 6; iy++) for (let ix = -6; ix <= 6; ix++) {
    const x = ix * dx, y = iy * dx;
    if (Math.hypot(x, y) < radius + dx / 2) continue;
    particles.push({ position: [x, y], mass: 0.25, velocity: [0, 0] });
  }
  particles.push({ position: [radius + 1e-6, 0], mass: 0.25, velocity: [0, 0] });
  let state: ParticleDiskState2d = { body, particles };
  let contactOnly: ParticleDiskState2d = structuredClone(state);
  const metric = metrics();
  let minimumPressureNeighbors = Infinity, maximumPressureNeighbors = 0;
  let maximumDivergence = 0;
  for (let step = 0; step < steps; step++) {
    const point = [state.body.center[0] + 0.22, state.body.center[1]] as const;
    const particleIndices = state.particles.flatMap((candidate, index) =>
      candidate.position[0] - state.body.center[0] > radius
        && Math.hypot(candidate.position[0] - point[0],
          candidate.position[1] - point[1]) < 0.12 ? [index] : []);
    minimumPressureNeighbors = Math.min(minimumPressureNeighbors, particleIndices.length);
    maximumPressureNeighbors = Math.max(maximumPressureNeighbors, particleIndices.length);
    const input: ParticleDiskStep2dInput = { ...options, state, dtSeconds,
      bodyExternalForce: [1, 0], pressureSamples: [{ point, particleIndices }] };
    const result = stepParticlesAndDisk2d(input);
    const noPressure = stepParticlesAndDisk2d({ ...options, state: contactOnly,
      dtSeconds, bodyExternalForce: [1, 0] });
    update(metric, result);
    maximumDivergence = Math.max(maximumDivergence,
      result.projection?.maximumDivergence ?? 0);
    state = result.state; contactOnly = noPressure.state;
  }
  return { dtSeconds, steps, particles: particles.length,
    fluidMassKg: particles.length * 0.25,
    minimumPressureNeighbors, maximumPressureNeighbors,
    maximumDivergence,
    finalBodyCenter: state.body.center,
    finalBodyVelocity: state.body.velocity,
    contactOnlyBodyCenter: contactOnly.body.center,
    contactOnlyBodyVelocity: contactOnly.body.velocity,
    ...metric };
}
const axial = [runImpact(1 / 240), runImpact(1 / 480)];
const oblique = [runImpact(1 / 240, 0.02), runImpact(1 / 480, 0.02)];
const sustained = runSustained();
const cloud = runCloud();
const expectedFinalVelocity = -1 / 18;
const expectedDissipation = 1 / 36;
for (const measured of [...axial, ...oblique, sustained, cloud]) {
  if (measured.maximumMomentumResidual > 1e-9
    || measured.maximumAngularResidual > 1e-9
    || measured.maximumEnergyResidual > 1e-9
    || measured.minimumSweptClearance < -1e-9
    || measured.maximumContactViolation > 1e-8) {
    throw Error('Moving disk balance outside bound');
  }
}
for (const measured of axial) {
  if (measured.firstResponseSeconds === null
    || Math.abs(measured.firstResponseSeconds - 0.2) > measured.dtSeconds
    || Math.abs(measured.finalBodyVelocity[0] - expectedFinalVelocity) > 1e-10
    || Math.abs(measured.totalInternalDissipation - expectedDissipation) > 1e-9) {
    throw Error('Axial impact misses analytical reference');
  }
}
if (oblique.some(measured => !measured.activeSteps)
  || Math.hypot(oblique[0].finalBodyVelocity[0] - oblique[1].finalBodyVelocity[0],
    oblique[0].finalBodyVelocity[1] - oblique[1].finalBodyVelocity[1]) > 0.002
  || sustained.activeSteps < 200
  || cloud.activeSteps < 10 || cloud.minimumPressureNeighbors < 3
  || Math.abs(cloud.finalBodyVelocity[0] - cloud.contactOnlyBodyVelocity[0]) < 1e-6) {
  throw Error('Moving disk coupled scenes lack sustained evidence');
}
const sources = ['../src/next/mpm/particleDiskProjection2d.ts',
  '../src/next/mpm/particleDiskStep2d.ts', './rf24-moving-disk-oracle.ts']
  .map(path => ({ path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
    sha256: createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex') }));
const report = { kind: 'rf24-moving-disk-f64-oracle-v1', units: 'SI',
  contactLaw: 'unilateral-swept-e0', radius, dx,
  axial, oblique, sustained, cloud,
  limitations: ['2D point particles and translating disk; no spin or friction',
    'One moving local MLS pressure sample, not a finite-volume hydrostatic field',
    'No walls, free surface, P2G/G2P, 3D, GPU or product backend',
    'Fixed Euler steps; impact timing only within one step; contact forces are inelastic'],
  provenance: { runtime: { node: process.version,
    platform: process.platform, architecture: process.arch }, sources } };
mkdirSync(dirname(args[1]), { recursive: true });
writeFileSync(args[1], `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ output: args[1], axial, oblique, sustained, cloud }));
