/** Bounded f64 circle/square geometry for RF-24 cut-cell experiments. */
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function simpson(a, b, fa, fm, fb) {
  return (b - a) * (fa + 4 * fm + fb) / 6;
}
function integrate(f, a, b, tolerance = 1e-12) {
  if (b <= a) return 0;
  const fa = f(a), fb = f(b), mid = (a + b) / 2, fm = f(mid);
  const recurse = (left, right, fLeft, fMid, fRight, whole, remaining, depth) => {
    const middle = (left + right) / 2;
    const quarter = (left + middle) / 2, threeQuarter = (middle + right) / 2;
    const fQuarter = f(quarter), fThreeQuarter = f(threeQuarter);
    const first = simpson(left, middle, fLeft, fQuarter, fMid);
    const second = simpson(middle, right, fMid, fThreeQuarter, fRight);
    const correction = first + second - whole;
    if (depth === 0 || Math.abs(correction) <= 15 * remaining) {
      return first + second + correction / 15;
    }
    return recurse(left, middle, fLeft, fQuarter, fMid, first, remaining / 2, depth - 1)
      + recurse(middle, right, fMid, fThreeQuarter, fRight, second, remaining / 2, depth - 1);
  };
  return recurse(a, b, fa, fm, fb, simpson(a, b, fa, fm, fb), tolerance, 22);
}

function openLength(coordinate, start, end, centerCoordinate, centerAlong, radius) {
  const delta = coordinate - centerCoordinate;
  if (Math.abs(delta) >= radius) return end - start;
  const halfChord = Math.sqrt(Math.max(0, radius * radius - delta * delta));
  const blocked = Math.max(0, Math.min(end, centerAlong + halfChord)
    - Math.max(start, centerAlong - halfChord));
  return clamp(end - start - blocked, 0, end - start);
}

export function circleCellGeometry(x0, y0, x1, y1, cx, cy, radius) {
  if (![x0, y0, x1, y1, cx, cy, radius].every(Number.isFinite)
    || !(x1 > x0) || !(y1 > y0) || !(radius > 0)) {
    throw new RangeError('Invalid circle cell geometry');
  }
  const cellArea = (x1 - x0) * (y1 - y0);
  const closestX = clamp(cx, x0, x1), closestY = clamp(cy, y0, y1);
  const minimumRadius = Math.hypot(closestX - cx, closestY - cy);
  const maximumRadius = Math.max(
    Math.hypot(x0 - cx, y0 - cy), Math.hypot(x1 - cx, y0 - cy),
    Math.hypot(x0 - cx, y1 - cy), Math.hypot(x1 - cx, y1 - cy));
  let blockedArea = 0;
  let blockedYMoment = 0;
  if (maximumRadius <= radius) {
    blockedArea = cellArea;
    blockedYMoment = cellArea * (y0 + y1) / 2;
  }
  else if (minimumRadius < radius) {
    const left = Math.max(x0, cx - radius), right = Math.min(x1, cx + radius);
    const section = x => {
      const halfChord = Math.sqrt(Math.max(0, radius * radius - (x - cx) ** 2));
      const lower = Math.max(y0, cy - halfChord), upper = Math.min(y1, cy + halfChord);
      return upper > lower ? [lower, upper] : null;
    };
    blockedArea = integrate(x => {
      const interval = section(x);
      return interval ? interval[1] - interval[0] : 0;
    }, left, right, Math.max(1e-15, cellArea * 1e-10));
    blockedYMoment = integrate(x => {
      const interval = section(x);
      return interval ? (interval[1] ** 2 - interval[0] ** 2) / 2 : 0;
    }, left, right, Math.max(1e-15, cellArea * Math.max(Math.abs(y0), Math.abs(y1), 1) * 1e-10));
  }
  blockedArea = clamp(blockedArea, 0, cellArea);
  const fluidArea = cellArea - blockedArea;
  const fluidCentroidY = fluidArea > 1e-14
    ? (cellArea * (y0 + y1) / 2 - blockedYMoment) / fluidArea : null;
  const leftOpen = openLength(x0, y0, y1, cx, cy, radius);
  const rightOpen = openLength(x1, y0, y1, cx, cy, radius);
  const bottomOpen = openLength(y0, x0, x1, cy, cx, radius);
  const topOpen = openLength(y1, x0, x1, cy, cx, radius);
  return { blockedArea, fluidArea, fluidCentroidY,
    leftOpen, rightOpen, bottomOpen, topOpen,
    bodyNormalIntegralX: leftOpen - rightOpen,
    bodyNormalIntegralY: bottomOpen - topOpen };
}
