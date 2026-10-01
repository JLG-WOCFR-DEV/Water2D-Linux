import { afterEach, describe, expect, it, vi } from 'vitest';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import { DeferredResize3D } from '../src/deferredResize3d';
import { readGpuTextureRgba } from '../src/frameCapture';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('réservation GPU 3D', () => {
  it('réserve synchroniquement et transmet FIFO capture → switch → capacité', async () => {
    const gate = new GpuExclusive3D();
    const capture = gate.acquire('capture');
    const switcher = gate.acquire('switch');
    const growth = gate.acquire('capacity');
    const owner = await capture;
    expect(gate.tryAcquire('resize')).toBeNull();
    let switchStarted = false, growthStarted = false;
    void switcher.then(() => { switchStarted = true; });
    void growth.then(() => { growthStarted = true; });
    await Promise.resolve();
    expect(switchStarted).toBe(false);
    gate.release(owner);
    const switchLease = await switcher;
    expect(switchStarted).toBe(true);
    expect(growthStarted).toBe(false);
    gate.release(owner); // ancien propriétaire : aucun déverrouillage
    expect(gate.tryAcquire('resize')).toBeNull();
    gate.release(switchLease);
    const growLease = await growth;
    expect(growthStarted).toBe(true);
    gate.release(growLease);
    expect(gate.idle).toBe(true);
  });

  it('deux captures du même microtour ne deviennent jamais propriétaires ensemble', async () => {
    const gate = new GpuExclusive3D();
    const first = gate.acquire('capture-A');
    const second = gate.acquire('capture-B');
    const a = await first;
    let enteredB = false;
    void second.then(() => { enteredB = true; });
    await Promise.resolve();
    expect(enteredB).toBe(false);
    gate.release(a);
    const b = await second;
    expect(enteredB).toBe(true);
    gate.release(b);
  });

  it('le timeout annule seulement le waiter ; il ne démarre jamais tard', async () => {
    vi.useFakeTimers();
    const gate = new GpuExclusive3D();
    const owner = await gate.acquire('frame');
    let started = false;
    const capture = gate.acquire('capture', { timeoutMs: 4000, timeoutMessage: 'GPU occupé' })
      .then(() => { started = true; });
    vi.advanceTimersByTime(4000);
    await expect(capture).rejects.toThrow('GPU occupé');
    gate.release(owner);
    expect(started).toBe(false);
    expect(gate.idle).toBe(true);
  });

  it('abort ferme les attentes et l’ancien finally ne rouvre pas le gate', async () => {
    const gate = new GpuExclusive3D();
    const owner = await gate.acquire('capacity');
    const capture = gate.acquire('capture');
    const switcher = gate.acquire('switch');
    gate.close();
    await expect(capture).rejects.toMatchObject({ name: 'AbortError' });
    await expect(switcher).rejects.toMatchObject({ name: 'AbortError' });
    expect(() => gate.check(owner)).toThrow();
    gate.release(owner);
    expect(gate.idle).toBe(false);
    await expect(gate.acquire('frame')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('un waiter annulé sort de la file sans empêcher le suivant', async () => {
    const gate = new GpuExclusive3D();
    const owner = await gate.acquire('capture');
    const abort = new AbortController();
    const cancelled = gate.acquire('switch', { signal: abort.signal });
    const growth = gate.acquire('capacity');
    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    gate.release(owner);
    expect((await growth).kind).toBe('capacity');
  });

  it('garde le switch en attente jusqu’au readback et à la destruction du buffer', async () => {
    vi.stubGlobal('GPUBufferUsage', { COPY_DST: 1, MAP_READ: 2 });
    vi.stubGlobal('GPUMapMode', { READ: 1 });
    const events: string[] = [];
    let finishMap!: () => void;
    const mapped = new Promise<void>(resolve => { finishMap = resolve; });
    const buffer = {
      mapAsync: vi.fn(() => mapped),
      getMappedRange: () => new Uint8Array(256).buffer,
      unmap: vi.fn(), destroy: vi.fn(() => { events.push('buffer-destroyed'); }),
    };
    const device = {
      createBuffer: () => buffer,
      createCommandEncoder: () => ({ copyTextureToBuffer: vi.fn(), finish: () => ({}) }),
      queue: { submit: vi.fn(), onSubmittedWorkDone: () => Promise.resolve() },
    } as unknown as GPUDevice;
    const texture = { width: 1, height: 1, format: 'rgba8unorm' } as GPUTexture;
    const gate = new GpuExclusive3D();
    const capture = (async () => {
      const lease = await gate.acquire('capture');
      try { return await readGpuTextureRgba(device, texture); }
      finally { gate.release(lease); }
    })();
    let switchStarted = false;
    const switcher = gate.acquire('switch').then(lease => {
      switchStarted = true;
      events.push('switch-started');
      gate.release(lease);
    });
    for (let i = 0; i < 10 && !buffer.mapAsync.mock.calls.length; i++) await Promise.resolve();
    expect(buffer.mapAsync).toHaveBeenCalledOnce();
    expect(switchStarted).toBe(false);
    finishMap();
    await capture;
    await switcher;
    expect(events).toEqual(['buffer-destroyed', 'switch-started']);
  });

  it('le rejet du readback libère le dernier resize différé via onIdle', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('GPUBufferUsage', { COPY_DST: 1, MAP_READ: 2 });
    const gate = new GpuExclusive3D(() => resize.flush());
    let latestWidth = 640;
    const widths: number[] = [];
    const resize = new DeferredResize3D({
      alive: () => true, canRun: () => gate.idle,
      run: () => {
        const lease = gate.tryAcquire('resize');
        expect(lease).not.toBeNull();
        widths.push(latestWidth);
        gate.release(lease!);
      },
    });
    const lease = await gate.acquire('capture');
    resize.schedule();
    vi.advanceTimersByTime(100);
    latestWidth = 800;
    resize.schedule();
    latestWidth = 1024;
    resize.schedule();
    vi.advanceTimersByTime(100);
    expect(resize.waitingForGpu).toBe(true);
    const buffer = { destroy: vi.fn() };
    const device = {
      createBuffer: () => buffer,
      createCommandEncoder: () => ({ copyTextureToBuffer: vi.fn(), finish: () => ({}) }),
      queue: { submit: vi.fn(), onSubmittedWorkDone: () => Promise.reject(new Error('readback rejected')) },
    } as unknown as GPUDevice;
    const texture = { width: 1, height: 1, format: 'rgba8unorm' } as GPUTexture;
    await expect(readGpuTextureRgba(device, texture).finally(() => gate.release(lease)))
      .rejects.toThrow('readback rejected');
    expect(buffer.destroy).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(100);
    expect(widths).toEqual([1024]);
  });
});
