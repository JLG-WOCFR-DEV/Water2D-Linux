/** Bounded f64 particle–disk oracle. Particle masses enter the projection once;
 * no P2G/G2P approximation or moving geometry is hidden in this one-step solve.
 * Pressure rows use visible particle neighborhoods and affine-complete MLS
 * divergence; normal contact rows share the same mass-weighted projection.
 */
export interface ParticleDiskProjection2dInput {
  readonly dx: number;
  readonly particles: readonly {
    readonly position: readonly [number, number];
    readonly mass: number;
    readonly velocity: readonly [number, number];
    readonly externalImpulse?: readonly [number, number];
  }[];
  readonly body: {
    readonly center: readonly [number, number];
    readonly radius: number;
    readonly mass: number;
    readonly velocity: readonly [number, number];
  };
  readonly externalBodyImpulse?: readonly [number, number];
  readonly pressureSamples: readonly {
    readonly point: readonly [number, number];
    readonly particleIndices: readonly number[];
  }[];
  readonly supportRadius: number;
  readonly contactBand: number;
  /** Default retains the one-step wet equality oracle. */
  readonly contactLaw?: 'bilateral-wet' | 'unilateral-swept';
  /** Required for the swept unilateral velocity bound. */
  readonly dtSeconds?: number;
  readonly tolerance?: number;
  readonly maxIterations?: number;
}

export interface ParticleDiskProjection2dResult {
  readonly particleVelocity: readonly (readonly [number, number])[];
  readonly bodyVelocity: readonly [number, number];
  readonly pressureImpulse: Float64Array;
  readonly contactImpulse: Float64Array;
  readonly contactParticles: readonly number[];
  readonly activeContactParticles: readonly number[];
  readonly pressureRows: number;
  readonly iterations: number;
  readonly relativeResidual: number;
  readonly maximumRowResidualRatio: number;
  readonly maximumDivergence: number;
  readonly maximumNormalSlip: number;
  readonly maximumContactViolation: number;
  readonly maximumGradientReproductionError: number;
  /** Kinetic diagnostics use this predicted body-velocity frame. */
  readonly diagnosticFrameVelocity: readonly [number, number];
  readonly fluidInternalImpulse: readonly [number, number];
  readonly bodyInternalImpulse: readonly [number, number];
  readonly momentumResidual: readonly [number, number];
  readonly angularResidualAtBody: number;
  readonly angularResidualAtShiftedOrigin: number;
  readonly kineticBefore: number;
  readonly kineticAfter: number;
  readonly orthogonalEnergyLoss: number;
  readonly constraintWork: number;
  readonly energyIdentityResidual: number;
}

interface Row {
  readonly kind: 'pressure' | 'contact';
  readonly index: number;
  readonly dofs: readonly number[];
  readonly coefficients: readonly number[];
  readonly target: number;
}

const finite = (value: number, label: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite`);
  return value;
};

const vector = (value: readonly number[], label: string): void => {
  if (value.length !== 2 || value.some(component => !Number.isFinite(component))) {
    throw new RangeError(`${label} must be a finite 2D vector`);
  }
};

function segmentCrossesDisk(a: readonly [number, number], b: readonly [number, number],
  center: readonly [number, number], radius: number, tolerance: number): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1,
    -((a[0] - center[0]) * dx + (a[1] - center[1]) * dy) / lengthSquared)) : 0;
  return Math.hypot(a[0] + t * dx - center[0], a[1] + t * dy - center[1])
    < radius - tolerance;
}

export function projectParticlesAndDisk2d(
  input: ParticleDiskProjection2dInput): ParticleDiskProjection2dResult {
  const { dx, particles, body, pressureSamples, supportRadius, contactBand } = input;
  const tolerance = input.tolerance ?? 1e-10;
  const contactLaw = input.contactLaw ?? 'bilateral-wet';
  const dt = input.dtSeconds;
  const maxIterations = input.maxIterations ?? 4096;
  const externalBodyImpulse = input.externalBodyImpulse ?? [0, 0];
  if (!particles.length || particles.length > 512 || pressureSamples.length > 64
    || !Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 8192
    || finite(tolerance, 'tolerance') <= 0 || tolerance >= 1
    || !['bilateral-wet', 'unilateral-swept'].includes(contactLaw)
    || (contactLaw === 'unilateral-swept'
      && (dt === undefined || !Number.isFinite(dt) || dt <= 0 || dt > 1 / 60))) {
    throw new RangeError('Invalid particle–disk projection dimensions');
  }
  for (const [label, value] of Object.entries({ dx, radius: body.radius,
    bodyMass: body.mass, supportRadius, contactBand })) {
    if (finite(value, label) <= 0) throw new RangeError(`${label} must be positive`);
  }
  if (supportRadius > 4 * dx || contactBand > dx) {
    throw new RangeError('Particle–disk support exceeds bounded prototype');
  }
  vector(body.center, 'body.center'); vector(body.velocity, 'body.velocity');
  vector(externalBodyImpulse, 'externalBodyImpulse');
  const geometryTolerance = dx * 1e-9;
  const count = particles.length;
  const bodyX = 2 * count, bodyY = bodyX + 1;
  const dofs = bodyY + 1;
  const initial = new Float64Array(dofs);
  const inverseMass = new Float64Array(dofs);
  for (const [index, particle] of particles.entries()) {
    vector(particle.position, `particle ${index} position`);
    vector(particle.velocity, `particle ${index} velocity`);
    const external = particle.externalImpulse ?? [0, 0];
    vector(external, `particle ${index} externalImpulse`);
    const distance = Math.hypot(particle.position[0] - body.center[0],
      particle.position[1] - body.center[1]);
    if (finite(particle.mass, `particle ${index} mass`) <= 0
      || distance < body.radius - geometryTolerance
      || (contactLaw === 'bilateral-wet' && distance <= body.radius)) {
      throw new RangeError(`Particle ${index} is invalid or inside the rigid disk`);
    }
    inverseMass[2 * index] = inverseMass[2 * index + 1] = 1 / particle.mass;
    initial[2 * index] = particle.velocity[0] + external[0] / particle.mass;
    initial[2 * index + 1] = particle.velocity[1] + external[1] / particle.mass;
  }
  inverseMass[bodyX] = inverseMass[bodyY] = 1 / body.mass;
  initial[bodyX] = body.velocity[0] + externalBodyImpulse[0] / body.mass;
  initial[bodyY] = body.velocity[1] + externalBodyImpulse[1] / body.mass;
  if (initial.some(value => !Number.isFinite(value))) {
    throw new RangeError('External impulse overflows particle–disk velocity');
  }
  // A uniform boost cannot change any constraint. Solve in the predicted body
  // frame so large common velocities do not hide a small physical slip.
  const frameVelocity = [initial[bodyX], initial[bodyY]] as const;
  for (let index = 0; index < count; index++) {
    initial[2 * index] -= frameVelocity[0];
    initial[2 * index + 1] -= frameVelocity[1];
  }
  initial[bodyX] = initial[bodyY] = 0;
  if (initial.some(value => !Number.isFinite(value))) {
    throw new RangeError('Particle–disk relative velocity overflow');
  }
  const rows: Row[] = [];
  let maximumGradientReproductionError = 0;
  for (const [index, sample] of pressureSamples.entries()) {
    vector(sample.point, `pressure sample ${index}`);
    if (Math.hypot(sample.point[0] - body.center[0],
      sample.point[1] - body.center[1]) < body.radius - geometryTolerance) {
      throw new RangeError('Pressure sample occupies the rigid disk');
    }
    const neighbors = sample.particleIndices;
    if (neighbors.length < 3 || neighbors.length > 32
      || new Set(neighbors).size !== neighbors.length) {
      throw new RangeError('Pressure sample has invalid neighbor support');
    }
    let meanX = 0, meanY = 0;
    for (const particleIndex of neighbors) {
      if (!Number.isSafeInteger(particleIndex) || particleIndex < 0 || particleIndex >= count) {
        throw new RangeError('Pressure sample has invalid particle index');
      }
      const position = particles[particleIndex].position;
      if (Math.hypot(position[0] - sample.point[0], position[1] - sample.point[1])
        > supportRadius + geometryTolerance
        || segmentCrossesDisk(sample.point, position, body.center,
          body.radius, geometryTolerance)) {
        throw new RangeError('Pressure sample support crosses or exceeds the rigid disk');
      }
      meanX += position[0]; meanY += position[1];
    }
    meanX /= neighbors.length; meanY /= neighbors.length;
    let sxx = 0, sxy = 0, syy = 0;
    for (const particleIndex of neighbors) {
      const position = particles[particleIndex].position;
      const x = (position[0] - meanX) / dx, y = (position[1] - meanY) / dx;
      sxx += x * x; sxy += x * y; syy += y * y;
    }
    const determinant = sxx * syy - sxy * sxy;
    if (!(determinant > 1e-10 * (sxx + syy) ** 2)) {
      throw new RangeError('Pressure sample has rank-deficient visible support');
    }
    const rowDofs: number[] = [], coefficients: number[] = [];
    let sumX = 0, sumY = 0, mxx = 0, mxy = 0, myx = 0, myy = 0;
    for (const particleIndex of neighbors) {
      const position = particles[particleIndex].position;
      const x = (position[0] - meanX) / dx, y = (position[1] - meanY) / dx;
      const gx = (syy * x - sxy * y) / (determinant * dx);
      const gy = (-sxy * x + sxx * y) / (determinant * dx);
      rowDofs.push(2 * particleIndex, 2 * particleIndex + 1);
      coefficients.push(gx, gy);
      sumX += gx; sumY += gy;
      const rx = position[0] - sample.point[0];
      const ry = position[1] - sample.point[1];
      mxx += rx * gx; mxy += rx * gy;
      myx += ry * gx; myy += ry * gy;
    }
    maximumGradientReproductionError = Math.max(maximumGradientReproductionError,
      Math.abs(sumX * dx), Math.abs(sumY * dx), Math.abs(mxx - 1),
      Math.abs(mxy), Math.abs(myx), Math.abs(myy - 1));
    rows.push({ kind: 'pressure', index, dofs: rowDofs, coefficients, target: 0 });
  }
  if (maximumGradientReproductionError > 1e-8) {
    throw new RangeError('Pressure gradient does not reproduce affine fields');
  }
  const contactParticles: number[] = [];
  for (const [index, particle] of particles.entries()) {
    const rx = particle.position[0] - body.center[0];
    const ry = particle.position[1] - body.center[1];
    const distance = Math.hypot(rx, ry);
    if (distance > body.radius + contactBand + geometryTolerance) continue;
    const nx = rx / distance, ny = ry / distance;
    rows.push({ kind: 'contact', index,
      dofs: [2 * index, 2 * index + 1, bodyX, bodyY],
      coefficients: [nx, ny, -nx, -ny],
      target: contactLaw === 'unilateral-swept'
        ? -(distance - body.radius) / dt! : 0 });
    contactParticles.push(index);
  }
  if (!rows.length) throw new RangeError('Particle–disk projection has no constraints');
  const basis: Float64Array[] = [];
  for (const row of rows) {
    const weighted = new Float64Array(dofs);
    for (let i = 0; i < row.dofs.length; i++) {
      weighted[row.dofs[i]] += row.coefficients[i] * Math.sqrt(inverseMass[row.dofs[i]]);
    }
    const originalNorm = Math.hypot(...weighted);
    for (const vector of basis) {
      const component = weighted.reduce((sum, value, i) => sum + value * vector[i], 0);
      for (let i = 0; i < dofs; i++) weighted[i] -= component * vector[i];
    }
    const remainder = Math.hypot(...weighted);
    if (!(remainder > 1e-9 * originalNorm)) {
      throw new RangeError('Particle–disk projection has redundant constraints');
    }
    basis.push(Float64Array.from(weighted, value => value / remainder));
  }
  const constraint = (row: Row, state: Float64Array): number =>
    row.dofs.reduce((sum, dof, index) => sum + row.coefficients[index] * state[dof], 0);
  // A multiplier has units of momentum; compare its effect on relative
  // velocity so the contact law is unchanged when all masses are rescaled.
  const rowInverseMass = (row: Row): number =>
    row.dofs.reduce((sum, dof, index) =>
      sum + row.coefficients[index] ** 2 * inverseMass[dof], 0);
  const dualBound = (row: Row): number => tolerance * Math.max(1,
    Math.abs(row.target), Math.abs(constraint(row, initial)));
  const dot = (a: Float64Array, b: Float64Array) =>
    a.reduce((sum, value, index) => sum + value * b[index], 0);
  const solve = (activeRows: readonly Row[]) => {
    const impulse = new Float64Array(dofs);
    if (!activeRows.length) return { solution: new Float64Array(), impulse,
      final: Float64Array.from(initial), iterations: 0, relativeResidual: 0,
      maximumRowResidualRatio: 0 };
    const transpose = (multipliers: Float64Array, destination: Float64Array) => {
      destination.fill(0);
      for (let row = 0; row < activeRows.length; row++) {
        const entry = activeRows[row], multiplier = multipliers[row];
        for (let i = 0; i < entry.dofs.length; i++) {
          destination[entry.dofs[i]] += entry.coefficients[i] * multiplier;
        }
      }
    };
    const velocityDelta = new Float64Array(dofs);
    const apply = (source: Float64Array, destination: Float64Array) => {
      transpose(source, impulse);
      for (let dof = 0; dof < dofs; dof++) velocityDelta[dof] = impulse[dof] * inverseMass[dof];
      for (let row = 0; row < activeRows.length; row++) {
        destination[row] = constraint(activeRows[row], velocityDelta);
      }
    };
    const rhs = Float64Array.from(activeRows,
      row => row.target - constraint(row, initial));
    // A pressure divergence cannot mask an independent contact velocity.
    const rowBounds = Float64Array.from(rhs, (value, index) =>
      tolerance * Math.max(1, Math.abs(value), Math.abs(activeRows[index].target)));
    const diagonal = Float64Array.from(activeRows, row => row.dofs.reduce((sum, dof, i) =>
      sum + row.coefficients[i] ** 2 * inverseMass[dof], 0));
    const squaredInitial = dot(rhs, rhs);
    const solution = new Float64Array(activeRows.length);
    const residual = Float64Array.from(rhs);
    const preconditioned = Float64Array.from(rhs,
      (value, index) => value / diagonal[index]);
    const direction = Float64Array.from(preconditioned);
    const applied = new Float64Array(activeRows.length);
    let rz = dot(residual, preconditioned), iterations = 0;
    const rowsConverged = (values: Float64Array) =>
      values.every((value, index) => Math.abs(value) <= rowBounds[index]);
    while (!rowsConverged(residual) && iterations < maxIterations) {
      apply(direction, applied);
      const denominator = dot(direction, applied);
      if (!(denominator > 0) || !Number.isFinite(denominator)) {
        throw new RangeError('Particle–disk projection operator lost positive definiteness');
      }
      const alpha = rz / denominator;
      for (let row = 0; row < activeRows.length; row++) {
        solution[row] += alpha * direction[row];
        residual[row] -= alpha * applied[row];
        preconditioned[row] = residual[row] / diagonal[row];
      }
      const nextRz = dot(residual, preconditioned);
      const beta = nextRz / rz;
      for (let row = 0; row < activeRows.length; row++) {
        direction[row] = preconditioned[row] + beta * direction[row];
      }
      rz = nextRz;
      iterations++;
    }
    apply(solution, applied);
    const trueResidual = Float64Array.from(rhs,
      (value, index) => value - applied[index]);
    const relativeResidual = squaredInitial === 0 ? 0
      : Math.sqrt(dot(trueResidual, trueResidual) / squaredInitial);
    const maximumRowResidualRatio = trueResidual.reduce((maximum, value, index) =>
      Math.max(maximum, Math.abs(value) / rowBounds[index]), 0);
    if (!Number.isFinite(relativeResidual) || !Number.isFinite(maximumRowResidualRatio)
      || !rowsConverged(trueResidual)) {
      throw new RangeError('Particle–disk projection did not converge within its bound');
    }
    transpose(solution, impulse);
    const final = Float64Array.from(initial,
      (value, dof) => value + impulse[dof] * inverseMass[dof]);
    if (final.some(value => !Number.isFinite(value))) {
      throw new RangeError('Particle–disk projection velocity overflow');
    }
    return { solution, impulse, final, iterations, relativeResidual,
      maximumRowResidualRatio };
  };
  const pressureRows = rows.filter(row => row.kind === 'pressure');
  const contactRows = rows.filter(row => row.kind === 'contact');
  let activeRows = rows;
  let solved: ReturnType<typeof solve>;
  let iterations = 0;
  if (contactLaw === 'bilateral-wet') {
    solved = solve(rows);
    iterations = solved.iterations;
  } else {
    const activeContacts = new Set<number>();
    let settled = false;
    for (let pass = 0; pass < 2 * rows.length + 8; pass++) {
      activeRows = [...pressureRows, ...contactRows.filter(row => activeContacts.has(row.index))];
      solved = solve(activeRows);
      iterations += solved.iterations;
      let largestDualViolation = 0, removeIndex = -1;
      for (let row = pressureRows.length; row < activeRows.length; row++) {
        const contact = activeRows[row];
        const dualViolation = -solved.solution[row] * rowInverseMass(contact);
        const scaled = dualViolation / Math.max(1,
          Math.abs(contact.target), Math.abs(constraint(contact, initial)));
        if (scaled > largestDualViolation + tolerance) {
          largestDualViolation = scaled; removeIndex = contact.index;
        }
      }
      if (removeIndex >= 0) { activeContacts.delete(removeIndex); continue; }
      let largestViolation = 0, addIndex = -1;
      for (const row of contactRows) {
        if (activeContacts.has(row.index)) continue;
        const violation = row.target - constraint(row, solved.final);
        const scaled = violation / Math.max(1, Math.abs(row.target));
        if (scaled > largestViolation + tolerance) {
          largestViolation = scaled; addIndex = row.index;
        }
      }
      if (addIndex >= 0) { activeContacts.add(addIndex); continue; }
      settled = true;
      break;
    }
    if (!settled) throw new RangeError('Particle–disk active set did not settle');
  }
  const { solution, impulse, final, relativeResidual, maximumRowResidualRatio } = solved!;
  const activeContactParticles = activeRows.filter(row => row.kind === 'contact')
    .map(row => row.index);
  if (contactLaw === 'unilateral-swept') {
    for (let row = pressureRows.length; row < activeRows.length; row++) {
      if (-solution[row] * rowInverseMass(activeRows[row]) > dualBound(activeRows[row])) {
        throw new RangeError('Particle–disk contact dual admissibility failed');
      }
    }
  }
  let maximumContactViolation = 0;
  for (const row of contactRows) {
    const value = constraint(row, final);
    const violation = contactLaw === 'unilateral-swept'
      ? Math.max(0, row.target - value) : Math.abs(value - row.target);
    maximumContactViolation = Math.max(maximumContactViolation, violation);
    if (violation > tolerance * Math.max(1, Math.abs(row.target))) {
      throw new RangeError('Particle–disk contact complementarity failed');
    }
  }
  const constraintWork = activeRows.reduce((work, row, index) =>
    work + solution[index] * row.target, 0);
  const pressureImpulse = new Float64Array(pressureSamples.length);
  const contactImpulse = new Float64Array(count);
  let maximumDivergence = 0, maximumNormalSlip = 0;
  for (let row = 0; row < activeRows.length; row++) {
    const entry = activeRows[row], error = Math.abs(constraint(entry, final));
    if (entry.kind === 'pressure') {
      pressureImpulse[entry.index] = solution[row];
      maximumDivergence = Math.max(maximumDivergence, error);
    } else {
      contactImpulse[entry.index] = solution[row];
    }
  }
  for (const row of contactRows) {
    maximumNormalSlip = Math.max(maximumNormalSlip,
      Math.abs(constraint(row, final)));
  }
  const angular = (state: Float64Array, origin: readonly [number, number]): number => {
    let total = (body.center[0] - origin[0]) * body.mass * state[bodyY]
      - (body.center[1] - origin[1]) * body.mass * state[bodyX];
    for (let index = 0; index < count; index++) {
      const position = particles[index].position;
      total += (position[0] - origin[0]) * particles[index].mass * state[2 * index + 1]
        - (position[1] - origin[1]) * particles[index].mass * state[2 * index];
    }
    return total;
  };
  let fluidImpulseX = 0, fluidImpulseY = 0, kineticBefore = 0, kineticAfter = 0;
  let orthogonalEnergyLoss = 0;
  for (let dof = 0; dof < dofs; dof++) {
    const mass = 1 / inverseMass[dof];
    kineticBefore += 0.5 * mass * initial[dof] ** 2;
    kineticAfter += 0.5 * mass * final[dof] ** 2;
    orthogonalEnergyLoss += 0.5 * mass * (final[dof] - initial[dof]) ** 2;
    if (dof < bodyX) {
      if (dof % 2) fluidImpulseY += mass * (final[dof] - initial[dof]);
      else fluidImpulseX += mass * (final[dof] - initial[dof]);
    }
  }
  const bodyInternalImpulse: readonly [number, number] = [impulse[bodyX], impulse[bodyY]];
  const particleVelocity = particles.map((_particle, index) =>
    [final[2 * index] + frameVelocity[0],
      final[2 * index + 1] + frameVelocity[1]] as const);
  return { particleVelocity,
    bodyVelocity: [final[bodyX] + frameVelocity[0],
      final[bodyY] + frameVelocity[1]],
    pressureImpulse, contactImpulse, contactParticles, activeContactParticles,
    pressureRows: pressureSamples.length, iterations, relativeResidual,
    maximumRowResidualRatio,
    maximumDivergence, maximumNormalSlip, maximumContactViolation,
    maximumGradientReproductionError,
    diagnosticFrameVelocity: frameVelocity,
    fluidInternalImpulse: [fluidImpulseX, fluidImpulseY], bodyInternalImpulse,
    momentumResidual: [fluidImpulseX + bodyInternalImpulse[0],
      fluidImpulseY + bodyInternalImpulse[1]],
    angularResidualAtBody: angular(final, body.center) - angular(initial, body.center),
    angularResidualAtShiftedOrigin: angular(final, [body.center[0] + 1,
      body.center[1] - 0.7]) - angular(initial, [body.center[0] + 1,
      body.center[1] - 0.7]),
    kineticBefore, kineticAfter, orthogonalEnergyLoss, constraintWork,
    energyIdentityResidual: kineticBefore - kineticAfter + constraintWork
      - orthogonalEnergyLoss };
}
