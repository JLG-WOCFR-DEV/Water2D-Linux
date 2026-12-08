import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const apic = readFileSync('src/next/liquid/apic/apic3d.wgsl', 'utf8');
const contacts = readFileSync('src/next/liquid/apic/shapeContacts.wgsl', 'utf8');
const mg = readFileSync('src/next/liquid/apic/pressureMg.wgsl', 'utf8');
const sim = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');

it('searches body surface samples with a workgroup, keeping the serial winner (P10)', () => {
  expect(apic).toContain('@compute @workgroup_size(BODY_LANES)\nfn integrateBodies(');
  expect(apic).toContain('for (var k = lane; k < SHAPE_SAMPLES; k += BODY_LANES)');
  // First extreme sample of the serial walk: strict comparison per lane, then the least index among equal keys.
  expect(apic).toContain('if (penetration > mine) { mine = penetration; mineK = k; }');
  expect(apic).toContain('atomicMin(&contactIndex, mineK)');
  expect(contacts).toContain('if (distance < mine) { mine = distance; mineT = t; }');
  expect(contacts).toContain('atomicMin(&contactIndex, mineT)');
  // Only lane 0 writes bodies; a barrier publishes it before the next read.
  expect(contacts).toContain('if (touching && lane == 0u) { bodies[i] = bi; bodies[j] = bj; poses[i] = pi; poses[j] = pj; }');
});

it('keeps the fused multigrid tail in workgroup memory within 16 KB (P11)', () => {
  const cells = Number(/const TAIL_SHARED_CELLS = (\d+)u;/.exec(mg)?.[1]);
  // value, rhs, residual, fill (4 x f32) and a byte of cell type per cell, plus the level bases and the stop flag.
  expect(cells * 17 + 9 * 4 + 4).toBeLessThanOrEqual(16_384);
  expect(sim).toContain(`const MG_TAIL_SHARED_CELLS = ${cells};`);
  expect(sim).toContain('while (first < this.mgLevels.length && cellsFrom(first) > MG_TAIL_SHARED_CELLS) first++;');
  expect(mg).not.toMatch(/fn tail\w+[^]*?storageBarrier\(\)/);
});
