// CPU reference: analytic sphere or pinned visible triangles. No contact SDF.
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, s) => a.map(v => v * s);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rotate = (q, v) => add(v, mul(cross(q.slice(0, 3), add(cross(q.slice(0, 3), v), mul(v, q[3]))), 2));
const finiteVector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

function trianglesChecked(triangles) {
  if (!Array.isArray(triangles) || !triangles.length || triangles.some(t => !Array.isArray(t)
      || t.length !== 3 || t.some(p => !finiteVector(p, 3)))) throw new Error('triangles oracle invalides ou absents');
  return triangles;
}

/** Exact linear intersections; deduplicate shared edges. Entire coplanar faces
 * are outside the curve contract and must never disappear into a green result. */
export function intersectTrianglesWithPlane(triangles, waterLevel, epsilon = 1e-8) {
  trianglesChecked(triangles);
  if (!Number.isFinite(waterLevel) || !(epsilon > 0) || !Number.isFinite(epsilon)) throw new Error('plan oracle invalide');
  const segments = new Map();
  const key = p => p.map(v => Math.round(v / epsilon)).join(',');
  for (const triangle of triangles) {
    const d = triangle.map(p => Math.abs(p[1] - waterLevel) <= epsilon ? 0 : p[1] - waterLevel);
    if (d.every(v => v === 0)) throw new Error('face coplanaire : contour indéterminé');
    const hits = new Map();
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, a = triangle[i], b = triangle[j];
      if (d[i] === 0) { const p = [a[0], waterLevel, a[2]]; hits.set(key(p), p); }
      if (d[i] * d[j] < 0) {
        const p = add(a, mul(sub(b, a), -d[i] / (d[j] - d[i])));
        p[1] = waterLevel; hits.set(key(p), p);
      }
    }
    if (hits.size === 2) {
      const keys = [...hits.keys()].sort();
      segments.set(keys.join('/'), keys.map(k => hits.get(k)));
    } else if (hits.size > 2) throw new Error('intersection triangle/plan indéterminée');
  }
  return [...segments.values()];
}

// Ray/plane then barycentric containment, independent of the production BVH
// Möller–Trumbore routine. Precompute in double precision; no raymarch budget.
function triangleOcclusion(triangles, eye) {
  const prepared = triangles.map(([a, b, c]) => {
    const u = sub(b, a), v = sub(c, a), n = cross(u, v);
    const uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), den = uu * vv - uv * uv;
    if (!(den > 1e-20)) return null; // Zero-area primitives cannot occlude.
    const min = a.map((value, k) => Math.min(value, b[k], c[k]));
    const max = a.map((value, k) => Math.max(value, b[k], c[k]));
    return { u, v, n, uu, uv, vv, den, min, max,
      pu0: dot(sub(eye, a), u), pv0: dot(sub(eye, a), v), originDistance: dot(n, sub(a, eye)) };
  }).filter(Boolean);

  // Double-precision broad phase local to this oracle. It never reads the
  // production Float32 BVH, intersection routine, or candidate contact mask.
  // Keep the independent ray/plane + barycentric predicate below unchanged.
  const build = items => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const item of items) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], item.min[k]); max[k] = Math.max(max[k], item.max[k]);
    }
    const spans = max.map((value, k) => value - min[k]);
    // Enclose the existing barycentric edge tolerance as well as round-off.
    const padding = Math.max(...spans) * 1e-8 + 1e-9;
    const node = { min: min.map(v => v - padding), max: max.map(v => v + padding) };
    if (items.length <= 16) return { ...node, items };
    const axis = spans.indexOf(Math.max(...spans));
    items.sort((a, b) => (a.min[axis] + a.max[axis]) - (b.min[axis] + b.max[axis]));
    const middle = Math.floor(items.length / 2);
    return { ...node, children: [build(items.slice(0, middle)), build(items.slice(middle))] };
  };
  const root = prepared.length ? build(prepared) : null;
  return (point, epsilon) => {
    const dir = sub(point, eye);
    const triangleHit = t => {
      const denominator = t.n[0] * dir[0] + t.n[1] * dir[1] + t.n[2] * dir[2];
      if (Math.abs(denominator) < 1e-14) return false;
      const along = t.originDistance / denominator;
      if (along <= 0 || along >= 1 - epsilon) return false;
      const pu = t.pu0 + along * (dir[0] * t.u[0] + dir[1] * t.u[1] + dir[2] * t.u[2]);
      const pv = t.pv0 + along * (dir[0] * t.v[0] + dir[1] * t.v[1] + dir[2] * t.v[2]);
      const u = (pu * t.vv - pv * t.uv) / t.den;
      const v = (pv * t.uu - pu * t.uv) / t.den;
      return u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9;
    };
    const visit = node => {
      let near = 0, far = 1 - epsilon;
      for (let k = 0; k < 3; k++) {
        if (dir[k] === 0) {
          if (eye[k] < node.min[k] || eye[k] > node.max[k]) return false;
        } else {
          const a = (node.min[k] - eye[k]) / dir[k], b = (node.max[k] - eye[k]) / dir[k];
          near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
          if (far < near) return false;
        }
      }
      return node.items ? node.items.some(triangleHit) : node.children.some(visit);
    };
    return root ? visit(root) : false;
  };
}

export function projectContactPoint(point, camera, width, height, tanF) {
  const delta = sub(point, camera.eye), depth = dot(delta, camera.fwd);
  if (depth <= 5 || depth >= 6000) return null;
  return [(1 + dot(delta, camera.right) / (depth * tanF * width / height)) * width / 2,
    (1 - dot(delta, camera.up) / (depth * tanF)) * height / 2];
}

export function buildPlaneContactOracle(scene, { resolution = 192, sampleSpacing = 0.6 } = {}) {
  const { camera, width, height, tanF, waterLevel, body, bounds } = scene;
  if (!camera || !['eye', 'fwd', 'right', 'up'].every(k => finiteVector(camera[k], 3))
      || !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1
      || !Number.isFinite(waterLevel) || !(tanF > 0) || !Number.isFinite(tanF)
      || !Number.isSafeInteger(resolution) || resolution < 32 || resolution > 512
      || !Number.isFinite(sampleSpacing) || sampleSpacing < 0.1 || sampleSpacing > 0.6) throw new Error('scène oracle invalide');
  if (['fwd', 'right', 'up'].some(k => Math.abs(Math.hypot(...camera[k]) - 1) > 1e-5)
      || Math.abs(dot(camera.fwd, camera.right)) > 1e-5 || Math.abs(dot(camera.up, camera.right)) > 1e-5
      || Math.abs(dot(camera.fwd, camera.up)) > 1e-5) throw new Error('base caméra oracle invalide');
  if (bounds && (!['minX', 'maxX', 'minZ', 'maxZ'].every(k => Number.isFinite(bounds[k]))
      || bounds.minX >= bounds.maxX || bounds.minZ >= bounds.maxZ)) throw new Error('bornes oracle invalides');
  if (camera.eye[1] <= waterLevel) throw new Error('oracle plan : caméra émergée requise');
  if (!finiteVector(body?.position, 3) || !finiteVector(body?.quaternion, 4)
      || !Number.isFinite(body.radius) || body.radius <= 0 || !['duck', 'ball'].includes(body.type)) throw new Error('corps oracle invalide');
  const norm = Math.hypot(...body.quaternion);
  if (norm < 1e-6) throw new Error('quaternion oracle nul');
  const q = mul(body.quaternion, 1 / norm), r = body.radius;
  let segments, selfOccluded;
  if (body.type === 'ball') {
    const dy = waterLevel - body.position[1], circleRadius = Math.sqrt(Math.max(0, r * r - dy * dy));
    const at = theta => [body.position[0] + circleRadius * Math.cos(theta), waterLevel, body.position[2] + circleRadius * Math.sin(theta)];
    const count = resolution * 4;
    segments = circleRadius === 0 ? [] : Array.from({ length: count }, (_, i) => [at(i * Math.PI * 2 / count), at((i + 1) * Math.PI * 2 / count)]);
    selfOccluded = p => dot(sub(p, body.position), sub(camera.eye, p)) < 0;
  } else {
    const triangles = trianglesChecked(scene.mesh?.triangles).map(t => t.map(p => add(body.position, rotate(q, mul(p, r)))));
    segments = intersectTrianglesWithPlane(triangles, waterLevel, r * 1e-8);
    selfOccluded = triangleOcclusion(triangles, camera.eye);
  }
  const externalOccluded = scene.occluders?.length ? triangleOcclusion(trianglesChecked(scene.occluders), camera.eye) : () => false;
  const samples = [];
  for (const [a, b] of segments) {
    const pa = projectContactPoint(a, camera, width, height, tanF), pb = projectContactPoint(b, camera, width, height, tanF);
    if (!pa || !pb) throw new Error('contour hors intervalle de profondeur : projection indéterminée');
    const length = Math.hypot(...sub(pa, pb)), count = Math.max(1, Math.ceil(length / sampleSpacing));
    const za = dot(sub(a, camera.eye), camera.fwd), zb = dot(sub(b, camera.eye), camera.fwd);
    for (let i = 0; i < count; i++) {
      // Uniform screen arclength, including perspective foreshortening.
      const lambda = (i + 0.5) / count, t = lambda * za / ((1 - lambda) * zb + lambda * za);
      const world = add(a, mul(sub(b, a), t)), pixel = projectContactPoint(world, camera, width, height, tanF);
      if (pixel[0] < 0 || pixel[0] >= width || pixel[1] < 0 || pixel[1] >= height) continue;
      if (bounds && (world[0] < bounds.minX || world[0] > bounds.maxX || world[2] < bounds.minZ || world[2] > bounds.maxZ)) continue;
      const epsilon = r * 1e-7 / Math.hypot(...sub(world, camera.eye));
      samples.push({ world, pixel, length: length / count,
        visibility: selfOccluded(world, epsilon) || externalOccluded(world, epsilon) ? 'occluded' : 'visible' });
    }
  }
  const lengthOf = status => samples.filter(s => s.visibility === status).reduce((sum, s) => sum + s.length, 0);
  return { version: 'plane-visible-mesh-v1-2026-09-06', scope: scene.occluders?.length ? 'controlled-plane/supplied-occluders' : 'controlled-plane/self-occlusion',
    width, height, geometry: body.type === 'ball' ? 'analytic-sphere' : scene.mesh.id, meshSha256: scene.mesh?.sha256 ?? null,
    resolution, sampleSpacing, samples, visibleLength: lengthOf('visible'), occludedLength: lengthOf('occluded'), unresolvedLength: 0 };
}

/** Recall of visible arclength AND precision over the entire native canvas.
 * The acceptable tube is fixed from the reference before looking at the mask. */
export function comparePlaneContactOracle(oracle, pixels, width, height, { threshold = 0.18, tolerancePixels = 1.5 } = {}) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1
      || oracle.width !== width || oracle.height !== height || pixels?.length !== width * height * 4) throw new Error('image oracle incompatible');
  if (!Number.isFinite(tolerancePixels) || tolerancePixels < 0 || tolerancePixels > 1.5
      || !Number.isFinite(threshold) || threshold <= 0 || threshold > 1) throw new Error('seuil oracle invalide');
  if (!oracle.samples.every(s => finiteVector(s.pixel, 2) && Number.isFinite(s.length) && s.length >= 0
      && ['visible', 'occluded', 'unresolved'].includes(s.visibility))
      || ![oracle.visibleLength, oracle.occludedLength, oracle.unresolvedLength].every(v => Number.isFinite(v) && v >= 0)) throw new Error('échantillons oracle invalides');
  for (const status of ['visible', 'occluded', 'unresolved']) {
    const length = oracle.samples.filter(s => s.visibility === status).reduce((sum, s) => sum + s.length, 0);
    if (Math.abs(length - oracle[`${status}Length`]) > 1e-6) throw new Error('longueurs oracle incohérentes');
  }
  const lit = new Uint8Array(width * height), tube = new Uint8Array(lit.length);
  let positivePixels = 0, matchedLength = 0;
  for (let i = 0; i < lit.length; i++) {
    lit[i] = (pixels[i * 4] * 0.2126 + pixels[i * 4 + 1] * 0.7152 + pixels[i * 4 + 2] * 0.0722) / 255 >= threshold ? 1 : 0;
    positivePixels += lit[i];
  }
  const samples = oracle.samples.map(sample => {
    if (sample.visibility !== 'visible') return { ...sample, matched: null };
    const [px, py] = sample.pixel;
    let matched = false;
    for (let y = Math.max(0, Math.floor(py - tolerancePixels)); y <= Math.min(height - 1, Math.ceil(py + tolerancePixels)); y++) {
      for (let x = Math.max(0, Math.floor(px - tolerancePixels)); x <= Math.min(width - 1, Math.ceil(px + tolerancePixels)); x++) {
        if (Math.hypot(x + 0.5 - px, y + 0.5 - py) > tolerancePixels) continue;
        const i = y * width + x; tube[i] = 1;
        if (lit[i]) matched = true;
      }
    }
    if (matched) matchedLength += sample.length;
    return { ...sample, matched };
  });
  const truePositivePixels = lit.reduce((sum, value, i) => sum + value * tube[i], 0);
  const coverage = oracle.visibleLength > 0 ? matchedLength / oracle.visibleLength : 0;
  const precision = positivePixels > 0 ? truePositivePixels / positivePixels : 0;
  const reasons = [];
  if (oracle.visibleLength < 6) reasons.push('visible-contour-too-small');
  if (oracle.unresolvedLength > 0 || oracle.samples.some(s => s.visibility === 'unresolved')) reasons.push('unresolved-visibility');
  if (coverage < 0.95) reasons.push('recall-below-95');
  if (precision < 0.95) reasons.push('precision-below-95');
  return { ...oracle, samples, threshold, tolerancePixels, region: 'full-native-canvas', matchedLength, visibleCoverage: coverage,
    positivePixels, truePositivePixels, falsePositivePixels: positivePixels - truePositivePixels, precision, reasons, passed: reasons.length === 0 };
}

export function planeContactOverlaySvg(result, width, height, pngBase64) {
  const dots = result.samples.map(s => {
    const color = s.visibility === 'occluded' ? '#6baaff' : s.visibility === 'unresolved' ? '#ffd84c' : s.matched ? '#4fff72' : '#ff3154';
    return `<circle cx="${s.pixel[0].toFixed(2)}" cy="${s.pixel[1].toFixed(2)}" r="1.1" fill="${color}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image href="data:image/png;base64,${pngBase64}" width="${width}" height="${height}"/>${dots}<text x="16" y="28" fill="white" font-family="sans-serif" font-size="14">Plan — rappel ${(100 * result.visibleCoverage).toFixed(1)} %, précision ${(100 * result.precision).toFixed(1)} % — vert: couvert / rouge: manquant / bleu: occulté</text></svg>`;
}
