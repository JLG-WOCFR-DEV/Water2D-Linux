/** Bounded f64 plane-in-box geometry for a prescribed PLIC normal.
 * Coordinates and offsets are local to a cut cell, avoiding world-origin
 * cancellation. The normal is data supplied by a separate reconstruction. */
export interface PlicPlane3d {
  readonly normalUnit: readonly [number, number, number];
  /** Liquid occupies normalUnit · localPosition <= offsetMetres. */
  readonly offsetMetres: number;
  readonly reconstructedVolumeCubicMetres: number;
}

type Vec3 = readonly [number, number, number];
const factorial = [1, 1, 2, 6];

/** Exact uniform-box halfspace CDF in well-conditioned f64 cases.
 * Near-zero nonzero coefficients are refused rather than cancelled in the
 * inclusion-exclusion sum; exactly axis-aligned normals remain supported. */
export function plicWaterVolumeInBox3d(normal: Vec3, offsetMetres: number,
  lower: Vec3, upper: Vec3): number {
  if (normal.length !== 3 || lower.length !== 3 || upper.length !== 3
    || !Number.isFinite(offsetMetres)
    || normal.some(value => !Number.isFinite(value))
    || lower.some((value, axis) => !Number.isFinite(value)
      || !Number.isFinite(upper[axis]) || !(upper[axis] > value)))
    throw new RangeError('Invalid PLIC halfspace or box');
  const widths = lower.map((value, axis) => upper[axis] - value);
  const boxVolume = widths.reduce((product, width) => product * width, 1);
  if (!Number.isFinite(boxVolume) || boxVolume <= 0)
    throw new RangeError('Unresolved PLIC box capacity');
  const coefficients: number[] = [];
  let threshold = offsetMetres;
  for (let axis = 0; axis < 3; axis++) {
    threshold -= normal[axis] * lower[axis];
    const contribution = normal[axis] * widths[axis];
    if (contribution < 0) threshold -= contribution;
    if (contribution !== 0) coefficients.push(Math.abs(contribution));
  }
  if (!Number.isFinite(threshold) || coefficients.length === 0
    || coefficients.some(value => !Number.isFinite(value) || value <= 0))
    throw new RangeError('Unresolved PLIC plane coefficients');
  const largest = Math.max(...coefficients);
  if (Math.min(...coefficients) < largest * 1e-2)
    throw new RangeError('Ill-conditioned PLIC plane coefficients');
  const total = coefficients.reduce((sum, value) => sum + value, 0);
  if (threshold <= 0) return 0;
  if (threshold >= total) return boxVolume;
  const lowerTail = (distance: number): number => {
    let numerator = 0;
    for (let mask = 0; mask < 1 << coefficients.length; mask++) {
      let shifted = distance, parity = 0;
      for (let axis = 0; axis < coefficients.length; axis++)
        if (mask & 1 << axis) {
          shifted -= coefficients[axis];
          parity++;
        }
      if (shifted > 0)
        numerator += (parity % 2 ? -1 : 1)
          * shifted ** coefficients.length;
    }
    return numerator / (factorial[coefficients.length]
      * coefficients.reduce((product, value) => product * value, 1));
  };
  const fraction = threshold <= total / 2
    ? lowerTail(threshold) : 1 - lowerTail(total - threshold);
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1)
    throw new RangeError('Unresolved PLIC halfspace fraction');
  return fraction * boxVolume;
}

/** Find the unique plane offset giving the requested partial-cell volume.
 * Zero and full cells have no reconstructable interface and are refused. */
export function reconstructPlicPlane3d(widths: Vec3,
  volumeCubicMetres: number, normal: Vec3): PlicPlane3d {
  if (widths.length !== 3 || normal.length !== 3
    || widths.some(value => !Number.isFinite(value) || value <= 0)
    || normal.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid PLIC cell geometry or normal');
  const capacity = widths.reduce((product, width) => product * width, 1);
  const normalScale = Math.max(...normal.map(Math.abs));
  const reducedNormal = normal.map(value => value / normalScale);
  const magnitude = Math.hypot(...reducedNormal);
  if (!Number.isFinite(capacity) || capacity <= 0
    || !Number.isFinite(normalScale) || normalScale <= 0
    || !Number.isFinite(magnitude) || magnitude <= 0
    || !Number.isFinite(volumeCubicMetres)
    || volumeCubicMetres / capacity < 1e-6
    || volumeCubicMetres / capacity > 1 - 1e-6)
    throw new RangeError('PLIC requires a resolved partial cell');
  const normalUnit = reducedNormal.map(value => value / magnitude) as
    [number, number, number];
  let low = 0, high = 0;
  for (let axis = 0; axis < 3; axis++) {
    const projection = normalUnit[axis] * widths[axis];
    low += Math.min(0, projection);
    high += Math.max(0, projection);
  }
  const origin: Vec3 = [0, 0, 0];
  for (let iteration = 0; iteration < 80; iteration++) {
    const midpoint = (low + high) / 2;
    if (plicWaterVolumeInBox3d(normalUnit, midpoint,
      origin, widths) < volumeCubicMetres) low = midpoint;
    else high = midpoint;
  }
  const offsetMetres = (low + high) / 2;
  const reconstructedVolumeCubicMetres = plicWaterVolumeInBox3d(
    normalUnit, offsetMetres, origin, widths);
  if (Math.abs(reconstructedVolumeCubicMetres - volumeCubicMetres)
    > 1e-10 * capacity)
    throw new RangeError('PLIC plane fails to reproduce cell volume');
  return { normalUnit, offsetMetres, reconstructedVolumeCubicMetres };
}

/** Distance from a wet local point along a ray to the reconstructed plane.
 * Returns null when the ray is parallel, points away, starts in air or reaches
 * the cut-cell boundary first. This is geometry only: the pressure operator
 * must still establish wet face area and matching velocity mass. */
export function plicWetRayDistance3d(plane: PlicPlane3d,
  widths: Vec3, position: Vec3, direction: Vec3): number | null {
  if (!plane || plane.normalUnit?.length !== 3
    || !Number.isFinite(plane.offsetMetres)
    || plane.normalUnit.some(value => !Number.isFinite(value))
    || Math.abs(Math.hypot(...plane.normalUnit) - 1) > 1e-10
    || widths.length !== 3 || position.length !== 3
    || direction.length !== 3
    || widths.some((value, axis) => !Number.isFinite(value) || value <= 0
      || !Number.isFinite(position[axis]) || position[axis] < 0
      || position[axis] > value || !Number.isFinite(direction[axis])))
    throw new RangeError('Invalid PLIC ray or cell');
  const directionScale = Math.max(...direction.map(Math.abs));
  const reducedDirection = direction.map(value => value / directionScale);
  const magnitude = Math.hypot(...reducedDirection);
  if (!Number.isFinite(directionScale) || directionScale <= 0
    || !Number.isFinite(magnitude) || magnitude <= 0)
    throw new RangeError('Invalid PLIC ray direction');
  const unitDirection = reducedDirection.map(value => value / magnitude);
  const signed = plane.normalUnit.reduce((total, normal, axis) =>
    total + normal * position[axis], -plane.offsetMetres);
  if (!(signed < 0)) return null;
  const slope = plane.normalUnit.reduce((total, normal, axis) =>
    total + normal * unitDirection[axis], 0);
  if (!(slope > 0)) return null;
  const distance = -signed / slope;
  if (!Number.isFinite(distance) || !(distance > 0)) return null;
  const intersection = position.map((value, axis) => value
    + unitDirection[axis] * distance);
  return intersection.every((value, axis) =>
    value > 0 && value < widths[axis]) ? distance : null;
}
