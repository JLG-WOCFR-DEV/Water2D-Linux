/** Bounded f64 exponential update for F' = L F over one accepted MPM step.
 * This is a research integrator, not a GPU kernel or a post-hoc J correction.
 */
export function advanceMpmDeformationExponential3d(
  affine: readonly number[], deformation: readonly number[], dt: number): number[] {
  if (affine.length !== 9 || deformation.length !== 9
    || affine.some(value => !Number.isFinite(value))
    || deformation.some(value => !Number.isFinite(value))
    || !Number.isFinite(dt) || dt <= 0) {
    throw new RangeError('Invalid 3D exponential deformation input');
  }
  const identity = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const multiply = (left: readonly number[], right: readonly number[]) => {
    const product = Array<number>(9).fill(0);
    for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
      for (let inner = 0; inner < 3; inner++) {
        product[3 * row + column] += left[3 * row + inner] * right[3 * inner + column];
      }
    }
    return product;
  };
  const scaled = affine.map(value => value * dt);
  const rowNorm = Math.max(...[0, 1, 2].map(row =>
    Math.abs(scaled[3 * row]) + Math.abs(scaled[3 * row + 1])
      + Math.abs(scaled[3 * row + 2])));
  if (!Number.isFinite(rowNorm)) throw new RangeError('Nonfinite deformation step');
  const squarings = rowNorm <= 0.5 ? 0 : Math.ceil(Math.log2(rowNorm / 0.5));
  if (squarings > 16) throw new RangeError('Deformation exponential exceeds bounded scale');
  const inverseScale = 2 ** -squarings;
  const small = scaled.map(value => value * inverseScale);
  let exponential = identity();
  let term = identity();
  for (let order = 1; order <= 24; order++) {
    term = multiply(term, small).map(value => value / order);
    for (let slot = 0; slot < 9; slot++) exponential[slot] += term[slot];
    if (Math.max(...term.map(Math.abs)) < 1e-16) break;
    if (order === 24) throw new RangeError('Deformation exponential did not converge');
  }
  for (let index = 0; index < squarings; index++) {
    exponential = multiply(exponential, exponential);
  }
  const updated = multiply(exponential, deformation);
  if (updated.some(value => !Number.isFinite(value))) {
    throw new RangeError('Nonfinite exponential deformation output');
  }
  return updated;
}
