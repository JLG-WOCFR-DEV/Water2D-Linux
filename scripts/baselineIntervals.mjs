/** Preserve absolute query values as decimal strings, including epochs above 2^53. */
export function timestampIntervals(names, timestamps) {
  if (!names.length || timestamps.length !== names.length * 2) throw new Error('Incomplete timestamp packet');
  return names.map((name, index) => {
    const begin = timestamps[index * 2], end = timestamps[index * 2 + 1];
    if (typeof begin !== 'bigint' || typeof end !== 'bigint' || begin < 0n || end < begin) throw new Error('Invalid timestamp interval');
    return { name, beginNs: String(begin), endNs: String(end) };
  });
}

/** Union and envelope describe elapsed intervals; neither is exclusive shader cost. */
export function intervalEnvelope(intervals) {
  if (!intervals.length) return null;
  const sorted = intervals.map(interval => {
    const begin = BigInt(interval.beginNs), end = BigInt(interval.endNs);
    if (begin < 0n || end < begin) throw new Error('Invalid interval');
    return { begin, end };
  }).sort((a, b) => a.begin < b.begin ? -1 : a.begin > b.begin ? 1 : 0);
  let lower = sorted[0].begin, upper = sorted[0].end, union = 0n, sum = 0n;
  for (const interval of sorted) {
    sum += interval.end - interval.begin;
    if (interval.begin > upper) { union += upper - lower; lower = interval.begin; upper = interval.end; }
    else if (interval.end > upper) upper = interval.end;
  }
  union += upper - lower;
  const milliseconds = value => Number(value) / 1_000_000;
  return { samples: sorted.length, beginNs: String(sorted[0].begin), endNs: String(upper),
    spanMs: milliseconds(upper - sorted[0].begin), unionMs: milliseconds(union),
    sumMs: milliseconds(sum), overlapMs: milliseconds(sum - union) };
}

/** Observe the profiler's own readback copy, before unmap; no second GPU map or submission. */
export async function readProfileIntervals(profile) {
  const buffer = profile.readBuffer;
  if (!buffer) return { timings: await profile.read(), intervals: null };
  const names = [...profile.pendingNames];
  const ownedMethod = Object.hasOwn(buffer, 'getMappedRange');
  const original = buffer.getMappedRange;
  let timestamps;
  buffer.getMappedRange = function(...args) {
    const range = original.apply(this, args);
    timestamps = new BigUint64Array(range.slice(0));
    return range;
  };
  try {
    const timings = await profile.read();
    return { timings, intervals: timings?.length && timestamps ? timestampIntervals(names, timestamps) : null };
  } finally {
    if (ownedMethod) buffer.getMappedRange = original;
    else delete buffer.getMappedRange;
  }
}
