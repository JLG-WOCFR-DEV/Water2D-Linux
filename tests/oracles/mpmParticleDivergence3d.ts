/** Research-only APIC particle-divergence projection after the cell solve.
 * Constrains the exact velocity gradient used by MpmReference G2P, without
 * correcting J directly or introducing a separate volume force.
 */
import { maximumTankFaceNormalVelocity3d, projectTankFaceVelocity3d, type TankFaceConstraint3d } from './mpmTankFaceConstraint3d';
import { maximumRimChannelVelocityJump3d, projectRimChannelVelocity3d,
  type RimChannelConstraint3d } from './mpmRimChannelConstraint3d';

export interface MpmParticleDivergence3dInput {
  readonly nodeDimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly channels: 1 | 2;
  readonly particles: readonly { readonly position: readonly number[];
    readonly channel: number }[];
  readonly nodeMass: Float64Array;
  readonly nodeVelocity: Float64Array;
  /** 0 free, 1 tank, 2 exterior; one entry per velocity component. */
  readonly lockedNormalOwner: Uint8Array;
  readonly tankFaceConstraints?: readonly TankFaceConstraint3d[];
  readonly rimChannelConstraints?: readonly RimChannelConstraint3d[];
  readonly tolerance?: number;
  /** Absolute divergence floor in s^-1; avoids amplifying roundoff in a null mode. */
  readonly absoluteTolerance?: number;
  readonly maxIterations?: number;
}

export interface MpmParticleDivergence3dResult {
  readonly velocity: Float64Array;
  readonly multipliers: Float64Array;
  readonly iterations: number;
  readonly relativeResidual: number;
  readonly maxDivergenceBefore: number;
  readonly maxDivergenceAfter: number;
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

type Entry = { readonly slot: number; readonly gradient: readonly [number, number, number] };
const weights = (fx: number): readonly [number, number, number] =>
  [0.5 * (1.5 - fx) ** 2, 0.75 - (fx - 1) ** 2, 0.5 * (fx - 0.5) ** 2];

export function projectMpmParticleDivergence3d(
  input: MpmParticleDivergence3dInput): MpmParticleDivergence3dResult {
  const [nx, ny, nz] = input.nodeDimensions;
  const { dx, channels, nodeMass, nodeVelocity, lockedNormalOwner, particles } = input;
  const tolerance = input.tolerance ?? 1e-8;
  const absoluteTolerance = input.absoluteTolerance ?? 1e-10;
  const maxIterations = input.maxIterations ?? 256;
  if (![nx, ny, nz].every(value => Number.isSafeInteger(value) && value >= 7 && value <= 51)
    || input.origin.length !== 3 || input.origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || (channels !== 1 && channels !== 2)
    || particles.length < 1 || particles.length > 256
    || nodeMass.length !== nx * ny * nz * channels
    || nodeVelocity.length !== 3 * nodeMass.length
    || lockedNormalOwner.length !== nodeVelocity.length
    || !Number.isFinite(tolerance) || tolerance <= 0 || tolerance >= 1
    || !Number.isFinite(absoluteTolerance) || absoluteTolerance < 0
    || !Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 4096) {
    throw new RangeError('Invalid particle-divergence projection geometry or bounds');
  }
  for (let slot = 0; slot < nodeMass.length; slot++) {
    if (!Number.isFinite(nodeMass[slot]) || nodeMass[slot] < 0)
      throw new RangeError('Invalid particle-divergence node mass');
    for (let axis = 0; axis < 3; axis++) {
      const index = 3 * slot + axis;
      if (!Number.isFinite(nodeVelocity[index]) || lockedNormalOwner[index] > 2)
        throw new RangeError('Invalid particle-divergence node velocity or lock');
    }
  }
  const stencils: Entry[][] = particles.map((particle, particleIndex) => {
    if (particle.position.length !== 3 || particle.position.some(value => !Number.isFinite(value))
      || !Number.isInteger(particle.channel) || particle.channel < 0
      || particle.channel >= channels) throw new RangeError(`Invalid particle ${particleIndex}`);
    const grid = particle.position.map((value, axis) =>
      (value - input.origin[axis]) / dx);
    const base = grid.map(value => Math.floor(value - 0.5));
    const fraction = grid.map((value, axis) => value - base[axis]);
    if (base.some((value, axis) => value < 0
      || value + 2 >= input.nodeDimensions[axis]))
      throw new RangeError(`Particle ${particleIndex} left full grid stencil`);
    const axisWeights = fraction.map(weights);
    const entries: Entry[] = [];
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
      const weight = axisWeights[0][ox] * axisWeights[1][oy] * axisWeights[2][oz];
      const scale = 4 * weight / dx;
      const slot = (((base[2] + oz) * ny + base[1] + oy) * nx + base[0] + ox)
        * channels + particle.channel;
      entries.push({ slot, gradient: [scale * (ox - fraction[0]),
        scale * (oy - fraction[1]), scale * (oz - fraction[2])] });
    }
    return entries;
  });
  // Every transpose touches only particle stencils and the face-row closure.
  // Clearing/scanning the full 3D grid for each CG iteration dominates the
  // bounded dense-cloud probe without changing its pressure operator.
  const activeComponents = [...new Set([
    ...stencils.flatMap(stencil => stencil.flatMap(entry => [0, 1, 2].map(axis =>
      3 * entry.slot + axis))),
    ...(input.tankFaceConstraints?.flatMap(row => row.indices) ?? []),
    ...(input.rimChannelConstraints?.flatMap(row => [row.first, row.second]) ?? []),
  ])].sort((a, b) => a - b);
  const velocity = Float64Array.from(nodeVelocity);
  const gridKinetic = (values: Float64Array) => nodeMass.reduce((sum, mass, slot) =>
    sum + 0.5 * mass * (values[3 * slot] ** 2 + values[3 * slot + 1] ** 2
      + values[3 * slot + 2] ** 2), 0);
  const gridKineticBefore = gridKinetic(velocity);
  let rimInternalImpulseKgMPerSecond = input.rimChannelConstraints
    ? projectRimChannelVelocity3d(velocity, input.rimChannelConstraints) : 0;
  const divergence = (stencil: readonly Entry[], values: Float64Array) => {
    let sum = 0;
    for (const entry of stencil) for (let axis = 0; axis < 3; axis++) {
      sum += entry.gradient[axis] * values[3 * entry.slot + axis];
    }
    return sum;
  };
  const rhs = Float64Array.from(stencils, stencil => -divergence(stencil, velocity));
  const maxDivergenceBefore = Math.max(...rhs.map(Math.abs));
  if (maxDivergenceBefore <= absoluteTolerance) {
    return { velocity, multipliers: new Float64Array(particles.length),
      iterations: 0, relativeResidual: 0, maxDivergenceBefore,
      maxDivergenceAfter: maxDivergenceBefore,
      ...(input.tankFaceConstraints ? { maxTankFaceNormalVelocity:
        maximumTankFaceNormalVelocity3d(velocity, input.tankFaceConstraints) } : {}),
      ...(input.rimChannelConstraints ? { maxRimChannelVelocityJump:
        maximumRimChannelVelocityJump3d(velocity, input.rimChannelConstraints),
        rimInternalImpulseKgMPerSecond } : {}),
      momentumImpulse: [0, 0, 0], wallImpulse: [0, 0, 0],
      wallImpulseByBoundary: { tank: [0, 0, 0], exteriorBox: [0, 0, 0] },
      gridKineticBefore, gridKineticAfter: gridKinetic(velocity) };
  }
  const multipliers = new Float64Array(particles.length);
  const residual = Float64Array.from(rhs);
  const direction = Float64Array.from(rhs);
  const applied = new Float64Array(rhs.length);
  const correction = new Float64Array(velocity.length);
  const dot = (left: Float64Array, right: Float64Array) =>
    left.reduce((sum, value, index) => sum + value * right[index], 0);
  const wallImpulse: [number, number, number] = [0, 0, 0];
  const tankWallImpulse: [number, number, number] = [0, 0, 0];
  const exteriorBoxWallImpulse: [number, number, number] = [0, 0, 0];
  const transpose = (candidate: Float64Array, output: Float64Array,
    reaction = false) => {
    for (const index of activeComponents) output[index] = 0;
    for (let particle = 0; particle < stencils.length; particle++) {
      for (const entry of stencils[particle]) for (let axis = 0; axis < 3; axis++) {
        output[3 * entry.slot + axis] += candidate[particle] * entry.gradient[axis];
      }
    }
    for (const index of activeComponents) {
      const slot = Math.floor(index / 3), axis = index % 3;
      if (lockedNormalOwner[index]) {
        if (reaction) {
          const impulse = -output[index];
          wallImpulse[axis] += impulse;
          (lockedNormalOwner[index] === 1 ? tankWallImpulse : exteriorBoxWallImpulse)[axis]
            += impulse;
        }
        output[index] = 0;
      } else if (nodeMass[slot] === 0) {
        if (Math.abs(output[index]) > 1e-12)
          throw new RangeError('Particle pressure force on empty node');
        output[index] = 0;
      } else output[index] /= nodeMass[slot];
    }
    if (input.tankFaceConstraints) {
      const faceReaction = projectTankFaceVelocity3d(output, nodeMass,
        input.tankFaceConstraints);
      if (reaction) for (let axis = 0; axis < 3; axis++) {
        wallImpulse[axis] += faceReaction[axis];
        tankWallImpulse[axis] += faceReaction[axis];
      }
    }
    if (input.rimChannelConstraints) {
      const exchange = projectRimChannelVelocity3d(output, input.rimChannelConstraints);
      if (reaction) rimInternalImpulseKgMPerSecond += exchange;
    }
  };
  const apply = (candidate: Float64Array, output: Float64Array) => {
    transpose(candidate, correction);
    for (let particle = 0; particle < stencils.length; particle++) {
      output[particle] = divergence(stencils[particle], correction);
    }
  };
  const initialSquared = dot(rhs, rhs);
  let currentSquared = initialSquared, iterations = 0;
  while (initialSquared > 0 && Math.sqrt(currentSquared / initialSquared) > tolerance
    && iterations < maxIterations) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0) || !Number.isFinite(denominator)) {
      throw new RangeError(`Particle pressure operator is not positive definite at iteration ${iterations}`);
    }
    const alpha = currentSquared / denominator;
    for (let particle = 0; particle < particles.length; particle++) {
      multipliers[particle] += alpha * direction[particle];
      residual[particle] -= alpha * applied[particle];
    }
    const nextSquared = dot(residual, residual);
    const beta = nextSquared / currentSquared;
    for (let particle = 0; particle < particles.length; particle++) {
      direction[particle] = residual[particle] + beta * direction[particle];
    }
    currentSquared = nextSquared;
    iterations++;
  }
  apply(multipliers, applied);
  const actualSquared = rhs.reduce((sum, value, particle) =>
    sum + (value - applied[particle]) ** 2, 0);
  const relativeResidual = initialSquared === 0 ? 0 : Math.sqrt(actualSquared / initialSquared);
  if (relativeResidual > tolerance) throw new RangeError(
    `Particle pressure solve did not converge: residual=${relativeResidual}, rhsNorm=${Math.sqrt(initialSquared)}, actualNorm=${Math.sqrt(actualSquared)}, iterations=${iterations}, target=${tolerance}`);
  transpose(multipliers, correction, true);
  const momentumImpulse: [number, number, number] = [0, 0, 0];
  for (let slot = 0; slot < nodeMass.length; slot++) for (let axis = 0; axis < 3; axis++) {
    const index = 3 * slot + axis;
    velocity[index] += correction[index];
    momentumImpulse[axis] += nodeMass[slot] * correction[index];
  }
  const maxDivergenceAfter = Math.max(...stencils.map(stencil =>
    Math.abs(divergence(stencil, velocity))));
  return { velocity, multipliers, iterations, relativeResidual,
    maxDivergenceBefore, maxDivergenceAfter,
    ...(input.tankFaceConstraints ? { maxTankFaceNormalVelocity:
      maximumTankFaceNormalVelocity3d(velocity, input.tankFaceConstraints) } : {}),
    ...(input.rimChannelConstraints ? { maxRimChannelVelocityJump:
      maximumRimChannelVelocityJump3d(velocity, input.rimChannelConstraints),
      rimInternalImpulseKgMPerSecond } : {}),
    momentumImpulse,
    wallImpulse, wallImpulseByBoundary: { tank: tankWallImpulse,
      exteriorBox: exteriorBoxWallImpulse },
    gridKineticBefore, gridKineticAfter: gridKinetic(velocity) };
}
