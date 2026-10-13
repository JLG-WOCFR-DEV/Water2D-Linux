import { mkdirSync, writeFileSync } from 'node:fs';
import { coupleBodyNodes2d, type BodyNodeCoupling2dInput } from '../src/next/mpm/bodyNodeCoupling2d';

const width = 65, height = 65, dx = 0.02, origin = [-0.64, -0.64] as const;
const radius = 0.16, depth = 0.1, density = 0.7 * 1000;
const mass = density * Math.PI * radius ** 2 * depth;
const inertia = 0.5 * mass * radius ** 2;
const count = width * height;
const position = (node: number) => [origin[0] + node % width * dx,
  origin[1] + Math.floor(node / width) * dx] as const;
function masses(center: readonly [number, number]): Float64Array {
  return Float64Array.from({ length: count }, (_, node) => {
    const [x, y] = position(node);
    return Math.hypot(x - center[0], y - center[1]) < radius - 0.002 ? 0 : 1000 * dx * dx * depth;
  });
}
function step(center: readonly [number, number], velocity: readonly [number, number],
  angularVelocity: number, nodeMass: Float64Array, nodeVelocity: Float64Array,
  externalImpulse: readonly [number, number], externalAngularImpulse = 0) {
  const input: BodyNodeCoupling2dInput = {
    nodeWidth: width, nodeHeight: height, origin, dx, nodeMass, nodeVelocity,
    body: { center, radius, mass, inertia, velocity, angularVelocity },
    externalImpulse, externalAngularImpulse, contactBand: 0.016,
    tangentialDrag: 0.12, iterations: 4,
  };
  const result = coupleBodyNodes2d(input);
  let fluidX = 0, fluidY = 0, fluidAngular = 0;
  for (let node = 0; node < count; node++) {
    const deltaX = nodeMass[node] * (result.nodeVelocity[2 * node] - nodeVelocity[2 * node]);
    const deltaY = nodeMass[node] * (result.nodeVelocity[2 * node + 1] - nodeVelocity[2 * node + 1]);
    const [x, y] = position(node);
    fluidX += deltaX; fluidY += deltaY;
    fluidAngular += (x - center[0]) * deltaY - (y - center[1]) * deltaX;
  }
  const residual: [number, number] = [
    mass * (result.bodyVelocity[0] - velocity[0]) + fluidX - externalImpulse[0],
    mass * (result.bodyVelocity[1] - velocity[1]) + fluidY - externalImpulse[1],
  ];
  const angularResidual = inertia * (result.bodyAngularVelocity - angularVelocity)
    + fluidAngular - externalAngularImpulse;
  if (Math.max(...residual.map(Math.abs), Math.abs(angularResidual)) > 1e-9
    || result.kineticAfter > result.kineticBefore + 1e-9) {
    throw new Error(`RF-24 body/node ledger or dissipation failed: ${JSON.stringify({ residual, angularResidual })}`);
  }
  return { result, residual, angularResidual };
}

const startCenter = [-0.12, -0.12] as const;
const impact = step(startCenter, [2, 0], 0, masses(startCenter),
  new Float64Array(2 * count), [0, 0]);
const spin = step(startCenter, [0, 0], 6, masses(startCenter),
  new Float64Array(2 * count), [0, 0]);

let center: [number, number] = [-0.12, -0.12];
let velocity: readonly [number, number] = [0.8, 0];
let angularVelocity = 0;
let nodeMass = masses(center);
let nodeVelocity = new Float64Array(2 * count);
const trace = [];
for (let frame = 0; frame < 24; frame++) {
  const external: readonly [number, number] = [0.01, 0];
  const { result, residual, angularResidual } = step(center, velocity,
    angularVelocity, nodeMass, nodeVelocity, external);
  trace.push({ frame, center, velocity: result.bodyVelocity,
    angularVelocity: result.bodyAngularVelocity,
    contactNodes: result.contactNodes, normalContacts: result.normalContacts,
    tangentialContacts: result.tangentialContacts,
    kineticBefore: result.kineticBefore, kineticAfter: result.kineticAfter,
    residual, angularResidual });
  center = [center[0] + result.bodyVelocity[0] / 120,
    center[1] + result.bodyVelocity[1] / 120];
  velocity = result.bodyVelocity; angularVelocity = result.bodyAngularVelocity;
  const nextMass = masses(center);
  nodeVelocity = Float64Array.from(result.nodeVelocity, (value, coordinate) => {
    const node = Math.floor(coordinate / 2);
    return nodeMass[node] > 0 && nextMass[node] > 0 ? value : 0;
  });
  nodeMass = nextMass;
}
const maxResidual = Math.max(...trace.flatMap(row => [...row.residual.map(Math.abs), Math.abs(row.angularResidual)]));
const report = {
  kind: 'rf24-body-node-motion-2d-v1', units: 'SI',
  model: 'unilateral normal node contact and tangential slip damping; prescribed nodal masses, no fluid advection or pressure solve',
  grid: { width, height, dx, origin }, body: { radius, mass, inertia },
  impact: { finalBodyVelocity: impact.result.bodyVelocity,
    fluidReactionImpulse: impact.result.fluidReactionImpulse,
    contactNodes: impact.result.contactNodes, normalContacts: impact.result.normalContacts,
    kineticBefore: impact.result.kineticBefore, kineticAfter: impact.result.kineticAfter,
    residual: impact.residual, angularResidual: impact.angularResidual },
  spin: { finalAngularVelocity: spin.result.bodyAngularVelocity,
    fluidReactionImpulse: spin.result.fluidReactionImpulse,
    contactNodes: spin.result.contactNodes, tangentialContacts: spin.result.tangentialContacts,
    kineticBefore: spin.result.kineticBefore, kineticAfter: spin.result.kineticAfter,
    residual: spin.residual, angularResidual: spin.angularResidual },
  continuous: { steps: trace.length, finalCenter: center, finalVelocity: velocity,
    finalAngularVelocity: angularVelocity, maxResidual, trace },
};
mkdirSync('output', { recursive: true });
writeFileSync('output/rf24-body-node-motion.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ impact: report.impact, spin: report.spin,
  continuous: { steps: trace.length, finalCenter: center, finalVelocity: velocity, maxResidual },
  output: 'output/rf24-body-node-motion.json' }));
