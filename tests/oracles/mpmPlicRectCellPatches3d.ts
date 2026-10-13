/** Bounded f64 assembly of a complete PLIC liquid boundary from disjoint,
 * conforming rectangular cells. This is a geometry bridge, not advection. */
import { plicFacePartitionGeometry3d, plicFreeFacet3d,
  plicWetFaceGeometry3d, type PlicCellFacePhase3d } from
  '../../src/next/mpm/plicWetFaceArea3d';
import { reconstructPlicPlane3d } from './mpmPlicBox3d';
import type { PlicApicPatchGeometry3d } from
  './mpmPlicApicPatchProjection3d';

type Vec3 = readonly [number, number, number];
export interface PlicRectLiquidCell3d {
  readonly minMetres: Vec3;
  readonly maxMetres: Vec3;
  readonly waterVolumeCubicMetres: number;
  /** Required for partial cells; liquid lies on the negative side. */
  readonly outwardNormal?: Vec3;
}
export interface PlicRectCellBoundary3d {
  readonly patches: readonly PlicApicPatchGeometry3d[];
  readonly cellWaterVolumeCubicMetres: Float64Array;
  readonly internalWaterPatchCount: number;
}
interface ResolvedCell {
  readonly min: Vec3;
  readonly max: Vec3;
  readonly widths: Vec3;
  readonly phase: Exclude<PlicCellFacePhase3d, { readonly kind: 'dry' }>;
  readonly volume: number;
}
const axisNormal = (axis: number): Vec3 =>
  [0, 1, 2].map(index => index === axis ? 1 : 0) as
  [number, number, number];
const worldPoint = (local: Vec3, min: Vec3): Vec3 =>
  local.map((value, axis) => value + min[axis]) as
  [number, number, number];

/** Derive every liquid face and free facet from cell geometry once.
 * A conforming shared face contributes one water–water patch, plus distinct
 * unilateral water–air/air–water portions when the traces disagree. */
export function buildPlicRectCellBoundary3d(
  input: readonly PlicRectLiquidCell3d[]): PlicRectCellBoundary3d {
  if (!Array.isArray(input) || input.length < 1 || input.length > 4)
    throw new RangeError('Invalid bounded PLIC cell count');
  const cells: ResolvedCell[] = input.map((cell: PlicRectLiquidCell3d) => {
    if (!cell || cell.minMetres?.length !== 3
      || cell.maxMetres?.length !== 3
      || cell.minMetres.some((value, axis) => !Number.isFinite(value)
        || !Number.isFinite(cell.maxMetres[axis])
        || !(cell.maxMetres[axis] > value)))
      throw new RangeError('Invalid PLIC cell box');
    const widths = cell.minMetres.map((value, axis) =>
      cell.maxMetres[axis] - value) as [number, number, number];
    const capacity = widths.reduce((product, width) => product * width, 1);
    if (!Number.isFinite(capacity) || !(capacity > 0)
      || !Number.isFinite(cell.waterVolumeCubicMetres)
      || !(cell.waterVolumeCubicMetres > 0)
      || cell.waterVolumeCubicMetres > capacity)
      throw new RangeError('Invalid PLIC cell water volume');
    const phase: ResolvedCell['phase'] =
      cell.waterVolumeCubicMetres === capacity ? { kind: 'full' }
        : { kind: 'partial', plane: reconstructPlicPlane3d(widths,
          cell.waterVolumeCubicMetres, cell.outwardNormal ?? [0, 0, 0]) };
    return { min: cell.minMetres, max: cell.maxMetres, widths,
      phase, volume: cell.waterVolumeCubicMetres };
  });
  const patches: PlicApicPatchGeometry3d[] = [];
  const covered = Array.from({ length: cells.length }, () =>
    Array.from({ length: 3 }, () => [false, false]));
  const add = (firstCell: number | null, secondCell: number | null,
    area: number, localCentroid: Vec3 | null, worldOrigin: Vec3,
    normal: Vec3) => {
    if (area === 0) return;
    if (!Number.isFinite(area) || !(area > 0) || !localCentroid)
      throw new RangeError('Unresolved PLIC boundary patch');
    const centroid = worldPoint(localCentroid, worldOrigin);
    if (centroid.some(value => !Number.isFinite(value)))
      throw new RangeError('PLIC world centroid is unresolved');
    patches.push({ firstCell, secondCell, areaSquareMetres: area,
      centroidMetres: centroid, normalUnit: normal });
  };
  let internalWaterPatchCount = 0;
  for (let first = 0; first < cells.length; first++)
    for (let second = first + 1; second < cells.length; second++) {
      const a = cells[first], b = cells[second];
      const overlap = [0, 1, 2].map(axis => Math.min(a.max[axis],
        b.max[axis]) - Math.max(a.min[axis], b.min[axis]));
      if (overlap.every(value => value > 0))
        throw new RangeError('Overlapping PLIC cell interiors');
      for (let axis = 0; axis < 3; axis++) {
        const tangents = [0, 1, 2].filter(other => other !== axis);
        if (!tangents.every(other => overlap[other] > 0)) continue;
        const forward = a.max[axis] === b.min[axis];
        const backward = b.max[axis] === a.min[axis];
        if (!forward && !backward) continue;
        const leftIndex = forward ? first : second;
        const rightIndex = forward ? second : first;
        const left = cells[leftIndex], right = cells[rightIndex];
        if (!tangents.every(other => left.min[other] === right.min[other]
          && left.max[other] === right.max[other]))
          throw new RangeError('Nonconforming PLIC shared face');
        covered[leftIndex][axis][1] = true;
        covered[rightIndex][axis][0] = true;
        const partition = plicFacePartitionGeometry3d(left.phase,
          left.widths, right.phase, right.widths, axis as 0 | 1 | 2);
        const normal = axisNormal(axis);
        for (const [name, start, end] of [
          ['waterWater', leftIndex, rightIndex],
          ['waterAir', leftIndex, null],
          ['airWater', null, rightIndex],
        ] as const) {
          const part = partition[name];
          if (name === 'waterWater' && part.areaSquareMetres > 0)
            internalWaterPatchCount++;
          add(start, end, part.areaSquareMetres,
            part.centroidLocalMetres, left.min, normal);
        }
      }
    }
  cells.forEach((cell, index) => {
    for (let axis = 0; axis < 3; axis++)
      for (const [sideIndex, side] of ['min', 'max'].entries()) {
        if (covered[index][axis][sideIndex]) continue;
        let area: number, centroid: Vec3 | null;
        if (cell.phase.kind === 'full') {
          const local = cell.widths.map(width => width / 2) as
            [number, number, number];
          local[axis] = side === 'min' ? 0 : cell.widths[axis];
          centroid = local;
          area = cell.widths.reduce((product, width, other) =>
            other === axis ? product : product * width, 1);
          if (!Number.isFinite(area) || !(area > 0))
            throw new RangeError('Full PLIC face area is unresolved');
        } else {
          const geometry = plicWetFaceGeometry3d(cell.phase.plane,
            cell.widths, axis as 0 | 1 | 2, side as 'min' | 'max');
          area = geometry.areaSquareMetres;
          centroid = geometry.centroidLocalMetres;
        }
        add(side === 'max' ? index : null,
          side === 'min' ? index : null, area, centroid,
          cell.min, axisNormal(axis));
      }
    if (cell.phase.kind === 'partial') {
      const facet = plicFreeFacet3d(cell.phase.plane, cell.widths);
      add(index, null, facet.areaSquareMetres,
        facet.centroidLocalMetres, cell.min, cell.phase.plane.normalUnit);
    }
  });
  // Local PLIC pieces can each be valid while the conversion to world
  // coordinates erases a centroid. Check the assembled boundary itself.
  cells.forEach((cell, index) => {
    const touching = patches.filter(patch =>
      patch.firstCell === index || patch.secondCell === index);
    const reference = touching[0]?.centroidMetres;
    if (!reference)
      throw new RangeError('PLIC cell has no resolved boundary');
    const closure = new Float64Array(3);
    const closureScale = new Float64Array(3);
    const moments = new Float64Array(9);
    const momentScale = new Float64Array(9);
    for (const patch of touching) {
      const sign = patch.firstCell === index ? 1 : -1;
      for (let axis = 0; axis < 3; axis++) {
        const areaNormal = sign * patch.areaSquareMetres
          * patch.normalUnit[axis];
        closure[axis] += areaNormal;
        closureScale[axis] += Math.abs(areaNormal);
        for (let column = 0; column < 3; column++) {
          const term = areaNormal
            * (patch.centroidMetres[column] - reference[column]);
          moments[3 * axis + column] += term;
          momentScale[3 * axis + column] += Math.abs(term);
        }
      }
    }
    for (let axis = 0; axis < 3; axis++) {
      if (!Number.isFinite(closure[axis])
        || Math.abs(closure[axis]) > 1e-10 * closureScale[axis])
        throw new RangeError('Assembled PLIC boundary is not closed');
      for (let column = 0; column < 3; column++) {
        const target = axis === column ? cell.volume : 0;
        const actual = moments[3 * axis + column];
        const scale = momentScale[3 * axis + column] + Math.abs(target);
        if (!Number.isFinite(actual) || !Number.isFinite(scale)
          || Math.abs(actual - target) > 1e-10 * scale)
          throw new RangeError('Assembled PLIC boundary moment is unresolved');
      }
    }
  });
  return { patches,
    cellWaterVolumeCubicMetres: Float64Array.from(cells,
      cell => cell.volume), internalWaterPatchCount };
}
