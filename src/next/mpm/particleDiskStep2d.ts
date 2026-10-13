import { projectParticlesAndDisk2d, type ParticleDiskProjection2dInput,
  type ParticleDiskProjection2dResult } from './particleDiskProjection2d';

type Vec2 = readonly [number, number];
export interface ParticleDiskState2d {
  readonly particles: readonly {
    readonly position: Vec2; readonly mass: number; readonly velocity: Vec2;
  }[];
  readonly body: {
    readonly center: Vec2; readonly radius: number; readonly mass: number;
    readonly velocity: Vec2;
  };
}
export interface ParticleDiskStep2dInput {
  readonly state: ParticleDiskState2d;
  readonly dtSeconds: number;
  readonly dx: number;
  readonly contactBand: number;
  readonly supportRadius: number;
  readonly pressureSamples?: ParticleDiskProjection2dInput['pressureSamples'];
  /** Forces in newtons, held constant for one bounded step. */
  readonly particleExternalForces?: readonly Vec2[];
  readonly bodyExternalForce?: Vec2;
  readonly tolerance?: number;
}
export interface ParticleDiskStep2dResult {
  readonly state: ParticleDiskState2d;
  readonly projection: ParticleDiskProjection2dResult | null;
  readonly ledger: {
    readonly massKg: number;
    readonly externalImpulse: Vec2;
    readonly momentumResidual: Vec2;
    readonly externalAngularImpulse: number;
    readonly angularResidual: number;
    readonly externalWorkJoules: number;
    readonly internalDissipationJoules: number;
    readonly energyResidualJoules: number;
    readonly minimumSweptClearanceMetres: number;
    readonly maximumRelativeTravelMetres: number;
  };
}

const cross = (a: Vec2, b: Vec2): number => a[0] * b[1] - a[1] * b[0];
const finiteVec = (value: Vec2, label: string): void => {
  if (value.length !== 2 || !value.every(Number.isFinite)) {
    throw new RangeError(`${label} must be a finite 2D vector`);
  }
};
const momentum = (state: ParticleDiskState2d): Vec2 => {
  let x = state.body.mass * state.body.velocity[0];
  let y = state.body.mass * state.body.velocity[1];
  for (const particle of state.particles) {
    x += particle.mass * particle.velocity[0];
    y += particle.mass * particle.velocity[1];
  }
  return [x, y];
};
const angular = (state: ParticleDiskState2d): number => {
  let total = state.body.mass * cross(state.body.center, state.body.velocity);
  for (const particle of state.particles) {
    total += particle.mass * cross(particle.position, particle.velocity);
  }
  return total;
};
const energy = (state: ParticleDiskState2d): number => {
  let total = 0.5 * state.body.mass * (state.body.velocity[0] ** 2
    + state.body.velocity[1] ** 2);
  for (const particle of state.particles) {
    total += 0.5 * particle.mass * (particle.velocity[0] ** 2
      + particle.velocity[1] ** 2);
  }
  return total;
};
const segmentDistance = (a: Vec2, b: Vec2): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1,
    -(a[0] * dx + a[1] * dy) / lengthSquared)) : 0;
  return Math.hypot(a[0] + t * dx, a[1] + t * dy);
};

/** One fixed Euler/advection step around a translating disk. This is a
 * transactionally rejected 2D trajectory oracle, not a fluid backend: no
 * pressure topology, hydrostatics, walls, spin or volume is inferred here. */
export function stepParticlesAndDisk2d(input: ParticleDiskStep2dInput): ParticleDiskStep2dResult {
  const { state, dtSeconds: dt, dx, contactBand, supportRadius } = input;
  const { body, particles } = state;
  const pressureSamples = input.pressureSamples ?? [];
  const bodyForce = input.bodyExternalForce ?? [0, 0];
  const particleForces = input.particleExternalForces
    ?? particles.map(() => [0, 0] as const);
  if (!Number.isFinite(dt) || dt <= 0 || dt > 1 / 60
    || !Number.isFinite(dx) || dx <= 0
    || !Number.isFinite(contactBand) || contactBand <= 0 || contactBand > dx
    || !Number.isFinite(supportRadius) || supportRadius <= 0 || supportRadius > 4 * dx
    || !particles.length || particles.length > 512
    || particleForces.length !== particles.length || pressureSamples.length > 64
    || !Number.isFinite(body.radius) || body.radius <= 0
    || !Number.isFinite(body.mass) || body.mass <= 0) {
    throw new RangeError('Invalid particle–disk trajectory dimensions');
  }
  finiteVec(body.center, 'body.center'); finiteVec(body.velocity, 'body.velocity');
  finiteVec(bodyForce, 'bodyExternalForce');
  const tolerance = dx * 1e-9;
  const originalMomentum = momentum(state), originalAngular = angular(state);
  const originalEnergy = energy(state);
  let forceX = bodyForce[0], forceY = bodyForce[1];
  let externalAngularImpulse = dt * cross(body.center, bodyForce);
  let externalWork = dt * (body.velocity[0] * bodyForce[0]
    + body.velocity[1] * bodyForce[1])
    + dt * dt * (bodyForce[0] ** 2 + bodyForce[1] ** 2) / (2 * body.mass);
  const predictedBody: Vec2 = [body.velocity[0] + dt * bodyForce[0] / body.mass,
    body.velocity[1] + dt * bodyForce[1] / body.mass];
  const predictedParticles = particles.map((particle, index) => {
    const force = particleForces[index];
    finiteVec(particle.position, `particle ${index} position`);
    finiteVec(particle.velocity, `particle ${index} velocity`);
    finiteVec(force, `particle ${index} externalForce`);
    if (!Number.isFinite(particle.mass) || particle.mass <= 0
      || Math.hypot(particle.position[0] - body.center[0],
        particle.position[1] - body.center[1]) < body.radius - tolerance) {
      throw new RangeError(`Invalid particle ${index} or initial disk overlap`);
    }
    forceX += force[0]; forceY += force[1];
    externalAngularImpulse += dt * cross(particle.position, force);
    externalWork += dt * (particle.velocity[0] * force[0]
      + particle.velocity[1] * force[1])
      + dt * dt * (force[0] ** 2 + force[1] ** 2) / (2 * particle.mass);
    return [particle.velocity[0] + dt * force[0] / particle.mass,
      particle.velocity[1] + dt * force[1] / particle.mass] as const;
  });
  if (![...predictedBody, ...predictedParticles.flat()].every(Number.isFinite)) {
    throw new RangeError('External force overflows predicted velocity');
  }
  let maximumRelativeTravelMetres = 0, anyContact = false;
  for (const [index, particle] of particles.entries()) {
    const clearance = Math.hypot(particle.position[0] - body.center[0],
      particle.position[1] - body.center[1]) - body.radius;
    if (clearance <= contactBand + tolerance) anyContact = true;
    const travel = dt * Math.hypot(predictedParticles[index][0] - predictedBody[0],
      predictedParticles[index][1] - predictedBody[1]);
    maximumRelativeTravelMetres = Math.max(maximumRelativeTravelMetres, travel);
  }
  if (maximumRelativeTravelMetres > contactBand / 2) {
    throw new RangeError('Particle–disk step could skip the contact band');
  }
  const projection = anyContact || pressureSamples.length
    ? projectParticlesAndDisk2d({ dx, supportRadius, contactBand,
      particles: particles.map((particle, index) => ({ ...particle,
        externalImpulse: [dt * particleForces[index][0],
          dt * particleForces[index][1]] as const })),
      body, externalBodyImpulse: [dt * bodyForce[0], dt * bodyForce[1]],
      pressureSamples, tolerance: input.tolerance,
      contactLaw: 'unilateral-swept', dtSeconds: dt }) : null;
  const projectedBody = projection?.bodyVelocity ?? predictedBody;
  const nextCenter: Vec2 = [body.center[0] + dt * projectedBody[0],
    body.center[1] + dt * projectedBody[1]];
  const nextParticles = particles.map((particle, index) => {
    const velocity = projection?.particleVelocity[index] ?? predictedParticles[index];
    return { mass: particle.mass, velocity,
      position: [particle.position[0] + dt * velocity[0],
        particle.position[1] + dt * velocity[1]] as Vec2 };
  });
  if (![...nextCenter, ...projectedBody,
    ...nextParticles.flatMap(particle => [...particle.position, ...particle.velocity])]
    .every(Number.isFinite)) throw new RangeError('Particle–disk trajectory overflow');
  let minimumSweptClearanceMetres = Infinity;
  for (const [index, particle] of particles.entries()) {
    const oldRelative: Vec2 = [particle.position[0] - body.center[0],
      particle.position[1] - body.center[1]];
    const nextRelative: Vec2 = [nextParticles[index].position[0] - nextCenter[0],
      nextParticles[index].position[1] - nextCenter[1]];
    minimumSweptClearanceMetres = Math.min(minimumSweptClearanceMetres,
      segmentDistance(oldRelative, nextRelative) - body.radius);
  }
  if (minimumSweptClearanceMetres < -tolerance) {
    throw new RangeError('Particle–disk trajectory penetrates the moving disk');
  }
  const next: ParticleDiskState2d = { particles: nextParticles,
    body: { center: nextCenter, radius: body.radius, mass: body.mass,
      velocity: projectedBody } };
  const finalMomentum = momentum(next);
  const finalEnergy = energy(next);
  // With a swept inequality, contact work is nonzero before geometric touch.
  // The actual kinetic loss is the quadratic projection norm minus that work.
  const internalDissipation = projection
    ? projection.orthogonalEnergyLoss - projection.constraintWork : 0;
  return { state: next, projection, ledger: {
    massKg: body.mass + particles.reduce((sum, particle) => sum + particle.mass, 0),
    externalImpulse: [dt * forceX, dt * forceY],
    momentumResidual: [finalMomentum[0] - originalMomentum[0] - dt * forceX,
      finalMomentum[1] - originalMomentum[1] - dt * forceY],
    externalAngularImpulse,
    angularResidual: angular(next) - originalAngular - externalAngularImpulse,
    externalWorkJoules: externalWork,
    internalDissipationJoules: internalDissipation,
    energyResidualJoules: finalEnergy - originalEnergy - externalWork
      + internalDissipation,
    minimumSweptClearanceMetres, maximumRelativeTravelMetres,
  } };
}
