#!/usr/bin/env node
// Appends three exact analytic shapes to render/core/bodies/assets/bodies.sdf (format SDF2):
//   shape 4 (visual 5): equilateral triangular prism (bevelled)
//   shape 5 (visual 6): axisymmetric maritime buoy (hull, red band/beacon, dark ballast keel)
//   shape 6 (visual 7): 6-blade paddlewheel (hub/axle + 6 radial blades)
// Preserves shapes 0..3 (duck, oak cube, pebble, M4 cylinder) byte-for-byte. Idempotent.
//   node scripts/bake-extra-shapes.mjs [src/next/render/core/bodies/assets/bodies.sdf]
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] ?? 'src/next/render/core/bodies/assets/bodies.sdf';
const KEEP = 4; // duck, oak cube, pebble, cylinder
const UNIT_VOLUME = (4 / 3) * Math.PI;

const buffer = readFileSync(file);
const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
if (buffer.toString('latin1', 0, 4) !== 'SDF2') throw new Error('Not a baked body file');
const n = view.getUint32(4, true);
const count = view.getUint32(8, true);
const extent = view.getFloat32(12, true);
const samplesCount = view.getUint32(16, true);
if (count < KEEP) throw new Error(`Expected at least ${KEEP} shapes, found ${count}`);

const cells = n ** 3;
const fieldEnd = 20 + cells * count * 3;
const samplesStart = Math.ceil(fieldEnd / 4) * 4;
const inertiaStart = samplesStart + count * samplesCount * 32;
const section = (start, perShape) => buffer.subarray(start, start + KEEP * perShape);
const kept = {
  distances: section(20, cells * 2),
  materials: section(20 + cells * count * 2, cells),
  samples: section(samplesStart, samplesCount * 32),
  inertia: section(inertiaStart, 36),
};

const step = (2 * extent) / n;

// ---------- Analytic SDF primitives ----------
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdEqTriangle2D(px, py, r) {
  const k = Math.sqrt(3);
  let x = Math.abs(px) - r;
  let y = py + r / k;
  if (x + k * y > 0) {
    const nx = (x - k * y) * 0.5;
    const ny = (-k * x - y) * 0.5;
    x = nx;
    y = ny;
  }
  x -= Math.max(-2 * r, Math.min(0, x));
  return -Math.hypot(x, y) * Math.sign(y);
}

function sdRoundBox3D(x, y, z, hx, hy, hz, r) {
  const qx = Math.abs(x) - (hx - r);
  const qy = Math.abs(y) - (hy - r);
  const qz = Math.abs(z) - (hz - r);
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r
  );
}

function sdCylinderZ(x, y, z, radius, hz, bevel) {
  const dr = Math.hypot(x, y) - (radius - bevel);
  const dz = Math.abs(z) - (hz - bevel);
  return Math.hypot(Math.max(dr, 0), Math.max(dz, 0)) + Math.min(Math.max(dr, dz), 0) - bevel;
}

function sdRoundConeY(x, y, z, y1, r1, y2, r2) {
  const b = (r1 - r2) / (y2 - y1);
  const a = Math.sqrt(Math.max(0, 1 - b * b));
  const h = y2 - y1;
  const px = Math.hypot(x, z);
  const py = y - y1;
  const k = px * -b + py * a;
  if (k < 0) return Math.hypot(px, py) - r1;
  if (k > a * h) return Math.hypot(px, py - h) - r2;
  return px * a + py * b - r1;
}

// Raw shape definitions (before uniform volume scaling and centroid centering).
function rawPrism(x, y, z) {
  const circumR = 1.32;
  const bevel = 0.055;
  const triR = circumR * (Math.sqrt(3) * 0.5) - bevel * 1.15;
  const hz = 0.92 - bevel;
  const dt = sdEqTriangle2D(x, y, triR);
  const dz = Math.abs(z) - hz;
  return Math.hypot(Math.max(dt, 0), Math.max(dz, 0)) + Math.min(Math.max(dt, dz), 0) - bevel;
}

function rawBuoy(x, y, z) {
  // Smooth axisymmetric maritime buoy: wide bulbous hull + tapered deck + compact beacon finial.
  const bottom = Math.hypot(x, y + 0.16, z) - 0.96;
  const cone = sdRoundConeY(x, y, z, -0.16, 0.94, 0.56, 0.58);
  const neck = sdRoundConeY(x, y, z, 0.5, 0.42, 0.78, 0.24);
  const finial = Math.hypot(x, y - 0.84, z) - 0.24;
  const hull = smin(cone, bottom, 0.07);
  return smin(hull, smin(neck, finial, 0.08), 0.1);
}

const WHEEL_HUB_R = 0.55;
const WHEEL_HUB_HZ = 0.72;
const WHEEL_BLADE_OUTER = 1.36;
const WHEEL_BLADE_INNER = 0.34;
const WHEEL_BLADE_HALF_T = 0.165;
const WHEEL_BLADE_HZ = 0.66;
function rawWheel(x, y, z) {
  let d = sdCylinderZ(x, y, z, WHEEL_HUB_R, WHEEL_HUB_HZ, 0.035);
  const cx = 0.5 * (WHEEL_BLADE_INNER + WHEEL_BLADE_OUTER);
  const hx = 0.5 * (WHEEL_BLADE_OUTER - WHEEL_BLADE_INNER);
  for (let b = 0; b < 6; b++) {
    const angle = (b * Math.PI) / 3;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const lx = x * c + y * s - cx;
    const ly = -x * s + y * c;
    const blade = sdRoundBox3D(lx, ly, z, hx, WHEEL_BLADE_HALF_T, WHEEL_BLADE_HZ, 0.035);
    if (blade < d) d = blade;
  }
  return d;
}

// ---------- Grid evaluation, marching-tetrahedra extraction & quadrature ----------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function sampleGrid(sdfFn, scale, shiftY) {
  const field = new Float32Array(cells);
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = -extent + (i + 0.5) * step;
        const y = -extent + (j + 0.5) * step;
        const z = -extent + (k + 0.5) * step;
        field[i + n * (j + n * k)] = sdfFn(x / scale, (y + shiftY) / scale, z / scale) * scale;
      }
  return field;
}

function gridVolumeAndCentroid(field) {
  let inside = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        if (field[i + n * (j + n * k)] < 0) {
          inside++;
          cx += -extent + (i + 0.5) * step;
          cy += -extent + (j + 0.5) * step;
          cz += -extent + (k + 0.5) * step;
        }
      }
  const volume = inside * step ** 3;
  return { volume, centroid: [cx / inside, cy / inside, cz / inside] };
}

function extractTriangles(field) {
  const tetrahedra = [
    [0, 1, 3, 7],
    [0, 3, 2, 7],
    [0, 2, 6, 7],
    [0, 6, 4, 7],
    [0, 4, 5, 7],
    [0, 5, 1, 7],
  ];
  const triangles = [];
  for (let z = 0; z < n - 1; z++)
    for (let y = 0; y < n - 1; y++)
      for (let x = 0; x < n - 1; x++) {
        const coords = Array.from({ length: 8 }, (_, c) => [
          x + (c & 1),
          y + ((c >> 1) & 1),
          z + ((c >> 2) & 1),
        ]);
        const values = coords.map((p) => field[p[0] + n * (p[1] + n * p[2])]);
        if (values.every((v) => v >= 0) || values.every((v) => v < 0)) continue;
        const points = coords.map((p) => p.map((c) => -extent + (c + 0.5) * step));
        const edge = (a, b) =>
          points[a].map((v, axis) => v + ((points[b][axis] - v) * values[a]) / (values[a] - values[b]));
        for (const tet of tetrahedra) {
          const inside = tet.filter((c) => values[c] < 0);
          const outside = tet.filter((c) => values[c] >= 0);
          if (!inside.length || !outside.length) continue;
          const outward = sub(points[outside[0]], points[inside[0]]);
          const add = (a, b, c) => {
            let normal = cross(sub(b, a), sub(c, a));
            const len = Math.hypot(...normal);
            if (len < 1e-15) return;
            const sign = dot(normal, outward) < 0 ? -1 : 1;
            normal = normal.map((v) => (v / len) * sign);
            triangles.push({ a, b, c, normal, area: 0.5 * len });
          };
          if (inside.length === 1) add(...outside.map((c) => edge(inside[0], c)));
          else if (outside.length === 1) add(...inside.map((c) => edge(outside[0], c)));
          else {
            const ac = edge(inside[0], outside[0]);
            const ad = edge(inside[0], outside[1]);
            const bc = edge(inside[1], outside[0]);
            const bd = edge(inside[1], outside[1]);
            add(ac, ad, bc);
            add(ad, bd, bc);
          }
        }
      }
  return triangles;
}

function meshVolume(triangles) {
  let volume = 0;
  for (const t of triangles) {
    const cx = (t.a[0] + t.b[0] + t.c[0]) / 3;
    const cy = (t.a[1] + t.b[1] + t.c[1]) / 3;
    const cz = (t.a[2] + t.b[2] + t.c[2]) / 3;
    volume += ((cx * t.normal[0] + cy * t.normal[1] + cz * t.normal[2]) * t.area) / 3;
  }
  return volume;
}

function radicalInverse(index, base) {
  let value = 0;
  let factor = 1 / base;
  while (index) {
    value += (index % base) * factor;
    index = Math.floor(index / base);
    factor /= base;
  }
  return value;
}

function correctLinearMoments(samples, volume) {
  const columns = samples.map((s) =>
    [...s.slice(4, 7), ...s.slice(0, 3).flatMap((x) => s.slice(4, 7).map((nm) => x * nm))].map(
      (v) => v * s[3],
    ),
  );
  const target = [0, 0, 0, volume, 0, 0, 0, volume, 0, 0, 0, volume];
  const matrix = target.map((value, r) => [
    ...target.map((_, c) => columns.reduce((sum, v) => sum + v[r] * v[c], 0)),
    value - columns.reduce((sum, v) => sum + v[r], 0),
  ]);
  for (let k = 0; k < 12; k++) {
    let pivot = k;
    for (let r = k + 1; r < 12; r++) if (Math.abs(matrix[r][k]) > Math.abs(matrix[pivot][k])) pivot = r;
    [matrix[k], matrix[pivot]] = [matrix[pivot], matrix[k]];
    const diag = matrix[k][k];
    if (Math.abs(diag) < 1e-15) throw new Error('Singular shape quadrature');
    for (let c = k; c <= 12; c++) matrix[k][c] /= diag;
    for (let r = 0; r < 12; r++)
      if (r !== k) {
        const sc = matrix[r][k];
        for (let c = k; c <= 12; c++) matrix[r][c] -= sc * matrix[k][c];
      }
  }
  samples.forEach((s, k) => {
    s[3] *= 1 + columns[k].reduce((sum, v, r) => sum + v * matrix[r][12], 0);
    if (!(s[3] > 0)) throw new Error(`Non-positive shape quadrature area at sample ${k}`);
  });
}

function inertiaPerMass(field) {
  const tensor = Array(9).fill(0);
  let inside = 0;
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        if (field[i + n * (j + n * k)] >= 0) continue;
        const x = [-extent + (i + 0.5) * step, -extent + (j + 0.5) * step, -extent + (k + 0.5) * step];
        const r2 = x[0] ** 2 + x[1] ** 2 + x[2] ** 2;
        for (let a = 0; a < 3; a++)
          for (let b = 0; b < 3; b++) tensor[a * 3 + b] += (a === b ? r2 : 0) - x[a] * x[b];
        inside++;
      }
  return tensor.map((v) => v / inside);
}

function bakeShape({ name, sdfFn, materialFn, centerY }) {
  let scale = 1;
  let shiftY = 0;
  let field;
  // Iteratively scale to unit-sphere volume using exact closed marching-tetrahedra volume.
  for (let iter = 0; iter < 6; iter++) {
    field = sampleGrid(sdfFn, scale, shiftY);
    const tris = extractTriangles(field);
    const vol = meshVolume(tris);
    scale *= (UNIT_VOLUME / vol) ** (1 / 3);
    if (centerY) {
      field = sampleGrid(sdfFn, scale, shiftY);
      const { centroid } = gridVolumeAndCentroid(field);
      shiftY += centroid[1];
    }
  }
  field = sampleGrid(sdfFn, scale, shiftY);
  const halfField = new Float16Array(cells);
  for (let i = 0; i < cells; i++) halfField[i] = field[i];
  // Re-decode from float16 so quadrature matches the exact stored SDF bytes!
  const storedField = Float32Array.from(halfField);
  const tris = extractTriangles(storedField);
  const vol = meshVolume(tris);
  const { centroid } = gridVolumeAndCentroid(storedField);

  // Measure bounds of surface vertices.
  let maxCoord = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR = 0;
  for (const t of tris)
    for (const p of [t.a, t.b, t.c]) {
      maxCoord = Math.max(maxCoord, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
      maxR = Math.max(maxR, Math.hypot(p[0], p[1], p[2]));
    }

  const totalArea = tris.reduce((s, t) => s + t.area, 0);
  const surface = [];
  let ti = 0;
  let cum = tris[0].area;
  for (let k = 0; k < samplesCount; k++) {
    const targetArea = ((k + 0.5) * totalArea) / samplesCount;
    while (cum < targetArea && ti + 1 < tris.length) cum += tris[++ti].area;
    const t = tris[ti];
    const u = Math.sqrt(radicalInverse(k + 1, 2));
    const v = radicalInverse(k + 1, 3);
    const p = t.a.map((a, axis) => (1 - u) * a + u * (1 - v) * t.b[axis] + u * v * t.c[axis]);
    surface.push([...p, totalArea / samplesCount, ...t.normal, 0]);
  }
  correctLinearMoments(surface, vol);

  const materials = new Uint8Array(cells);
  for (let k = 0; k < n; k++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = -extent + (i + 0.5) * step;
        const y = -extent + (j + 0.5) * step;
        const z = -extent + (k + 0.5) * step;
        materials[i + n * (j + n * k)] = materialFn(x, y, z, scale);
      }

  const inertia = new Float32Array(inertiaPerMass(storedField));
  const sumN = [0, 1, 2].map((b) => surface.reduce((s, p) => s + p[4 + b] * p[3], 0));
  const diagV = [0, 1, 2].map((a) => surface.reduce((s, p) => s + p[a] * p[4 + a] * p[3], 0));
  console.log(
    `${name}: scale=${scale.toFixed(4)} shiftY=${shiftY.toFixed(4)} vol=${vol.toFixed(4)} (sphere ${UNIT_VOLUME.toFixed(4)}) ` +
      `area=${totalArea.toFixed(3)} maxCoord=${maxCoord.toFixed(3)} y=[${minY.toFixed(3)},${maxY.toFixed(3)}] maxR=${maxR.toFixed(3)} ` +
      `centroid=[${centroid.map((c) => c.toFixed(3)).join(',')}] ` +
      `inertia=[${[inertia[0], inertia[4], inertia[8]].map((v) => v.toFixed(3)).join(',')}] ` +
      `sumNA=${sumN.map((v) => v.toExponential(1)).join(',')} sumXnA=[${diagV.map((v) => v.toFixed(4)).join(',')}]`,
  );
  return { distances: halfField, materials, samples: new Float32Array(surface.flat()), inertia };
}

const extras = [
  bakeShape({
    name: 'prism',
    sdfFn: rawPrism,
    materialFn: () => 0,
    centerY: false,
  }),
  bakeShape({
    name: 'buoy',
    sdfFn: rawBuoy,
    // 6: dark iron keel ring, 5: red maritime band and beacon finial, 0: off-white hull.
    materialFn: (_x, y, _z) => {
      if (y < -0.5) return 6;
      if ((y >= 0.08 && y <= 0.48) || y > 0.74) return 5;
      return 0;
    },
    centerY: true,
  }),
  bakeShape({
    name: 'wheel',
    sdfFn: rawWheel,
    // 7: brass central hub and axle cap, 0: six oak/material blades.
    materialFn: (x, y, _z, scale) => (Math.hypot(x, y) < WHEEL_HUB_R * scale * 1.02 ? 7 : 0),
    centerY: false,
  }),
];

const total = KEEP + extras.length;
const newFieldBytes = 20 + cells * total * 3;
const newSamplesStart = Math.ceil(newFieldBytes / 4) * 4;
const out = Buffer.alloc(newSamplesStart + total * samplesCount * 32 + total * 36);
out.write('SDF2', 0, 'latin1');
const header = new DataView(out.buffer);
header.setUint32(4, n, true);
header.setUint32(8, total, true);
header.setFloat32(12, extent, true);
header.setUint32(16, samplesCount, true);

let at = 20;
const put = (bytes) => {
  out.set(bytes, at);
  at += bytes.byteLength;
};
put(kept.distances);
for (const shape of extras) put(new Uint8Array(shape.distances.buffer));
put(kept.materials);
for (const shape of extras) put(shape.materials);
at = newSamplesStart;
put(kept.samples);
for (const shape of extras) put(new Uint8Array(shape.samples.buffer));
put(kept.inertia);
for (const shape of extras) put(new Uint8Array(shape.inertia.buffer));

writeFileSync(file, out);
console.log(`wrote ${total} shapes (${out.byteLength} bytes) to ${file}`);
