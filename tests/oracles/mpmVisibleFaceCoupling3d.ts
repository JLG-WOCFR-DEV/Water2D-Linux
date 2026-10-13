/** Bounded f64 trace from the convex-cover P2G slots to disjoint physical
 * faces, followed by an orthogonal pressure projection in the P2G mass
 * metric. This exposes the mass mismatch with the geometric face oracle;
 * it does not claim that the two discretizations are already equivalent. */
import { openTankIntegratedDivergence3d,
  openTankPressureTranspose3d } from './mpmOpenTankFaceOperator3d';
import type { OpenTankSupportTopology3d } from './mpmOpenTankSupportTopology3d';
import { p2gVisibleNode3d,
  type VisibleNodeTransfer3d } from './mpmVisibleNodeTransfer3d';
import type { ThreeRegionParticle3d } from './mpmThreeRegionTransfer3d';

type TraceTerm = { readonly slot: number; readonly weight: number };
export interface VisibleFaceTrace3d {
  readonly topology: OpenTankSupportTopology3d;
  readonly fluidCell: Uint8Array;
  readonly transfer: VisibleNodeTransfer3d;
  readonly rows: readonly (readonly TraceTerm[])[];
  /** Reciprocal of each diagonal face mobility; not a dual-volume mass. */
  readonly isolatedFaceResponseMassKg: Float64Array;
  /** T Mslot⁻¹ Tᵀ, with off-diagonal coupling retained explicitly. */
  readonly faceInverseMassCouplingPerKg: readonly Float64Array[];
  /** Constant fields reproduce; affine fields need this error to vanish. */
  readonly faceFirstMomentErrorMetres: Float64Array;
}

const spline = (offset: number): number => {
  const distance = Math.abs(offset);
  if (distance >= 1.5) return 0;
  if (distance <= 0.5) return 0.75 - distance * distance;
  return 0.5 * (1.5 - distance) ** 2;
};
const dot = (left: Float64Array, right: Float64Array) =>
  left.reduce((sum, value, index) => sum + value * right[index], 0);
const norm2 = (values: Float64Array) => dot(values, values);

/** An open face has two sides, so use each convex region's trace on its
 * closure. A weight sampled strictly at the face would vanish for a region
 * ending there and incorrectly discard that side's water. */
function freeRegionFaceTraces(position: readonly number[],
  walls: OpenTankSupportTopology3d['walls']): readonly boolean[] {
  const [x, y, z] = position;
  return [x >= walls.min[0] && x <= walls.max[0]
    && z >= walls.min[2] && z <= walls.max[2]
    && y >= walls.min[1],
  x <= walls.min[0], x >= walls.max[0],
  z <= walls.min[2], z >= walls.max[2],
  y >= walls.max[1], y <= walls.min[1]];
}

/** Face-center quadrature is deliberate and restricted to small, resolved
 * patches. A slot's P2G weight is continuous in particle pose, while
 * region-to-face membership depends only on fixed physical geometry. */
export function visibleFaceTrace3d(input: {
  readonly topology: OpenTankSupportTopology3d;
  readonly fluidCell: Uint8Array;
  readonly transfer: VisibleNodeTransfer3d;
  readonly particles: readonly ThreeRegionParticle3d[];
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
}): VisibleFaceTrace3d {
  const { topology, fluidCell, transfer, particles, dimensions, origin,
    dx } = input;
  const slotCount = transfer.mass.length;
  const nodeCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (transfer.partition !== 'convex-cover'
    || fluidCell.length !== topology.cellVolumeCubicMetres.length
    || fluidCell.some(value => value > 1)
    || transfer.slotNode.length !== slotCount
    || transfer.velocity.length !== 3 * slotCount
    || transfer.slotContributors.length !== slotCount
    || transfer.stencils.length !== particles.length
    || particles.length === 0
    || dimensions.some(value => !Number.isSafeInteger(value) || value < 3)
    || origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0)
    throw new RangeError('Invalid visible-face trace input');
  const depositedMass = new Float64Array(slotCount);
  for (let particle = 0; particle < particles.length; particle++) {
    const data = particles[particle];
    if (data.position.length !== 3
      || data.position.some(value => !Number.isFinite(value))
      || !Number.isFinite(data.mass) || data.mass <= 0)
      throw new RangeError('Invalid visible-face particle');
    for (const entry of transfer.stencils[particle]) {
      if (!Number.isInteger(entry.slot) || entry.slot < 0
        || entry.slot >= slotCount || !Number.isFinite(entry.weight)
        || entry.weight < 0)
        throw new RangeError('Invalid visible-face stencil');
      depositedMass[entry.slot] += data.mass * entry.weight;
    }
  }
  for (let slot = 0; slot < slotCount; slot++) {
    if (!Number.isInteger(transfer.slotNode[slot])
      || transfer.slotNode[slot] < 0 || transfer.slotNode[slot] >= nodeCount
      || !Number.isFinite(transfer.mass[slot]) || transfer.mass[slot] <= 0
      || Math.abs(transfer.mass[slot] - depositedMass[slot])
        > 1e-10 * transfer.mass[slot]
      || !transfer.slotContributors[slot].length
      || transfer.slotContributors[slot].some(particle =>
        !Number.isInteger(particle) || particle < 0
          || particle >= particles.length))
      throw new RangeError('Stale visible-face slot mass or provenance');
  }
  // Recompute the bounded source transfer: equal masses alone cannot detect
  // a changed particle pose or affine velocity used to build a slot.
  const current = p2gVisibleNode3d({ dimensions, origin, dx,
    walls: topology.walls, particles, partition: 'convex-cover' });
  if (current.mass.length !== slotCount
    || current.mass.some((mass, slot) => mass !== transfer.mass[slot]
      || current.slotNode[slot] !== transfer.slotNode[slot]
      || current.slotRegion[slot] !== transfer.slotRegion[slot]
      || current.slotContributors[slot].length
        !== transfer.slotContributors[slot].length
      || current.slotContributors[slot].some((particle, index) =>
        particle !== transfer.slotContributors[slot][index]))
    || current.velocity.some((velocity, component) =>
      velocity !== transfer.velocity[component])
    || current.stencils.some((stencil, particle) =>
      stencil.length !== transfer.stencils[particle].length
      || stencil.some((entry, index) => entry.slot
        !== transfer.stencils[particle][index].slot
        || entry.weight !== transfer.stencils[particle][index].weight)))
    throw new RangeError('Stale visible-face transfer geometry or velocity');
  const [nx, ny] = topology.intervalDimensions;
  const faceCenter = (cell: number, axis: 0 | 1 | 2,
    plane: number): readonly number[] => {
    const indices = [cell % nx, Math.floor(cell / nx) % ny,
      Math.floor(cell / (nx * ny))];
    return indices.map((index, coordinate) => coordinate === axis ? plane
      : 0.5 * (topology.breaks[coordinate][index]
        + topology.breaks[coordinate][index + 1]));
  };
  const rows: TraceTerm[][] = [];
  for (const face of topology.faces) {
    const wet = fluidCell[face.firstCell] || fluidCell[face.secondCell];
    if (!face.open || !wet) { rows.push([]); continue; }
    const center = faceCenter(face.firstCell, face.axis, face.plane);
    const regionTraces = freeRegionFaceTraces(center,
      topology.walls);
    const candidates: { slot: number; score: number }[] = [];
    for (let slot = 0; slot < slotCount; slot++) {
      const node = transfer.slotNode[slot];
      const x = node % dimensions[0];
      const y = Math.floor(node / dimensions[0]) % dimensions[1];
      const z = Math.floor(node / (dimensions[0] * dimensions[1]));
      const region = transfer.slotRegion[slot];
      if (region < -1 || region >= regionTraces.length)
        throw new RangeError('Invalid visible-face region');
      // A common slot was admitted only on a clear support by the verified
      // P2G provenance; regional slots use the same convex cover at the face.
      if (region !== -1 && !regionTraces[region]) continue;
      const score = [x, y, z].reduce((weight, index, axis) => weight
        * spline((center[axis] - origin[axis] - index * dx) / dx),
      transfer.mass[slot]);
      if (!(score > 0)) continue;
      candidates.push({ slot, score });
    }
    const total = candidates.reduce((sum, candidate) =>
      sum + candidate.score, 0);
    if (!(total > 0) || !Number.isFinite(total))
      throw new RangeError('Wet face lacks visible P2G support');
    const row = candidates.map(candidate => ({ slot: candidate.slot,
      weight: candidate.score / total }));
    rows.push(row);
  }
  const faceInverseMassCouplingPerKg = rows.map((row, firstFace) =>
    Float64Array.from(rows, (other, secondFace) => {
      if (topology.faces[firstFace].axis !== topology.faces[secondFace].axis)
        return 0;
      return row.reduce((sum, term) => {
        const match = other.find(candidate => candidate.slot === term.slot);
        return sum + (match ? term.weight * match.weight
          / transfer.mass[term.slot] : 0);
      }, 0);
    }));
  const isolatedFaceResponseMassKg = Float64Array.from(rows,
    (row, face) => {
      if (!row.length) return 0;
      const diagonal = faceInverseMassCouplingPerKg[face][face];
      if (!Number.isFinite(diagonal) || diagonal <= 0)
        throw new RangeError('Invalid face mobility');
      return 1 / diagonal;
    });
  const faceFirstMomentErrorMetres = Float64Array.from(rows,
    (row, face) => {
      if (!row.length) return 0;
      const center = faceCenter(topology.faces[face].firstCell,
        topology.faces[face].axis, topology.faces[face].plane);
      const reconstructed = [0, 0, 0];
      for (const term of row) {
        const node = transfer.slotNode[term.slot];
        const indices = [node % dimensions[0],
          Math.floor(node / dimensions[0]) % dimensions[1],
          Math.floor(node / (dimensions[0] * dimensions[1]))];
        for (let axis = 0; axis < 3; axis++)
          reconstructed[axis] += term.weight
            * (origin[axis] + indices[axis] * dx);
      }
      return Math.hypot(...reconstructed.map((value, axis) =>
        value - center[axis]));
    });
  return { topology, fluidCell: Uint8Array.from(fluidCell), transfer,
    rows, isolatedFaceResponseMassKg, faceInverseMassCouplingPerKg,
    faceFirstMomentErrorMetres };
}

export function visibleFaceVelocity3d(trace: VisibleFaceTrace3d,
  slotVelocity: Float64Array): Float64Array {
  if (slotVelocity.length !== trace.transfer.velocity.length
    || slotVelocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid visible-face slot velocity');
  return Float64Array.from(trace.rows, (row, face) => row.reduce((sum, term) =>
    sum + term.weight * slotVelocity[3 * term.slot
      + trace.topology.faces[face].axis], 0));
}

/** Exact Euclidean transpose of D·T, before division by P2G slot mass. */
export function visibleFacePressureTranspose3d(trace: VisibleFaceTrace3d,
  cellPressure: Float64Array): Float64Array {
  const faceImpulse = openTankPressureTranspose3d(trace.topology,
    cellPressure);
  const result = new Float64Array(trace.transfer.velocity.length);
  trace.rows.forEach((row, face) => {
    const axis = trace.topology.faces[face].axis;
    for (const term of row)
      result[3 * term.slot + axis] += term.weight * faceImpulse[face];
  });
  return result;
}

export interface VisibleFaceProjection3d {
  readonly velocity: Float64Array;
  readonly faceVelocityBefore: Float64Array;
  readonly faceVelocityAfter: Float64Array;
  readonly rank: number;
  readonly maximumFluidFluxResidualCubicMetresPerSecond: number;
  readonly kineticEnergyBeforeJ: number;
  readonly kineticEnergyAfterJ: number;
  readonly correctionEnergyJ: number;
  readonly momentumImpulseKgMetresPerSecond: readonly [number, number, number];
}

/** Orthogonal projection of D·T in the exact P2G slot-mass metric. */
export function projectVisibleFaceSlots3d(trace: VisibleFaceTrace3d,
  initialSlotVelocity = trace.transfer.velocity):
  VisibleFaceProjection3d {
  const { topology, transfer, fluidCell } = trace;
  if (initialSlotVelocity.length !== transfer.velocity.length
    || initialSlotVelocity.some(value => !Number.isFinite(value)))
    throw new RangeError('Invalid candidate visible-face velocity');
  const componentCount = transfer.velocity.length;
  const faceVelocityBefore = visibleFaceVelocity3d(trace, initialSlotVelocity);
  const before = openTankIntegratedDivergence3d(topology,
    faceVelocityBefore);
  const rows: Float64Array[] = [];
  for (let cell = 0; cell < fluidCell.length; cell++) {
    if (!fluidCell[cell]) continue;
    const pressure = new Float64Array(fluidCell.length);
    pressure[cell] = 1;
    const column = visibleFacePressureTranspose3d(trace, pressure);
    for (let component = 0; component < componentCount; component++)
      column[component] /= Math.sqrt(transfer.mass[Math.floor(component / 3)]);
    const length = Math.sqrt(norm2(column));
    if (length === 0) {
      if (Math.abs(before[cell]) > 1e-12)
        throw new RangeError('Unresolved wet-cell divergence');
      continue;
    }
    for (let component = 0; component < componentCount; component++)
      column[component] /= length;
    rows.push(column);
  }
  const residuals = rows.map(row => Float64Array.from(row));
  const unused = new Set(rows.map((_, index) => index));
  const basis: Float64Array[] = [];
  while (unused.size) {
    let pivot = -1, largest = -1;
    for (const index of unused) {
      const lengthSquared = norm2(residuals[index]);
      if (lengthSquared > largest) {
        largest = lengthSquared;
        pivot = index;
      }
    }
    if (Math.sqrt(largest) <= 1e-12) break;
    const vector = Float64Array.from(residuals[pivot]);
    for (let pass = 0; pass < 2; pass++) for (const earlier of basis) {
      const overlap = dot(vector, earlier);
      for (let component = 0; component < componentCount; component++)
        vector[component] -= overlap * earlier[component];
    }
    const length = Math.sqrt(norm2(vector));
    if (!(length > 1e-12))
      throw new RangeError('Visible-face rank pivot collapsed');
    for (let component = 0; component < componentCount; component++)
      vector[component] /= length;
    basis.push(vector);
    unused.delete(pivot);
    for (const index of unused) for (let pass = 0; pass < 2; pass++) {
      const overlap = dot(residuals[index], vector);
      for (let component = 0; component < componentCount; component++)
        residuals[index][component] -= overlap * vector[component];
    }
  }
  const weightedBefore = Float64Array.from(initialSlotVelocity,
    (value, component) => value
      * Math.sqrt(transfer.mass[Math.floor(component / 3)]));
  const weightedAfter = Float64Array.from(weightedBefore);
  for (let pass = 0; pass < 2; pass++) for (const vector of basis) {
    const overlap = dot(weightedAfter, vector);
    for (let component = 0; component < componentCount; component++)
      weightedAfter[component] -= overlap * vector[component];
  }
  const velocity = Float64Array.from(weightedAfter,
    (value, component) => value
      / Math.sqrt(transfer.mass[Math.floor(component / 3)]));
  const faceVelocityAfter = visibleFaceVelocity3d(trace, velocity);
  const after = openTankIntegratedDivergence3d(topology, faceVelocityAfter);
  let maximumFluidFluxResidualCubicMetresPerSecond = 0;
  let scale = 0;
  for (let cell = 0; cell < fluidCell.length; cell++) if (fluidCell[cell]) {
    maximumFluidFluxResidualCubicMetresPerSecond = Math.max(
      maximumFluidFluxResidualCubicMetresPerSecond, Math.abs(after[cell]));
    scale = Math.max(scale, Math.abs(before[cell]));
  }
  const kineticEnergyBeforeJ = 0.5 * norm2(weightedBefore);
  const kineticEnergyAfterJ = 0.5 * norm2(weightedAfter);
  const correctionEnergyJ = 0.5 * weightedAfter.reduce((sum, value,
    component) => sum + (value - weightedBefore[component]) ** 2, 0);
  const momentumImpulseKgMetresPerSecond = [0, 1, 2].map(axis =>
    transfer.mass.reduce((sum, mass, slot) => sum
      + mass * (velocity[3 * slot + axis]
        - initialSlotVelocity[3 * slot + axis]), 0)) as
    [number, number, number];
  if (maximumFluidFluxResidualCubicMetresPerSecond
      > Math.max(1e-12, 1e-10 * scale)
    || Math.abs(kineticEnergyBeforeJ - kineticEnergyAfterJ
      - correctionEnergyJ) > Math.max(1e-12, 1e-9 * kineticEnergyBeforeJ)
    || [kineticEnergyBeforeJ, kineticEnergyAfterJ, correctionEnergyJ,
      ...momentumImpulseKgMetresPerSecond].some(value =>
      !Number.isFinite(value)))
    throw new RangeError('Visible-face pressure projection unresolved');
  return { velocity, faceVelocityBefore, faceVelocityAfter,
    rank: basis.length, maximumFluidFluxResidualCubicMetresPerSecond,
    kineticEnergyBeforeJ, kineticEnergyAfterJ, correctionEnergyJ,
    momentumImpulseKgMetresPerSecond };
}

/** Fixed-pose PIC prototype: constrain D·T·P on particle velocities, where
 * P is the verified mass-normalized P2G map. The slot-only projection above
 * does not survive PIC→P2G; this one constrains the actual next P2G state.
 * Affine/APIC terms, moving occupation and volume transport are out of scope. */
export function projectVisibleFaceParticles3d(input: {
  readonly trace: VisibleFaceTrace3d;
  readonly particles: readonly ThreeRegionParticle3d[];
  readonly dimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
}): VisibleFaceProjection3d {
  const { particles, dimensions, origin, dx } = input;
  const { topology, fluidCell, transfer } = input.trace;
  if (particles.length !== transfer.stencils.length
    || particles.some(particle => particle.affine))
    throw new RangeError('Particle projection requires non-affine PIC input');
  // Validate the source before using the stencils as P. A changed pose,
  // velocity or mass invalidates both operators. Use the rebuilt T so a
  // caller-supplied row cannot silently bypass the physical face flux.
  const trace = visibleFaceTrace3d({ topology, fluidCell, transfer, particles,
    dimensions, origin, dx });
  const count = 3 * particles.length;
  const mass = Float64Array.from({ length: count }, (_, component) =>
    particles[Math.floor(component / 3)].mass);
  const beforeVelocity = Float64Array.from({ length: count },
    (_, component) => particles[Math.floor(component / 3)]
      .velocity[component % 3]);
  const faceVelocityBefore = visibleFaceVelocity3d(trace, transfer.velocity);
  const before = openTankIntegratedDivergence3d(topology,
    faceVelocityBefore);
  const rows: Float64Array[] = [];
  for (let cell = 0; cell < fluidCell.length; cell++) {
    if (!fluidCell[cell]) continue;
    const cellPressure = new Float64Array(fluidCell.length);
    cellPressure[cell] = 1;
    const slotRow = visibleFacePressureTranspose3d(trace, cellPressure);
    const row = new Float64Array(count);
    transfer.stencils.forEach((stencil, particle) => {
      for (const term of stencil) for (let axis = 0; axis < 3; axis++)
        row[3 * particle + axis] += term.weight * particles[particle].mass
          / transfer.mass[term.slot] * slotRow[3 * term.slot + axis];
    });
    for (let component = 0; component < count; component++)
      row[component] /= Math.sqrt(mass[component]);
    const length = Math.sqrt(norm2(row));
    if (length === 0) {
      if (Math.abs(before[cell]) > 1e-12)
        throw new RangeError('Unresolved particle-space wet cell');
      continue;
    }
    for (let component = 0; component < count; component++)
      row[component] /= length;
    rows.push(row);
  }
  const residuals = rows.map(row => Float64Array.from(row));
  const unused = new Set(rows.map((_, index) => index));
  const basis: Float64Array[] = [];
  while (unused.size) {
    let pivot = -1, largest = -1;
    for (const index of unused) {
      const squared = norm2(residuals[index]);
      if (squared > largest) { largest = squared; pivot = index; }
    }
    if (Math.sqrt(largest) <= 1e-12) break;
    const vector = Float64Array.from(residuals[pivot]);
    for (let pass = 0; pass < 2; pass++) for (const earlier of basis) {
      const overlap = dot(vector, earlier);
      for (let component = 0; component < count; component++)
        vector[component] -= overlap * earlier[component];
    }
    const length = Math.sqrt(norm2(vector));
    if (!(length > 1e-12))
      throw new RangeError('Particle-space rank pivot collapsed');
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
  const weightedBefore = Float64Array.from(beforeVelocity,
    (value, component) => value * Math.sqrt(mass[component]));
  const weightedAfter = Float64Array.from(weightedBefore);
  for (let pass = 0; pass < 2; pass++) for (const vector of basis) {
    const overlap = dot(weightedAfter, vector);
    for (let component = 0; component < count; component++)
      weightedAfter[component] -= overlap * vector[component];
  }
  const velocity = Float64Array.from(weightedAfter,
    (value, component) => value / Math.sqrt(mass[component]));
  const correctedParticles = particles.map((particle, index) => ({
    ...particle, velocity: [velocity[3 * index], velocity[3 * index + 1],
      velocity[3 * index + 2]] as const }));
  const nextTransfer = p2gVisibleNode3d({ dimensions, origin, dx,
    walls: topology.walls, particles: correctedParticles,
    partition: 'convex-cover' });
  if (nextTransfer.mass.length !== transfer.mass.length
    || nextTransfer.mass.some((value, index) => value !== transfer.mass[index]))
    throw new RangeError('Particle projection changed P2G geometry');
  const faceVelocityAfter = visibleFaceVelocity3d(trace,
    nextTransfer.velocity);
  const after = openTankIntegratedDivergence3d(topology, faceVelocityAfter);
  let maximumFluidFluxResidualCubicMetresPerSecond = 0, scale = 0;
  for (let cell = 0; cell < fluidCell.length; cell++) if (fluidCell[cell]) {
    maximumFluidFluxResidualCubicMetresPerSecond = Math.max(
      maximumFluidFluxResidualCubicMetresPerSecond, Math.abs(after[cell]));
    scale = Math.max(scale, Math.abs(before[cell]));
  }
  const kineticEnergyBeforeJ = 0.5 * norm2(weightedBefore);
  const kineticEnergyAfterJ = 0.5 * norm2(weightedAfter);
  const correctionEnergyJ = 0.5 * weightedAfter.reduce((sum, value,
    component) => sum + (value - weightedBefore[component]) ** 2, 0);
  const momentumImpulseKgMetresPerSecond = [0, 1, 2].map(axis =>
    particles.reduce((sum, particle, index) => sum + particle.mass
      * (velocity[3 * index + axis] - particle.velocity[axis]), 0)) as
    [number, number, number];
  if (maximumFluidFluxResidualCubicMetresPerSecond
      > Math.max(1e-12, 1e-10 * scale)
    || Math.abs(kineticEnergyBeforeJ - kineticEnergyAfterJ
      - correctionEnergyJ) > Math.max(1e-12, 1e-9 * kineticEnergyBeforeJ)
    || [kineticEnergyBeforeJ, kineticEnergyAfterJ, correctionEnergyJ,
      ...momentumImpulseKgMetresPerSecond].some(value =>
      !Number.isFinite(value)))
    throw new RangeError('Particle-space pressure projection unresolved');
  return { velocity, faceVelocityBefore, faceVelocityAfter,
    rank: basis.length, maximumFluidFluxResidualCubicMetresPerSecond,
    kineticEnergyBeforeJ, kineticEnergyAfterJ, correctionEnergyJ,
    momentumImpulseKgMetresPerSecond };
}
