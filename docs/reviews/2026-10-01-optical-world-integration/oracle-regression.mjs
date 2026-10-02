import assert from 'node:assert/strict';
import { buildCpu } from '../2026-10-01-optical-world-geometry/oracle.mjs';
import { transportOracle, isolateOracleSource } from './oracle.mjs';
import { readFile } from 'node:fs/promises';

// Frozen R31-a particles, CPU-built nodal values: independent of GPU transport.
const frozen = JSON.parse(
  await readFile(new URL('../2026-10-01-optical-world-geometry/gpu-result.json', import.meta.url)),
);
const settings = {
  nAir: 1,
  nWater: 4 / 3,
  sigmaA: [0.01, 0.0048, 0.0022],
  receiver: { min: [-1024, -1024, -1024], max: [1024, 1024, 1024], radiance: [1, 1, 1] },
};
for (const name of ['Poche air fermée', 'Amas et goutte séparés', frozen.pbf.name]) {
  const scene = frozen.scenes.find((s) => s.name === name),
    translation = name === frozen.pbf.name ? 0 : 128,
    grid = {
      min: scene.box.min.map((v, i) => v + (i === 1 ? translation : 0)),
      max: scene.box.max.map((v, i) => v + (i === 1 ? translation : 0)),
      nodes: 33,
    },
    positions = Float32Array.from(scene.positions, (v, i) => v + (i % 4 === 1 ? translation : 0)),
    field = Float32Array.from(buildCpu(grid, positions, scene.alive)),
    center = grid.min.map((v, i) => (v + grid.max[i]) / 2);
  for (const [dy, dz] of [
    [0, 0],
    [0.02, -0.01],
  ]) {
    const length = Math.hypot(1, dy, dz),
      ray = {
        origin: [grid.min[0] - 40, center[1], center[2]],
        direction: [1, dy, dz].map((v) => v / length),
        tMax: 4096,
      },
      path = transportOracle(field, grid, ray, settings);
    console.log(
      JSON.stringify({
        name,
        dy,
        dz,
        status: path.status,
        events: path.events.length,
        reason: path.reason,
        waterLength: path.waterLength,
      }),
    );
    assert.equal(path.status, 'complete', 'CPU oracle must isolate every well-separated source');
    assert.ok(path.events.length >= (name === frozen.pbf.name ? 2 : 4));
  }
}
// Two actual zeros along the diagonal, not rounded representations of one.
// The source continuation must remain refused by the interval certificate.
const grid = { min: [-1, -1, -1], max: [1, 1, 1], nodes: 33 },
  field = new Float32Array(33 ** 3);
for (let z = 0; z < 33; z++)
  for (let y = 0; y < 33; y++)
    for (let x = 0; x < 33; x++) field[x + 33 * (y + 33 * z)] = (-1 + x / 16) * (1e-8 - (-1 + y / 16));
assert.equal(
  isolateOracleSource(field, grid, [0, 0, 0], [Math.SQRT1_2, Math.SQRT1_2, 0], {
    after: 'water',
    outwardNormal: [-1, 0, 0],
  }),
  null,
);
console.log('second real zero: continuation refused');
