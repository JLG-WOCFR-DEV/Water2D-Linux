/** Exact planar liquid area on one rectangular cell face. The liquid is
 * n·x <= offset in cell-local coordinates; this is geometry, not a pressure
 * occupancy rule. */
export interface PlicFacePlane3d {
  readonly normalUnit: readonly [number, number, number];
  readonly offsetMetres: number;
}

type Point2 = readonly [number, number];

interface FaceClip3d {
  readonly plane: PlicFacePlane3d;
  readonly widths: readonly [number, number, number];
  readonly side: 'min' | 'max';
  readonly phase: 'water' | 'air';
}

function faceGeometryForClips3d(clips: readonly FaceClip3d[],
  referenceWidths: readonly [number, number, number],
  axis: 0 | 1 | 2, strictSigns = false): {
    readonly areaSquareMetres: number;
    readonly centroid: Point2 | null;
  } {
  if (![0, 1, 2].includes(axis) || clips.length > 2
    || referenceWidths?.length !== 3
    || referenceWidths.some(value => !Number.isFinite(value) || value <= 0)
    || clips.some(({ plane, widths, side, phase }) => !plane
      || plane.normalUnit?.length !== 3
      || plane.normalUnit.some(value => !Number.isFinite(value))
      || !Number.isFinite(plane.offsetMetres)
      || Math.abs(Math.hypot(...plane.normalUnit) - 1) > 1e-10
      || widths?.length !== 3
      || widths.some(value => !Number.isFinite(value) || value <= 0)
      || side !== 'min' && side !== 'max'
      || phase !== 'water' && phase !== 'air'))
    throw new RangeError('Invalid PLIC wet-face geometry');
  const other = [0, 1, 2].filter(index => index !== axis);
  const [uAxis, vAxis] = other;
  const u = referenceWidths[uAxis], v = referenceWidths[vAxis];
  if (clips.some(clip => clip.widths[uAxis] !== u || clip.widths[vAxis] !== v))
    throw new RangeError('PLIC wet-face patches do not coincide');
  const capacity = u * v;
  if (!Number.isFinite(capacity) || capacity <= 0)
    throw new RangeError('PLIC wet-face capacity is unresolved');
  let polygon: Point2[] = [[0, 0], [u, 0], [u, v], [0, v]];
  for (const { plane, widths, side, phase } of clips) {
    if (!polygon.length) break;
    const fixed = side === 'max' ? widths[axis] : 0;
    const signed = ([x, y]: Point2): number => {
      const coordinates = [fixed, x, y];
      const axes = [axis, uAxis, vAxis];
      const terms = coordinates.map((value, index) =>
        plane.normalUnit[axes[index]] * value);
      if (terms.some((value, index) => coordinates[index] !== 0
        && plane.normalUnit[axes[index]] !== 0 && value === 0))
        throw new RangeError('PLIC wet-face product underflow is unresolved');
      // Subtract the normal-coordinate offset first. Summing a tiny
      // tangential term into a unit-scale value can otherwise erase it.
      let distance = terms[0], residual = 0;
      for (const term of [-plane.offsetMetres, terms[1], terms[2]]) {
        const next = distance + term;
        if (strictSigns && Number.isFinite(next)) {
          const restored = next - distance;
          residual += (distance - (next - restored)) + (term - restored);
        }
        distance = next;
      }
      if (strictSigns && distance === 0 && residual !== 0)
        throw new RangeError('PLIC face sign cancellation is unresolved');
      return phase === 'water' ? distance : -distance;
    };
    const signs = polygon.map(signed);
    if (signs.some(value => !Number.isFinite(value)))
      throw new RangeError('PLIC wet-face intersection is unresolved');
    if (signs.every(value => value === 0))
      throw new RangeError('PLIC interface coincides with the whole face');
    if (signs.every(value => value <= 0)) continue;
    if (signs.every(value => value >= 0))
      return { areaSquareMetres: 0, centroid: null };
    const clipped: Point2[] = [];
    for (let index = 0; index < polygon.length; index++) {
      const start = polygon[index], end = polygon[(index + 1) % polygon.length];
      const startSigned = signs[index], endSigned = signs[(index + 1) % polygon.length];
      const startWet = startSigned <= 0, endWet = endSigned <= 0;
      if (startWet !== endWet) {
        const fromEnd = Math.abs(startSigned) > Math.abs(endSigned);
        const near = fromEnd ? end : start;
        const far = fromEnd ? start : end;
        const nearSigned = fromEnd ? endSigned : startSigned;
        const farSigned = fromEnd ? startSigned : endSigned;
        const divisor = nearSigned - farSigned;
        const fraction = nearSigned / divisor;
        if (!Number.isFinite(divisor) || divisor === 0
          || !Number.isFinite(fraction) || fraction < 0 || fraction > 1
          || nearSigned !== 0 && fraction === 0)
          throw new RangeError('PLIC wet-face edge crossing is unresolved');
        const crossing: Point2 = [
          near[0] + fraction * (far[0] - near[0]),
          near[1] + fraction * (far[1] - near[1]),
        ];
        if (strictSigns && fraction > 0 && fraction < 1
          && [0, 1].some(coordinate =>
            near[coordinate] !== far[coordinate]
            && (crossing[coordinate] === near[coordinate]
              || crossing[coordinate] === far[coordinate])))
          throw new RangeError('PLIC face crossing rounds to an endpoint');
        if (strictSigns && fraction > 0 && fraction < 1
          && [0, 1].some(coordinate => {
            const span = far[coordinate] - near[coordinate];
            if (span === 0) return false;
            const intended = fraction * span;
            const realized = crossing[coordinate] - near[coordinate];
            return intended === 0 || !Number.isFinite(realized)
              || Math.abs(realized / intended - 1) > 1e-10;
          }))
          throw new RangeError('PLIC face crossing displacement is unresolved');
        clipped.push(crossing);
      }
      if (endWet) clipped.push(end);
    }
    polygon = clipped;
  }
  let twiceArea = 0;
  const triangles: { area: number; first: Point2; second: Point2 }[] = [];
  const anchor = polygon[0];
  for (let index = 1; index + 1 < polygon.length; index++) {
    const first = polygon[index], second = polygon[index + 1];
    const ax = first[0] - anchor[0], ay = first[1] - anchor[1];
    const bx = second[0] - anchor[0], by = second[1] - anchor[1];
    const positive = ax * by, negative = ay * bx;
    if (ax !== 0 && by !== 0 && positive === 0
      || ay !== 0 && bx !== 0 && negative === 0)
      throw new RangeError('PLIC wet-face triangle underflow is unresolved');
    const signedTwiceArea = positive - negative;
    const triangleArea = Math.abs(signedTwiceArea) / 2;
    if (signedTwiceArea !== 0 && triangleArea === 0)
      throw new RangeError('PLIC wet-face triangle area is unresolved');
    twiceArea += signedTwiceArea;
    if (triangleArea > 0) triangles.push({ area: triangleArea,
      first, second });
  }
  const area = Math.abs(twiceArea) / 2;
  if (!Number.isFinite(area) || area < 0 || area > capacity
    || twiceArea !== 0 && area === 0)
    throw new RangeError('PLIC wet-face area is unresolved');
  if (area === 0) return { areaSquareMetres: 0, centroid: null };
  const triangleTotal = triangles.reduce((total, triangle) =>
    total + triangle.area, 0);
  if (!Number.isFinite(triangleTotal) || !(triangleTotal > 0)
    || Math.abs(triangleTotal - area)
      > 64 * Number.EPSILON * triangleTotal)
    throw new RangeError('PLIC wet-face moment is unresolved');
  const centroid = [0, 1].map(coordinate => {
    const minimum = Math.min(...polygon.map(point => point[coordinate]));
    const span = Math.max(...polygon.map(point => point[coordinate]))
      - minimum;
    if (span === 0) return minimum;
    const normalized = (point: Point2) =>
      (point[coordinate] - minimum) / span;
    const relative = triangles.reduce((total, triangle) => {
      const weight = triangle.area / triangleTotal;
      if (triangle.area !== 0 && weight === 0)
        throw new RangeError('PLIC wet-face moment underflow is unresolved');
      return total + weight * (normalized(anchor)
        + normalized(triangle.first) + normalized(triangle.second)) / 3;
    }, 0);
    const offset = relative * span;
    if (relative > 0 && offset === 0)
      throw new RangeError('PLIC wet-face centroid underflow is unresolved');
    return minimum + offset;
  }) as [number, number];
  if (centroid.some((value, coordinate) => !Number.isFinite(value)
    || value < 0 || value > [u, v][coordinate]))
    throw new RangeError('PLIC wet-face centroid is unresolved');
  return { areaSquareMetres: area, centroid };
}

function faceAreaForClips3d(clips: readonly FaceClip3d[],
  referenceWidths: readonly [number, number, number],
  axis: 0 | 1 | 2): number {
  return faceGeometryForClips3d(clips, referenceWidths, axis)
    .areaSquareMetres;
}

export function plicWetFaceArea3d(plane: PlicFacePlane3d,
  widths: readonly [number, number, number], axis: 0 | 1 | 2,
  side: 'min' | 'max'): number {
  return faceAreaForClips3d([{ plane, widths, side, phase: 'water' }],
    widths, axis);
}

export interface PlicWetFaceGeometry3d {
  readonly areaSquareMetres: number;
  /** Cell-local centroid; null for a dry face. */
  readonly centroidLocalMetres: readonly [number, number, number] | null;
}

export function plicWetFaceGeometry3d(plane: PlicFacePlane3d,
  widths: readonly [number, number, number], axis: 0 | 1 | 2,
  side: 'min' | 'max'): PlicWetFaceGeometry3d {
  const geometry = faceGeometryForClips3d([{
    plane, widths, side, phase: 'water',
  }], widths, axis, true);
  if (!geometry.centroid) return { areaSquareMetres: 0,
    centroidLocalMetres: null };
  const [uAxis, vAxis] = [0, 1, 2].filter(index => index !== axis);
  const centroid: [number, number, number] = [0, 0, 0];
  centroid[axis] = side === 'max' ? widths[axis] : 0;
  centroid[uAxis] = geometry.centroid[0];
  centroid[vAxis] = geometry.centroid[1];
  return { areaSquareMetres: geometry.areaSquareMetres,
    centroidLocalMetres: centroid };
}

export interface PlicLiquidBoundary3d {
  /** Physical cell faces, ordered [minimum, maximum] for x, y and z. */
  readonly wetFaceAreaSquareMetres: readonly [
    readonly [number, number], readonly [number, number],
    readonly [number, number]];
  /** Outward liquid normal times area on the internal free-surface facet. */
  readonly freeSurfaceAreaVectorSquareMetres: readonly [number, number, number];
  readonly freeSurfaceAreaSquareMetres: number;
}

export interface PlicFreeFacet3d {
  readonly areaSquareMetres: number;
  /** Centroid in cell-local coordinates, on the plane itself. */
  readonly centroidLocalMetres: readonly [number, number, number];
  readonly areaVectorSquareMetres: readonly [number, number, number];
}

/** Close the boundary of a partial PLIC liquid polyhedron. The six wet box
 * faces and the internal atmospheric facet come from the same plane. Use the
 * less occupied phase for each projected area: subtracting two nearly full
 * wet faces can erase a small but representable free facet. */
export function plicLiquidBoundary3d(plane: PlicFacePlane3d,
  widths: readonly [number, number, number]): PlicLiquidBoundary3d {
  const wetFaceAreaSquareMetres = [0, 1, 2].map(axis => [
    plicWetFaceArea3d(plane, widths, axis as 0 | 1 | 2, 'min'),
    plicWetFaceArea3d(plane, widths, axis as 0 | 1 | 2, 'max'),
  ]) as [[number, number], [number, number], [number, number]];
  const airFaceAreaSquareMetres = [0, 1, 2].map(axis => [
    faceAreaForClips3d([{ plane, widths, side: 'min', phase: 'air' }],
      widths, axis as 0 | 1 | 2),
    faceAreaForClips3d([{ plane, widths, side: 'max', phase: 'air' }],
      widths, axis as 0 | 1 | 2),
  ]) as [[number, number], [number, number], [number, number]];
  const normal = plane.normalUnit;
  const dominant = [1, 2].reduce((best, axis) =>
    Math.abs(normal[axis]) > Math.abs(normal[best]) ? axis : best, 0);
  const projections = [0, 1, 2].map(axis => {
    const wet = wetFaceAreaSquareMetres[axis];
    const air = airFaceAreaSquareMetres[axis];
    const transverse = [0, 1, 2].filter(index => index !== axis);
    const capacity = widths[transverse[0]] * widths[transverse[1]];
    if (!Number.isFinite(capacity) || !(capacity > 0)
      || [0, 1].some(side => Math.abs(wet[side] + air[side] - capacity)
        > 64 * Number.EPSILON * capacity))
      throw new RangeError('PLIC liquid/air face balance is unresolved');
    const useAir = Math.max(...air) < Math.max(...wet);
    const phase = useAir ? air : wet;
    return { value: useAir ? air[1] - air[0] : wet[0] - wet[1],
      scale: Math.max(...phase) };
  });
  const projected = projections[dominant].value;
  if (Math.abs(projected) <= 64 * Number.EPSILON
    * projections[dominant].scale)
    throw new RangeError('PLIC free-surface projection is unresolved');
  const scale = projected / normal[dominant];
  if (!Number.isFinite(scale) || !(scale > 0))
    throw new RangeError('PLIC free-surface facet is unresolved');
  const vector = normal.map(value => value * scale) as
    [number, number, number];
  const area = Math.hypot(...vector);
  if (!Number.isFinite(area) || !(area > 0)
    || vector.some((value, axis) => !Number.isFinite(value)
      || normal[axis] !== 0 && value === 0))
    throw new RangeError('PLIC free-surface facet is unresolved');
  for (let axis = 0; axis < 3; axis++) {
    const projection = projections[axis];
    if (!Number.isFinite(vector[axis])
      || Math.abs(projection.value - vector[axis])
        > 64 * Number.EPSILON * Math.max(projection.scale,
          Math.abs(projection.value), Math.abs(vector[axis])))
      throw new RangeError('PLIC free-surface boundary does not close');
  }
  return { wetFaceAreaSquareMetres,
    freeSurfaceAreaVectorSquareMetres: vector,
    freeSurfaceAreaSquareMetres: area };
}

/** Direct plane/box intersection for the internal free facet. The polygon's
 * first moment locates an affine velocity on that facet; its area is checked
 * against the independently clipped liquid/air face traces. */
export function plicFreeFacet3d(plane: PlicFacePlane3d,
  widths: readonly [number, number, number]): PlicFreeFacet3d {
  const boundary = plicLiquidBoundary3d(plane, widths);
  const normal = plane.normalUnit;
  const unitScale = Math.hypot(...normal);
  const unit = normal.map(value => value / unitScale);
  const tolerance = widths.map(width => Math.max(Number.MIN_VALUE,
    64 * Number.EPSILON * width));
  type Point3 = readonly [number, number, number];
  const vertices: Point3[] = [];
  const add = (point: Point3) => {
    if (!vertices.some(other => other.every((value, axis) =>
      Math.abs(value - point[axis]) <= tolerance[axis])))
      vertices.push(point);
  };
  const signed = (point: Point3) => normal.reduce((total, value, axis) =>
    total + value * point[axis], -plane.offsetMetres);
  for (let axis = 0; axis < 3; axis++) {
    const other = [0, 1, 2].filter(index => index !== axis);
    for (const firstSide of [0, 1]) for (const secondSide of [0, 1]) {
      const start = [0, 0, 0] as [number, number, number];
      start[other[0]] = firstSide * widths[other[0]];
      start[other[1]] = secondSide * widths[other[1]];
      const end = [...start] as [number, number, number];
      end[axis] = widths[axis];
      const a = signed(start), b = signed(end);
      if (!Number.isFinite(a) || !Number.isFinite(b))
        throw new RangeError('PLIC free-facet edge is unresolved');
      if (a === 0) add(start);
      if (b === 0) add(end);
      if (a < 0 && b > 0 || a > 0 && b < 0) {
        const fromEnd = Math.abs(a) > Math.abs(b);
        const near = fromEnd ? end : start;
        const far = fromEnd ? start : end;
        const nearSigned = fromEnd ? b : a;
        const farSigned = fromEnd ? a : b;
        const fraction = nearSigned / (nearSigned - farSigned);
        if (!Number.isFinite(fraction) || !(fraction > 0)
          || !(fraction < 1))
          throw new RangeError('PLIC free-facet crossing is unresolved');
        add(near.map((value, index) => value
          + fraction * (far[index] - value)) as [number, number, number]);
      }
    }
  }
  if (vertices.length < 3 || vertices.length > 6)
    throw new RangeError('PLIC free-facet polygon is unresolved');
  const dominant = [1, 2].reduce((best, axis) =>
    Math.abs(unit[axis]) > Math.abs(unit[best]) ? axis : best, 0);
  const [uAxis, vAxis] = [0, 1, 2].filter(axis => axis !== dominant);
  const cross = (first: readonly number[], second: readonly number[]) => [
    first[1] * second[2] - first[2] * second[1],
    first[2] * second[0] - first[0] * second[2],
    first[0] * second[1] - first[1] * second[0],
  ];
  const minimum = [0, 1, 2].map(axis => Math.min(
    ...vertices.map(point => point[axis])));
  const span = [0, 1, 2].map(axis => Math.max(
    ...vertices.map(point => point[axis])) - minimum[axis]);
  if (!(span[uAxis] > 0) || !(span[vAxis] > 0))
    throw new RangeError('PLIC free-facet projection is unresolved');
  const normalized = (point: Point3, axis: number) =>
    (point[axis] - minimum[axis]) / span[axis];
  const center = [uAxis, vAxis].map(axis => vertices.reduce(
    (total, point) => total + normalized(point, axis)
      / vertices.length, 0));
  const dot = (first: readonly number[], second: readonly number[]) =>
    first.reduce((total, value, axis) => total + value * second[axis], 0);
  vertices.sort((first, second) => {
    const angle = (point: Point3) => {
      return Math.atan2(normalized(point, vAxis) - center[1],
        normalized(point, uAxis) - center[0]);
    };
    return angle(first) - angle(second);
  });
  const anchor = vertices[0];
  let area = 0;
  const triangles: { area: number; first: Point3; second: Point3 }[] = [];
  for (let index = 1; index + 1 < vertices.length; index++) {
    const first = vertices[index].map((value, axis) => value - anchor[axis]);
    const second = vertices[index + 1].map((value, axis) =>
      value - anchor[axis]);
    const triangleArea = Math.abs(dot(cross(first, second), unit)) / 2;
    if (!Number.isFinite(triangleArea) || !(triangleArea > 0))
      throw new RangeError('PLIC free-facet triangle is unresolved');
    area += triangleArea;
    triangles.push({ area: triangleArea,
      first: vertices[index], second: vertices[index + 1] });
  }
  if (!Number.isFinite(area) || !(area > 0))
    throw new RangeError('PLIC free-facet area is unresolved');
  const centroid = [0, 1, 2].map(axis => {
    if (span[axis] === 0) return minimum[axis];
    const relative = triangles.reduce((total, triangle) => {
      const weight = triangle.area / area;
      if (triangle.area !== 0 && weight === 0)
        throw new RangeError('PLIC free-facet moment is unresolved');
      const triangleCentroid = (normalized(anchor, axis)
        + normalized(triangle.first, axis)
        + normalized(triangle.second, axis)) / 3;
      return total + weight * triangleCentroid;
    }, 0);
    const offset = relative * span[axis];
    if (relative > 0 && offset === 0)
      throw new RangeError('PLIC free-facet centroid underflow is unresolved');
    return minimum[axis] + offset;
  }) as [number, number, number];
  if (!Number.isFinite(area) || !(area > 0)
    || Math.abs(area - boundary.freeSurfaceAreaSquareMetres)
      > 1e-6 * boundary.freeSurfaceAreaSquareMetres
    || centroid.some((value, axis) => !Number.isFinite(value)
      || value < -tolerance[axis] || value > widths[axis] + tolerance[axis])
    || Math.abs(signed(centroid)) > 1e-6 * area ** 0.5)
    throw new RangeError('PLIC free-facet moment does not match the boundary');
  return { areaSquareMetres: boundary.freeSurfaceAreaSquareMetres,
    centroidLocalMetres: centroid,
    areaVectorSquareMetres: boundary.freeSurfaceAreaVectorSquareMetres };
}

/** Shared liquid aperture: intersect the two wet patches, not merely their
 * scalar areas. The first cell touches its maximum face, the second its
 * minimum face; transverse local coordinates must coincide. */
export function plicSharedWetFaceArea3d(firstPlane: PlicFacePlane3d,
  firstWidths: readonly [number, number, number],
  secondPlane: PlicFacePlane3d,
  secondWidths: readonly [number, number, number],
  axis: 0 | 1 | 2): number {
  return faceAreaForClips3d([
    { plane: firstPlane, widths: firstWidths, side: 'max', phase: 'water' },
    { plane: secondPlane, widths: secondWidths, side: 'min', phase: 'water' },
  ], firstWidths, axis);
}

export type PlicCellFacePhase3d = { readonly kind: 'dry' }
  | { readonly kind: 'full' }
  | { readonly kind: 'partial'; readonly plane: PlicFacePlane3d };

export interface PlicFacePartition3d {
  /** First-cell water facing second-cell water. */
  readonly waterWaterSquareMetres: number;
  /** First-cell water facing second-cell air; can wet a dry receiver. */
  readonly waterAirSquareMetres: number;
  /** First-cell air facing second-cell water. */
  readonly airWaterSquareMetres: number;
  readonly airAirSquareMetres: number;
}

export interface PlicFacePartitionGeometry3d {
  /** Centroids lie on the shared face in the first cell's local frame. */
  readonly waterWater: PlicWetFaceGeometry3d;
  readonly waterAir: PlicWetFaceGeometry3d;
  readonly airWater: PlicWetFaceGeometry3d;
  readonly airAir: PlicWetFaceGeometry3d;
}

/** Complete face partition. A scalar wet area cannot distinguish an internal
 * liquid connection from a free surface when neighboring PLIC traces differ. */
export function plicFacePartition3d(first: PlicCellFacePhase3d,
  firstWidths: readonly [number, number, number],
  second: PlicCellFacePhase3d,
  secondWidths: readonly [number, number, number],
  axis: 0 | 1 | 2): PlicFacePartition3d {
  if (![0, 1, 2].includes(axis)
    || firstWidths?.length !== 3 || secondWidths?.length !== 3
    || [...firstWidths, ...secondWidths].some(value =>
      !Number.isFinite(value) || value <= 0)
    || [0, 1, 2].some(index => index !== axis
      && firstWidths[index] !== secondWidths[index])
    || !first || !second
    || !['dry', 'full', 'partial'].includes(first.kind)
    || !['dry', 'full', 'partial'].includes(second.kind))
    throw new RangeError('Invalid PLIC face partition');
  const capacity = [0, 1, 2].filter(index => index !== axis)
    .reduce((area, index) => area * firstWidths[index], 1);
  if (!Number.isFinite(capacity) || capacity <= 0)
    throw new RangeError('PLIC face partition capacity is unresolved');
  const categoryArea = (firstWater: boolean, secondWater: boolean) => {
    const clips: FaceClip3d[] = [];
    for (const { state, widths, side, water } of [
      { state: first, widths: firstWidths, side: 'max', water: firstWater },
      { state: second, widths: secondWidths, side: 'min', water: secondWater },
    ] as const) {
      if (state.kind === 'dry' && water || state.kind === 'full' && !water)
        return 0;
      if (state.kind === 'partial') clips.push({ plane: state.plane,
        widths, side, phase: water ? 'water' : 'air' });
    }
    return faceAreaForClips3d(clips, firstWidths, axis);
  };
  const raw = [categoryArea(true, true), categoryArea(true, false),
    categoryArea(false, true), categoryArea(false, false)];
  const tolerance = 64 * Number.EPSILON * capacity;
  if (raw.some(value => !Number.isFinite(value)
    || value < -tolerance || value > capacity + tolerance)
    || Math.abs(raw.reduce((sum, value) => sum + value, 0) - capacity)
      > tolerance)
    throw new RangeError('PLIC face partition balance is unresolved');
  const [waterWaterSquareMetres, waterAirSquareMetres,
    airWaterSquareMetres, airAirSquareMetres] = raw;
  return { waterWaterSquareMetres, waterAirSquareMetres,
    airWaterSquareMetres, airAirSquareMetres };
}

/** The four disjoint patches on one open face, including their first moments.
 * An unmatched one-sided patch is an interface mismatch, not a pressure DOF. */
export function plicFacePartitionGeometry3d(first: PlicCellFacePhase3d,
  firstWidths: readonly [number, number, number],
  second: PlicCellFacePhase3d,
  secondWidths: readonly [number, number, number],
  axis: 0 | 1 | 2): PlicFacePartitionGeometry3d {
  const areas = plicFacePartition3d(first, firstWidths, second,
    secondWidths, axis);
  const other = [0, 1, 2].filter(index => index !== axis);
  const capacity = firstWidths[other[0]] * firstWidths[other[1]];
  const patch = (firstWater: boolean, secondWater: boolean,
    expectedArea: number): PlicWetFaceGeometry3d => {
    const clips: FaceClip3d[] = [];
    for (const { state, widths, side, water } of [
      { state: first, widths: firstWidths, side: 'max', water: firstWater },
      { state: second, widths: secondWidths, side: 'min',
        water: secondWater },
    ] as const) {
      if (state.kind === 'dry' && water || state.kind === 'full' && !water)
        return { areaSquareMetres: 0, centroidLocalMetres: null };
      if (state.kind === 'partial') clips.push({ plane: state.plane,
        widths, side, phase: water ? 'water' : 'air' });
    }
    const geometry = faceGeometryForClips3d(clips, firstWidths, axis, true);
    if (Math.abs(geometry.areaSquareMetres - expectedArea)
      > 64 * Number.EPSILON * capacity)
      throw new RangeError('PLIC face patch area does not match partition');
    if (!geometry.centroid) return { areaSquareMetres: 0,
      centroidLocalMetres: null };
    const centroid: [number, number, number] = [0, 0, 0];
    centroid[axis] = firstWidths[axis];
    centroid[other[0]] = geometry.centroid[0];
    centroid[other[1]] = geometry.centroid[1];
    return { areaSquareMetres: geometry.areaSquareMetres,
      centroidLocalMetres: centroid };
  };
  const result = {
    waterWater: patch(true, true, areas.waterWaterSquareMetres),
    waterAir: patch(true, false, areas.waterAirSquareMetres),
    airWater: patch(false, true, areas.airWaterSquareMetres),
    airAir: patch(false, false, areas.airAirSquareMetres),
  };
  for (const coordinate of other) {
    const normalizedMoment = Object.values(result).reduce((total, entry) => {
      if (!entry.centroidLocalMetres) return total;
      const areaFraction = entry.areaSquareMetres / capacity;
      const positionFraction = entry.centroidLocalMetres[coordinate]
        / firstWidths[coordinate];
      const term = areaFraction * positionFraction;
      if (entry.areaSquareMetres > 0 && areaFraction === 0
        || entry.centroidLocalMetres[coordinate] > 0
          && positionFraction === 0
        || areaFraction > 0 && positionFraction > 0 && term === 0)
        throw new RangeError('PLIC face patch moment underflow is unresolved');
      return total + term;
    }, 0);
    if (!Number.isFinite(normalizedMoment)
      || Math.abs(normalizedMoment - 0.5)
        > 128 * Number.EPSILON)
      throw new RangeError('PLIC face patch first moments do not close');
  }
  return result;
}
