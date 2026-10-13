/** RF-23: quantify and remove legacy channel-0 pre-aggregation across rim. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { gatherMpmHybridPic3d } from '../tests/oracles/mpmHybridNodeAlias3d';
import { g2pThreeRegionPic3d, p2gThreeRegion3d } from '../tests/oracles/mpmThreeRegionTransfer3d';
import { traceTankWallSegment3d } from '../tests/oracles/mpmTankSweep3d';

const output = process.argv[2];
if (!output?.startsWith('output/')) throw Error('Expected an output/*.json path');
const dimensions = [31, 31, 31] as const;
const origin = [0, 0, 0] as const;
const dx = 0.1;
const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const particles = [
  { position: [1.50, 1.49, 1.2] as const, velocity: [0, 0, 0] as const,
    mass: 0.064 },
  { position: [1.56, 1.505, 1.2] as const, velocity: [1, 0, 0] as const,
    mass: 0.064 },
];
const config = { dimension: 3 as const, cells: [30, 30, 30], origin, dx,
  gravity: [0, 0, 0], bulkModulus: 0, jBounds: [0.2, 2] as const };
const oldGrid = new MpmReference({ ...config, walls, openRimNode: true },
  particles.map(particle => ({ ...particle, restVolume: particle.mass / 1000 })))
  .nodeKinematicSnapshot();
const oldInteriorPic = gatherMpmHybridPic3d({ dimensions, origin, dx,
  position: particles[0].position, channel: 0,
  shared: new Uint8Array(oldGrid.mass.length / 2), velocity: oldGrid.velocity });
const transfer = p2gThreeRegion3d({ dimensions, origin, dx, walls, particles });
const newInteriorPic = g2pThreeRegionPic3d(transfer, 0);
const newAbovePic = g2pThreeRegionPic3d(transfer, 1);
const initialMomentum = particles.reduce((sum, particle) =>
  sum + particle.mass * particle.velocity[0], 0);
const newPicMomentum = particles[0].mass * newInteriorPic[0]
  + particles[1].mass * newAbovePic[0];
const wallCrossing = traceTankWallSegment3d(particles[1].position,
  particles[0].position, walls);
const cornerParticles = [
  { position: [1.56, 0.84, 1.2] as const, velocity: [0, 0, 0] as const,
    mass: 0.064 },
  { position: [1.49, 0.78, 1.2] as const, velocity: [1, 0, 0] as const,
    mass: 0.064 },
];
const cornerGrid = new MpmReference({ ...config, walls, openRimNode: true },
  cornerParticles.map(particle => ({ ...particle,
    restVolume: particle.mass / 1000 }))).nodeKinematicSnapshot();
const oldCornerPic = gatherMpmHybridPic3d({ dimensions, origin, dx,
  position: cornerParticles[0].position, channel: 1,
  shared: new Uint8Array(cornerGrid.mass.length / 2),
  velocity: cornerGrid.velocity });
let cornerRejected = false;
try {
  p2gThreeRegion3d({ dimensions, origin, dx, walls,
    particles: cornerParticles });
} catch (error) {
  cornerRejected = error instanceof RangeError
    && error.message.includes('mixes particles across a solid face');
}
const freeLinkParticles = [
  { position: [1.50, 1.49, 1.2] as const, velocity: [0, 0, 0] as const,
    mass: 0.064 },
  { position: [1.50, 1.51, 1.2] as const, velocity: [1, 0, 0] as const,
    mass: 0.064 },
];
const freeLinkTransfer = p2gThreeRegion3d({ dimensions, origin, dx, walls,
  particles: freeLinkParticles });
const freeLinkPic = g2pThreeRegionPic3d(freeLinkTransfer, 0);
const clearWall = { ...walls, max: [2, 1.5, 1.5] as const };
const clearLinkTransfer = p2gThreeRegion3d({ dimensions, origin, dx,
  walls: clearWall, particles: freeLinkParticles });
const clearLinkPic = g2pThreeRegionPic3d(clearLinkTransfer, 0);
let crossingStencilWeight = 0;
for (const entry of transfer.stencils[0]) {
  const node = Math.floor(entry.slot / 3);
  const nodePosition = [origin[0] + node % dimensions[0] * dx,
    origin[1] + Math.floor(node / dimensions[0]) % dimensions[1] * dx,
    origin[2] + Math.floor(node / dimensions[0] / dimensions[1]) * dx];
  if (traceTankWallSegment3d(particles[0].position, nodePosition, walls).length)
    crossingStencilWeight += entry.weight;
}
const result = { task: 'RF-23 three-region P2G before aggregation',
  particleRegions: transfer.regions,
  activeSharedNodes: transfer.activeSharedNodes,
  mixedSharedNodes: transfer.mixedSharedNodes,
  activeSplitNodes: transfer.activeSplitNodes,
  oldInteriorPicMPerSecond: oldInteriorPic,
  newInteriorPicMPerSecond: newInteriorPic,
  newAbovePicMPerSecond: newAbovePic,
  massResidualKg: transfer.massResidual,
  momentumResidualKgMPerSecond: transfer.momentumResidual,
  picMomentumResidualKgMPerSecond: newPicMomentum - initialMomentum,
  maximumPartitionError: transfer.maximumPartitionError,
  maximumFirstMomentErrorMetres: transfer.maximumFirstMomentErrorMetres,
  wallCrossing,
  corner: { legacyPicMPerSecond: oldCornerPic,
    solidCrossings: traceTankWallSegment3d(cornerParticles[0].position,
      cornerParticles[1].position, walls).length,
    threeRegionAdmissionRejected: cornerRejected },
  freeLink: { solidCrossings: traceTankWallSegment3d(
    freeLinkParticles[0].position, freeLinkParticles[1].position, walls).length,
    nearRimPicMPerSecond: freeLinkPic,
    clearWallPicMPerSecond: clearLinkPic },
  interiorCrossingStencilWeight: crossingStencilWeight };
assert.ok(transfer.regions[0] === 0 && transfer.regions[1] === 2
  && oldInteriorPic[0] > 0.01 && Math.hypot(...newInteriorPic) < 1e-12
  && transfer.mixedSharedNodes === 0
  && Math.abs(transfer.massResidual) < 1e-12
  && Math.max(...transfer.momentumResidual.map(Math.abs)) < 1e-12
  && Math.abs(result.picMomentumResidualKgMPerSecond) < 1e-12
  && wallCrossing.length === 1
  && oldCornerPic[0] > 0.01 && cornerRejected
  && result.corner.solidCrossings === 2
  && result.freeLink.solidCrossings === 0
  && Math.abs(freeLinkPic[0]) < 1e-12 && clearLinkPic[0] > 0.01
  && crossingStencilWeight > 0,
'Three-region transfer failed to eliminate the legacy wall-crossing mix');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
