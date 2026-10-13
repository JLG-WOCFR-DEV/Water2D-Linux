import { expect, it } from 'vitest';
import { coupleBodyNodes2d, type BodyNodeCoupling2dInput } from '../src/next/mpm/bodyNodeCoupling2d';
import { coupleBodyPressure2d } from '../src/next/mpm/bodyPressureCoupling2d';

function singleNode(x: number, y: number, bodyVelocity: readonly [number, number]): BodyNodeCoupling2dInput {
  const width = 9, height = 9, node = (y + 4) * width + x + 4;
  const nodeMass = new Float64Array(width * height);
  nodeMass[node] = 2;
  return {
    nodeWidth: width, nodeHeight: height, origin: [-4, -4], dx: 1,
    nodeMass, nodeVelocity: new Float64Array(2 * nodeMass.length),
    body: { center: [0, 0], radius: 1, mass: 3, inertia: 1.5,
      velocity: bodyVelocity, angularVelocity: 0 },
    externalImpulse: [0, 0], contactBand: 0.01, tangentialDrag: 0,
    iterations: 1,
  };
}

it('solves a head-on body/node impact with the exact two-mass impulse', () => {
  const input = singleNode(1, 0, [2, 0]);
  const result = coupleBodyNodes2d(input);
  const node = 4 * 9 + 5;
  expect(result.contactNodes).toBe(1);
  expect(result.normalContacts).toBe(1);
  expect(result.bodyVelocity[0]).toBeCloseTo(1.2, 12);
  expect(result.nodeVelocity[2 * node]).toBeCloseTo(1.2, 12);
  expect(result.bodyInternalImpulse[0]).toBeCloseTo(-2.4, 12);
  expect(result.fluidReactionImpulse[0]).toBeCloseTo(2.4, 12);
  expect(result.kineticBefore).toBeCloseTo(6, 12);
  expect(result.kineticAfter).toBeCloseTo(3.6, 12);
  expect(input.nodeVelocity[2 * node]).toBe(0);
});

it('returns tangential drag and its torque to the grid while removing slip', () => {
  const input = { ...singleNode(0, 1, [2, 0]), tangentialDrag: 1 };
  const result = coupleBodyNodes2d(input);
  const node = 5 * 9 + 4;
  const bodySurfaceX = result.bodyVelocity[0] - result.bodyAngularVelocity;
  expect(result.normalContacts).toBe(0);
  expect(result.tangentialContacts).toBe(1);
  expect(result.nodeVelocity[2 * node]).toBeCloseTo(bodySurfaceX, 12);
  expect(result.bodyAngularVelocity).toBeGreaterThan(0);
  expect(result.bodyInternalAngularImpulse).toBeCloseTo(result.fluidReactionImpulse[0], 12);
  expect(result.angularMomentumResidual).toBeCloseTo(0, 12);
  expect(result.kineticAfter).toBeLessThan(result.kineticBefore);
});

it('balances external impulses during a multi-node impact and dissipates internal slip', () => {
  const width = 129, height = 129, dx = 0.01, origin = [-0.64, -0.64] as const;
  const center = [0.013, -0.243] as const, radius = 0.16, mass = 1.8;
  const nodeMass = Float64Array.from({ length: width * height }, (_, node) => {
    const x = origin[0] + node % width * dx, y = origin[1] + Math.floor(node / width) * dx;
    return Math.hypot(x - center[0], y - center[1]) < radius - 0.002 ? 0 : 0.01;
  });
  const nodeVelocity = new Float64Array(2 * nodeMass.length);
  const input: BodyNodeCoupling2dInput = {
    nodeWidth: width, nodeHeight: height, origin, dx, nodeMass, nodeVelocity,
    body: { center, radius, mass, inertia: 0.5 * mass * radius ** 2,
      velocity: [2, 0.3], angularVelocity: 0.4 },
    externalImpulse: [0.02, -0.03], externalAngularImpulse: 0.001,
    contactBand: 0.012, tangentialDrag: 0.15, iterations: 4,
  };
  const result = coupleBodyNodes2d(input);
  expect(result.contactNodes).toBeGreaterThan(30);
  expect(result.normalContacts).toBeGreaterThan(0);
  expect(result.tangentialContacts).toBeGreaterThan(0);
  expect(result.bodyVelocity[0]).toBeLessThan(2);
  expect(result.kineticAfter).toBeLessThan(result.kineticBefore);
  let gridX = 0, gridY = 0, gridAngular = 0;
  for (let node = 0; node < nodeMass.length; node++) {
    const deltaX = nodeMass[node] * result.nodeVelocity[2 * node];
    const deltaY = nodeMass[node] * result.nodeVelocity[2 * node + 1];
    const rx = origin[0] + node % width * dx - center[0];
    const ry = origin[1] + Math.floor(node / width) * dx - center[1];
    gridX += deltaX; gridY += deltaY;
    gridAngular += rx * deltaY - ry * deltaX;
  }
  expect(Math.abs(mass * (result.bodyVelocity[0] - 2) + gridX - 0.02)).toBeLessThan(1e-10);
  expect(Math.abs(mass * (result.bodyVelocity[1] - 0.3) + gridY + 0.03)).toBeLessThan(1e-10);
  expect(Math.abs(input.body.inertia * (result.bodyAngularVelocity - 0.4) + gridAngular - 0.001))
    .toBeLessThan(1e-10);
});

it('refuses invalid coupling parameters before changing its input grid', () => {
  const input = singleNode(1, 0, [2, 0]);
  expect(() => coupleBodyNodes2d({ ...input, tangentialDrag: 1.1 })).toThrow('Invalid contact band');
  expect(() => coupleBodyNodes2d({ ...input, nodeMass: new Float64Array(input.nodeMass.length).fill(-1) }))
    .toThrow('Negative nodal mass');
  expect(input.nodeVelocity.every(value => value === 0)).toBe(true);
});

it('chains pressure and velocity coupling on the same nodes with gravity counted once', () => {
  const width = 65, height = 65, dx = 0.02, origin = [-0.64, -0.64] as const;
  const center = [0.013, -0.103] as const, radius = 0.16, depth = 0.1;
  const mass = 0.7 * 1000 * Math.PI * radius ** 2 * depth;
  const nodeMass = Float64Array.from({ length: width * height }, (_, node) => {
    const x = origin[0] + node % width * dx, y = origin[1] + Math.floor(node / width) * dx;
    return Math.hypot(x - center[0], y - center[1]) < radius - 0.002 ? 0 : 1000 * dx * dx * depth;
  });
  const pressure = Float64Array.from(nodeMass, (_, node) => {
    const y = origin[1] + Math.floor(node / width) * dx;
    return 1000 * 9.81 * Math.max(-y, 0);
  });
  const originalGrid = new Float64Array(2 * nodeMass.length);
  const externalY = -mass * 9.81 / 120;
  const pressureStep = coupleBodyPressure2d({
    nodeWidth: width, nodeHeight: height, origin, dx, dt: 1 / 120,
    extrusionDepth: depth, pressure, nodeMass, nodeVelocity: originalGrid,
    body: { center, radius, mass, velocity: [1, 0] },
    externalImpulse: [0, externalY], surfaceSamples: 1024,
  });
  const velocityStep = coupleBodyNodes2d({
    nodeWidth: width, nodeHeight: height, origin, dx, nodeMass,
    nodeVelocity: pressureStep.nodeVelocity,
    body: { center, radius, mass, inertia: 0.5 * mass * radius ** 2,
      velocity: pressureStep.bodyVelocity, angularVelocity: 0 },
    externalImpulse: [0, 0], contactBand: 0.016, tangentialDrag: 0.12,
    iterations: 3,
  });
  expect(velocityStep.contactNodes).toBeGreaterThan(20);
  expect(velocityStep.kineticAfter).toBeLessThanOrEqual(velocityStep.kineticBefore + 1e-10);
  let gridX = 0, gridY = 0, gridAngular = 0;
  for (let node = 0; node < nodeMass.length; node++) {
    const px = nodeMass[node] * velocityStep.nodeVelocity[2 * node];
    const py = nodeMass[node] * velocityStep.nodeVelocity[2 * node + 1];
    const rx = origin[0] + node % width * dx - center[0];
    const ry = origin[1] + Math.floor(node / width) * dx - center[1];
    gridX += px; gridY += py; gridAngular += rx * py - ry * px;
  }
  expect(Math.abs(mass * (velocityStep.bodyVelocity[0] - 1) + gridX)).toBeLessThan(1e-9);
  expect(Math.abs(mass * velocityStep.bodyVelocity[1] + gridY - externalY)).toBeLessThan(1e-9);
  expect(Math.abs(0.5 * mass * radius ** 2 * velocityStep.bodyAngularVelocity + gridAngular))
    .toBeLessThan(1e-9);
});
