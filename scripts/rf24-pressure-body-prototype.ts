import { mkdirSync, writeFileSync } from 'node:fs';
import { coupleBodyPressure2d, type BodyPressureCoupling2dInput } from '../src/next/mpm/bodyPressureCoupling2d';

const rho = 1000, g = 9.81, radius = 0.16, depth = 0.1, dt = 1 / 120;
const width = 129, height = 129, dx = 0.01, origin = [-0.64, -0.64] as const;
const count = width * height;
const pressure = new Float64Array(count);
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  pressure[y * width + x] = rho * g * Math.max(-origin[1] - y * dx, 0);
}

function immersedArea(centerY: number): number {
  const u = Math.max(-1, Math.min(1, -centerY / radius));
  return radius ** 2 * (Math.asin(u) + Math.PI / 2 + u * Math.sqrt(1 - u * u));
}

function scenario(centerY: number, densityRatio: number, samples: number,
  moving = false, masked = false, centerX = 0) {
  const mass = densityRatio * rho * Math.PI * radius ** 2 * depth;
  const input: BodyPressureCoupling2dInput = {
    nodeWidth: width, nodeHeight: height, origin, dx, dt, extrusionDepth: depth,
    pressure: moving ? Float64Array.from(pressure, (p, i) => p + 3000 * (origin[0] + i % width * dx)) : pressure,
    nodeMass: Float64Array.from({ length: count }, (_, i) => {
      if (!masked) return 1;
      const x = origin[0] + i % width * dx;
      const y = origin[1] + Math.floor(i / width) * dx;
      return Math.hypot(x - centerX, y - centerY) < radius - 0.002 ? 0 : 1;
    }),
    nodeVelocity: new Float64Array(2 * count),
    body: { center: [centerX, centerY], radius, mass, velocity: moving ? [2, -0.5] : [0, 0] },
    externalImpulse: [0, -mass * g * dt], surfaceSamples: samples,
  };
  const result = coupleBodyPressure2d(input);
  const expectedUp = rho * g * immersedArea(centerY) * depth * dt;
  const expectedSide = moving ? -3000 * Math.PI * radius ** 2 * depth * dt : 0;
  let measuredFluidX = 0, measuredFluidY = 0, angularReaction = 0;
  for (let i = 0; i < count; i++) {
    const deltaX = input.nodeMass[i] * (result.nodeVelocity[2 * i] - input.nodeVelocity[2 * i]);
    const deltaY = input.nodeMass[i] * (result.nodeVelocity[2 * i + 1] - input.nodeVelocity[2 * i + 1]);
    measuredFluidX += deltaX; measuredFluidY += deltaY;
    angularReaction += (origin[0] + i % width * dx - centerX) * deltaY
      - (origin[1] + Math.floor(i / width) * dx - centerY) * deltaX;
  }
  const measuredBodyX = mass * (result.bodyVelocity[0] - input.body.velocity[0]);
  const measuredBodyY = mass * (result.bodyVelocity[1] - input.body.velocity[1]);
  return {
    centerX, centerY, densityRatio, samples, moving, masked,
    expectedPressureImpulse: [expectedSide, expectedUp],
    measuredPressureImpulse: result.bodyPressureImpulse,
    bodyVelocity: result.bodyVelocity,
    relativeVerticalError: expectedUp ? (result.bodyPressureImpulse[1] - expectedUp) / expectedUp : 0,
    momentumResidual: [measuredBodyX + measuredFluidX - input.externalImpulse[0],
      measuredBodyY + measuredFluidY - input.externalImpulse[1]],
    angularReactionAboutBody: angularReaction,
    angularMomentumResidual: result.angularMomentumResidual,
    minimumReactionWeight: result.minimumReactionWeight,
  };
}

const cases = [
  scenario(0.25, 0.45, 2048), scenario(0.08, 0.45, 2048),
  scenario(0, 0.45, 2048), scenario(-0.08, 0.7, 2048),
  scenario(-0.25, 1, 2048), scenario(-0.25, 2.8, 2048),
  scenario(-0.25, 1, 2048, true), scenario(-0.243, 1, 2048, true, true, 0.013),
];
const convergence = [128, 256, 512, 1024, 2048, 4096]
  .map(samples => scenario(0.08, 0.45, samples));
const maxRelativeVerticalError = Math.max(...cases.map(row => Math.abs(row.relativeVerticalError)));
const maxMomentumResidual = Math.max(...cases.flatMap(row => row.momentumResidual.map(Math.abs)));
const maxAngularMomentumResidual = Math.max(...cases.map(row => Math.abs(row.angularReactionAboutBody)));
if (maxRelativeVerticalError > 0.002 || maxMomentumResidual > 1e-9
  || maxAngularMomentumResidual > 1e-12) {
  throw new Error(`RF-24 prototype outside bounds: area ${maxRelativeVerticalError}, `
    + `momentum ${maxMomentumResidual}, angular ${maxAngularMomentumResidual}`);
}
const report = { kind: 'rf24-pressure-body-2d-prototype-v1', units: 'SI',
  grid: { width, height, dx, origin }, disk: { radius, extrusionDepth: depth }, dt,
  model: 'prescribed hydrostatic nodal pressure; body gravity external; no pressure solve or drag',
  cases, convergence, maxRelativeVerticalError, maxMomentumResidual, maxAngularMomentumResidual };
mkdirSync('output', { recursive: true });
writeFileSync('output/rf24-pressure-body-prototype.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ cases: cases.length, maxRelativeVerticalError, maxMomentumResidual,
  maxAngularMomentumResidual,
  output: 'output/rf24-pressure-body-prototype.json' }));
