import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GpuContext,
  admitGpuRequirements,
  admitGpuTier,
  snapshotGpuLimits,
  type GpuCapabilities,
  type GpuContextOptions,
  type GpuTierPolicy,
} from '../src/next/runtime/GpuContext';
import { runGpuCalibration, type GpuCalibration } from '../src/next/runtime/GpuCalibration';
import type { Result } from '../src/next/contracts/common';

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
const options: GpuContextOptions = { deviceGeneration: 1 };
const limits = {
  maxBufferSize: 65536,
  maxStorageBufferBindingSize: 65536,
  maxStorageBuffersPerShaderStage: 1,
  maxComputeInvocationsPerWorkgroup: 64,
  maxComputeWorkgroupSizeX: 64,
  maxComputeWorkgroupsPerDimension: 256,
  minStorageBufferOffsetAlignment: 256,
};
function fixture() {
  const lost = deferred<GPUDeviceLostInfo>(),
    events = new EventTarget();
  const buffer = { destroy: vi.fn() },
    pass = {
      setPipeline: vi.fn(),
      setBindGroup: vi.fn(),
      dispatchWorkgroups: vi.fn((_groups: number) => undefined),
      end: vi.fn(),
    };
  const encoder = { beginComputePass: vi.fn(() => pass), finish: vi.fn(() => ({})) };
  const pipeline = { getBindGroupLayout: vi.fn(() => ({})) };
  const device = {
    features: new Set(['timestamp-query']),
    limits,
    lost: lost.promise,
    destroy: vi.fn(),
    addEventListener: vi.fn(events.addEventListener.bind(events)),
    removeEventListener: vi.fn(events.removeEventListener.bind(events)),
    createBuffer: vi.fn(() => buffer),
    createShaderModule: vi.fn(() => ({})),
    createComputePipelineAsync: vi.fn(async () => pipeline),
    createBindGroup: vi.fn(() => ({})),
    createCommandEncoder: vi.fn(() => encoder),
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn(async (): Promise<GPUError | null> => null),
    queue: { submit: vi.fn(), onSubmittedWorkDone: vi.fn(async (): Promise<void> => undefined) },
  };
  const adapter = {
    features: new Set(['timestamp-query', 'subgroups', 'immediates']),
    limits,
    info: {
      vendor: 'test-vendor',
      architecture: 'test-architecture',
      description: 'not a known GPU',
      device: '123',
      isFallbackAdapter: false,
    },
    requestDevice: vi.fn(
      async (_descriptor: GPUDeviceDescriptor): Promise<GPUDevice> => device as unknown as GPUDevice,
    ),
  };
  const gpu = { requestAdapter: vi.fn(async (): Promise<GPUAdapter> => adapter as unknown as GPUAdapter) };
  return { lost, events, buffer, pass, device, adapter, gpu };
}
afterEach(() => vi.useRealTimers());

describe('next GPU capability and admission foundation', () => {
  it('captures WebIDL prototype limits without replacing unavailable limits with defaults', () => {
    const prototype = Object.defineProperty({}, 'maxBufferSize', { get: () => 4096 });
    const actual = Object.create(prototype) as GPUSupportedLimits;
    expect(snapshotGpuLimits(actual)).toEqual({ maxBufferSize: 4096 });
    expect(Object.isFrozen(snapshotGpuLimits(actual))).toBe(true);
  });
  it('checks maxima and alignment minima in opposite directions and rejects unknown/nonfinite requirements', () => {
    expect(
      code(
        admitGpuRequirements([], limits, {
          limits: { maxBufferSize: 65536, minStorageBufferOffsetAlignment: 256 },
        }),
      ),
    ).toBe('success');
    for (const request of [
      { maxBufferSize: 65537 },
      { minStorageBufferOffsetAlignment: 128 },
      { maxImmediateSize: 1 },
    ]) {
      expect(code(admitGpuRequirements([], limits, { limits: request }))).toBe('unsupported');
    }
    for (const request of [
      { maxBufferSize: NaN },
      { maxBufferSize: -1 },
      { unknown: 4 },
      { maxBufferSize: 1.5 },
    ]) {
      expect(code(admitGpuRequirements([], limits, { limits: request }))).toBe('invalid-input');
    }
    expect(code(admitGpuRequirements([], limits, { features: ['subgroups'] }))).toBe('unsupported');
  });
  it('refuses unavailable WebGPU, missing adapter and fallback before requesting a device', async () => {
    expect(code(await GpuContext.create(undefined, options))).toBe('unsupported');
    expect(code(await GpuContext.create({ requestAdapter: async () => null }, options))).toBe('unsupported');
    const f = fixture();
    f.adapter.info.isFallbackAdapter = true;
    expect(code(await GpuContext.create(f.gpu, options))).toBe('unsupported');
    expect(f.adapter.requestDevice).not.toHaveBeenCalled();
    take(await GpuContext.create(f.gpu, { ...options, allowFallback: true })).dispose();
  });
  it('refuses malformed generations, features and limits before adapter selection', async () => {
    const f = fixture();
    for (const request of [
      { ...options, deviceGeneration: 0 },
      { ...options, deviceGeneration: 1.5 },
      { ...options, features: [''] },
      { ...options, optionalFeatures: [''] },
      { ...options, limits: { maxBufferSize: NaN } },
      { ...options, timeoutMs: Infinity },
    ]) {
      expect(code(await GpuContext.create(f.gpu, request))).toBe('invalid-input');
    }
    expect(f.gpu.requestAdapter).not.toHaveBeenCalled();
  });
  it('refuses feature/limit admission before any device request', async () => {
    const f = fixture();
    expect(code(await GpuContext.create(f.gpu, { ...options, features: ['shader-f16'] }))).toBe(
      'unsupported',
    );
    expect(code(await GpuContext.create(f.gpu, { ...options, limits: { maxBufferSize: 65537 } }))).toBe(
      'unsupported',
    );
    expect(f.adapter.requestDevice).not.toHaveBeenCalled();
  });
  it('distinguishes advertised optional features from enabled features and snapshots caller records', async () => {
    const f = fixture(),
      pending = deferred<GPUAdapter>();
    f.gpu.requestAdapter.mockImplementationOnce(() => pending.promise);
    const required = { maxBufferSize: 4096 },
      optional = ['timestamp-query', 'shader-f16', 'immediates'];
    const creation = GpuContext.create(f.gpu, { ...options, limits: required, optionalFeatures: optional });
    required.maxBufferSize = 1e9;
    optional.push('subgroups');
    pending.resolve(f.adapter as unknown as GPUAdapter);
    const context = take(await creation);
    expect(f.adapter.requestDevice).toHaveBeenCalledWith({
      requiredFeatures: ['timestamp-query', 'immediates'],
      requiredLimits: { maxBufferSize: 4096 },
    });
    expect(context.capabilities.trackedFeatures).toMatchObject({
      subgroups: { advertised: true, enabled: false },
      'timestamp-query': { advertised: true, enabled: true },
      immediates: { advertised: true, enabled: false },
    });
    expect(context.capabilities.family).toBe('test-architecture');
    expect(context.capabilities.qualification).toBe('unqualified');
    expect(code(context.admit({ features: ['subgroups'] }))).toBe('unsupported');
    expect(code(context.readDevice(2))).toBe('stale');
    f.adapter.features.add('shader-f16');
    expect(context.capabilities.adapterFeatures).not.toContain('shader-f16');
    context.dispose();
  });
  it('reports unknown architecture explicitly and destroys a device that fails negotiated requirements', async () => {
    const f = fixture();
    f.adapter.info.architecture = '';
    const context = take(await GpuContext.create(f.gpu, options));
    expect(context.capabilities.family).toBeNull();
    context.dispose();
    const missing = fixture();
    expect(code(await GpuContext.create(missing.gpu, { ...options, features: ['subgroups'] }))).toBe(
      'unsupported',
    );
    expect(missing.device.destroy).toHaveBeenCalledOnce();
  });
  it('contains adapter and device request failures as explicit results', async () => {
    const f = fixture();
    f.gpu.requestAdapter.mockRejectedValueOnce(Error('adapter unavailable'));
    expect(await GpuContext.create(f.gpu, options)).toMatchObject({
      ok: false,
      code: 'faulted',
      detail: 'adapter unavailable',
    });
    f.adapter.requestDevice.mockRejectedValueOnce(Error('device unavailable'));
    expect(await GpuContext.create(f.gpu, options)).toMatchObject({
      ok: false,
      code: 'faulted',
      detail: 'device unavailable',
    });
  });
});

describe('next GPU lifetime', () => {
  it('revokes old contexts once, detaches listeners, and creates a separate recovery generation', async () => {
    const f = fixture(),
      context = take(await GpuContext.create(f.gpu, options));
    const first = vi.fn(() => {
        throw Error('consumer error');
      }),
      second = vi.fn(),
      removed = vi.fn();
    context.onTerminal(first);
    context.onTerminal(second);
    context.onTerminal(removed)();
    f.lost.resolve({ reason: 'unknown', message: 'test loss' } as GPUDeviceLostInfo);
    await Promise.resolve();
    expect(code(context.readDevice())).toBe('device-lost');
    expect(code(context.admit({}))).toBe('device-lost');
    expect(context.status().loss).toEqual({ reason: 'unknown', message: 'test loss' });
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(removed).not.toHaveBeenCalled();
    context.dispose();
    expect(second).toHaveBeenCalledOnce();
    const late = vi.fn();
    context.onTerminal(late);
    expect(late).toHaveBeenCalledOnce();
    const fresh = fixture(),
      recovery = take(await GpuContext.create(fresh.gpu, { deviceGeneration: 2 }));
    expect(code(recovery.readDevice(1))).toBe('stale');
    expect(code(recovery.readDevice(2))).toBe('success');
    recovery.dispose();
  });
  it('disposes a healthy device once and retains disposed state after the destroy loss', async () => {
    const f = fixture(),
      context = take(await GpuContext.create(f.gpu, options)),
      listener = vi.fn();
    context.onTerminal(listener);
    context.dispose();
    context.dispose();
    f.lost.resolve({ reason: 'destroyed', message: '' } as GPUDeviceLostInfo);
    await Promise.resolve();
    expect(context.status().state).toBe('disposed');
    expect(f.device.destroy).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledOnce();
    expect(f.device.removeEventListener).toHaveBeenCalledOnce();
  });
  it('preserves uncaptured-error diagnostics separately from device loss', async () => {
    const f = fixture(),
      context = take(await GpuContext.create(f.gpu, options)),
      event = new Event('uncapturederror');
    Object.assign(event, { error: { message: 'validation failure' } });
    f.events.dispatchEvent(event);
    expect(context.diagnosticError()).toBe('validation failure');
    expect(context.status().state).toBe('ready');
    context.dispose();
  });
  it('aborts an unresolved adapter without a later device request', async () => {
    const f = fixture(),
      pending = deferred<GPUAdapter>(),
      controller = new AbortController();
    f.gpu.requestAdapter.mockImplementationOnce(() => pending.promise);
    const creation = GpuContext.create(f.gpu, { ...options, signal: controller.signal });
    controller.abort();
    expect(code(await creation)).toBe('aborted');
    pending.resolve(f.adapter as unknown as GPUAdapter);
    await Promise.resolve();
    expect(f.adapter.requestDevice).not.toHaveBeenCalled();
  });
  it('destroys a late device after cancellation without exposing it', async () => {
    const f = fixture(),
      pending = deferred<GPUDevice>(),
      controller = new AbortController();
    f.adapter.requestDevice.mockImplementationOnce(() => pending.promise);
    const creation = GpuContext.create(f.gpu, { ...options, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    expect(code(await creation)).toBe('aborted');
    pending.resolve(f.device as unknown as GPUDevice);
    await Promise.resolve();
    expect(f.device.destroy).toHaveBeenCalledOnce();
  });
  it('bounds a stuck device request and destroys its eventual late result', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      pending = deferred<GPUDevice>();
    f.adapter.requestDevice.mockImplementationOnce(() => pending.promise);
    const creation = GpuContext.create(f.gpu, { ...options, timeoutMs: 10 });
    await vi.advanceTimersByTimeAsync(11);
    expect(code(await creation)).toBe('busy');
    pending.resolve(f.device as unknown as GPUDevice);
    await Promise.resolve();
    expect(f.device.destroy).toHaveBeenCalledOnce();
  });
});

const observation: GpuCalibration = {
  deviceGeneration: 1,
  workload: 'u32-mix-v1',
  metric: 'submission-fence-wall',
  samples: 4,
  targetMs: 200,
  elapsedMs: 200,
  iterations: 4194304,
  iterationsPerMs: 20971.52,
  nominalBufferBytes: 65536,
};
describe('next explicit GPU tier policy', () => {
  const policy: GpuTierPolicy = {
    id: 'test-only-cutoffs',
    profiles: [
      { tier: 'S', features: ['shader-f16'], minIterationsPerMs: 10000 },
      { tier: 'A', limits: { maxBufferSize: 1000000 }, minIterationsPerMs: 10000 },
      { tier: 'B', minIterationsPerMs: 25000 },
      { tier: 'C', minIterationsPerMs: 1000 },
    ],
  };
  it('selects by both enabled capabilities and observed throughput without inferring from the GPU name', async () => {
    const f = fixture(),
      context = take(await GpuContext.create(f.gpu, options));
    expect(take(admitGpuTier(context.capabilities, observation, policy))).toBe('C');
    expect(
      take(
        admitGpuTier(
          context.capabilities,
          { ...observation, samples: 5, iterations: 5242880, iterationsPerMs: 26214.4 },
          policy,
        ),
      ),
    ).toBe('B');
    expect(take(admitGpuTier(context.capabilities, null, policy))).toBeNull();
    expect(
      take(admitGpuTier(context.capabilities, { ...observation, iterationsPerMs: NaN }, policy)),
    ).toBeNull();
    expect(
      take(admitGpuTier(context.capabilities, { ...observation, iterationsPerMs: 1 }, policy)),
    ).toBeNull();
    context.dispose();
  });
  it('rejects partial or foreign-generation calibration metadata', async () => {
    const context = take(await GpuContext.create(fixture().gpu, options));
    for (const calibration of [
      { ...observation, deviceGeneration: 2 },
      { ...observation, elapsedMs: 199 },
      { ...observation, samples: NaN },
      { ...observation, metric: 'exclusive-gpu' as GpuCalibration['metric'] },
      { ...observation, iterations: 1 },
    ]) {
      expect(take(admitGpuTier(context.capabilities, calibration, policy))).toBeNull();
    }
    context.dispose();
  });
  it('rejects malformed/repeated/reordered tier profiles instead of silently choosing a tier', async () => {
    const context = take(await GpuContext.create(fixture().gpu, options)),
      caps: GpuCapabilities = context.capabilities;
    for (const profiles of [
      [policy.profiles[3], policy.profiles[0]],
      [policy.profiles[0], policy.profiles[0]],
      [{ tier: 'C' as const, minIterationsPerMs: Infinity }],
      [{ tier: 'C' as const, minIterationsPerMs: 1, limits: { maxBufferSize: NaN } }],
    ]) {
      expect(code(admitGpuTier(caps, observation, { id: 'test', profiles }))).toBe('invalid-input');
    }
    context.dispose();
  });
});

describe('next bounded GPU startup calibration (CPU doubles only)', () => {
  it('measures the complete wall window, submits fixed work and destroys its exact scratch allocation', async () => {
    const f = fixture();
    let time = 0;
    f.device.queue.onSubmittedWorkDone.mockImplementation(async () => {
      time += 50;
    });
    const result = take(
      await runGpuCalibration(
        f.device as unknown as GPUDevice,
        limits,
        new AbortController().signal,
        () => time,
      ),
    );
    expect(result).toEqual(observation);
    expect(Object.isFrozen(result)).toBe(true);
    expect(f.device.createBuffer).toHaveBeenCalledWith({
      label: 'next calibration u32-mix-v1',
      size: 65536,
      usage: 0x80,
    });
    expect(f.pass.dispatchWorkgroups).toHaveBeenCalledWith(256);
    expect(f.device.queue.submit).toHaveBeenCalledTimes(4);
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
    expect(f.device.popErrorScope.mock.calls.length).toBe(f.device.pushErrorScope.mock.calls.length);
  });
  it('admits required limits and cancellation before allocating scratch memory', async () => {
    const f = fixture(),
      controller = new AbortController();
    controller.abort();
    expect(code(await runGpuCalibration(f.device as unknown as GPUDevice, limits, controller.signal))).toBe(
      'aborted',
    );
    expect(
      code(
        await runGpuCalibration(
          f.device as unknown as GPUDevice,
          { ...limits, maxBufferSize: 65535 },
          new AbortController().signal,
        ),
      ),
    ).toBe('unsupported');
    expect(f.device.createBuffer).not.toHaveBeenCalled();
  });
  it('completes a fast queue window even when more than 512 samples are needed, without changing workload', async () => {
    const f = fixture();
    let time = 0;
    f.device.queue.onSubmittedWorkDone.mockImplementation(async () => {
      time += 0.25;
    });
    const calibration = take(
      await runGpuCalibration(
        f.device as unknown as GPUDevice,
        limits,
        new AbortController().signal,
        () => time,
      ),
    );
    expect(calibration).toMatchObject({
      workload: 'u32-mix-v1',
      metric: 'submission-fence-wall',
      samples: 800,
      elapsedMs: 200,
      iterations: 800 * 16384 * 64,
      iterationsPerMs: 4194304,
    });
    expect(f.device.createBuffer).toHaveBeenCalledOnce();
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
    expect(f.pass.dispatchWorkgroups).toHaveBeenCalledTimes(800);
    expect(f.pass.dispatchWorkgroups.mock.calls.every(([groups]) => groups === 256)).toBe(true);
  });
  it('refuses invalid clocks and partial windows rather than publishing a fictitious speed', async () => {
    const f = fixture();
    expect(
      code(
        await runGpuCalibration(
          f.device as unknown as GPUDevice,
          limits,
          new AbortController().signal,
          () => NaN,
        ),
      ),
    ).toBe('invalid-input');
    expect(
      await runGpuCalibration(
        f.device as unknown as GPUDevice,
        limits,
        new AbortController().signal,
        () => 0,
      ),
    ).toMatchObject({
      ok: false,
      code: 'busy',
      detail: expect.stringContaining('elapsed=0ms, samples=8192, cap=8192'),
    });
    let time = 100;
    f.device.queue.onSubmittedWorkDone.mockImplementation(async () => {
      time -= 10;
    });
    expect(
      code(
        await runGpuCalibration(
          f.device as unknown as GPUDevice,
          limits,
          new AbortController().signal,
          () => time,
        ),
      ),
    ).toBe('faulted');
  });
  it('refuses scoped allocation and command errors and destroys scratch resources', async () => {
    const f = fixture();
    f.device.popErrorScope.mockResolvedValueOnce({ message: 'out of memory' } as GPUError);
    expect(
      code(
        await runGpuCalibration(
          f.device as unknown as GPUDevice,
          limits,
          new AbortController().signal,
          () => 0,
        ),
      ),
    ).toBe('faulted');
    expect(f.device.queue.submit).not.toHaveBeenCalled();
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
    const sample = fixture();
    sample.device.popErrorScope
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ message: 'invalid command' } as GPUError);
    expect(
      await runGpuCalibration(
        sample.device as unknown as GPUDevice,
        limits,
        new AbortController().signal,
        () => 0,
      ),
    ).toMatchObject({ ok: false, code: 'faulted', detail: 'invalid command' });
    expect(sample.buffer.destroy).toHaveBeenCalledOnce();
  });
  it('bounds a hung host wait and retains scratch until its real fence completes', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      fence = deferred<void>();
    f.device.queue.onSubmittedWorkDone.mockImplementation(() => fence.promise);
    const calibration = runGpuCalibration(
      f.device as unknown as GPUDevice,
      limits,
      new AbortController().signal,
      () => 0,
    );
    await vi.advanceTimersByTimeAsync(251);
    expect(code(await calibration)).toBe('busy');
    expect(f.buffer.destroy).not.toHaveBeenCalled();
    expect(f.device.popErrorScope.mock.calls.length).toBe(f.device.pushErrorScope.mock.calls.length);
    fence.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
  });
  it('blocks calibration retries while timed-out submitted scratch is draining', async () => {
    vi.useFakeTimers();
    const f = fixture(),
      fence = deferred<void>(),
      context = take(await GpuContext.create(f.gpu, options));
    f.device.queue.onSubmittedWorkDone.mockImplementationOnce(() => fence.promise);
    const calibration = context.calibrate({ now: () => 0 });
    await vi.advanceTimersByTimeAsync(251);
    expect(code(await calibration)).toBe('busy');
    expect(code(await context.calibrate())).toBe('busy');
    expect(f.device.createBuffer).toHaveBeenCalledOnce();
    expect(f.buffer.destroy).not.toHaveBeenCalled();
    fence.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
    let time = 0;
    f.device.queue.onSubmittedWorkDone.mockImplementation(async () => {
      time += 50;
    });
    expect(code(await context.calibrate({ now: () => time }))).toBe('success');
    expect(f.device.createBuffer).toHaveBeenCalledTimes(2);
    context.dispose();
  });
  it('holds scratch and rejects retries after external cancellation until the queue fence settles', async () => {
    const f = fixture(),
      fence = deferred<void>(),
      context = take(await GpuContext.create(f.gpu, options)),
      controller = new AbortController();
    f.device.queue.onSubmittedWorkDone.mockImplementationOnce(() => fence.promise);
    const calibration = context.calibrate({ signal: controller.signal, now: () => 0 });
    for (let tick = 0; tick < 12; tick++) await Promise.resolve();
    expect(f.device.queue.submit).toHaveBeenCalledOnce();
    controller.abort();
    expect(code(await calibration)).toBe('aborted');
    expect(f.buffer.destroy).not.toHaveBeenCalled();
    expect(code(await context.calibrate())).toBe('busy');
    fence.resolve();
    for (let tick = 0; tick < 8; tick++) await Promise.resolve();
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
    context.dispose();
  });
  it('retains submitted scratch until device loss if acquiring a fence throws synchronously', async () => {
    const f = fixture(),
      context = take(await GpuContext.create(f.gpu, options));
    f.device.queue.onSubmittedWorkDone.mockImplementationOnce(() => {
      throw Error('fence unavailable');
    });
    expect(code(await context.calibrate({ now: () => 0 }))).toBe('faulted');
    expect(f.device.queue.submit).toHaveBeenCalledOnce();
    expect(f.buffer.destroy).not.toHaveBeenCalled();
    expect(code(await context.calibrate())).toBe('busy');
    f.lost.resolve({ reason: 'unknown', message: 'teardown' } as GPUDeviceLostInfo);
    for (let tick = 0; tick < 8; tick++) await Promise.resolve();
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
  });
  it('refuses concurrent calibration and revokes the pending operation on loss', async () => {
    const f = fixture(),
      fence = deferred<void>(),
      context = take(await GpuContext.create(f.gpu, options));
    f.device.queue.onSubmittedWorkDone.mockImplementation(() => fence.promise);
    const calibration = context.calibrate({ now: () => 0 });
    expect(code(await context.calibrate())).toBe('busy');
    await Promise.resolve();
    f.lost.resolve({ reason: 'unknown', message: 'lost during calibration' } as GPUDeviceLostInfo);
    expect(code(await calibration)).toBe('device-lost');
    for (let tick = 0; tick < 8; tick++) await Promise.resolve();
    expect(f.buffer.destroy).toHaveBeenCalledOnce();
    fence.resolve();
  });
});
