/** Exact connected components of an open cube support cut by the five
 * rectangular solid faces of an axis-aligned, open-top tank. This describes
 * domain topology only: it has no fluid occupancy or flux conductance. */
import { tankSolidSupportDistanceLinf3d,
  type TankWallBox3d } from './mpmSharedFreeSpace3d';

export interface OpenTankSupportTopology3d {
  readonly walls: TankWallBox3d;
  readonly breaks: readonly (readonly number[])[];
  readonly componentByCell: Int8Array;
  readonly intervalDimensions: readonly [number, number, number];
  readonly componentCount: number;
  readonly cellVolumeCubicMetres: Float64Array;
  readonly faces: readonly OpenTankSupportFace3d[];
}

export interface OpenTankSupportFace3d {
  readonly firstCell: number;
  readonly secondCell: number;
  readonly axis: 0 | 1 | 2;
  readonly plane: number;
  readonly areaSquareMetres: number;
  readonly centerDistanceMetres: number;
  readonly open: boolean;
  readonly conductanceMetres: number;
}

const cellIndex = (x: number, y: number, z: number,
  dimensions: readonly [number, number, number]) =>
  (z * dimensions[1] + y) * dimensions[0] + x;

export function openTankSupportTopology3d(center: readonly number[],
  dx: number, walls: TankWallBox3d): OpenTankSupportTopology3d {
  if (center.length !== 3 || center.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || !walls.openTop
    || [0, 1, 2].some(axis => !Number.isFinite(walls.min[axis])
      || !Number.isFinite(walls.max[axis]) || walls.min[axis] >= walls.max[axis]))
    throw new RangeError('Invalid open-tank support geometry');
  const radius = 1.5 * dx;
  const breaks = center.map((value, axis) => {
    const low = value - radius, high = value + radius;
    if (!Number.isFinite(low) || !Number.isFinite(high) || !(low < high))
      throw new RangeError('Open-tank support cube overflow');
    return [low, walls.min[axis], walls.max[axis], high]
      .filter(point => point >= low && point <= high)
      .sort((left, right) => left - right)
      .filter((point, index, sorted) => index === 0 || point > sorted[index - 1]);
  });
  const dimensions = breaks.map(axis => axis.length - 1) as
    [number, number, number];
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  const parent = Array.from({ length: count }, (_, index) => index);
  const cellVolumeCubicMetres = new Float64Array(count);
  const faces: OpenTankSupportFace3d[] = [];
  const root = (index: number): number => {
    while (parent[index] !== index) index = parent[index];
    return index;
  };
  const blocked = (axis: number, plane: number,
    indices: readonly number[]) => {
    if (axis === 1 && plane === walls.max[1]) return false;
    if (plane !== walls.min[axis] && plane !== walls.max[axis]) return false;
    return [0, 1, 2].every(other => other === axis
      || breaks[other][indices[other]] >= walls.min[other]
        && breaks[other][indices[other] + 1] <= walls.max[other]);
  };
  for (let z = 0; z < dimensions[2]; z++) {
    for (let y = 0; y < dimensions[1]; y++) {
      for (let x = 0; x < dimensions[0]; x++) {
        const indices = [x, y, z];
        const first = cellIndex(x, y, z, dimensions);
        const volume = indices.reduce((product, index, axis) => product
          * (breaks[axis][index + 1] - breaks[axis][index]), 1);
        if (!Number.isFinite(volume) || volume <= 0)
          throw new RangeError('Open-tank support cell is not resolved');
        cellVolumeCubicMetres[first] = volume;
        for (let axis = 0; axis < 3; axis++) {
          if (indices[axis] + 1 >= dimensions[axis]) continue;
          const next = [...indices]; next[axis]++;
          const plane = breaks[axis][indices[axis] + 1];
          const second = cellIndex(next[0], next[1], next[2], dimensions);
          const areaSquareMetres = [0, 1, 2].filter(other => other !== axis)
            .reduce((area, other) => area * (breaks[other][indices[other] + 1]
              - breaks[other][indices[other]]), 1);
          const centerDistanceMetres = (breaks[axis][indices[axis] + 2]
            - breaks[axis][indices[axis]]) / 2;
          if (!Number.isFinite(areaSquareMetres) || areaSquareMetres <= 0
            || !Number.isFinite(centerDistanceMetres)
            || centerDistanceMetres <= 0)
            throw new RangeError('Open-tank face patch is not resolved');
          const open = !blocked(axis, plane, indices);
          const conductanceMetres = open
            ? areaSquareMetres / centerDistanceMetres : 0;
          if (!Number.isFinite(conductanceMetres)
            || open && conductanceMetres <= 0)
            throw new RangeError('Open-tank face conductance is not resolved');
          faces.push({ firstCell: first, secondCell: second,
            axis: axis as 0 | 1 | 2, plane, areaSquareMetres,
            centerDistanceMetres, open,
            conductanceMetres });
          if (open) parent[root(second)] = root(first);
        }
      }
    }
  }
  const componentByCell = new Int8Array(count);
  const labels = new Map<number, number>();
  for (let cell = 0; cell < count; cell++) {
    const leader = root(cell);
    if (!labels.has(leader)) labels.set(leader, labels.size);
    componentByCell[cell] = labels.get(leader)!;
  }
  return { walls, breaks, componentByCell, intervalDimensions: dimensions,
    componentCount: labels.size, cellVolumeCubicMetres, faces };
}

export function openTankSupportCell3d(topology: OpenTankSupportTopology3d,
  position: readonly number[]): number {
  if (position.length !== 3 || position.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid support query position');
  const indices = position.map((value, axis) => {
    const points = topology.breaks[axis];
    if (value <= points[0] || value >= points[points.length - 1])
      throw new RangeError('Query point lies outside nodal support');
    for (let index = 0; index < points.length - 1; index++)
      if (value < points[index + 1] || index === points.length - 2)
        return index;
    throw new RangeError('Degenerate support intervals');
  });
  if (tankSolidSupportDistanceLinf3d(position, topology.walls) === 0)
    throw new RangeError('Query point lies on a solid face');
  return cellIndex(indices[0], indices[1], indices[2],
    topology.intervalDimensions);
}

export function openTankSupportComponent3d(topology: OpenTankSupportTopology3d,
  position: readonly number[]): number {
  return topology.componentByCell[openTankSupportCell3d(topology, position)];
}
