/** Bounded f64 pressure projection on the same kinetic DOFs used to evaluate
 * PLIC patch velocities. T maps kinetic velocities to patches; D integrates
 * their oriented liquid fluxes. No patch gets an invented independent mass. */
export interface PlicPatchTraceTerm3d {
  readonly dof: number;
  readonly weight: number;
}

export interface PlicTracedPressurePatch3d {
  readonly firstCell: number | null;
  readonly secondCell: number | null;
  readonly areaSquareMetres: number;
  readonly trace: readonly PlicPatchTraceTerm3d[];
}

export interface PlicPatchTraceProjection3d {
  readonly dofVelocityMetresPerSecond: Float64Array;
  readonly patchVelocityMetresPerSecond: Float64Array;
  readonly pressurePaByCell: Float64Array;
  readonly divergenceBeforeCubicMetresPerSecond: Float64Array;
  readonly divergenceAfterCubicMetresPerSecond: Float64Array;
  readonly energyBeforeJ: number;
  readonly energyAfterJ: number;
  readonly pressureWorkJ: number;
  readonly pressureRank: number;
  readonly maximumFluxResidualCubicMetresPerSecond: number;
}

/** Orthogonal projection of C = D T in the supplied kinetic mass metric.
 * The caller must prove that T is the actual P2G/APIC trace for a real
 * backend; this oracle only verifies the algebra and its bounded examples. */
export function projectPlicPatchTrace3d(input: {
  readonly cellCount: number;
  readonly dofMassKg: Float64Array;
  readonly dofVelocityMetresPerSecond: Float64Array;
  readonly patches: readonly PlicTracedPressurePatch3d[];
  readonly dtSeconds: number;
}): PlicPatchTraceProjection3d {
  const { cellCount, dofMassKg: mass, dofVelocityMetresPerSecond: initial,
    patches, dtSeconds } = input;
  if (!Number.isSafeInteger(cellCount) || cellCount <= 0
    || !(mass instanceof Float64Array) || !mass.length
    || !(initial instanceof Float64Array) || initial.length !== mass.length
    || mass.some(value => !Number.isFinite(value) || value <= 0)
    || initial.some(value => !Number.isFinite(value))
    || !Array.isArray(patches) || !Number.isFinite(dtSeconds)
    || dtSeconds <= 0)
    throw new RangeError('Invalid PLIC patch trace state');
  const parent = Int32Array.from({ length: cellCount }, (_, index) => index);
  const root = (start: number): number => {
    let index = start;
    while (parent[index] !== index) index = parent[index];
    return index;
  };
  for (const patch of patches) {
    if (!patch) throw new RangeError('Invalid PLIC traced pressure patch');
    const first = patch.firstCell, second = patch.secondCell;
    if (first === null && second === null
      || first !== null && (!Number.isSafeInteger(first)
        || first < 0 || first >= cellCount)
      || second !== null && (!Number.isSafeInteger(second)
        || second < 0 || second >= cellCount)
      || first !== null && first === second
      || !Number.isFinite(patch.areaSquareMetres)
      || patch.areaSquareMetres <= 0 || !Array.isArray(patch.trace)
      || !patch.trace.length
      || patch.trace.some((term: PlicPatchTraceTerm3d) => !Number.isSafeInteger(term.dof)
        || term.dof < 0 || term.dof >= mass.length
        || !Number.isFinite(term.weight)))
      throw new RangeError('Invalid PLIC traced pressure patch');
    if (first !== null && second !== null)
      parent[root(second)] = root(first);
  }
  // A slot shared across disconnected liquid components would create a
  // pressure connection across air or a solid even without a wet face.
  const componentByDof = new Int32Array(mass.length).fill(-1);
  for (const patch of patches) {
    const component = root((patch.firstCell ?? patch.secondCell)!);
    for (const term of patch.trace) {
      const prior = componentByDof[term.dof];
      if (prior >= 0 && prior !== component)
        throw new RangeError('PLIC trace aliases disconnected liquids');
      componentByDof[term.dof] = component;
    }
  }
  const traceVelocity = (candidate: Float64Array) =>
    Float64Array.from(patches, patch => patch.trace.reduce((sum: number, term: PlicPatchTraceTerm3d) =>
      sum + term.weight * candidate[term.dof], 0));
  const divergence = (velocity: Float64Array) => {
    const values = new Float64Array(cellCount);
    patches.forEach((patch, index) => {
      const flux = patch.areaSquareMetres * velocity[index];
      if (!Number.isFinite(flux)
        || patch.areaSquareMetres > 0 && velocity[index] !== 0
          && flux === 0)
        throw new RangeError('PLIC traced face flux is unresolved');
      if (patch.firstCell !== null) values[patch.firstCell] += flux;
      if (patch.secondCell !== null) values[patch.secondCell] -= flux;
    });
    if (values.some(value => !Number.isFinite(value)))
      throw new RangeError('PLIC traced divergence overflow');
    return values;
  };
  const rows = Array.from({ length: cellCount }, () =>
    new Float64Array(mass.length));
  const rowAssemblyAbsolute = Array.from({ length: cellCount }, () =>
    new Float64Array(mass.length));
  for (const patch of patches) for (const term of patch.trace) {
    const coefficient = patch.areaSquareMetres * term.weight;
    if (!Number.isFinite(coefficient)
      || term.weight !== 0 && coefficient === 0)
      throw new RangeError('PLIC trace coefficient is unresolved');
    if (patch.firstCell !== null) {
      rows[patch.firstCell][term.dof] += coefficient;
      rowAssemblyAbsolute[patch.firstCell][term.dof] += Math.abs(coefficient);
    }
    if (patch.secondCell !== null) {
      rows[patch.secondCell][term.dof] -= coefficient;
      rowAssemblyAbsolute[patch.secondCell][term.dof] += Math.abs(coefficient);
    }
  }
  const patchBefore = traceVelocity(initial);
  const before = divergence(patchBefore);
  const byRows = Float64Array.from(rows, row =>
    row.reduce((sum, coefficient, dof) =>
      sum + coefficient * initial[dof], 0));
  const scale = Math.max(1, ...before.map(Math.abs));
  if (before.some((value, cell) => Math.abs(value - byRows[cell])
    > 64 * Number.EPSILON * scale))
    throw new RangeError('PLIC patch trace and divergence disagree');
  const matrix = rows.map(first => Float64Array.from(rows, second =>
    first.reduce((sum, coefficient, dof) =>
      sum + coefficient * second[dof] / mass[dof], 0)));
  // Disconnected liquids need independent rank and residual scales. Symmetric
  // row normalization also avoids treating a heavy cell as a null pressure
  // mode merely because another cell has much greater mobility.
  const cellsByComponent = new Map<number, number[]>();
  for (let cell = 0; cell < cellCount; cell++) {
    const component = root(cell);
    const cells = cellsByComponent.get(component) ?? [];
    cells.push(cell);
    cellsByComponent.set(component, cells);
  }
  const roundoffByCell = new Float64Array(cellCount);
  patches.forEach((patch, index) => {
    const magnitude = Math.abs(patch.areaSquareMetres
      * patchBefore[index]);
    if (patch.firstCell !== null)
      roundoffByCell[patch.firstCell] += magnitude;
    if (patch.secondCell !== null)
      roundoffByCell[patch.secondCell] += magnitude;
  });
  const impulse = new Float64Array(cellCount);
  let pressureRank = 0;
  for (const cells of cellsByComponent.values()) {
    const size = cells.length;
    const diagonal = cells.map(cell => Math.sqrt(matrix[cell][cell]));
    const eigen = cells.map((cell, row) => Float64Array.from(cells,
      (other, column) => diagonal[row] && diagonal[column]
        ? matrix[cell][other] / diagonal[row] / diagonal[column] : 0));
    const basis = Array.from({ length: size }, (_, row) =>
      Float64Array.from({ length: size }, (_, column) =>
        row === column ? 1 : 0));
    let converged = false;
    for (let iteration = 0; iteration < 64 * size * size;
      iteration++) {
      let pivotRow = 0, pivotColumn = 0, largest = 0;
      for (let row = 0; row < size; row++)
        for (let column = row + 1; column < size; column++)
          if (Math.abs(eigen[row][column]) > largest) {
            largest = Math.abs(eigen[row][column]);
            pivotRow = row;
            pivotColumn = column;
          }
      const diagonalScale = Math.max(...eigen.map((row, index) =>
        Math.abs(row[index])));
      if (largest <= 64 * Number.EPSILON * diagonalScale) {
        converged = true;
        break;
      }
      const p = pivotRow, q = pivotColumn;
      const app = eigen[p][p], aqq = eigen[q][q], apq = eigen[p][q];
      const angle = 0.5 * Math.atan2(2 * apq, aqq - app);
      const cosine = Math.cos(angle), sine = Math.sin(angle);
      for (let row = 0; row < size; row++) {
        if (row === p || row === q) continue;
        const rp = eigen[row][p], rq = eigen[row][q];
        eigen[row][p] = eigen[p][row] = cosine * rp - sine * rq;
        eigen[row][q] = eigen[q][row] = sine * rp + cosine * rq;
      }
      eigen[p][p] = cosine ** 2 * app - 2 * cosine * sine * apq
        + sine ** 2 * aqq;
      eigen[q][q] = sine ** 2 * app + 2 * cosine * sine * apq
        + cosine ** 2 * aqq;
      eigen[p][q] = eigen[q][p] = 0;
      for (let row = 0; row < size; row++) {
        const vp = basis[row][p], vq = basis[row][q];
        basis[row][p] = cosine * vp - sine * vq;
        basis[row][q] = sine * vp + cosine * vq;
      }
    }
    if (!converged) throw new RangeError('PLIC pressure rank is unresolved');
    const spectrum = eigen.map((row, index) => row[index]);
    const maximumEigenvalue = Math.max(0, ...spectrum);
    const eigenTolerance = 256 * Number.EPSILON * size
      * maximumEigenvalue;
    if (spectrum.some(value => !Number.isFinite(value)
      || value < -eigenTolerance))
      throw new RangeError('PLIC pressure mobility is not positive semidefinite');
    const normalizedBefore = cells.map((cell, index) =>
      diagonal[index] ? before[cell] / diagonal[index] : before[cell]);
    const roundoff = 256 * Number.EPSILON * cells.reduce((sum, cell,
      index) => sum + roundoffByCell[cell]
        / (diagonal[index] || 1), 0);
    const normalizedImpulse = new Float64Array(size);
    for (let mode = 0; mode < size; mode++) {
      const coefficient = basis.reduce((sum, row, index) =>
        sum + row[mode] * normalizedBefore[index], 0);
      if (spectrum[mode] <= eigenTolerance) {
        // Gram formation can erase a tiny but independent trace direction.
        // Check the candidate null vector against C itself, column by column,
        // with an error bound tied to cancellation in that column.
        for (let dof = 0; dof < mass.length; dof++) {
          let trace = 0, assemblyMagnitude = 0;
          for (let index = 0; index < size; index++) {
            if (!diagonal[index]) continue;
            const term = basis[index][mode] * rows[cells[index]][dof]
              / diagonal[index] / Math.sqrt(mass[dof]);
            trace += term;
            assemblyMagnitude += Math.abs(basis[index][mode])
              * rowAssemblyAbsolute[cells[index]][dof]
              / diagonal[index] / Math.sqrt(mass[dof]);
          }
          if (Math.abs(trace) > 64 * Number.EPSILON * assemblyMagnitude)
            throw new RangeError('PLIC pressure rank is unresolved');
        }
        if (Math.abs(coefficient) > roundoff)
          throw new RangeError('PLIC pressure divergence is rank-incompatible');
        continue;
      }
      pressureRank++;
      const amplitude = coefficient / spectrum[mode];
      for (let index = 0; index < size; index++)
        normalizedImpulse[index] += basis[index][mode] * amplitude;
    }
    for (let index = 0; index < size; index++)
      impulse[cells[index]] = diagonal[index]
        ? normalizedImpulse[index] / diagonal[index] : 0;
  }
  const corrected = Float64Array.from(initial, (velocity, dof) =>
    velocity - rows.reduce((sum, row, cell) =>
      sum + row[dof] * impulse[cell], 0) / mass[dof]);
  const patchAfter = traceVelocity(corrected);
  const after = divergence(patchAfter);
  const energyBeforeJ = initial.reduce((sum, value, dof) =>
    sum + 0.5 * mass[dof] * value ** 2, 0);
  const energyAfterJ = corrected.reduce((sum, value, dof) =>
    sum + 0.5 * mass[dof] * value ** 2, 0);
  const pressureWorkJ = impulse.reduce((sum, value, cell) =>
    sum + 0.5 * value * before[cell], 0);
  const maximumFluxResidualCubicMetresPerSecond = after.reduce((maximum,
    value) => Math.max(maximum, Math.abs(value)), 0);
  const residualToleranceByComponent = new Map<number, number>();
  for (const [component, cells] of cellsByComponent) {
    const fluxScale = cells.reduce((maximum, cell) =>
      Math.max(maximum, Math.abs(before[cell])), 0);
    const roundoffScale = cells.reduce((sum, cell) =>
      sum + roundoffByCell[cell], 0);
    residualToleranceByComponent.set(component,
      Math.max(fluxScale * 1e-10,
        256 * Number.EPSILON * roundoffScale));
  }
  const pressurePaByCell = Float64Array.from(impulse,
    value => -value / dtSeconds);
  if ([...rows.flatMap(row => Array.from(row)),
    ...rowAssemblyAbsolute.flatMap(row => Array.from(row)),
    ...matrix.flatMap(row => Array.from(row)),
    ...patchBefore, ...patchAfter, ...corrected, ...pressurePaByCell,
    energyBeforeJ, energyAfterJ, pressureWorkJ,
    maximumFluxResidualCubicMetresPerSecond].some(value =>
    !Number.isFinite(value))
    || after.some((value, cell) => Math.abs(value)
      > residualToleranceByComponent.get(root(cell))!)
    || energyAfterJ > energyBeforeJ + 1e-12
    || Math.abs(energyBeforeJ - energyAfterJ - pressureWorkJ)
      > Math.max(1e-12, 1e-9 * energyBeforeJ))
    throw new RangeError('PLIC traced projection failed physical residual');
  return { dofVelocityMetresPerSecond: corrected,
    patchVelocityMetresPerSecond: patchAfter, pressurePaByCell,
    divergenceBeforeCubicMetresPerSecond: before,
    divergenceAfterCubicMetresPerSecond: after,
    energyBeforeJ, energyAfterJ, pressureWorkJ,
    pressureRank, maximumFluxResidualCubicMetresPerSecond };
}
