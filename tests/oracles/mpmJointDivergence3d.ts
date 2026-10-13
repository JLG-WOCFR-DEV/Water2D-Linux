/** Bounded f64 orthogonal oracle for simultaneous cell, APIC and boundary
 * constraints. It is a rank-revealing reference, not a product GPU solver. */
import type { TankFaceConstraint3d } from './mpmTankFaceConstraint3d';
import type { RimChannelConstraint3d } from './mpmRimChannelConstraint3d';

type Kind = 'cell' | 'apic' | 'tank' | 'exterior' | 'rim';
type Term = { readonly component: number; readonly coefficient: number };
type Row = { readonly kind: Kind; readonly terms: readonly Term[] };

export interface MpmJointDivergence3dInput {
  readonly nodeDimensions: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly dx: number;
  readonly channels: 1 | 2;
  readonly particles: readonly { readonly position: readonly number[];
    readonly channel: number }[];
  readonly nodeMass: Float64Array;
  readonly nodeVelocity: Float64Array;
  readonly fluidMask: Uint8Array;
  /** 0 free, 1 tank, 2 exterior; fixed zero-normal rows on active nodes. */
  readonly lockedNormalOwner?: Uint8Array;
  readonly tankFaceConstraints?: readonly TankFaceConstraint3d[];
  readonly rimChannelConstraints?: readonly RimChannelConstraint3d[];
  /** Relative weighted-row rank cutoff; no fictitious mass or Gram ridge. */
  readonly rankTolerance?: number;
}

export interface MpmJointDivergence3dResult {
  readonly velocity: Float64Array;
  readonly constraintRows: number;
  readonly rank: number;
  readonly dependentRows: number;
  readonly activeComponents: number;
  readonly rankTolerance: number;
  readonly minimumAcceptedPivotRatio: number;
  readonly maximumBasisOrthogonalityError: number;
  readonly residualByKind: Readonly<Record<Kind, number>>;
  readonly kineticBefore: number;
  readonly kineticAfter: number;
  readonly energyIdentityError: number;
  readonly momentumImpulse: readonly [number, number, number];
}

const weights = (fraction: number) => [0.5 * (1.5 - fraction) ** 2,
  0.75 - (fraction - 1) ** 2, 0.5 * (fraction - 0.5) ** 2] as const;
const squared = (values: Float64Array) => values.reduce((sum, value) => sum + value * value, 0);
const dot = (left: Float64Array, right: Float64Array) =>
  left.reduce((sum, value, index) => sum + value * right[index], 0);

export function projectMpmJointDivergence3d(
  input: MpmJointDivergence3dInput): MpmJointDivergence3dResult {
  const [nx, ny, nz] = input.nodeDimensions;
  const { dx, channels, nodeMass, nodeVelocity, fluidMask } = input;
  const [cx, cy, cz] = [nx - 1, ny - 1, nz - 1];
  const rankTolerance = input.rankTolerance ?? 1e-10;
  if (![nx, ny, nz].every(value => Number.isSafeInteger(value) && value >= 7 && value <= 51)
    || input.origin.length !== 3 || input.origin.some(value => !Number.isFinite(value))
    || !Number.isFinite(dx) || dx <= 0 || (channels !== 1 && channels !== 2)
    || nodeMass.length !== nx * ny * nz * channels
    || nodeVelocity.length !== nodeMass.length * 3
    || fluidMask.length !== cx * cy * cz * channels
    || input.lockedNormalOwner && input.lockedNormalOwner.length !== nodeVelocity.length
    || input.particles.length > 256
    || !Number.isFinite(rankTolerance) || rankTolerance <= 0 || rankTolerance >= 1e-4) {
    throw new RangeError('Invalid bounded joint projection geometry');
  }
  for (let slot = 0; slot < nodeMass.length; slot++) {
    const mass = nodeMass[slot];
    if (!Number.isFinite(mass) || mass < 0) throw new RangeError('Invalid node mass');
    for (let axis = 0; axis < 3; axis++) {
      const value = nodeVelocity[3 * slot + axis];
      if (!Number.isFinite(value) || mass === 0 && value !== 0)
        throw new RangeError('Invalid velocity on an empty node');
    }
  }
  const rows: Row[] = [];
  const active = new Set<number>();
  const add = (kind: Kind, terms: Term[]) => {
    const retained = terms.filter(term => {
      if (!Number.isInteger(term.component) || term.component < 0
        || term.component >= nodeVelocity.length || !Number.isFinite(term.coefficient)) {
        throw new RangeError('Invalid joint constraint component');
      }
      return term.coefficient !== 0 && nodeMass[Math.floor(term.component / 3)] > 0;
    });
    if (!retained.length) return;
    for (const term of retained) active.add(term.component);
    rows.push({ kind, terms: retained });
  };
  const node = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const coefficient = 1 / (4 * dx);
  for (let cell = 0; cell < fluidMask.length; cell++) {
    if (!fluidMask[cell]) continue;
    const channel = cell % channels;
    let base = Math.floor(cell / channels);
    const x = base % cx; base = Math.floor(base / cx);
    const y = base % cy, z = Math.floor(base / cy);
    const terms: Term[] = [];
    for (let oz = 0; oz <= 1; oz++) for (let oy = 0; oy <= 1; oy++) {
      for (let ox = 0; ox <= 1; ox++) {
        const component = 3 * (node(x + ox, y + oy, z + oz) * channels + channel);
        terms.push({ component, coefficient: coefficient * (ox ? 1 : -1) },
          { component: component + 1, coefficient: coefficient * (oy ? 1 : -1) },
          { component: component + 2, coefficient: coefficient * (oz ? 1 : -1) });
      }
    }
    add('cell', terms);
  }
  for (const [index, particle] of input.particles.entries()) {
    if (particle.position.length !== 3 || particle.position.some(value => !Number.isFinite(value))
      || !Number.isInteger(particle.channel) || particle.channel < 0
      || particle.channel >= channels) throw new RangeError(`Invalid particle ${index}`);
    const grid = particle.position.map((value, axis) => (value - input.origin[axis]) / dx);
    const base = grid.map(value => Math.floor(value - 0.5));
    if (base.some((value, axis) => value < 0
      || value + 2 >= input.nodeDimensions[axis])) {
      throw new RangeError(`Particle ${index} left the full APIC stencil`);
    }
    const fraction = grid.map((value, axis) => value - base[axis]);
    const axisWeights = fraction.map(weights);
    const terms: Term[] = [];
    for (let oz = 0; oz < 3; oz++) for (let oy = 0; oy < 3; oy++) {
      for (let ox = 0; ox < 3; ox++) {
        const weight = axisWeights[0][ox] * axisWeights[1][oy] * axisWeights[2][oz];
        const component = 3 * (node(base[0] + ox, base[1] + oy, base[2] + oz)
          * channels + particle.channel);
        terms.push({ component, coefficient: 4 * weight * (ox - fraction[0]) / dx },
          { component: component + 1, coefficient: 4 * weight * (oy - fraction[1]) / dx },
          { component: component + 2, coefficient: 4 * weight * (oz - fraction[2]) / dx });
      }
    }
    add('apic', terms);
  }
  if (input.lockedNormalOwner) for (let component = 0;
    component < input.lockedNormalOwner.length; component++) {
    const owner = input.lockedNormalOwner[component];
    if (owner > 2) throw new RangeError('Invalid static normal owner');
    if (owner) add(owner === 1 ? 'tank' : 'exterior', [{ component, coefficient: 1 }]);
  }
  for (const row of input.tankFaceConstraints ?? []) {
    if (row.indices.length !== row.weights.length || row.axis < 0 || row.axis > 2)
      throw new RangeError('Invalid tank face row');
    add('tank', row.indices.map((component, index) => ({
      component, coefficient: row.weights[index] })));
  }
  for (const row of input.rimChannelConstraints ?? []) {
    if (row.massFirst <= 0 || row.massSecond <= 0
      || row.massFirst !== nodeMass[Math.floor(row.first / 3)]
      || row.massSecond !== nodeMass[Math.floor(row.second / 3)]) {
      throw new RangeError('Stale rim constraint masses');
    }
    add('rim', [{ component: row.first, coefficient: 1 },
      { component: row.second, coefficient: -1 }]);
  }
  const components = [...active].sort((a, b) => a - b);
  if (rows.length > 256 || components.length > 4096)
    throw new RangeError('Joint f64 reference exceeds bounded row/component count');
  const column = new Map(components.map((component, index) => [component, index]));
  const normalizedRows = rows.map(row => {
    const weighted = new Float64Array(components.length);
    for (const term of row.terms) {
      const mass = nodeMass[Math.floor(term.component / 3)];
      weighted[column.get(term.component)!] += term.coefficient / Math.sqrt(mass);
    }
    const norm = Math.sqrt(squared(weighted));
    if (!Number.isFinite(norm) || norm <= 0) throw new RangeError('Degenerate weighted row');
    for (let index = 0; index < weighted.length; index++) weighted[index] /= norm;
    return weighted;
  });
  const residuals = normalizedRows.map(row => Float64Array.from(row));
  const remaining = new Set(rows.map((_, index) => index));
  const basis: Float64Array[] = [];
  let minimumAcceptedPivotRatio = 1;
  while (remaining.size) {
    let pivot = -1, pivotSquared = -1;
    for (const index of remaining) {
      const norm = squared(residuals[index]);
      if (norm > pivotSquared) { pivotSquared = norm; pivot = index; }
    }
    const pivotRatio = Math.sqrt(pivotSquared);
    if (pivotRatio <= rankTolerance) break;
    minimumAcceptedPivotRatio = Math.min(minimumAcceptedPivotRatio, pivotRatio);
    const vector = Float64Array.from(residuals[pivot]);
    for (let pass = 0; pass < 2; pass++) for (const earlier of basis) {
      const overlap = dot(vector, earlier);
      for (let component = 0; component < vector.length; component++)
        vector[component] -= overlap * earlier[component];
    }
    const norm = Math.sqrt(squared(vector));
    if (!(norm > rankTolerance)) throw new RangeError('Joint rank pivot collapsed');
    for (let component = 0; component < vector.length; component++) vector[component] /= norm;
    basis.push(vector);
    remaining.delete(pivot);
    for (const index of remaining) for (let pass = 0; pass < 2; pass++) {
      const overlap = dot(residuals[index], vector);
      for (let component = 0; component < vector.length; component++)
        residuals[index][component] -= overlap * vector[component];
    }
  }
  let maximumBasisOrthogonalityError = 0;
  for (let left = 0; left < basis.length; left++) for (let right = 0; right <= left; right++) {
    maximumBasisOrthogonalityError = Math.max(maximumBasisOrthogonalityError,
      Math.abs(dot(basis[left], basis[right]) - (left === right ? 1 : 0)));
  }
  const before = new Float64Array(components.length);
  for (let index = 0; index < components.length; index++) {
    const component = components[index];
    before[index] = Math.sqrt(nodeMass[Math.floor(component / 3)]) * nodeVelocity[component];
  }
  const after = Float64Array.from(before);
  for (let pass = 0; pass < 2; pass++) for (const vector of basis) {
    const overlap = dot(after, vector);
    for (let index = 0; index < after.length; index++) after[index] -= overlap * vector[index];
  }
  const velocity = Float64Array.from(nodeVelocity);
  for (let index = 0; index < components.length; index++) {
    const component = components[index];
    velocity[component] = after[index] / Math.sqrt(nodeMass[Math.floor(component / 3)]);
  }
  const residualByKind: Record<Kind, number> = { cell: 0, apic: 0,
    tank: 0, exterior: 0, rim: 0 };
  for (const row of rows) {
    let residual = 0;
    for (const term of row.terms) residual += term.coefficient * velocity[term.component];
    residualByKind[row.kind] = Math.max(residualByKind[row.kind], Math.abs(residual));
  }
  const unresolved = residualByKind.cell > 1e-8 || residualByKind.apic > 1e-8
    || residualByKind.tank > 1e-10 || residualByKind.exterior > 1e-10
    || residualByKind.rim > 1e-10;
  if (unresolved) {
    // The default rank decision can hide a physically independent row under
    // extreme mass contrast. Retry only when its f64 residual exposes that
    // error; an explicit cutoff is never silently overridden.
    if (input.rankTolerance === undefined)
      return projectMpmJointDivergence3d({ ...input, rankTolerance: 1e-14 });
    throw new RangeError(`Joint constraints unresolved at rank tolerance ${rankTolerance}: ${JSON.stringify(residualByKind)}`);
  }
  let kineticBefore = 0, kineticAfter = 0, correctionEnergy = 0;
  const momentumImpulse: [number, number, number] = [0, 0, 0];
  for (let slot = 0; slot < nodeMass.length; slot++) for (let axis = 0; axis < 3; axis++) {
    const component = 3 * slot + axis, mass = nodeMass[slot];
    kineticBefore += 0.5 * mass * nodeVelocity[component] ** 2;
    kineticAfter += 0.5 * mass * velocity[component] ** 2;
    correctionEnergy += 0.5 * mass * (velocity[component] - nodeVelocity[component]) ** 2;
    momentumImpulse[axis] += mass * (velocity[component] - nodeVelocity[component]);
  }
  return { velocity, constraintRows: rows.length, rank: basis.length,
    dependentRows: rows.length - basis.length, activeComponents: components.length,
    rankTolerance,
    minimumAcceptedPivotRatio, maximumBasisOrthogonalityError,
    residualByKind, kineticBefore, kineticAfter,
    energyIdentityError: kineticBefore - kineticAfter - correctionEnergy,
    momentumImpulse };
}
