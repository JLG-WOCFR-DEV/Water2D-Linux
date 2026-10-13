/** Bounded f64 rigid disk / MLS-MPM node velocity constraint prototype.
 * Call after nodal forces and before G2P. This solves local velocity contacts;
 * it does not replace the pressure solve or advance particles/body positions.
 */
export interface BodyNodeCoupling2dInput {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly nodeMass: Float64Array;
  /** Interleaved nodal x/y velocities, copied before the solve. */
  readonly nodeVelocity: Float64Array;
  readonly body: {
    readonly center: readonly [number, number];
    readonly radius: number;
    readonly mass: number;
    readonly inertia: number;
    readonly velocity: readonly [number, number];
    readonly angularVelocity: number;
  };
  /** Body-only external impulses accumulated before the internal contact solve. */
  readonly externalImpulse: readonly [number, number];
  readonly externalAngularImpulse?: number;
  /** Width of the active surface shell, in metres. */
  readonly contactBand: number;
  /** Fraction of tangential slip removed at each sweep, in [0, 1]. */
  readonly tangentialDrag: number;
  readonly iterations?: number;
}

export interface BodyNodeCoupling2dResult {
  readonly bodyVelocity: readonly [number, number];
  readonly bodyAngularVelocity: number;
  readonly nodeVelocity: Float64Array;
  readonly contactNodes: number;
  readonly normalContacts: number;
  readonly tangentialContacts: number;
  readonly bodyInternalImpulse: readonly [number, number];
  readonly bodyInternalAngularImpulse: number;
  readonly fluidReactionImpulse: readonly [number, number];
  readonly externalImpulse: readonly [number, number];
  readonly externalAngularImpulse: number;
  /** Internal body + fluid residual about the body centre. */
  readonly momentumResidual: readonly [number, number];
  readonly angularMomentumResidual: number;
  /** Kinetic energy of body and active grid nodes; external work is not removed. */
  readonly kineticBefore: number;
  readonly kineticAfter: number;
}

const finite = (value: number, label: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite`);
  return value;
};

export function coupleBodyNodes2d(input: BodyNodeCoupling2dInput): BodyNodeCoupling2dResult {
  const { nodeWidth: width, nodeHeight: height, origin, dx, nodeMass, nodeVelocity,
    body, externalImpulse, contactBand, tangentialDrag } = input;
  const externalAngularImpulse = input.externalAngularImpulse ?? 0;
  const iterations = input.iterations ?? 4;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 4 || height < 4 || width > 257 || height > 257
    || !Number.isSafeInteger(iterations) || iterations < 1 || iterations > 32
    || origin.length !== 2 || body.center.length !== 2 || body.velocity.length !== 2
    || externalImpulse.length !== 2 || nodeMass.length !== width * height
    || nodeVelocity.length !== 2 * nodeMass.length) {
    throw new RangeError('Invalid body/node coupling geometry');
  }
  for (const [name, value] of Object.entries({ dx, radius: body.radius,
    mass: body.mass, inertia: body.inertia, contactBand })) {
    if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive`);
  }
  if (contactBand > 2 * dx || finite(tangentialDrag, 'tangentialDrag') < 0 || tangentialDrag > 1) {
    throw new RangeError('Invalid contact band or tangential drag');
  }
  for (const value of [...origin, ...body.center, ...body.velocity,
    ...externalImpulse, body.angularVelocity, externalAngularImpulse]) finite(value, 'body vector');
  const [left, bottom] = origin;
  if (body.center[0] - body.radius - contactBand < left
    || body.center[1] - body.radius - contactBand < bottom
    || body.center[0] + body.radius + contactBand > left + (width - 1) * dx
    || body.center[1] + body.radius + contactBand > bottom + (height - 1) * dx) {
    throw new RangeError('Body contact shell leaves the grid');
  }
  for (let node = 0; node < nodeMass.length; node++) {
    if (finite(nodeMass[node], `nodeMass[${node}]`) < 0) throw new RangeError('Negative nodal mass');
    finite(nodeVelocity[2 * node], `nodeVelocity.x[${node}]`);
    finite(nodeVelocity[2 * node + 1], `nodeVelocity.y[${node}]`);
  }
  const grid = Float64Array.from(nodeVelocity);
  const active: { node: number; rx: number; ry: number; nx: number; ny: number }[] = [];
  for (let node = 0; node < nodeMass.length; node++) {
    if (nodeMass[node] <= 0) continue;
    const rx = left + node % width * dx - body.center[0];
    const ry = bottom + Math.floor(node / width) * dx - body.center[1];
    const distance = Math.hypot(rx, ry);
    if (distance === 0 || Math.abs(distance - body.radius) > contactBand) continue;
    active.push({ node, rx, ry, nx: rx / distance, ny: ry / distance });
  }
  let vx = body.velocity[0] + externalImpulse[0] / body.mass;
  let vy = body.velocity[1] + externalImpulse[1] / body.mass;
  let omega = body.angularVelocity + externalAngularImpulse / body.inertia;
  const kinetic = () => {
    let energy = 0.5 * body.mass * (vx * vx + vy * vy) + 0.5 * body.inertia * omega * omega;
    for (let node = 0; node < nodeMass.length; node++) {
      energy += 0.5 * nodeMass[node] * (grid[2 * node] ** 2 + grid[2 * node + 1] ** 2);
    }
    return energy;
  };
  if (![vx, vy, omega].every(Number.isFinite)) throw new RangeError('External body impulse overflow');
  const kineticBefore = kinetic();
  let bodyImpulseX = 0, bodyImpulseY = 0, bodyAngularImpulse = 0;
  let normalContacts = 0, tangentialContacts = 0;
  const apply = (contact: typeof active[number], dxImpulse: number, dyImpulse: number) => {
    const { node, rx, ry } = contact;
    const torque = rx * dyImpulse - ry * dxImpulse;
    vx += dxImpulse / body.mass; vy += dyImpulse / body.mass;
    omega += torque / body.inertia;
    grid[2 * node] -= dxImpulse / nodeMass[node];
    grid[2 * node + 1] -= dyImpulse / nodeMass[node];
    bodyImpulseX += dxImpulse; bodyImpulseY += dyImpulse;
    bodyAngularImpulse += torque;
  };
  for (let iteration = 0; iteration < iterations; iteration++) {
    for (const contact of active) {
      const { node, rx, ry, nx, ny } = contact;
      const inverseMass = 1 / body.mass + 1 / nodeMass[node];
      const relativeX = grid[2 * node] - (vx - omega * ry);
      const relativeY = grid[2 * node + 1] - (vy + omega * rx);
      const normalSpeed = relativeX * nx + relativeY * ny;
      if (normalSpeed < 0) {
        const lever = rx * ny - ry * nx;
        const impulse = normalSpeed / (inverseMass + lever * lever / body.inertia);
        apply(contact, impulse * nx, impulse * ny);
        normalContacts++;
      }
      if (tangentialDrag > 0) {
        const tx = -ny, ty = nx;
        const slipX = grid[2 * node] - (vx - omega * ry);
        const slipY = grid[2 * node + 1] - (vy + omega * rx);
        const slip = slipX * tx + slipY * ty;
        const lever = rx * ty - ry * tx;
        const impulse = tangentialDrag * slip
          / (inverseMass + lever * lever / body.inertia);
        if (impulse !== 0) {
          apply(contact, impulse * tx, impulse * ty);
          tangentialContacts++;
        }
      }
    }
  }
  if (![vx, vy, omega].every(Number.isFinite) || grid.some(value => !Number.isFinite(value))) {
    throw new RangeError('Body/node coupling velocity overflow');
  }
  const kineticAfter = kinetic();
  let fluidImpulseX = 0, fluidImpulseY = 0, fluidAngularImpulse = 0;
  for (let node = 0; node < nodeMass.length; node++) {
    const deltaX = nodeMass[node] * (grid[2 * node] - nodeVelocity[2 * node]);
    const deltaY = nodeMass[node] * (grid[2 * node + 1] - nodeVelocity[2 * node + 1]);
    const rx = left + node % width * dx - body.center[0];
    const ry = bottom + Math.floor(node / width) * dx - body.center[1];
    fluidImpulseX += deltaX; fluidImpulseY += deltaY;
    fluidAngularImpulse += rx * deltaY - ry * deltaX;
  }
  return {
    bodyVelocity: [vx, vy], bodyAngularVelocity: omega, nodeVelocity: grid,
    contactNodes: active.length, normalContacts, tangentialContacts,
    bodyInternalImpulse: [bodyImpulseX, bodyImpulseY],
    bodyInternalAngularImpulse: bodyAngularImpulse,
    fluidReactionImpulse: [fluidImpulseX, fluidImpulseY],
    externalImpulse: [externalImpulse[0], externalImpulse[1]], externalAngularImpulse,
    momentumResidual: [bodyImpulseX + fluidImpulseX, bodyImpulseY + fluidImpulseY],
    angularMomentumResidual: bodyAngularImpulse + fluidAngularImpulse,
    kineticBefore, kineticAfter,
  };
}
