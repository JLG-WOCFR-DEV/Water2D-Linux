import {
  OpticalWorldGeometry,
  worldBeerTransmission,
  validateWorldGrid,
  type WorldVec3,
  type WorldRay,
  type WorldBoundary,
  type WorldMedium,
  type WorldGrid,
} from './opticalWorldGeometry';

export type WorldPathStatus =
  'complete' | 'unresolvedGeometry' | 'unresolvedContinuation' | 'pathLimit' | 'invalidInput';
export interface WorldOpticsSettings {
  nAir: number;
  nWater: number;
  sigmaA: WorldVec3;
  maxEvents?: number;
  maxDistance?: number;
  receiver: { min: WorldVec3; max: WorldVec3; radiance: WorldVec3; checker?: boolean };
}
export interface WorldOpticalInterface {
  normal: WorldVec3;
  eta: number;
  cosI: number;
  k: number;
  fresnel: number;
  exactFresnel: number;
  direction: WorldVec3;
  reflected: WorldVec3;
  tir: boolean;
}
export interface WorldPathEvent {
  hit: WorldBoundary;
  optics: WorldOpticalInterface;
  mediumBefore: WorldMedium;
  mediumAfter: WorldMedium;
  segmentWater: number;
  segmentDistance: number;
  excludedReflection: number;
  prefix?: WorldContinuation;
}
export interface WorldContinuation {
  delta: number;
  sourceRoot: number;
  waterLength: number;
  expectedWater: number;
  correction: number;
  derivativeMinimum: number;
  point: WorldVec3;
  queries: number;
  positionErrorBound: number;
  tubeRadius: number;
  lengthErrorBound: number;
  waterLengthErrorBound: number;
  sourceOccurrences: number;
}
export interface WorldTransmissionPath {
  status: WorldPathStatus;
  radiance: WorldVec3 | null;
  throughput: WorldVec3;
  energyTransmission: number;
  iorFactor: number;
  waterLength: number;
  distance: number;
  queries: number;
  events: WorldPathEvent[];
  continuations: WorldContinuation[];
  terminalPoint: WorldVec3 | null;
  reason: string | null;
}
const dot = (a: WorldVec3, b: WorldVec3) => a.reduce((s, v, i) => s + v * b[i], 0);
const scale = (a: WorldVec3, k: number) => a.map((v) => v * k) as unknown as WorldVec3;
const pointAt = (p: WorldVec3, d: WorldVec3, t: number) =>
  p.map((v, i) => v + d[i] * t) as unknown as WorldVec3;
const f32 = (v: WorldVec3) => v.map(Math.fround) as unknown as WorldVec3;
const finiteVector = (v: WorldVec3) =>
  v.length === 3 && v.every((x) => Number.isFinite(x) && Number.isFinite(Math.fround(x)));
function ceilF32(value: number): number {
  const scalar = new Float32Array([value]);
  if (scalar[0] < value) new Uint32Array(scalar.buffer)[0]++;
  return scalar[0];
}
function normal(v: WorldVec3): WorldVec3 {
  if (!finiteVector(v) || !(Math.hypot(...v) > 0)) throw new Error('Undefined optical vector');
  return scale(v, 1 / Math.hypot(...v));
}
function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Production waterInterfaceForSide/termFresnelSide with explicit incident media. */
export function resolveWorldOpticalInterface(
  direction: WorldVec3,
  outward: WorldVec3,
  before: WorldMedium,
  after: WorldMedium,
  nAir = 1,
  nWater = 4 / 3,
): WorldOpticalInterface {
  if (
    !['air', 'water'].includes(before) ||
    !['air', 'water'].includes(after) ||
    before === after ||
    !(nAir > 0 && nWater > 0) ||
    !Number.isFinite(nAir + nWater)
  )
    throw new Error('Invalid optical interface');
  let n = normal(outward);
  const d = normal(direction);
  if (dot(n, d) > 0) n = scale(n, -1);
  const ni = before === 'water' ? nWater : nAir;
  const nt = after === 'water' ? nWater : nAir;
  const eta = ni / nt;
  const cosI = Math.max(0, Math.min(1, -dot(n, d)));
  const k = 1 - eta * eta * (1 - cosI * cosI);
  const reflected = normal(pointAt(d, n, 2 * cosI));
  if (ni === nt)
    return {
      normal: n,
      eta: 1,
      cosI,
      k: cosI * cosI,
      fresnel: 0,
      exactFresnel: 0,
      direction: d,
      reflected,
      tir: false,
    };
  const tir = k <= 0;
  let fresnel = 1,
    exactFresnel = 1;
  if (!tir) {
    const f0 = ((ni - nt) / (ni + nt)) ** 2;
    fresnel = f0 + (1 - f0) * (1 - cosI) ** 5;
    if (before === 'water') fresnel += (1 - fresnel) * (1 - smooth(0, 0.08, k));
    const ct = Math.sqrt(k);
    const rs = (ni * cosI - nt * ct) / (ni * cosI + nt * ct);
    const rp = (nt * cosI - ni * ct) / (nt * cosI + ni * ct);
    exactFresnel = (rs * rs + rp * rp) / 2;
  }
  const transmitted = tir
    ? reflected
    : normal(d.map((v, i) => eta * v + (eta * cosI - Math.sqrt(k)) * n[i]) as unknown as WorldVec3);
  return { normal: n, eta, cosI, k, fresnel, exactFresnel, direction: transmitted, reflected, tir };
}

function receiverDistance(
  origin: WorldVec3,
  direction: WorldVec3,
  box: WorldOpticsSettings['receiver'],
): number {
  let distance = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (origin[axis] < box.min[axis] || origin[axis] > box.max[axis]) return NaN;
    if (direction[axis] > 0) distance = Math.min(distance, (box.max[axis] - origin[axis]) / direction[axis]);
    else if (direction[axis] < 0)
      distance = Math.min(distance, (box.min[axis] - origin[axis]) / direction[axis]);
  }
  return distance;
}
function receiverRadiance(p: WorldVec3, receiver: WorldOpticsSettings['receiver']): WorldVec3 {
  const parity = (Math.floor(p[0] / 32) + Math.floor(p[1] / 32) + Math.floor(p[2] / 32)) & 1;
  return scale(receiver.radiance, receiver.checker && !parity ? 0.3 : 1);
}

/** Multi-affine gradient restriction: every clipped cell corner bounds its tube. */
function tubeDerivativeMinimum(
  field: Float32Array,
  grid: WorldGrid,
  origin: WorldVec3,
  end: WorldVec3,
  direction: WorldVec3,
  rho: number,
  expected: WorldMedium,
): number {
  const step = grid.min.map((v, i) => (grid.max[i] - v) / (grid.nodes - 1));
  const lo = origin.map((v, i) => Math.min(v, end[i]) - rho);
  const hi = origin.map((v, i) => Math.max(v, end[i]) + rho);
  if (lo.some((v, i) => v < grid.min[i]) || hi.some((v, i) => v > grid.max[i])) return -Infinity;
  const first = lo.map((v, i) => Math.max(0, Math.floor((v - grid.min[i]) / step[i])));
  const last = hi.map((v, i) => Math.min(grid.nodes - 2, Math.floor((v - grid.min[i]) / step[i])));
  let minimum = Infinity,
    magnitude = 0;
  const sign = expected === 'water' ? 1 : -1,
    n = grid.nodes;
  for (let z = first[2]; z <= last[2]; z++)
    for (let y = first[1]; y <= last[1]; y++)
      for (let x = first[0]; x <= last[0]; x++) {
        const cell = [x, y, z],
          base = cell.map((v, i) => grid.min[i] + v * step[i]);
        for (let corner = 0; corner < 8; corner++) {
          const u = base.map(
            (v, i) => (Math.max(v, Math.min(v + step[i], corner & (1 << i) ? hi[i] : lo[i])) - v) / step[i],
          );
          let derivative = 0;
          for (let bz = 0; bz < 2; bz++)
            for (let by = 0; by < 2; by++)
              for (let bx = 0; bx < 2; bx++) {
                const bits = [bx, by, bz],
                  f = field[x + bx + n * (y + by + n * (z + bz))];
                magnitude = Math.max(magnitude, Math.abs(f));
                for (let axis = 0; axis < 3; axis++) {
                  const a = (axis + 1) % 3,
                    b = (axis + 2) % 3;
                  derivative +=
                    (sign *
                      f *
                      (bits[axis] ? 1 : -1) *
                      (bits[a] ? u[a] : 1 - u[a]) *
                      (bits[b] ? u[b] : 1 - u[b]) *
                      direction[axis]) /
                    step[axis];
                }
              }
          minimum = Math.min(minimum, derivative);
        }
      }
  // Nodal magnitude and coordinate divisions bound cancellation in the samples,
  // rather than estimating uncertainty from already-cancelled coefficients.
  const coordinateCondition =
    1 + Math.max(...grid.min.map((v, i) => Math.max(Math.abs(v), Math.abs(grid.max[i])) / step[i]));
  return (
    minimum - 1024 * Number.EPSILON * magnitude * coordinateCondition * step.reduce((s, h) => s + 1 / h, 0)
  );
}

function validateTransportGrid(grid: WorldGrid): void {
  validateWorldGrid(grid);
  if (
    grid.min.some(
      (v, i) =>
        Math.fround(v) !== v ||
        Math.fround((grid.max[i] - v) / (grid.nodes - 1)) !== (grid.max[i] - v) / (grid.nodes - 1),
    )
  )
    throw new Error('R31-b requires exactly f32-representable grid minimum and spacing');
}

/** Private immutable field ownership: no reconstruct/inject handle escapes either factory. */
export class OpticalWorldTransport {
  private terminal = false;
  private running = false;
  private readonly nodeMagnitude: number;
  private constructor(
    private readonly geometry: OpticalWorldGeometry,
    readonly generation: string,
    private readonly injectedInterior: boolean,
    private readonly field: Float32Array,
  ) {
    this.nodeMagnitude = field.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  }
  static async createFromSnapshot(
    device: GPUDevice,
    grid: WorldGrid,
    positions: Float32Array,
    alive: Uint32Array,
    generation: string,
  ): Promise<OpticalWorldTransport> {
    validateTransportGrid(grid);
    const p = positions.slice(),
      a = alive.slice();
    const geometry = await OpticalWorldGeometry.create(device, grid);
    try {
      const field = await geometry.reconstruct(p, a);
      return new OpticalWorldTransport(geometry, generation, false, field);
    } catch (error) {
      geometry.destroy();
      throw error;
    }
  }
  static async createFromField(
    device: GPUDevice,
    grid: WorldGrid,
    field: Float32Array,
    generation: string,
  ): Promise<OpticalWorldTransport> {
    validateTransportGrid(grid);
    const frozen = field.slice();
    const geometry = await OpticalWorldGeometry.create(device, grid);
    try {
      await geometry.injectField(frozen);
      return new OpticalWorldTransport(geometry, generation, true, frozen);
    } catch (error) {
      geometry.destroy();
      throw error;
    }
  }
  get resourceBytes(): number {
    return this.geometry.resourceBytes;
  }
  fieldSnapshot(): { field: Float32Array; grid: WorldGrid; generation: string } {
    if (this.terminal) throw new Error('Transport destroyed');
    return { field: this.field.slice(), grid: this.geometry.grid, generation: this.generation };
  }
  destroy(): void {
    this.terminal = true;
    this.geometry.destroy();
  }
  async trace(rays: readonly WorldRay[], input: WorldOpticsSettings): Promise<WorldTransmissionPath[]> {
    if (this.terminal || this.running) throw new Error('Transport destroyed or already tracing');
    if (rays.length > 256) throw new Error('R31-b ray batch limit');
    const settings: WorldOpticsSettings = {
      ...input,
      sigmaA: [...input.sigmaA] as unknown as WorldVec3,
      receiver: {
        ...input.receiver,
        min: [...input.receiver.min] as unknown as WorldVec3,
        max: [...input.receiver.max] as unknown as WorldVec3,
        radiance: [...input.receiver.radiance] as unknown as WorldVec3,
      },
    };
    const maxEvents = settings.maxEvents ?? 8,
      maxDistance = settings.maxDistance ?? 4096;
    if (
      !(settings.nAir > 0 && settings.nWater > 0) ||
      !Number.isFinite(settings.nAir + settings.nWater) ||
      !finiteVector(settings.sigmaA) ||
      settings.sigmaA.some((v) => v < 0) ||
      !Number.isInteger(maxEvents) ||
      maxEvents < 0 ||
      maxEvents > 8 ||
      !Number.isFinite(maxDistance) ||
      maxDistance <= 0 ||
      !finiteVector(settings.receiver.min) ||
      !finiteVector(settings.receiver.max) ||
      !finiteVector(settings.receiver.radiance) ||
      settings.receiver.min.some((v, i) => v >= settings.receiver.max[i]) ||
      settings.receiver.radiance.some((v) => v < 0)
    )
      throw new Error('Invalid world optics settings');
    const states = rays.map((ray) => ({
      origin: f32(ray.origin),
      direction:
        finiteVector(ray.direction) && Math.hypot(...ray.direction) > 0
          ? f32(normal(ray.direction))
          : f32(ray.direction),
      certificate: null as WorldBoundary | null,
      expected: null as WorldMedium | null,
      prefix: null as WorldContinuation | null,
      active: true,
      limit: Math.min(ray.tMax, maxDistance),
      valid:
        finiteVector(ray.origin) &&
        finiteVector(ray.direction) &&
        Number.isFinite(ray.tMax) &&
        Number.isFinite(Math.fround(ray.tMax)) &&
        ray.tMax >= 0 &&
        Math.abs(Math.hypot(...ray.direction) - 1) < 1e-4,
      path: {
        status: 'pathLimit' as WorldPathStatus,
        radiance: null,
        throughput: [1, 1, 1] as WorldVec3,
        energyTransmission: 1,
        iorFactor: 1,
        waterLength: 0,
        distance: 0,
        queries: 0,
        events: [] as WorldPathEvent[],
        continuations: [] as WorldContinuation[],
        terminalPoint: null,
        reason: null,
      } as WorldTransmissionPath,
    }));
    const fail = (s: (typeof states)[number], status: WorldPathStatus, reason: string) => {
      s.active = false;
      s.path.status = status;
      s.path.reason = reason;
      s.path.radiance = null;
    };
    const attenuate = (s: (typeof states)[number], water: number) => {
      const beer = worldBeerTransmission(settings.sigmaA, water);
      s.path.throughput = s.path.throughput.map((v, i) => v * beer[i]) as unknown as WorldVec3;
      s.path.waterLength += water;
    };
    states.filter((s) => !s.valid).forEach((s) => fail(s, 'invalidInput', 'invalid primary ray'));
    this.running = true;
    try {
      for (let round = 0; round <= maxEvents; round++) {
        for (let attempt = 0; attempt < 4; attempt++) {
          const pending = states.filter((s) => s.active && s.certificate);
          if (!pending.length) break;
          const requests = pending.map((s) => {
            const hit = s.certificate!,
              center = f32(hit.point),
              sample = this.geometry.point(center);
            const derivative = Math.abs(dot(sample.gradient, s.direction));
            const step = Math.min(
              ...this.geometry.grid.min.map(
                (v, i) => (this.geometry.grid.max[i] - v) / (this.geometry.grid.nodes - 1),
              ),
            );
            const ulp = Math.max(1, ...hit.point.map(Math.abs)) * 2 ** -23;
            const positionErrorBound =
              Math.abs(sample.value) / Math.max(derivative, 1e-30) + this.geometry.toleranceT + 8 * ulp;
            const delta = Math.fround(positionErrorBound * 2 * 2 ** attempt);
            const origin = f32(pointAt(center, s.direction, -delta));
            return {
              origin,
              direction: s.direction,
              tMax: Math.fround(2 * delta),
              delta,
              derivative,
              step,
              positionErrorBound,
              center,
            };
          });
          const viable = requests.map(
            (r, i) =>
              r.derivative > 0 &&
              r.delta < r.step * 0.25 &&
              r.delta > 0 &&
              pending[i].path.queries < 32 &&
              pending[i].path.distance + r.delta < pending[i].limit &&
              receiverDistance(pending[i].origin, pending[i].direction, settings.receiver) > r.delta,
          );
          const queries = await this.geometry.trace(
            requests.filter((_, i) => viable[i]),
            { injectedInterior: this.injectedInterior },
          );
          if (this.terminal) throw new Error('Transport destroyed during readback');
          let qi = 0;
          for (let i = 0; i < pending.length; i++) {
            const s = pending[i],
              r = requests[i];
            if (!viable[i]) {
              fail(
                s,
                s.path.queries >= 32 ? 'pathLimit' : 'unresolvedContinuation',
                'grazing, receiver, distance or query bound',
              );
              continue;
            }
            const q = queries[qi++];
            s.path.queries++;
            const source = s.certificate!,
              seed = f32(pointAt(r.origin, s.direction, r.tMax));
            const seedSample = this.geometry.point(seed),
              startSample = this.geometry.point(r.origin);
            const endpoint = pointAt(r.origin, s.direction, r.tMax);
            const centerT =
              dot(r.center.map((v, j) => v - r.origin[j]) as unknown as WorldVec3, s.direction) /
              dot(s.direction, s.direction);
            const projectedCenter = pointAt(r.origin, s.direction, centerT);
            const distance = (a: WorldVec3, b: WorldVec3) => Math.hypot(...a.map((v, j) => v - b[j]));
            const rho =
              distance(source.point, r.center) +
              distance(r.center, projectedCenter) +
              distance(endpoint, seed);
            const derivativeMinimum = tubeDerivativeMinimum(
              this.field,
              this.geometry.grid,
              r.origin,
              endpoint,
              s.direction,
              rho,
              s.expected!,
            );
            const magnitude = this.nodeMagnitude;
            const gradientBound = this.geometry.grid.min.reduce(
              (sum, v, j) =>
                sum + (2 * magnitude * (this.geometry.grid.nodes - 1)) / (this.geometry.grid.max[j] - v),
              0,
            );
            const coordinateCondition =
              1 +
              Math.max(
                ...this.geometry.grid.min.map(
                  (v, j) =>
                    (Math.max(Math.abs(v), Math.abs(this.geometry.grid.max[j])) *
                      (this.geometry.grid.nodes - 1)) /
                    (this.geometry.grid.max[j] - v),
                ),
              );
            const evaluationError = 1024 * Number.EPSILON * magnitude * coordinateCondition;
            const fieldError = gradientBound * rho + evaluationError;
            const advance = r.tMax - centerT;
            const lengthErrorBound = 2 * rho + this.geometry.toleranceT;
            const waterLengthErrorBound =
              lengthErrorBound + (2 * fieldError) / Math.max(derivativeMinimum, Number.MIN_VALUE);
            const remaining = s.limit - s.path.distance;
            const receiverRemaining = receiverDistance(s.origin, s.direction, settings.receiver);
            const finalWithinBounds =
              advance > 0 &&
              advance + waterLengthErrorBound <= remaining &&
              advance + waterLengthErrorBound < receiverRemaining &&
              seed.every((v, j) => v > settings.receiver.min[j] && v < settings.receiver.max[j]);
            const b = q.firstBoundary;
            const identity =
              b?.kind === 'airWater' &&
              b.mediumAfter === s.expected &&
              b.mediumBefore !== s.expected &&
              b.outwardNormal &&
              source.outwardNormal &&
              dot(b.outwardNormal, source.outwardNormal) >= 0.999 &&
              Math.abs(b.t - r.delta) <= r.positionErrorBound;
            const strictOpposite =
              s.expected === 'water'
                ? startSample.value < -fieldError && seedSample.value > fieldError
                : startSample.value > fieldError && seedSample.value < -fieldError;
            // A root on a cell face can be emitted twice by the f32 query:
            // the crossing followed by a rounded tangent on its outgoing side.
            // Strict signs and the derivative bound over the whole tube prove
            // exactly one physical zero; only those representations of this
            // certified source may be consumed, never a second crossing.
            const sourceOccurrences =
              !!b &&
              q.originMedium === b.mediumBefore &&
              q.boundaries.length > 0 &&
              q.boundaries
                .slice(1)
                .every(
                  (duplicate) =>
                    duplicate.kind === 'tangent' &&
                    duplicate.mediumBefore === s.expected &&
                    duplicate.mediumAfter === s.expected &&
                    duplicate.outwardNormal &&
                    b.outwardNormal &&
                    source.outwardNormal &&
                    dot(duplicate.outwardNormal, b.outwardNormal) >= 0.999 &&
                    dot(duplicate.outwardNormal, source.outwardNormal) >= 0.999 &&
                    duplicate.t >= b.t &&
                    duplicate.t - b.t <= Math.min(this.geometry.toleranceT, r.positionErrorBound) &&
                    Math.abs(duplicate.t - r.delta) <= r.positionErrorBound,
                );
            if (
              q.status === 'complete' &&
              finalWithinBounds &&
              sourceOccurrences &&
              identity &&
              strictOpposite &&
              seedSample.medium === s.expected &&
              derivativeMinimum > 0
            ) {
              // Preserve only the certified interval after the original source position; the
              // residual micro-segment in the opposite medium is retained in correction.
              const water = q.waterIntervals.reduce(
                (sum, [a, b]) => sum + Math.max(0, b - Math.max(a, centerT)),
                0,
              );
              s.prefix = {
                delta: advance,
                sourceRoot: b!.t - centerT,
                waterLength: water,
                expectedWater: s.expected === 'water' ? advance : 0,
                correction: water - (s.expected === 'water' ? advance : 0),
                derivativeMinimum,
                point: seed,
                queries: attempt + 1,
                positionErrorBound: r.positionErrorBound,
                tubeRadius: rho,
                lengthErrorBound,
                waterLengthErrorBound,
                sourceOccurrences: q.boundaries.length,
              };
              s.path.continuations.push(s.prefix);
              attenuate(s, water);
              s.path.distance += advance;
              s.origin = seed;
              s.certificate = null;
            } else if (attempt === 3)
              fail(s, 'unresolvedContinuation', 'bilateral source isolation or prefix signs not certified');
          }
        }
        const active = states.filter((s) => s.active);
        if (!active.length) break;
        const requests = active.map((s) => {
          const receiver = receiverDistance(s.origin, s.direction, settings.receiver);
          return {
            origin: s.origin,
            direction: s.direction,
            tMax: ceilF32(Math.min(receiver, s.limit - s.path.distance)),
            receiver,
            receiverWithinLimit: receiver <= s.limit - s.path.distance,
            exactEnd: Math.min(receiver, s.limit - s.path.distance),
          };
        });
        const viable = requests.map(
          (r, i) => Number.isFinite(r.tMax) && r.tMax >= 0 && active[i].path.queries < 32,
        );
        const queries = await this.geometry.trace(
          requests.filter((_, i) => viable[i]),
          { injectedInterior: this.injectedInterior },
        );
        if (this.terminal) throw new Error('Transport destroyed during readback');
        let qi = 0;
        for (let i = 0; i < active.length; i++) {
          const s = active[i],
            ray = requests[i];
          if (!viable[i]) {
            fail(s, s.path.queries >= 32 ? 'pathLimit' : 'invalidInput', 'receiver or query bound');
            continue;
          }
          const q = queries[qi++];
          s.path.queries++;
          if (q.status !== 'complete') {
            fail(s, q.status === 'invalidInput' ? 'invalidInput' : 'unresolvedGeometry', q.status);
            continue;
          }
          if (s.expected && q.originMedium !== s.expected) {
            fail(s, 'unresolvedContinuation', 'seed medium contradicted by GPU');
            continue;
          }
          if (q.originMedium === 'solid') {
            s.path.radiance = [0, 0, 0];
            s.path.terminalPoint = s.origin;
            s.path.status = 'complete';
            s.active = false;
            continue;
          }
          const hit = q.firstBoundary;
          if (hit && hit.t > ray.exactEnd) {
            fail(s, 'pathLimit', 'geometry event beyond exact path or receiver bound');
            continue;
          }
          if (!hit) {
            const water = q.waterIntervals.reduce(
              (sum, [a, b]) => sum + Math.max(0, Math.min(ray.exactEnd, b) - a),
              0,
            );
            attenuate(s, water);
            s.path.distance += ray.exactEnd;
            if (!ray.receiverWithinLimit) {
              fail(s, 'pathLimit', 'distance bound before receiver');
              continue;
            }
            const p = pointAt(s.origin, s.direction, ray.exactEnd),
              radiance = receiverRadiance(p, settings.receiver);
            s.path.radiance = s.path.throughput.map((v, j) => v * radiance[j]) as unknown as WorldVec3;
            s.path.terminalPoint = p;
            s.path.status = 'complete';
            s.active = false;
            continue;
          }
          if (hit.kind === 'airWater') {
            // Check the original nodal field before Beer or Snell. A small
            // residual in an extrapolated DDA polynomial is not a certificate
            // that its hit lies on this field's actual interface.
            const grid = this.geometry.grid;
            const step = grid.min.map((v, j) => (grid.max[j] - v) / (grid.nodes - 1));
            const lipschitz = 2 * this.nodeMagnitude * step.reduce((sum, h) => sum + 1 / h, 0);
            const coordinateMagnitude = Math.max(
              1,
              Math.abs(hit.t),
              ...hit.point.map(Math.abs),
              ...s.origin.map(Math.abs),
              ...grid.min.map(Math.abs),
              ...grid.max.map(Math.abs),
            );
            // Covers f32 point multiply/add, grid subtraction/division and
            // reconstruction in world coordinates, with the existing t budget.
            const positionBudget = this.geometry.toleranceT + 8 * 2 ** -23 * coordinateMagnitude;
            const coordinateCondition =
              1 + Math.max(...grid.min.map((v, j) => Math.max(Math.abs(v), Math.abs(grid.max[j])) / step[j]));
            const residualBound =
              lipschitz * positionBudget + 1024 * Number.EPSILON * this.nodeMagnitude * coordinateCondition;
            const residual = finiteVector(hit.point)
              ? Math.abs(this.geometry.point(hit.point).value)
              : Infinity;
            if (!Number.isFinite(residual) || !(residual <= residualBound)) {
              fail(s, 'unresolvedGeometry', 'air-water hit incompatible with frozen nodal field');
              continue;
            }
          }
          const water = q.waterIntervals.reduce(
            (sum, [a, b]) => sum + Math.max(0, Math.min(hit.t, b) - a),
            0,
          );
          attenuate(s, water);
          s.path.distance += hit.t;
          if (hit.kind === 'solid') {
            s.path.radiance = [0, 0, 0];
            s.path.terminalPoint = hit.point;
            s.path.status = 'complete';
            s.active = false;
            continue;
          }
          if (hit.kind === 'tangent' || !hit.outwardNormal) {
            fail(s, 'unresolvedGeometry', 'tangent lacks a continuation certificate');
            continue;
          }
          if (s.path.events.length >= maxEvents) {
            fail(s, 'pathLimit', 'optical event bound');
            continue;
          }
          const optics = resolveWorldOpticalInterface(
            s.direction,
            hit.outwardNormal,
            hit.mediumBefore,
            hit.mediumAfter,
            settings.nAir,
            settings.nWater,
          );
          s.path.events.push({
            hit,
            optics,
            mediumBefore: hit.mediumBefore,
            mediumAfter: optics.tir ? hit.mediumBefore : hit.mediumAfter,
            segmentWater: water,
            segmentDistance: hit.t,
            excludedReflection: optics.tir ? 0 : s.path.energyTransmission * optics.fresnel,
            prefix: s.prefix ?? undefined,
          });
          s.prefix = null;
          if (!optics.tir) {
            s.path.energyTransmission *= 1 - optics.fresnel;
            s.path.iorFactor *= optics.eta ** 2;
            s.path.throughput = scale(s.path.throughput, (1 - optics.fresnel) * optics.eta ** 2);
          }
          s.origin = hit.point;
          s.direction = f32(optics.direction);
          s.expected = optics.tir ? hit.mediumBefore : hit.mediumAfter;
          s.certificate = hit;
        }
      }
      for (const s of states) if (s.active) fail(s, 'pathLimit', 'optical event bound');
      for (const s of states)
        if (s.path.status === 'complete') {
          const p = s.path;
          const numbers = [
            p.waterLength,
            p.distance,
            p.energyTransmission,
            p.iorFactor,
            ...p.throughput,
            ...(p.radiance ?? []),
            ...(p.terminalPoint ?? []),
            ...p.events.flatMap((e) => [...e.optics.direction, e.optics.fresnel, e.hit.t]),
          ];
          if (!numbers.every(Number.isFinite) || !p.radiance || !p.terminalPoint)
            fail(s, 'invalidInput', 'non-finite transport result');
        }
      return states.map((s) => s.path);
    } finally {
      this.running = false;
    }
  }
}
