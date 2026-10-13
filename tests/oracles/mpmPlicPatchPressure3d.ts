/** Bounded f64 projection on liquid patch DOFs. Face masses are prescribed:
 * their physical dual volumes remain to be established for PLIC cells. */
export interface PlicPressurePatch3d {
  /** Positive velocity points from firstCell to secondCell; null is air. */
  readonly firstCell: number | null;
  readonly secondCell: number | null;
  readonly areaSquareMetres: number;
  readonly massKg: number;
  readonly velocityMetresPerSecond: number;
}

export interface PlicPatchProjection3d {
  readonly velocityMetresPerSecond: Float64Array;
  readonly pressurePaByCell: Float64Array;
  readonly pressureImpulseByCellPascalSeconds: Float64Array;
  readonly integratedDivergenceBeforeCubicMetresPerSecond: Float64Array;
  readonly integratedDivergenceAfterCubicMetresPerSecond: Float64Array;
  readonly kineticEnergyBeforeJ: number;
  readonly kineticEnergyAfterJ: number;
  readonly pressureWorkJ: number;
  readonly pinnedNeumannComponents: number;
  readonly maximumFluxResidualCubicMetresPerSecond: number;
}

function validate(cellCount: number, patches: readonly PlicPressurePatch3d[]) {
  if (!Number.isSafeInteger(cellCount) || cellCount <= 0
    || !Array.isArray(patches)
    || patches.some(patch => !patch
      || patch.firstCell === null && patch.secondCell === null
      || patch.firstCell !== null && (!Number.isSafeInteger(patch.firstCell)
        || patch.firstCell < 0 || patch.firstCell >= cellCount)
      || patch.secondCell !== null && (!Number.isSafeInteger(patch.secondCell)
        || patch.secondCell < 0 || patch.secondCell >= cellCount)
      || patch.firstCell !== null && patch.firstCell === patch.secondCell
      || !Number.isFinite(patch.areaSquareMetres)
      || patch.areaSquareMetres <= 0
      || !Number.isFinite(patch.massKg) || patch.massKg <= 0
      || !Number.isFinite(patch.velocityMetresPerSecond)))
    throw new RangeError('Invalid PLIC pressure patch system');
}

export function plicPatchIntegratedDivergence3d(cellCount: number,
  patches: readonly PlicPressurePatch3d[],
  velocity: ArrayLike<number>): Float64Array {
  validate(cellCount, patches);
  if (velocity.length !== patches.length)
    throw new RangeError('Invalid PLIC patch velocity count');
  const divergence = new Float64Array(cellCount);
  patches.forEach((patch, index) => {
    const flux = patch.areaSquareMetres * velocity[index];
    if (!Number.isFinite(flux)
      || patch.areaSquareMetres !== 0 && velocity[index] !== 0
        && flux === 0)
      throw new RangeError('PLIC patch flux is unresolved');
    if (patch.firstCell !== null)
      divergence[patch.firstCell] += flux;
    if (patch.secondCell !== null)
      divergence[patch.secondCell] -= flux;
  });
  if (divergence.some(value => !Number.isFinite(value)))
    throw new RangeError('PLIC patch divergence overflow');
  return divergence;
}

export function plicPatchPressureTranspose3d(cellCount: number,
  patches: readonly PlicPressurePatch3d[],
  pressureImpulse: ArrayLike<number>): Float64Array {
  validate(cellCount, patches);
  if (pressureImpulse.length !== cellCount)
    throw new RangeError('Invalid PLIC pressure impulse count');
  const transpose = Float64Array.from(patches, patch => {
    const first = patch.firstCell === null ? 0
      : pressureImpulse[patch.firstCell];
    const second = patch.secondCell === null ? 0
      : pressureImpulse[patch.secondCell];
    return patch.areaSquareMetres * (first - second);
  });
  if (transpose.some(value => !Number.isFinite(value)))
    throw new RangeError('PLIC patch pressure transpose overflow');
  return transpose;
}

/** D M⁻¹ Dᵀ λ = D u; u' = u − M⁻¹Dᵀλ. Static geometry only. */
export function projectPlicPatches3d(input: {
  readonly cellCount: number;
  readonly patches: readonly PlicPressurePatch3d[];
  readonly dtSeconds: number;
}): PlicPatchProjection3d {
  const { cellCount, patches, dtSeconds } = input;
  validate(cellCount, patches);
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0)
    throw new RangeError('Invalid PLIC pressure time step');
  const initial = Float64Array.from(patches,
    patch => patch.velocityMetresPerSecond);
  const before = plicPatchIntegratedDivergence3d(cellCount,
    patches, initial);
  const matrix = Array.from({ length: cellCount }, () =>
    new Float64Array(cellCount));
  const parent = Int32Array.from({ length: cellCount }, (_, index) => index);
  const touchesAir = new Uint8Array(cellCount);
  const root = (start: number): number => {
    let index = start;
    while (parent[index] !== index) index = parent[index];
    return index;
  };
  for (const patch of patches) {
    const first = patch.firstCell, second = patch.secondCell;
    const stiffness = patch.areaSquareMetres ** 2 / patch.massKg;
    if (!Number.isFinite(stiffness) || stiffness <= 0)
      throw new RangeError('PLIC patch pressure stiffness is unresolved');
    if (first !== null) matrix[first][first] += stiffness;
    if (second !== null) matrix[second][second] += stiffness;
    if (first !== null && second !== null) {
      matrix[first][second] -= stiffness;
      matrix[second][first] -= stiffness;
      parent[root(second)] = root(first);
    } else touchesAir[(first ?? second)!] = 1;
  }
  const components = new Map<number, number[]>();
  for (let cell = 0; cell < cellCount; cell++) {
    const leader = root(cell);
    const members = components.get(leader) ?? [];
    members.push(cell);
    components.set(leader, members);
  }
  const rhs = Float64Array.from(before);
  let pinnedNeumannComponents = 0;
  for (const members of components.values()) {
    if (members.some(cell => touchesAir[cell])) continue;
    const total = members.reduce((sum, cell) => sum + before[cell], 0);
    const scale = members.reduce((sum, cell) => sum + Math.abs(before[cell]), 0);
    if (Math.abs(total) > Math.max(1e-12,
      64 * Number.EPSILON * scale))
      throw new RangeError('Incompatible PLIC Neumann component');
    const pinned = members[0];
    for (let row = 0; row < cellCount; row++) {
      matrix[row][pinned] = 0;
      matrix[pinned][row] = 0;
    }
    matrix[pinned][pinned] = 1;
    rhs[pinned] = 0;
    pinnedNeumannComponents++;
  }
  const work = matrix.map(row => Float64Array.from(row));
  const solved = Float64Array.from(rhs);
  for (let column = 0; column < cellCount; column++) {
    let pivot = column;
    for (let row = column + 1; row < cellCount; row++)
      if (Math.abs(work[row][column]) > Math.abs(work[pivot][column]))
        pivot = row;
    if (!(Math.abs(work[pivot][column]) > 0))
      throw new RangeError('Singular PLIC patch pressure system');
    if (pivot !== column) {
      [work[column], work[pivot]] = [work[pivot], work[column]];
      [solved[column], solved[pivot]] = [solved[pivot], solved[column]];
    }
    const diagonal = work[column][column];
    for (let row = column + 1; row < cellCount; row++) {
      const factor = work[row][column] / diagonal;
      if (factor === 0) continue;
      work[row][column] = 0;
      for (let next = column + 1; next < cellCount; next++)
        work[row][next] -= factor * work[column][next];
      solved[row] -= factor * solved[column];
    }
  }
  for (let row = cellCount - 1; row >= 0; row--) {
    for (let column = row + 1; column < cellCount; column++)
      solved[row] -= work[row][column] * solved[column];
    solved[row] /= work[row][row];
  }
  const transpose = plicPatchPressureTranspose3d(cellCount,
    patches, solved);
  const velocity = Float64Array.from(initial, (value, index) =>
    value - transpose[index] / patches[index].massKg);
  const after = plicPatchIntegratedDivergence3d(cellCount,
    patches, velocity);
  const pressurePaByCell = Float64Array.from(solved,
    value => -value / dtSeconds);
  const kineticEnergyBeforeJ = patches.reduce((sum, patch, index) => sum
    + 0.5 * patch.massKg * initial[index] ** 2, 0);
  const kineticEnergyAfterJ = patches.reduce((sum, patch, index) => sum
    + 0.5 * patch.massKg * velocity[index] ** 2, 0);
  const pressureWorkJ = solved.reduce((sum, value, cell) => sum
    + 0.5 * value * before[cell], 0);
  const maximumFluxResidualCubicMetresPerSecond = after.reduce((maximum,
    value) => Math.max(maximum, Math.abs(value)), 0);
  const initialScale = before.reduce((maximum, value) =>
    Math.max(maximum, Math.abs(value)), 0);
  if ([...matrix.flatMap(row => Array.from(row)), ...solved, ...velocity, ...pressurePaByCell,
    kineticEnergyBeforeJ, kineticEnergyAfterJ, pressureWorkJ,
    maximumFluxResidualCubicMetresPerSecond].some(value =>
    !Number.isFinite(value))
    || maximumFluxResidualCubicMetresPerSecond
      > Math.max(1e-12, initialScale * 1e-10)
    || kineticEnergyAfterJ > kineticEnergyBeforeJ + 1e-12
    || Math.abs(kineticEnergyBeforeJ - kineticEnergyAfterJ
      - pressureWorkJ) > Math.max(1e-12, 1e-9 * kineticEnergyBeforeJ))
    throw new RangeError('PLIC patch projection failed physical residual');
  return { velocityMetresPerSecond: velocity,
    pressurePaByCell,
    pressureImpulseByCellPascalSeconds: solved,
    integratedDivergenceBeforeCubicMetresPerSecond: before,
    integratedDivergenceAfterCubicMetresPerSecond: after,
    kineticEnergyBeforeJ, kineticEnergyAfterJ, pressureWorkJ,
    pinnedNeumannComponents, maximumFluxResidualCubicMetresPerSecond };
}
