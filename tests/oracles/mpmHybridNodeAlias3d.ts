/** Bounded f64 transfer topology: one nodal velocity in geometrically free
 * space, two side-specific velocities wherever a tank face intersects the
 * quadratic support cube. Pressure and wall flux are deliberately separate. */
import { tankSolidSupportDistanceLinf3d,
  type TankWallBox3d } from './mpmSharedFreeSpace3d';

export interface HybridNodeAlias3d {
  readonly mass: Float64Array;
  readonly velocity: Float64Array;
  /** 1 maps both particle channels to slot 0; 0 preserves both slots. */
  readonly shared: Uint8Array;
  readonly activeSharedNodes: number;
  readonly mixedSharedNodes: number;
  readonly activeSplitNodes: number;
}

export function aliasMpmHybridNodes3d(input: {
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly mass: Float64Array;
  readonly velocity: Float64Array;
  readonly walls: TankWallBox3d;
  /** The exact particles used to build mass; needed to detect channel 0's
   * inside/above-rim provenance that the two-slot grid has already erased. */
  readonly particles: readonly { readonly position: readonly number[];
    readonly mass: number }[];
}): HybridNodeAlias3d {
  const { dimensions, origin, dx, mass, velocity, walls, particles } = input;
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (dimensions.some(value => !Number.isSafeInteger(value) || value < 7 || value > 51)
    || origin.length !== 3 || origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0
    || mass.length !== 2 * count || velocity.length !== 6 * count
    || !walls.openTop || particles.length === 0 || particles.length > 256
    || [0, 1, 2].some(axis =>
      !Number.isFinite(walls.min[axis]) || !Number.isFinite(walls.max[axis])
      || walls.min[axis] >= walls.max[axis])) {
    throw new RangeError('Invalid hybrid node geometry');
  }
  const nextMass = Float64Array.from(mass);
  const nextVelocity = Float64Array.from(velocity);
  const shared = new Uint8Array(count);
  const expectedMass = new Float64Array(mass.length);
  // Bit 1 = tank interior below rim, bit 2 = exterior above rim. Both map
  // to legacy channel 0, so their overlap near a solid face is inadmissible.
  const channel0Origin = new Uint8Array(count);
  for (const [index, particle] of particles.entries()) {
    if (particle.position.length !== 3
      || particle.position.some(value => !Number.isFinite(value))
      || !Number.isFinite(particle.mass) || particle.mass <= 0)
      throw new RangeError(`Invalid hybrid source particle ${index}`);
    const above = particle.position[1] > walls.max[1];
    const inside = !above && particle.position.every((value, axis) =>
      value >= walls.min[axis] && value <= walls.max[axis]);
    const channel = above || inside ? 0 : 1;
    const originBit = inside ? 1 : above ? 2 : 0;
    const grid = particle.position.map((value, axis) => (value - origin[axis]) / dx);
    const base = grid.map(value => Math.floor(value - 0.5));
    if (base.some((value, axis) => value < 0 || value + 2 >= dimensions[axis]))
      throw new RangeError(`Hybrid source particle ${index} left the full stencil`);
    const weights = grid.map((value, axis) => weight(value - base[axis]));
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
      for (let ox = 0; ox < 3; ox++) {
        const node = ((base[2] + oz) * dimensions[1] + base[1] + oy)
          * dimensions[0] + base[0] + ox;
        const contribution = particle.mass * weights[0][ox] * weights[1][oy]
          * weights[2][oz];
        if (contribution <= 0) continue;
        expectedMass[2 * node + channel] += contribution;
        channel0Origin[node] |= originBit;
      }
    }
  }
  let activeSharedNodes = 0, mixedSharedNodes = 0, activeSplitNodes = 0;
  for (let node = 0; node < count; node++) {
    const m0 = mass[2 * node], m1 = mass[2 * node + 1];
    if (!Number.isFinite(m0) || !Number.isFinite(m1) || m0 < 0 || m1 < 0)
      throw new RangeError('Invalid hybrid channel mass');
    const total = m0 + m1;
    if (!Number.isFinite(total)) throw new RangeError('Hybrid channel mass overflow');
    if (Math.abs(m0 - expectedMass[2 * node])
      > Math.max(1e-18, 1e-10 * expectedMass[2 * node])
      || Math.abs(m1 - expectedMass[2 * node + 1])
        > Math.max(1e-18, 1e-10 * expectedMass[2 * node + 1]))
      throw new RangeError('Hybrid P2G mass lacks matching particle provenance');
    for (let axis = 0; axis < 3; axis++) {
      const v0 = velocity[6 * node + axis], v1 = velocity[6 * node + 3 + axis];
      if (!Number.isFinite(v0) || !Number.isFinite(v1)
        || m0 === 0 && v0 !== 0 || m1 === 0 && v1 !== 0)
        throw new RangeError('Invalid hybrid channel velocity');
    }
    if (total === 0) continue;
    const x = node % dimensions[0];
    const y = Math.floor(node / dimensions[0]) % dimensions[1];
    const z = Math.floor(node / (dimensions[0] * dimensions[1]));
    const position = [origin[0] + x * dx, origin[1] + y * dx,
      origin[2] + z * dx];
    if (tankSolidSupportDistanceLinf3d(position, walls) <= 1.5 * dx + 1e-12) {
      if (channel0Origin[node] === 3)
        throw new RangeError('Legacy channel 0 straddles a physical tank face');
      activeSplitNodes++;
      continue;
    }
    shared[node] = 1;
    activeSharedNodes++;
    if (m0 > 0 && m1 > 0) mixedSharedNodes++;
    nextMass[2 * node] = total;
    nextMass[2 * node + 1] = 0;
    for (let axis = 0; axis < 3; axis++) {
      const v0 = velocity[6 * node + axis], v1 = velocity[6 * node + 3 + axis];
      const common = m0 / total * v0 + m1 / total * v1;
      if (!Number.isFinite(common)) throw new RangeError('Hybrid shared velocity overflow');
      nextVelocity[6 * node + axis] = common;
      nextVelocity[6 * node + 3 + axis] = 0;
    }
  }
  return { mass: nextMass, velocity: nextVelocity, shared,
    activeSharedNodes, mixedSharedNodes, activeSplitNodes };
}

const weight = (fraction: number) => [0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2, 0.5 * (fraction - 0.5) ** 2];

/** PIC gather follows the exact per-node alias selected before projection. */
export function gatherMpmHybridPic3d(input: {
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly position: readonly number[];
  readonly channel: 0 | 1;
  readonly shared: Uint8Array;
  readonly velocity: Float64Array;
}): readonly [number, number, number] {
  const { dimensions, origin, dx, position, channel, shared, velocity } = input;
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (position.length !== 3 || position.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || shared.length !== count
    || velocity.length !== 6 * count || (channel !== 0 && channel !== 1)) {
    throw new RangeError('Invalid hybrid PIC gather');
  }
  const grid = position.map((value, axis) => (value - origin[axis]) / dx);
  const base = grid.map(value => Math.floor(value - 0.5));
  if (base.some((value, axis) => value < 0 || value + 2 >= dimensions[axis]))
    throw new RangeError('Hybrid PIC particle left the full stencil');
  const weights = grid.map((value, axis) => weight(value - base[axis]));
  const result: [number, number, number] = [0, 0, 0];
  for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
    for (let ox = 0; ox < 3; ox++) {
      const node = ((base[2] + oz) * dimensions[1] + base[1] + oy)
        * dimensions[0] + base[0] + ox;
      const slot = 6 * node + (shared[node] ? 0 : 3 * channel);
      const w = weights[0][ox] * weights[1][oy] * weights[2][oz];
      for (let axis = 0; axis < 3; axis++) result[axis] += w * velocity[slot + axis];
    }
  }
  return result;
}
