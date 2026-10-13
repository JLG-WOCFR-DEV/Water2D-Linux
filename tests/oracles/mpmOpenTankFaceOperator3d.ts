/** Bounded finite-volume incidence on exact open-tank support fragments.
 * Integrated divergence and pressure transpose use the same face areas.
 * A pressure correction is a reference for aperture scaling, not a complete
 * MPM pressure solve or a cure for earlier P2G velocity fusion. */
import type { OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';

export function openTankIntegratedDivergence3d(
  topology: OpenTankSupportTopology3d,
  faceNormalVelocity: Float64Array): Float64Array {
  if (faceNormalVelocity.length !== topology.faces.length
    || faceNormalVelocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid open-tank face velocity');
  const divergence = new Float64Array(topology.cellVolumeCubicMetres.length);
  topology.faces.forEach((face, index) => {
    const velocity = faceNormalVelocity[index];
    if (!face.open && velocity !== 0)
      throw new RangeError('Nonzero velocity through a solid face');
    const flux = face.areaSquareMetres * velocity;
    divergence[face.firstCell] += flux;
    divergence[face.secondCell] -= flux;
  });
  if (divergence.some(value => !Number.isFinite(value)))
    throw new RangeError('Open-tank divergence overflow');
  return divergence;
}

/** Exact Euclidean transpose of integrated divergence. Equivalently,
 * it is the volume-weighted transpose of per-cell divergence. */
export function openTankPressureTranspose3d(
  topology: OpenTankSupportTopology3d,
  cellPressure: Float64Array): Float64Array {
  if (cellPressure.length !== topology.cellVolumeCubicMetres.length
    || cellPressure.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid open-tank fragment pressure');
  const transpose = new Float64Array(topology.faces.length);
  topology.faces.forEach((face, index) => {
    if (face.open) transpose[index] = face.areaSquareMetres
      * (cellPressure[face.firstCell] - cellPressure[face.secondCell]);
  });
  if (transpose.some(value => !Number.isFinite(value)))
    throw new RangeError('Open-tank pressure transpose overflow');
  return transpose;
}

/** Pressure-induced normal velocity increment on open fragments only.
 * Its conductance is area/distance, so a vanishing slit carries vanishing
 * integrated flux for a fixed finite pressure difference. */
export function openTankPressureVelocity3d(
  topology: OpenTankSupportTopology3d,
  cellPressure: Float64Array, dt: number, density: number): Float64Array {
  if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(density)
    || density <= 0) throw new RangeError('Invalid pressure time or density');
  const transpose = openTankPressureTranspose3d(topology, cellPressure);
  const velocity = new Float64Array(transpose.length);
  topology.faces.forEach((face, index) => {
    if (face.open) velocity[index] = dt / density
      * transpose[index] / face.areaSquareMetres
      / face.centerDistanceMetres;
  });
  if (velocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Open-tank pressure velocity overflow');
  return velocity;
}
