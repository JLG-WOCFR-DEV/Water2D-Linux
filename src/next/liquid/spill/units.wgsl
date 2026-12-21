// Literal WGSL u32/i32 port of src/next/liquid/spill/units.ts (Lot 1 / A1).
// Every intermediate operation stays strictly within 32-bit unsigned/signed integers.
// Verified bit-for-bit against BigInt on the real GPU by scripts/wgsl-contract-check.mjs.

const SPILL_UNITS_PER_PARTICLE: u32 = 1024u;
const SPILL_CELL_MAX_UNITS: u32 = 1048576u; // 2^20

// floor(a * b / d) and (a * b) % d using 16-bit half-word product and 32-step binary long division.
// Preconditions: 1u <= d <= 0x80000000u (2^31) and b <= d.
fn mulDiv(a: u32, b: u32, d: u32) -> vec2u {
  let al = a & 0xffffu;
  let ah = a >> 16u;
  let bl = b & 0xffffu;
  let bh = b >> 16u;
  let p0 = al * bl;
  let p1 = al * bh;
  let p2 = ah * bl;
  let mid = (p0 >> 16u) + (p1 & 0xffffu) + (p2 & 0xffffu);
  let lo = (p0 & 0xffffu) | (mid << 16u);
  var remainder = ah * bh + (p1 >> 16u) + (p2 >> 16u) + (mid >> 16u);
  var quotient = 0u;
  for (var bit = 31; bit >= 0; bit--) {
    remainder = (remainder << 1u) | ((lo >> u32(bit)) & 1u);
    quotient = quotient << 1u;
    if (remainder >= d) {
      remainder -= d;
      quotient += 1u;
    }
  }
  return vec2u(quotient, remainder);
}

// Splits `units` over 4 non-negative integer weights: whole parts first, then +1 to largest remainders
// (ties broken to lowest index). Sum of output equals `units`; zero weight gets 0; all-zero weights return 0.
fn distribute4(units: u32, weights: vec4u) -> vec4u {
  let total = weights.x + weights.y + weights.z + weights.w;
  if (total == 0u) { return vec4u(0u); }
  var q = vec4u(0u);
  var r = vec4u(0u);
  for (var i = 0u; i < 4u; i++) {
    let qr = mulDiv(units, weights[i], total);
    q[i] = qr.x;
    r[i] = qr.y;
  }
  var left = units - (q.x + q.y + q.z + q.w);
  var taken = 0u;
  for (var step = 0u; step < 4u; step++) {
    if (left == 0u) { break; }
    var best = 4u;
    var bestR = 0u;
    for (var i = 0u; i < 4u; i++) {
      if ((taken & (1u << i)) == 0u && r[i] > 0u && (best == 4u || r[i] > bestR)) {
        best = i;
        bestR = r[i];
      }
    }
    if (best < 4u) {
      taken |= 1u << best;
      q[best] += 1u;
      left -= 1u;
    }
  }
  return q;
}

// Splits a signed momentum along 4 consecutive volumes summing to `total`:
// cumulative differences guarantee exact signed conservation and 0 momentum for empty volumes.
fn splitMomentum4(momentum: i32, volumes: vec4u, total: u32) -> vec4i {
  let neg = momentum < 0;
  let size = select(u32(momentum), u32(-momentum), neg);
  var reached = 0u;
  var given = 0u;
  var out = vec4i(0);
  for (var i = 0u; i < 4u; i++) {
    reached += volumes[i];
    let upTo = select(0u, mulDiv(size, reached, total).x, total > 0u);
    let part = upTo - given;
    given = upTo;
    if (part != 0u) {
      out[i] = select(i32(part), -i32(part), neg);
    }
  }
  return out;
}
