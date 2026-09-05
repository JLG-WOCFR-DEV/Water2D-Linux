import { duckSurfaceDistance } from './duckTraceAuditCore.mjs';

// Oracle CPU géométrique, indépendant des valeurs du masque GPU. Géométrie
// visible du 5 septembre 2026 ; ne pas utiliser le proxy de flottabilité ici.
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, s) => a.map(v => v * s);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => mul(a, 1 / Math.hypot(...a));
const rotate = (q, v) => add(v, mul(cross(q.slice(0, 3), add(cross(q.slice(0, 3), v), mul(v, q[3]))), 2));
const finiteVector = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

function shape(body) {
  if (!finiteVector(body?.position, 3) || !finiteVector(body?.quaternion, 4)
      || !Number.isFinite(body.radius) || body.radius <= 0 || !['duck', 'ball'].includes(body.type)) {
    throw new Error('corps oracle invalide');
  }
  const norm = Math.hypot(...body.quaternion);
  if (norm < 1e-6) throw new Error('quaternion oracle nul');
  const q = mul(body.quaternion, 1 / norm);
  const inverse = [-q[0], -q[1], -q[2], q[3]];
  const local = p => rotate(inverse, sub(p, body.position));
  const r = body.radius;
  const eyes = [-1, 1].map(side => add(mul([0, 0.62, 0.42], r), mul(unit([0.34 * side, 0.16, 0.58]), r * 0.42 * 0.985)));
  const sdLocal = p => body.type === 'ball' ? Math.hypot(...p) - r : Math.min(
    duckSurfaceDistance(p, r), ...eyes.map(c => Math.hypot(...sub(p, c)) - r * 0.42 * 0.12),
  );
  return { local, sdLocal, sd: p => sdLocal(local(p)), bound: r * (body.type === 'duck' ? 1.56 : 1), body };
}

/** Rayon CPU de référence à tolérance plus fine que le raymarch de production.
 * Ne confond pas un budget épuisé avec une preuve d'absence d'occlusion. */
function visibility(point, eye, solid) {
  const delta = sub(point, eye), distance = Math.hypot(...delta), rd = mul(delta, 1 / distance);
  const origin = solid.local(eye), direction = sub(solid.local(add(eye, rd)), origin);
  const b = dot(origin, direction), discriminant = b * b - dot(origin, origin) + solid.bound ** 2;
  if (discriminant < 0) return 'visible';
  let t = Math.max(0, -b - Math.sqrt(discriminant));
  const targetTolerance = solid.body.radius * 0.003;
  for (let step = 0; step < 4096 && t < distance - targetTolerance; step++) {
    const sd = solid.sdLocal(add(origin, mul(direction, t)));
    if (sd < 1e-5) return 'occluded';
    t += Math.max(sd * 0.9, 1e-5);
  }
  return t >= distance - targetTolerance ? 'visible' : 'unresolved';
}

export function projectContactPoint(point, camera, width, height, tanF) {
  const delta = sub(point, camera.eye), depth = dot(delta, camera.fwd);
  if (depth <= 5 || depth >= 6000) return null;
  return [(1 + dot(delta, camera.right) / (depth * tanF * width / height)) * width / 2,
    (1 - dot(delta, camera.up) / (depth * tanF)) * height / 2];
}

/** Coupe de la vraie surface par y=waterLevel, extraite par marching squares.
 * Les intersections sont affinées par dichotomie, pas par le seuil de contact
 * du shader. Une cellule ambiguë est subdivisée pour préserver les branches. */
export function buildPlaneContactOracle(scene, { resolution = 192, sampleSpacing = 0.6 } = {}) {
  const { camera, width, height, tanF, waterLevel, body, bounds } = scene;
  if (!camera || !['eye', 'fwd', 'right', 'up'].every(k => finiteVector(camera[k], 3))
      || !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1
      || !Number.isFinite(waterLevel) || !(tanF > 0) || !Number.isFinite(tanF)
      || !Number.isSafeInteger(resolution) || resolution < 32 || resolution > 512
      || !Number.isFinite(sampleSpacing) || sampleSpacing < 0.1 || sampleSpacing > 4) throw new Error('scène oracle invalide');
  if (camera.eye[1] <= waterLevel) throw new Error('oracle plan : caméra émergée requise');
  const solid = shape(body);
  const halfSpan = solid.bound + body.radius * 0.05;
  const x0 = body.position[0] - halfSpan, z0 = body.position[2] - halfSpan;
  const step = 2 * halfSpan / resolution;
  const at = (x, z) => [x, waterLevel, z];
  const segments = [];
  const root = (a, b, da) => {
    let lo = a, hi = b;
    for (let n = 0; n < 20; n++) {
      const middle = mul(add(lo, hi), 0.5);
      if ((solid.sd(middle) < 0) === (da < 0)) lo = middle; else hi = middle;
    }
    return mul(add(lo, hi), 0.5);
  };
  function cell(x, z, size, subdivision = 0, values = null) {
    const p = [at(x, z), at(x + size, z), at(x + size, z + size), at(x, z + size)];
    const d = values ?? p.map(solid.sd);
    const hits = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if ((d[i] < 0) !== (d[j] < 0)) hits.push(root(p[i], p[j], d[i]));
    }
    if (hits.length === 2) segments.push(hits);
    else if (hits.length === 4) {
      if (subdivision >= 8) throw new Error('topologie de contour non résolue');
      const h = size / 2;
      for (const [dx, dz] of [[0, 0], [h, 0], [h, h], [0, h]]) cell(x + dx, z + dz, h, subdivision + 1);
    }
  }
  const grid = new Float64Array((resolution + 1) ** 2);
  for (let z = 0; z <= resolution; z++) for (let x = 0; x <= resolution; x++) {
    grid[z * (resolution + 1) + x] = solid.sd(at(x0 + x * step, z0 + z * step));
  }
  for (let z = 0; z < resolution; z++) for (let x = 0; x < resolution; x++) {
    const i = z * (resolution + 1) + x;
    cell(x0 + x * step, z0 + z * step, step, 0, [grid[i], grid[i + 1], grid[i + resolution + 2], grid[i + resolution + 1]]);
  }
  const samples = [];
  for (const [a, b] of segments) {
    const pa = projectContactPoint(a, camera, width, height, tanF), pb = projectContactPoint(b, camera, width, height, tanF);
    if (!pa || !pb) continue;
    const length = Math.hypot(...sub(pa, pb));
    const count = Math.max(1, Math.ceil(length / sampleSpacing));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count, world = add(a, mul(sub(b, a), t));
      const pixel = projectContactPoint(world, camera, width, height, tanF);
      if (!pixel || pixel[0] < 0 || pixel[0] >= width || pixel[1] < 0 || pixel[1] >= height) continue;
      if (bounds && (world[0] < bounds.minX || world[0] > bounds.maxX || world[2] < bounds.minZ || world[2] > bounds.maxZ)) continue;
      samples.push({ world, pixel, length: length / count, visibility: visibility(world, camera.eye, solid) });
    }
  }
  const lengthOf = status => samples.filter(s => s.visibility === status).reduce((sum, s) => sum + s.length, 0);
  return { version: 'plane-sdf-2026-09-05', scope: 'controlled-plane/self-occlusion', resolution, sampleSpacing,
    samples, visibleLength: lengthOf('visible'), occludedLength: lengthOf('occluded'), unresolvedLength: lengthOf('unresolved') };
}

/** Couverture pondérée par longueur écran du contour visible attendu.
 * La tolérance couvre le centre d'un pixel natif, sans élargir le masque. */
export function comparePlaneContactOracle(oracle, pixels, width, height, { threshold = 0.18, tolerancePixels = 1.5 } = {}) {
  if (pixels?.length !== width * height * 4) throw new Error('image oracle incompatible');
  if (!Number.isFinite(tolerancePixels) || tolerancePixels < 0 || tolerancePixels > 3
      || !Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error('seuil oracle invalide');
  let matchedLength = 0;
  const samples = oracle.samples.map(sample => {
    if (sample.visibility !== 'visible') return { ...sample, matched: null };
    const [px, py] = sample.pixel;
    let matched = false;
    for (let y = Math.max(0, Math.floor(py - tolerancePixels)); y <= Math.min(height - 1, Math.ceil(py + tolerancePixels)); y++) {
      for (let x = Math.max(0, Math.floor(px - tolerancePixels)); x <= Math.min(width - 1, Math.ceil(px + tolerancePixels)); x++) {
        if (Math.hypot(x + 0.5 - px, y + 0.5 - py) > tolerancePixels) continue;
        const o = (y * width + x) * 4;
        if ((pixels[o] * 0.2126 + pixels[o + 1] * 0.7152 + pixels[o + 2] * 0.0722) / 255 >= threshold) matched = true;
      }
    }
    if (matched) matchedLength += sample.length;
    return { ...sample, matched };
  });
  const coverage = oracle.visibleLength > 0 ? matchedLength / oracle.visibleLength : 0;
  return { ...oracle, samples, threshold, tolerancePixels, matchedLength, visibleCoverage: coverage,
    passed: oracle.visibleLength >= 6 && oracle.unresolvedLength === 0 && coverage >= 0.95 };
}

export function planeContactOverlaySvg(result, width, height, pngBase64) {
  const dots = result.samples.map(s => {
    const color = s.visibility === 'occluded' ? '#6baaff' : s.visibility === 'unresolved' ? '#ffd84c' : s.matched ? '#4fff72' : '#ff3154';
    return `<circle cx="${s.pixel[0].toFixed(2)}" cy="${s.pixel[1].toFixed(2)}" r="1.1" fill="${color}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image href="data:image/png;base64,${pngBase64}" width="${width}" height="${height}"/>${dots}<text x="16" y="28" fill="white" font-family="sans-serif" font-size="16">Plan contrôlé — vert: couvert / rouge: manquant / bleu: occulté / jaune: indéterminé</text></svg>`;
}
