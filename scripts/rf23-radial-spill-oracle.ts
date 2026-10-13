import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MpmReference } from '../tests/oracles/mpmReference';
import { params } from '../src/next/params';
import { validateSceneDoc4, type GravityField, type SceneDoc4 } from '../src/next/scene-v2';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const tank = { min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] } as const;
const source = freshPreviewGravityScene();
const field: GravityField = { id: 'outward', kind: 'repulsor', centerMetres: [1.25, 1, 1], rangeMetres: 0.8,
  softeningMetres: 0.1, maxAccelerationMPerSecond2: 4, profile: 'softened-quadratic-v1',
  contribution: 'external', affectOutsideTank: true, affectFluid: true, affectBodies: false, enabled: true };
const candidate: SceneDoc4 = { ...source, gravityMPerSecond2: [0, 0, 0], tank: { ...source.tank, bounds: tank },
  world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] }, boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: [] },
  gravityFields: [field] };
const accepted = validateSceneDoc4(candidate, params);
if (!accepted.ok) throw Error(accepted.detail);
const radialScene = accepted.value;
const output = process.argv[2];
if (!output) throw Error('Usage: vite-node scripts/rf23-radial-spill-oracle.ts OUTPUT_JSON');
const results = [];
for (const dt of [0.005, 0.0025]) {
  const bulkModulus = 1000;
  const initial = [];
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
    initial.push({ position: [1.31 + 0.06 * dx, 1.35 + 0.06 * dy, 1 + 0.06 * dz],
      velocity: [1.2, 1.2, 0], mass: 0.216, restVolume: 0.000216 });
  }
  const solver = new MpmReference({ dimension: 3, cells: [24, 24, 24], origin: [0, 0, 0], dx: 0.1,
    gravity: [0, 0, 0], bulkModulus, jBounds: [0.5, 1.5], walls: { min: tank.min, max: tank.max, openTop: true },
    radialScene }, initial);
  const start = solver.snapshot();
  let maxResidual = 0, maxJ = 0, minJ = Infinity, totalWork = 0;
  const radialImpulse = [0, 0, 0], wallImpulse = [0, 0, 0];
  const steps = Math.round(0.2 / dt);
  for (let step = 0; step < steps; step++) {
    const audit = solver.step(dt), state = solver.snapshot();
    maxResidual = Math.max(maxResidual, ...audit.momentumResidual.map(Math.abs));
    maxJ = Math.max(maxJ, audit.maximumJ); minJ = Math.min(minJ, audit.minimumJ);
    totalWork += audit.radialFieldWorkJoules;
    for (let axis = 0; axis < 3; axis++) {
      radialImpulse[axis] += audit.radialFieldImpulse[axis];
      wallImpulse[axis] += audit.wallImpulse[axis];
    }
    assert.ok(Math.abs(state.mass - start.mass) < 1e-12, 'world water mass changed');
    assert.ok(Math.abs((state.tankMass!.inside + state.tankMass!.outside) - start.mass) < 1e-12,
      'tank/exterior mass partition changed');
  }
  const end = solver.snapshot();
  const totalMomentumResidual = end.momentum.map((value, axis) =>
    value - start.momentum[axis] - radialImpulse[axis] - wallImpulse[axis]);
  assert.ok(maxResidual < 1e-10 && Math.max(...totalMomentumResidual.map(Math.abs)) < 1e-10,
    'external force/wall momentum ledger failed');
  assert.ok(end.tankMass!.outside > 0 && end.tankMass!.aboveRim > 0, 'water did not leave the tank');
  assert.ok(minJ >= 0.5 && maxJ <= 1.5, 'material deformation exceeded admitted bounds');
  assert.ok(totalWork > 0 && radialImpulse[0] > 0, 'radial external force did not act');
  results.push({ bulkModulus, dt, steps, maxResidual, totalMomentumResidual, maxJ, minJ, totalWork,
    radialImpulse, wallImpulse, initialMass: start.mass, tankMass: end.tankMass, finalMass: end.mass,
    initialMomentum: start.momentum, finalMomentum: end.momentum });
}
assert.ok(Math.abs(results[0].totalWork - results[1].totalWork) / results[1].totalWork < 0.05,
  'radial work changes by over 5% when timestep halves');
const report = { scenario: 'RF-20/23 3D radial spill CPU f64 bounded oracle',
  simulatedSeconds: 0.2, particles: 27, cellSizeMetres: 0.1, results };
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
