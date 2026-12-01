import { describe, expect, it, vi } from 'vitest';
import { ComputePipelineCache } from '../src/next/runtime/ComputePipelineCache';
import type { ComputePipelineRequest } from '../src/next/runtime/ComputePipelineCache';
import type { Result } from '../src/next/contracts/common';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.code);
  return result.value;
};
const code = <T>(result: Result<T>) => (result.ok ? 'success' : result.code);
const request: ComputePipelineRequest = {
  source: '@compute @workgroup_size(1) fn main() {}',
  entryPoint: 'main',
};
function fixture(now?: () => number) {
  const lost = deferred<GPUDeviceLostInfo>();
  const pipeline = {} as GPUComputePipeline;
  const device = {
    lost: lost.promise,
    createShaderModule: vi.fn(() => ({}) as GPUShaderModule),
    createComputePipelineAsync: vi.fn(async (_descriptor: GPUComputePipelineDescriptor) => pipeline),
  };
  return { lost, pipeline, device, cache: new ComputePipelineCache(device, now) };
}

describe('next compute pipeline cache', () => {
  it('deduplicates a concurrent compile and reuses the exact ready pipeline', async () => {
    const { cache, device, pipeline } = fixture(),
      pending = deferred<GPUComputePipeline>();
    device.createComputePipelineAsync.mockImplementationOnce(() => pending.promise);
    const first = cache.get(request),
      second = cache.get({ ...request, label: 'another diagnostic' });
    expect(first).toBe(second);
    await Promise.resolve();
    expect(device.createComputePipelineAsync).toHaveBeenCalledOnce();
    expect(cache.stats()).toMatchObject({ pending: 1, ready: 0, compilations: 1 });
    pending.resolve(pipeline);
    expect(take(await first)).toBe(pipeline);
    expect(take(await cache.get(request))).toBe(pipeline);
    expect(cache.stats()).toMatchObject({ requests: 3, cacheHits: 2, pending: 0, ready: 1, failures: 0 });
  });

  it('sorts override names and snapshots caller constants before asynchronous creation', async () => {
    const { cache, device } = fixture(),
      constants = { B: 2, A: 1 };
    const first = cache.get({ ...request, constants });
    constants.A = 999;
    const second = cache.get({ ...request, constants: { A: 1, B: 2 } });
    expect(first).toBe(second);
    take(await first);
    expect(device.createComputePipelineAsync.mock.calls[0][0].compute.constants).toEqual({ A: 1, B: 2 });
  });

  it('includes source, entry point, exact constants and explicit layout identity in the key', async () => {
    const { cache, device } = fixture(),
      a = {} as GPUPipelineLayout,
      b = {} as GPUPipelineLayout;
    for (const input of [
      request,
      { ...request, source: `${request.source}\n` },
      { ...request, entryPoint: 'other' },
      { ...request, constants: { A: 1 } },
      { ...request, constants: { A: 2 } },
      { ...request, layout: a },
      { ...request, layout: b },
    ])
      take(await cache.get(input));
    take(await cache.get({ ...request, layout: a }));
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(7);
  });

  it('distinguishes signed zero and treats absent overrides as empty overrides', async () => {
    const { cache, device } = fixture();
    const variants: (Readonly<Record<string, number>> | undefined)[] = [undefined, {}, { A: 0 }, { A: -0 }];
    for (const constants of variants) take(await cache.get({ ...request, constants }));
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(3);
    expect(Object.is(device.createComputePipelineAsync.mock.calls[2][0].compute.constants?.A, -0)).toBe(true);
  });

  it('refuses malformed requests before invoking any GPU creation', async () => {
    const { cache, device } = fixture();
    for (const input of [
      { ...request, source: '' },
      { ...request, entryPoint: '' },
      { ...request, constants: { A: NaN } },
      { ...request, constants: { A: Infinity } },
      { ...request, constants: { '': 1 } },
      { ...request, constants: [] },
      { ...request, layout: 'invalid' },
    ]) {
      expect(code(await cache.get(input as ComputePipelineRequest))).toBe('invalid-input');
    }
    expect(device.createShaderModule).not.toHaveBeenCalled();
    expect(device.createComputePipelineAsync).not.toHaveBeenCalled();
    expect(cache.stats()).toMatchObject({ compilations: 0, pending: 0, ready: 0 });
  });

  it('evicts rejected compilations so a transient failure can be retried', async () => {
    const { cache, device, pipeline } = fixture();
    device.createComputePipelineAsync.mockRejectedValueOnce(new Error('GPU validation'));
    const first = cache.get(request),
      shared = cache.get(request);
    expect(first).toBe(shared);
    expect(code(await first)).toBe('faulted');
    expect(take(await cache.get(request))).toBe(pipeline);
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(2);
    expect(cache.stats()).toMatchObject({ failures: 1, pending: 0, ready: 1 });
  });

  it('contains synchronous shader module errors and releases the cache key for retry', async () => {
    const { cache, device } = fixture();
    device.createShaderModule.mockImplementationOnce(() => {
      throw new Error('module refused');
    });
    expect(code(await cache.get(request))).toBe('faulted');
    expect(device.createComputePipelineAsync).not.toHaveBeenCalled();
    take(await cache.get(request));
    expect(cache.stats()).toMatchObject({ compilations: 2, failures: 1, pending: 0, ready: 1 });
  });

  it('preserves the diagnostic from a WebGPU error object that is not a JavaScript Error', async () => {
    const { cache, device } = fixture();
    device.createComputePipelineAsync.mockRejectedValueOnce({ message: 'override outside u32 range' });
    expect(await cache.get(request)).toEqual({
      ok: false,
      code: 'faulted',
      detail: 'override outside u32 range',
    });
  });

  it('finishes waiting callers immediately on disposal and discards a late GPU pipeline', async () => {
    const { cache, device, pipeline } = fixture(),
      pending = deferred<GPUComputePipeline>();
    device.createComputePipelineAsync.mockImplementationOnce(() => pending.promise);
    const compilation = cache.get(request);
    await Promise.resolve();
    cache.dispose();
    cache.dispose();
    expect(code(await compilation)).toBe('disposed');
    expect(code(await cache.get(request))).toBe('disposed');
    pending.resolve(pipeline);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(cache.stats()).toMatchObject({ state: 'disposed', pending: 0, ready: 0 });
    expect(device.createComputePipelineAsync).toHaveBeenCalledOnce();
  });

  it('does not start queued GPU creation after disposal in the same turn', async () => {
    const { cache, device } = fixture(),
      pending = cache.get(request);
    cache.dispose();
    expect(code(await pending)).toBe('disposed');
    expect(device.createShaderModule).not.toHaveBeenCalled();
    expect(cache.stats()).toMatchObject({ compilations: 0, pending: 0, ready: 0 });
  });

  it('device loss closes pending and ready requests without waiting for the driver to settle', async () => {
    const { cache, device, lost } = fixture();
    take(await cache.get(request));
    device.createComputePipelineAsync.mockImplementationOnce(() => new Promise(() => {}));
    const pending = cache.get({ ...request, constants: { A: 1 } });
    await Promise.resolve();
    lost.resolve({ reason: 'unknown', message: 'test loss' } as GPUDeviceLostInfo);
    expect(code(await pending)).toBe('device-lost');
    expect(code(await cache.get(request))).toBe('device-lost');
    cache.dispose();
    expect(cache.stats()).toMatchObject({ state: 'device-lost', ready: 0, pending: 1 });
  });

  it('counts CPU elapsed compilation time using an injected monotonic clock', async () => {
    let time = 10;
    const { cache, device, pipeline } = fixture(() => time),
      pending = deferred<GPUComputePipeline>();
    device.createComputePipelineAsync.mockImplementationOnce(() => pending.promise);
    const first = cache.get(request);
    await Promise.resolve();
    time = 35;
    pending.resolve(pipeline);
    take(await first);
    take(await cache.get(request));
    expect(cache.stats().totalCompileMilliseconds).toBe(25);
    expect(Object.isFrozen(cache.stats())).toBe(true);
  });

  it('warms bounded batches and yields before the next batch is created', async () => {
    const { cache, device } = fixture(),
      batchSizes: number[] = [];
    const inputs = [0, 1, 2, 3, 4].map((A) => ({ ...request, constants: { A } }));
    const output = take(
      await cache.warm(inputs, {
        batchSize: 2,
        yieldToHost: async () => {
          batchSizes.push(device.createComputePipelineAsync.mock.calls.length);
        },
      }),
    );
    expect(batchSizes).toEqual([2, 4]);
    expect(output).toHaveLength(5);
    expect(Object.isFrozen(output)).toBe(true);
  });

  it('stops warmup after a refused batch or closure during a host yield', async () => {
    const { cache, device } = fixture();
    expect(code(await cache.warm([request], { batchSize: 0 }))).toBe('invalid-input');
    device.createComputePipelineAsync.mockRejectedValueOnce(new Error('failed compile'));
    expect(code(await cache.warm([request, { ...request, constants: { A: 1 } }]))).toBe('faulted');
    expect(device.createComputePipelineAsync).toHaveBeenCalledOnce();
    expect(
      code(
        await cache.warm([request, { ...request, constants: { A: 2 } }], {
          yieldToHost: async () => {
            cache.dispose();
          },
        }),
      ),
    ).toBe('disposed');
    expect(device.createComputePipelineAsync).toHaveBeenCalledTimes(2);
  });
});
