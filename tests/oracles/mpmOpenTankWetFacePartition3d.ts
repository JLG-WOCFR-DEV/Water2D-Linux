/** Geometric face traces from the same cut-cell volumes and PLIC planes used
 * by the bounded transport oracle. This does not yet define pressure DOFs. */
import { plicFacePartition3d, plicFreeFacet3d,
  type PlicCellFacePhase3d,
  type PlicFacePartition3d } from '../../src/next/mpm/plicWetFaceArea3d';
import { plicSharedFaceAffineFlux3d,
  type PlicSharedFaceFlux3d } from '../../src/next/mpm/plicSharedFaceFlux3d';
import type { OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import { canonicalOpenTankWorld3d } from './mpmOpenTankVolumeTransport3d';
import { reconstructPlicPlane3d } from './mpmPlicBox3d';

export interface OpenTankWetFacePartitions3d {
  readonly byFace: readonly (PlicFacePartition3d | null)[];
  /** Initial-state cell phases and widths, for the same face flux assembly. */
  readonly phaseByCell: readonly PlicCellFacePhase3d[];
  readonly widthsByCellMetres: readonly (readonly [number, number, number])[];
  readonly totalWaterWaterSquareMetres: number;
  readonly totalUnilateralSquareMetres: number;
  readonly partialCells: number;
  /** Three components per cell; zero for dry and full cells. */
  readonly freeSurfaceAreaVectorSquareMetresByCell: Float64Array;
  /** World coordinates; NaN for dry and full cells. */
  readonly freeFacetCentroidMetresByCell: Float64Array;
  /** Internal facets only; excludes unilateral interfaces on cell faces. */
  readonly totalInternalFreeFacetAreaSquareMetres: number;
}

export function reconstructOpenTankWetFacePartitions3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly volumeCubicMetres: Float64Array;
  readonly interfaceNormalByCell: Float64Array;
}): OpenTankWetFacePartitions3d {
  const topology = canonicalOpenTankWorld3d(input.topology);
  const count = topology.cellVolumeCubicMetres.length;
  const { volumeCubicMetres: volume, interfaceNormalByCell: normals } = input;
  if (!(volume instanceof Float64Array) || volume.length !== count
    || !(normals instanceof Float64Array) || normals.length !== 3 * count
    || normals.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid open-tank PLIC face state');
  const [nx, ny] = topology.intervalDimensions;
  const widths = Array.from({ length: count }, (_, cell) => {
    const indices = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    return [0, 1, 2].map(axis => topology.breaks[axis][indices[axis] + 1]
      - topology.breaks[axis][indices[axis]]) as [number, number, number];
  });
  let partialCells = 0;
  let totalInternalFreeFacetAreaSquareMetres = 0;
  const freeSurfaceAreaVectorSquareMetresByCell = new Float64Array(3 * count);
  const freeFacetCentroidMetresByCell = new Float64Array(3 * count).fill(NaN);
  const phases: PlicCellFacePhase3d[] = Array.from({ length: count },
    (_, cell) => {
      const current = volume[cell], capacity = topology.cellVolumeCubicMetres[cell];
      if (!Number.isFinite(current) || current < 0 || current > capacity)
        throw new RangeError('Invalid open-tank PLIC cell volume');
      if (current === 0) return { kind: 'dry' };
      if (current === capacity) return { kind: 'full' };
      partialCells++;
      const normal = [normals[3 * cell], normals[3 * cell + 1],
        normals[3 * cell + 2]] as [number, number, number];
      const plane = reconstructPlicPlane3d(widths[cell], current, normal);
      const facet = plicFreeFacet3d(plane, widths[cell]);
      const coordinates = [cell % nx, Math.floor(cell / nx) % ny,
        Math.floor(cell / (nx * ny))];
      for (let axis = 0; axis < 3; axis++) {
        freeSurfaceAreaVectorSquareMetresByCell[3 * cell + axis]
          = facet.areaVectorSquareMetres[axis];
        freeFacetCentroidMetresByCell[3 * cell + axis]
          = topology.breaks[axis][coordinates[axis]]
            + facet.centroidLocalMetres[axis];
      }
      totalInternalFreeFacetAreaSquareMetres +=
        facet.areaSquareMetres;
      return { kind: 'partial', plane };
    });
  let totalWaterWaterSquareMetres = 0, totalUnilateralSquareMetres = 0;
  const byFace = topology.faces.map(face => {
    if (!face.open) return null;
    const partition = plicFacePartition3d(phases[face.firstCell],
      widths[face.firstCell], phases[face.secondCell],
      widths[face.secondCell], face.axis);
    totalWaterWaterSquareMetres += partition.waterWaterSquareMetres;
    totalUnilateralSquareMetres += partition.waterAirSquareMetres
      + partition.airWaterSquareMetres;
    return partition;
  });
  if (!Number.isFinite(totalWaterWaterSquareMetres)
    || !Number.isFinite(totalUnilateralSquareMetres)
    || !Number.isFinite(totalInternalFreeFacetAreaSquareMetres))
    throw new RangeError('Open-tank wet-face totals overflow');
  return { byFace, phaseByCell: phases, widthsByCellMetres: widths,
    totalWaterWaterSquareMetres,
    totalUnilateralSquareMetres, partialCells,
    freeSurfaceAreaVectorSquareMetresByCell,
    freeFacetCentroidMetresByCell,
    totalInternalFreeFacetAreaSquareMetres };
}

export interface OpenTankSharedFaceFluxes3d {
  readonly byFace: readonly (PlicSharedFaceFlux3d | null)[];
  /** Internal water connection, each open face assembled once. */
  readonly internalWaterOutflowByCellCubicMetresPerSecond: Float64Array;
  readonly unilateralWaterOutflowByCellCubicMetresPerSecond: Float64Array;
  readonly internalWaterOutflowSumCubicMetresPerSecond: number;
}

/** Static face ledger over the canonical cut-cell world. The caller supplies
 * one normal velocity per physical face; a closed wall must carry zero. */
export function assembleOpenTankSharedFaceFluxes3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly volumeCubicMetres: Float64Array;
  readonly interfaceNormalByCell: Float64Array;
  readonly faceNormalVelocityMetresPerSecond: Float64Array;
  /** Two tangential derivatives per face in axis-ascending order. */
  readonly faceTangentialGradientPerSecond?: Float64Array;
}): OpenTankSharedFaceFluxes3d {
  const topology = canonicalOpenTankWorld3d(input.topology);
  const velocity = input.faceNormalVelocityMetresPerSecond;
  const gradient = input.faceTangentialGradientPerSecond;
  if (!(velocity instanceof Float64Array)
    || velocity.length !== topology.faces.length
    || velocity.some(value => !Number.isFinite(value))
    || gradient !== undefined && (!(gradient instanceof Float64Array)
      || gradient.length !== 2 * topology.faces.length
      || gradient.some(value => !Number.isFinite(value))))
    throw new RangeError('Invalid open-tank shared-face velocity');
  const geometry = reconstructOpenTankWetFacePartitions3d(input);
  const internal = new Float64Array(topology.cellVolumeCubicMetres.length);
  const unilateral = new Float64Array(internal.length);
  const add = (left: number, right: number): number => {
    const value = left + right;
    if (!Number.isFinite(value) || right !== 0 && value === left
      || left !== 0 && value === right)
      throw new RangeError('Open-tank face flux accumulation is unresolved');
    return value;
  };
  const byFace = topology.faces.map((face, index) => {
    if (!face.open) {
      if (velocity[index] !== 0
        || gradient && (gradient[2 * index] !== 0
          || gradient[2 * index + 1] !== 0))
        throw new RangeError('Nonzero velocity through a closed tank wall');
      return null;
    }
    const flux = plicSharedFaceAffineFlux3d(
      geometry.phaseByCell[face.firstCell],
      geometry.widthsByCellMetres[face.firstCell],
      geometry.phaseByCell[face.secondCell],
      geometry.widthsByCellMetres[face.secondCell], face.axis, {
        atTangentialOriginMetresPerSecond: velocity[index],
        tangentialGradientPerSecond: gradient
          ? [gradient[2 * index], gradient[2 * index + 1]] : [0, 0],
      });
    internal[face.firstCell] = add(internal[face.firstCell],
      flux.waterWaterCubicMetresPerSecond);
    internal[face.secondCell] = add(internal[face.secondCell],
      -flux.waterWaterCubicMetresPerSecond);
    unilateral[face.firstCell] = add(unilateral[face.firstCell],
      flux.waterAirCubicMetresPerSecond);
    unilateral[face.secondCell] = add(unilateral[face.secondCell],
      -flux.airWaterCubicMetresPerSecond);
    return flux;
  });
  const internalSum = internal.reduce((sum, value) => sum + value, 0);
  const internalFluxScale = byFace.reduce((sum, face) => sum
    + Math.abs(face?.waterWaterCubicMetresPerSecond ?? 0), 0);
  if (!Number.isFinite(internalSum)
    || !Number.isFinite(internalFluxScale)
    || Math.abs(internalSum) > 64 * Number.EPSILON
      * topology.faces.length * internalFluxScale
    || internal.some(value => !Number.isFinite(value))
    || unilateral.some(value => !Number.isFinite(value)))
    throw new RangeError('Open-tank shared-face flux overflow');
  return { byFace,
    internalWaterOutflowByCellCubicMetresPerSecond: internal,
    unilateralWaterOutflowByCellCubicMetresPerSecond: unilateral,
    internalWaterOutflowSumCubicMetresPerSecond: internalSum };
}
