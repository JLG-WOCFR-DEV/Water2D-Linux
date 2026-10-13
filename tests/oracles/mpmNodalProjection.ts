/** Bounded f64 particle-density projection on the existing 2D MLS-MPM nodes.
 * A cell divergence constraint is paired with its mass-weighted transpose, so
 * each pressure correction has equal/opposite nodal impulses. The fluid mask
 * is either a crude cell-mass threshold or the same candidate particle field
 * used for 2D surface diagnostics. Neither is a certified SDF or CPIC wall.
 */
import { createParticleSurfaceField2d } from '../../src/next/dev/particleSurface2d';

export interface MpmNodalProjectionInput {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly dt: number;
  readonly particles: readonly {
    readonly position: readonly number[];
    readonly mass: number;
    readonly restVolume: number;
  }[];
  readonly nodeMass: Float64Array;
  /** Interleaved x,y in m/s, copied before correction. */
  readonly nodeVelocity: Float64Array;
  readonly relaxationFraction: number;
  readonly compressionThreshold: number;
  readonly fluidCellThreshold: number;
  readonly surfaceMask?: 'cell-mass' | 'particle-field';
  /** Static free-slip wall planes; prototype supports only fluid inside the basin. */
  readonly walls?: { readonly min: readonly [number, number];
    readonly max: readonly [number, number]; readonly openTop: boolean };
  readonly tolerance?: number;
  readonly maxIterations?: number;
}

export interface MpmNodalProjectionResult {
  readonly velocity: Float64Array;
  /** Cell pressure coefficients in the nodal operator's impulse units. */
  readonly pressure: Float64Array;
  readonly fluidMask: Uint8Array;
  readonly cellMasses: Float64Array;
  readonly rhs: Float64Array;
  readonly fluidCells: number;
  readonly fieldFluidCells: number;
  readonly massFluidCells: number;
  readonly maskDisagreements: number;
  readonly compressedCells: number;
  readonly maximumDensityRatio: number;
  readonly particleMass: number;
  readonly cellMass: number;
  readonly excludedCellMass: number;
  readonly iterations: number;
  readonly relativeResidual: number;
  readonly maxDivergenceError: number;
  readonly momentumImpulse: readonly [number, number];
  readonly wallImpulse: readonly [number, number];
  readonly gridKineticBefore: number;
  readonly gridKineticAfter: number;
}

const finite = (value: number, name: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
};

export function projectMpmNodalDensity2d(input: MpmNodalProjectionInput): MpmNodalProjectionResult {
  const { nodeWidth: width, nodeHeight: height, dx, dt, particles,
    nodeMass, nodeVelocity, relaxationFraction, compressionThreshold, fluidCellThreshold } = input;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 7 || height < 7 || width > 129 || height > 129
    || input.origin.length !== 2 || input.origin.some(value => !Number.isFinite(value))
    || nodeMass.length !== width * height || nodeVelocity.length !== 2 * width * height
    || !particles.length || particles.length > 10_000) {
    throw new RangeError('Invalid nodal projection geometry');
  }
  if (finite(dx, 'dx') <= 0 || finite(dt, 'dt') <= 0
    || finite(relaxationFraction, 'relaxationFraction') < 0 || relaxationFraction > 1
    || finite(compressionThreshold, 'compressionThreshold') < 0
    || finite(fluidCellThreshold, 'fluidCellThreshold') <= 0 || fluidCellThreshold >= 1
    || !['cell-mass', 'particle-field'].includes(input.surfaceMask ?? 'cell-mass')) {
    throw new RangeError('Invalid nodal projection controls');
  }
  const tolerance = input.tolerance ?? 1e-10;
  const maxIterations = input.maxIterations ?? 2048;
  if (finite(tolerance, 'tolerance') <= 0 || tolerance >= 1
    || !Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 8192) {
    throw new RangeError('Invalid nodal projection solver bound');
  }
  for (let node = 0; node < nodeMass.length; node++) {
    if (finite(nodeMass[node], `nodeMass[${node}]`) < 0) throw new RangeError('Negative nodal mass');
    finite(nodeVelocity[2 * node], `nodeVelocity.x[${node}]`);
    finite(nodeVelocity[2 * node + 1], `nodeVelocity.y[${node}]`);
  }
  const walls = input.walls;
  if (walls && (walls.min.length !== 2 || walls.max.length !== 2
    || typeof walls.openTop !== 'boolean'
    || walls.min.some((value, axis) => !Number.isFinite(value)
      || !Number.isFinite(walls.max[axis]) || value >= walls.max[axis]
      || value < input.origin[axis] + 2 * dx
      || walls.max[axis] > input.origin[axis] + ((axis === 0 ? width : height) - 3) * dx))) {
    throw new RangeError('Invalid nodal projection wall planes');
  }
  const locked = new Uint8Array(nodeVelocity.length);
  if (walls) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px = input.origin[0] + x * dx, py = input.origin[1] + y * dx;
    if (py > walls.max[1] + dx) continue;
    const slot = 2 * (y * width + x);
    if (Math.abs(px - walls.min[0]) <= dx || Math.abs(px - walls.max[0]) <= dx) locked[slot] = 1;
    if (Math.abs(py - walls.min[1]) <= dx
      || (!walls.openTop && Math.abs(py - walls.max[1]) <= dx)) locked[slot + 1] = 1;
  }
  const cellWidth = width - 1, cellHeight = height - 1;
  const cellMass = new Float64Array(cellWidth * cellHeight);
  let particleMass = 0;
  const cellIndex = (x: number, y: number) => y * cellWidth + x;
  const restDensity = particles[0].mass / particles[0].restVolume;
  if (!Number.isFinite(restDensity) || restDensity <= 0) throw new RangeError('Invalid reference density');
  for (const particle of particles) {
    if (particle.position.length !== 2 || particle.position.some(value => !Number.isFinite(value))) {
      throw new RangeError('Invalid nodal projection particle position');
    }
    particleMass += particle.mass;
    const rho = particle.mass / particle.restVolume;
    if (!Number.isFinite(rho) || rho <= 0 || Math.abs(rho / restDensity - 1) > 1e-9) {
      throw new RangeError('Nodal projection requires a homogeneous fluid');
    }
    const gx = (particle.position[0] - input.origin[0]) / dx - 0.5;
    const gy = (particle.position[1] - input.origin[1]) / dx - 0.5;
    const x = Math.floor(gx), y = Math.floor(gy), fx = gx - x, fy = gy - y;
    if (x < 0 || y < 0 || x + 1 >= cellWidth || y + 1 >= cellHeight) {
      throw new RangeError('Particle left density-cell stencil');
    }
    cellMass[cellIndex(x, y)] += particle.mass * (1 - fx) * (1 - fy);
    cellMass[cellIndex(x + 1, y)] += particle.mass * fx * (1 - fy);
    cellMass[cellIndex(x, y + 1)] += particle.mass * (1 - fx) * fy;
    cellMass[cellIndex(x + 1, y + 1)] += particle.mass * fx * fy;
  }
  const target = new Float64Array(cellMass.length);
  const fluidMask = new Uint8Array(cellMass.length);
  const fluid: number[] = [];
  const surface = input.surfaceMask === 'particle-field'
    ? createParticleSurfaceField2d(particles, dx) : null;
  let compressedCells = 0, maximumDensityRatio = 0, includedMass = 0;
  let fieldFluidCells = 0, massFluidCells = 0, maskDisagreements = 0;
  for (let cell = 0; cell < cellMass.length; cell++) {
    const ratio = cellMass[cell] / (restDensity * dx * dx);
    maximumDensityRatio = Math.max(maximumDensityRatio, ratio);
    const massFluid = ratio >= fluidCellThreshold;
    const x = cell % cellWidth, y = Math.floor(cell / cellWidth);
    const fieldFluid = surface
      ? surface.sample(input.origin[0] + (x + 0.5) * dx,
        input.origin[1] + (y + 0.5) * dx).value < 0 : massFluid;
    if (massFluid) massFluidCells++;
    if (fieldFluid) fieldFluidCells++;
    if (massFluid !== fieldFluid) maskDisagreements++;
    if (input.surfaceMask === 'particle-field' ? !fieldFluid : !massFluid) continue;
    if (ratio < 1e-5) throw new RangeError('Particle field selected a cell without MPM mass support');
    fluid.push(cell);
    fluidMask[cell] = 1;
    includedMass += cellMass[cell];
    if (ratio > 1 + compressionThreshold) {
      target[cell] = relaxationFraction * (ratio - 1) / dt;
      compressedCells++;
    }
  }
  const totalCellMass = cellMass.reduce((sum, mass) => sum + mass, 0);
  const massMetrics = { particleMass, cellMass: totalCellMass,
    excludedCellMass: totalCellMass - includedMass };
  const velocity = Float64Array.from(nodeVelocity);
  const gridKinetic = (values: Float64Array) => {
    let energy = 0;
    for (let node = 0; node < nodeMass.length; node++) {
      energy += 0.5 * nodeMass[node] * (values[2 * node] ** 2 + values[2 * node + 1] ** 2);
    }
    return energy;
  };
  const gridKineticBefore = gridKinetic(velocity);
  const wallReaction: [number, number] = [0, 0];
  for (let node = 0; node < nodeMass.length; node++) for (let axis = 0; axis < 2; axis++) {
    const slot = 2 * node + axis;
    if (!locked[slot]) continue;
    wallReaction[axis] -= nodeMass[node] * velocity[slot];
    velocity[slot] = 0;
  }
  if (!fluid.length) return { velocity, pressure: new Float64Array(cellMass.length),
    fluidMask, cellMasses: cellMass, rhs: new Float64Array(cellMass.length),
    fluidCells: 0, fieldFluidCells,
    massFluidCells, maskDisagreements, compressedCells: 0,
    maximumDensityRatio, ...massMetrics, iterations: 0, relativeResidual: 0,
    maxDivergenceError: 0, momentumImpulse: [0, 0], wallImpulse: wallReaction,
    gridKineticBefore, gridKineticAfter: gridKinetic(velocity) };
  const coefficient = 1 / (2 * dx);
  const nodes = (cell: number) => {
    const x = cell % cellWidth, y = Math.floor(cell / cellWidth);
    const lowerLeft = y * width + x;
    return [lowerLeft, lowerLeft + 1, lowerLeft + width, lowerLeft + width + 1] as const;
  };
  const divergence = (cell: number, values: Float64Array) => {
    const [ll, lr, ul, ur] = nodes(cell);
    return coefficient * (values[2 * lr] + values[2 * ur] - values[2 * ll] - values[2 * ul]
      + values[2 * ul + 1] + values[2 * ur + 1] - values[2 * ll + 1] - values[2 * lr + 1]);
  };
  const transpose = (pressure: Float64Array, result: Float64Array,
    wallReaction?: [number, number]) => {
    result.fill(0);
    for (const cell of fluid) {
      const [ll, lr, ul, ur] = nodes(cell), contribution = coefficient * pressure[cell];
      result[2 * ll] -= contribution; result[2 * ul] -= contribution;
      result[2 * lr] += contribution; result[2 * ur] += contribution;
      result[2 * ll + 1] -= contribution; result[2 * lr + 1] -= contribution;
      result[2 * ul + 1] += contribution; result[2 * ur + 1] += contribution;
    }
    for (let node = 0; node < nodeMass.length; node++) {
      for (let axis = 0; axis < 2; axis++) {
        const slot = 2 * node + axis;
        if (!locked[slot]) continue;
        if (wallReaction) wallReaction[axis] -= result[slot];
        result[slot] = 0;
      }
      if (nodeMass[node] <= 1e-12) {
        if (Math.abs(result[2 * node]) > 1e-12 || Math.abs(result[2 * node + 1]) > 1e-12) {
          throw new RangeError('Pressure force on empty grid node');
        }
        continue;
      }
      result[2 * node] /= nodeMass[node];
      result[2 * node + 1] /= nodeMass[node];
    }
  };
  const force = new Float64Array(nodeVelocity.length);
  const apply = (pressure: Float64Array, result: Float64Array) => {
    transpose(pressure, force);
    result.fill(0);
    for (const cell of fluid) result[cell] = divergence(cell, force);
  };
  const rhs = new Float64Array(cellMass.length);
  const pressure = new Float64Array(cellMass.length);
  const residual = new Float64Array(cellMass.length);
  const direction = new Float64Array(cellMass.length);
  const applied = new Float64Array(cellMass.length);
  for (const cell of fluid) {
    rhs[cell] = target[cell] - divergence(cell, velocity);
    residual[cell] = rhs[cell]; direction[cell] = rhs[cell];
  }
  const dot = (a: Float64Array, b: Float64Array) => fluid.reduce((sum, cell) => sum + a[cell] * b[cell], 0);
  const initialSquared = dot(rhs, rhs);
  let currentSquared = initialSquared, iterations = 0;
  while (initialSquared > 0 && Math.sqrt(currentSquared / initialSquared) > tolerance
    && iterations < maxIterations) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0) || !Number.isFinite(denominator)) {
      throw new RangeError(`Nodal pressure operator is not positive definite (iteration ${iterations}, denominator ${denominator}, relative residual ${Math.sqrt(currentSquared / initialSquared)})`);
    }
    const alpha = currentSquared / denominator;
    for (const cell of fluid) {
      pressure[cell] += alpha * direction[cell];
      residual[cell] -= alpha * applied[cell];
    }
    const nextSquared = dot(residual, residual);
    const beta = nextSquared / currentSquared;
    for (const cell of fluid) direction[cell] = residual[cell] + beta * direction[cell];
    currentSquared = nextSquared;
    iterations++;
  }
  apply(pressure, applied);
  const actualSquared = fluid.reduce((sum, cell) => sum + (rhs[cell] - applied[cell]) ** 2, 0);
  const relativeResidual = initialSquared === 0 ? 0 : Math.sqrt(actualSquared / initialSquared);
  if (relativeResidual > tolerance) throw new RangeError('Nodal pressure solve did not converge');
  transpose(pressure, force, wallReaction);
  let impulseX = 0, impulseY = 0;
  for (let node = 0; node < nodeMass.length; node++) {
    velocity[2 * node] += force[2 * node];
    velocity[2 * node + 1] += force[2 * node + 1];
    impulseX += nodeMass[node] * force[2 * node];
    impulseY += nodeMass[node] * force[2 * node + 1];
  }
  let maxDivergenceError = 0;
  for (const cell of fluid) {
    maxDivergenceError = Math.max(maxDivergenceError, Math.abs(divergence(cell, velocity) - target[cell]));
  }
  return { velocity, pressure, fluidMask, cellMasses: cellMass, rhs,
    fluidCells: fluid.length, fieldFluidCells,
    massFluidCells, maskDisagreements, compressedCells, maximumDensityRatio,
    ...massMetrics,
    iterations, relativeResidual, maxDivergenceError,
    momentumImpulse: [impulseX, impulseY], wallImpulse: wallReaction, gridKineticBefore,
    gridKineticAfter: gridKinetic(velocity) };
}
