import { describe, expect, it, vi } from 'vitest';
import { ResourcePool, type PoolLease } from '../src/next/runtime/ResourcePool';
import type { Result } from '../src/next/contracts/common';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.code);
  return result.value;
};
const code = <T>(result: Result<T>) => (result.ok ? 'success' : result.code);
const buffer = (size: number) => ({
  kind: 'buffer' as const,
  descriptor: { size, usage: 1 } as GPUBufferDescriptor,
});
const texture = (width: number, key = 'surface') => ({
  kind: 'texture' as const,
  transientKey: key,
  descriptor: { size: [width, 4, 1], format: 'rgba8unorm', usage: 1 } as GPUTextureDescriptor,
});

function fixture(residentBytes = 256, peakBytes = 512) {
  const lost = deferred<GPUDeviceLostInfo>();
  const resources: { destroy: ReturnType<typeof vi.fn> }[] = [];
  const make = () => {
    const value = { destroy: vi.fn() };
    resources.push(value);
    return value;
  };
  const device = {
    lost: lost.promise,
    createBuffer: vi.fn((_descriptor: GPUBufferDescriptor) => make() as unknown as GPUBuffer),
    createTexture: vi.fn((_descriptor: GPUTextureDescriptor) => make() as unknown as GPUTexture),
    pushErrorScope: vi.fn((_filter: GPUErrorFilter) => undefined),
    popErrorScope: vi.fn(async () => null as GPUError | null),
  };
  return { pool: new ResourcePool(device, { residentBytes, peakBytes }), device, lost, resources };
}

describe('next GPU resource pool', () => {
  it('admits a replacement only when both final resident and coexistence peak fit before allocation', async () => {
    const f = fixture(100, 160);
    const old = take(await f.pool.create([buffer(80)]))[0];
    expect(code(await f.pool.create([buffer(90)]))).toBe('budget');
    expect(code(await f.pool.create([buffer(90)], { retire: [old] }))).toBe('budget');
    expect(f.device.createBuffer).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({
      residentBytes: 80,
      reservedBytes: 0,
      peakBytes: 80,
      activeLeases: 1,
    });
    old.release();
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
  });

  it('replaces atomically and leaves the old owner alive when a candidate fails', async () => {
    const f = fixture(100, 200);
    const old = take(await f.pool.create([buffer(80)]))[0];
    f.device.popErrorScope.mockResolvedValueOnce({ message: 'invalid usage' } as GPUError);
    expect(code(await f.pool.create([buffer(90)], { retire: [old] }))).toBe('faulted');
    expect(take(old.read())).toBe(f.resources[0]);
    expect(f.resources[1].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 80, reservedBytes: 0, activeLeases: 1 });
    const next = take(await f.pool.create([buffer(90)], { retire: [old] }))[0];
    expect(code(old.read())).toBe('stale');
    expect(f.resources[0].destroy).not.toHaveBeenCalled();
    expect(f.pool.stats()).toMatchObject({
      residentBytes: 170,
      retiredBytes: 80,
      peakBytes: 170,
      activeLeases: 2,
    });
    // Even a later replacement must count the old retired allocation until its lease ends.
    expect(code(await f.pool.create([buffer(60)], { retire: [next] }))).toBe('budget');
    expect(f.device.createBuffer).toHaveBeenCalledTimes(3);
    old.release();
    old.release();
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 90, retiredBytes: 0, activeLeases: 1 });
    next.release();
    expect(f.resources[2].destroy).toHaveBeenCalledOnce();
  });

  it('keeps a pending retirement readable until commit and physically alive until lease release', async () => {
    const f = fixture(100, 200),
      old = take(await f.pool.create([buffer(80)]))[0];
    const pop = deferred<GPUError | null>();
    f.device.popErrorScope.mockImplementationOnce(() => pop.promise);
    const pending = f.pool.create([buffer(90)], { retire: [old] });
    expect(take(old.read())).toBe(f.resources[0]);
    expect(f.pool.stats()).toMatchObject({
      residentBytes: 80,
      reservedBytes: 90,
      retiredBytes: 0,
      peakBytes: 170,
    });
    pop.resolve(null);
    const next = take(await pending)[0];
    expect(code(old.read())).toBe('stale');
    expect(f.resources[0].destroy).not.toHaveBeenCalled();
    expect(f.pool.stats()).toMatchObject({
      residentBytes: 170,
      reservedBytes: 0,
      retiredBytes: 80,
      activeLeases: 2,
    });
    old.release();
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 90, retiredBytes: 0, activeLeases: 1 });
    next.release();
  });

  it('admits another replacement while older retired generations stay charged under the peak budget', async () => {
    const f = fixture(100, 300);
    const first = take(await f.pool.create([buffer(80)]))[0];
    const second = take(await f.pool.create([buffer(90)], { retire: [first] }))[0];
    const third = take(await f.pool.create([buffer(60)], { retire: [second] }))[0];
    expect(code(first.read())).toBe('stale');
    expect(code(second.read())).toBe('stale');
    expect(take(third.read())).toBe(f.resources[2]);
    expect(f.pool.stats()).toMatchObject({
      residentBytes: 230,
      retiredBytes: 170,
      peakBytes: 230,
      activeLeases: 3,
    });
    expect(f.resources[0].destroy).not.toHaveBeenCalled();
    expect(f.resources[1].destroy).not.toHaveBeenCalled();
    first.release();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 150, retiredBytes: 90, activeLeases: 2 });
    second.release();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 60, retiredBytes: 0, activeLeases: 1 });
    third.release();
  });

  it('reserves all candidate bytes before the first GPU call and rolls back a partial synchronous failure', async () => {
    const f = fixture(128, 128);
    expect(code(await f.pool.create([buffer(64), buffer(80)]))).toBe('budget');
    expect(f.device.createBuffer).not.toHaveBeenCalled();
    f.device.createBuffer
      .mockImplementationOnce(() => {
        const resource = { destroy: vi.fn() };
        f.resources.push(resource);
        return resource as unknown as GPUBuffer;
      })
      .mockImplementationOnce(() => {
        throw new Error('allocation failure');
      });
    expect(code(await f.pool.create([buffer(32), buffer(32)]))).toBe('faulted');
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, reservedBytes: 0, pending: 0, activeLeases: 0 });
    const owned = take(await f.pool.create([buffer(32), buffer(32)]));
    expect(f.pool.stats()).toMatchObject({ residentBytes: 64, activeLeases: 2 });
    owned.forEach((lease) => lease.release());
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, activeLeases: 0 });
  });

  it('holds a reservation across async error scopes and refuses overlapping transactions', async () => {
    const f = fixture(100, 100),
      pop = deferred<GPUError | null>();
    f.device.popErrorScope.mockImplementationOnce(() => pop.promise);
    const pending = f.pool.create([buffer(80)]);
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, reservedBytes: 80, peakBytes: 80, pending: 1 });
    expect(code(await f.pool.create([buffer(1)]))).toBe('busy');
    pop.resolve(null);
    const owned = take(await pending)[0];
    expect(f.pool.stats()).toMatchObject({ residentBytes: 80, reservedBytes: 0, pending: 0 });
    owned.release();
  });

  it('pops every device error scope before awaiting any pop result', async () => {
    const f = fixture(),
      delayed = deferred<GPUError | null>();
    let depth = 0,
      pops = 0;
    f.device.pushErrorScope.mockImplementation(() => {
      depth++;
      return undefined;
    });
    f.device.popErrorScope.mockImplementation(() => {
      depth--;
      return ++pops === 1 ? delayed.promise : Promise.resolve(null);
    });
    const pending = f.pool.create([buffer(8)]);
    expect(f.device.pushErrorScope.mock.calls.map((call) => call[0])).toEqual([
      'out-of-memory',
      'validation',
      'internal',
    ]);
    expect(f.device.popErrorScope).toHaveBeenCalledTimes(3);
    expect(depth).toBe(0);
    delayed.resolve(null);
    take(await pending)[0].release();
  });

  it('destroys a retired transient released while candidate validation is pending', async () => {
    const f = fixture(100, 200);
    const old = take(await f.pool.acquireTransientTexture('surface', texture(4).descriptor));
    const pop = deferred<GPUError | null>();
    f.device.popErrorScope.mockImplementationOnce(() => pop.promise);
    const pending = f.pool.create([buffer(90)], { retire: [old] });
    old.release();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 64, idleTextures: 1, reservedBytes: 90 });
    pop.resolve(null);
    const next = take(await pending)[0];
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 90, idleTextures: 0, reservedBytes: 0 });
    next.release();
  });

  it('reuses released transient textures only for the same descriptor and accounts for idle residency', async () => {
    const f = fixture(128, 256),
      first = take(await f.pool.acquireTransientTexture('surface', texture(4).descriptor));
    first.release();
    first.release();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 64, idleTextures: 1, activeLeases: 0 });
    expect(code(await f.pool.acquireTransientTexture('surface', texture(8).descriptor))).toBe(
      'invalid-input',
    );
    const second = take(await f.pool.acquireTransientTexture('surface', texture(4).descriptor));
    expect(f.device.createTexture).toHaveBeenCalledOnce();
    expect(code(first.read())).toBe('stale');
    expect(take(second.read())).toBe(f.resources[0]);
    second.release();
    expect(f.pool.trimTransient()).toBe(1);
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, resources: 0 });
  });

  it('rolls back reused slots when a transient batch exceeds the physical budget', async () => {
    const f = fixture(128, 128);
    const old = take(await f.pool.acquireTransientTexture('first', texture(4).descriptor));
    old.release();
    expect(
      code(
        await f.pool.acquireTransientTextures([
          { key: 'first', descriptor: texture(4).descriptor },
          { key: 'second', descriptor: texture(8).descriptor },
        ]),
      ),
    ).toBe('budget');
    expect(f.device.createTexture).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 64, activeLeases: 0, idleTextures: 1 });
    f.pool.trimTransient();
  });

  it('destroys every candidate when a transient batch fails midway through allocation', async () => {
    const f = fixture(128, 128);
    f.device.createTexture
      .mockImplementationOnce(() => {
        const resource = { destroy: vi.fn() };
        f.resources.push(resource);
        return resource as unknown as GPUTexture;
      })
      .mockImplementationOnce(() => {
        throw Error('allocation failed');
      });
    expect(
      code(
        await f.pool.acquireTransientTextures([
          { key: 'first', descriptor: texture(4).descriptor },
          { key: 'second', descriptor: texture(4).descriptor },
        ]),
      ),
    ).toBe('faulted');
    expect(f.resources[0].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({
      residentBytes: 0,
      reservedBytes: 0,
      activeLeases: 0,
      resources: 0,
      pending: 0,
    });
  });

  it('rejects inconsistent transient keys in direct create calls before GPU allocation', async () => {
    const f = fixture(512, 1024);
    const original = take(await f.pool.create([texture(4, 'shared')]))[0];
    expect(code(await f.pool.create([texture(8, 'shared')]))).toBe('invalid-input');
    expect(code(await f.pool.create([texture(8, 'batch'), texture(4, 'batch')]))).toBe('invalid-input');
    expect(f.device.createTexture).toHaveBeenCalledOnce();
    const replacement = take(await f.pool.create([texture(8, 'shared')], { retire: [original] }))[0];
    expect(code(original.read())).toBe('stale');
    expect(f.resources[0].destroy).not.toHaveBeenCalled();
    replacement.release();
    const reused = take(await f.pool.acquireTransientTexture('shared', texture(8).descriptor));
    expect(f.device.createTexture).toHaveBeenCalledTimes(2);
    reused.release();
    original.release();
    f.pool.trimTransient();
  });

  it('counts mip levels and array layers in nominal texture bytes before allocation', async () => {
    const f = fixture(128, 128);
    const request = {
      ...texture(4),
      descriptor: {
        size: [4, 4, 2],
        format: 'rgba8unorm',
        usage: 1,
        mipLevelCount: 2,
      } as GPUTextureDescriptor,
    };
    // 4x4x2x4 + 2x2x2x4 = 160 bytes.
    expect(code(await f.pool.create([request]))).toBe('budget');
    expect(f.device.createTexture).not.toHaveBeenCalled();
    expect(
      code(
        await f.pool.create([
          { ...request, descriptor: { ...request.descriptor, format: 'depth24plus' as GPUTextureFormat } },
        ]),
      ),
    ).toBe('unsupported');
  });

  it('rejects malformed requests and foreign or duplicate retirement before GPU effects', async () => {
    const f = fixture(),
      other = fixture();
    expect(code(await f.pool.create([buffer(0)]))).toBe('invalid-input');
    expect(code(await f.pool.create([texture(4, '')]))).toBe('invalid-input');
    const old = take(await f.pool.create([buffer(8)]))[0];
    const foreign = take(await other.pool.create([buffer(8)]))[0];
    expect(code(await f.pool.create([buffer(8)], { retire: [foreign] }))).toBe('invalid-input');
    expect(code(await f.pool.create([buffer(8)], { retire: [old, old] }))).toBe('invalid-input');
    expect(f.device.createBuffer).toHaveBeenCalledOnce();
    old.release();
    foreign.release();
  });

  it('aborts after creation but before commit, destroying the candidate without retiring the old owner', async () => {
    const f = fixture(),
      old = take(await f.pool.create([buffer(40)]))[0];
    const pop = deferred<GPUError | null>(),
      abort = new AbortController();
    f.device.popErrorScope.mockImplementationOnce(() => pop.promise);
    const pending = f.pool.create([buffer(50)], { retire: [old], signal: abort.signal });
    abort.abort();
    pop.resolve(null);
    expect(code(await pending)).toBe('aborted');
    expect(take(old.read())).toBe(f.resources[0]);
    expect(f.resources[1].destroy).toHaveBeenCalledOnce();
    expect(f.pool.stats()).toMatchObject({ residentBytes: 40, reservedBytes: 0, activeLeases: 1 });
    old.release();
  });

  it('device loss resolves waiting callers and destroys all owners even if the driver never pops a scope', async () => {
    const f = fixture(),
      old = take(await f.pool.create([buffer(40)]))[0];
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(() => {}));
    const pending = f.pool.create([buffer(50)]);
    f.lost.resolve({ reason: 'unknown', message: 'lost' } as GPUDeviceLostInfo);
    expect(code(await pending)).toBe('device-lost');
    expect(code(old.read())).toBe('device-lost');
    old.release();
    expect(f.resources.every((resource) => resource.destroy.mock.calls.length === 1)).toBe(true);
    expect(f.pool.stats()).toMatchObject({
      state: 'device-lost',
      residentBytes: 0,
      reservedBytes: 0,
      activeLeases: 0,
      resources: 0,
      pending: 0,
    });
  });

  it('device loss revokes both current and retired leases without leaving charged resources', async () => {
    const f = fixture(100, 200),
      old = take(await f.pool.create([buffer(80)]))[0];
    const next = take(await f.pool.create([buffer(90)], { retire: [old] }))[0];
    expect(f.pool.stats()).toMatchObject({ residentBytes: 170, retiredBytes: 80, activeLeases: 2 });
    f.lost.resolve({ reason: 'unknown', message: 'lost' } as GPUDeviceLostInfo);
    await Promise.resolve();
    expect(code(old.read())).toBe('device-lost');
    expect(code(next.read())).toBe('device-lost');
    old.release();
    next.release();
    expect(f.resources.every((resource) => resource.destroy.mock.calls.length === 1)).toBe(true);
    expect(f.pool.stats()).toMatchObject({ residentBytes: 0, retiredBytes: 0, activeLeases: 0 });
  });

  it('disposal is terminal and idempotent with no remaining leases or byte charges', async () => {
    const f = fixture();
    const leases = take(await f.pool.create([buffer(16), texture(4)]));
    f.pool.dispose();
    f.pool.dispose();
    expect(leases.map((lease: PoolLease<GPUBuffer | GPUTexture>) => code(lease.read()))).toEqual([
      'disposed',
      'disposed',
    ]);
    leases.forEach((lease) => lease.release());
    expect(code(await f.pool.create([buffer(1)]))).toBe('disposed');
    expect(f.resources.every((resource) => resource.destroy.mock.calls.length === 1)).toBe(true);
    expect(f.pool.stats()).toMatchObject({
      state: 'disposed',
      residentBytes: 0,
      reservedBytes: 0,
      activeLeases: 0,
      resources: 0,
      pending: 0,
    });
  });
});
