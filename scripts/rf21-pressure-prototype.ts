/** One-step f64 MAC projection study. Portly only; no MPM/GPU coupling. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { CellKind, projectMacPressure } from '../tests/oracles/macPressureProjection';

const output = process.argv[2];
if (!output) throw new Error('Expected output JSON path');
const width = 32, height = 24, dx = 0.1, dt = 0.001, density = 1000;
const cells = new Uint8Array(width * height);
const targetDivergence = new Float64Array(width * height);
for (let y = 4; y <= 17; y++) for (let x = 7; x <= 24; x++) {
  cells[y * width + x] = CellKind.Fluid;
}
// 10% of the observed 1.1725 compression is targeted in a 3×3 core.
const measuredRatio = 1.1725, relaxationFraction = 0.1;
const coreTarget = relaxationFraction * (measuredRatio - 1) / dt;
for (let y = 9; y <= 11; y++) for (let x = 14; x <= 16; x++) {
  targetDivergence[y * width + x] = coreTarget;
}
const input = { width, height, dx, dt, density, cells,
  u: new Float64Array((width + 1) * height),
  v: new Float64Array(width * (height + 1)), targetDivergence };
const first = projectMacPressure(input), second = projectMacPressure(input);
const bytes = (array: Float64Array) => Buffer.from(array.buffer).toString('base64');
const bitwiseRepeat = bytes(first.pressure) === bytes(second.pressure)
  && bytes(first.u) === bytes(second.u) && bytes(first.v) === bytes(second.v);
const report = { status: 'standalone-one-step-prototype', width, height, dx, dt, density,
  fluidCells: cells.filter(value => value === CellKind.Fluid).length,
  measuredRatio, relaxationFraction, coreTargetDivergence: coreTarget,
  pressureIterations: first.iterations, relativeResidual: first.relativeResidual,
  maxDivergenceError: first.maxDivergenceError,
  freeSurfaceFlux: first.freeSurfaceFlux,
  targetVolumeRate: first.targetVolumeRate,
  targetVolumeChangeOneStep: first.targetVolumeRate * dt,
  minimumPressure: Math.min(...first.pressure),
  maximumPressure: Math.max(...first.pressure),
  maximumFaceSpeed: Math.max(...first.u.map(Math.abs), ...first.v.map(Math.abs)),
  maximumCourant: Math.max(...first.u.map(Math.abs), ...first.v.map(Math.abs)) * dt / dx,
  bitwiseRepeat };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
