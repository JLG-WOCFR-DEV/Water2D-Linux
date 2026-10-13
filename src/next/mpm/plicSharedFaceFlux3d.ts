import { plicFacePartitionGeometry3d,
  type PlicCellFacePhase3d,
  type PlicWetFaceGeometry3d } from './plicWetFaceArea3d';

/** One normal-velocity field on a shared face, positive from first to second.
 * Tangential coordinates start at the first cell's minimum face corner. */
export interface PlicSharedFaceNormalVelocity3d {
  readonly atTangentialOriginMetresPerSecond: number;
  readonly tangentialGradientPerSecond: readonly [number, number];
}

export interface PlicSharedFaceFlux3d {
  /** Signed fluxes from first to second over the four disjoint patches. */
  readonly waterWaterCubicMetresPerSecond: number;
  readonly waterAirCubicMetresPerSecond: number;
  readonly airWaterCubicMetresPerSecond: number;
  readonly airAirCubicMetresPerSecond: number;
  /** Same internal liquid flux seen with each cell's outward orientation. */
  readonly internalWaterOutflowByCellCubicMetresPerSecond:
    readonly [number, number];
  /** Initial liquid-boundary fluxes; unilateral patches are atmospheric
   * boundaries, not a second internal liquid connection. */
  readonly liquidOutflowByCellCubicMetresPerSecond:
    readonly [number, number];
  readonly fullFaceFluxCubicMetresPerSecond: number;
}

/** Integrate a single affine normal velocity over a static PLIC face partition.
 * This is a face flux ledger, not finite-sweep transport or pressure. */
export function plicSharedFaceAffineFlux3d(first: PlicCellFacePhase3d,
  firstWidths: readonly [number, number, number],
  second: PlicCellFacePhase3d,
  secondWidths: readonly [number, number, number],
  axis: 0 | 1 | 2,
  normalVelocity: PlicSharedFaceNormalVelocity3d): PlicSharedFaceFlux3d {
  if (!normalVelocity
    || normalVelocity.tangentialGradientPerSecond?.length !== 2
    || !Number.isFinite(normalVelocity.atTangentialOriginMetresPerSecond)
    || normalVelocity.tangentialGradientPerSecond.some(value =>
      !Number.isFinite(value)))
    throw new RangeError('Invalid shared-face normal velocity');
  const partition = plicFacePartitionGeometry3d(first, firstWidths,
    second, secondWidths, axis);
  const transverse = [0, 1, 2].filter(index => index !== axis);
  const product = (left: number, right: number): number => {
    const value = left * right;
    if (!Number.isFinite(value) || left !== 0 && right !== 0
      && value === 0)
      throw new RangeError('Shared-face affine flux product is unresolved');
    return value;
  };
  const sum = (left: number, right: number): number => {
    const value = left + right;
    if (!Number.isFinite(value) || right !== 0 && value === left
      || left !== 0 && value === right)
      throw new RangeError('Shared-face affine flux sum is unresolved');
    return value;
  };
  const velocityAt = (position: readonly [number, number, number]) => {
    const terms = [normalVelocity.atTangentialOriginMetresPerSecond,
      ...transverse.map((coordinate, tangent) => product(
        normalVelocity.tangentialGradientPerSecond[tangent],
        position[coordinate]))];
    const value = terms.reduce((total, term) => sum(total, term), 0);
    const scale = terms.reduce((sum, term) => sum + Math.abs(term), 0);
    if (!Number.isFinite(value) || !Number.isFinite(scale)
      || scale > 0 && Math.abs(value)
        < 8 * Number.EPSILON / 1e-10 * scale)
      throw new RangeError('Shared-face affine velocity is ill-conditioned');
    return value;
  };
  const flux = (patch: PlicWetFaceGeometry3d): number => {
    if (patch.areaSquareMetres === 0) return 0;
    if (!patch.centroidLocalMetres)
      throw new RangeError('Shared-face patch has no centroid');
    return product(patch.areaSquareMetres,
      velocityAt(patch.centroidLocalMetres));
  };
  const waterWater = flux(partition.waterWater);
  const waterAir = flux(partition.waterAir);
  const airWater = flux(partition.airWater);
  const airAir = flux(partition.airAir);
  const fullFace = [waterWater, waterAir, airWater, airAir]
    .reduce((total, value) => sum(total, value), 0);
  const center: [number, number, number] = [0, 0, 0];
  center[axis] = firstWidths[axis];
  for (const coordinate of transverse)
    center[coordinate] = firstWidths[coordinate] / 2;
  const capacity = product(firstWidths[transverse[0]],
    firstWidths[transverse[1]]);
  const expected = product(capacity, velocityAt(center));
  const scale = Math.max(Math.abs(expected), Math.abs(waterWater)
    + Math.abs(waterAir) + Math.abs(airWater) + Math.abs(airAir));
  if (!Number.isFinite(fullFace) || !Number.isFinite(scale)
    || Math.abs(fullFace - expected) > 256 * Number.EPSILON * scale)
    throw new RangeError('Shared-face affine flux does not close');
  const firstLiquid = sum(waterWater, waterAir);
  const secondLiquid = sum(-waterWater, -airWater);
  if (!Number.isFinite(firstLiquid) || !Number.isFinite(secondLiquid))
    throw new RangeError('Shared-face liquid flux is unresolved');
  return {
    waterWaterCubicMetresPerSecond: waterWater,
    waterAirCubicMetresPerSecond: waterAir,
    airWaterCubicMetresPerSecond: airWater,
    airAirCubicMetresPerSecond: airAir,
    internalWaterOutflowByCellCubicMetresPerSecond:
      [waterWater, waterWater === 0 ? 0 : -waterWater],
    liquidOutflowByCellCubicMetresPerSecond:
      [firstLiquid, secondLiquid],
    fullFaceFluxCubicMetresPerSecond: fullFace,
  };
}
