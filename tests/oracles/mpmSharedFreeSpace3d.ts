export type TankWallBox3d = { readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number]; readonly openTop: boolean };

/** Minimum L-infinity distance from a node to the solid rectangles of an
 * open tank. A tensor-product support cube touches a face iff this is no
 * greater than its support radius. */
export function tankSolidSupportDistanceLinf3d(position: readonly number[],
  walls: TankWallBox3d): number {
  const supportDistanceToFace = (axis: number, face: number) => {
    let distance = Math.abs(position[axis] - face);
    for (let other = 0; other < 3; other++) if (other !== axis) {
      const beyond = Math.max(walls.min[other] - position[other],
        position[other] - walls.max[other], 0);
      distance = Math.max(distance, beyond);
    }
    return distance;
  };
  return Math.min(supportDistanceToFace(0, walls.min[0]),
    supportDistanceToFace(0, walls.max[0]),
    supportDistanceToFace(1, walls.min[1]),
    supportDistanceToFace(2, walls.min[2]),
    supportDistanceToFace(2, walls.max[2]));
}

/** Research-only merger of two P2G channels on nodes whose transfer support
 * is clear of every physical tank face. It refuses wall-near states rather
 * than silently using a common velocity through a solid boundary. */
export function mergeMpmFreeSpaceChannels3d(input: {
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly mass: Float64Array;
  readonly velocity: Float64Array;
  readonly walls: TankWallBox3d;
}): { readonly mass: Float64Array; readonly velocity: Float64Array;
  readonly minimumSolidClearance: number } {
  const { dimensions, origin, dx, mass, velocity, walls } = input;
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (dimensions.some(value => !Number.isSafeInteger(value) || value < 3)
    || origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || mass.length !== 2 * count
    || velocity.length !== 6 * count || !walls.openTop
    || [0, 1, 2].some(axis => !Number.isFinite(walls.min[axis])
      || !Number.isFinite(walls.max[axis]) || walls.min[axis] >= walls.max[axis])) {
    throw new RangeError('Invalid free-space channel merge geometry');
  }
  const sharedMass = new Float64Array(count);
  const sharedVelocity = new Float64Array(3 * count);
  let minimumSolidClearance = Infinity;
  for (let node = 0; node < count; node++) {
    const first = mass[2 * node], second = mass[2 * node + 1];
    if (!Number.isFinite(first) || !Number.isFinite(second)
      || first < 0 || second < 0) throw new RangeError('Invalid channel mass');
    const total = first + second;
    if (!Number.isFinite(total)) throw new RangeError('Channel mass overflow');
    sharedMass[node] = total;
    for (let axis = 0; axis < 3; axis++) {
      const v0 = velocity[6 * node + axis];
      const v1 = velocity[6 * node + 3 + axis];
      if (!Number.isFinite(v0) || !Number.isFinite(v1)
        || first === 0 && v0 !== 0 || second === 0 && v1 !== 0)
        throw new RangeError('Invalid channel velocity');
    }
    if (total === 0) continue;
    const x = node % dimensions[0];
    const y = Math.floor(node / dimensions[0]) % dimensions[1];
    const z = Math.floor(node / (dimensions[0] * dimensions[1]));
    const position = [origin[0] + x * dx, origin[1] + y * dx,
      origin[2] + z * dx];
    const clearance = tankSolidSupportDistanceLinf3d(position, walls);
    minimumSolidClearance = Math.min(minimumSolidClearance, clearance);
    if (clearance <= 1.5 * dx + 1e-12)
      throw new RangeError('Common channel support approaches a physical tank face');
    for (let axis = 0; axis < 3; axis++) {
      const v0 = velocity[6 * node + axis];
      const v1 = velocity[6 * node + 3 + axis];
      const common = first / total * v0 + second / total * v1;
      if (!Number.isFinite(common)) throw new RangeError('Shared velocity overflow');
      sharedVelocity[3 * node + axis] = common;
    }
  }
  return { mass: sharedMass, velocity: sharedVelocity, minimumSolidClearance };
}
