/** Research-only normal-velocity continuity where the two transfer channels
 * meet at an aligned open rim outside the tank footprint. This is an internal
 * exchange: it must never contribute to the static wall reaction. */
export interface RimChannelConstraint3d {
  readonly first: number;
  readonly second: number;
  readonly massFirst: number;
  readonly massSecond: number;
}

export function makeRimChannelConstraints3d(input: {
  readonly nodeDimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly nodeMass: Float64Array;
  readonly walls: { readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number]; readonly openTop: boolean };
}): RimChannelConstraint3d[] {
  const { nodeDimensions: dimensions, origin, dx, nodeMass, walls } = input;
  const rimCoordinate = (walls.max[1] - origin[1]) / dx;
  const rimY = Math.round(rimCoordinate);
  if (!walls.openTop || Math.abs(rimCoordinate - rimY) > 1e-9
    || rimY < 1 || rimY >= dimensions[1] - 1
    || nodeMass.length !== 2 * dimensions[0] * dimensions[1] * dimensions[2]) {
    throw new RangeError('Rim channel prototype needs an aligned open rim and two channels');
  }
  const rows: RimChannelConstraint3d[] = [];
  for (let z = 0; z < dimensions[2]; z++) for (let x = 0; x < dimensions[0]; x++) {
    const px = origin[0] + x * dx, pz = origin[2] + z * dx;
    if (px >= walls.min[0] && px <= walls.max[0]
      && pz >= walls.min[2] && pz <= walls.max[2]) continue;
    const node = (z * dimensions[1] + rimY) * dimensions[0] + x;
    const firstSlot = 2 * node, secondSlot = firstSlot + 1;
    const massFirst = nodeMass[firstSlot], massSecond = nodeMass[secondSlot];
    if (massFirst <= 0 || massSecond <= 0) continue;
    rows.push({ first: 3 * firstSlot + 1, second: 3 * secondSlot + 1,
      massFirst, massSecond });
  }
  return rows;
}

/** Mass-orthogonal equality projection; returns impulse into channel 0.
 * Channel 1 receives the exact opposite impulse at each row. */
export function projectRimChannelVelocity3d(velocity: Float64Array,
  rows: readonly RimChannelConstraint3d[]): number {
  let impulseIntoFirst = 0;
  for (const row of rows) {
    const { first, second, massFirst: m0, massSecond: m1 } = row;
    const oldFirst = velocity[first], oldSecond = velocity[second];
    const common = (m0 * oldFirst + m1 * oldSecond) / (m0 + m1);
    velocity[first] = common;
    velocity[second] = common;
    impulseIntoFirst += m0 * (common - oldFirst);
  }
  return impulseIntoFirst;
}

export function maximumRimChannelVelocityJump3d(velocity: Float64Array,
  rows: readonly RimChannelConstraint3d[]): number {
  return rows.reduce((maximum, row) => Math.max(maximum,
    Math.abs(velocity[row.first] - velocity[row.second])), 0);
}
