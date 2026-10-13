import { openTankIntegratedDivergence3d } from '../tests/oracles/mpmOpenTankFaceOperator3d';
import { openTankSupportTopology3d } from '../tests/oracles/mpmOpenTankSupportTopology3d';
import { projectVisibleFaceApic3d } from '../tests/oracles/mpmVisibleFaceApicProjection3d';
import { visibleFaceTrace3d,
  visibleFaceVelocity3d } from '../tests/oracles/mpmVisibleFaceCoupling3d';
import { p2gVisibleNode3d } from '../tests/oracles/mpmVisibleNodeTransfer3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const particles = [
  { position: [1.5, 1.49, 1.2], velocity: [0.2, 0.3, -0.1], mass: 8.1,
    affine: [0.2, 0.05, 0, -0.03, -0.1, 0, 0, 0, 0.04] },
  { position: [1.5, 1.51, 1.2], velocity: [0.4, 0.1, 0.1], mass: 8.1,
    affine: [0.03, 0.07, 0, 0.05, 0.1, 0, 0, 0, -0.02] },
  { position: [1.56, 1.49, 1.2], velocity: [-0.1, 0.2, 0.2], mass: 5.4,
    affine: [-0.1, 0.02, 0, 0.04, -0.07, 0, 0, 0, 0.03] },
  { position: [1.56, 1.51, 1.2], velocity: [0.6, -0.3, -0.2], mass: 5.4,
    affine: [0.15, -0.05, 0, 0.06, 0.08, 0, 0, 0, -0.01] },
] as const;
const topology = openTankSupportTopology3d([1.5, 1.5, 1.2],
  dx, walls);
const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length)
  .fill(1);
const transfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
  particles, partition: 'convex-cover' });
const trace = visibleFaceTrace3d({ topology, fluidCell, transfer, particles,
  dimensions, origin, dx });
const projection = projectVisibleFaceApic3d({ trace, particles,
  dimensions, origin, dx });
const nextTransfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
  particles: projection.particles, partition: 'convex-cover' });
const nextTrace = visibleFaceTrace3d({ topology, fluidCell,
  transfer: nextTransfer, particles: projection.particles,
  dimensions, origin, dx });
const beforeFlux = openTankIntegratedDivergence3d(topology,
  visibleFaceVelocity3d(trace, transfer.velocity));
const afterFlux = openTankIntegratedDivergence3d(topology,
  visibleFaceVelocity3d(nextTrace, nextTransfer.velocity));
const max = (values: Float64Array) => Math.max(...values.map(Math.abs));
console.log(JSON.stringify({
  method: 'fixed-pose particle APIC D·T·P projection in exact stencil metric',
  particleMassKg: particles.reduce((sum, particle) =>
    sum + particle.mass, 0),
  p2gMassKg: transfer.mass.reduce((sum, mass) => sum + mass, 0),
  cellVolumeM3: topology.cellVolumeCubicMetres.reduce((sum, volume) =>
    sum + volume, 0),
  slotCount: transfer.mass.length,
  wetCellCount: fluidCell.reduce((sum, wet) => sum + wet, 0),
  rank: projection.rank,
  fluxBeforeM3PerS: max(beforeFlux),
  fluxAfterFreshP2gM3PerS: max(afterFlux),
  stencilEnergyBeforeJ: projection.stencilEnergyBeforeJ,
  stencilEnergyAfterJ: projection.stencilEnergyAfterJ,
  correctionEnergyJ: projection.correctionEnergyJ,
  particleMomentumImpulseKgMPerS:
    projection.momentumImpulseKgMetresPerSecond,
  maximumFaceFirstMomentErrorM:
    Math.max(...trace.faceFirstMomentErrorMetres),
}, null, 2));
