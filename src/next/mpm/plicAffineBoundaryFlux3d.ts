import { plicFreeFacet3d, plicWetFaceGeometry3d,
  type PlicFacePlane3d } from './plicWetFaceArea3d';

type Vec3 = readonly [number, number, number];
type Matrix3 = readonly [Vec3, Vec3, Vec3];

/** Cell-local affine velocity u(x) = velocity + gradient × x. */
export interface PlicAffineVelocity3d {
  readonly velocityMetresPerSecond: Vec3;
  readonly gradientPerSecond: Matrix3;
}

export interface PlicAffineBoundaryFlux3d {
  /** Outward flux through each physical face, [minimum, maximum] per axis. */
  readonly wetFaceFluxCubicMetresPerSecond: readonly [
    readonly [number, number], readonly [number, number],
    readonly [number, number]];
  /** Outward flux through the internal water/air facet. */
  readonly freeFacetFluxCubicMetresPerSecond: number;
  readonly netFluxCubicMetresPerSecond: number;
}

/** Exact centroid quadrature for an affine field on one static PLIC liquid
 * polyhedron. This geometric diagnostic does not advance its interface or
 * define pressure boundary conditions. */
export function plicAffineBoundaryFlux3d(plane: PlicFacePlane3d,
  widths: Vec3, field: PlicAffineVelocity3d): PlicAffineBoundaryFlux3d {
  if (field?.velocityMetresPerSecond?.length !== 3
    || field.gradientPerSecond?.length !== 3
    || field.gradientPerSecond.some(row => row?.length !== 3)
    || [...field.velocityMetresPerSecond,
      ...field.gradientPerSecond.flat()].some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid PLIC affine velocity');
  const product = (first: number, second: number): number => {
    const result = first * second;
    if (!Number.isFinite(result) || first !== 0 && second !== 0
      && result === 0)
      throw new RangeError('PLIC affine flux product is unresolved');
    return result;
  };
  const sum = (first: number, second: number): number => {
    const result = first + second;
    if (!Number.isFinite(result) || second !== 0 && result === first
      || first !== 0 && result === second)
      throw new RangeError('PLIC affine flux sum is unresolved');
    return result;
  };
  const velocityAt = (position: Vec3): [number, number, number] => {
    const velocity = field.gradientPerSecond.map((row, axis) => {
      const terms = [field.velocityMetresPerSecond[axis],
        ...row.map((derivative, coordinate) =>
          product(derivative, position[coordinate]))];
      const result = terms.reduce((total, term) => sum(total, term), 0);
      const absoluteScale = terms.reduce((total, term) =>
        total + Math.abs(term), 0);
      // Four products and additions can leave a partially rounded term even
      // when neither operand disappears outright. Refuse a point velocity
      // whose conservative relative roundoff bound exceeds 1e-10.
      if (!Number.isFinite(absoluteScale)
        || absoluteScale > 0 && Math.abs(result)
          < 8 * Number.EPSILON / 1e-10 * absoluteScale)
        throw new RangeError('PLIC affine velocity is ill-conditioned');
      return result;
    }) as [number, number, number];
    return velocity;
  };
  const faces = [0, 1, 2].map(axis => ['min', 'max'].map(side => {
    const geometry = plicWetFaceGeometry3d(plane, widths,
      axis as 0 | 1 | 2, side as 'min' | 'max');
    if (!geometry.centroidLocalMetres) return 0;
    const sign = side === 'min' ? -1 : 1;
    const flux = sign * product(geometry.areaSquareMetres,
      velocityAt(geometry.centroidLocalMetres)[axis]);
    return flux;
  })) as [[number, number], [number, number], [number, number]];
  const facet = plicFreeFacet3d(plane, widths);
  const facetVelocity = velocityAt(facet.centroidLocalMetres);
  const freeFacetFlux = facetVelocity.reduce((total, component, axis) =>
    sum(total, product(component, facet.areaVectorSquareMetres[axis])), 0);
  const netFlux = faces.flat().reduce((total, flux) => sum(total, flux),
    freeFacetFlux);
  return { wetFaceFluxCubicMetresPerSecond: faces,
    freeFacetFluxCubicMetresPerSecond: freeFacetFlux,
    netFluxCubicMetresPerSecond: netFlux };
}
