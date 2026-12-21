import assert from 'node:assert/strict';
import { clamp_substeps, mac_cell_index, particle_byte_offset } from './water_contracts.rt';

// Appels littéraux vérifiés à la compilation par TypeScript 7.1 + contentMapper Rattle :
assert.equal(mac_cell_index(3, 4, 64, 64), 259);
assert.equal(clamp_substeps(3, 8), 3);
assert.equal(clamp_substeps(12, 8), 8);
assert.equal(particle_byte_offset(1024, 64, 65536), 65536);

// Preuve que le compilateur TS 7.1 rejette statiquement les appels invalides :
export function _compileTimeRejections(): void {
  // @ts-expect-error précondition violée : x < width
  mac_cell_index(64, 0, 64, 64);
  // @ts-expect-error précondition violée : 0 < max_substeps
  clamp_substeps(4, 0);
  // @ts-expect-error précondition violée : index < capacity
  particle_byte_offset(65536, 64, 65536);
}

// Vérification à l'exécution que les violations dynamiques sont rejetées :
const badCell = (x: number, y: number, w: number, h: number) =>
  (mac_cell_index as (a: number, b: number, c: number, d: number) => number)(x, y, w, h);
const badStep = (r: number, m: number) => (clamp_substeps as (a: number, b: number) => number)(r, m);
const badPart = (i: number, s: number, c: number) =>
  (particle_byte_offset as (a: number, b: number, c: number) => number)(i, s, c);

assert.throws(() => badCell(64, 0, 64, 64));
assert.throws(() => badStep(4, 0));
assert.throws(() => badPart(65536, 64, 65536));

console.log(
  'Water2D Rattle contracts OK (compile-time + runtime): mac_cell_index, clamp_substeps, particle_byte_offset',
);
