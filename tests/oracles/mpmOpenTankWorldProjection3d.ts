/** Small f64 pressure oracle on one disjoint cut-cell partition of a cubic
 * world. The support-topology builder is used once for the entire world;
 * its volumes must never be summed across overlapping MPM node supports. */
import { openTankIntegratedDivergence3d,
  openTankPressureTranspose3d } from './mpmOpenTankFaceOperator3d';
import { openTankSupportTopology3d,
  type OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import type { TankWallBox3d } from './mpmSharedFreeSpace3d';

export function openTankWorldCells3d(worldMin: readonly [number, number, number],
  worldMax: readonly [number, number, number],
  walls: TankWallBox3d): OpenTankSupportTopology3d {
  const span = worldMax.map((value, axis) => value - worldMin[axis]);
  if (span.some(value => !Number.isFinite(value) || value <= 0)
    || span.some(value => Math.abs(value - span[0]) > 1e-12 * span[0])
    || [0, 1, 2].some(axis => !(worldMin[axis] < walls.min[axis]
      && walls.max[axis] < worldMax[axis])))
    throw new RangeError('Invalid cubic world around the open tank');
  const center = worldMin.map((value, axis) =>
    (value + worldMax[axis]) / 2);
  const topology = openTankSupportTopology3d(center, span[0] / 3, walls);
  const total = topology.cellVolumeCubicMetres.reduce((sum, volume) =>
    sum + volume, 0);
  if (Math.abs(total - span[0] ** 3) > 1e-10 * span[0] ** 3)
    throw new RangeError('Cut-cell volumes do not tile the cubic world');
  return topology;
}

export interface OpenTankWorldProjection3d {
  readonly faceVelocity: Float64Array;
  readonly faceMassKg: Float64Array;
  readonly pressurePa: Float64Array;
  readonly fluidDivergenceBeforeCubicMetresPerSecond: Float64Array;
  readonly fluidDivergenceAfterCubicMetresPerSecond: Float64Array;
  readonly kineticEnergyBeforeJ: number;
  readonly kineticEnergyAfterJ: number;
  readonly pressureWorkJ: number;
  readonly pinnedComponents: number;
  readonly maximumFluidFluxResidualCubicMetresPerSecond: number;
}

/** Solve D M⁻¹ Dᵀ λ = D u for the water cells; p = -λ/dt. A wet face has
 * mass ρ·area·distance: center-to-center between two wet cells, or wet
 * center-to-interface at a water-air face. Air pressure is zero at that
 * interface; solid faces have exactly zero normal velocity. The binary
 * occupancy is fixed: this is not an advected free-surface time step. */
export function projectOpenTankWorldFaces3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly fluidCell: Uint8Array;
  readonly initialFaceVelocity: Float64Array;
  readonly densityKgPerCubicMetre: number;
  readonly dtSeconds: number;
}): OpenTankWorldProjection3d {
  const { topology, fluidCell, initialFaceVelocity,
    densityKgPerCubicMetre: density, dtSeconds } = input;
  const cellCount = topology.cellVolumeCubicMetres.length;
  if (fluidCell.length !== cellCount || fluidCell.some(value => value > 1)
    || initialFaceVelocity.length !== topology.faces.length
    || initialFaceVelocity.some(value => !Number.isFinite(value))
    || !Number.isFinite(density) || density <= 0
    || !Number.isFinite(dtSeconds) || dtSeconds <= 0)
    throw new RangeError('Invalid disjoint-cell pressure input');
  const axisWidth = (cell: number, axis: 0 | 1 | 2) => {
    const [nx, ny] = topology.intervalDimensions;
    const coordinate = axis === 0 ? cell % nx
      : axis === 1 ? Math.floor(cell / nx) % ny
        : Math.floor(cell / (nx * ny));
    return topology.breaks[axis][coordinate + 1]
      - topology.breaks[axis][coordinate];
  };
  const faceMassKg = new Float64Array(topology.faces.length);
  topology.faces.forEach((face, index) => {
    if (!face.open && initialFaceVelocity[index] !== 0)
      throw new RangeError('Nonzero input velocity through a solid face');
    if (!face.open) return;
    const firstWet = fluidCell[face.firstCell] === 1;
    const secondWet = fluidCell[face.secondCell] === 1;
    if (!firstWet && !secondWet) {
      if (initialFaceVelocity[index] !== 0)
        throw new RangeError('Nonzero water velocity on a dry face');
      return;
    }
    const distance = firstWet && secondWet ? face.centerDistanceMetres
      : axisWidth(firstWet ? face.firstCell : face.secondCell, face.axis) / 2;
    const mass = density * face.areaSquareMetres
      * distance;
    if (!Number.isFinite(mass) || mass <= 0)
      throw new RangeError('Unresolved face mass');
    faceMassKg[index] = mass;
  });
  const before = openTankIntegratedDivergence3d(topology,
    initialFaceVelocity);
  const fluidIndices = Array.from(fluidCell, (value, index) =>
    value ? index : -1).filter(index => index >= 0);
  const local = new Int32Array(cellCount).fill(-1);
  fluidIndices.forEach((cell, index) => local[cell] = index);
  const matrix = Array.from({ length: fluidIndices.length }, () =>
    new Float64Array(fluidIndices.length));
  const rhs = Float64Array.from(fluidIndices, cell => before[cell]);
  const parent = Int32Array.from(fluidIndices, (_, index) => index);
  const root = (start: number): number => {
    let index = start;
    while (parent[index] !== index) index = parent[index];
    return index;
  };
  const touchesAir = new Uint8Array(fluidIndices.length);
  topology.faces.forEach((face, faceIndex) => {
    if (!face.open) return;
    const left = local[face.firstCell], right = local[face.secondCell];
    if (left < 0 && right < 0) return;
    const stiffness = face.areaSquareMetres ** 2
      / faceMassKg[faceIndex];
    if (!Number.isFinite(stiffness) || stiffness <= 0)
      throw new RangeError('Unresolved pressure stiffness');
    if (left >= 0) matrix[left][left] += stiffness;
    if (right >= 0) matrix[right][right] += stiffness;
    if (left >= 0 && right >= 0) {
      matrix[left][right] -= stiffness;
      matrix[right][left] -= stiffness;
      parent[root(right)] = root(left);
    } else touchesAir[left >= 0 ? left : right] = 1;
  });
  const components = new Map<number, number[]>();
  for (let index = 0; index < fluidIndices.length; index++) {
    const leader = root(index);
    const members = components.get(leader) ?? [];
    members.push(index);
    components.set(leader, members);
  }
  let pinnedComponents = 0;
  for (const members of components.values()) {
    if (members.some(index => touchesAir[index])) continue;
    const pinned = members[0];
    for (let row = 0; row < matrix.length; row++) {
      matrix[row][pinned] = 0;
      matrix[pinned][row] = 0;
    }
    matrix[pinned][pinned] = 1;
    rhs[pinned] = 0;
    pinnedComponents++;
  }
  // Bounded dense elimination with pivoting; physical residual is checked
  // after the correction, including each pinned compatibility equation.
  const work = matrix.map(row => Float64Array.from(row));
  const solved = Float64Array.from(rhs);
  for (let column = 0; column < solved.length; column++) {
    let pivot = column;
    for (let row = column + 1; row < solved.length; row++)
      if (Math.abs(work[row][column]) > Math.abs(work[pivot][column]))
        pivot = row;
    if (!(Math.abs(work[pivot][column]) > 0))
      throw new RangeError('Singular disjoint-cell pressure system');
    if (pivot !== column) {
      [work[column], work[pivot]] = [work[pivot], work[column]];
      [solved[column], solved[pivot]] = [solved[pivot], solved[column]];
    }
    const diagonal = work[column][column];
    for (let row = column + 1; row < solved.length; row++) {
      const factor = work[row][column] / diagonal;
      if (factor === 0) continue;
      work[row][column] = 0;
      for (let next = column + 1; next < solved.length; next++)
        work[row][next] -= factor * work[column][next];
      solved[row] -= factor * solved[column];
    }
  }
  for (let row = solved.length - 1; row >= 0; row--) {
    for (let column = row + 1; column < solved.length; column++)
      solved[row] -= work[row][column] * solved[column];
    solved[row] /= work[row][row];
  }
  const pressureImpulse = new Float64Array(cellCount);
  const pressurePa = new Float64Array(cellCount);
  fluidIndices.forEach((cell, index) => {
    pressureImpulse[cell] = solved[index];
    pressurePa[cell] = -solved[index] / dtSeconds;
  });
  const transpose = openTankPressureTranspose3d(topology, pressureImpulse);
  const faceVelocity = Float64Array.from(initialFaceVelocity);
  let kineticEnergyBeforeJ = 0, kineticEnergyAfterJ = 0;
  topology.faces.forEach((face, index) => {
    if (!faceMassKg[index]) return;
    faceVelocity[index] -= transpose[index] / faceMassKg[index];
    kineticEnergyBeforeJ += 0.5 * faceMassKg[index]
      * initialFaceVelocity[index] ** 2;
    kineticEnergyAfterJ += 0.5 * faceMassKg[index]
      * faceVelocity[index] ** 2;
  });
  const after = openTankIntegratedDivergence3d(topology, faceVelocity);
  const maximumFluidFluxResidualCubicMetresPerSecond = fluidIndices.reduce(
    (maximum, cell) => Math.max(maximum, Math.abs(after[cell])), 0);
  const initialScale = fluidIndices.reduce((maximum, cell) =>
    Math.max(maximum, Math.abs(before[cell])), 0);
  const pressureWorkJ = fluidIndices.reduce((sum, cell) => sum
    + 0.5 * pressureImpulse[cell] * before[cell], 0);
  if ([...solved, ...pressurePa, ...faceVelocity, kineticEnergyBeforeJ,
    kineticEnergyAfterJ, pressureWorkJ,
    maximumFluidFluxResidualCubicMetresPerSecond].some(value =>
    !Number.isFinite(value))
    || maximumFluidFluxResidualCubicMetresPerSecond
      > Math.max(1e-12, initialScale * 1e-10)
    || kineticEnergyAfterJ > kineticEnergyBeforeJ + 1e-12
    || Math.abs(kineticEnergyBeforeJ - kineticEnergyAfterJ
      - pressureWorkJ) > Math.max(1e-12, 1e-9 * kineticEnergyBeforeJ))
    throw new RangeError('Disjoint-cell projection failed its physical residual');
  return { faceVelocity, faceMassKg, pressurePa,
    fluidDivergenceBeforeCubicMetresPerSecond: before,
    fluidDivergenceAfterCubicMetresPerSecond: after,
    kineticEnergyBeforeJ, kineticEnergyAfterJ, pressureWorkJ,
    pinnedComponents, maximumFluidFluxResidualCubicMetresPerSecond };
}
