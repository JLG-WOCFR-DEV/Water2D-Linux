import { refusal, success, type Result } from '../contracts/common';
import { GPU_CALIBRATION_MAX_SAMPLES, runGpuCalibration, type GpuCalibration } from './GpuCalibration';

export type GpuTier = 'S' | 'A' | 'B' | 'C';
export type GpuLimitName = Exclude<keyof GPUSupportedLimits, '__brand'>;
export type GpuLimits = Readonly<Partial<Record<GpuLimitName, number>>>;
export interface GpuRequirements {
  readonly features?: readonly string[];
  /** Maxima are lower bounds; min*Alignment values are upper bounds. */
  readonly limits?: GpuLimits;
}
export interface GpuTierProfile extends GpuRequirements {
  readonly tier: GpuTier;
  /** This threshold is specific to the calibration workload/version and wall-clock metric. */
  readonly minIterationsPerMs: number;
}
export interface GpuTierPolicy {
  readonly id: string;
  readonly profiles: readonly GpuTierProfile[];
}
export interface GpuCapabilities {
  readonly deviceGeneration: number;
  readonly adapterFeatures: readonly string[];
  readonly deviceFeatures: readonly string[];
  readonly adapterLimits: GpuLimits;
  readonly deviceLimits: GpuLimits;
  readonly info: Readonly<{
    vendor: string;
    architecture: string;
    device: string;
    description: string;
    fallback: boolean | null;
  }>;
  /** Browser-reported architecture; never inferred from the description or vendor. */
  readonly family: string | null;
  readonly trackedFeatures: Readonly<
    Record<
      'subgroups' | 'shader-f16' | 'timestamp-query' | 'immediates',
      Readonly<{ advertised: boolean; enabled: boolean }>
    >
  >;
  readonly qualification: 'unqualified';
}
export interface GpuContextOptions extends GpuRequirements {
  /** Owner chooses a monotonically increasing generation on recovery. */
  readonly deviceGeneration: number;
  readonly optionalFeatures?: readonly string[];
  readonly adapterOptions?: GPURequestAdapterOptions;
  readonly allowFallback?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}
export interface GpuContextStatus {
  readonly state: 'ready' | 'device-lost' | 'disposed';
  readonly deviceGeneration: number;
  readonly loss: Readonly<{ reason: string; message: string }> | null;
}

// WebIDL attributes can live on a non-enumerable prototype. A spread of limits is empty
// in real browsers. Missing/future values remain absent, never guessed from spec defaults.
const limitNames: readonly GpuLimitName[] = [
  'maxTextureDimension1D',
  'maxTextureDimension2D',
  'maxTextureDimension3D',
  'maxTextureArrayLayers',
  'maxBindGroups',
  'maxBindGroupsPlusVertexBuffers',
  'maxBindingsPerBindGroup',
  'maxDynamicUniformBuffersPerPipelineLayout',
  'maxDynamicStorageBuffersPerPipelineLayout',
  'maxSampledTexturesPerShaderStage',
  'maxSamplersPerShaderStage',
  'maxStorageBuffersPerShaderStage',
  'maxStorageBuffersInVertexStage',
  'maxStorageBuffersInFragmentStage',
  'maxStorageTexturesPerShaderStage',
  'maxStorageTexturesInVertexStage',
  'maxStorageTexturesInFragmentStage',
  'maxUniformBuffersPerShaderStage',
  'maxUniformBufferBindingSize',
  'maxStorageBufferBindingSize',
  'minUniformBufferOffsetAlignment',
  'minStorageBufferOffsetAlignment',
  'maxVertexBuffers',
  'maxBufferSize',
  'maxVertexAttributes',
  'maxVertexBufferArrayStride',
  'maxInterStageShaderVariables',
  'maxColorAttachments',
  'maxColorAttachmentBytesPerSample',
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupSizeZ',
  'maxComputeWorkgroupsPerDimension',
  'maxImmediateSize',
];
export function snapshotGpuLimits(limits: GPUSupportedLimits): GpuLimits {
  const snapshot: Partial<Record<GpuLimitName, number>> = {};
  for (const name of limitNames) {
    const value = limits[name];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) snapshot[name] = value;
  }
  return Object.freeze(snapshot);
}
const validFeatures = (features: readonly string[] | undefined): boolean =>
  features === undefined ||
  (Array.isArray(features) && features.every((feature) => typeof feature === 'string' && !!feature.trim()));
export function admitGpuRequirements(
  features: readonly string[],
  limits: GpuLimits,
  requirements: GpuRequirements,
): Result<void> {
  if (
    !requirements ||
    !validFeatures(requirements.features) ||
    (requirements.limits !== undefined &&
      (!requirements.limits || typeof requirements.limits !== 'object' || Array.isArray(requirements.limits)))
  ) {
    return refusal('invalid-input', 'Invalid GPU requirements');
  }
  for (const feature of requirements.features ?? []) {
    if (!features.includes(feature)) return refusal('unsupported', `GPU feature not enabled: ${feature}`);
  }
  for (const [key, required] of Object.entries(requirements.limits ?? {})) {
    if (!limitNames.includes(key as GpuLimitName) || !Number.isSafeInteger(required) || required < 0) {
      return refusal('invalid-input', `Invalid GPU limit: ${key}`);
    }
    const actual = limits[key as GpuLimitName];
    if (actual === undefined || (key.startsWith('min') ? actual > required : actual < required)) {
      return refusal(
        'unsupported',
        `GPU limit not admitted: ${key} (${actual ?? 'unavailable'} / ${required})`,
      );
    }
  }
  return success(undefined);
}

/** Policy is supplied explicitly until RF-12 has measured and reviewed portable tier cutoffs. */
export function admitGpuTier(
  capabilities: GpuCapabilities,
  calibration: GpuCalibration | null,
  policy: GpuTierPolicy,
): Result<GpuTier | null> {
  if (
    !policy ||
    typeof policy.id !== 'string' ||
    !policy.id.trim() ||
    !Array.isArray(policy.profiles) ||
    !policy.profiles.length
  ) {
    return refusal('invalid-input', 'Tier policy must have an ID and profiles');
  }
  const order: readonly GpuTier[] = ['S', 'A', 'B', 'C'];
  let previous = -1;
  for (const profile of policy.profiles) {
    if (!profile || typeof profile !== 'object') return refusal('invalid-input', 'Invalid tier profile');
    const rank = order.indexOf(profile.tier);
    if (rank <= previous || !Number.isFinite(profile.minIterationsPerMs) || profile.minIterationsPerMs < 0) {
      return refusal(
        'invalid-input',
        'Tier profiles must be unique and ordered S/A/B/C with finite thresholds',
      );
    }
    previous = rank;
    const admission = admitGpuRequirements(capabilities.deviceFeatures, capabilities.deviceLimits, profile);
    if (!admission.ok && admission.code === 'invalid-input') return admission;
  }
  // Zero/partial/expired observations do not become a calibration or a guessed C tier.
  if (
    !calibration ||
    calibration.workload !== 'u32-mix-v1' ||
    calibration.metric !== 'submission-fence-wall' ||
    calibration.deviceGeneration !== capabilities.deviceGeneration ||
    calibration.targetMs !== 200 ||
    !Number.isSafeInteger(calibration.samples) ||
    calibration.samples < 1 ||
    calibration.samples > GPU_CALIBRATION_MAX_SAMPLES ||
    !Number.isFinite(calibration.elapsedMs) ||
    calibration.elapsedMs < 200 ||
    calibration.elapsedMs > 250 ||
    calibration.nominalBufferBytes !== 65536 ||
    calibration.iterations !== calibration.samples * 16384 * 64 ||
    !Number.isFinite(calibration.iterationsPerMs) ||
    calibration.iterationsPerMs <= 0 ||
    Math.abs(calibration.iterationsPerMs * calibration.elapsedMs - calibration.iterations) >
      calibration.iterations * 1e-12
  )
    return success(null);
  for (const profile of policy.profiles) {
    if (
      admitGpuRequirements(capabilities.deviceFeatures, capabilities.deviceLimits, profile).ok &&
      calibration.iterationsPerMs >= profile.minIterationsPerMs
    )
      return success(profile.tier);
  }
  return success(null);
}

const errorDetail = (error: unknown): string =>
  error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error);

/** Owns one device lifetime. Recovery creates a new context, never resurrects old views. */
export class GpuContext {
  readonly capabilities: GpuCapabilities;
  readonly deviceGeneration: number;
  private state: GpuContextStatus['state'] = 'ready';
  private loss: GpuContextStatus['loss'] = null;
  private readonly terminal = new AbortController();
  private readonly listeners = new Set<(status: GpuContextStatus) => void>();
  private calibrationBusy = false;
  private readonly onError = (event: GPUUncapturedErrorEvent): void => {
    // Keep diagnostic errors separate from physical loss; failed allocations/pipelines
    // are handled transactionally by their owners, not reported as a lost device.
    this.lastError = event.error.message;
    this.errorRevision++;
  };
  private lastError: string | null = null;
  private errorRevision = 0;

  private constructor(
    readonly adapter: GPUAdapter,
    private readonly device: GPUDevice,
    generation: number,
  ) {
    this.deviceGeneration = generation;
    const advertised = Object.freeze([...adapter.features].sort()),
      enabled = Object.freeze([...device.features].sort());
    const info = adapter.info;
    this.capabilities = Object.freeze({
      deviceGeneration: generation,
      adapterFeatures: advertised,
      deviceFeatures: enabled,
      adapterLimits: snapshotGpuLimits(adapter.limits),
      deviceLimits: snapshotGpuLimits(device.limits),
      info: Object.freeze({
        vendor: info?.vendor ?? '',
        architecture: info?.architecture ?? '',
        device: info?.device ?? '',
        description: info?.description ?? '',
        fallback: typeof info?.isFallbackAdapter === 'boolean' ? info.isFallbackAdapter : null,
      }),
      family: info?.architecture || null,
      trackedFeatures: Object.freeze(
        Object.fromEntries(
          ['subgroups', 'shader-f16', 'timestamp-query', 'immediates'].map((feature) => [
            feature,
            Object.freeze({ advertised: advertised.includes(feature), enabled: enabled.includes(feature) }),
          ]),
        ) as GpuCapabilities['trackedFeatures'],
      ),
      qualification: 'unqualified',
    });
    device.addEventListener('uncapturederror', this.onError);
    void device.lost.then(
      (info) => this.finish('device-lost', { reason: info.reason, message: info.message }),
      (error) => this.finish('device-lost', { reason: 'unknown', message: errorDetail(error) }),
    );
  }

  static async create(
    gpu: Pick<GPU, 'requestAdapter'> | undefined,
    options: GpuContextOptions,
  ): Promise<Result<GpuContext>> {
    if (
      !options ||
      !Number.isSafeInteger(options.deviceGeneration) ||
      options.deviceGeneration < 1 ||
      !validFeatures(options.optionalFeatures) ||
      !Number.isFinite(options.timeoutMs ?? 5000) ||
      (options.timeoutMs ?? 5000) <= 0
    )
      return refusal('invalid-input', 'Invalid generation, features or timeout');
    const input = admitGpuRequirements(options.features ?? [], options.limits ?? {}, options);
    if (!input.ok && input.code === 'invalid-input') return input;
    if (options.signal?.aborted) return refusal('aborted', 'GPU context creation aborted');
    if (!gpu) return refusal('unsupported', 'WebGPU unavailable');
    let stopped = false;
    let candidate: GpuContext | undefined;
    let stop!: (result: Result<GpuContext>) => void;
    const interruption = new Promise<Result<GpuContext>>((resolve) => {
      stop = (result) => {
        stopped = true;
        resolve(result);
      };
    });
    const onAbort = (): void => stop(refusal('aborted', 'GPU context creation aborted'));
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(
      () => stop(refusal('busy', 'GPU context creation deadline exceeded')),
      options.timeoutMs ?? 5000,
    );
    // Snapshot caller-owned request records before the first await.
    const features = [...(options.features ?? [])],
      optional = [...(options.optionalFeatures ?? [])];
    const limits = { ...options.limits };
    const adapterOptions = { ...options.adapterOptions };
    const generation = options.deviceGeneration;
    const allowFallback = options.allowFallback === true;
    const operation = (async (): Promise<Result<GpuContext>> => {
      let owned: GPUDevice | undefined;
      try {
        const adapter = await gpu.requestAdapter(adapterOptions);
        if (stopped) return refusal('aborted', 'GPU context creation no longer active');
        if (!adapter) return refusal('unsupported', 'No WebGPU adapter');
        if (adapter.info?.isFallbackAdapter && !allowFallback)
          return refusal('unsupported', 'Fallback adapter refused');
        const admission = admitGpuRequirements([...adapter.features], snapshotGpuLimits(adapter.limits), {
          features,
          limits,
        });
        if (!admission.ok) return admission;
        const requested = [
          ...new Set([...features, ...optional.filter((feature) => [...adapter.features].includes(feature))]),
        ];
        owned = await adapter.requestDevice({
          requiredFeatures: requested as GPUFeatureName[],
          requiredLimits: limits,
        });
        if (stopped) {
          owned.destroy();
          return refusal('aborted', 'GPU context creation no longer active');
        }
        const context = new GpuContext(adapter, owned, generation);
        candidate = context;
        const deviceAdmission = context.admit({ features, limits });
        if (!deviceAdmission.ok) {
          context.dispose();
          return deviceAdmission;
        }
        return success(context);
      } catch (error) {
        owned?.destroy();
        return refusal('faulted', errorDetail(error));
      }
    })();
    try {
      const result = await Promise.race([operation, interruption]);
      if (!result.ok) candidate?.dispose();
      return result;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  status(): GpuContextStatus {
    return Object.freeze({ state: this.state, deviceGeneration: this.deviceGeneration, loss: this.loss });
  }
  diagnosticError(): string | null {
    return this.lastError;
  }
  readDevice(expectedGeneration = this.deviceGeneration): Result<GPUDevice> {
    if (this.state !== 'ready') return refusal(this.state, 'GPU context is terminal');
    if (expectedGeneration !== this.deviceGeneration) return refusal('stale', 'Device generation changed');
    return success(this.device);
  }
  admit(requirements: GpuRequirements): Result<void> {
    if (this.state !== 'ready') return refusal(this.state, 'GPU context is terminal');
    return admitGpuRequirements(
      this.capabilities.deviceFeatures,
      this.capabilities.deviceLimits,
      requirements,
    );
  }
  /** Terminal notification synchronously revokes dependent cache/pool/backend owners. */
  onTerminal(listener: (status: GpuContextStatus) => void): () => void {
    if (this.state !== 'ready') listener(this.status());
    else this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  /** Run exclusively during startup: no other owner may manipulate this device's error scopes. */
  async calibrate(
    options: { signal?: AbortSignal; now?: () => number } = {},
  ): Promise<Result<GpuCalibration>> {
    const device = this.readDevice();
    if (!device.ok) return device;
    if (this.calibrationBusy)
      return refusal('busy', 'GPU calibration is running or draining submitted scratch');
    this.calibrationBusy = true;
    const errorsBefore = this.errorRevision;
    let pendingDrain = false;
    try {
      const result = await runGpuCalibration(
        device.value,
        this.capabilities.deviceLimits,
        AbortSignal.any([this.terminal.signal, ...(options.signal ? [options.signal] : [])]),
        options.now,
        this.deviceGeneration,
        (drain) => {
          pendingDrain = true;
          void drain.then(
            () => {
              pendingDrain = false;
              this.calibrationBusy = false;
            },
            () => {
              pendingDrain = false;
              this.calibrationBusy = false;
            },
          );
        },
      );
      // Loss/disposal wins over a completed observation from the previous lifetime.
      if (this.state !== 'ready')
        return refusal(this.state, 'GPU context became terminal during calibration');
      return this.errorRevision === errorsBefore
        ? result
        : refusal('faulted', this.lastError ?? 'Uncaptured calibration error');
    } finally {
      if (!pendingDrain) this.calibrationBusy = false;
    }
  }
  dispose(): void {
    if (this.state !== 'ready') return;
    this.finish('disposed');
    this.device.destroy();
  }
  private finish(state: 'device-lost' | 'disposed', loss: GpuContextStatus['loss'] = null): void {
    if (this.state !== 'ready') return;
    this.state = state;
    this.loss = loss && Object.freeze(loss);
    this.device.removeEventListener('uncapturederror', this.onError);
    this.terminal.abort();
    const status = this.status();
    for (const listener of this.listeners) {
      try {
        listener(status);
      } catch {
        /* A consumer cannot prevent other owners being revoked. */
      }
    }
    this.listeners.clear();
  }
}
