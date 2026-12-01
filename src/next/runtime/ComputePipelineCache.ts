import { refusal, success, type Result } from '../contracts/common';

export interface ComputePipelineRequest {
  readonly source: string;
  readonly entryPoint: string;
  readonly constants?: Readonly<Record<string, number>>;
  readonly layout?: GPUPipelineLayout | 'auto';
  /** Diagnostic only; labels do not change pipeline identity. */
  readonly label?: string;
}

export interface ComputePipelineCacheStats {
  readonly state: 'open' | 'disposed' | 'device-lost';
  readonly requests: number;
  readonly cacheHits: number;
  readonly compilations: number;
  readonly failures: number;
  readonly pending: number;
  readonly ready: number;
  /** CPU elapsed compilation time; neither GPU timing nor device qualification. */
  readonly totalCompileMilliseconds: number;
}

type CompilerDevice = Pick<GPUDevice, 'createShaderModule' | 'createComputePipelineAsync' | 'lost'>;
type Prepared = { readonly key: string; readonly request: ComputePipelineRequest };
const errorDetail = (error: unknown): string =>
  error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message
    : String(error);

/** One cache per device. Explicit layouts use object identity; keys are lossless, not hashes.
 * This owns pipeline references only, not buffers, error-scope stacks or GPU submissions.
 */
export class ComputePipelineCache {
  private state: ComputePipelineCacheStats['state'] = 'open';
  private entries = new Map<string, Promise<Result<GPUComputePipeline>>>();
  private ready = new Set<string>();
  private layouts = new WeakMap<GPUPipelineLayout, number>();
  private nextLayoutId = 1;
  private requests = 0;
  private cacheHits = 0;
  private compilations = 0;
  private failures = 0;
  private pending = 0;
  private totalCompileMilliseconds = 0;
  private terminalWaiters = new Set<(result: Result<never>) => void>();

  constructor(
    private readonly device: CompilerDevice,
    private readonly now: () => number = () => performance.now(),
  ) {
    void device.lost.then(
      () => this.close('device-lost'),
      () => this.close('device-lost'),
    );
  }

  get(request: ComputePipelineRequest): Promise<Result<GPUComputePipeline>> {
    this.requests++;
    if (this.state !== 'open') return Promise.resolve(refusal(this.state, 'Pipeline cache is terminal'));
    const prepared = this.prepare(request);
    if (!prepared.ok) return Promise.resolve(prepared);
    const { key, request: snapshot } = prepared.value;
    const existing = this.entries.get(key);
    if (existing) {
      this.cacheHits++;
      return existing;
    }

    // Defer the GPU calls until the shared promise is installed, including synchronous failures.
    const compilation = Promise.resolve().then(async (): Promise<Result<GPUComputePipeline>> => {
      if (this.state !== 'open') return refusal(this.state, 'Pipeline cache is terminal');
      this.pending++;
      this.compilations++;
      const started = this.now();
      try {
        const module = this.device.createShaderModule({ code: snapshot.source, label: snapshot.label });
        const pipeline = await this.device.createComputePipelineAsync({
          label: snapshot.label,
          layout: snapshot.layout ?? 'auto',
          compute: { module, entryPoint: snapshot.entryPoint, constants: snapshot.constants },
        });
        if (this.state !== 'open') return refusal(this.state, 'Compilation completed after cache closure');
        this.ready.add(key);
        return success(pipeline);
      } catch (error) {
        this.failures++;
        if (this.state !== 'open') return refusal(this.state, 'Compilation failed after cache closure');
        return refusal('faulted', errorDetail(error));
      } finally {
        this.pending--;
        this.totalCompileMilliseconds += Math.max(0, this.now() - started);
      }
    });
    // A lost device may leave the driver's compilation promise unresolved. Callers still finish.
    const raced = new Promise<Result<GPUComputePipeline>>((resolve) => {
      const notify = (result: Result<never>) => resolve(result);
      this.terminalWaiters.add(notify);
      void compilation.then((value) => {
        this.terminalWaiters.delete(notify);
        resolve(value);
      });
    });
    const result = raced.then((value) => {
      if (this.state !== 'open') value = refusal(this.state, 'Pipeline cache is terminal');
      if (!value.ok && this.entries.get(key) === result) this.entries.delete(key);
      return value;
    });
    this.entries.set(key, result);
    return result;
  }

  /** Compile bounded batches, yielding to the host between them. Stops on the first refused batch. */
  async warm(
    requests: readonly ComputePipelineRequest[],
    options: {
      readonly batchSize?: number;
      readonly yieldToHost?: () => Promise<void>;
    } = {},
  ): Promise<Result<readonly GPUComputePipeline[]>> {
    const batchSize = options.batchSize ?? 1;
    if (!Number.isSafeInteger(batchSize) || batchSize < 1)
      return refusal('invalid-input', 'Invalid warmup batch size');
    if (this.state !== 'open') return refusal(this.state, 'Pipeline cache is terminal');
    const output: GPUComputePipeline[] = [];
    const yieldToHost = options.yieldToHost ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    for (let index = 0; index < requests.length; index += batchSize) {
      const batch = await Promise.all(
        requests.slice(index, index + batchSize).map((request) => this.get(request)),
      );
      for (const result of batch) {
        if (!result.ok) return result;
        output.push(result.value);
      }
      if (index + batchSize < requests.length) {
        try {
          await yieldToHost();
        } catch (error) {
          return refusal('faulted', errorDetail(error));
        }
      }
    }
    if (this.state !== 'open') return refusal(this.state, 'Pipeline cache is terminal');
    return success(Object.freeze(output));
  }

  stats(): ComputePipelineCacheStats {
    return Object.freeze({
      state: this.state,
      requests: this.requests,
      cacheHits: this.cacheHits,
      compilations: this.compilations,
      failures: this.failures,
      pending: this.pending,
      ready: this.ready.size,
      totalCompileMilliseconds: this.totalCompileMilliseconds,
    });
  }

  dispose(): void {
    this.close('disposed');
  }

  private close(reason: 'disposed' | 'device-lost'): void {
    if (this.state !== 'open') return;
    this.state = reason;
    this.entries.clear();
    this.ready.clear();
    this.layouts = new WeakMap();
    for (const notify of this.terminalWaiters) notify(refusal(reason, 'Pipeline cache is terminal'));
    this.terminalWaiters.clear();
  }

  private prepare(request: ComputePipelineRequest): Result<Prepared> {
    if (
      !request ||
      typeof request.source !== 'string' ||
      !request.source.trim() ||
      typeof request.entryPoint !== 'string' ||
      !request.entryPoint.trim() ||
      (request.label !== undefined && typeof request.label !== 'string')
    ) {
      return refusal('invalid-input', 'Source and entry point must be nonempty strings');
    }
    const constants = request.constants;
    if (
      constants !== undefined &&
      (!constants || typeof constants !== 'object' || Array.isArray(constants))
    ) {
      return refusal('invalid-input', 'Pipeline constants must be a record');
    }
    const overrides = Object.entries(constants ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (overrides.some(([name, value]) => !name || typeof value !== 'number' || !Number.isFinite(value))) {
      return refusal('invalid-input', 'Pipeline constants must be finite numbers');
    }
    const layout = request.layout ?? 'auto';
    let layoutId = 0;
    if (layout !== 'auto') {
      if (!layout || typeof layout !== 'object') return refusal('invalid-input', 'Invalid pipeline layout');
      const existing = this.layouts.get(layout);
      layoutId = existing ?? this.nextLayoutId++;
      if (existing === undefined) this.layouts.set(layout, layoutId);
    }
    // JSON alone would collapse -0 into 0. Preserve the exact numeric override value.
    const key = JSON.stringify([
      request.source,
      request.entryPoint,
      layoutId,
      overrides.map(([name, value]) => [name, Object.is(value, -0) ? '-0' : String(value)]),
    ]);
    return success({
      key,
      request: {
        source: request.source,
        entryPoint: request.entryPoint,
        layout,
        constants: Object.freeze(Object.fromEntries(overrides)),
        label: request.label,
      },
    });
  }
}
