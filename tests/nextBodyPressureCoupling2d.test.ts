import { expect, it } from 'vitest';
import { coupleBodyPressure2d, type BodyPressureCoupling2dInput } from '../src/next/mpm/bodyPressureCoupling2d';

const rho = 1000, gravity = 9.81, radius = 0.16, depth = 0.1, dt = 1 / 120;
const width = 129, height = 129, dx = 0.01, origin = [-0.64, -0.64] as const;

function hydrostatic(centerY: number, densityRatio: number): BodyPressureCoupling2dInput {
  const count = width * height;
  const pressure = new Float64Array(count);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    pressure[y * width + x] = rho * gravity * Math.max(-origin[1] - y * dx, 0);
  }
  const mass = densityRatio * rho * Math.PI * radius ** 2 * depth;
  return {
    nodeWidth: width, nodeHeight: height, origin, dx, dt, extrusionDepth: depth,
    pressure, nodeMass: Float64Array.from({ length: count }, () => 1),
    nodeVelocity: new Float64Array(2 * count),
    body: { center: [0, centerY], radius, mass, velocity: [0, 0] },
    externalImpulse: [0, -mass * gravity * dt],
  };
}

// Circular-segment geometry is independent of the pressure quadrature.
function immersedArea(centerY: number): number {
  const u = Math.max(-1, Math.min(1, -centerY / radius));
  return radius ** 2 * (Math.asin(u) + Math.PI / 2 + u * Math.sqrt(1 - u * u));
}

it('recovers displaced-volume buoyancy for dry, partial and fully submerged cylinders', () => {
  for (const centerY of [0.25, 0.08, 0, -0.08, -0.25]) {
    const input = hydrostatic(centerY, 0.7);
    const result = coupleBodyPressure2d(input);
    const expected = rho * gravity * immersedArea(centerY) * depth * dt;
    expect(Math.abs(result.bodyPressureImpulse[1] - expected)).toBeLessThan(0.002 * Math.max(expected, 1));
    expect(Math.abs(result.bodyPressureImpulse[0])).toBeLessThan(1e-12);
    expect(result.fluidReactionImpulse[1]).toBeCloseTo(-result.bodyPressureImpulse[1], 10);
    expect(result.momentumResidual[1]).toBeCloseTo(0, 10);
  }
});

it('predicts light ascent, neutral equilibrium and heavy descent without a second buoyancy force', () => {
  const light = coupleBodyPressure2d(hydrostatic(0, 0.45));
  const neutral = coupleBodyPressure2d(hydrostatic(-0.25, 1));
  const heavy = coupleBodyPressure2d(hydrostatic(-0.25, 2.8));
  expect(light.bodyVelocity[1]).toBeGreaterThan(0);
  expect(Math.abs(neutral.bodyVelocity[1])).toBeLessThan(1e-8);
  expect(heavy.bodyVelocity[1]).toBeLessThan(0);
  expect(light.bodyPressureImpulse[1]).toBeGreaterThan(0);
  expect(neutral.bodyPressureImpulse[1]).toBeGreaterThan(0);
});

it('returns a moving body pressure impulse to active fluid nodes and balances external gravity', () => {
  const input = hydrostatic(-0.243, 1);
  const pressure = Float64Array.from(input.pressure, (p, i) => p + 3000 * (origin[0] + i % width * dx));
  const nodeMass = Float64Array.from(input.nodeMass, (_, i) => {
    const x = origin[0] + i % width * dx;
    const y = origin[1] + Math.floor(i / width) * dx;
    return Math.hypot(x - 0.013, y + 0.243) < radius - 0.002 ? 0 : 1;
  });
  const velocity = Float64Array.from({ length: 2 * width * height }, (_, i) => i % 2 ? -0.3 : 0.8);
  const moving = { ...input, pressure, nodeMass, nodeVelocity: velocity,
    body: { ...input.body, center: [0.013, -0.243] as const, velocity: [2, -0.5] as const } };
  const result = coupleBodyPressure2d(moving);
  const expectedHorizontal = -3000 * Math.PI * radius ** 2 * depth * dt;
  expect(result.bodyPressureImpulse[0]).toBeCloseTo(expectedHorizontal, 9);
  expect(result.fluidReactionImpulse[0]).toBeCloseTo(-expectedHorizontal, 9);
  expect(result.nodeVelocity).not.toBe(velocity);
  expect(velocity[0]).toBe(0.8);
  let gridDeltaX = 0, gridDeltaY = 0, gridAngularDelta = 0;
  for (let i = 0; i < nodeMass.length; i++) {
    const deltaX = nodeMass[i] * (result.nodeVelocity[2 * i] - velocity[2 * i]);
    const deltaY = nodeMass[i] * (result.nodeVelocity[2 * i + 1] - velocity[2 * i + 1]);
    gridDeltaX += deltaX; gridDeltaY += deltaY;
    gridAngularDelta += (origin[0] + i % width * dx - moving.body.center[0]) * deltaY
      - (origin[1] + Math.floor(i / width) * dx - moving.body.center[1]) * deltaX;
  }
  const bodyDeltaX = moving.body.mass * (result.bodyVelocity[0] - moving.body.velocity[0]);
  const bodyDeltaY = moving.body.mass * (result.bodyVelocity[1] - moving.body.velocity[1]);
  expect(Math.abs(gridDeltaX + bodyDeltaX - input.externalImpulse[0])).toBeLessThan(1e-9);
  expect(Math.abs(gridDeltaY + bodyDeltaY - input.externalImpulse[1])).toBeLessThan(1e-9);
  expect(Math.abs(gridAngularDelta)).toBeLessThan(1e-12);
  expect(Math.abs(result.angularMomentumResidual)).toBeLessThan(1e-12);
});

it('rejects a contour with pressure but no fluid node to receive its reaction', () => {
  const input = hydrostatic(-0.25, 1);
  expect(() => coupleBodyPressure2d({ ...input, nodeMass: new Float64Array(input.nodeMass.length) }))
    .toThrow('no active fluid stencil');
});
