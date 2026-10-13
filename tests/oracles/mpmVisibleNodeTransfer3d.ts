/** Bounded f64 P2G/PIC experiment with geometric connected components of
 * the open-tank domain inside each nodal support cube. Components are packed
 * and use identical slots for P2G/G2P. This is not a pressure/product solver. */
import { tankSolidSupportDistanceLinf3d,
  type TankWallBox3d } from './mpmSharedFreeSpace3d';
import { traceTankWallSegment3d } from './mpmTankSweep3d';
import { openTankSupportCell3d, openTankSupportComponent3d,
  openTankSupportTopology3d,
  type OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import { tankRegion3d, type ThreeRegionParticle3d } from './mpmThreeRegionTransfer3d';

type Entry = { readonly slot: number; readonly weight: number };
type Deposit = { readonly particle: number; readonly weight: number;
  readonly dpos: readonly [number, number, number] };
type Allocation = { readonly index: number; readonly weight: number };
type Partition = 'component' | 'fragment' | 'feathered' | 'convex-cover';

export interface VisibleNodeTransfer3d {
  readonly partition: Partition;
  readonly nodeOffsets: Int32Array;
  readonly slotNode: Int32Array;
  /** Atomic support-cell index; -1 for a common clear-support or component slot. */
  readonly slotCell: Int8Array;
  /** Convex free-region index, or -1 outside the cover experiment. */
  readonly slotRegion: Int8Array;
  readonly slotContributors: readonly (readonly number[])[];
  readonly mass: Float64Array;
  readonly velocity: Float64Array;
  readonly stencils: readonly (readonly Entry[])[];
  readonly activeNodes: number;
  readonly splitNodes: number;
  readonly mixedVisibleNodes: number;
  readonly indirectlyConnectedNodes: number;
  readonly maximumSlotsPerNode: number;
  readonly massResidual: number;
  readonly momentumResidual: readonly [number, number, number];
  readonly maximumPartitionError: number;
  readonly maximumFirstMomentErrorMetres: number;
}

const weights = (fraction: number) => [0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2, 0.5 * (fraction - 0.5) ** 2];

/** An open convex cover of the complement of the five tank rectangles.
 * A shared region has direct line of sight; overlapping regions smoothly
 * bridge the rim without joining velocities through a solid sheet. */
export function convexFreeRegionWeights(position: readonly number[], dx: number,
  walls: TankWallBox3d): readonly number[] {
  const scores = [
    Math.min(position[0] - walls.min[0], walls.max[0] - position[0],
      position[2] - walls.min[2], walls.max[2] - position[2],
      position[1] - walls.min[1]),
    walls.min[0] - position[0], position[0] - walls.max[0],
    walls.min[2] - position[2], position[2] - walls.max[2],
    position[1] - walls.max[1], walls.min[1] - position[1],
  ].map(distance => Math.max(0, Math.min(1, distance / (dx / 2))));
  const total = scores.reduce((sum, score) => sum + score, 0);
  if (!(total > 0) || !Number.isFinite(total))
    throw new RangeError('Particle is outside the open convex cover');
  return scores.map(score => score / total);
}

/** Continuous partition of one nodal deposit across *open* local faces.
 * The y-first order lets the path over the lip exist before lateral crossing.
 * This remains a research transfer, not a pressure or wall-contact operator. */
function featheredSupportAllocations(topology: OpenTankSupportTopology3d,
  position: readonly number[], dx: number, initialCell: number):
  readonly { readonly cell: number; readonly fraction: number }[] {
  const [nx, ny] = topology.intervalDimensions;
  const strides = [1, nx, nx * ny];
  let allocations = [{ cell: initialCell, fraction: 1 }];
  for (const axis of [1, 0, 2] as const) {
    const next: typeof allocations = [];
    for (const allocation of allocations) {
      const coordinate = Math.floor(allocation.cell / strides[axis])
        % topology.intervalDimensions[axis];
      const matches: { lower: number; plane: number;
        halfBand: number }[] = [];
      for (const direction of [-1, 1]) {
        const neighbourCoordinate = coordinate + direction;
        if (neighbourCoordinate < 0
          || neighbourCoordinate >= topology.intervalDimensions[axis]) continue;
        const neighbour = allocation.cell + direction * strides[axis];
        const face = topology.faces.find(candidate => candidate.open
          && candidate.axis === axis
          && (candidate.firstCell === allocation.cell
            && candidate.secondCell === neighbour
            || candidate.secondCell === allocation.cell
              && candidate.firstCell === neighbour));
        if (!face) continue;
        const lowerCoordinate = Math.min(coordinate, neighbourCoordinate);
        const points = topology.breaks[axis];
        const halfBand = Math.min(dx / 2,
          points[lowerCoordinate + 1] - points[lowerCoordinate],
          points[lowerCoordinate + 2] - points[lowerCoordinate + 1]);
        if (Math.abs(position[axis] - face.plane) < halfBand)
          matches.push({ lower: direction < 0 ? neighbour : allocation.cell,
            plane: face.plane, halfBand });
      }
      if (matches.length > 1)
        throw new RangeError('Overlapping free-face transition bands');
      if (!matches.length) {
        next.push(allocation);
        continue;
      }
      const match = matches[0];
      const upperFraction = 0.5
        + (position[axis] - match.plane) / (2 * match.halfBand);
      if (upperFraction < 1) next.push({ cell: match.lower,
        fraction: allocation.fraction * (1 - upperFraction) });
      if (upperFraction > 0) next.push({ cell: match.lower + strides[axis],
        fraction: allocation.fraction * upperFraction });
    }
    allocations = next;
  }
  return allocations;
}

export function p2gVisibleNode3d(input: {
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly walls: TankWallBox3d;
  readonly particles: readonly ThreeRegionParticle3d[];
  /** Feathered and convex-cover modes are research transfers, not product. */
  readonly partition?: Partition;
}): VisibleNodeTransfer3d {
  const { dimensions, origin, dx, walls, particles } = input;
  const partition = input.partition ?? 'component';
  const nodeCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (dimensions.some(value => !Number.isSafeInteger(value) || value < 7 || value > 51)
    || origin.length !== 3 || origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || !walls.openTop
    || [0, 1, 2].some(axis => !Number.isFinite(walls.min[axis])
      || !Number.isFinite(walls.max[axis]) || walls.min[axis] >= walls.max[axis])
    || !particles.length || particles.length > 256
    || (partition !== 'component' && partition !== 'fragment'
      && partition !== 'feathered' && partition !== 'convex-cover'))
    throw new RangeError('Invalid bounded visible-node geometry');
  const byNode = new Map<number, Deposit[]>();
  const particleMomentum: [number, number, number] = [0, 0, 0];
  let particleMass = 0, maximumPartitionError = 0;
  let maximumFirstMomentErrorMetres = 0;
  for (const [index, particle] of particles.entries()) {
    if (particle.position.length !== 3 || particle.velocity.length !== 3
      || [...particle.position, ...particle.velocity].some(value => !Number.isFinite(value))
      || !Number.isFinite(particle.mass) || particle.mass < 1e-12
      || particle.mass > 1e12
      || particle.affine && (particle.affine.length !== 9
        || particle.affine.some(value => !Number.isFinite(value))))
      throw new RangeError(`Invalid visible-node particle ${index}`);
    if (tankSolidSupportDistanceLinf3d(particle.position, walls) <= 1e-12)
      throw new RangeError(`Visible-node particle ${index} lies on a solid face`);
    const grid = particle.position.map((value, axis) => (value - origin[axis]) / dx);
    const base = grid.map(value => Math.floor(value - 0.5));
    if (base.some((value, axis) => !Number.isFinite(value)
      || value < 0 || value + 2 >= dimensions[axis]))
      throw new RangeError(`Visible-node particle ${index} left the full stencil`);
    const axisWeights = grid.map((value, axis) => weights(value - base[axis]));
    let partition = 0;
    const firstMoment = [0, 0, 0];
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
      for (let ox = 0; ox < 3; ox++) {
        const nx = base[0] + ox, ny = base[1] + oy, nz = base[2] + oz;
        const node = (nz * dimensions[1] + ny) * dimensions[0] + nx;
        const weight = axisWeights[0][ox] * axisWeights[1][oy]
          * axisWeights[2][oz];
        // Roundoff can leave ~1e-30 weight exactly on an open support bound.
        // Only discard that zero-weight boundary artifact, not an arbitrary
        // small but physically interior contribution.
        if ([ox, oy, oz].some((offset, axis) =>
          axisWeights[axis][offset] <= 1e-24
          && Math.abs(Math.abs(base[axis] + offset - grid[axis]) - 1.5)
            <= 1e-12)) continue;
        const dpos: [number, number, number] = [
          origin[0] + nx * dx - particle.position[0],
          origin[1] + ny * dx - particle.position[1],
          origin[2] + nz * dx - particle.position[2],
        ];
        if ([nx, ny, nz].some((index, axis) =>
          Math.abs(dpos[axis] - (index - grid[axis]) * dx) > 1e-9 * dx))
          throw new RangeError('Visible-node geometry is not resolved at this scale');
        const weightedMass = weight * particle.mass;
        if (!Number.isFinite(weightedMass) || weightedMass === 0)
          throw new RangeError('Visible-node weighted mass overflow or underflow');
        const deposits = byNode.get(node) ?? [];
        deposits.push({ particle: index, weight, dpos });
        byNode.set(node, deposits);
        partition += weight;
        for (let axis = 0; axis < 3; axis++)
          firstMoment[axis] += weight * dpos[axis];
      }
    }
    const partitionError = Math.abs(partition - 1);
    const firstMomentError = Math.hypot(...firstMoment);
    if (partitionError > 1e-9 || firstMomentError > 1e-9 * dx)
      throw new RangeError('Visible-node geometry is not resolved at this scale');
    maximumPartitionError = Math.max(maximumPartitionError, partitionError);
    maximumFirstMomentErrorMetres = Math.max(maximumFirstMomentErrorMetres,
      firstMomentError);
    particleMass += particle.mass;
    for (let axis = 0; axis < 3; axis++)
      particleMomentum[axis] += particle.mass * particle.velocity[axis];
  }

  const nodeOffsets = new Int32Array(nodeCount + 1);
  const slotNode: number[] = [];
  const slotCell: number[] = [];
  const slotRegion: number[] = [];
  const slotContributors: number[][] = [];
  const slotMass: number[] = [];
  const slotMomentum: number[][] = [];
  const stencils: Entry[][] = particles.map(() => []);
  let activeNodes = 0, splitNodes = 0, mixedVisibleNodes = 0;
  let indirectlyConnectedNodes = 0;
  let maximumSlotsPerNode = 0;
  for (let node = 0; node < nodeCount; node++) {
    nodeOffsets[node] = slotNode.length;
    const deposits = byNode.get(node);
    if (!deposits?.length) continue;
    activeNodes++;
    const x = node % dimensions[0];
    const y = Math.floor(node / dimensions[0]) % dimensions[1];
    const z = Math.floor(node / dimensions[0] / dimensions[1]);
    const center = [origin[0] + x * dx, origin[1] + y * dx,
      origin[2] + z * dx];
    const topology = openTankSupportTopology3d(center, dx, walls);
    // A support cube entirely clear of solid faces has one ordinary MPM
    // channel, even if the rim height happens to bisect its geometry grid.
    const solidClearance = tankSolidSupportDistanceLinf3d(center, walls);
    const clearSupport = (partition === 'fragment'
      || partition === 'feathered')
      && solidClearance > 1.5 * dx + 1e-12;
    const groups = new Map<number, Allocation[]>();
    const allocate = (cell: number, index: number, weight: number) => {
      if (weight <= 0) return;
      const group = groups.get(cell) ?? [];
      group.push({ index, weight });
      groups.set(cell, group);
    };
    for (let index = 0; index < deposits.length; index++) {
      const position = particles[deposits[index].particle].position;
      if (partition === 'component') {
        allocate(openTankSupportComponent3d(topology, position), index,
          deposits[index].weight);
        continue;
      }
      if (partition === 'convex-cover') {
        // Keep a numerical guard before admitting a support-wide velocity.
        const margin = solidClearance - 1.5 * dx - 1e-12 * dx;
        const progress = Math.max(0, Math.min(1, margin / (dx / 10)));
        const common = progress * progress * (3 - 2 * progress);
        const weight = deposits[index].weight;
        allocate(-1, index, weight * common);
        if (common < 1) {
          const regions = convexFreeRegionWeights(position, dx, walls);
          regions.forEach((share, region) =>
            allocate(region, index, weight * (1 - common) * share));
        }
        continue;
      }
      if (clearSupport) {
        allocate(-1, index, deposits[index].weight);
        continue;
      }
      const cell = openTankSupportCell3d(topology, position);
      if (partition === 'fragment') {
        allocate(cell, index, deposits[index].weight);
        continue;
      }
      for (const allocation of featheredSupportAllocations(topology,
        position, dx, cell))
        allocate(allocation.cell, index,
          deposits[index].weight * allocation.fraction);
    }
    let nodeHasIndirectConnection = false;
    for (const [groupKey, group] of groups) {
      for (let left = 0; left < group.length; left++) {
        for (let right = left + 1; right < group.length; right++) {
          if (traceTankWallSegment3d(
            particles[deposits[group[left].index].particle].position,
            particles[deposits[group[right].index].particle].position,
            walls).length)
            nodeHasIndirectConnection = true;
        }
      }
      const slot = slotNode.length;
      slotNode.push(node);
      slotCell.push(partition === 'fragment' || partition === 'feathered'
        ? groupKey : -1);
      slotRegion.push(partition === 'convex-cover' ? groupKey : -1);
      slotMass.push(0);
      slotMomentum.push([0, 0, 0]);
      const contributors = group.map(allocation =>
        deposits[allocation.index].particle);
      slotContributors.push(contributors);
      if (new Set(contributors.map(index =>
        tankRegion3d(particles[index].position, walls))).size > 1)
        mixedVisibleNodes++;
      for (const allocation of group) {
        const deposit = deposits[allocation.index];
        const particle = particles[deposit.particle];
        const weightedMass = allocation.weight * particle.mass;
        slotMass[slot] += weightedMass;
        for (let axis = 0; axis < 3; axis++) {
          let value = particle.velocity[axis];
          if (particle.affine) for (let column = 0; column < 3; column++)
            value += particle.affine[3 * axis + column] * deposit.dpos[column];
          slotMomentum[slot][axis] += weightedMass * value;
        }
        stencils[deposit.particle].push({ slot, weight: allocation.weight });
      }
    }
    maximumSlotsPerNode = Math.max(maximumSlotsPerNode, groups.size);
    if (groups.size > 1) splitNodes++;
    if (nodeHasIndirectConnection) indirectlyConnectedNodes++;
  }
  nodeOffsets[nodeCount] = slotNode.length;
  const mass = Float64Array.from(slotMass);
  const velocity = new Float64Array(3 * mass.length);
  const gridMomentum: [number, number, number] = [0, 0, 0];
  let gridMass = 0;
  for (let slot = 0; slot < mass.length; slot++) {
    gridMass += mass[slot];
    for (let axis = 0; axis < 3; axis++) {
      velocity[3 * slot + axis] = slotMomentum[slot][axis] / mass[slot];
      gridMomentum[axis] += slotMomentum[slot][axis];
    }
  }
  const massResidual = gridMass - particleMass;
  const momentumResidual = gridMomentum.map((value, axis) =>
    value - particleMomentum[axis]) as [number, number, number];
  if ([particleMass, gridMass, massResidual, ...particleMomentum,
    ...gridMomentum, ...momentumResidual, maximumPartitionError,
    maximumFirstMomentErrorMetres].some(value => !Number.isFinite(value))
    || mass.some(value => !Number.isFinite(value))
    || velocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Visible-node transfer overflow');
  return { partition, nodeOffsets, slotNode: Int32Array.from(slotNode),
    slotCell: Int8Array.from(slotCell), slotRegion: Int8Array.from(slotRegion),
    slotContributors,
    mass, velocity, stencils, activeNodes, splitNodes, mixedVisibleNodes,
    indirectlyConnectedNodes,
    maximumSlotsPerNode, massResidual, momentumResidual,
    maximumPartitionError, maximumFirstMomentErrorMetres };
}

export function g2pVisibleNodePic3d(transfer: VisibleNodeTransfer3d,
  particleIndex: number): readonly [number, number, number] {
  const stencil = transfer.stencils[particleIndex];
  if (!stencil) throw new RangeError('Missing visible-node particle stencil');
  const result: [number, number, number] = [0, 0, 0];
  for (const entry of stencil) for (let axis = 0; axis < 3; axis++)
    result[axis] += entry.weight * transfer.velocity[3 * entry.slot + axis];
  return result;
}
