import { expect, it } from 'vitest';
import { intervalEnvelope, readProfileIntervals, timestampIntervals } from '../scripts/baselineIntervals.mjs';

it('preserves a large timestamp epoch and counts overlapping passes once in the envelope', () => {
  const epoch = 10_000_000_000_000_000n;
  const edges = timestampIntervals(['shade', 'bloom'], new BigUint64Array([
    epoch, epoch + 10_000_000n, epoch + 5_000_000n, epoch + 15_000_000n,
  ]));
  expect(edges[0].beginNs).toBe(String(epoch));
  expect(intervalEnvelope(edges)).toEqual({ samples: 2, beginNs: String(epoch), endNs: String(epoch + 15_000_000n),
    spanMs: 15, unionMs: 15, sumMs: 20, overlapMs: 5 });
});

it('distinguishes gaps from overlaps even when packets arrive out of order', () => {
  const edges = timestampIntervals(['last', 'first'], new BigUint64Array([20_000_000n, 30_000_000n, 0n, 10_000_000n]));
  expect(intervalEnvelope(edges)).toMatchObject({ spanMs: 30, unionMs: 20, sumMs: 20, overlapMs: 0 });
});

it('refuses absent or reversed endpoints instead of manufacturing a duration', () => {
  expect(() => timestampIntervals(['shade'], new BigUint64Array([1n]))).toThrow('Incomplete');
  expect(() => timestampIntervals(['shade'], new BigUint64Array([2n, 1n]))).toThrow('Invalid');
  expect(intervalEnvelope([])).toBeNull();
});

it('copies timestamp values before unmap without changing the readback returned to the profiler', async () => {
  const data = new BigUint64Array([5n, 25n]);
  const buffer = { getMappedRange: () => data.buffer };
  const original = buffer.getMappedRange;
  const profile = { readBuffer: buffer, pendingNames: ['shade'], async read() {
    const range = buffer.getMappedRange();
    expect(range).toBe(data.buffer);
    data.fill(0n); // Emulate the lifetime ending when the product unmaps its buffer.
    return [{ name: 'shade', ms: 0.00002 }];
  } };
  expect(await readProfileIntervals(profile)).toEqual({ timings: [{ name: 'shade', ms: 0.00002 }],
    intervals: [{ name: 'shade', beginNs: '5', endNs: '25' }] });
  expect(buffer.getMappedRange).toBe(original);
});

it('restores the native method after a readback failure', async () => {
  const buffer = { getMappedRange: () => new ArrayBuffer(16) }, original = buffer.getMappedRange;
  await expect(readProfileIntervals({ readBuffer: buffer, pendingNames: ['shade'], async read() { throw new Error('map failed'); } })).rejects.toThrow('map failed');
  expect(buffer.getMappedRange).toBe(original);
});
