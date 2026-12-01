#!/usr/bin/env node
// M4: appends a metal cylinder to the baked shapes (render/core/bodies/assets/bodies.sdf, format in
// artifacts/blender/bodies_sdf.py) without re-baking the others: the duck, the oak cube and the pebble keep their bytes,
// so their coupling is unchanged. The cylinder is exact, so it needs no Blender: an upright can as high as it is wide,
// of the unit sphere's volume (pi a^2 2h = 4/3 pi, h = a), centred on its centroid; its field, its 256 surface samples
// (stratified so that the quadrature is exact for any linear pressure: sum n A = 0, sum x_a n_b A = V delta_ab) and its
// inertia per unit mass are closed forms. Idempotent: an existing fourth shape is replaced.
//   node scripts/bake-cylinder-shape.mjs [src/next/render/core/bodies/assets/bodies.sdf]
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] ?? 'src/next/render/core/bodies/assets/bodies.sdf';
const KEEP = 3; // duck, oak cube, pebble
const buffer = readFileSync(file),
  view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
if (buffer.toString('latin1', 0, 4) !== 'SDF2') throw new Error('Not a baked body file');
const n = view.getUint32(4, true),
  count = view.getUint32(8, true),
  extent = view.getFloat32(12, true),
  samples = view.getUint32(16, true);
if (count < KEEP) throw new Error(`Expected at least ${KEEP} shapes, found ${count}`);
const cells = n ** 3,
  fieldEnd = 20 + cells * count * 3,
  samplesStart = Math.ceil(fieldEnd / 4) * 4;
const inertiaStart = samplesStart + count * samples * 32;
const section = (start, perShape) => buffer.subarray(start, start + KEEP * perShape);
const kept = {
  distances: section(20, cells * 2),
  materials: section(20 + cells * count * 2, cells),
  samples: section(samplesStart, samples * 32),
  inertia: section(inertiaStart, 36),
};

const a = Math.cbrt(2 / 3),
  h = a; // radius and half-height, radius units
const distances = new Float16Array(cells),
  materials = new Uint8Array(cells); // material 0: the object's own look
for (let k = 0; k < n; k++)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [i, j, k].map((c) => -extent + ((c + 0.5) * 2 * extent) / n);
      const dr = Math.hypot(x, z) - a,
        dy = Math.abs(y) - h;
      distances[i + n * (j + n * k)] =
        Math.min(Math.max(dr, dy), 0) + Math.hypot(Math.max(dr, 0), Math.max(dy, 0));
    }
// Side: 8 bands x 20 angles at band mid-heights; caps: 3 equal-area rings x 16 angles at their area mid-radius.
const surface = [];
const SIDE_BANDS = 8,
  SIDE_ANGLES = 20,
  RINGS = 3,
  CAP_ANGLES = 16;
const sideArea = (2 * Math.PI * a * 2 * h) / (SIDE_BANDS * SIDE_ANGLES),
  capArea = (Math.PI * a * a) / (RINGS * CAP_ANGLES);
for (let band = 0; band < SIDE_BANDS; band++)
  for (let s = 0; s < SIDE_ANGLES; s++) {
    const y = -h + ((band + 0.5) * 2 * h) / SIDE_BANDS,
      t = (2 * Math.PI * (s + 0.5 * (band % 2))) / SIDE_ANGLES;
    surface.push([a * Math.cos(t), y, a * Math.sin(t), sideArea, Math.cos(t), 0, Math.sin(t), 0]);
  }
for (const side of [1, -1])
  for (let ring = 0; ring < RINGS; ring++)
    for (let s = 0; s < CAP_ANGLES; s++) {
      const r = a * Math.sqrt((ring + 0.5) / RINGS),
        t = (2 * Math.PI * (s + 0.5 * ring)) / CAP_ANGLES;
      surface.push([r * Math.cos(t), side * h, r * Math.sin(t), capArea, 0, side, 0, 0]);
    }
if (surface.length !== samples) throw new Error(`${surface.length} samples for ${samples}`);
// Solid cylinder about its centroid, per unit mass: I_xx = I_zz = (3a^2 + (2h)^2) / 12, I_yy = a^2 / 2.
const side = (3 * a * a + 4 * h * h) / 12,
  inertia = new Float32Array([side, 0, 0, 0, (a * a) / 2, 0, 0, 0, side]);

const total = KEEP + 1,
  fieldBytes = 20 + cells * total * 3,
  start = Math.ceil(fieldBytes / 4) * 4;
const out = Buffer.alloc(start + total * samples * 32 + total * 36);
out.write('SDF2', 0, 'latin1');
const header = new DataView(out.buffer);
header.setUint32(4, n, true);
header.setUint32(8, total, true);
header.setFloat32(12, extent, true);
header.setUint32(16, samples, true);
let at = 20;
const put = (bytes) => {
  out.set(bytes, at);
  at += bytes.byteLength;
};
put(kept.distances);
put(new Uint8Array(distances.buffer));
put(kept.materials);
put(materials);
at = start;
put(kept.samples);
put(new Uint8Array(new Float32Array(surface.flat()).buffer));
put(kept.inertia);
put(new Uint8Array(inertia.buffer));
writeFileSync(file, out);

// The quadrature's linear-pressure identities, and the volume, as a check.
const sum = (f) => surface.reduce((acc, p) => acc + f(p), 0);
const moments = [0, 1, 2].map((b) => sum((p) => p[4 + b] * p[3]));
const volumes = [0, 1, 2].map((c) => sum((p) => p[c] * p[4 + c] * p[3]));
console.log(
  `cylinder a = h = ${a.toFixed(4)}; ${total} shapes, ${out.byteLength} bytes; sum nA ${moments.map((v) => v.toExponential(1))}; ` +
    `sum x n A ${volumes.map((v) => v.toFixed(4))} (V ${((4 / 3) * Math.PI).toFixed(4)})`,
);
