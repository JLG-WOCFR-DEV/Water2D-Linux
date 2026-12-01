import { describe, expect, it, vi } from 'vitest';
import { GpuSubmissionOwner } from '../src/next/runtime/GpuSubmissionOwner';
import type { Result } from '../src/next/contracts/common';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw Error(result.detail);
  return result.value;
};

function fixture() {
  const loss = deferred<GPUDeviceLostInfo>();
  const fences: ReturnType<typeof deferred<void>>[] = [];
  const queue = {
    submit: vi.fn(),
    onSubmittedWorkDone: vi.fn(() => {
      const fence = deferred<void>();
      fences.push(fence);
      return fence.promise;
    }),
  };
  const device = { queue, lost: loss.promise } as unknown as GPUDevice;
  const owner = take(GpuSubmissionOwner.create(device, 3));
  const encoder = () => ({ finish: vi.fn(() => ({})) }) as unknown as GPUCommandEncoder;
  return {
    owner,
    device,
    queue,
    fences,
    encoder,
    lose: () => loss.resolve({ reason: 'destroyed', message: 'test loss' } as GPUDeviceLostInfo),
  };
}

describe('GPU submission ticket provenance', () => {
  it('issues one ticket only after submitting the exact encoder and waits for its fence', async () => {
    const f = fixture(),
      encoder = f.encoder();
    const ticket = take(f.owner.submit(encoder));
    expect(f.queue.submit).toHaveBeenCalledOnce();
    expect(encoder.finish).toHaveBeenCalledOnce();
    expect(f.owner.recognizes(encoder, ticket)).toBe(true);
    expect(f.owner.recognizes(f.encoder(), ticket)).toBe(false);
    expect(f.owner.recognizes(encoder, { ...ticket })).toBe(false);
    expect(f.owner.submit(encoder)).toMatchObject({ ok: false, code: 'stale' });
    let settled = false;
    void ticket.completed.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    f.fences[0].resolve();
    expect(await ticket.completed).toMatchObject({ ok: true });
  });

  it('does not turn a rejected fence into a false success before device loss', async () => {
    const f = fixture(),
      ticket = take(f.owner.submit(f.encoder()));
    let settled = false;
    void ticket.completed.then(() => {
      settled = true;
    });
    f.fences[0].reject(Error('fence failed'));
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    f.lose();
    expect(await ticket.completed).toMatchObject({ ok: false, code: 'device-lost' });
  });

  it('returns no ticket when queue submission fails and refuses new work after disposal', () => {
    const f = fixture(),
      encoder = f.encoder();
    f.queue.submit.mockImplementationOnce(() => {
      throw Error('submit failed');
    });
    expect(f.owner.submit(encoder)).toMatchObject({ ok: false, code: 'faulted' });
    expect(f.owner.submit(encoder)).toMatchObject({ ok: false, code: 'stale' });
    f.owner.dispose();
    expect(f.owner.submit(f.encoder())).toMatchObject({ ok: false, code: 'disposed' });
  });
});
