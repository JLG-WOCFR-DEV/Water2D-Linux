/** Bounded, fixed-pose PLIC pressure bridge on the actual convex-cover P2G
 * provenance and APIC stencil energy. Full 27-node support, one connected
 * liquid and centroid quadrature are required; no fluid advection is implied. */
import { p2gVisibleNode3d,
  type VisibleNodeTransfer3d } from './mpmVisibleNodeTransfer3d';
import { tankSolidSupportDistanceLinf3d,
  type TankWallBox3d } from './mpmSharedFreeSpace3d';
import type { ThreeRegionParticle3d } from './mpmThreeRegionTransfer3d';
import { projectPlicPatchTrace3d,
  type PlicTracedPressurePatch3d } from './mpmPlicPatchTraceProjection3d';

type Vec3 = readonly [number, number, number];
export interface PlicApicPatchGeometry3d {
  readonly firstCell: number | null;
  readonly secondCell: number | null;
  readonly areaSquareMetres: number;
  /** World-space centroid of the physical PLIC patch. */
  readonly centroidMetres: Vec3;
  /** +axis on grid faces; outward from water on a free facet. */
  readonly normalUnit: Vec3;
}
export interface PlicApicPatchProjection3d {
  readonly particles: readonly ThreeRegionParticle3d[];
  readonly transfer: VisibleNodeTransfer3d;
  readonly pressurePaByCell: Float64Array;
  readonly divergenceBeforeCubicMetresPerSecond: Float64Array;
  readonly divergenceAfterCubicMetresPerSecond: Float64Array;
  readonly energyBeforeJ: number;
  readonly energyAfterJ: number;
  readonly pressureRank: number;
  readonly maximumFluxResidualCubicMetresPerSecond: number;
  readonly maximumP2gReconstructionErrorMetresPerSecond: number;
  readonly maximumFreshP2gFluxResidualCubicMetresPerSecond: number;
}
const spline = (offset: number): number => {
  const distance = Math.abs(offset);
  if (distance >= 1.5) return 0;
  if (distance <= 0.5) return 0.75 - distance * distance;
  return 0.5 * (1.5 - distance) ** 2;
};
const slotPosition = (slot: number, transfer: VisibleNodeTransfer3d,
  dimensions: Vec3, origin: Vec3, dx: number): Vec3 => {
  const node = transfer.slotNode[slot];
  return [origin[0] + node % dimensions[0] * dx,
    origin[1] + Math.floor(node / dimensions[0]) % dimensions[1] * dx,
    origin[2] + Math.floor(node / (dimensions[0] * dimensions[1])) * dx];
};
const sameTransfer = (first: VisibleNodeTransfer3d,
  second: VisibleNodeTransfer3d): boolean => first.partition === second.partition
  && first.mass.length === second.mass.length
  && first.velocity.length === second.velocity.length
  && first.slotCell.length === second.slotCell.length
  && first.nodeOffsets.length === second.nodeOffsets.length
  && first.nodeOffsets.every((value, index) =>
    value === second.nodeOffsets[index])
  && first.mass.every((value, slot) => value === second.mass[slot]
    && first.slotNode[slot] === second.slotNode[slot]
    && first.slotCell[slot] === second.slotCell[slot]
    && first.slotRegion[slot] === second.slotRegion[slot]
    && first.slotContributors[slot].length
      === second.slotContributors[slot].length
    && first.slotContributors[slot].every((particle, index) =>
      particle === second.slotContributors[slot][index]))
  && first.velocity.every((value, index) => value === second.velocity[index])
  && first.stencils.length === second.stencils.length
  && first.stencils.every((stencil, particle) =>
    stencil.length === second.stencils[particle].length
    && stencil.every((entry, index) => entry.slot
      === second.stencils[particle][index].slot
      && entry.weight === second.stencils[particle][index].weight));

/** Cholesky factor of the exact Σ m w [1,d][1,d]ᵀ APIC energy per particle. */
function metricFactors(particles: readonly ThreeRegionParticle3d[],
  transfer: VisibleNodeTransfer3d, dimensions: Vec3, origin: Vec3,
  dx: number): readonly Float64Array[] {
  return particles.map((particle, index) => {
    const gram = new Float64Array(16);
    for (const entry of transfer.stencils[index]) {
      const position = slotPosition(entry.slot, transfer,
        dimensions, origin, dx);
      const basis = [1, ...position.map((value, axis) =>
        value - particle.position[axis])];
      for (let row = 0; row < 4; row++) for (let column = 0;
        column < 4; column++)
        gram[4 * row + column] += particle.mass * entry.weight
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
          throw new RangeError('Degenerate PLIC APIC stencil metric');
        lower[4 * row + column] = Math.sqrt(value);
      } else lower[4 * row + column] = value
        / lower[4 * column + column];
    }
    return lower;
  });
}
const whitenVelocity = (q: Float64Array,
  metrics: readonly Float64Array[]): Float64Array => {
  const result = new Float64Array(q.length);
  metrics.forEach((lower, particle) => {
    for (let axis = 0; axis < 3; axis++) for (let row = 0;
      row < 4; row++) {
      let value = 0;
      for (let column = row; column < 4; column++)
        value += lower[4 * column + row]
          * q[12 * particle + 4 * axis + column];
      result[12 * particle + 4 * axis + row] = value;
    }
  });
  return result;
};
const whitenTrace = (row: Float64Array,
  metrics: readonly Float64Array[]): Float64Array => {
  const result = new Float64Array(row.length);
  metrics.forEach((lower, particle) => {
    for (let axis = 0; axis < 3; axis++) for (let k = 0; k < 4; k++) {
      let value = row[12 * particle + 4 * axis + k];
      for (let earlier = 0; earlier < k; earlier++)
        value -= lower[4 * k + earlier]
          * result[12 * particle + 4 * axis + earlier];
      result[12 * particle + 4 * axis + k] = value
        / lower[4 * k + k];
    }
  });
  return result;
};
const unwhitenVelocity = (y: Float64Array,
  metrics: readonly Float64Array[]): Float64Array => {
  const result = new Float64Array(y.length);
  metrics.forEach((lower, particle) => {
    for (let axis = 0; axis < 3; axis++) for (let row = 3;
      row >= 0; row--) {
      let value = y[12 * particle + 4 * axis + row];
      for (let column = row + 1; column < 4; column++)
        value -= lower[4 * column + row]
          * result[12 * particle + 4 * axis + column];
      result[12 * particle + 4 * axis + row] = value
        / lower[4 * row + row];
    }
  });
  return result;
};

/** Pressure of D·T·P in the physical APIC stencil metric. The caller owns the
 * PLIC geometry, but its source transfer is rebuilt and checked byte-wise. */
export function projectPlicApicP2g3d(input: {
  readonly cellCount: number;
  readonly patches: readonly PlicApicPatchGeometry3d[];
  /** Independent PLIC liquid volume for every cell, not inferred from patches. */
  readonly cellWaterVolumeCubicMetres: Float64Array;
  readonly particles: readonly ThreeRegionParticle3d[];
  readonly transfer: VisibleNodeTransfer3d;
  readonly dimensions: Vec3;
  readonly origin: Vec3;
  readonly dx: number;
  readonly walls: TankWallBox3d;
  readonly dtSeconds: number;
}): PlicApicPatchProjection3d {
  const { cellCount, patches, cellWaterVolumeCubicMetres: volumes,
    particles, transfer, dimensions, origin, dx, walls,
    dtSeconds } = input;
  if (!Number.isSafeInteger(cellCount) || cellCount < 1
    || !patches.length || !particles.length || particles.length > 4
    || transfer.partition !== 'convex-cover'
    || !(volumes instanceof Float64Array) || volumes.length !== cellCount
    || volumes.some(value => !Number.isFinite(value) || value <= 0)
    || !Number.isFinite(dx) || dx <= 0)
    throw new RangeError('Invalid bounded PLIC APIC input');
  const freshSource = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles, partition: 'convex-cover' });
  if (!sameTransfer(transfer, freshSource))
    throw new RangeError('Stale PLIC APIC P2G provenance');
  for (let slot = 0; slot < transfer.mass.length; slot++)
    if (tankSolidSupportDistanceLinf3d(slotPosition(slot, transfer,
      dimensions, origin, dx), walls) <= 1.5 * dx + 1e-12 * dx)
      throw new RangeError('PLIC APIC support approaches a solid wall');
  const parent = Int32Array.from({ length: cellCount }, (_, cell) => cell);
  const root = (start: number): number => {
    let cell = start;
    while (parent[cell] !== cell) cell = parent[cell];
    return cell;
  };
  for (const patch of patches) {
    const first = patch.firstCell, second = patch.secondCell;
    if (first === null && second === null
      || first !== null && (!Number.isSafeInteger(first)
        || first < 0 || first >= cellCount)
      || second !== null && (!Number.isSafeInteger(second)
        || second < 0 || second >= cellCount)
      || first !== null && first === second)
      throw new RangeError('Invalid PLIC APIC patch cells');
    if (first !== null && second !== null)
      parent[root(second)] = root(first);
  }
  if (Array.from({ length: cellCount }, (_, cell) => root(cell))
    .some(component => component !== root(0)))
    throw new RangeError('PLIC APIC liquid components must be connected');
  // A complete PLIC polyhedron obeys both divergence-theorem identities.
  // These checks reject a missing free facet or a duplicated shared face
  // before pressure could make the incomplete boundary look divergence-free.
  const references = Array.from({ length: cellCount }, (_, cell) =>
    patches.find(patch => patch.firstCell === cell
      || patch.secondCell === cell)?.centroidMetres);
  if (references.some(value => !value))
    throw new RangeError('PLIC APIC cell has no boundary');
  const closure = Array.from({ length: cellCount }, () =>
    new Float64Array(3));
  const closureScale = Array.from({ length: cellCount }, () =>
    new Float64Array(3));
  const moment = Array.from({ length: cellCount }, () =>
    new Float64Array(9));
  const momentScale = Array.from({ length: cellCount }, () =>
    new Float64Array(9));
  for (const patch of patches) {
    if (!Number.isFinite(patch.areaSquareMetres)
      || patch.areaSquareMetres <= 0
      || patch.centroidMetres.some(value => !Number.isFinite(value))
      || patch.normalUnit.some(value => !Number.isFinite(value))
      || Math.abs(Math.hypot(...patch.normalUnit) - 1) > 1e-10)
      throw new RangeError('Invalid PLIC APIC patch geometry');
    for (const [cell, sign] of [[patch.firstCell, 1],
      [patch.secondCell, -1]] as const) {
      if (cell === null) continue;
      const reference = references[cell]!;
      for (let axis = 0; axis < 3; axis++) {
        const fluxArea = sign * patch.areaSquareMetres
          * patch.normalUnit[axis];
        closure[cell][axis] += fluxArea;
        closureScale[cell][axis] += Math.abs(fluxArea);
        for (let column = 0; column < 3; column++) {
          const term = fluxArea
            * (patch.centroidMetres[column] - reference[column]);
          moment[cell][3 * axis + column] += term;
          momentScale[cell][3 * axis + column] += Math.abs(term);
        }
      }
    }
  }
  for (let cell = 0; cell < cellCount; cell++) {
    for (let axis = 0; axis < 3; axis++) {
      if (Math.abs(closure[cell][axis])
        > 1e-10 * closureScale[cell][axis])
        throw new RangeError('PLIC APIC liquid boundary is not closed');
      for (let column = 0; column < 3; column++) {
        const target = axis === column ? volumes[cell] : 0;
        if (Math.abs(moment[cell][3 * axis + column] - target)
          > 1e-10 * (momentScale[cell][3 * axis + column]
            + Math.abs(target)))
          throw new RangeError('PLIC APIC boundary moment disagrees with volume');
      }
    }
  }
  const q = new Float64Array(12 * particles.length);
  particles.forEach((particle, index) => {
    for (let axis = 0; axis < 3; axis++) {
      q[12 * index + 4 * axis] = particle.velocity[axis];
      for (let column = 0; column < 3; column++)
        q[12 * index + 4 * axis + column + 1]
          = particle.affine?.[3 * axis + column] ?? 0;
    }
  });
  const p2gRows = Array.from({ length: transfer.velocity.length }, () =>
    new Float64Array(q.length));
  transfer.stencils.forEach((stencil, particle) => {
    for (const entry of stencil) {
      const position = slotPosition(entry.slot, transfer,
        dimensions, origin, dx);
      const factor = particles[particle].mass * entry.weight
        / transfer.mass[entry.slot];
      for (let axis = 0; axis < 3; axis++) {
        const row = p2gRows[3 * entry.slot + axis];
        row[12 * particle + 4 * axis] += factor;
        for (let column = 0; column < 3; column++)
          row[12 * particle + 4 * axis + column + 1] += factor
            * (position[column] - particles[particle].position[column]);
      }
    }
  });
  const reconstructed = Float64Array.from(p2gRows, row => row.reduce(
    (sum, value, component) => sum + value * q[component], 0));
  const maximumP2gReconstructionErrorMetresPerSecond =
    reconstructed.reduce((max, value, index) => Math.max(max,
      Math.abs(value - transfer.velocity[index])), 0);
  const sourceScale = transfer.velocity.reduce((max, value) =>
    Math.max(max, Math.abs(value)), 0);
  if (maximumP2gReconstructionErrorMetresPerSecond
      > 1e-12 * Math.max(1, sourceScale))
    throw new RangeError('PLIC APIC P2G map disagrees with source');
  const metrics = metricFactors(particles, transfer,
    dimensions, origin, dx);
  const slotTraces: Float64Array[] = [];
  const patchTraces: PlicTracedPressurePatch3d[] = patches.map(patch => {
    if (!Number.isFinite(patch.areaSquareMetres)
      || patch.areaSquareMetres <= 0
      || patch.centroidMetres.some(value => !Number.isFinite(value))
      || patch.normalUnit.some(value => !Number.isFinite(value))
      || Math.abs(Math.hypot(...patch.normalUnit) - 1) > 1e-10)
      throw new RangeError('Invalid PLIC APIC patch geometry');
    const base = patch.centroidMetres.map((value, axis) =>
      Math.floor((value - origin[axis]) / dx - 0.5));
    const row = new Float64Array(q.length);
    const slotTrace = new Float64Array(transfer.velocity.length);
    const moment = [0, 0, 0];
    let totalWeight = 0;
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++)
      for (let ox = 0; ox < 3; ox++) {
        const indices = [base[0] + ox, base[1] + oy, base[2] + oz];
        const weight = indices.reduce((value, index, axis) => value
          * spline((patch.centroidMetres[axis] - origin[axis]
            - index * dx) / dx), 1);
        if (weight === 0) continue;
        if (indices.some((index, axis) => index < 0
          || index >= dimensions[axis]))
          throw new RangeError('PLIC APIC centroid lacks complete support');
        const node = (indices[2] * dimensions[1] + indices[1])
          * dimensions[0] + indices[0];
        const start = transfer.nodeOffsets[node];
        const end = transfer.nodeOffsets[node + 1];
        if (end - start !== 1)
          throw new RangeError('PLIC APIC centroid lacks complete support');
        totalWeight += weight;
        for (let axis = 0; axis < 3; axis++)
          moment[axis] += weight * (origin[axis] + indices[axis] * dx);
        for (let axis = 0; axis < 3; axis++) {
          const normalWeight = weight * patch.normalUnit[axis];
          if (normalWeight === 0) continue;
          slotTrace[3 * start + axis] += normalWeight;
          const p2g = p2gRows[3 * start + axis];
          for (let component = 0; component < q.length; component++)
            row[component] += normalWeight * p2g[component];
        }
      }
    if (Math.abs(totalWeight - 1) > 1e-12
      || moment.some((value, axis) => Math.abs(value
        - patch.centroidMetres[axis]) > 1e-12 * dx))
      throw new RangeError('PLIC APIC centroid does not reproduce affine flow');
    slotTraces.push(slotTrace);
    const white = whitenTrace(row, metrics);
    return { firstCell: patch.firstCell, secondCell: patch.secondCell,
      areaSquareMetres: patch.areaSquareMetres,
      trace: Array.from(white, (weight, dof) => ({ dof, weight }))
        .filter(term => term.weight !== 0) };
  });
  const projected = projectPlicPatchTrace3d({ cellCount,
    dofMassKg: new Float64Array(q.length).fill(1),
    dofVelocityMetresPerSecond: whitenVelocity(q, metrics),
    patches: patchTraces, dtSeconds });
  const corrected = unwhitenVelocity(
    projected.dofVelocityMetresPerSecond, metrics);
  const nextParticles = particles.map((particle, index) => ({ ...particle,
    velocity: [0, 1, 2].map(axis =>
      corrected[12 * index + 4 * axis]) as unknown as Vec3,
    affine: Array.from({ length: 9 }, (_, component) =>
      corrected[12 * index + 4 * Math.floor(component / 3)
        + component % 3 + 1]),
  }));
  const nextTransfer = p2gVisibleNode3d({ dimensions, origin, dx, walls,
    particles: nextParticles, partition: 'convex-cover' });
  if (nextTransfer.mass.length !== transfer.mass.length
    || nextTransfer.mass.some((value, slot) => value !== transfer.mass[slot]
      || nextTransfer.slotNode[slot] !== transfer.slotNode[slot]))
    throw new RangeError('PLIC APIC projection changed P2G topology');
  const directDivergence = new Float64Array(cellCount);
  patches.forEach((patch, index) => {
    const velocity = slotTraces[index].reduce((sum, weight, dof) =>
      sum + weight * nextTransfer.velocity[dof], 0);
    const flux = patch.areaSquareMetres * velocity;
    if (patch.firstCell !== null) directDivergence[patch.firstCell] += flux;
    if (patch.secondCell !== null) directDivergence[patch.secondCell] -= flux;
  });
  const maximumFreshP2gFluxResidualCubicMetresPerSecond =
    directDivergence.reduce((maximum, value) => Math.max(maximum,
      Math.abs(value)), 0);
  if (directDivergence.some((value, cell) => Math.abs(value
    - projected.divergenceAfterCubicMetresPerSecond[cell]) > 1e-12)
    || maximumFreshP2gFluxResidualCubicMetresPerSecond > 1e-12)
    throw new RangeError('Fresh PLIC APIC P2G flux is unresolved');
  return { particles: nextParticles, transfer: nextTransfer,
    pressurePaByCell: projected.pressurePaByCell,
    divergenceBeforeCubicMetresPerSecond:
      projected.divergenceBeforeCubicMetresPerSecond,
    divergenceAfterCubicMetresPerSecond:
      projected.divergenceAfterCubicMetresPerSecond,
    energyBeforeJ: projected.energyBeforeJ,
    energyAfterJ: projected.energyAfterJ,
    pressureRank: projected.pressureRank,
    maximumFluxResidualCubicMetresPerSecond:
      projected.maximumFluxResidualCubicMetresPerSecond,
    maximumP2gReconstructionErrorMetresPerSecond,
    maximumFreshP2gFluxResidualCubicMetresPerSecond };
}
