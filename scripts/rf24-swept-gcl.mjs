#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { sweptVolumeFluxRemap } from './rf24-swept-volume-flux.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-swept-gcl.mjs <output.json>');
const origin = [-0.4, -0.36], radius = 0.12, dt = 1 / 120;
const cases = [];
for (const dx of [0.01, 0.005]) {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx);
  for (const axis of ['x', 'y']) {
    const width = axis === 'x' ? nx - 1 : nx, height = ny;
    const geometry = center => Float64Array.from({ length: width * height }, (_, index) => {
      const x = index % width, y = Math.floor(index / width);
      const cx = origin[0] + (x + (axis === 'x' ? 1 : 0.5)) * dx;
      const cy = origin[1] + (y + (axis === 'x' ? 0.5 : 1)) * dx;
      const left = cx - dx / 2, bottom = cy - dx / 2;
      const right = cx + dx / 2;
      const top = cy + (axis === 'y' && y === height - 1 ? 0 : dx / 2);
      return (right - left) * (top - bottom)
        - circleCellGeometry(left, bottom, right, top,
          center[0], center[1], radius).blockedArea;
    });
    for (const shift of [[0.004, -0.003], [-0.002, 0.003]]) {
      const oldCenter = [0, 0], newCenter = shift;
      const oldArea = geometry(oldCenter), newArea = geometry(newCenter);
      for (const uniformVelocity of [-0.26, 0.37]) {
        const oldVelocity = Float64Array.from(oldArea, () => uniformVelocity);
        const remap = sweptVolumeFluxRemap({ oldArea, newArea, oldVelocity,
          width, height, origin, dx, dt, radius, oldCenter, newCenter, axis });
        let maximumUniformError = 0;
        for (let i = 0; i < oldArea.length; i++) if (newArea[i] > 1e-10) {
          maximumUniformError = Math.max(maximumUniformError,
            Math.abs(remap.velocity[i] - uniformVelocity));
        }
        assert.ok(maximumUniformError < 1e-8);
        assert.ok(Math.abs(remap.momentumResidual) < 1e-11);
        assert.ok(remap.maximumVolumeResidual < 1e-9);
        assert.ok(remap.newEnergy <= remap.oldEnergy + 1e-10);
        cases.push({ dx, axis, shift, uniformVelocity, maximumUniformError,
          momentumResidual: remap.momentumResidual,
          maximumVolumeResidual: remap.maximumVolumeResidual,
          maximumEdgeSpeed: remap.maximumEdgeSpeed,
          iterations: remap.iterations, components: remap.components });
      }
    }
  }
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ kind: 'rf24-swept-geometric-conservation',
  verdict: 'bounded-prototype', cases }, null, 2) + '\n');
console.log(JSON.stringify({ cases: cases.length,
  maximumUniformError: Math.max(...cases.map(item => item.maximumUniformError)),
  maximumVolumeResidual: Math.max(...cases.map(item => item.maximumVolumeResidual)),
  maximumMomentumResidual: Math.max(...cases.map(item => Math.abs(item.momentumResidual))) }));
