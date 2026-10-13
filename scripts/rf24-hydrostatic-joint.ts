import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { projectFluidAndDisk2d, type JointBodyProjection2dInput } from '../src/next/mpm/jointBodyProjection2d';

const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf24-hydrostatic-joint.ts <output.json> [dx]');
const dx = Number(process.argv[3] ?? 0.04);
if (![0.04, 0.02, 0.01].includes(dx)) throw Error('Bounded probe supports dx=0.04, 0.02 or 0.01 m');
const nodeWidth = Math.round(0.96 / dx) + 1, nodeHeight = nodeWidth;
const origin = [-0.48, -0.48] as const;
const radius = 0.12, rho = 1000, gravity = 9.81, dt = 1 / 120, depth = 1;
const count = nodeWidth * nodeHeight;
const nodeMass = new Float64Array(count), nodeVelocity = new Float64Array(2 * count);
const wallConstraints: NonNullable<JointBodyProjection2dInput['wallConstraints']>[number][] = [];
for (let node = 0; node < count; node++) {
  const x = origin[0] + node % nodeWidth * dx;
  const y = origin[1] + Math.floor(node / nodeWidth) * dx;
  if (x < -0.4 - 1e-10 || x > 0.4 + 1e-10 || y < -0.36 - 1e-10 || y > 0.28 + 1e-10
    || Math.hypot(x, y) < radius - 1e-10) continue;
  nodeMass[node] = rho * dx * dx * depth;
  nodeVelocity[2 * node + 1] = -gravity * dt;
  if (Math.abs(y + 0.36) < 1e-10) wallConstraints.push({ node, normal: [0, 1], normalVelocity: 0 });
  else if (Math.abs(x + 0.4) < 1e-10 || Math.abs(x - 0.4) < 1e-10) {
    wallConstraints.push({ node, normal: [Math.sign(-x), 0], normalVelocity: 0 });
  }
}
const fluidCells = new Uint8Array((nodeWidth - 1) * (nodeHeight - 1));
for (let y = 0; y < nodeHeight - 1; y++) for (let x = 0; x < nodeWidth - 1; x++) {
  const ll = y * nodeWidth + x, corners = [ll, ll + 1, ll + nodeWidth, ll + nodeWidth + 1];
  const centerX = origin[0] + (x + 0.5) * dx, centerY = origin[1] + (y + 0.5) * dx;
  if (Math.hypot(centerX, centerY) >= radius
    && corners.every(node => nodeMass[node] > 0 || Math.hypot(
      origin[0] + node % nodeWidth * dx,
      origin[1] + Math.floor(node / nodeWidth) * dx) < radius - 1e-10)) {
    fluidCells[y * (nodeWidth - 1) + x] = 1;
  }
}
const cases = [0.5, 1, 2].map(ratio => {
  const mass = ratio * rho * Math.PI * radius * radius * depth;
  const input: JointBodyProjection2dInput = { nodeWidth, nodeHeight, origin, dx,
    nodeMass, nodeVelocity, fluidCells, wallConstraints,
    body: { center: [0, 0], radius, mass, velocity: [0, 0] },
    externalBodyImpulse: [0, -mass * gravity * dt], contactBand: dx,
    tolerance: 1e-8, maxIterations: 8192 };
  try {
    const result = projectFluidAndDisk2d(input);
    return { ratio, massKg: mass,
      archimedesWithoutAddedMassVelocityMPerSecond: gravity * dt * (1 / ratio - 1),
      bodyVelocity: result.bodyVelocity, bodyInternalImpulse: result.bodyInternalImpulse,
      wallImpulse: result.wallImpulse, momentumResidual: result.momentumResidual,
      maximumDivergence: result.maximumDivergence, maximumNormalSlip: result.maximumNormalSlip,
      maximumWallSlip: result.maximumWallSlip, iterations: result.iterations,
      relativeResidual: result.relativeResidual, fluidCells: result.fluidCells,
      cutCells: result.cutCells, contactNodes: result.contactNodes, wallNodes: result.wallNodes };
  } catch (error) { return { ratio, refusal: error instanceof Error ? error.message : String(error) }; }
});
const report = { kind: 'rf24-joint-hydrostatic-boundary-probe',
  geometry: { nodeWidth, nodeHeight, dx, radius, rho, gravity, dt, depth,
    wetNodes: nodeMass.filter(mass => mass > 0).length,
    fluidCells: fluidCells.filter(Boolean).length, wallNodes: wallConstraints.length },
  cases, scope: 'One f64 step after uniform gravity; the Archimedes comparator omits added mass and is not an exact transient target. No advection, body rotation, free-surface transport or product backend' };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
