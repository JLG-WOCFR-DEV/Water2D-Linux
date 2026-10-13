/** Bounded f64 reference transfer from water-bearing primal cells to the full
 * MAC dual lattices, including the half dual volumes at the domain boundary.
 * Each component has its own copy of the water mass. This is a finite-volume
 * bridge, not a Lagrangian particle sampler or the product GPU P2G/G2P.
 */
export interface CutCellMacTransfer2dInput {
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Physical water mass in each primal cell. */
  readonly cellMass: Float64Array;
  /** Exact water mass in the left/right half of each primal cell. */
  readonly leftMass: Float64Array;
  readonly rightMass: Float64Array;
  /** Exact water mass in the bottom/top half of each primal cell. */
  readonly bottomMass: Float64Array;
  readonly topMass: Float64Array;
  /** Interleaved cell-averaged x/y velocity. */
  readonly cellVelocity: Float64Array;
}

export interface CutCellMacTransfer2dResult {
  readonly xFaceMass: Float64Array;
  readonly yFaceMass: Float64Array;
  readonly xFaceVelocity: Float64Array;
  readonly yFaceVelocity: Float64Array;
  readonly waterMass: number;
  readonly massResidual: readonly [number, number];
  readonly momentumResidual: readonly [number, number];
  readonly faceKineticEnergy: number;
}

const finiteNonnegative = (value: number, label: string): number => {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label} must be finite and nonnegative`);
  return value;
};

function validate(input: CutCellMacTransfer2dInput): void {
  const { cellWidth: width, cellHeight: height } = input;
  const count = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 2 || height < 2 || width > 257 || height > 257
    || input.cellMass.length !== count || input.leftMass.length !== count
    || input.rightMass.length !== count || input.bottomMass.length !== count
    || input.topMass.length !== count || input.cellVelocity.length !== 2 * count) {
    throw new RangeError('Invalid cut-cell MAC transfer dimensions');
  }
  for (let i = 0; i < count; i++) {
    const mass = finiteNonnegative(input.cellMass[i], `cellMass[${i}]`);
    const left = finiteNonnegative(input.leftMass[i], `leftMass[${i}]`);
    const right = finiteNonnegative(input.rightMass[i], `rightMass[${i}]`);
    const bottom = finiteNonnegative(input.bottomMass[i], `bottomMass[${i}]`);
    const top = finiteNonnegative(input.topMass[i], `topMass[${i}]`);
    const tolerance = Math.max(1e-12, 1e-10 * mass);
    if (Math.abs(left + right - mass) > tolerance
      || Math.abs(bottom + top - mass) > tolerance) {
      throw new RangeError(`Cut-cell halves do not partition cell ${i}`);
    }
    if (!Number.isFinite(input.cellVelocity[2 * i])
      || !Number.isFinite(input.cellVelocity[2 * i + 1])) {
      throw new RangeError(`Non-finite cut-cell velocity at cell ${i}`);
    }
  }
}

export function scatterCutCellsToMacFaces2d(input: CutCellMacTransfer2dInput): CutCellMacTransfer2dResult {
  validate(input);
  const { cellWidth: width, cellHeight: height } = input;
  const xFaceMass = new Float64Array((width + 1) * height);
  const yFaceMass = new Float64Array(width * (height + 1));
  const xMomentum = new Float64Array(xFaceMass.length);
  const yMomentum = new Float64Array(yFaceMass.length);
  let waterMass = 0, cellPx = 0, cellPy = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const cell = y * width + x;
    const left = y * (width + 1) + x, right = left + 1;
    const bottom = y * width + x, top = bottom + width;
    const vx = input.cellVelocity[2 * cell], vy = input.cellVelocity[2 * cell + 1];
    const lm = input.leftMass[cell], rm = input.rightMass[cell];
    const bm = input.bottomMass[cell], tm = input.topMass[cell];
    xFaceMass[left] += lm; xMomentum[left] += lm * vx;
    xFaceMass[right] += rm; xMomentum[right] += rm * vx;
    yFaceMass[bottom] += bm; yMomentum[bottom] += bm * vy;
    yFaceMass[top] += tm; yMomentum[top] += tm * vy;
    waterMass += input.cellMass[cell];
    cellPx += input.cellMass[cell] * vx;
    cellPy += input.cellMass[cell] * vy;
  }
  const xFaceVelocity = new Float64Array(xFaceMass.length);
  const yFaceVelocity = new Float64Array(yFaceMass.length);
  let faceMassX = 0, faceMassY = 0, facePx = 0, facePy = 0;
  let faceKineticEnergy = 0;
  for (let i = 0; i < xFaceMass.length; i++) {
    const mass = xFaceMass[i];
    if (mass > 0) xFaceVelocity[i] = xMomentum[i] / mass;
    faceMassX += mass; facePx += xMomentum[i];
    faceKineticEnergy += 0.5 * mass * xFaceVelocity[i] ** 2;
  }
  for (let i = 0; i < yFaceMass.length; i++) {
    const mass = yFaceMass[i];
    if (mass > 0) yFaceVelocity[i] = yMomentum[i] / mass;
    faceMassY += mass; facePy += yMomentum[i];
    faceKineticEnergy += 0.5 * mass * yFaceVelocity[i] ** 2;
  }
  if (xFaceVelocity.some(value => !Number.isFinite(value))
    || yFaceVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Cut-cell MAC scatter velocity overflow');
  }
  return { xFaceMass, yFaceMass, xFaceVelocity, yFaceVelocity, waterMass,
    massResidual: [faceMassX - waterMass, faceMassY - waterMass],
    momentumResidual: [facePx - cellPx, facePy - cellPy], faceKineticEnergy };
}

/** PIC gather with the transpose of the exact half-cell mass partition. */
export function gatherMacFacesToCutCells2d(input: CutCellMacTransfer2dInput,
  transfer: CutCellMacTransfer2dResult,
  xFaceVelocity: Float64Array, yFaceVelocity: Float64Array) {
  validate(input);
  const { cellWidth: width, cellHeight: height } = input;
  if (xFaceVelocity.length !== (width + 1) * height
    || yFaceVelocity.length !== width * (height + 1)
    || transfer.xFaceMass.length !== xFaceVelocity.length
    || transfer.yFaceMass.length !== yFaceVelocity.length
    || xFaceVelocity.some(value => !Number.isFinite(value))
    || yFaceVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Invalid cut-cell MAC gather faces');
  }
  // Refuse a gather against a face-mass snapshot built from another geometry.
  const expectedX = new Float64Array(xFaceVelocity.length);
  const expectedY = new Float64Array(yFaceVelocity.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const cell = y * width + x;
    const left = y * (width + 1) + x, bottom = y * width + x;
    expectedX[left] += input.leftMass[cell];
    expectedX[left + 1] += input.rightMass[cell];
    expectedY[bottom] += input.bottomMass[cell];
    expectedY[bottom + width] += input.topMass[cell];
  }
  for (let i = 0; i < expectedX.length; i++) {
    if (!Number.isFinite(transfer.xFaceMass[i]) || transfer.xFaceMass[i] < 0
      || Math.abs(transfer.xFaceMass[i] - expectedX[i])
        > Math.max(1e-12, 1e-10 * expectedX[i])) {
      throw new RangeError('Cut-cell MAC gather uses a different x-face mass field');
    }
  }
  for (let i = 0; i < expectedY.length; i++) {
    if (!Number.isFinite(transfer.yFaceMass[i]) || transfer.yFaceMass[i] < 0
      || Math.abs(transfer.yFaceMass[i] - expectedY[i])
        > Math.max(1e-12, 1e-10 * expectedY[i])) {
      throw new RangeError('Cut-cell MAC gather uses a different y-face mass field');
    }
  }
  const cellVelocity = new Float64Array(input.cellVelocity.length);
  let cellPx = 0, cellPy = 0, facePx = 0, facePy = 0, cellKineticEnergy = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const cell = y * width + x, mass = input.cellMass[cell];
    if (mass <= 0) continue;
    const left = y * (width + 1) + x, right = left + 1;
    const bottom = y * width + x, top = bottom + width;
    const vx = (input.leftMass[cell] * xFaceVelocity[left]
      + input.rightMass[cell] * xFaceVelocity[right]) / mass;
    const vy = (input.bottomMass[cell] * yFaceVelocity[bottom]
      + input.topMass[cell] * yFaceVelocity[top]) / mass;
    cellVelocity[2 * cell] = vx; cellVelocity[2 * cell + 1] = vy;
    cellPx += mass * vx; cellPy += mass * vy;
    cellKineticEnergy += 0.5 * mass * (vx * vx + vy * vy);
  }
  for (let i = 0; i < xFaceVelocity.length; i++) facePx += transfer.xFaceMass[i] * xFaceVelocity[i];
  for (let i = 0; i < yFaceVelocity.length; i++) facePy += transfer.yFaceMass[i] * yFaceVelocity[i];
  if (cellVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Cut-cell MAC gather velocity overflow');
  }
  return { cellVelocity, momentumResidual: [cellPx - facePx, cellPy - facePy] as const,
    cellKineticEnergy };
}
