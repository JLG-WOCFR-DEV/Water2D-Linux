import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { projectFluidAndDisk2d, type JointBodyProjection2dInput } from '../src/next/mpm/jointBodyProjection2d';
import { solidDiskG2p2d, solidDiskP2g2d } from '../src/next/mpm/solidDiskTransfer2d';
import { createParticleSurfaceField2d } from '../src/next/dev/particleSurface2d';
import { MpmReference } from '../tests/oracles/mpmReference';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output' || !args[1] || args[1].startsWith('--')) {
  throw Error('Usage: vite-node scripts/rf24-joint-projection.ts --output path');
}
const nodeWidth = 25, nodeHeight = 25, dx = 0.05, radius = 0.15;
const origin = [-0.6, -0.6] as const;
const nodeMass = new Float64Array(nodeWidth * nodeHeight);
const nodeVelocity = new Float64Array(2 * nodeMass.length);
for (let node = 0; node < nodeMass.length; node++) {
  const x = origin[0] + node % nodeWidth * dx;
  const y = origin[1] + Math.floor(node / nodeWidth) * dx;
  if (Math.hypot(x, y) < radius - 1e-10) continue;
  nodeMass[node] = 1;
  nodeVelocity[2 * node] = x < 0 ? 0.6 : -0.1;
  nodeVelocity[2 * node + 1] = 0.08 * y;
}
const fluidCells = new Uint8Array((nodeWidth - 1) * (nodeHeight - 1));
for (let y = 0; y < nodeHeight - 1; y++) for (let x = 0; x < nodeWidth - 1; x++) {
  const corners = [y * nodeWidth + x, y * nodeWidth + x + 1,
    (y + 1) * nodeWidth + x, (y + 1) * nodeWidth + x + 1];
  const cx = origin[0] + (x + 0.5) * dx;
  const cy = origin[1] + (y + 0.5) * dx;
  if (Math.max(Math.abs(cx), Math.abs(cy)) < 0.35
    && Math.hypot(cx, cy) >= radius
    && corners.every(node => nodeMass[node] > 0)) fluidCells[y * (nodeWidth - 1) + x] = 1;
}
const input: JointBodyProjection2dInput = { nodeWidth, nodeHeight, origin, dx,
  nodeMass, nodeVelocity, fluidCells,
  body: { center: [0, 0], radius, mass: 2, velocity: [0, 0] },
  contactBand: dx, tolerance: 1e-9, maxIterations: 4096 };
const projection = projectFluidAndDisk2d(input);
const translated = projectFluidAndDisk2d({ ...input, origin: [origin[0] + 1, origin[1] + 1],
  body: { ...input.body, center: [1, 1] } });
const contactOnly = projectFluidAndDisk2d({ ...input, fluidCells: new Uint8Array(fluidCells.length) });
const external = projectFluidAndDisk2d({ ...input, externalBodyImpulse: [0.4, -0.2] });
const particles: { position: [number, number]; velocity: [number, number];
  mass: number; restVolume: number }[] = [];
for (let iy = -6; iy <= 6; iy++) for (let ix = -6; ix <= 6; ix++) {
  const x = ix * dx, y = iy * dx;
  if (Math.hypot(x, y) < radius + dx / 2) continue;
  particles.push({ position: [x, y], velocity: [x < 0 ? 0.6 : -0.1, 0.08 * y],
    mass: 0.25, restVolume: dx * dx });
}
const reference = new MpmReference({ dimension: 2, cells: [nodeWidth - 1, nodeHeight - 1],
  origin, dx, gravity: [0, 0], bulkModulus: 0, jBounds: [0.5, 1.5] }, particles);
const kinematics = reference.nodeKinematicSnapshot();
const candidateSurface = createParticleSurfaceField2d(particles, dx);
const p2gCells = new Uint8Array(fluidCells.length);
let interiorNodalMass = 0;
for (let node = 0; node < kinematics.mass.length; node++) {
  const x = origin[0] + node % nodeWidth * dx;
  const y = origin[1] + Math.floor(node / nodeWidth) * dx;
  if (Math.hypot(x, y) < radius) interiorNodalMass += kinematics.mass[node];
}
for (let y = 0; y < nodeHeight - 1; y++) for (let x = 0; x < nodeWidth - 1; x++) {
  const corners = [y * nodeWidth + x, y * nodeWidth + x + 1,
    (y + 1) * nodeWidth + x, (y + 1) * nodeWidth + x + 1];
  const cx = origin[0] + (x + 0.5) * dx;
  const cy = origin[1] + (y + 0.5) * dx;
  if (Math.hypot(cx, cy) >= radius && candidateSurface.sample(cx, cy).value < 0
    && corners.every(node => kinematics.mass[node] > 1e-12)) {
    p2gCells[y * (nodeWidth - 1) + x] = 1;
  }
}
const p2gInput: JointBodyProjection2dInput = { ...input,
  nodeMass: kinematics.mass, nodeVelocity: kinematics.velocity, fluidCells: p2gCells };
const p2g = projectFluidAndDisk2d(p2gInput);
const solidTransfer = solidDiskP2g2d({ nodeWidth, nodeHeight, origin, dx,
  disk: { center: [0, 0], radius }, particles });
const isolatedIndex = solidTransfer.stencils.findIndex(stencil => stencil.length < 9);
const isolatedParticle = particles[isolatedIndex];
const isolatedAngularTransfer = solidDiskP2g2d({ nodeWidth, nodeHeight, origin, dx,
  disk: { center: [0, 0], radius }, particles: [{ ...isolatedParticle,
    velocity: [1, -0.4] }] });
const unsupportedPosition = [0.149, 0.02] as const;
let unsupportedBoundary = '';
try {
  solidDiskP2g2d({ nodeWidth, nodeHeight, origin, dx,
    disk: { center: [0, 0], radius }, particles: [{ position: unsupportedPosition,
      velocity: [1, -0.4], mass: 0.25 }] });
} catch (error) {
  unsupportedBoundary = error instanceof Error ? error.message : String(error);
}
const solidCells = new Uint8Array(fluidCells.length);
for (let y = 0; y < nodeHeight - 1; y++) for (let x = 0; x < nodeWidth - 1; x++) {
  const corners = [y * nodeWidth + x, y * nodeWidth + x + 1,
    (y + 1) * nodeWidth + x, (y + 1) * nodeWidth + x + 1];
  const cx = origin[0] + (x + 0.5) * dx;
  const cy = origin[1] + (y + 0.5) * dx;
  if (Math.hypot(cx, cy) >= radius && candidateSurface.sample(cx, cy).value < 0
    && corners.every(node => solidTransfer.nodeMass[node] > 1e-12)) {
    solidCells[y * (nodeWidth - 1) + x] = 1;
  }
}
const solidInput: JointBodyProjection2dInput = { ...input,
  nodeMass: solidTransfer.nodeMass, nodeVelocity: solidTransfer.nodeVelocity,
  fluidCells: solidCells };
const solidJoint = projectFluidAndDisk2d(solidInput);
const solidGather = solidDiskG2p2d({ nodeWidth, nodeHeight, origin, dx,
  disk: { center: [0, 0], radius }, particles }, solidTransfer, solidJoint.nodeVelocity);
const uniformParticles = particles.map(particle => ({ ...particle,
  velocity: [1, 0] as [number, number] }));
const uniformTransferInput = { nodeWidth, nodeHeight, origin, dx,
  disk: { center: [0, 0] as const, radius }, particles: uniformParticles };
const uniformTransfer = solidDiskP2g2d(uniformTransferInput);
const uniformProjection = projectFluidAndDisk2d({ ...solidInput,
  nodeMass: uniformTransfer.nodeMass, nodeVelocity: uniformTransfer.nodeVelocity,
  body: { ...input.body, velocity: [1, 0] } });
const uniformGather = solidDiskG2p2d(uniformTransferInput, uniformTransfer,
  uniformProjection.nodeVelocity);
const uniformInitialEnergy = 0.5 * (uniformTransfer.mass + input.body.mass);
const uniformFinalEnergy = 0.5 * input.body.mass
  * (uniformProjection.bodyVelocity[0] ** 2 + uniformProjection.bodyVelocity[1] ** 2)
  + uniformParticles.reduce((sum, particle, index) => sum + 0.5 * particle.mass
    * (uniformGather.velocities[index][0] ** 2 + uniformGather.velocities[index][1] ** 2), 0);
const uniformMaximumVelocityError = Math.max(
  ...uniformGather.velocities.map(velocity => Math.hypot(velocity[0] - 1, velocity[1])),
  Math.hypot(uniformProjection.bodyVelocity[0] - 1, uniformProjection.bodyVelocity[1]));
const particleAngular = (velocities: readonly (readonly [number, number])[]) =>
  particles.reduce((sum, particle, index) => sum + particle.mass
    * (particle.position[0] * velocities[index][1]
      - particle.position[1] * velocities[index][0]), 0);
const particleKinetic = particles.reduce((sum, particle) => sum + 0.5 * particle.mass
  * (particle.velocity[0] ** 2 + particle.velocity[1] ** 2), 0);
const summarize = (result: typeof projection) => ({ fluidCells: result.fluidCells,
  contactNodes: result.contactNodes, iterations: result.iterations,
  relativeResidual: result.relativeResidual,
  maximumDivergence: result.maximumDivergence,
  maximumNormalSlip: result.maximumNormalSlip,
  bodyVelocity: result.bodyVelocity, bodyInternalImpulse: result.bodyInternalImpulse,
  fluidInternalImpulse: result.fluidInternalImpulse,
  momentumResidual: result.momentumResidual,
  kineticBefore: result.kineticBefore, kineticAfter: result.kineticAfter,
  maximumPressureCoefficient: Math.max(...result.pressure.map(Math.abs)),
});
const sources = ['../src/next/mpm/jointBodyProjection2d.ts',
  '../src/next/mpm/solidDiskTransfer2d.ts',
  '../src/next/dev/particleSurface2d.ts', '../tests/oracles/mpmReference.ts',
  './rf24-joint-projection.ts']
  .map(path => ({ path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
    sha256: createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex') }));
const report = { kind: 'rf24-joint-pressure-disk-f64-first-moment-v2', units: 'SI',
  fixture: { nodeWidth, nodeHeight, dx, origin, radius, bodyMassKg: input.body.mass,
    contactBandMetres: input.contactBand, nodalMassModel: 'manufactured 1 kg per active node',
    velocityModel: 'opposed horizontal regions and weak vertical divergence',
    fluidMaskModel: 'bounded exterior square, excluding solid cell centers and unsupported corners' },
  joint: summarize(projection), translated: summarize(translated),
  contactOnly: summarize(contactOnly),
  external: summarize(external),
  p2g: { particles: particles.length, massKg: reference.snapshot().mass,
    nodalMassKg: kinematics.mass.reduce((sum, mass) => sum + mass, 0),
    interiorNodalMassKg: interiorNodalMass, ...summarize(p2g) },
  solidTransfer: { massKg: solidTransfer.mass,
    nodalMassKg: solidTransfer.nodeMassTotal,
    interiorNodalMassKg: solidTransfer.interiorNodalMass,
    p2gMomentumResidual: solidTransfer.momentumResidual,
    p2gOrbitalAngularMomentumResidual: solidTransfer.orbitalAngularMomentumResidual,
    p2gKineticChangeJoules: solidJoint.kineticBefore - particleKinetic,
    clippedParticles: solidTransfer.clippedParticles,
    minimumStencilNodes: solidTransfer.minimumStencilNodes,
    maximumFirstMomentErrorMetres: solidTransfer.maximumFirstMomentErrorMetres,
    maximumWeightChange: solidTransfer.maximumWeightChange,
    activeSetCorrections: solidTransfer.activeSetCorrections,
    isolatedClippedOrbitalAngularResidual: isolatedAngularTransfer.orbitalAngularMomentumResidual,
    unsupportedPosition, unsupportedBoundary,
    ...summarize(solidJoint), g2pMomentumResidual: solidGather.momentumResidual,
    g2pOrbitalAngularMomentumChange: particleAngular(solidGather.velocities)
      - particleAngular(particles.map(particle => particle.velocity)) },
  uniform: { initialEnergyJoules: uniformInitialEnergy,
    finalEnergyJoules: uniformFinalEnergy,
    maximumVelocityErrorMetresPerSecond: uniformMaximumVelocityError,
    bodyVelocity: uniformProjection.bodyVelocity,
    p2gOrbitalAngularMomentumResidual: uniformTransfer.orbitalAngularMomentumResidual,
    projectionIterations: uniformProjection.iterations },
  limitations: ['The manufactured nodal state isolates the joint solver algebra',
    'The particle case uses kinematic P2G and PIC G2P without constitutive stress, gravity or pose update',
    'First-moment-corrected positive stencils refuse valid near-solid particle centers outside their convex hull',
    'PIC G2P does not carry an affine or subgrid angular state; multi-step angular conservation needs review',
    'Normal equality represents an immersed wetted disk; dry unilateral contact and rotation are absent',
    'No certified free-surface SDF, hydrostatic equilibrium, GPU, walls or product backend'],
  provenance: { runtime: { node: process.version, platform: process.platform,
    architecture: process.arch }, sources } };
if (projection.fluidCells < 20 || projection.contactNodes < 8
  || projection.maximumDivergence > 1e-8 || projection.maximumNormalSlip > 1e-8
  || projection.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || projection.kineticAfter > projection.kineticBefore + 1e-9
  || translated.contactNodes !== projection.contactNodes
  || translated.bodyVelocity.some((value, axis) => Math.abs(value - projection.bodyVelocity[axis]) > 1e-9)
  || Math.abs(projection.bodyVelocity[0] - contactOnly.bodyVelocity[0]) < 1e-6
  || external.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || p2g.fluidCells < 10 || p2g.contactNodes < 8
  || p2g.maximumDivergence > 1e-8 || p2g.maximumNormalSlip > 1e-8
  || p2g.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || solidTransfer.interiorNodalMass !== 0
  || Math.abs(solidTransfer.nodeMassTotal - solidTransfer.mass) > 1e-9
  || solidTransfer.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || solidTransfer.maximumFirstMomentErrorMetres > 1e-10
  || !(solidTransfer.maximumWeightChange > 0)
  || Math.abs(isolatedAngularTransfer.orbitalAngularMomentumResidual) > 1e-10
  || !unsupportedBoundary.includes('no positive stencil')
  || solidJoint.fluidCells < 10 || solidJoint.contactNodes < 8
  || solidJoint.maximumDivergence > 1e-8 || solidJoint.maximumNormalSlip > 1e-8
  || solidJoint.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || solidGather.momentumResidual.some(value => Math.abs(value) > 1e-9)
  || uniformMaximumVelocityError > 1e-10
  || Math.abs(uniformFinalEnergy - uniformInitialEnergy) > 1e-10) {
  throw Error('RF-24 joint pressure/body prototype outside its bounds');
}
mkdirSync(dirname(args[1]), { recursive: true });
writeFileSync(args[1], `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ output: args[1], joint: report.joint,
  translated: report.translated, uniform: report.uniform,
  contactOnlyBodyVelocity: report.contactOnly.bodyVelocity,
  externalBodyVelocity: report.external.bodyVelocity, p2g: report.p2g,
  solidTransfer: report.solidTransfer }));
