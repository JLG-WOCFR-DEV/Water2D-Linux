/** Bounded 2D pressure/rigid-body coupling prototype for the MLS-MPM grid.
 * Pressure is supplied by the caller; this does not solve pressure or infer a
 * free surface. The disk represents a cylinder of finite extrusion depth.
 */
export interface BodyPressureCoupling2dInput {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly dt: number;
  readonly extrusionDepth: number;
  readonly pressure: Float64Array;
  readonly nodeMass: Float64Array;
  /** Interleaved nodal x/y velocities; never mutated by this function. */
  readonly nodeVelocity: Float64Array;
  readonly body: {
    readonly center: readonly [number, number];
    readonly radius: number;
    readonly mass: number;
    readonly velocity: readonly [number, number];
  };
  /** Gravity or other body-only forces already integrated over dt. */
  readonly externalImpulse: readonly [number, number];
  readonly surfaceSamples?: number;
}

export interface BodyPressureCoupling2dResult {
  readonly bodyVelocity: readonly [number, number];
  readonly nodeVelocity: Float64Array;
  readonly bodyPressureImpulse: readonly [number, number];
  readonly fluidReactionImpulse: readonly [number, number];
  readonly externalImpulse: readonly [number, number];
  /** Body + fluid momentum change minus declared external impulse. */
  readonly momentumResidual: readonly [number, number];
  /** Internal pressure-torque residual around the body's center, in kg·m²/s. */
  readonly angularMomentumResidual: number;
  /** Signed weights are permitted to reproduce the contact point with masked nodes. */
  readonly minimumReactionWeight: number;
}

const finite = (value: number, label: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite`);
  return value;
};

export function coupleBodyPressure2d(input: BodyPressureCoupling2dInput): BodyPressureCoupling2dResult {
  const { nodeWidth: width, nodeHeight: height, origin, dx, dt, extrusionDepth,
    pressure, nodeMass, nodeVelocity, body, externalImpulse } = input;
  const samples = input.surfaceSamples ?? 2048;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 4 || height < 4 || width > 257 || height > 257
    || !Number.isSafeInteger(samples) || samples < 64 || samples > 8192
    || origin.length !== 2 || body.center.length !== 2 || body.velocity.length !== 2
    || externalImpulse.length !== 2 || pressure.length !== width * height
    || nodeMass.length !== pressure.length || nodeVelocity.length !== 2 * pressure.length) {
    throw new RangeError('Invalid pressure coupling geometry');
  }
  for (const [name, value] of Object.entries({ dx, dt, extrusionDepth, radius: body.radius, mass: body.mass })) {
    if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive`);
  }
  for (const value of [...origin, ...body.center, ...body.velocity, ...externalImpulse]) finite(value, 'vector component');
  const [left, bottom] = origin;
  if (body.center[0] - body.radius < left || body.center[1] - body.radius < bottom
    || body.center[0] + body.radius >= left + (width - 1) * dx
    || body.center[1] + body.radius >= bottom + (height - 1) * dx) {
    throw new RangeError('Body contour leaves the pressure grid');
  }
  for (let i = 0; i < pressure.length; i++) {
    finite(pressure[i], `pressure[${i}]`);
    if (finite(nodeMass[i], `nodeMass[${i}]`) < 0) throw new RangeError('Negative nodal mass');
    finite(nodeVelocity[2 * i], `nodeVelocity.x[${i}]`);
    finite(nodeVelocity[2 * i + 1], `nodeVelocity.y[${i}]`);
  }

  const gridImpulse = new Float64Array(nodeVelocity.length);
  let bodyImpulseX = 0, bodyImpulseY = 0, bodyAngularImpulse = 0;
  let minimumReactionWeight = 0;
  const arc = 2 * Math.PI * body.radius * extrusionDepth / samples;
  if (!Number.isFinite(arc)) throw new RangeError('Pressure contour measure overflow');
  for (let sample = 0; sample < samples; sample++) {
    const angle = 2 * Math.PI * (sample + 0.5) / samples;
    const nx = Math.cos(angle), ny = Math.sin(angle);
    const x = body.center[0] + body.radius * nx;
    const y = body.center[1] + body.radius * ny;
    const gx = (x - left) / dx, gy = (y - bottom) / dx;
    const ix = Math.floor(gx), iy = Math.floor(gy);
    const tx = gx - ix, ty = gy - iy;
    const nodes = [iy * width + ix, iy * width + ix + 1,
      (iy + 1) * width + ix, (iy + 1) * width + ix + 1];
    const weights = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty];
    let sampledPressure = 0;
    for (let corner = 0; corner < 4; corner++) {
      sampledPressure += weights[corner] * pressure[nodes[corner]];
    }
    const impulseX = -sampledPressure * nx * arc * dt;
    const impulseY = -sampledPressure * ny * arc * dt;
    if (!Number.isFinite(impulseX) || !Number.isFinite(impulseY)) {
      throw new RangeError('Pressure impulse overflow');
    }
    bodyImpulseX += impulseX; bodyImpulseY += impulseY;
    bodyAngularImpulse += (x - body.center[0]) * impulseY - (y - body.center[1]) * impulseX;
    if (impulseX === 0 && impulseY === 0) continue;

    // Reproduce constants and linear position even when interior nodes have no
    // fluid mass. This makes each pressure pair conserve linear and angular
    // impulse. The correction may be signed; it is a research stencil, not yet
    // the qualified product transfer.
    const candidates: { node: number; qx: number; qy: number; base: number }[] = [];
    let baseSum = 0, meanX = 0, meanY = 0;
    for (let sy = Math.max(0, iy - 2); sy <= Math.min(height - 1, iy + 3); sy++) {
      for (let sx = Math.max(0, ix - 2); sx <= Math.min(width - 1, ix + 3); sx++) {
        const node = sy * width + sx;
        if (nodeMass[node] <= 0) continue;
        const qx = sx - gx, qy = sy - gy;
        const base = Math.exp(-(qx * qx + qy * qy) / 4.5);
        candidates.push({ node, qx, qy, base });
        baseSum += base; meanX += base * qx; meanY += base * qy;
      }
    }
    if (candidates.length < 3 || baseSum <= 0) {
      throw new RangeError('Pressure traction has no active fluid stencil for its reaction');
    }
    meanX /= baseSum; meanY /= baseSum;
    let covXX = 0, covXY = 0, covYY = 0;
    for (const candidate of candidates) {
      const qx = candidate.qx - meanX, qy = candidate.qy - meanY;
      covXX += candidate.base * qx * qx;
      covXY += candidate.base * qx * qy;
      covYY += candidate.base * qy * qy;
    }
    covXX /= baseSum; covXY /= baseSum; covYY /= baseSum;
    const determinant = covXX * covYY - covXY * covXY;
    if (!(determinant > 1e-12)) {
      throw new RangeError('Pressure reaction stencil cannot reproduce the contact point');
    }
    const correctionX = (-covYY * meanX + covXY * meanY) / determinant;
    const correctionY = (covXY * meanX - covXX * meanY) / determinant;
    for (const candidate of candidates) {
      const share = candidate.base / baseSum * (1
        + correctionX * (candidate.qx - meanX)
        + correctionY * (candidate.qy - meanY));
      minimumReactionWeight = Math.min(minimumReactionWeight, share);
      gridImpulse[2 * candidate.node] -= impulseX * share;
      gridImpulse[2 * candidate.node + 1] -= impulseY * share;
    }
  }
  const updatedGrid = Float64Array.from(nodeVelocity);
  let fluidImpulseX = 0, fluidImpulseY = 0, fluidAngularImpulse = 0;
  for (let node = 0; node < nodeMass.length; node++) {
    if (nodeMass[node] <= 0) continue;
    updatedGrid[2 * node] += gridImpulse[2 * node] / nodeMass[node];
    updatedGrid[2 * node + 1] += gridImpulse[2 * node + 1] / nodeMass[node];
    if (!Number.isFinite(updatedGrid[2 * node]) || !Number.isFinite(updatedGrid[2 * node + 1])) {
      throw new RangeError('Fluid velocity overflow after pressure reaction');
    }
    fluidImpulseX += gridImpulse[2 * node];
    fluidImpulseY += gridImpulse[2 * node + 1];
    const nodeX = left + node % width * dx - body.center[0];
    const nodeY = bottom + Math.floor(node / width) * dx - body.center[1];
    fluidAngularImpulse += nodeX * gridImpulse[2 * node + 1] - nodeY * gridImpulse[2 * node];
  }
  const bodyVelocity: [number, number] = [
    body.velocity[0] + (bodyImpulseX + externalImpulse[0]) / body.mass,
    body.velocity[1] + (bodyImpulseY + externalImpulse[1]) / body.mass,
  ];
  if (!bodyVelocity.every(Number.isFinite)) throw new RangeError('Body velocity overflow after pressure');
  return {
    bodyVelocity, nodeVelocity: updatedGrid,
    bodyPressureImpulse: [bodyImpulseX, bodyImpulseY],
    fluidReactionImpulse: [fluidImpulseX, fluidImpulseY],
    externalImpulse: [externalImpulse[0], externalImpulse[1]],
    momentumResidual: [bodyImpulseX + fluidImpulseX, bodyImpulseY + fluidImpulseY],
    angularMomentumResidual: bodyAngularImpulse + fluidAngularImpulse,
    minimumReactionWeight,
  };
}
