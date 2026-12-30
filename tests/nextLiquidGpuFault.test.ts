import { afterEach, expect, it, vi } from 'vitest';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import { productBaseScene } from '../src/next/liquid/productTank';
import * as bodyVisuals from '../src/next/render/core/bodies/visuals';
import { WaterRenderer } from '../src/next/render/core/WaterRenderer';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function fixture(gpu?: unknown) {
  vi.stubGlobal('navigator', { gpu });
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('localStorage', { getItem: () => null });
  return new LiquidRuntime({
    canvas: { getContext: () => null } as unknown as HTMLCanvasElement,
    scene: productBaseScene(),
  });
}
it('settles start with a stable fault code when navigator.gpu is absent', async () => {
  const runtime = fixture();
  await runtime.start();
  expect(runtime.status()).toMatchObject({ phase: 'fault', errorCode: 'webgpu-unavailable' });
});
it('distinguishes a null or rejected adapter from a refused device request', async () => {
  for (const requestAdapter of [
    async () => null,
    async () => {
      throw new Error('adapter denied');
    },
  ]) {
    const runtime = fixture({ requestAdapter });
    await runtime.start();
    expect(runtime.status()).toMatchObject({ phase: 'fault', errorCode: 'adapter-unavailable' });
  }
  const runtime = fixture({
    requestAdapter: async () => ({
      info: { isFallbackAdapter: false },
      features: new Set(),
      limits: { maxStorageBufferBindingSize: 128 * 1024 ** 2 },
      requestDevice: async () => {
        throw new Error('device denied');
      },
    }),
  });
  await runtime.start();
  expect(runtime.status()).toMatchObject({
    phase: 'fault',
    errorCode: 'device-request-failed',
    error: 'device denied',
  });
});
it.each(['loading', 'ready'] as const)(
  'publishes device loss while %s and stops scheduling',
  async (phase) => {
    let lose!: (info: { message: string }) => void;
    const device = {
      lost: new Promise((resolve) => {
        lose = resolve;
      }),
      addEventListener: vi.fn(),
      destroy: vi.fn(),
    };
    const runtime = fixture({
      requestAdapter: async () => ({
        info: { isFallbackAdapter: false },
        features: new Set(),
        limits: { maxStorageBufferBindingSize: 128 * 1024 ** 2 },
        requestDevice: async () => device,
      }),
      getPreferredCanvasFormat: () => 'bgra8unorm',
    });
    // Hold the real load after device admission; no shader or GPU substitute is needed to exercise its lost listener.
    vi.spyOn(bodyVisuals, 'loadBakedBodies').mockReturnValue(new Promise(() => {}));
    // A4: the renderer starts compiling while the baked shapes arrive; it is held as well.
    vi.spyOn(WaterRenderer, 'create').mockReturnValue(new Promise(() => {}));
    const unconfigure = vi.fn();
    (runtime as unknown as { options: { canvas: unknown } }).options.canvas = {
      getContext: () => ({ configure: vi.fn(), unconfigure }),
    };
    void runtime.start();
    await vi.waitFor(() => expect(bodyVisuals.loadBakedBodies).toHaveBeenCalled());
    if (phase === 'ready') {
      const internal = runtime as unknown as { current: ReturnType<LiquidRuntime['status']> };
      internal.current = { ...runtime.status(), phase: 'ready' };
    }
    lose({ message: 'lost during load' });
    await Promise.resolve();
    expect(runtime.status()).toMatchObject({
      phase: 'fault',
      errorCode: 'device-lost',
      error: 'GPU device lost: lost during load',
    });
    expect(cancelAnimationFrame).toHaveBeenCalled();
    runtime.dispose();
    expect(device.destroy).toHaveBeenCalledOnce();
    expect(unconfigure).toHaveBeenCalledOnce();
    const status = runtime.status();
    device.addEventListener.mock.calls[0][1]({ error: { message: 'after disposal' } });
    expect(runtime.status()).toBe(status);
  },
);
it('ignores expected device destruction after disposal', async () => {
  let lose!: (info: { message: string }) => void;
  const device = {
    lost: new Promise((resolve) => {
      lose = resolve;
    }),
    addEventListener: vi.fn(),
    destroy: () => lose({ message: 'destroyed' }),
  };
  vi.spyOn(bodyVisuals, 'loadBakedBodies').mockReturnValue(new Promise(() => {}));
  vi.spyOn(WaterRenderer, 'create').mockReturnValue(new Promise(() => {}));
  const runtime = fixture({
    requestAdapter: async () => ({
      info: { isFallbackAdapter: false },
      features: new Set(),
      limits: { maxStorageBufferBindingSize: 128 * 1024 ** 2 },
      requestDevice: async () => device,
    }),
    getPreferredCanvasFormat: () => 'bgra8unorm',
  });
  (runtime as unknown as { options: { canvas: unknown } }).options.canvas = {
    getContext: () => ({ configure: vi.fn(), unconfigure: vi.fn() }),
  };
  void runtime.start();
  await vi.waitFor(() => expect(bodyVisuals.loadBakedBodies).toHaveBeenCalled());
  const status = runtime.status();
  runtime.dispose();
  await Promise.resolve();
  expect(runtime.status()).toBe(status);
});
it('ignores duplicate start() calls so a runtime never starts two loops', async () => {
  const requestAdapter = vi.fn(async () => null);
  const runtime = fixture({ requestAdapter });
  await Promise.all([runtime.start(), runtime.start()]);
  expect(requestAdapter).toHaveBeenCalledOnce();
  expect(runtime.status()).toMatchObject({ phase: 'fault', errorCode: 'adapter-unavailable' });
});
