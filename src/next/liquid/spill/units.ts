import { refusal, success, type Result } from '../../contracts/common';

// Lot 1 (docs/refonte-2026-10/roadmap-opus-eau-surfaces-2026-12.md): the water that leaves the solver for a surface is
// counted in whole units, so that no split, merge or replay can create or lose any. Every operation here stays within
// 32-bit unsigned integers, as it will on the GPU; tests/nextSpillLedger.test.ts checks them against bigint.

/** One APIC particle (dx³/8) is this many units, at a fixed resolution: another cell size needs another start. */
export const UNITS_PER_PARTICLE = 1024;
/** Most units one surface cell holds (47.8 mL at 7.2 mm). With the speed limit, it bounds the momentum below 2^30. */
export const CELL_MAX_UNITS = 2 ** 20;
/** Momentum is stored in units × 1/256 m/s, each component of the speed within ±4 m/s. */
export const MOMENTUM_PER_MPS = 256;
export const SPEED_LIMIT_MPS = 4;
export const MOMENTUM_PER_UNIT_LIMIT = MOMENTUM_PER_MPS * SPEED_LIMIT_MPS;
export const U32_MAX = 0xffffffff;

export const unitLitres = (dxMetres: number): number => ((dxMetres ** 3 / 8) * 1000) / UNITS_PER_PARTICLE;
/** Rounded once, where the volume enters the count. */
export const unitsOf = (litres: number, dxMetres: number): number =>
  Math.round(litres / unitLitres(dxMetres));

/** All the water a scene can ever hold must fit one u32 counter. Checked at load, before anything is allocated. */
export function checkSourceUnits(particleCapacity: number): Result<number> {
  const units = particleCapacity * UNITS_PER_PARTICLE;
  return Number.isSafeInteger(particleCapacity) && particleCapacity > 0 && units <= U32_MAX
    ? success(units)
    : refusal('overflow', `${particleCapacity} particles exceed a 32-bit count of spill units`);
}

/**
 * floor(a × b / d) and its remainder, on a 64-bit product built from 16-bit halves and divided bit by bit: only u32
 * operations, so the WGSL port is literal. Needs d ≤ 2^31 (the running remainder doubles) and b ≤ d (so the quotient fits).
 */
export function mulDiv(a: number, b: number, d: number): readonly [quotient: number, remainder: number] {
  if (!(d > 0 && d <= 2 ** 31 && b <= d)) throw new RangeError(`mulDiv(${a}, ${b}, ${d})`);
  const al = a & 0xffff,
    ah = a >>> 16,
    bl = b & 0xffff,
    bh = b >>> 16;
  const p0 = al * bl,
    p1 = al * bh,
    p2 = ah * bl;
  const mid = (p0 >>> 16) + (p1 & 0xffff) + (p2 & 0xffff);
  const lo = ((p0 & 0xffff) | (mid << 16)) >>> 0;
  let remainder = ah * bh + (p1 >>> 16) + (p2 >>> 16) + (mid >>> 16), // the product's high word, at most d
    quotient = 0;
  if (remainder >= d) throw new RangeError(`mulDiv(${a}, ${b}, ${d}) overflows`);
  for (let bit = 31; bit >= 0; bit--) {
    remainder = remainder * 2 + ((lo >>> bit) & 1);
    quotient *= 2;
    if (remainder >= d) {
      remainder -= d;
      quotient++;
    }
  }
  return [quotient, remainder];
}

/**
 * Splits `units` over integer `weights`: the whole parts first, then one unit each to the largest remainders, ties to
 * the lowest index. The parts always add up to `units`; a zero weight gets nothing; null when every weight is zero.
 */
export function distribute(units: number, weights: readonly number[]): number[] | null {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total === 0) return null;
  const parts = weights.map((w) => mulDiv(units, w, total));
  const out = parts.map(([whole]) => whole);
  let left = units - out.reduce((sum, v) => sum + v, 0);
  const taken = weights.map(() => false);
  for (; left > 0; left--) {
    let best = -1;
    for (let i = 0; i < parts.length; i++)
      if (!taken[i] && parts[i][1] > 0 && (best < 0 || parts[i][1] > parts[best][1])) best = i;
    taken[best] = true;
    out[best]++;
  }
  return out;
}

/**
 * Splits a signed momentum along consecutive volumes that add up to `total` (the last one may be what stays): each gets
 * the difference of two cumulative divisions, so the parts add up exactly and an empty volume carries nothing.
 */
export function splitMomentum(momentum: number, volumes: readonly number[], total: number): number[] {
  const size = Math.abs(momentum),
    sign = momentum < 0 ? -1 : 1;
  let reached = 0,
    given = 0;
  return volumes.map((volume) => {
    reached += volume;
    const upTo = total > 0 ? mulDiv(size, reached, total)[0] : 0;
    const part = upTo - given;
    given = upTo;
    return part === 0 ? 0 : sign * part;
  });
}
