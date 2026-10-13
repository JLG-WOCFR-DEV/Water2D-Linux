import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { projectParticlesAndDisk2d, type ParticleDiskProjection2dInput } from '../src/next/mpm/particleDiskProjection2d';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output' || !args[1] || args[1].startsWith('--')) {
  throw Error('Usage: vite-node scripts/rf24-particle-disk-oracle.ts --output path');
}
const dx = 0.05, radius = 0.15;
const body = { center: [0, 0] as const, radius, mass: 2,
  velocity: [0, 0] as const };
const common = { dx, body, supportRadius: 0.15, contactBand: dx,
  tolerance: 1e-9, maxIterations: 4096 };
const summarize = (result: ReturnType<typeof projectParticlesAndDisk2d>) => ({
  pressureRows: result.pressureRows, contactRows: result.contactParticles.length,
  iterations: result.iterations, relativeResidual: result.relativeResidual,
  maximumRowResidualRatio: result.maximumRowResidualRatio,
  maximumDivergence: result.maximumDivergence,
  maximumNormalSlip: result.maximumNormalSlip,
  maximumGradientReproductionError: result.maximumGradientReproductionError,
  diagnosticFrameVelocity: result.diagnosticFrameVelocity,
  bodyVelocity: result.bodyVelocity,
  fluidInternalImpulse: result.fluidInternalImpulse,
  bodyInternalImpulse: result.bodyInternalImpulse,
  momentumResidual: result.momentumResidual,
  angularResidualAtBody: result.angularResidualAtBody,
  angularResidualAtShiftedOrigin: result.angularResidualAtShiftedOrigin,
  kineticBefore: result.kineticBefore, kineticAfter: result.kineticAfter,
  orthogonalEnergyLoss: result.orthogonalEnergyLoss,
  energyIdentityResidual: result.energyIdentityResidual,
});
const boundaryParticle = { position: [0.149, 0.02] as const,
  mass: 0.25, velocity: [-1, 0] as const };
const boundary = projectParticlesAndDisk2d({ ...common,
  particles: [boundaryParticle], pressureSamples: [] });
const offsets = [0.001, 0.005, 0.0125, 0.025, 0.05] as const;
let nearContactCount = 0, maximumNearMomentumResidual = 0;
let maximumNearAngularResidual = 0, maximumNearEnergyIdentityResidual = 0;
let maximumNearSlip = 0;
for (const offset of offsets) for (let angleIndex = 0; angleIndex < 72; angleIndex++) {
  const angle = 2 * Math.PI * angleIndex / 72;
  const particle = { position: [(radius + offset) * Math.cos(angle),
    (radius + offset) * Math.sin(angle)] as const,
  mass: 0.25, velocity: [0.7, -0.2] as const };
  const result = projectParticlesAndDisk2d({ ...common,
    particles: [particle], pressureSamples: [] });
  nearContactCount += result.contactParticles.length;
  maximumNearMomentumResidual = Math.max(maximumNearMomentumResidual,
    ...result.momentumResidual.map(Math.abs));
  maximumNearAngularResidual = Math.max(maximumNearAngularResidual,
    Math.abs(result.angularResidualAtBody),
    Math.abs(result.angularResidualAtShiftedOrigin));
  maximumNearEnergyIdentityResidual = Math.max(maximumNearEnergyIdentityResidual,
    Math.abs(result.energyIdentityResidual));
  maximumNearSlip = Math.max(maximumNearSlip, result.maximumNormalSlip);
}
const particles: { position: readonly [number, number]; mass: number;
  velocity: readonly [number, number] }[] = [];
for (let iy = -6; iy <= 6; iy++) for (let ix = -6; ix <= 6; ix++) {
  const x = ix * dx, y = iy * dx;
  if (Math.hypot(x, y) < radius + dx / 2) continue;
  particles.push({ position: [x, y], mass: 0.25,
    velocity: [x < 0 ? 0.6 : -0.1, 0.08 * y] });
}
const point = [0.22, 0] as const;
const particleIndices = particles.flatMap((particle, index) =>
  particle.position[0] > radius
    && Math.hypot(particle.position[0] - point[0], particle.position[1]) < 0.12
    ? [index] : []);
const cloud: ParticleDiskProjection2dInput = { ...common, particles,
  pressureSamples: [{ point, particleIndices }] };
const joint = projectParticlesAndDisk2d(cloud);
const contactOnly = projectParticlesAndDisk2d({ ...cloud, pressureSamples: [] });
const boost = [0.7, -0.25] as const;
const boosted = projectParticlesAndDisk2d({ ...cloud,
  particles: particles.map(particle => ({ ...particle,
    velocity: [particle.velocity[0] + boost[0],
      particle.velocity[1] + boost[1]] as const })),
  body: { ...body, velocity: boost } });
const shifted = projectParticlesAndDisk2d({ ...cloud,
  particles: particles.map(particle => ({ ...particle,
    position: [particle.position[0] + 1, particle.position[1] - 1] as const })),
  body: { ...body, center: [1, -1] },
  pressureSamples: [{ point: [point[0] + 1, point[1] - 1], particleIndices }] });
const rotation = projectParticlesAndDisk2d({ ...cloud,
  particles: particles.map(particle => ({ ...particle,
    velocity: [-particle.position[1], particle.position[0]] as const })) });
const uniform = projectParticlesAndDisk2d({ ...cloud,
  particles: particles.map(particle => ({ ...particle,
    velocity: [1, -0.3] as const })),
  body: { ...body, velocity: [1, -0.3] } });
const impulseInput: ParticleDiskProjection2dInput = { ...common,
  particles: [{ position: [0.18, 0.02], mass: 0.25,
    velocity: [-1, 0], externalImpulse: [0.4, 0.2] }],
  externalBodyImpulse: [0.3, -0.1], pressureSamples: [] };
const external = projectParticlesAndDisk2d(impulseInput);
const h = 2 ** -30;
const highGradientInput: ParticleDiskProjection2dInput = { ...common,
  particles: [
    { position: [0.18, 0], mass: 0.25, velocity: [1e-4, 0] },
    ...[-1, 1].flatMap(signX => [-1, 1].map(signY => ({
      position: [0.25 + signX * h, signY * h] as const,
      mass: 0.25, velocity: [1, 0] as const }))),
  ],
  pressureSamples: [{ point: [0.25, 0], particleIndices: [1, 2, 3, 4] }] };
const highGradient = projectParticlesAndDisk2d(highGradientInput);
const largeBoost = 1e13;
const boostedContact = projectParticlesAndDisk2d({ ...common,
  particles: [{ position: [0.18, 0], mass: 0.25,
    velocity: [largeBoost + 1, 0] }],
  body: { ...body, velocity: [largeBoost, 0] }, pressureSamples: [] });
let maximumBoostError = 0, maximumFrameError = 0;
for (let index = 0; index < particles.length; index++) for (let axis = 0; axis < 2; axis++) {
  maximumBoostError = Math.max(maximumBoostError,
    Math.abs(boosted.particleVelocity[index][axis] - joint.particleVelocity[index][axis]
      - boost[axis]));
  maximumFrameError = Math.max(maximumFrameError,
    Math.abs(shifted.particleVelocity[index][axis] - joint.particleVelocity[index][axis]));
}
for (let axis = 0; axis < 2; axis++) {
  maximumBoostError = Math.max(maximumBoostError,
    Math.abs(boosted.bodyVelocity[axis] - joint.bodyVelocity[axis] - boost[axis]));
  maximumFrameError = Math.max(maximumFrameError,
    Math.abs(shifted.bodyVelocity[axis] - joint.bodyVelocity[axis]));
}
const externalTotalDelta = [
  0.25 * (external.particleVelocity[0][0] + 1) + body.mass * external.bodyVelocity[0],
  0.25 * external.particleVelocity[0][1] + body.mass * external.bodyVelocity[1],
];
const sources = ['../src/next/mpm/particleDiskProjection2d.ts', './rf24-particle-disk-oracle.ts']
  .map(path => ({ path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
    sha256: createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex') }));
const report = { kind: 'rf24-particle-disk-f64-oracle-v1', units: 'SI',
  fixture: { dx, radius, bodyMassKg: body.mass,
    cloudParticles: particles.length, cloudMassKg: particles.length * 0.25,
    pressureSample: point, pressureNeighbors: particleIndices.length,
    contactBandMetres: dx },
  boundary: summarize(boundary),
  nearBoundarySweep: { cases: offsets.length * 72, contactRows: nearContactCount,
    maximumMomentumResidual: maximumNearMomentumResidual,
    maximumAngularResidual: maximumNearAngularResidual,
    maximumEnergyIdentityResidual: maximumNearEnergyIdentityResidual,
    maximumNormalSlip: maximumNearSlip },
  joint: summarize(joint), contactOnly: summarize(contactOnly),
  invariance: { maximumBoostError, maximumFrameError,
    boostedEnergyLoss: boosted.orthogonalEnergyLoss,
    baselineEnergyLoss: joint.orthogonalEnergyLoss,
    shiftedEnergyLoss: shifted.orthogonalEnergyLoss,
    uniformIterations: uniform.iterations,
    uniformEnergyLoss: uniform.orthogonalEnergyLoss,
    rotationIterations: rotation.iterations,
    rotationMaximumDivergence: rotation.maximumDivergence,
    rotationMaximumNormalSlip: rotation.maximumNormalSlip },
  external: { ...summarize(external), totalDelta: externalTotalDelta,
    appliedImpulse: [0.7, 0.1] },
  conditioning: { highGradient: summarize(highGradient),
    boostedContact: summarize(boostedContact), largeBoost },
  limitations: ['Geometry and pressure-neighbor topology are fixed for one projection',
    'Local MLS divergence is not a cut-cell finite-volume flux or hydrostatic pressure',
    'Bilateral radial contact models a wet circle without dry separation or spin',
    'No P2G/G2P, APIC, particle advection, volume transport, 3D, GPU or product backend'],
  provenance: { runtime: { node: process.version, platform: process.platform,
    architecture: process.arch }, sources } };
if (nearContactCount !== offsets.length * 72 || maximumNearMomentumResidual > 1e-9
  || maximumNearAngularResidual > 1e-9 || maximumNearEnergyIdentityResidual > 1e-9
  || maximumNearSlip > 1e-8 || particles.length !== 132
  || particleIndices.length < 3 || joint.contactParticles.length < 8
  || joint.maximumDivergence > 1e-8 || joint.maximumNormalSlip > 1e-8
  || Math.abs(joint.bodyVelocity[0] - contactOnly.bodyVelocity[0]) < 1e-6
  || joint.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || Math.abs(joint.angularResidualAtBody) > 1e-9
  || Math.abs(joint.angularResidualAtShiftedOrigin) > 1e-9
  || Math.abs(joint.energyIdentityResidual) > 1e-9
  || maximumBoostError > 1e-9 || maximumFrameError > 1e-9
  || uniform.iterations !== 0 || rotation.iterations !== 0
  || highGradient.iterations === 0 || highGradient.maximumNormalSlip > 1e-9
  || highGradient.maximumRowResidualRatio > 1
  || boostedContact.iterations === 0 || boostedContact.maximumNormalSlip > 1e-9
  || boostedContact.maximumRowResidualRatio > 1
  || externalTotalDelta.some((value, axis) =>
    Math.abs(value - (axis === 0 ? 0.7 : 0.1)) > 1e-9)) {
  throw Error('RF-24 particle–disk oracle outside its bound');
}
mkdirSync(dirname(args[1]), { recursive: true });
writeFileSync(args[1], `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ output: args[1], fixture: report.fixture,
  nearBoundarySweep: report.nearBoundarySweep,
  boundary: report.boundary, joint: report.joint,
  contactOnlyBodyVelocity: report.contactOnly.bodyVelocity,
  invariance: report.invariance, external: report.external,
  conditioning: report.conditioning }));
