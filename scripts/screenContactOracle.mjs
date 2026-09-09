// Independent projected-interface oracle. Reads the water depth INPUT and
// CPU ray/triangle geometry; never imports a contact shader or candidate mask.
import { comparePlaneContactOracle } from './waterContactOracle.mjs';
import { loadContactOracleAsset } from './contactOracleAssets.mjs';
const dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rotate = (v, q) => {
  const t = cross(q, v).map((x) => 2 * x),
    c = cross(q, t);
  return v.map((x, k) => x + q[3] * t[k] + c[k]);
};
const half = (b) => {
  const e = (b >> 10) & 31,
    f = b & 1023;
  return (
    (b & 32768 ? -1 : 1) *
    (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15))
  );
};
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Trace a sampled signed field, allowing disconnected visible curves. Every
 * segment is weighted by screen length; the mask cannot choose the ROI. */
export function traceScreenInterface({
  width,
  height,
  sampleGap,
  bounds = [0, 0, width, height],
  step = 0.5,
}) {
  if (
    !(step > 0 && step <= 0.5) ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !bounds.every(Number.isFinite)
  )
    throw new Error('grille oracle invalide');
  const [x0, y0, x1, y1] = [
    Math.max(0, Math.floor(bounds[0])),
    Math.max(0, Math.floor(bounds[1])),
    Math.min(width, Math.ceil(bounds[2])),
    Math.min(height, Math.ceil(bounds[3])),
  ];
  const nx = Math.ceil((x1 - x0) / step),
    ny = Math.ceil((y1 - y0) / step),
    samples = [],
    segments = [];
  const value = (x, y) => {
    const v = sampleGap(x, y);
    return Number.isFinite(v) ? v : NaN;
  };
  let row = Float64Array.from({ length: nx + 1 }, (_, i) => value(x0 + i * step, y0));
  let ambiguous = 0,
    unresolvedLength = 0;
  const root = (a, b, fa, fb) => {
    if (!Number.isFinite(fa + fb) || fa < 0 === fb < 0) return null;
    let lo = a,
      hi = b,
      fl = fa;
    for (let k = 0; k < 10; k++) {
      const p = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2],
        f = value(...p);
      if (!Number.isFinite(f)) return null;
      if (f < 0 === fl < 0) {
        lo = p;
        fl = f;
      } else hi = p;
    }
    return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  };
  const add = (a, b) => {
    segments.push([a, b]);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = Math.max(1, Math.ceil(length / 0.3));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      samples.push({ pixel: a.map((v, k) => v + (b[k] - v) * t), length: length / n, visibility: 'visible' });
    }
  };
  const cell = (p, v, refine = 4) => {
    const center = p[0].map((n, k) => (n + p[2][k]) / 2);
    const subdivide = () => {
      const mids = p.map((a, k) => a.map((n, axis) => (n + p[(k + 1) % 4][axis]) / 2));
      const mv = mids.map((m) => value(...m)),
        cv = value(...center);
      for (let k = 0; k < 4; k++) {
        const prev = (k + 3) % 4;
        cell([p[k], mids[k], center, mids[prev]], [v[k], mv[k], cv, mv[prev]], refine - 1);
      }
    };
    // Refine geometry silhouettes, independently of candidate pixels.
    const finite = v.filter(Number.isFinite).length;
    if (finite > 0 && finite < 4 && refine > 0) {
      subdivide();
      return;
    }
    const crossings = [];
    for (let k = 0; k < 4; k++) {
      const r = root(p[k], p[(k + 1) % 4], v[k], v[(k + 1) % 4]);
      if (r) crossings.push(r);
    }
    if (crossings.length === 2) add(...crossings);
    else if (crossings.length > 2) {
      const cv = value(...center);
      // Probe the actual field again rather than guessing a diagonal from
      // the mask. A zero-valued saddle remains explicitly unresolved.
      if (refine > 0 && Number.isFinite(cv) && cv !== 0) {
        subdivide();
        return;
      }
      ambiguous++;
      unresolvedLength += Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]);
    }
  };
  for (let y = 0; y < ny; y++) {
    const next = Float64Array.from({ length: nx + 1 }, (_, i) => value(x0 + i * step, y0 + (y + 1) * step));
    for (let x = 0; x < nx; x++) {
      const p = [
        [x0 + x * step, y0 + y * step],
        [x0 + (x + 1) * step, y0 + y * step],
        [x0 + (x + 1) * step, y0 + (y + 1) * step],
        [x0 + x * step, y0 + (y + 1) * step],
      ];
      cell(p, [row[x], row[x + 1], next[x + 1], next[x]]);
    }
    row = next;
  }
  const visibleLength = samples.reduce((s, p) => s + p.length, 0);
  // Ambiguous saddle cells remain unqualified; no convenient connection is
  // picked from the candidate image. Silhouette-clipped ends are sampled only
  // where both adjacent rays hit the same visible body.
  if (ambiguous) samples.push({ pixel: [x0, y0], length: unresolvedLength, visibility: 'unresolved' });
  return {
    version: 'projected-depth-visible-mesh-v1.1',
    scope: 'input-water-depth/body-self-occlusion; external occluders not supplied',
    width,
    height,
    step,
    samples,
    segments,
    visibleLength,
    occludedLength: 0,
    unresolvedLength,
    ambiguousCells: ambiguous,
  };
}

let assetPromise;
export async function buildScreenContactOracle(probe, { step = 0.5 } = {}) {
  const { camera, body, field, width, height, tanF, bounds } = probe;
  if (
    !field ||
    field.halfDepth.length !== field.width * field.height ||
    !body ||
    ![body.x, body.y, body.z, body.r, tanF].every(Number.isFinite) ||
    !(body.r > 0)
  )
    throw new Error('entrée oracle écran incomplète');
  const depth = Float64Array.from(field.halfDepth, half);
  if (depth.some((x) => !Number.isFinite(x))) throw new Error('profondeur eau non finie');
  const sheet = probe.sheet;
  if (sheet && (sheet.heights.length !== sheet.resolution ** 2 || !sheet.heights.every(Number.isFinite)))
    throw new Error('nappe oracle invalide');
  const sheetHeight = (x, z) => {
    const n = sheet.resolution;
    const fx = Math.max(0, Math.min(1, (x - sheet.minX) / (sheet.maxX - sheet.minX))) * (n - 1);
    const fz = Math.max(0, Math.min(1, (z - sheet.minZ) / (sheet.maxZ - sheet.minZ))) * (n - 1);
    const ix = Math.min(Math.floor(fx), n - 2),
      iz = Math.min(Math.floor(fz), n - 2),
      tx = fx - ix,
      tz = fz - iz;
    const h = (dx, dz) => sheet.heights[(iz + dz) * n + ix + dx];
    return (
      sheet.waterLevel +
      (h(0, 0) * (1 - tx) + h(1, 0) * tx) * (1 - tz) +
      (h(0, 1) * (1 - tx) + h(1, 1) * tx) * tz
    );
  };
  const pos = [body.x, body.y, body.z],
    q = [body.qx, body.qy, body.qz, body.qw];
  const qn = Math.hypot(...q);
  if (!Number.isFinite(qn) || Math.abs(qn - 1) > 0.001) throw new Error('quaternion oracle invalide');
  const inv = q.map((v, k) => (v / qn) * (k === 3 ? 1 : -1));
  const origin = rotate(
    camera.eye.map((v, k) => (v - pos[k]) / body.r),
    inv,
  );
  const asset = body.type === 1 ? await (assetPromise ??= loadContactOracleAsset()) : null;
  const bvh = asset?.geometry.buildMeshBvh(asset.triangles);
  const ray = (x, y) => {
    const r = camera.fwd.map(
      (v, k) =>
        v +
        (camera.right[k] * ((2 * x) / width - 1) * tanF * width) / height +
        camera.up[k] * (1 - (2 * y) / height) * tanF,
    );
    const n = Math.hypot(...r);
    return r.map((v) => v / n);
  };
  // The input depth field's published bilateral reconstruction, independently
  // evaluated in double precision. This does not infer water from the mask.
  const water = (x, y) => {
    const px = (x / width) * field.width - 0.5,
      py = (y / height) * field.height - 0.5,
      ix = Math.floor(px),
      iy = Math.floor(py),
      fx = px - ix,
      fy = py - iy;
    const at = (dx, dy) =>
      depth[
        Math.max(0, Math.min(field.height - 1, iy + dy)) * field.width +
          Math.max(0, Math.min(field.width - 1, ix + dx))
      ];
    const s = [at(0, 1), at(1, 1), at(1, 0), at(0, 0)],
      w = [(1 - fx) * fy, fx * fy, fx * (1 - fy), (1 - fx) * (1 - fy)];
    let guide = 0,
      score = -1;
    for (let i = 0; i < 4; i++)
      if (s[i] > 0.4 && w[i] >= score) {
        guide = s[i];
        score = w[i];
      }
    if (score < 0) return NaN;
    let sum = 0,
      ws = 0;
    const lim = Math.max(field.range, 0.5);
    for (let i = 0; i < 4; i++)
      if (s[i] > 0.4) {
        const k = w[i] * (1 - smooth(lim * 0.35, lim, Math.abs(s[i] - guide)));
        sum += s[i] * k;
        ws += k;
      }
    return ws < 1e-4 ? guide : sum / ws;
  };
  const sampleGap = (x, y) => {
    const rd = ray(x, y),
      local = rotate(rd, inv);
    let t;
    if (bvh) t = asset.geometry.intersectMesh(bvh, origin, local) * body.r;
    else {
      const b = dot(origin, local),
        d = b * b - dot(origin, origin) + 1;
      t = d < 0 ? -1 : (-b - Math.sqrt(d)) * body.r;
    }
    if (!(t > 0.02)) return NaN;
    const dw = water(x, y);
    if (!Number.isFinite(dw)) {
      if (!sheet) return NaN;
      const hp = camera.eye.map((v, k) => v + rd[k] * t);
      if (hp[0] < sheet.minX || hp[0] > sheet.maxX || hp[2] < sheet.minZ || hp[2] > sheet.maxZ) return NaN;
      return hp[1] - sheetHeight(hp[0], hp[2]);
    }
    const wp = camera.eye.map((v, k) => v + rd[k] * dw);
    if (sheet) {
      const hp = camera.eye.map((v, k) => v + rd[k] * t),
        band = Math.max(22, sheet.particleRadius * 2.2);
      // Actual world-space intersection on the visible mesh, independent of
      // the GPU's three-iteration ray/sheet approximation. SSFR is retained
      // only for clearly airborne droplets, as in the representation contract.
      if (wp[1] - sheetHeight(wp[0], wp[2]) <= band) return hp[1] - sheetHeight(hp[0], hp[2]);
      let ts = (sheet.waterLevel - camera.eye[1]) / rd[1];
      for (let i = 0; i < 3; i++)
        ts = (sheetHeight(camera.eye[0] + rd[0] * ts, camera.eye[2] + rd[2] * ts) - camera.eye[1]) / rd[1];
      if (ts - dw <= band) return hp[1] - sheetHeight(hp[0], hp[2]);
    }
    if (wp.some((v, k) => v < bounds.min[k] || v > bounds.max[k] + (k === 1 ? 3 : 0))) return NaN;
    return dw - t;
  };
  // Conservative geometry-only projection bounds. No candidate-image crop.
  const localBounds = bvh?.bounds ?? { min: [-1, -1, -1], max: [1, 1, 1] },
    projected = [];
  for (let mask = 0; mask < 8; mask++) {
    const local = localBounds.min.map((v, k) => (mask & (1 << k) ? localBounds.max[k] : v) * body.r),
      world = rotate(
        local,
        q.map((v) => v / qn),
      ).map((v, k) => v + pos[k]);
    const delta = world.map((v, k) => v - camera.eye[k]),
      z = dot(delta, camera.fwd);
    if (z <= 5) throw new Error('corps traversant le plan proche hors contrat');
    projected.push([
      ((1 + dot(delta, camera.right) / ((z * tanF * width) / height)) * width) / 2,
      ((1 - dot(delta, camera.up) / (z * tanF)) * height) / 2,
    ]);
  }
  const roi = [
    Math.min(...projected.map((p) => p[0])) - 2,
    Math.min(...projected.map((p) => p[1])) - 2,
    Math.max(...projected.map((p) => p[0])) + 2,
    Math.max(...projected.map((p) => p[1])) + 2,
  ];
  return {
    ...traceScreenInterface({ width, height, sampleGap, bounds: roi, step }),
    meshSha256: asset?.mesh.sha256 ?? null,
    waterInput: sheet
      ? 'bilinear world-height / visible mesh; airborne front-depth fallback'
      : 'filtered front-depth; not a world-space surface or physical validation',
    body: probe.body,
  };
}
export function compareScreenContactOracle(oracle, pixels, width, height, options = {}) {
  const result = comparePlaneContactOracle(oracle, pixels, width, height, options);
  // Exact distance to the reference polyline avoids gaps between sample discs
  // near the 1.5 px boundary. R4a's existing plane comparator is unchanged.
  let truePositivePixels = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if ((pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) / 255 < result.threshold)
        continue;
      const px = x + 0.5,
        py = y + 0.5;
      if (
        oracle.segments.some(([a, b]) => {
          const dx = b[0] - a[0],
            dy = b[1] - a[1],
            t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy) <= result.tolerancePixels;
        })
      )
        truePositivePixels++;
    }
  const precision = result.positivePixels ? truePositivePixels / result.positivePixels : 0;
  const reasons = result.reasons.filter((r) => r !== 'precision-below-95');
  if (precision < 0.95) reasons.push('precision-below-95');
  return {
    ...result,
    truePositivePixels,
    falsePositivePixels: result.positivePixels - truePositivePixels,
    precision,
    reasons,
    passed: reasons.length === 0,
  };
}
