/** Experimental mass-metric no-flux constraint at the tank's actual planes. */
export interface TankFaceConstraint3d {
  readonly axis: 0 | 1 | 2;
  readonly indices: readonly number[];
  readonly weights: readonly number[];
}

export function makeTankFaceConstraints3d(input: {
  readonly nodeDimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly channels: 1 | 2;
  readonly walls: { readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number]; readonly openTop: boolean };
}): TankFaceConstraint3d[] {
  const { nodeDimensions: dimensions, origin, dx, channels, walls } = input;
  const rows: TankFaceConstraint3d[] = [];
  const occupied = new Set<number>();
  const node = (x: number, y: number, z: number) => (z * dimensions[1] + y) * dimensions[0] + x;
  for (let axis = 0 as 0 | 1 | 2; axis < 3; axis = (axis + 1) as 0 | 1 | 2) {
    for (const side of ['min', 'max'] as const) {
      if (axis === 1 && side === 'max' && walls.openTop) continue;
      const coordinate = (walls[side][axis] - origin[axis]) / dx;
      const lower = Math.floor(coordinate + 1e-10);
      const fraction = Math.abs(coordinate - lower) < 1e-10 ? 0 : coordinate - lower;
      if (lower < 0 || lower + (fraction > 0 ? 1 : 0) >= dimensions[axis]) {
        throw new RangeError('Tank face outside the nodal grid');
      }
      for (let z = 0; z < dimensions[2]; z++) for (let y = 0; y < dimensions[1]; y++)
        for (let x = 0; x < dimensions[0]; x++) {
          const coordinates = [x, y, z];
          if (coordinates[axis] !== lower) continue;
          const position = coordinates.map((index, component) => origin[component] + index * dx);
          const active = axis === 1
            ? [0, 2].every(other => position[other] >= walls.min[other] - 1e-10
              && position[other] <= walls.max[other] + 1e-10)
            : position[1] >= walls.min[1] - 1e-10
              && (walls.openTop ? position[1] < walls.max[1] - 1e-10
                : position[1] <= walls.max[1] + 1e-10);
          if (!active) continue;
          const next = [...coordinates]; next[axis]++;
          for (let channel = 0; channel < channels; channel++) {
            const first = 3 * (node(x, y, z) * channels + channel) + axis;
            const second = 3 * (node(next[0], next[1], next[2]) * channels + channel) + axis;
            const indices = fraction === 0 ? [first] : [first, second];
            const weights = fraction === 0 ? [1] : [1 - fraction, fraction];
            for (const index of indices) {
              if (occupied.has(index)) throw new RangeError('Overlapping tank face constraints');
              occupied.add(index);
            }
            rows.push({ axis, indices, weights });
          }
        }
    }
  }
  return rows;
}

/** In-place mass-orthogonal projection; returns the fluid's wall impulse. */
export function projectTankFaceVelocity3d(velocity: Float64Array, nodeMass: Float64Array,
  rows: readonly TankFaceConstraint3d[]): [number, number, number] {
  const impulse: [number, number, number] = [0, 0, 0];
  for (const row of rows) {
    let normal = 0, denominator = 0, activeWeight = 0;
    for (let i = 0; i < row.indices.length; i++) {
      const index = row.indices[i], mass = nodeMass[Math.floor(index / 3)];
      if (mass <= 0) continue;
      const weight = row.weights[i];
      normal += weight * velocity[index];
      denominator += weight * weight / mass;
      activeWeight += weight;
    }
    if (denominator === 0) continue;
    const multiplier = normal / denominator;
    for (let i = 0; i < row.indices.length; i++) {
      const index = row.indices[i], mass = nodeMass[Math.floor(index / 3)];
      if (mass > 0) velocity[index] -= multiplier * row.weights[i] / mass;
    }
    impulse[row.axis] -= multiplier * activeWeight;
  }
  return impulse;
}

export function maximumTankFaceNormalVelocity3d(velocity: Float64Array,
  rows: readonly TankFaceConstraint3d[]): number {
  let maximum = 0;
  for (const row of rows) {
    const normal = row.indices.reduce((sum, index, i) =>
      sum + row.weights[i] * velocity[index], 0);
    maximum = Math.max(maximum, Math.abs(normal));
  }
  return maximum;
}
