import { refusal, success, type Result } from '../contracts/common';

export type PoolRequest =
  | { readonly kind: 'buffer'; readonly descriptor: GPUBufferDescriptor }
  | { readonly kind: 'texture'; readonly descriptor: GPUTextureDescriptor; readonly transientKey?: string };
export interface PoolLease<T extends GPUBuffer | GPUTexture> {
  read(): Result<T>;
  /** Idempotent. A retired resource stays alive until this call. Until submission fences are
   * integrated, callers must release only after all GPU work using the resource completes. */
  release(): void;
}
export interface PoolBudget {
  /** Steady-state ceiling after committed retirements eventually release their leases. */
  readonly residentBytes: number;
  /** Physical coexistence ceiling, including old leases and candidates under validation. */
  readonly peakBytes: number;
}
export interface PoolStats {
  readonly state: 'open' | 'disposed' | 'device-lost';
  /** All physically live resources, including idle textures and retired borrowed resources. */
  readonly residentBytes: number;
  /** Bytes admitted for the current transaction before any GPU allocation. */
  readonly reservedBytes: number;
  /** High-water mark of live plus reserved nominal bytes; may include a failed candidate. */
  readonly peakBytes: number;
  readonly resources: number;
  readonly idleTextures: number;
  /** Physically live retired resources awaiting their final lease release. */
  readonly retiredBytes: number;
  readonly activeLeases: number;
  readonly pending: number;
}

type PoolDevice = Pick<
  GPUDevice,
  'createBuffer' | 'createTexture' | 'pushErrorScope' | 'popErrorScope' | 'lost'
>;
type Owned = {
  resource: GPUBuffer | GPUTexture;
  bytes: number;
  kind: PoolRequest['kind'];
  key?: string;
  signature?: string;
  idle: boolean;
  retired: boolean;
  destroyed: boolean;
  lease?: object;
};
type Pending = { resources: Owned[]; bytes: number; reserved: boolean };
const formatBytes: Readonly<Record<string, number>> = Object.freeze({
  r8unorm: 1,
  r8snorm: 1,
  r8uint: 1,
  r8sint: 1,
  r16uint: 2,
  r16sint: 2,
  r16float: 2,
  rg8unorm: 2,
  rg8snorm: 2,
  rg8uint: 2,
  rg8sint: 2,
  r32uint: 4,
  r32sint: 4,
  r32float: 4,
  rg16uint: 4,
  rg16sint: 4,
  rg16float: 4,
  rgba8unorm: 4,
  'rgba8unorm-srgb': 4,
  rgba8snorm: 4,
  rgba8uint: 4,
  rgba8sint: 4,
  bgra8unorm: 4,
  'bgra8unorm-srgb': 4,
  rg32uint: 8,
  rg32sint: 8,
  rg32float: 8,
  rgba16uint: 8,
  rgba16sint: 8,
  rgba16float: 8,
  rgba32uint: 16,
  rgba32sint: 16,
  rgba32float: 16,
});
const validBytes = (value: number): boolean => Number.isSafeInteger(value) && value > 0;
const detail = (error: unknown): string =>
  error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message
    : String(error);

function texturePlan(descriptor: GPUTextureDescriptor): Result<{ bytes: number; signature: string }> {
  const texelBytes = formatBytes[descriptor?.format];
  if (!texelBytes) return refusal('unsupported', 'Texture format has no nominal byte accounting');
  const extent = descriptor.size;
  if (!extent || (typeof extent !== 'object' && !Array.isArray(extent))) {
    return refusal('invalid-input', 'Missing texture extent');
  }
  const size = Array.isArray(extent)
    ? [extent[0], extent[1] ?? 1, extent[2] ?? 1]
    : [extent.width, extent.height ?? 1, extent.depthOrArrayLayers ?? 1];
  const [width, height, depth] = size;
  const dimension = descriptor.dimension ?? '2d';
  const mipLevels = descriptor.mipLevelCount ?? 1;
  const samples = descriptor.sampleCount ?? 1;
  if (
    ![width, height, depth, mipLevels, samples, descriptor.usage].every(validBytes) ||
    (dimension !== '2d' && dimension !== '3d') ||
    (dimension === '3d' && samples !== 1) ||
    mipLevels > Math.floor(Math.log2(Math.max(width, height, dimension === '3d' ? depth : 1))) + 1
  ) {
    return refusal('invalid-input', 'Invalid texture dimensions, mips, samples or usage');
  }
  let bytes = 0;
  for (let level = 0; level < mipLevels; level++) {
    bytes +=
      Math.max(1, Math.floor(width / 2 ** level)) *
      Math.max(1, Math.floor(height / 2 ** level)) *
      (dimension === '3d' ? Math.max(1, Math.floor(depth / 2 ** level)) : depth) *
      samples *
      texelBytes;
    if (!Number.isSafeInteger(bytes)) return refusal('overflow', 'Texture byte count overflow');
  }
  return success({
    bytes,
    signature: JSON.stringify([
      dimension,
      width,
      height,
      depth,
      mipLevels,
      samples,
      descriptor.format,
      descriptor.usage,
      descriptor.viewFormats ?? [],
    ]),
  });
}

function requestPlan(request: PoolRequest): Result<{ bytes: number; signature?: string }> {
  if (!request || !request.descriptor) return refusal('invalid-input', 'Missing resource descriptor');
  if (request.kind === 'buffer') {
    const { size, usage } = request.descriptor;
    return validBytes(size) && validBytes(usage)
      ? success({ bytes: size })
      : refusal('invalid-input', 'Invalid buffer size or usage');
  }
  if (request.kind === 'texture') {
    if (request.transientKey !== undefined && (!request.transientKey || !request.transientKey.trim())) {
      return refusal('invalid-input', 'Transient key must be nonempty');
    }
    return texturePlan(request.descriptor);
  }
  return refusal('invalid-input', 'Unknown resource kind');
}

/** Nominal GPU byte accounting; callers must budget driver overhead separately. One pool owns one device. */
export class ResourcePool {
  private state: PoolStats['state'] = 'open';
  private records = new Set<Owned>();
  private leaseRecords = new WeakMap<object, Owned>();
  private pending: Pending | null = null;
  private residentBytes = 0;
  private reservedBytes = 0;
  private peakBytes = 0;
  private activeLeases = 0;
  private terminalWaiters = new Set<(result: Result<never>) => void>();

  constructor(
    private readonly device: PoolDevice,
    private readonly budget: PoolBudget,
  ) {
    if (
      !Number.isSafeInteger(budget.residentBytes) ||
      budget.residentBytes < 0 ||
      !Number.isSafeInteger(budget.peakBytes) ||
      budget.peakBytes < budget.residentBytes
    ) {
      throw new Error('Invalid resource pool budget');
    }
    void device.lost.then(
      () => this.close('device-lost'),
      () => this.close('device-lost'),
    );
  }

  /** A replacement checks final steady residency and transition peak before GPU allocation.
   * Committed retirements revoke reads but keep old resources charged and alive until release(). */
  create(
    requests: readonly PoolRequest[],
    options: {
      readonly retire?: readonly PoolLease<GPUBuffer | GPUTexture>[];
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<Result<readonly PoolLease<GPUBuffer | GPUTexture>[]>> {
    if (this.state !== 'open') return Promise.resolve(refusal(this.state, 'Resource pool is terminal'));
    if (this.pending) return Promise.resolve(refusal('busy', 'Resource transaction already pending'));
    if (options.signal?.aborted) return Promise.resolve(refusal('aborted', 'Resource transaction aborted'));
    if (!Array.isArray(requests) || requests.length === 0)
      return Promise.resolve(refusal('invalid-input', 'No resources requested'));
    const plans: { bytes: number; signature?: string }[] = [];
    let candidateBytes = 0;
    for (const request of requests) {
      const plan = requestPlan(request);
      if (!plan.ok) return Promise.resolve(plan);
      candidateBytes += plan.value.bytes;
      if (!Number.isSafeInteger(candidateBytes))
        return Promise.resolve(refusal('overflow', 'Transaction byte count overflow'));
      plans.push(plan.value);
    }
    const retired = new Set<Owned>();
    for (const lease of options.retire ?? []) {
      const record = lease && typeof lease === 'object' ? this.leaseRecords.get(lease) : undefined;
      if (!record || record.destroyed || record.retired || record.lease !== lease || retired.has(record)) {
        return Promise.resolve(
          refusal('invalid-input', 'Retirement requires distinct live leases from this pool'),
        );
      }
      retired.add(record);
    }
    const transientSignatures = new Map<string, string>();
    for (const record of this.records) {
      if (record.key && !record.retired && !retired.has(record)) {
        transientSignatures.set(record.key, record.signature!);
      }
    }
    for (let index = 0; index < requests.length; index++) {
      const request = requests[index];
      if (request.kind !== 'texture' || !request.transientKey) continue;
      const signature = plans[index].signature!;
      const existing = transientSignatures.get(request.transientKey);
      if (existing !== undefined && existing !== signature) {
        return Promise.resolve(refusal('invalid-input', 'Transient key has a different texture descriptor'));
      }
      transientSignatures.set(request.transientKey, signature);
    }
    // A live lease keeps its old allocation resident throughout the transition. Retiring it
    // happens at commit, so peak always includes both old and candidate allocations.
    const alreadyRetiredBytes = [...this.records].reduce(
      (sum, record) => sum + (record.retired ? record.bytes : 0),
      0,
    );
    const newlyRetiredBytes = [...retired].reduce((sum, record) => sum + record.bytes, 0);
    if (
      this.residentBytes - alreadyRetiredBytes - newlyRetiredBytes + candidateBytes >
        this.budget.residentBytes ||
      this.residentBytes + candidateBytes > this.budget.peakBytes
    ) {
      return Promise.resolve(refusal('budget', 'Resident or transition peak budget exceeded'));
    }
    const pending: Pending = { resources: [], bytes: candidateBytes, reserved: true };
    this.pending = pending;
    this.reservedBytes += candidateBytes;
    this.peakBytes = Math.max(this.peakBytes, this.residentBytes + this.reservedBytes);
    const work = this.allocate(requests, plans, retired, pending, options.signal);
    return new Promise((resolve) => {
      const terminal = (result: Result<never>) => resolve(result);
      this.terminalWaiters.add(terminal);
      void work.then((result) => {
        this.terminalWaiters.delete(terminal);
        resolve(result);
      });
    });
  }

  /** Reuse idle physical slots and admit all missing slots in one allocation
   * transaction. Distinct in-flight frames never share a leased texture. */
  async acquireTransientTextures(
    requests: readonly { readonly key: string; readonly descriptor: GPUTextureDescriptor }[],
    options: { readonly signal?: AbortSignal } = {},
  ): Promise<Result<readonly PoolLease<GPUTexture>[]>> {
    if (this.state !== 'open') return refusal(this.state, 'Resource pool is terminal');
    if (this.pending) return refusal('busy', 'Resource transaction already pending');
    if (options.signal?.aborted) return refusal('aborted', 'Transient acquisition aborted');
    if (!Array.isArray(requests) || !requests.length)
      return refusal('invalid-input', 'No transient textures requested');
    const signatures = new Map<string, string>();
    const planned: { key: string; descriptor: GPUTextureDescriptor; signature: string }[] = [];
    for (const request of requests) {
      const normalized: PoolRequest = {
        kind: 'texture',
        transientKey: request?.key,
        descriptor: request?.descriptor,
      };
      const plan = requestPlan(normalized);
      if (!plan.ok) return plan;
      const existing = signatures.get(request.key);
      if (existing !== undefined && existing !== plan.value.signature) {
        return refusal('invalid-input', 'Transient key has a different texture descriptor');
      }
      signatures.set(request.key, plan.value.signature!);
      planned.push({ key: request.key, descriptor: request.descriptor, signature: plan.value.signature! });
    }
    const selected = new Set<Owned>();
    const leases: (PoolLease<GPUTexture> | undefined)[] = new Array(requests.length);
    const missing: PoolRequest[] = [],
      missingIndices: number[] = [];
    for (const [index, request] of planned.entries()) {
      const records = [...this.records].filter((record) => record.key === request.key && !record.retired);
      if (records.some((record) => record.signature !== request.signature)) {
        for (const lease of leases) lease?.release();
        return refusal('invalid-input', 'Transient key has a different texture descriptor');
      }
      const idle = records.find((record) => record.idle && !selected.has(record));
      if (idle) {
        selected.add(idle);
        idle.idle = false;
        leases[index] = this.lease(idle) as PoolLease<GPUTexture>;
      } else {
        missing.push({ kind: 'texture', descriptor: request.descriptor, transientKey: request.key });
        missingIndices.push(index);
      }
    }
    const allocated = missing.length
      ? await this.create(missing, options)
      : success([] as readonly PoolLease<GPUBuffer | GPUTexture>[]);
    if (!allocated.ok) {
      for (const lease of leases) lease?.release();
      return allocated;
    }
    for (const [index, position] of missingIndices.entries()) {
      leases[position] = allocated.value[index] as PoolLease<GPUTexture>;
    }
    if (this.state !== 'open' || options.signal?.aborted) {
      for (const lease of leases) lease?.release();
      return refusal(
        this.state !== 'open' ? this.state : 'aborted',
        'Transient acquisition became unavailable',
      );
    }
    return success(Object.freeze(leases as PoolLease<GPUTexture>[]));
  }

  async acquireTransientTexture(
    key: string,
    descriptor: GPUTextureDescriptor,
  ): Promise<Result<PoolLease<GPUTexture>>> {
    if (this.state !== 'open') return refusal(this.state, 'Resource pool is terminal');
    if (this.pending) return refusal('busy', 'Resource transaction already pending');
    const request: PoolRequest = { kind: 'texture', transientKey: key, descriptor };
    const plan = requestPlan(request);
    if (!plan.ok) return plan;
    for (const record of this.records) {
      if (record.key !== key || record.retired) continue;
      if (record.signature !== plan.value.signature)
        return refusal('invalid-input', 'Transient key has a different texture descriptor');
      if (record.idle) {
        record.idle = false;
        return success(this.lease(record) as PoolLease<GPUTexture>);
      }
    }
    const result = await this.create([request]);
    return result.ok ? success(result.value[0] as PoolLease<GPUTexture>) : result;
  }

  trimTransient(): number {
    let count = 0;
    for (const record of [...this.records])
      if (record.idle) {
        this.destroy(record);
        count++;
      }
    return count;
  }

  stats(): PoolStats {
    return Object.freeze({
      state: this.state,
      residentBytes: this.residentBytes,
      reservedBytes: this.reservedBytes,
      peakBytes: this.peakBytes,
      resources: this.records.size,
      idleTextures: [...this.records].filter((record) => record.idle).length,
      retiredBytes: [...this.records].reduce((sum, record) => sum + (record.retired ? record.bytes : 0), 0),
      activeLeases: this.activeLeases,
      pending: Number(this.pending !== null),
    });
  }

  dispose(): void {
    this.close('disposed');
  }

  private async allocate(
    requests: readonly PoolRequest[],
    plans: readonly { bytes: number; signature?: string }[],
    retired: ReadonlySet<Owned>,
    pending: Pending,
    signal?: AbortSignal,
  ): Promise<Result<readonly PoolLease<GPUBuffer | GPUTexture>[]>> {
    let scopes = 0;
    let failure: Result<never> | null = null;
    try {
      for (const filter of ['out-of-memory', 'validation', 'internal'] as const) {
        this.device.pushErrorScope(filter);
        scopes++;
      }
      for (let index = 0; index < requests.length; index++) {
        if (this.state !== 'open' || signal?.aborted) break;
        const request = requests[index],
          plan = plans[index];
        const resource =
          request.kind === 'buffer'
            ? this.device.createBuffer(request.descriptor)
            : this.device.createTexture(request.descriptor);
        pending.resources.push({
          resource,
          bytes: plan.bytes,
          kind: request.kind,
          key: request.kind === 'texture' ? request.transientKey : undefined,
          signature: plan.signature,
          idle: false,
          retired: false,
          destroyed: false,
        });
      }
    } catch (error) {
      failure = refusal('faulted', detail(error));
    }
    // Pop every scope synchronously before yielding: WebGPU error scopes are device-global,
    // so an unrelated GPU call must never enter this transaction's scopes while we wait.
    const pops: Promise<GPUError | null>[] = [];
    for (let index = 0; index < scopes; index++) {
      try {
        pops.push(this.device.popErrorScope());
      } catch (error) {
        if (!failure) failure = refusal('faulted', detail(error));
      }
    }
    for (const result of await Promise.allSettled(pops)) {
      if (result.status === 'fulfilled' && result.value && !failure)
        failure = refusal('faulted', detail(result.value));
      if (result.status === 'rejected' && !failure) failure = refusal('faulted', detail(result.reason));
    }
    if (this.pending !== pending || this.state !== 'open')
      return refusal(this.state === 'open' ? 'stale' : this.state, 'Resource pool closed during allocation');
    if (signal?.aborted) failure = refusal('aborted', 'Resource transaction aborted');
    if (pending.resources.length !== requests.length && !failure)
      failure = refusal('faulted', 'Incomplete resource allocation');
    this.releaseReservation(pending);
    if (failure) {
      for (const record of pending.resources.reverse()) this.destroy(record);
      return failure;
    }
    for (const record of retired) {
      // A live lease may still protect submitted GPU work. Revoke future reads now, but retain
      // the physical allocation and its byte charge until that lease is explicitly released.
      record.retired = true;
      // A transient lease may instead have been released while scopes were pending. Its idle
      // texture is still resident and must be destroyed when this replacement commits.
      if (!record.lease) this.destroy(record);
    }
    const leases = pending.resources.map((record) => {
      this.records.add(record);
      this.residentBytes += record.bytes;
      return this.lease(record);
    });
    return success(Object.freeze(leases));
  }

  private lease(record: Owned): PoolLease<GPUBuffer | GPUTexture> {
    const lease: PoolLease<GPUBuffer | GPUTexture> = Object.freeze({
      read: () =>
        this.state === 'open' && !record.destroyed && !record.retired && record.lease === lease
          ? success(record.resource)
          : refusal(this.state === 'open' ? 'stale' : this.state, 'Resource lease is unavailable'),
      release: () => this.releaseRecord(record, lease),
    });
    record.lease = lease;
    this.leaseRecords.set(lease, record);
    this.activeLeases++;
    return lease;
  }

  private releaseRecord(record: Owned, lease: object): void {
    if (!lease || record.lease !== lease) return;
    record.lease = undefined;
    this.leaseRecords.delete(lease);
    this.activeLeases--;
    if (!record.retired && record.key && this.state === 'open') record.idle = true;
    else this.destroy(record);
  }

  private destroy(record: Owned): void {
    if (record.destroyed) return;
    record.destroyed = true;
    if (record.lease) {
      this.leaseRecords.delete(record.lease);
      record.lease = undefined;
      this.activeLeases--;
    }
    if (this.records.delete(record)) this.residentBytes -= record.bytes;
    try {
      record.resource.destroy();
    } catch {
      /* Continue releasing other owners after device loss. */
    }
  }

  private releaseReservation(pending: Pending): void {
    if (!pending.reserved) return;
    pending.reserved = false;
    this.reservedBytes -= pending.bytes;
    if (this.pending === pending) this.pending = null;
  }

  private close(reason: 'disposed' | 'device-lost'): void {
    if (this.state !== 'open') return;
    this.state = reason;
    if (this.pending) {
      const pending = this.pending;
      this.releaseReservation(pending);
      for (const record of pending.resources.reverse()) this.destroy(record);
    }
    for (const record of [...this.records]) this.destroy(record);
    for (const notify of this.terminalWaiters) notify(refusal(reason, 'Resource pool is terminal'));
    this.terminalWaiters.clear();
  }
}
