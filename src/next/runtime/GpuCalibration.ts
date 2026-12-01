import source from './calibration.wgsl?raw';
import { refusal, success, type Result } from '../contracts/common';
import type { GpuLimitName, GpuLimits } from './GpuContext';

/** Guards a frozen/injected clock, rather than ranking device performance. The old
 * 512 cap exhausted before 200ms on the observed Apple Metal-3 startup smoke. */
export const GPU_CALIBRATION_MAX_SAMPLES = 8192;

export interface GpuCalibration {
  readonly deviceGeneration: number;
  readonly workload: 'u32-mix-v1';
  readonly metric: 'submission-fence-wall';
  readonly samples: number;
  readonly targetMs: 200;
  readonly elapsedMs: number;
  readonly iterations: number;
  readonly iterationsPerMs: number;
  readonly nominalBufferBytes: 65536;
}
const requirements = {
  limits: {
    maxBufferSize: 65536,
    maxStorageBufferBindingSize: 65536,
    maxStorageBuffersPerShaderStage: 1,
    maxComputeInvocationsPerWorkgroup: 64,
    maxComputeWorkgroupSizeX: 64,
    maxComputeWorkgroupsPerDimension: 256,
  },
} as const;
const iterationsPerSample = 16384 * 64;

/** A tiny startup observation, not a benchmark or isolated/exclusive GPU timing.
 * Preparation has a 2s deadline. Sampling targets 200ms with at most 8192 sequential
 * submissions and a 50ms allowance for the final fence. An over-budget/hung sample
 * is refused, rather than treated as a slow qualifying result. */
export async function runGpuCalibration(
  device: GPUDevice,
  limits: GpuLimits,
  signal: AbortSignal,
  now: () => number = () => performance.now(),
  deviceGeneration = 1,
  onPendingDrain?: (drain: Promise<void>) => void,
): Promise<Result<GpuCalibration>> {
  if (!Number.isSafeInteger(deviceGeneration) || deviceGeneration < 1)
    return refusal('invalid-input', 'Invalid calibration generation');
  for (const [name, minimum] of Object.entries(requirements.limits)) {
    const actual = limits[name as GpuLimitName];
    if (actual === undefined || !Number.isSafeInteger(actual) || actual < minimum) {
      return refusal('unsupported', `Calibration limit not admitted: ${name}`);
    }
  }
  if (signal.aborted) return refusal('aborted', 'GPU calibration aborted');
  let buffer: GPUBuffer | undefined;
  let pendingFence: Promise<void> | null = null;
  let scopes = 0;
  const wait = async <T>(operation: Promise<T>, timeoutMs: number): Promise<T> => {
    if (signal.aborted) {
      void operation.catch(() => undefined);
      throw Error('aborted');
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort!: () => void;
    const interruption = new Promise<never>((_, reject) => {
      onAbort = () => reject(Error('aborted'));
      signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => reject(Error('deadline')), timeoutMs);
    });
    try {
      return await Promise.race([operation, interruption]);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  };
  const check = (): void => {
    if (signal.aborted) throw Error('aborted');
  };
  try {
    // Calibration owns exactly one nominal 64KiB buffer. No ResourcePool budget is
    // silently spent; the caller must reserve this startup footprint before running.
    device.pushErrorScope('internal');
    scopes++;
    device.pushErrorScope('out-of-memory');
    scopes++;
    device.pushErrorScope('validation');
    scopes++;
    const prepareStart = now();
    if (!Number.isFinite(prepareStart)) return refusal('invalid-input', 'Calibration clock is nonfinite');
    buffer = device.createBuffer({ label: 'next calibration u32-mix-v1', size: 65536, usage: 0x80 });
    const module = device.createShaderModule({ label: 'next calibration u32-mix-v1', code: source });
    const pipeline = await wait(
      device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } }),
      2000,
    );
    check();
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer } }],
    });
    const errors: (GPUError | null)[] = [];
    while (scopes > 0) {
      scopes--;
      errors.push(await wait(device.popErrorScope(), Math.max(1, 2000 - (now() - prepareStart))));
      check();
    }
    if (errors.some(Boolean))
      return refusal(
        'faulted',
        errors
          .filter(Boolean)
          .map((error) => error!.message)
          .join('; '),
      );
    const start = now();
    let previous = start,
      samples = 0;
    if (!Number.isFinite(start) || start - prepareStart > 2000)
      return refusal('busy', 'Calibration preparation deadline exceeded');
    do {
      check();
      device.pushErrorScope('validation');
      scopes++;
      const encoder = device.createCommandEncoder({ label: 'next calibration sample' });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(256);
      pass.end();
      device.queue.submit([encoder.finish()]);
      // If the fence API itself throws after submission, only device teardown can
      // prove that this work no longer uses scratch; do not free it speculatively.
      pendingFence = device.lost.then(
        () => undefined,
        () => undefined,
      );
      const fence = device.queue.onSubmittedWorkDone();
      pendingFence = fence;
      void fence.then(
        () => {
          if (pendingFence === fence) pendingFence = null;
        },
        () => {
          if (pendingFence === fence) pendingFence = null;
        },
      );
      await wait(fence, Math.max(1, 250 - (previous - start)));
      check();
      scopes--;
      const error = await wait(device.popErrorScope(), Math.max(1, 250 - (now() - start)));
      check();
      if (error) return refusal('faulted', error.message);
      const current = now();
      if (!Number.isFinite(current) || current < previous)
        return refusal('faulted', 'Calibration clock must be finite and monotonic');
      previous = current;
      samples++;
    } while (previous - start < 200 && samples < GPU_CALIBRATION_MAX_SAMPLES);
    const elapsedMs = previous - start;
    if (elapsedMs < 200 || elapsedMs > 250)
      return refusal(
        'busy',
        `Calibration did not complete its bounded sample window: elapsed=${elapsedMs}ms, samples=${samples}, cap=${GPU_CALIBRATION_MAX_SAMPLES}, target=200..250ms`,
      );
    return success(
      Object.freeze({
        deviceGeneration,
        workload: 'u32-mix-v1',
        metric: 'submission-fence-wall',
        samples,
        targetMs: 200,
        elapsedMs,
        iterations: samples * iterationsPerSample,
        iterationsPerMs: (samples * iterationsPerSample) / elapsedMs,
        nominalBufferBytes: 65536,
      }),
    );
  } catch (error) {
    return signal.aborted
      ? refusal('aborted', 'GPU calibration aborted')
      : error instanceof Error && error.message === 'deadline'
        ? refusal('busy', 'GPU calibration deadline exceeded')
        : refusal('faulted', error instanceof Error ? error.message : String(error));
  } finally {
    // Pops execute synchronously even if their promises settle after cancellation.
    // They cannot consume a later owner's scope, and no mapped region is retained.
    while (scopes > 0) {
      scopes--;
      try {
        void device.popErrorScope().catch(() => undefined);
      } catch {
        /* Device is terminal. */
      }
    }
    if (pendingFence && buffer) {
      // A cancelled host wait is not a completed GPU submission. Retain the exact
      // scratch allocation and its reservation until the real fence or device loss.
      const retired = buffer;
      const drained = Promise.race([
        pendingFence.then(
          () => undefined,
          () => undefined,
        ),
        device.lost.then(
          () => undefined,
          () => undefined,
        ),
      ]).then(() => {
        retired.destroy();
      });
      try {
        onPendingDrain?.(drained);
      } catch {
        /* Consumer cannot prevent deferred cleanup. */
      }
      void drained;
    } else buffer?.destroy();
  }
}
