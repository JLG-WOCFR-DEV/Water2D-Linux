import { describe, expect, it, vi } from 'vitest';
import { refusal, success, type Result } from '../src/next/contracts/common';
import { FrameGraph } from '../src/next/runtime/FrameGraph';
import { FrameGraphExecutor } from '../src/next/runtime/FrameGraphExecutor';
import { ResourcePool } from '../src/next/runtime/ResourcePool';
import { GpuSubmissionOwner } from '../src/next/runtime/GpuSubmissionOwner';
import {
  DetachedGpuPublication,
  type DetachedGpuTransaction,
} from '../src/next/scene-v2/detachedGpuPublication';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw Error(result.detail);
  return result.value;
};
const code = <T>(result: Result<T>) => (result.ok ? 'success' : result.code);

function fixture() {
  const lost = deferred<GPUDeviceLostInfo>();
  const fences: ReturnType<typeof deferred<void>>[] = [];
  const textures: { destroy: ReturnType<typeof vi.fn>; tag: number }[] = [];
  const listeners = new Set<() => void>();
  let terminal = false;
  const device = {
    lost: lost.promise,
    createTexture: vi.fn(() => {
      const texture = { tag: textures.length, destroy: vi.fn() };
      textures.push(texture);
      return texture as unknown as GPUTexture;
    }),
    createBuffer: vi.fn(),
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn(async () => null),
    createCommandEncoder: vi.fn(() => ({ finish: vi.fn(() => ({})) })),
    queue: {
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn(() => {
        const fence = deferred<void>();
        fences.push(fence);
        return fence.promise;
      }),
    },
  } as unknown as GPUDevice;
  const context = {
    deviceGeneration: 1,
    readDevice: (generation = 1) =>
      terminal
        ? refusal('device-lost', 'lost')
        : generation !== 1
          ? refusal('stale', 'generation')
          : success(device),
    onTerminal: (
      listener: (status: { state: 'device-lost'; deviceGeneration: number; loss: null }) => void,
    ) => {
      const notify = () => listener({ state: 'device-lost', deviceGeneration: 1, loss: null });
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
  const pool = new ResourcePool(device, { residentBytes: 512, peakBytes: 512 });
  const submissions = take(GpuSubmissionOwner.create(device, 1));
  const executor = new FrameGraphExecutor(context, pool, submissions);
  const lose = () => {
    terminal = true;
    for (const listener of listeners) listener();
    lost.resolve({ reason: 'unknown', message: 'lost' } as GPUDeviceLostInfo);
  };
  return { device, context, pool, submissions, executor, fences, textures, lose };
}

function plan(throwOnEncode = false) {
  const descriptor: GPUTextureDescriptor = { size: [4, 4, 1], format: 'r32float', usage: 13 };
  return take(
    new FrameGraph<ReadonlyMap<string, GPUTexture>>({
      resources: ['a', 'b', 'out'].map((id) => ({ id, kind: 'transient-texture' as const, descriptor })),
      passes: [
        {
          id: 'first',
          profileLabel: 'first',
          reads: [],
          writes: ['a'],
          encode: () => {
            if (throwOnEncode) throw Error('encoded failure');
          },
        },
        { id: 'second', profileLabel: 'second', reads: ['a'], writes: ['b'], encode: () => {} },
        { id: 'third', profileLabel: 'third', reads: ['b'], writes: ['out'], encode: () => {} },
      ],
    }).compile(['out']),
  );
}

describe('fenced frame graph execution', () => {
  it('refuses a ticket issuer from another device generation before allocation', async () => {
    const f = fixture();
    const wrong = take(GpuSubmissionOwner.create(f.device, 2));
    const executor = new FrameGraphExecutor(f.context, f.pool, wrong);
    expect(
      await executor.submit(plan(), { makeContext: (_device, _encoder, textures) => textures }),
    ).toMatchObject({ ok: false, code: 'stale' });
    expect(f.device.createTexture).not.toHaveBeenCalled();
    expect(f.device.queue.submit).not.toHaveBeenCalled();
  });

  it('keeps both physical alias owners through the fence and returns only the pinned output', async () => {
    const f = fixture(),
      compiled = plan();
    expect(compiled.textureSlots).toHaveLength(2);
    const submission = take(
      await f.executor.submit(compiled, { makeContext: (_device, _encoder, textures) => textures }),
    );
    const encoder = vi.mocked(f.device.createCommandEncoder).mock.results[0].value;
    expect(f.submissions.recognizes(encoder, submission.ticket)).toBe(true);
    expect(submission.ticket.deviceGeneration).toBe(1);
    expect(f.pool.stats()).toMatchObject({ activeLeases: 2, residentBytes: 128 });
    expect(f.device.queue.submit).toHaveBeenCalledOnce();
    f.fences[0].resolve();
    const outputs = take(await submission.completed);
    expect([...outputs.keys()]).toEqual(['out']);
    expect(f.pool.stats()).toMatchObject({ activeLeases: 1, residentBytes: 128, idleTextures: 1 });
    const output = take(outputs.get('out')!.read());
    outputs.get('out')!.release();
    expect(f.pool.stats()).toMatchObject({ activeLeases: 0, idleTextures: 2 });
    const recompiled = plan();
    expect(recompiled).not.toBe(compiled);
    const again = take(
      await f.executor.submit(recompiled, { makeContext: (_device, _encoder, textures) => textures }),
    );
    expect(f.device.createTexture).toHaveBeenCalledTimes(2);
    f.fences[1].resolve();
    const reused = take(await again.completed).get('out')!;
    expect(take(reused.read())).toBe(output);
    reused.release();
    f.pool.trimTransient();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, activeLeases: 0 });
  });

  it('prepares an encoded publication before the shared queue submit', async () => {
    const f = fixture(),
      compiled = plan();
    const events: string[] = [];
    vi.mocked(f.device.queue.submit).mockImplementation(() => {
      events.push('submit');
    });
    const submission = take(
      await f.executor.submit(
        {
          ...compiled,
          encode: (context: ReadonlyMap<string, GPUTexture>) => {
            events.push('encode');
            return compiled.encode(context);
          },
        },
        {
          makeContext: (_device, _encoder, textures) => textures,
          encodeTail: () => {
            events.push('tail');
          },
          publication: {
            prepare: () => {
              events.push('prepare');
              return success(undefined);
            },
            abort: () => {
              events.push('abort');
            },
          },
        },
      ),
    );
    expect(events).toEqual(['encode', 'tail', 'prepare', 'submit']);
    f.fences[0].resolve();
    take(await submission.completed)
      .get('out')!
      .release();
  });

  it('hands the exact graph ticket to a detached GPU publication after the shared fence', async () => {
    const f = fixture(),
      compiled = plan();
    const source = { tag: 'source' } as unknown as GPUBuffer;
    const candidate = { tag: 'candidate' } as unknown as GPUBuffer;
    const owner = new DetachedGpuPublication(
      { ownerId: 'shared-frame', deviceGeneration: 1, epoch: 0, revision: 0, allocationGeneration: 0 },
      { buffer: source, value: { tick: 0 } },
      f.submissions,
    );
    let tx: DetachedGpuTransaction<{ tick: number }> | null = null;
    const submitted = take(
      await f.executor.submit(compiled, {
        makeContext: (_device, encoder, textures) => {
          tx = take(owner.begin(encoder, candidate));
          return textures;
        },
        publication: {
          prepare: () => tx!.prepareExternalSubmission(),
          abort: (detail) => {
            if (tx && !tx.cancel().ok) tx.failExternalSubmission(detail);
          },
        },
      }),
    );
    expect(f.device.queue.submit).toHaveBeenCalledOnce();
    const pending = tx!.settle(submitted.ticket, () => success({ tick: 1 }));
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'busy' });
    f.fences[0].resolve();
    take(await submitted.completed)
      .get('out')!
      .release();
    expect(take(await pending).revision).toBe(1);
    const lease = take(owner.acquire());
    expect(take(lease.read())).toEqual({ buffer: candidate, value: { tick: 1 } });
    lease.release();
    owner.dispose();
  });

  it('aborts publication on encode, preparation and queue failures without a false ticket', async () => {
    const f = fixture(),
      aborted: string[] = [];
    const publication = {
      prepare: vi.fn((): Result<void> => success(undefined)),
      abort: vi.fn((reason: string) => {
        aborted.push(reason);
      }),
    };
    expect(
      await f.executor.submit(plan(true), {
        makeContext: (_device, _encoder, textures) => textures,
        publication,
      }),
    ).toMatchObject({ ok: false, code: 'faulted' });
    expect(publication.prepare).not.toHaveBeenCalled();
    expect(aborted).toHaveLength(1);
    publication.prepare.mockImplementationOnce(() => refusal('busy', 'candidate lease retained'));
    expect(
      await f.executor.submit(plan(), {
        makeContext: (_device, _encoder, textures) => textures,
        publication,
      }),
    ).toMatchObject({ ok: false, code: 'busy' });
    expect(f.device.queue.submit).not.toHaveBeenCalled();
    expect(aborted).toHaveLength(2);
    vi.mocked(f.device.queue.submit).mockImplementationOnce(() => {
      throw Error('queue rejected');
    });
    expect(
      await f.executor.submit(plan(), {
        makeContext: (_device, _encoder, textures) => textures,
        publication,
      }),
    ).toMatchObject({ ok: false, code: 'faulted' });
    expect(aborted).toHaveLength(3);
    expect(f.pool.stats().activeLeases).toBe(0);
  });

  it('rejects a publication hook that does not return a synchronous Result', async () => {
    const f = fixture(),
      abort = vi.fn();
    expect(
      await f.executor.submit(plan(), {
        makeContext: (_device, _encoder, textures) => textures,
        publication: { prepare: () => undefined as unknown as Result<void>, abort },
      }),
    ).toMatchObject({ ok: false, code: 'faulted' });
    expect(abort).toHaveBeenCalledOnce();
    expect(f.device.queue.submit).not.toHaveBeenCalled();
    expect(f.pool.stats().activeLeases).toBe(0);
  });

  it('does not reuse a pinned output while a second frame is in flight', async () => {
    const f = fixture(),
      compiled = plan();
    const first = take(
      await f.executor.submit(compiled, { makeContext: (_device, _encoder, textures) => textures }),
    );
    f.fences[0].resolve();
    const old = take(await first.completed).get('out')!;
    const second = take(
      await f.executor.submit(compiled, { makeContext: (_device, _encoder, textures) => textures }),
    );
    expect(f.device.createTexture).toHaveBeenCalledTimes(3);
    f.fences[1].resolve();
    const newer = take(await second.completed).get('out')!;
    expect(take(newer.read())).not.toBe(take(old.read()));
    newer.release();
    old.release();
    f.pool.trimTransient();
    expect(f.pool.stats().residentBytes).toBe(0);
  });

  it('rejects an encoder failure before submission and abort after submission without publishing', async () => {
    const f = fixture();
    expect(
      code(await f.executor.submit(plan(true), { makeContext: (_device, _encoder, textures) => textures })),
    ).toBe('faulted');
    expect(f.device.queue.submit).not.toHaveBeenCalled();
    expect(f.pool.stats().activeLeases).toBe(0);
    const abort = new AbortController();
    const submitted = take(
      await f.executor.submit(plan(), {
        signal: abort.signal,
        makeContext: (_device, _encoder, textures) => textures,
      }),
    );
    abort.abort();
    expect(f.pool.stats().activeLeases).toBe(2);
    f.fences[0].resolve();
    expect(code(await submitted.completed)).toBe('aborted');
    expect(f.pool.stats().activeLeases).toBe(0);
    f.pool.trimTransient();
  });

  it('revokes the pending publication on device loss even if the queue fence never resolves', async () => {
    const f = fixture();
    const submitted = take(
      await f.executor.submit(plan(), {
        makeContext: (_device, _encoder, textures) => textures,
      }),
    );
    f.lose();
    expect(code(await submitted.completed)).toBe('device-lost');
    expect(f.pool.stats()).toMatchObject({ state: 'device-lost', residentBytes: 0, activeLeases: 0 });
    expect(f.textures.every((texture) => texture.destroy.mock.calls.length === 1)).toBe(true);
  });

  it('retains submitted owners after a rejected fence until device teardown', async () => {
    const f = fixture();
    vi.mocked(f.device.queue.onSubmittedWorkDone).mockRejectedValueOnce(Error('fence unavailable'));
    const submitted = take(
      await f.executor.submit(plan(), {
        makeContext: (_device, _encoder, textures) => textures,
      }),
    );
    let settled = false;
    void submitted.completed.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(f.pool.stats().activeLeases).toBe(2);
    f.lose();
    expect(code(await submitted.completed)).toBe('device-lost');
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, activeLeases: 0 });
  });

  it('does not publish outputs when the pool is disposed before the fence', async () => {
    const f = fixture();
    const submitted = take(
      await f.executor.submit(plan(), {
        makeContext: (_device, _encoder, textures) => textures,
      }),
    );
    f.pool.dispose();
    f.fences[0].resolve();
    expect(code(await submitted.completed)).toBe('stale');
    expect(f.pool.stats()).toMatchObject({ state: 'disposed', residentBytes: 0, activeLeases: 0 });
  });
});
