/** Bounded f64 research solve for a fluid pressure field and one translating disk.
 * The pressure and body constraints share one mass-weighted system. It consumes
 * the same nodal mass/velocity and fluid-cell mask as a P2G pressure step; it
 * does not yet classify particles, update body pose, or replace the GPU solver.
 */
export interface JointBodyProjection2dInput {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly nodeMass: Float64Array;
  readonly nodeVelocity: Float64Array;
  /** (width - 1) × (height - 1); populated cells outside the disk,
   * including cells whose corners lie inside the solid. */
  readonly fluidCells: Uint8Array;
  readonly body: {
    readonly center: readonly [number, number];
    readonly radius: number;
    readonly mass: number;
    readonly velocity: readonly [number, number];
  };
  /** External body impulse, applied exactly once before internal constraints. */
  readonly externalBodyImpulse?: readonly [number, number];
  /** Prescribed solid-boundary normal velocities, in m/s. These are external
   * constraints; their impulse is reported separately from fluid/body exchange. */
  readonly wallConstraints?: readonly { readonly node: number;
    readonly normal: readonly [number, number]; readonly normalVelocity: number }[];
  readonly contactBand: number;
  readonly tolerance?: number;
  readonly maxIterations?: number;
}

export interface JointBodyProjection2dResult {
  readonly nodeVelocity: Float64Array;
  readonly bodyVelocity: readonly [number, number];
  /** Lagrange multipliers in the nodal pressure operator's impulse units. */
  readonly pressure: Float64Array;
  /** Normal impulses at admitted disk nodes, indexed by node. */
  readonly contactImpulse: Float64Array;
  readonly fluidCells: number;
  readonly cutCells: number;
  readonly contactNodes: number;
  readonly wallNodes: number;
  readonly iterations: number;
  readonly relativeResidual: number;
  readonly maximumDivergence: number;
  readonly maximumNormalSlip: number;
  readonly maximumWallSlip: number;
  readonly bodyInternalImpulse: readonly [number, number];
  /** Grid momentum change with prescribed-wall reaction removed. */
  readonly fluidInternalImpulse: readonly [number, number];
  /** Reaction delivered by the external wall to the fluid. */
  readonly wallImpulse: readonly [number, number];
  readonly momentumResidual: readonly [number, number];
  readonly kineticBefore: number;
  readonly kineticAfter: number;
}

interface Constraint {
  readonly kind: 'pressure' | 'contact' | 'wall';
  readonly index: number;
  readonly dofs: readonly number[];
  readonly coefficients: readonly number[];
  readonly target: number;
}

const finite = (value: number, label: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite`);
  return value;
};

export function projectFluidAndDisk2d(input: JointBodyProjection2dInput): JointBodyProjection2dResult {
  const { nodeWidth: width, nodeHeight: height, origin, dx, nodeMass, nodeVelocity,
    fluidCells, body, contactBand } = input;
  const walls = input.wallConstraints ?? [];
  const tolerance = input.tolerance ?? 1e-10;
  const maxIterations = input.maxIterations ?? 4096;
  const external = input.externalBodyImpulse ?? [0, 0];
  const count = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 7 || height < 7 || width > 129 || height > 129
    || origin.length !== 2 || body.center.length !== 2 || body.velocity.length !== 2
    || external.length !== 2 || nodeMass.length !== count || nodeVelocity.length !== 2 * count
    || fluidCells.length !== (width - 1) * (height - 1)
    || !Array.isArray(walls) || walls.length > count
    || !Number.isSafeInteger(maxIterations) || maxIterations < 1 || maxIterations > 8192
    || finite(tolerance, 'tolerance') <= 0 || tolerance >= 1) {
    throw new RangeError('Invalid joint projection dimensions');
  }
  for (const [name, value] of Object.entries({ dx, radius: body.radius, mass: body.mass, contactBand })) {
    if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive`);
  }
  if (contactBand > dx) throw new RangeError('Disk contact band exceeds one cell');
  for (const value of [...origin, ...body.center, ...body.velocity, ...external]) finite(value, 'vector');
  if (body.center[0] - body.radius - contactBand <= origin[0] + dx
    || body.center[1] - body.radius - contactBand <= origin[1] + dx
    || body.center[0] + body.radius + contactBand >= origin[0] + (width - 2) * dx
    || body.center[1] + body.radius + contactBand >= origin[1] + (height - 2) * dx) {
    throw new RangeError('Disk boundary leaves supported grid interior');
  }
  for (let node = 0; node < count; node++) {
    if (finite(nodeMass[node], `nodeMass[${node}]`) < 0) throw new RangeError('Negative nodal mass');
    finite(nodeVelocity[2 * node], `nodeVelocity.x[${node}]`);
    finite(nodeVelocity[2 * node + 1], `nodeVelocity.y[${node}]`);
  }
  const bodyX = 2 * count, bodyY = bodyX + 1;
  const inverseMass = new Float64Array(bodyY + 1);
  const initial = new Float64Array(bodyY + 1);
  for (let node = 0; node < count; node++) {
    if (nodeMass[node] > 0) {
      inverseMass[2 * node] = inverseMass[2 * node + 1] = 1 / nodeMass[node];
    }
    initial[2 * node] = nodeVelocity[2 * node];
    initial[2 * node + 1] = nodeVelocity[2 * node + 1];
  }
  inverseMass[bodyX] = inverseMass[bodyY] = 1 / body.mass;
  initial[bodyX] = body.velocity[0] + external[0] / body.mass;
  initial[bodyY] = body.velocity[1] + external[1] / body.mass;
  if (!Number.isFinite(initial[bodyX]) || !Number.isFinite(initial[bodyY])) {
    throw new RangeError('External body impulse overflow');
  }
  const rows: Constraint[] = [];
  const cellWidth = width - 1;
  const factor = 1 / (2 * dx);
  const geometryTolerance = dx * 1e-9;
  let cutCells = 0;
  for (let cell = 0; cell < fluidCells.length; cell++) {
    if (fluidCells[cell] !== 0 && fluidCells[cell] !== 1) throw new RangeError('Invalid fluid-cell mask');
    if (!fluidCells[cell]) continue;
    const x = cell % cellWidth, y = Math.floor(cell / cellWidth);
    const cellX = origin[0] + (x + 0.5) * dx;
    const cellY = origin[1] + (y + 0.5) * dx;
    if (Math.hypot(cellX - body.center[0], cellY - body.center[1])
      < body.radius - geometryTolerance) {
      throw new RangeError('Fluid-cell mask occupies the rigid disk');
    }
    const ll = y * width + x, lr = ll + 1, ul = ll + width, ur = ul + 1;
    const corners = [ll, lr, ul, ur];
    const dofs = new Map<number, number>();
    let cut = false;
    const terms = [-factor, factor, -factor, factor,
      -factor, -factor, factor, factor];
    for (let corner = 0; corner < 8; corner++) {
      const node = corners[corner % 4];
      let dof = 2 * node + Number(corner >= 4);
      if (nodeMass[node] <= 0) {
        const nodeX = origin[0] + node % width * dx;
        const nodeY = origin[1] + Math.floor(node / width) * dx;
        if (Math.hypot(nodeX - body.center[0], nodeY - body.center[1])
          >= body.radius - geometryTolerance) {
          throw new RangeError('Fluid-cell constraint lacks nodal mass support');
        }
        dof = corner < 4 ? bodyX : bodyY;
        cut = true;
      }
      dofs.set(dof, (dofs.get(dof) ?? 0) + terms[corner]);
    }
    if (cut) cutCells++;
    rows.push({ kind: 'pressure', index: cell,
      dofs: [...dofs.keys()], coefficients: [...dofs.values()], target: 0 });
  }
  let contactNodes = 0;
  for (let node = 0; node < count; node++) {
    if (nodeMass[node] <= 0) continue;
    const rx = origin[0] + node % width * dx - body.center[0];
    const ry = origin[1] + Math.floor(node / width) * dx - body.center[1];
    const distance = Math.hypot(rx, ry);
    if (distance < body.radius - geometryTolerance
      || distance > body.radius + contactBand + geometryTolerance) continue;
    const nx = rx / distance, ny = ry / distance;
    rows.push({ kind: 'contact', index: node,
      dofs: [2 * node, 2 * node + 1, bodyX, bodyY],
      coefficients: [nx, ny, -nx, -ny], target: 0 });
    contactNodes++;
  }
  const wallSeen = new Set<number>();
  for (const wall of walls) {
    if (!wall || !Number.isSafeInteger(wall.node) || wall.node < 0 || wall.node >= count
      || nodeMass[wall.node] <= 0 || wallSeen.has(wall.node)
      || wall.normal?.length !== 2) throw new RangeError('Invalid solid-wall node');
    const [nx, ny] = wall.normal;
    const length = Math.hypot(finite(nx, 'wall normal x'), finite(ny, 'wall normal y'));
    if (!(length > 0) || !Number.isFinite(length)) throw new RangeError('Invalid solid-wall normal');
    wallSeen.add(wall.node);
    rows.push({ kind: 'wall', index: wall.node, dofs: [2 * wall.node, 2 * wall.node + 1],
      coefficients: [nx / length, ny / length], target: finite(wall.normalVelocity, 'wall normal velocity') });
  }
  if (!rows.length || !contactNodes) throw new RangeError('Joint projection lacks fluid or body support');
  const constraint = (row: Constraint, values: Float64Array) => {
    let sum = 0;
    for (let i = 0; i < row.dofs.length; i++) sum += row.coefficients[i] * values[row.dofs[i]];
    return sum;
  };
  const transpose = (coefficients: Float64Array, output: Float64Array) => {
    output.fill(0);
    for (let row = 0; row < rows.length; row++) {
      const entry = rows[row], value = coefficients[row];
      for (let i = 0; i < entry.dofs.length; i++) {
        output[entry.dofs[i]] += entry.coefficients[i] * value;
      }
    }
  };
  const momentum = new Float64Array(initial.length);
  const projected = new Float64Array(initial.length);
  const apply = (source: Float64Array, destination: Float64Array) => {
    transpose(source, momentum);
    for (let dof = 0; dof < momentum.length; dof++) projected[dof] = momentum[dof] * inverseMass[dof];
    for (let row = 0; row < rows.length; row++) destination[row] = constraint(rows[row], projected);
  };
  const rhs = Float64Array.from(rows, row => row.target - constraint(row, initial));
  const diagonal = Float64Array.from(rows, row => row.dofs.reduce((sum, dof, i) =>
    sum + row.coefficients[i] ** 2 * inverseMass[dof], 0));
  if (diagonal.some(value => !(value > 0) || !Number.isFinite(value))) {
    throw new RangeError('Joint projection has a singular constraint row');
  }
  const dot = (a: Float64Array, b: Float64Array) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  const squaredInitial = dot(rhs, rhs);
  const solution = new Float64Array(rows.length);
  const residual = Float64Array.from(rhs);
  const preconditioned = Float64Array.from(rhs, (value, i) => value / diagonal[i]);
  const direction = Float64Array.from(preconditioned);
  const applied = new Float64Array(rows.length);
  let rz = dot(residual, preconditioned), iterations = 0;
  while (squaredInitial > 0 && Math.sqrt(dot(residual, residual) / squaredInitial) > tolerance
    && iterations < maxIterations) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0) || !Number.isFinite(denominator)) {
      throw new RangeError('Joint projection operator lost positive definiteness');
    }
    const alpha = rz / denominator;
    for (let i = 0; i < rows.length; i++) {
      solution[i] += alpha * direction[i];
      residual[i] -= alpha * applied[i];
      preconditioned[i] = residual[i] / diagonal[i];
    }
    const nextRz = dot(residual, preconditioned);
    const beta = nextRz / rz;
    for (let i = 0; i < rows.length; i++) direction[i] = preconditioned[i] + beta * direction[i];
    rz = nextRz;
    iterations++;
  }
  apply(solution, applied);
  const relativeResidual = squaredInitial === 0 ? 0
    : Math.sqrt(rows.reduce((sum, _row, i) => sum + (rhs[i] - applied[i]) ** 2, 0) / squaredInitial);
  if (!Number.isFinite(relativeResidual) || relativeResidual > tolerance) {
    throw new RangeError('Joint projection did not converge within its bound');
  }
  transpose(solution, momentum);
  const final = Float64Array.from(initial, (value, dof) => value + momentum[dof] * inverseMass[dof]);
  if (final.some(value => !Number.isFinite(value))) throw new RangeError('Joint projection velocity overflow');
  const pressure = new Float64Array(fluidCells.length);
  const contactImpulse = new Float64Array(count);
  let maximumDivergence = 0, maximumNormalSlip = 0, maximumWallSlip = 0;
  let wallImpulseX = 0, wallImpulseY = 0;
  for (let row = 0; row < rows.length; row++) {
    const entry = rows[row];
    if (entry.kind === 'pressure') {
      pressure[entry.index] = solution[row];
      maximumDivergence = Math.max(maximumDivergence, Math.abs(constraint(entry, final) - entry.target));
    } else if (entry.kind === 'contact') {
      contactImpulse[entry.index] = solution[row];
      maximumNormalSlip = Math.max(maximumNormalSlip, Math.abs(constraint(entry, final) - entry.target));
    } else {
      maximumWallSlip = Math.max(maximumWallSlip, Math.abs(constraint(entry, final) - entry.target));
      wallImpulseX += entry.coefficients[0] * solution[row];
      wallImpulseY += entry.coefficients[1] * solution[row];
    }
  }
  const nodeOutput = final.slice(0, bodyX);
  let fluidImpulseX = 0, fluidImpulseY = 0;
  let kineticBefore = 0.5 * body.mass * (initial[bodyX] ** 2 + initial[bodyY] ** 2);
  let kineticAfter = 0.5 * body.mass * (final[bodyX] ** 2 + final[bodyY] ** 2);
  for (let node = 0; node < count; node++) {
    const mass = nodeMass[node];
    fluidImpulseX += mass * (final[2 * node] - initial[2 * node]);
    fluidImpulseY += mass * (final[2 * node + 1] - initial[2 * node + 1]);
    kineticBefore += 0.5 * mass * (initial[2 * node] ** 2 + initial[2 * node + 1] ** 2);
    kineticAfter += 0.5 * mass * (final[2 * node] ** 2 + final[2 * node + 1] ** 2);
  }
  const bodyInternalImpulse: [number, number] = [momentum[bodyX], momentum[bodyY]];
  const fluidInternalImpulse: [number, number] = [fluidImpulseX - wallImpulseX,
    fluidImpulseY - wallImpulseY];
  return { nodeVelocity: nodeOutput, bodyVelocity: [final[bodyX], final[bodyY]],
    pressure, contactImpulse, fluidCells: rows.length - contactNodes - walls.length, cutCells,
    contactNodes, wallNodes: walls.length, iterations, relativeResidual,
    maximumDivergence, maximumNormalSlip, maximumWallSlip,
    bodyInternalImpulse, fluidInternalImpulse,
    wallImpulse: [wallImpulseX, wallImpulseY],
    momentumResidual: [bodyInternalImpulse[0] + fluidInternalImpulse[0],
      bodyInternalImpulse[1] + fluidInternalImpulse[1]], kineticBefore, kineticAfter };
}
