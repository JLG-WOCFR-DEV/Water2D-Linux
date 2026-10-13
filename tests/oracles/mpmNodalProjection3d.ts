/** Bounded f64 3D mass-weighted nodal pressure prototype for RF-23.
 * Basin and exterior occupy distinct transfer channels. This operator enforces
 * divergence within each channel; it does not yet solve pressure across the rim.
 */
import { maximumTankFaceNormalVelocity3d, projectTankFaceVelocity3d, type TankFaceConstraint3d } from './mpmTankFaceConstraint3d';
import { maximumRimChannelVelocityJump3d, projectRimChannelVelocity3d,
  type RimChannelConstraint3d } from './mpmRimChannelConstraint3d';

export interface MpmNodalProjection3dInput {
  readonly nodeDimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly particles: readonly {
    readonly position: readonly number[];
    readonly mass: number;
    readonly restVolume: number;
    readonly channel: number;
  }[];
  readonly channels: 1 | 2;
  readonly nodeMass: Float64Array;
  /** Interleaved xyz velocities for each node/channel slot. */
  readonly nodeVelocity: Float64Array;
  readonly fluidCellThreshold: number;
  readonly walls?: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
    readonly openTop: boolean;
  };
  /** One static axis-aligned exterior solid, sharing this pressure boundary. */
  readonly exteriorBox?: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  /** Research-only thickness of the tank's locked nodal band in dx units. */
  readonly tankWallBandFactor?: number;
  /** Opt-in geometric face rows shared with the particle projection. */
  readonly tankFaceConstraints?: readonly TankFaceConstraint3d[];
  readonly rimChannelConstraints?: readonly RimChannelConstraint3d[];
  readonly tolerance?: number;
  readonly maxIterations?: number;
}

export interface MpmNodalProjection3dResult {
  readonly velocity: Float64Array;
  /** 0 free, 1 tank, 2 exterior; one entry per node/channel/component. */
  readonly lockedNormalOwner: Uint8Array;
  readonly pressure: Float64Array;
  readonly fluidMask: Uint8Array;
  readonly cellMasses: Float64Array;
  readonly fluidCells: number;
  readonly fluidCellsByChannel: readonly [number, number];
  readonly particleMass: number;
  readonly cellMass: number;
  readonly excludedCellMass: number;
  readonly iterations: number;
  readonly relativeResidual: number;
  readonly maxDivergenceError: number;
  readonly maxTankFaceNormalVelocity?: number;
  readonly maxRimChannelVelocityJump?: number;
  readonly rimInternalImpulseKgMPerSecond?: number;
  readonly momentumImpulse: readonly [number, number, number];
  readonly wallImpulse: readonly [number, number, number];
  readonly wallImpulseByBoundary: {
    readonly tank: readonly [number, number, number];
    readonly exteriorBox: readonly [number, number, number];
  };
  readonly gridKineticBefore: number;
  readonly gridKineticAfter: number;
}

const finite = (value: number, name: string) => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
};

/** Re-evaluate the exact cell divergence after any subsequent velocity pass. */
export function measureMpmNodalCellDivergence3d(input: {
  readonly nodeDimensions: readonly [number, number, number];
  readonly dx: number;
  readonly channels: 1 | 2;
  readonly fluidMask: Uint8Array;
  readonly velocity: Float64Array;
}): { readonly maximum: number; readonly rms: number } {
  const [nx, ny, nz] = input.nodeDimensions;
  const [cx, cy, cz] = [nx - 1, ny - 1, nz - 1];
  if (input.fluidMask.length !== cx * cy * cz * input.channels
    || input.velocity.length !== nx * ny * nz * input.channels * 3
    || !Number.isFinite(input.dx) || input.dx <= 0) {
    throw new RangeError('Invalid 3D cell-divergence measurement');
  }
  let maximum = 0, squared = 0, count = 0;
  const coefficient = 1 / (4 * input.dx);
  for (let cell = 0; cell < input.fluidMask.length; cell++) {
    if (!input.fluidMask[cell]) continue;
    const channel = cell % input.channels;
    let base = Math.floor(cell / input.channels);
    const x = base % cx; base = Math.floor(base / cx);
    const y = base % cy, z = Math.floor(base / cy);
    let divergence = 0;
    for (let oz = 0; oz <= 1; oz++) for (let oy = 0; oy <= 1; oy++) {
      for (let ox = 0; ox <= 1; ox++) {
        const node = ((z + oz) * ny + y + oy) * nx + x + ox;
        const offset = 3 * (node * input.channels + channel);
        divergence += coefficient * ((ox ? 1 : -1) * input.velocity[offset]
          + (oy ? 1 : -1) * input.velocity[offset + 1]
          + (oz ? 1 : -1) * input.velocity[offset + 2]);
      }
    }
    maximum = Math.max(maximum, Math.abs(divergence));
    squared += divergence * divergence;
    count++;
  }
  return { maximum, rms: count ? Math.sqrt(squared / count) : 0 };
}

export function projectMpmNodalDivergence3d(input: MpmNodalProjection3dInput): MpmNodalProjection3dResult {
  const [nx, ny, nz] = input.nodeDimensions;
  const { dx, particles, channels, nodeMass, nodeVelocity, fluidCellThreshold } = input;
  if (![nx, ny, nz].every(value => Number.isSafeInteger(value) && value >= 7 && value <= 51)
    || input.origin.length !== 3 || input.origin.some(value => !Number.isFinite(value))
    || (channels !== 1 && channels !== 2)
    || nodeMass.length !== nx * ny * nz * channels
    || nodeVelocity.length !== nodeMass.length * 3
    || particles.length < 1 || particles.length > 256
    || finite(dx, 'dx') <= 0 || finite(fluidCellThreshold, 'fluidCellThreshold') <= 0
    || fluidCellThreshold >= 1) throw new RangeError('Invalid 3D projection geometry');
  const tolerance = input.tolerance ?? 1e-10;
  const maxIterations = input.maxIterations ?? 2048;
  if (finite(tolerance, 'tolerance') <= 0 || tolerance >= 1
    || !Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 4096) {
    throw new RangeError('Invalid 3D projection solver bound');
  }
  const walls = input.walls;
  if (walls && (channels !== 2 || typeof walls.openTop !== 'boolean' || ![0, 1, 2].every(axis =>
    Number.isFinite(walls.min[axis]) && Number.isFinite(walls.max[axis])
    && walls.min[axis] >= input.origin[axis] + 2 * dx
    && walls.max[axis] <= input.origin[axis] + (input.nodeDimensions[axis] - 3) * dx
    && walls.min[axis] < walls.max[axis]))) {
    throw new RangeError('Invalid 3D projection wall planes');
  }
  const exteriorBox = input.exteriorBox;
  const tankWallBandFactor = input.tankWallBandFactor ?? 1;
  if (!Number.isFinite(tankWallBandFactor)
    || tankWallBandFactor <= 0 || tankWallBandFactor > 1) {
    throw new RangeError('Invalid tank wall band factor');
  }
  if (exteriorBox && ![0, 1, 2].every(axis =>
    Number.isFinite(exteriorBox.min[axis]) && Number.isFinite(exteriorBox.max[axis])
    && exteriorBox.min[axis] >= input.origin[axis] + 2 * dx
    && exteriorBox.max[axis] <= input.origin[axis] + (input.nodeDimensions[axis] - 3) * dx
    && exteriorBox.min[axis] < exteriorBox.max[axis])) {
    throw new RangeError('Invalid exterior pressure box');
  }
  for (let slot = 0; slot < nodeMass.length; slot++) {
    if (finite(nodeMass[slot], `nodeMass[${slot}]`) < 0) throw new RangeError('Negative node mass');
    for (let axis = 0; axis < 3; axis++) finite(nodeVelocity[3 * slot + axis], `nodeVelocity[${slot},${axis}]`);
  }
  const nodeIndex = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const [cx, cy, cz] = [nx - 1, ny - 1, nz - 1];
  const cellIndex = (x: number, y: number, z: number) => (z * cy + y) * cx + x;
  const cellMasses = new Float64Array(cx * cy * cz * channels);
  const restDensity = finite(particles[0].mass / particles[0].restVolume, 'rest density');
  if (restDensity <= 0) throw new RangeError('Invalid rest density');
  let particleMass = 0;
  for (const [particleIndex, particle] of particles.entries()) {
    if (particle.position.length !== 3 || particle.position.some(value => !Number.isFinite(value))
      || particle.channel < 0 || particle.channel >= channels || !Number.isInteger(particle.channel)
      || !Number.isFinite(particle.mass) || particle.mass <= 0
      || !Number.isFinite(particle.restVolume) || particle.restVolume <= 0
      || Math.abs(particle.mass / particle.restVolume / restDensity - 1) > 1e-9) {
      throw new RangeError(`Invalid homogeneous particle ${particleIndex}`);
    }
    particleMass += particle.mass;
    const grid = particle.position.map((value, axis) =>
      (value - input.origin[axis]) / dx - 0.5);
    const lower = grid.map(Math.floor), fraction = grid.map((value, axis) => value - lower[axis]);
    if (lower.some((value, axis) => value < 0 || value + 1 >= [cx, cy, cz][axis])) {
      throw new RangeError(`Particle ${particleIndex} left density-cell stencil`);
    }
    for (let oz = 0; oz <= 1; oz++) for (let oy = 0; oy <= 1; oy++) for (let ox = 0; ox <= 1; ox++) {
      const weight = (ox ? fraction[0] : 1 - fraction[0])
        * (oy ? fraction[1] : 1 - fraction[1]) * (oz ? fraction[2] : 1 - fraction[2]);
      cellMasses[cellIndex(lower[0] + ox, lower[1] + oy, lower[2] + oz) * channels
        + particle.channel] += weight * particle.mass;
    }
  }
  const fluidMask = new Uint8Array(cellMasses.length);
  const fluid: number[] = [];
  const fluidCellsByChannel: [number, number] = [0, 0];
  let includedCellMass = 0;
  for (let cell = 0; cell < cellMasses.length; cell++) {
    if (cellMasses[cell] / (restDensity * dx ** 3) < fluidCellThreshold) continue;
    fluidMask[cell] = 1; fluid.push(cell);
    fluidCellsByChannel[cell % channels]++;
    includedCellMass += cellMasses[cell];
  }
  const cellMass = cellMasses.reduce((sum, mass) => sum + mass, 0);
  if (Math.abs(cellMass / particleMass - 1) > 1e-12) throw new RangeError('3D density-cell mass lost');
  if (!fluid.length) throw new RangeError('No 3D fluid cells at the selected threshold');
  const velocity = Float64Array.from(nodeVelocity);
  const kinetic = (values: Float64Array) => {
    let energy = 0;
    for (let slot = 0; slot < nodeMass.length; slot++) for (let axis = 0; axis < 3; axis++) {
      energy += 0.5 * nodeMass[slot] * values[3 * slot + axis] ** 2;
    }
    return energy;
  };
  const gridKineticBefore = kinetic(velocity);
  const wallImpulse: [number, number, number] = [0, 0, 0];
  const tankWallImpulse: [number, number, number] = [0, 0, 0];
  const exteriorBoxWallImpulse: [number, number, number] = [0, 0, 0];
  const locked = new Uint8Array(velocity.length);
  const lockOwner = new Uint8Array(velocity.length);
  if (walls || exteriorBox) for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const position = [x, y, z].map((index, axis) => input.origin[axis] + index * dx);
    for (let axis = 0; axis < 3; axis++) {
      const tankActive = walls && (axis === 1
        ? position[0] >= walls.min[0] && position[0] <= walls.max[0]
          && position[2] >= walls.min[2] && position[2] <= walls.max[2]
        : position[1] >= walls.min[1] && (!walls.openTop
          ? position[1] <= walls.max[1] : position[1] < walls.max[1]));
      const tankLocked = !!walls && !input.tankFaceConstraints && !!tankActive
        && (Math.abs(position[axis] - walls.min[axis]) <= dx * tankWallBandFactor
          || !(axis === 1 && walls.openTop)
            && Math.abs(position[axis] - walls.max[axis]) <= dx * tankWallBandFactor);
      const boxActive = exteriorBox && [0, 1, 2].every(other => other === axis
        || position[other] >= exteriorBox.min[other] && position[other] <= exteriorBox.max[other]);
      const boxLocked = !!exteriorBox && !!boxActive && (Math.abs(position[axis] - exteriorBox.min[axis]) <= dx * 1.00001
        || Math.abs(position[axis] - exteriorBox.max[axis]) <= dx * 1.00001);
      if (!tankLocked && !boxLocked) continue;
      if (tankLocked && boxLocked) throw new RangeError('Ambiguous tank/exterior pressure face');
      for (let channel = 0; channel < channels; channel++) {
        const slot = 3 * (nodeIndex(x, y, z) * channels + channel) + axis;
        locked[slot] = 1;
        lockOwner[slot] = tankLocked ? 1 : 2;
        const impulse = -nodeMass[Math.floor(slot / 3)] * velocity[slot];
        wallImpulse[axis] += impulse;
        (tankLocked ? tankWallImpulse : exteriorBoxWallImpulse)[axis] += impulse;
        velocity[slot] = 0;
      }
    }
  }
  if (input.tankFaceConstraints) {
    const reaction = projectTankFaceVelocity3d(velocity, nodeMass, input.tankFaceConstraints);
    for (let axis = 0; axis < 3; axis++) {
      wallImpulse[axis] += reaction[axis];
      tankWallImpulse[axis] += reaction[axis];
    }
  }
  let rimInternalImpulseKgMPerSecond = input.rimChannelConstraints
    ? projectRimChannelVelocity3d(velocity, input.rimChannelConstraints) : 0;
  const coefficient = 1 / (4 * dx);
  const corners = (cell: number) => {
    const channel = cell % channels;
    let base = Math.floor(cell / channels);
    const x = base % cx; base = Math.floor(base / cx);
    const y = base % cy, z = Math.floor(base / cy);
    const entries: { slot: number; signs: readonly [number, number, number] }[] = [];
    for (let oz = 0; oz <= 1; oz++) for (let oy = 0; oy <= 1; oy++) for (let ox = 0; ox <= 1; ox++) {
      entries.push({ slot: nodeIndex(x + ox, y + oy, z + oz) * channels + channel,
        signs: [ox ? 1 : -1, oy ? 1 : -1, oz ? 1 : -1] });
    }
    return entries;
  };
  const fluidCorners = fluid.map(corners);
  const divergence = (entries: ReturnType<typeof corners>, values: Float64Array) => {
    let total = 0;
    for (const entry of entries) for (let axis = 0; axis < 3; axis++) {
      total += coefficient * entry.signs[axis] * values[3 * entry.slot + axis];
    }
    return total;
  };
  const transpose = (pressure: Float64Array, force: Float64Array,
    reaction?: [number, number, number]) => {
    force.fill(0);
    for (let index = 0; index < fluid.length; index++) {
      const contribution = coefficient * pressure[fluid[index]];
      for (const entry of fluidCorners[index]) for (let axis = 0; axis < 3; axis++) {
        force[3 * entry.slot + axis] += contribution * entry.signs[axis];
      }
    }
    for (let slot = 0; slot < nodeMass.length; slot++) for (let axis = 0; axis < 3; axis++) {
      const index = 3 * slot + axis;
      if (locked[index]) {
        if (reaction) {
          reaction[axis] -= force[index];
          (lockOwner[index] === 1 ? tankWallImpulse : exteriorBoxWallImpulse)[axis]
            -= force[index];
        }
        force[index] = 0;
      } else if (nodeMass[slot] <= 1e-12) {
        if (Math.abs(force[index]) > 1e-12) throw new RangeError('3D pressure force on empty node');
        force[index] = 0;
      } else force[index] /= nodeMass[slot];
    }
    if (input.tankFaceConstraints) {
      const faceReaction = projectTankFaceVelocity3d(force, nodeMass,
        input.tankFaceConstraints);
      if (reaction) for (let axis = 0; axis < 3; axis++) {
        reaction[axis] += faceReaction[axis];
        tankWallImpulse[axis] += faceReaction[axis];
      }
    }
    if (input.rimChannelConstraints) {
      const exchange = projectRimChannelVelocity3d(force, input.rimChannelConstraints);
      if (reaction) rimInternalImpulseKgMPerSecond += exchange;
    }
  };
  const force = new Float64Array(velocity.length);
  const pressure = new Float64Array(cellMasses.length);
  const rhs = new Float64Array(cellMasses.length);
  const residual = new Float64Array(cellMasses.length);
  const direction = new Float64Array(cellMasses.length);
  const applied = new Float64Array(cellMasses.length);
  for (let index = 0; index < fluid.length; index++) {
    const cell = fluid[index];
    rhs[cell] = -divergence(fluidCorners[index], velocity);
    residual[cell] = rhs[cell]; direction[cell] = rhs[cell];
  }
  const dot = (left: Float64Array, right: Float64Array) =>
    fluid.reduce((sum, cell) => sum + left[cell] * right[cell], 0);
  const initialSquared = dot(rhs, rhs);
  let currentSquared = initialSquared, iterations = 0;
  const apply = (candidate: Float64Array, output: Float64Array) => {
    transpose(candidate, force);
    output.fill(0);
    for (let index = 0; index < fluid.length; index++) {
      output[fluid[index]] = divergence(fluidCorners[index], force);
    }
  };
  while (initialSquared > 0 && Math.sqrt(currentSquared / initialSquared) > tolerance
    && iterations < maxIterations) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0) || !Number.isFinite(denominator)) {
      throw new RangeError(`3D pressure operator is not positive definite at iteration ${iterations}`);
    }
    const alpha = currentSquared / denominator;
    for (const cell of fluid) {
      pressure[cell] += alpha * direction[cell];
      residual[cell] -= alpha * applied[cell];
    }
    const nextSquared = dot(residual, residual), beta = nextSquared / currentSquared;
    for (const cell of fluid) direction[cell] = residual[cell] + beta * direction[cell];
    currentSquared = nextSquared; iterations++;
  }
  apply(pressure, applied);
  const actualSquared = fluid.reduce((sum, cell) => sum + (rhs[cell] - applied[cell]) ** 2, 0);
  const relativeResidual = initialSquared === 0 ? 0 : Math.sqrt(actualSquared / initialSquared);
  if (relativeResidual > tolerance) throw new RangeError('3D pressure solve did not converge');
  transpose(pressure, force, wallImpulse);
  const momentumImpulse: [number, number, number] = [0, 0, 0];
  for (let slot = 0; slot < nodeMass.length; slot++) for (let axis = 0; axis < 3; axis++) {
    const index = 3 * slot + axis;
    velocity[index] += force[index];
    momentumImpulse[axis] += nodeMass[slot] * force[index];
  }
  let maxDivergenceError = 0;
  for (let index = 0; index < fluid.length; index++) {
    maxDivergenceError = Math.max(maxDivergenceError,
      Math.abs(divergence(fluidCorners[index], velocity)));
  }
  return { velocity, lockedNormalOwner: lockOwner,
    pressure, fluidMask, cellMasses, fluidCells: fluid.length,
    fluidCellsByChannel, particleMass, cellMass,
    excludedCellMass: cellMass - includedCellMass,
    iterations, relativeResidual, maxDivergenceError,
    ...(input.tankFaceConstraints ? { maxTankFaceNormalVelocity:
      maximumTankFaceNormalVelocity3d(velocity, input.tankFaceConstraints) } : {}),
    ...(input.rimChannelConstraints ? { maxRimChannelVelocityJump:
      maximumRimChannelVelocityJump3d(velocity, input.rimChannelConstraints),
      rimInternalImpulseKgMPerSecond } : {}),
    momentumImpulse,
    wallImpulse, wallImpulseByBoundary: { tank: tankWallImpulse,
      exteriorBox: exteriorBoxWallImpulse },
    gridKineticBefore, gridKineticAfter: kinetic(velocity) };
}
