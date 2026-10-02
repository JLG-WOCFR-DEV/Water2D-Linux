/** M3 oracle: binary64, exhaustive unordered pairs, no production imports/index/shader. */
export const LIMITS = Object.freeze({ support: 26, spacing: 11, epsilon: 1e-4,
  cycles: 64, safety: .9, admissionSafety: .89, canonicalTolerance: 2e-6,
  conservation: 1e-5, oneCycle: 2e-6, manySteps: 2e-5, parity: 2e-5,
  variance: 2e-6, tensor: 1e-12, radialRelative: .01, minimumNormalF32: 2 ** -126 });
function demand(condition, message) { if (!condition) throw new Error(message); }
export function calibration(spacing = 11, support = 26) {
  demand(Number.isFinite(spacing) && spacing > 0 && Number.isFinite(support) && support > spacing, 'Invalid calibration lengths');
  const radius = Math.ceil(support / spacing), offsets = [];
  let moment = 0, xx = 0, yy = 0, xy = 0, weightSum = 0;
  for (let m = -radius; m <= radius; m++) for (let n = -radius; n <= radius; n++) {
    const x = m * spacing, y = n * spacing, r2 = x*x + y*y;
    if (r2 === 0 || r2 >= support*support) continue;
    const w = (1 - r2/(support*support)) ** 3;
    offsets.push({ x, y, w }); moment += w*r2/4; weightSum += w;
    xx += w*x*x; yy += w*y*y; xy += w*x*y;
  }
  const rational = 121*(555/676)**3 + 242*(434/676)**3 + 484*(192/676)**3 + 1210*(71/676)**3;
  return { spacing, support, moment, rationalNominal: rational, weightSum,
    tensor: [xx/(2*moment), xy/(2*moment), yy/(2*moment)], offsets };
}
export const NOMINAL = Object.freeze(calibration());
export function coefficient(D, moment = NOMINAL.rationalNominal) {
  if (!Number.isFinite(D) || D < 0 || !Number.isFinite(moment) || moment <= 0)
    return { ok: false, reason: 'invalid' };
  if (D === 0) return { ok: true, D, beta64: 0, beta32: 0, betaAdmission: 0 };
  const beta64 = D/moment, beta32 = Math.fround(beta64);
  if (!Number.isFinite(beta64) || !Number.isFinite(beta32) || beta32 < LIMITS.minimumNormalF32)
    return { ok: false, reason: 'invalid' };
  return { ok: true, D, beta64, beta32, betaAdmission: Math.max(beta64, beta32) };
}
/** Independent majorant; effective dt is deliberately explicit. No state mutation. */
export function admission({ D, dt, capacity = 12000, moment = NOMINAL.rationalNominal,
  effectiveDt = Math.fround(dt), betaAdmission }) {
  const numeric = coefficient(D, moment);
  if (!numeric.ok || !Number.isFinite(dt) || dt < 0 || !Number.isFinite(effectiveDt) || effectiveDt < 0 ||
      !Number.isInteger(capacity) || capacity < 1) return { ok: false, reason: 'invalid', kCap: null };
  if (dt === 0 || D === 0) return { ...numeric, ok: true, kCap: 0, dt, effectiveDt, capacity };
  if (effectiveDt === 0) return { ok: false, reason: 'invalid', kCap: null };
  const beta = betaAdmission ?? numeric.betaAdmission;
  if (!Number.isFinite(beta) || beta < numeric.betaAdmission) return { ok: false, reason: 'invalid', kCap: null };
  const bound = Math.max(dt, effectiveDt)*beta*(capacity-1)/LIMITS.admissionSafety;
  const kCap = Math.max(1, Math.ceil(bound));
  return { ...numeric, ok: Number.isFinite(bound) && kCap <= LIMITS.cycles,
    reason: !Number.isFinite(bound) || kCap > LIMITS.cycles ? 'budget' : undefined,
    kCap, bound, betaAdmission: beta, dt, effectiveDt, capacity };
}
function validateSolid(s) {
  demand(s && (s.kind === 'aabb' || s.kind === 'disk'), 'Unsupported oracle solid');
  if (s.kind === 'disk') demand([s.x,s.y,s.radius].every(Number.isFinite) && s.radius >= 0, 'Invalid disk');
  else demand([s.minX,s.minY,s.maxX,s.maxY].every(Number.isFinite) && s.minX <= s.maxX && s.minY <= s.maxY, 'Invalid AABB');
}
/** Distance to a closed disk and slab clipping of a closed rectangle; independent of product. */
export function blockedSegment(p, q, solids, epsilon = LIMITS.epsilon) {
  for (const s of solids) {
    validateSolid(s);
    const dx = q.x-p.x, dy = q.y-p.y;
    if (s.kind === 'disk') {
      const norm = dx*dx+dy*dy;
      const t = norm ? Math.min(1, Math.max(0, ((s.x-p.x)*dx+(s.y-p.y)*dy)/norm)) : 0;
      const ux = p.x+t*dx-s.x, uy = p.y+t*dy-s.y;
      if (ux*ux+uy*uy <= (s.radius+epsilon)**2) return true;
    } else {
      let lo = 0, hi = 1;
      for (const [start, delta, lower, upper] of [[p.x,dx,s.minX-epsilon,s.maxX+epsilon], [p.y,dy,s.minY-epsilon,s.maxY+epsilon]]) {
        if (delta === 0) { if (start < lower || start > upper) { hi = -1; break; } }
        else { const a = (lower-start)/delta, b = (upper-start)/delta; lo = Math.max(lo, Math.min(a,b)); hi = Math.min(hi, Math.max(a,b)); }
      }
      if (lo <= hi) return true;
    }
  }
  return false;
}
export function liveCarriers(raw) {
  const ids = new Set(), live = [];
  for (const p of raw) {
    if (p.alive === false || p.alive === 0) continue;
    demand(Number.isInteger(p.id) && p.id > 0 && p.id <= 0xffffffff && !ids.has(p.id), 'Invalid/duplicate live ID');
    demand([p.x,p.y,p.c].every(Number.isFinite) && p.c >= 0 && p.c <= 1, 'Invalid live carrier');
    ids.add(p.id); live.push({ id: p.id, x: p.x, y: p.y, c: p.c });
  }
  return live;
}
export function pairedGraph(raw, { D = 20, beta, spacing = 11, support = 26, solids = [] } = {}) {
  demand(solids.length <= 32, 'Unsupported solid count'); solids.forEach(validateSolid);
  const particles = liveCarriers(raw), cal = calibration(spacing, support), numeric = coefficient(D, cal.moment);
  demand(numeric.ok, 'Invalid diffusion coefficient');
  const used = beta ?? numeric.beta64;
  demand(Number.isFinite(used) && used >= 0, 'Invalid effective coefficient');
  const rates = new Float64Array(particles.length), degrees = new Uint32Array(particles.length), edges = [];
  for (let i = 0; i < particles.length; i++) for (let j = i+1; j < particles.length; j++) {
    let p = particles[i], q = particles[j];
    if (p.id > q.id) [p,q] = [q,p];
    const dx = q.x-p.x, dy = q.y-p.y;
    if (Math.abs(dx) >= support || Math.abs(dy) >= support) continue;
    const r2 = dx*dx+dy*dy;
    if (r2 >= support*support || blockedSegment(p,q,solids)) continue;
    const weight = (1-r2/(support*support))**3, a = used*weight;
    edges.push([i,j,a]); rates[i] += a; rates[j] += a; degrees[i]++; degrees[j]++;
  }
  let maxRate = 0, maxDegree = 0;
  for (let i = 0; i < rates.length; i++) { maxRate = Math.max(maxRate,rates[i]); maxDegree = Math.max(maxDegree,degrees[i]); }
  return { particles, edges, rates, degrees, maxRate, maxDegree, calibration: cal, beta: used, D, solids };
}
export function measures(c, particles) {
  let Q = 0, min = Infinity, max = -Infinity;
  for (const value of c) { demand(Number.isFinite(value), 'Nonfinite oracle concentration'); Q += value; min = Math.min(min,value); max = Math.max(max,value); }
  const mean = c.length ? Q/c.length : 0;
  let variance = 0, mx = 0, my = 0;
  for (let i = 0; i < c.length; i++) { variance += (c[i]-mean)**2; if (particles) { mx += c[i]*particles[i].x; my += c[i]*particles[i].y; } }
  let radial = 0;
  if (particles && Q > 0) { mx /= Q; my /= Q; for (let i = 0; i < c.length; i++) radial += c[i]*((particles[i].x-mx)**2+(particles[i].y-my)**2)/Q; }
  return { Q, min: c.length ? min : 0, max: c.length ? max : 0, mean, variance,
    centroid: particles && Q > 0 ? [mx,my] : null, radial: particles && Q > 0 ? radial : null };
}
export function eulerCycle(graph, old, delta) {
  demand(old.length === graph.particles.length && Number.isFinite(delta) && delta >= 0, 'Invalid Euler cycle');
  const flux = new Float64Array(old.length);
  for (const [i,j,a] of graph.edges) { const exchange = delta*a*(old[j]-old[i]); flux[i] += exchange; flux[j] -= exchange; }
  return Float64Array.from(old, (value,i) => value+flux[i]);
}
export function evolve(graph, { dt = 1/120, steps = 1, initial, onCycle } = {}) {
  demand(Number.isFinite(dt) && dt >= 0 && Number.isInteger(steps) && steps >= 0, 'Invalid oracle timestep');
  let c = initial ? Float64Array.from(initial) : Float64Array.from(graph.particles,p => p.c);
  const before = measures(c,graph.particles), kActual = dt === 0 || graph.beta === 0 ? 0 : Math.max(1,Math.ceil(dt*graph.maxRate/LIMITS.safety));
  demand(kActual <= LIMITS.cycles, 'Oracle actual cycles exceeds64');
  const delta = kActual ? dt/kActual : 0;
  let maxVarianceRise = 0, largestMassError = 0, cycleCount = 0, previous = before.variance;
  for (let step = 0; step < steps; step++) for (let cycle = 0; cycle < kActual; cycle++) {
    c = eulerCycle(graph,c,delta); const now = measures(c,graph.particles);
    maxVarianceRise = Math.max(maxVarianceRise,now.variance-previous); previous = now.variance;
    largestMassError = Math.max(largestMassError,Math.abs(now.Q-before.Q));
    onCycle?.({ step,cycle,c,measures:now }); cycleCount++;
  }
  return { c, before, after: measures(c,graph.particles), kActual, delta, steps,
    cycleCount, maxRate: graph.maxRate, maxDegree: graph.maxDegree, edgeCount: graph.edges.length,
    maxVarianceRise, largestMassError };
}
export function pairExpected(c, a, delta, cycles) {
  const mean = (c[0]+c[1])/2, contrast = (c[0]-c[1])/2*(1-2*a*delta)**cycles;
  return new Float64Array([mean+contrast,mean-contrast]);
}
export function chainExpected(a, delta, cycles) {
  const odd = .5*(1-a*delta)**cycles, even = (1-3*a*delta)**cycles/6;
  return new Float64Array([1/3+odd+even,1/3-2*even,1/3-odd+even]);
}
export function cliqueExpected(c, beta, dt, steps = 1) {
  const n = c.length, rate = Math.max(0,n-1)*beta;
  const kActual = beta === 0 || dt === 0 ? 0 : Math.max(1,Math.ceil(dt*rate/.9));
  demand(kActual <= 64, 'Clique needs more than64 cycles');
  const mean = measures(c).mean, factor = kActual ? (1-n*beta*dt/kActual)**(kActual*steps) : 1;
  return { c: Float64Array.from(c,value => mean+(value-mean)*factor), kActual, maxRate:rate, factor };
}
export function maxError(actual, expected) {
  demand(actual.length === expected.length, 'Vector length mismatch');
  let error = 0, index = -1;
  for (let i = 0; i < actual.length; i++) { const diff = Math.abs(actual[i]-expected[i]); if (!Number.isFinite(diff)) return { error:Infinity,index:i }; if (diff > error) { error = diff; index = i; } }
  return { error,index };
}
export function byId(particles, values) { return new Map(particles.map((p,i) => [p.id,values[i]])); }
export function errorById(particles, actual, expectedMap) {
  return maxError(actual, particles.map(p => { demand(expectedMap.has(p.id), 'Missing expected ID'); return expectedMap.get(p.id); }));
}
/** Deliberately wrong directed neighbor truncation; must be detected numerically. */
export function directedFault(graph, old, delta, { limit = Infinity, normalize = false, omitSolidsGraph } = {}) {
  const source = omitSolidsGraph ?? graph, neighbors = Array.from({length:old.length},() => []);
  for (const [i,j,a] of source.edges) { neighbors[i].push([j,a]); neighbors[j].push([i,a]); }
  const c = Float64Array.from(old);
  for (let i = 0; i < old.length; i++) {
    const selected = neighbors[i].slice(0,limit), total = selected.reduce((sum,[,a]) => sum+a,0);
    for (const [j,a] of selected) c[i] += delta*(normalize ? (total ? a/total : 0) : a)*(old[j]-old[i]);
  }
  return c;
}
export function inPlaceFault(graph, old, delta) {
  const c = Float64Array.from(old);
  for (const [i,j,a] of graph.edges) { const exchange = delta*a*(c[j]-c[i]); c[i] += exchange; c[j] -= exchange; }
  return c;
}
