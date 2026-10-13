import { openTankSupportTopology3d } from '../tests/oracles/mpmOpenTankSupportTopology3d';
import { openTankIntegratedDivergence3d } from '../tests/oracles/mpmOpenTankFaceOperator3d';
import { visibleFaceTrace3d,
  projectVisibleFaceSlots3d, projectVisibleFaceParticles3d,
  visibleFaceVelocity3d } from '../tests/oracles/mpmVisibleFaceCoupling3d';
import { g2pVisibleNodePic3d, p2gVisibleNode3d } from '../tests/oracles/mpmVisibleNodeTransfer3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const particles = [
  { position: [1.5, 1.49, 1.2], velocity: [0.2, 0.3, 0], mass: 8.1 },
  { position: [1.5, 1.51, 1.2], velocity: [0.4, 0.1, 0], mass: 8.1 },
  { position: [1.56, 1.49, 1.2], velocity: [-0.1, 0.2, 0], mass: 5.4 },
  { position: [1.56, 1.51, 1.2], velocity: [0.6, -0.3, 0], mass: 5.4 },
] as const;
const topology = openTankSupportTopology3d([1.5, 1.5, 1.2],
  dx, walls);
const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
  particles, partition: 'convex-cover' });
const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length)
  .fill(1);
const trace = visibleFaceTrace3d({ topology, fluidCell, transfer, particles,
  dimensions, origin, dx });
const projection = projectVisibleFaceSlots3d(trace);
const projectedTransfer = { ...transfer, velocity: projection.velocity };
const returnedParticles = particles.map((particle, index) => ({ ...particle,
  velocity: g2pVisibleNodePic3d(projectedTransfer, index) }));
const returnedTransfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
  particles: returnedParticles, partition: 'convex-cover' });
const returnedTrace = visibleFaceTrace3d({ topology, fluidCell,
  transfer: returnedTransfer, particles: returnedParticles,
  dimensions, origin, dx });
const returnedDivergence = openTankIntegratedDivergence3d(topology,
  visibleFaceVelocity3d(returnedTrace, returnedTransfer.velocity));
const particleProjection = projectVisibleFaceParticles3d({ trace, particles,
  dimensions, origin, dx });
const correctedParticles = particles.map((particle, index) => ({ ...particle,
  velocity: [particleProjection.velocity[3 * index],
    particleProjection.velocity[3 * index + 1],
    particleProjection.velocity[3 * index + 2]] as const }));
const correctedTransfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
  particles: correctedParticles, partition: 'convex-cover' });
const correctedTrace = visibleFaceTrace3d({ topology, fluidCell,
  transfer: correctedTransfer, particles: correctedParticles,
  dimensions, origin, dx });
const correctedDivergence = openTankIntegratedDivergence3d(topology,
  visibleFaceVelocity3d(correctedTrace, correctedTransfer.velocity));
console.log(JSON.stringify({ method: 'local face-center trace of convex-cover P2G',
  particleMassKg: particles.reduce((sum, particle) => sum + particle.mass, 0),
  slotMassKg: transfer.mass.reduce((sum, mass) => sum + mass, 0),
  slotCount: transfer.mass.length,
  physicalCellVolumeM3: topology.cellVolumeCubicMetres.reduce(
    (sum, volume) => sum + volume, 0),
  fluidCells: fluidCell.length,
  rank: projection.rank,
  fluxResidualM3PerS: projection.maximumFluidFluxResidualCubicMetresPerSecond,
  afterPicP2gFluxResidualM3PerS: Math.max(...returnedDivergence.map(Math.abs)),
  particleProjectedRank: particleProjection.rank,
  afterParticleP2gFluxResidualM3PerS:
    Math.max(...correctedDivergence.map(Math.abs)),
  particleEnergyBeforeJ: particleProjection.kineticEnergyBeforeJ,
  particleEnergyAfterJ: particleProjection.kineticEnergyAfterJ,
  particleCorrectionEnergyJ: particleProjection.correctionEnergyJ,
  slotEnergyBeforeJ: projection.kineticEnergyBeforeJ,
  slotEnergyAfterJ: projection.kineticEnergyAfterJ,
  correctionEnergyJ: projection.correctionEnergyJ,
  slotMomentumImpulseKgMPerS: projection.momentumImpulseKgMetresPerSecond,
  particleMomentumImpulseKgMPerS:
    particleProjection.momentumImpulseKgMetresPerSecond,
  faces: topology.faces.map((face, index) => ({ axis: face.axis,
    planeM: face.plane, open: face.open, areaM2: face.areaSquareMetres,
    terms: trace.rows[index].length,
    isolatedP2gFaceResponseMassKg: trace.isolatedFaceResponseMassKg[index],
    firstMomentErrorM: trace.faceFirstMomentErrorMetres[index],
    geometricFullWetFaceMassKg: face.open ? 1000
      * face.areaSquareMetres * face.centerDistanceMetres : 0,
    velocityBeforeMPerS: projection.faceVelocityBefore[index],
    velocityAfterMPerS: projection.faceVelocityAfter[index] })),
  faceInverseMassCouplingPerKg: trace.faceInverseMassCouplingPerKg.map(
    row => Array.from(row)) }, null, 2));
