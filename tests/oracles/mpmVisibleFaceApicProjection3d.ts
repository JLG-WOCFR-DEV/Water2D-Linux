/** Bounded f64 APIC projection on a fixed particle cloud and wet-cell mask.
 * C = D·T·P acts on both velocity and affine coefficients. The mass metric
 * is the exact discrete stencil energy, not a guessed diagonal inertia. */
import { openTankIntegratedDivergence3d } from './mpmOpenTankFaceOperator3d';
import { openTankSupportTopology3d,
  type OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import { p2gVisibleNode3d } from './mpmVisibleNodeTransfer3d';
import { visibleFacePressureTranspose3d, visibleFaceTrace3d,
  visibleFaceVelocity3d, type VisibleFaceTrace3d } from './mpmVisibleFaceCoupling3d';
import type { ThreeRegionParticle3d } from './mpmThreeRegionTransfer3d';

type Quartet = readonly [number, number, number, number];
const dot = (left: Float64Array, right: Float64Array) =>
  left.reduce((sum, value, index) => sum + value * right[index], 0);
const norm = (values: Float64Array) => Math.sqrt(dot(values, values));

/** This APIC experiment accepts one complete 3dx support cube. Rebuilding
 * its geometry prevents a caller from deleting faces or changing areas to
 * manufacture a zero divergence. */
function assertCanonicalLocalTopology(trace: VisibleFaceTrace3d,
  dx: number): OpenTankSupportTopology3d {
  const supplied = trace.topology;
  if (supplied.breaks.length !== 3
    || supplied.breaks.some(points => points.length < 2))
    throw new RangeError('Invalid APIC support topology');
  const center = supplied.breaks.map(points =>
    (points[0] + points[points.length - 1]) / 2);
  if (supplied.breaks.some((points, axis) => Math.abs(
    points[points.length - 1] - points[0] - 3 * dx) > 1e-10 * dx
      || !Number.isFinite(center[axis])))
    throw new RangeError('APIC projection requires one local support cube');
  const expected = openTankSupportTopology3d(center, dx, supplied.walls);
  const positionClose = (left: number, right: number) => Number.isFinite(left)
    && Number.isFinite(right)
    && Math.abs(left - right) <= Math.max(1e-10 * dx,
      8 * Number.EPSILON * Math.max(Math.abs(left), Math.abs(right)));
  const measureClose = (left: number, right: number, scale: number) =>
    Number.isFinite(left) && Number.isFinite(right)
      && Math.abs(left - right) <= 1e-10 * Math.max(scale,
        Math.abs(left), Math.abs(right));
  if (expected.componentCount !== supplied.componentCount
    || expected.faces.length !== supplied.faces.length
    || expected.cellVolumeCubicMetres.length
      !== supplied.cellVolumeCubicMetres.length
    || expected.componentByCell.length !== supplied.componentByCell.length
    || expected.intervalDimensions.some((value, axis) =>
      value !== supplied.intervalDimensions[axis])
    || expected.breaks.some((points, axis) =>
      points.length !== supplied.breaks[axis].length
      || points.some((value, index) => !positionClose(value,
        supplied.breaks[axis][index])))
    || expected.cellVolumeCubicMetres.some((value, index) =>
      !measureClose(value, supplied.cellVolumeCubicMetres[index], dx ** 3))
    || expected.componentByCell.some((value, index) =>
      value !== supplied.componentByCell[index])
    || expected.faces.some((face, index) => {
      const actual = supplied.faces[index];
      return face.firstCell !== actual.firstCell
        || face.secondCell !== actual.secondCell
        || face.axis !== actual.axis || face.open !== actual.open
        || !positionClose(face.plane, actual.plane)
        || !measureClose(face.areaSquareMetres,
          actual.areaSquareMetres, dx * dx)
        || !measureClose(face.centerDistanceMetres,
          actual.centerDistanceMetres, dx)
        || !measureClose(face.conductanceMetres,
          actual.conductanceMetres, dx);
    })) throw new RangeError('Stale or modified APIC support topology');
  return expected;
}

function nodeOffset(slot: number, trace: VisibleFaceTrace3d,
  particle: ThreeRegionParticle3d,
  dimensions: readonly [number, number, number],
  origin: readonly [number, number, number], dx: number): Quartet {
  const node = trace.transfer.slotNode[slot];
  const x = node % dimensions[0];
  const y = Math.floor(node / dimensions[0]) % dimensions[1];
  const z = Math.floor(node / (dimensions[0] * dimensions[1]));
  return [1, origin[0] + x * dx - particle.position[0],
    origin[1] + y * dx - particle.position[1],
    origin[2] + z * dx - particle.position[2]];
}

/** Cholesky G=L·Lᵀ for each particle's 4×4 APIC stencil Gram matrix. */
function particleMetric(trace: VisibleFaceTrace3d,
  particles: readonly ThreeRegionParticle3d[],
  dimensions: readonly [number, number, number],
  origin: readonly [number, number, number], dx: number):
  readonly Float64Array[] {
  return particles.map((particle, index) => {
    const gram = new Float64Array(16);
    for (const term of trace.transfer.stencils[index]) {
      const basis = nodeOffset(term.slot, trace, particle,
        dimensions, origin, dx);
      for (let row = 0; row < 4; row++) for (let column = 0;
        column < 4; column++)
        gram[4 * row + column] += particle.mass * term.weight
          * basis[row] * basis[column];
    }
    const lower = new Float64Array(16);
    for (let row = 0; row < 4; row++) for (let column = 0;
      column <= row; column++) {
      let value = gram[4 * row + column];
      for (let k = 0; k < column; k++)
        value -= lower[4 * row + k] * lower[4 * column + k];
      if (row === column) {
        if (!(value > 1e-14 * particle.mass
          * (row === 0 ? 1 : dx * dx)))
          throw new RangeError('Degenerate APIC stencil energy metric');
        lower[4 * row + column] = Math.sqrt(value);
      } else lower[4 * row + column] = value
        / lower[4 * column + column];
    }
    return lower;
  });
}

/** q -> y=Lᵀq; half the squared norm of y is the stencil energy. */
function whitenVelocity(values: Float64Array,
  metrics: readonly Float64Array[]): Float64Array {
  const result = new Float64Array(values.length);
  metrics.forEach((lower, particle) => {
    for (let axis = 0; axis < 3; axis++) for (let row = 0;
      row < 4; row++) {
      let value = 0;
      for (let column = row; column < 4; column++)
        value += lower[4 * column + row]
          * values[12 * particle + 4 * axis + column];
      result[12 * particle + 4 * axis + row] = value;
    }
  });
  return result;
}

/** C·q = (L⁻¹Cᵀ)ᵀ·y. */
function whitenConstraint(values: Float64Array,
  metrics: readonly Float64Array[]): Float64Array {
  const result = new Float64Array(values.length);
  metrics.forEach((lower, particle) => {
    for (let axis = 0; axis < 3; axis++) for (let row = 0;
      row < 4; row++) {
      let value = values[12 * particle + 4 * axis + row];
      for (let column = 0; column < row; column++)
        value -= lower[4 * row + column]
          * result[12 * particle + 4 * axis + column];
      result[12 * particle + 4 * axis + row] = value
        / lower[4 * row + row];
    }
  });
  return result;
}

/** y -> q=L⁻ᵀy. */
function unwhitenVelocity(values: Float64Array,
  metrics: readonly Float64Array[]): Float64Array {
  const result = new Float64Array(values.length);
  metrics.forEach((lower, particle) => {
    for (let axis = 0; axis < 3; axis++) for (let row = 3;
      row >= 0; row--) {
      let value = values[12 * particle + 4 * axis + row];
      for (let column = row + 1; column < 4; column++)
        value -= lower[4 * column + row]
          * result[12 * particle + 4 * axis + column];
      result[12 * particle + 4 * axis + row] = value
        / lower[4 * row + row];
    }
  });
  return result;
}

export interface VisibleFaceApicProjection3d {
  readonly particles: readonly ThreeRegionParticle3d[];
  readonly rank: number;
  readonly faceVelocityBefore: Float64Array;
  readonly faceVelocityAfter: Float64Array;
  readonly maximumFluidFluxResidualCubicMetresPerSecond: number;
  readonly stencilEnergyBeforeJ: number;
  readonly stencilEnergyAfterJ: number;
  readonly correctionEnergyJ: number;
  readonly momentumImpulseKgMetresPerSecond: readonly [number, number, number];
}

export function projectVisibleFaceApic3d(input: {
  readonly trace: VisibleFaceTrace3d;
  readonly particles: readonly ThreeRegionParticle3d[];
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
}): VisibleFaceApicProjection3d {
  const { particles, dimensions, origin, dx } = input;
  const { fluidCell, transfer } = input.trace;
  const topology = assertCanonicalLocalTopology(input.trace, dx);
  if (!fluidCell.some(Boolean))
    throw new RangeError('APIC projection has no wet cells');
  // Rebuild T: caller-mutated face rows must not make a vacuous constraint.
  const trace = visibleFaceTrace3d({ topology, fluidCell, transfer,
    particles, dimensions, origin, dx });
  const metrics = particleMetric(trace, particles, dimensions, origin, dx);
  const count = 12 * particles.length;
  const original = new Float64Array(count);
  particles.forEach((particle, index) => {
    for (let axis = 0; axis < 3; axis++) {
      original[12 * index + 4 * axis] = particle.velocity[axis];
      for (let column = 0; column < 3; column++)
        original[12 * index + 4 * axis + column + 1] =
          particle.affine?.[3 * axis + column] ?? 0;
    }
  });
  const faceVelocityBefore = visibleFaceVelocity3d(trace, transfer.velocity);
  const beforeFlux = openTankIntegratedDivergence3d(topology,
    faceVelocityBefore);
  const rows: Float64Array[] = [];
  for (let cell = 0; cell < fluidCell.length; cell++) {
    if (!fluidCell[cell]) continue;
    const pressure = new Float64Array(fluidCell.length);
    pressure[cell] = 1;
    const slotRow = visibleFacePressureTranspose3d(trace, pressure);
    const particleRow = new Float64Array(count);
    transfer.stencils.forEach((stencil, particle) => {
      for (const term of stencil) {
        const basis = nodeOffset(term.slot, trace, particles[particle],
          dimensions, origin, dx);
        const factor = particles[particle].mass * term.weight
          / transfer.mass[term.slot];
        for (let axis = 0; axis < 3; axis++) for (let column = 0;
          column < 4; column++)
          particleRow[12 * particle + 4 * axis + column] +=
            factor * basis[column] * slotRow[3 * term.slot + axis];
      }
    });
    const row = whitenConstraint(particleRow, metrics);
    const length = norm(row);
    if (length === 0) {
      if (Math.abs(beforeFlux[cell]) > 1e-12)
        throw new RangeError('Unresolved APIC wet-cell divergence');
      continue;
    }
    for (let component = 0; component < count; component++)
      row[component] /= length;
    rows.push(row);
  }
  if (!rows.length)
    throw new RangeError('APIC wet cells have no resolvable face constraint');
  const residuals = rows.map(row => Float64Array.from(row));
  const unused = new Set(rows.map((_, index) => index));
  const basis: Float64Array[] = [];
  while (unused.size) {
    let pivot = -1, largest = -1;
    for (const index of unused) {
      const magnitude = dot(residuals[index], residuals[index]);
      if (magnitude > largest) { largest = magnitude; pivot = index; }
    }
    if (Math.sqrt(largest) <= 1e-12) break;
    const vector = Float64Array.from(residuals[pivot]);
    for (let pass = 0; pass < 2; pass++) for (const earlier of basis) {
      const overlap = dot(vector, earlier);
      for (let component = 0; component < count; component++)
        vector[component] -= overlap * earlier[component];
    }
    const length = norm(vector);
    if (!(length > 1e-12))
      throw new RangeError('APIC rank pivot collapsed');
    for (let component = 0; component < count; component++)
      vector[component] /= length;
    basis.push(vector);
    unused.delete(pivot);
    for (const index of unused) for (let pass = 0; pass < 2; pass++) {
      const overlap = dot(residuals[index], vector);
      for (let component = 0; component < count; component++)
        residuals[index][component] -= overlap * vector[component];
    }
  }
  const weightedBefore = whitenVelocity(original, metrics);
  const weightedAfter = Float64Array.from(weightedBefore);
  for (let pass = 0; pass < 2; pass++) for (const vector of basis) {
    const overlap = dot(weightedAfter, vector);
    for (let component = 0; component < count; component++)
      weightedAfter[component] -= overlap * vector[component];
  }
  const corrected = unwhitenVelocity(weightedAfter, metrics);
  const correctedParticles = particles.map((particle, index) => ({
    ...particle,
    velocity: [corrected[12 * index], corrected[12 * index + 4],
      corrected[12 * index + 8]] as const,
    affine: [1, 2, 3, 5, 6, 7, 9, 10, 11].map(column =>
      corrected[12 * index + column]),
  }));
  const nextTransfer = p2gVisibleNode3d({ dimensions, origin, dx,
    walls: topology.walls, particles: correctedParticles,
    partition: 'convex-cover' });
  const nextTrace = visibleFaceTrace3d({ topology, fluidCell,
    transfer: nextTransfer, particles: correctedParticles,
    dimensions, origin, dx });
  const faceVelocityAfter = visibleFaceVelocity3d(nextTrace,
    nextTransfer.velocity);
  const afterFlux = openTankIntegratedDivergence3d(topology,
    faceVelocityAfter);
  let maximumFluidFluxResidualCubicMetresPerSecond = 0, scale = 0;
  for (let cell = 0; cell < fluidCell.length; cell++) if (fluidCell[cell]) {
    maximumFluidFluxResidualCubicMetresPerSecond = Math.max(
      maximumFluidFluxResidualCubicMetresPerSecond,
      Math.abs(afterFlux[cell]));
    scale = Math.max(scale, Math.abs(beforeFlux[cell]));
  }
  const stencilEnergyBeforeJ = 0.5 * dot(weightedBefore, weightedBefore);
  const stencilEnergyAfterJ = 0.5 * dot(weightedAfter, weightedAfter);
  const correctionEnergyJ = 0.5 * weightedAfter.reduce((sum, value,
    component) => sum + (value - weightedBefore[component]) ** 2, 0);
  const momentumImpulseKgMetresPerSecond = [0, 1, 2].map(axis =>
    particles.reduce((sum, particle, index) => sum + particle.mass
      * (correctedParticles[index].velocity[axis]
        - particle.velocity[axis]), 0)) as [number, number, number];
  if (maximumFluidFluxResidualCubicMetresPerSecond
      > Math.max(1e-12, 1e-10 * scale)
    || Math.abs(stencilEnergyBeforeJ - stencilEnergyAfterJ
      - correctionEnergyJ) > Math.max(1e-12, 1e-9 * stencilEnergyBeforeJ)
    || [stencilEnergyBeforeJ, stencilEnergyAfterJ, correctionEnergyJ,
      ...momentumImpulseKgMetresPerSecond].some(value =>
      !Number.isFinite(value)))
    throw new RangeError('APIC visible-face projection unresolved');
  return { particles: correctedParticles, rank: basis.length,
    faceVelocityBefore, faceVelocityAfter,
    maximumFluidFluxResidualCubicMetresPerSecond,
    stencilEnergyBeforeJ, stencilEnergyAfterJ, correctionEnergyJ,
    momentumImpulseKgMetresPerSecond };
}
