import type { Vec3 } from '../../contracts/common';

/** Internal APIC transport choices. Momentum transfer stays APIC/FLIP; only marker trajectories vary. */
export const APIC_TRANSPORT_MODELS = [
  'particle-euler',
  'grid-rk2',
  'compatible-rk2',
  'cell-rk2',
  'cell-exact',
] as const;
export type ApicTransportModel = (typeof APIC_TRANSPORT_MODELS)[number];
/** Flags keep the existing 112-byte uniform ABI and surface-force bit; no public liquid API changes. */
export function packApicOptions(
  surfaceForce: boolean,
  transport: ApicTransportModel = 'particle-euler',
): number {
  const code = APIC_TRANSPORT_MODELS.indexOf(transport);
  if (code < 0) throw new RangeError('Unknown APIC transport model');
  return Number(surfaceForce) | (code << 1);
}
/** Fake/CPU field seam: face node n has transverse coordinates n+0.5 and normal coordinate n. */
export type MacFaceField = (node: Vec3, component: number) => number;
export type GridTransportModel = Exclude<ApicTransportModel, 'particle-euler'>;

function quadratic(x: number) {
  const cell = Math.floor(x + 0.5),
    f = x - cell;
  return { base: cell - 1, weights: [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2] };
}
function linear(x: number) {
  const base = Math.floor(x - 0.5),
    f = x - 0.5 - base;
  return { base, weights: [1 - f, f] };
}
/** CPU reference, not a second runtime solver. Missing faces must be supplied explicitly by the caller, without renormalisation. */
export function sampleMacVelocity(point: Vec3, field: MacFaceField, model: GridTransportModel): Vec3 {
  const out = [0, 0, 0];
  for (let component = 0; component < 3; component++) {
    if (model === 'cell-rk2' || model === 'cell-exact') {
      const cell = point.map(Math.floor),
        fraction = point[component] - cell[component];
      const right = [...cell];
      right[component]++;
      out[component] =
        (1 - fraction) * field(cell as unknown as Vec3, component) +
        fraction * field(right as unknown as Vec3, component);
      continue;
    }
    const axes = point.map((x, axis) => {
      const transverseLinear = model === 'compatible-rk2' && axis !== component;
      return transverseLinear ? linear(x) : quadratic(x + (axis === component ? 0 : -0.5));
    });
    for (let z = 0; z < axes[2].weights.length; z++)
      for (let y = 0; y < axes[1].weights.length; y++)
        for (let x = 0; x < axes[0].weights.length; x++) {
          const weight = axes[0].weights[x] * axes[1].weights[y] * axes[2].weights[z];
          out[component] += weight * field([axes[0].base + x, axes[1].base + y, axes[2].base + z], component);
        }
  }
  return out as unknown as Vec3;
}

/** Explicit midpoint with a stationary projected field, in cell coordinates and seconds. */
export function advanceMarker(point: Vec3, dt: number, velocity: (point: Vec3) => Vec3): Vec3 {
  if (!(dt > 0) || !Number.isFinite(dt) || !point.every(Number.isFinite))
    throw new RangeError('Invalid marker step');
  const first = velocity(point),
    midpoint = point.map((x, a) => x + 0.5 * dt * first[a]) as unknown as Vec3;
  const second = velocity(midpoint);
  if (![...first, ...second].every(Number.isFinite)) throw new RangeError('Non-finite marker velocity');
  return point.map((x, a) => x + dt * second[a]) as unknown as Vec3;
}

/** Reference seam for exact trajectories through the piecewise affine MAC cell field. */
export function advanceMacCell(point: Vec3, dt: number, field: MacFaceField): Vec3 {
  if (!(dt > 0) || !Number.isFinite(dt) || !point.every(Number.isFinite))
    throw new RangeError('Invalid marker step');
  const p = [...point],
    cell = point.map(Math.floor);
  let remaining = dt;
  for (let segment = 0; segment < 32 && remaining > 0; segment++) {
    const low = [0, 1, 2].map((a) => field(cell as unknown as Vec3, a));
    const slope = low.map((v, a) => {
      const right = [...cell];
      right[a]++;
      return field(right as unknown as Vec3, a) - v;
    });
    const velocity = low.map((v, a) => v + slope[a] * (p[a] - cell[a]));
    if (![...slope, ...velocity].every(Number.isFinite)) throw new RangeError('Non-finite marker velocity');
    let time = remaining,
      crossed = -1;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(velocity[a]) < 1e-14) continue;
      const target = cell[a] + Number(velocity[a] > 0),
        distance = target - p[a];
      const ratio = (slope[a] * distance) / velocity[a];
      if (ratio <= -1) continue; // approaches a zero of the velocity before reaching this face
      const exit = Math.abs(slope[a]) < 1e-10 ? distance / velocity[a] : Math.log1p(ratio) / slope[a];
      if (exit >= -1e-12 && exit < time) {
        time = Math.max(0, exit);
        crossed = a;
      }
    }
    for (let a = 0; a < 3; a++)
      p[a] += velocity[a] * (Math.abs(slope[a]) < 1e-10 ? time : Math.expm1(slope[a] * time) / slope[a]);
    remaining -= time;
    if (crossed < 0) return p as unknown as Vec3;
    const direction = velocity[crossed] > 0 ? 1 : -1;
    p[crossed] = cell[crossed] + Number(direction > 0);
    cell[crossed] += direction;
  }
  if (remaining > 0) throw new RangeError('Marker crossed more than 32 cells in one substep');
  return p as unknown as Vec3;
}
