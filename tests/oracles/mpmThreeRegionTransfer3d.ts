/** Bounded f64 P2G/PIC topology for an open tank: particles keep distinct
 * interior, outside-below-rim and above-rim provenance before aggregation.
 * All three regions share a node only if its quadratic support cube clears
 * every solid face. Same-slot deposits separated by a wall are refused.
 * This is transfer only; no pressure or wall forces. */
import { tankSolidSupportDistanceLinf3d,
  type TankWallBox3d } from './mpmSharedFreeSpace3d';
import { traceTankWallSegment3d } from './mpmTankSweep3d';

export type TankRegion3d = 0 | 1 | 2;
export interface ThreeRegionParticle3d {
  readonly position: readonly [number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly mass: number;
  readonly affine?: readonly number[];
}
type Entry = { readonly slot: number; readonly weight: number };

export interface ThreeRegionTransfer3d {
  readonly mass: Float64Array;
  readonly velocity: Float64Array;
  readonly shared: Uint8Array;
  readonly regions: readonly TankRegion3d[];
  readonly stencils: readonly (readonly Entry[])[];
  readonly activeSharedNodes: number;
  readonly mixedSharedNodes: number;
  readonly activeSplitNodes: number;
  readonly massResidual: number;
  readonly momentumResidual: readonly [number, number, number];
  readonly maximumPartitionError: number;
  readonly maximumFirstMomentErrorMetres: number;
}

export function tankRegion3d(position: readonly number[],
  walls: TankWallBox3d): TankRegion3d {
  if (position[1] > walls.max[1]) return 2;
  return position.every((value, axis) => value >= walls.min[axis]
    && value <= walls.max[axis]) ? 0 : 1;
}

const weight = (fraction: number) => [0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2, 0.5 * (fraction - 0.5) ** 2];

export function p2gThreeRegion3d(input: {
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly walls: TankWallBox3d;
  readonly particles: readonly ThreeRegionParticle3d[];
}): ThreeRegionTransfer3d {
  const { dimensions, origin, dx, walls, particles } = input;
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (dimensions.some(value => !Number.isSafeInteger(value) || value < 7 || value > 51)
    || origin.length !== 3 || origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || !walls.openTop
    || [0, 1, 2].some(axis => !Number.isFinite(walls.min[axis])
      || !Number.isFinite(walls.max[axis]) || walls.min[axis] >= walls.max[axis])
    || !particles.length || particles.length > 256)
    throw new RangeError('Invalid bounded three-region transfer geometry');
  const shared = new Uint8Array(count);
  for (let node = 0; node < count; node++) {
    const x = node % dimensions[0];
    const y = Math.floor(node / dimensions[0]) % dimensions[1];
    const z = Math.floor(node / (dimensions[0] * dimensions[1]));
    const position = [origin[0] + x * dx, origin[1] + y * dx,
      origin[2] + z * dx];
    shared[node] = tankSolidSupportDistanceLinf3d(position, walls)
      > 1.5 * dx + 1e-12 ? 1 : 0;
  }
  const mass = new Float64Array(3 * count);
  const momentum = new Float64Array(9 * count);
  const seenRegions = new Uint8Array(count);
  const slotContributors = new Map<number, number[]>();
  const stencils: Entry[][] = [];
  const regions: TankRegion3d[] = [];
  let particleMass = 0, maximumPartitionError = 0;
  let maximumFirstMomentErrorMetres = 0;
  const particleMomentum: [number, number, number] = [0, 0, 0];
  for (const [index, particle] of particles.entries()) {
    if (particle.position.length !== 3 || particle.velocity.length !== 3
      || [...particle.position, ...particle.velocity].some(value => !Number.isFinite(value))
      || !Number.isFinite(particle.mass) || particle.mass < 1e-12
      || particle.mass > 1e12
      || particle.affine && (particle.affine.length !== 9
        || particle.affine.some(value => !Number.isFinite(value))))
      throw new RangeError(`Invalid three-region particle ${index}`);
    if (tankSolidSupportDistanceLinf3d(particle.position, walls) <= 1e-12)
      throw new RangeError(`Three-region particle ${index} lies on a solid face`);
    const region = tankRegion3d(particle.position, walls);
    const grid = particle.position.map((value, axis) => (value - origin[axis]) / dx);
    const base = grid.map(value => Math.floor(value - 0.5));
    if (base.some((value, axis) => !Number.isFinite(value)
      || value < 0 || value + 2 >= dimensions[axis]))
      throw new RangeError(`Three-region particle ${index} left the full stencil`);
    const axisWeight = grid.map((value, axis) => weight(value - base[axis]));
    const stencil: Entry[] = [];
    let weightSum = 0;
    const firstMoment = [0, 0, 0];
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
      for (let ox = 0; ox < 3; ox++) {
        const nodeX = base[0] + ox, nodeY = base[1] + oy,
          nodeZ = base[2] + oz;
        const node = (nodeZ * dimensions[1] + nodeY) * dimensions[0] + nodeX;
        const w = axisWeight[0][ox] * axisWeight[1][oy] * axisWeight[2][oz];
        if (w <= 0) continue;
        const slot = 3 * node + (shared[node] ? 0 : region);
        const contributors = slotContributors.get(slot) ?? [];
        if (contributors.some(other => traceTankWallSegment3d(
          particle.position, particles[other].position, walls).length > 0))
          throw new RangeError(`Three-region slot ${slot} mixes particles across a solid face`);
        contributors.push(index);
        slotContributors.set(slot, contributors);
        const dpos = [origin[0] + nodeX * dx - particle.position[0],
          origin[1] + nodeY * dx - particle.position[1],
          origin[2] + nodeZ * dx - particle.position[2]];
        const weightedMass = w * particle.mass;
        if (!Number.isFinite(weightedMass) || weightedMass === 0)
          throw new RangeError('Three-region weighted mass overflow or underflow');
        mass[slot] += weightedMass;
        seenRegions[node] |= 1 << region;
        weightSum += w;
        for (let axis = 0; axis < 3; axis++) {
          firstMoment[axis] += w * dpos[axis];
          let value = particle.velocity[axis];
          if (particle.affine) for (let column = 0; column < 3; column++)
            value += particle.affine[3 * axis + column] * dpos[column];
          momentum[3 * slot + axis] += weightedMass * value;
        }
        stencil.push({ slot, weight: w });
      }
    }
    stencils.push(stencil);
    regions.push(region);
    particleMass += particle.mass;
    for (let axis = 0; axis < 3; axis++)
      particleMomentum[axis] += particle.mass * particle.velocity[axis];
    maximumPartitionError = Math.max(maximumPartitionError, Math.abs(weightSum - 1));
    maximumFirstMomentErrorMetres = Math.max(maximumFirstMomentErrorMetres,
      Math.hypot(...firstMoment));
  }
  const velocity = new Float64Array(momentum.length);
  let gridMass = 0, activeSharedNodes = 0, mixedSharedNodes = 0,
    activeSplitNodes = 0;
  const gridMomentum: [number, number, number] = [0, 0, 0];
  for (let node = 0; node < count; node++) {
    const nodeMass = mass[3 * node] + mass[3 * node + 1] + mass[3 * node + 2];
    if (nodeMass === 0) continue;
    if (shared[node]) {
      activeSharedNodes++;
      if ((seenRegions[node] & (seenRegions[node] - 1)) !== 0)
        mixedSharedNodes++;
    } else activeSplitNodes++;
    for (let region = 0; region < 3; region++) {
      const slot = 3 * node + region, slotMass = mass[slot];
      if (slotMass === 0) continue;
      gridMass += slotMass;
      for (let axis = 0; axis < 3; axis++) {
        velocity[3 * slot + axis] = momentum[3 * slot + axis] / slotMass;
        gridMomentum[axis] += momentum[3 * slot + axis];
      }
    }
  }
  const massResidual = gridMass - particleMass;
  const momentumResidual = gridMomentum.map((value, axis) =>
    value - particleMomentum[axis]) as [number, number, number];
  if ([particleMass, gridMass, massResidual, ...particleMomentum,
    ...gridMomentum, ...momentumResidual,
    maximumPartitionError, maximumFirstMomentErrorMetres].some(value =>
      !Number.isFinite(value)) || mass.some(value => !Number.isFinite(value))
    || momentum.some(value => !Number.isFinite(value))
    || velocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Three-region transfer overflow');
  return { mass, velocity, shared, regions, stencils,
    activeSharedNodes, mixedSharedNodes, activeSplitNodes,
    massResidual, momentumResidual,
    maximumPartitionError, maximumFirstMomentErrorMetres };
}

/** PIC gather uses the exact slot and weight selected for each P2G deposit. */
export function g2pThreeRegionPic3d(transfer: ThreeRegionTransfer3d,
  particleIndex: number): readonly [number, number, number] {
  const stencil = transfer.stencils[particleIndex];
  if (!stencil) throw new RangeError('Missing three-region particle stencil');
  const result: [number, number, number] = [0, 0, 0];
  for (const entry of stencil) for (let axis = 0; axis < 3; axis++)
    result[axis] += entry.weight * transfer.velocity[3 * entry.slot + axis];
  return result;
}
