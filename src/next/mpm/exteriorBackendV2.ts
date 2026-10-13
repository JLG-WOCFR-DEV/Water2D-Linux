import { refusal, sameRevision, success, validRevision, type Lease,
  type OperationOptions, type Result, type Revision } from '../contracts/common';
import type { CapacityResult, FrameRequest, GpuContext as ContractGpuContext,
  GridViews, ParticleViews, SimFrameInput, SimStats, SimTier } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import type { GpuContextStatus } from '../runtime/GpuContext';
import type { GpuSubmissionOwner } from '../runtime/GpuSubmissionOwner';
import type { SimBackendV2, SimFrameTransactionV2, SimSnapshotV2 } from '../scene-v2/backend';
import type { SceneDoc4 } from '../scene-v2/types';
import type { ExteriorGpuPilot3dShaders } from './exteriorGpuPilot3d';
import { createExteriorInitialCheckpoint3d } from './exteriorInitialCheckpoint3d';
import type { RadialGrid3d } from './radialGridForce3d';
import { ExteriorMpmSessionOwner3d } from './exteriorSessionOwner3d';
import type { Transfer3dLimits } from './transfer3d';

export interface ExteriorMpmBackendProfile3d {
  readonly ownerId: string;
  readonly targetSpacingMetres: number;
  readonly grid: RadialGrid3d;
  readonly limits: Transfer3dLimits;
  readonly shaders: ExteriorGpuPilot3dShaders;
}

/** Adapts the versioned GPU context record to the session's terminal-owner API. */
class ContractDeviceBridge {
  readonly deviceGeneration: number;
  private lost = false;
  private closed = false;
  private readonly listeners = new Set<(status: GpuContextStatus) => void>();
  constructor(private readonly context: ContractGpuContext) {
    this.deviceGeneration = context.deviceGeneration;
    void context.device.lost.then(() => this.terminal(), () => this.terminal());
  }
  private terminal(): void {
    if (this.lost || this.closed) return;
    this.lost = true;
    const status: GpuContextStatus = { state: 'device-lost',
      deviceGeneration: this.deviceGeneration,
      loss: { reason: 'unknown', message: 'GPU device was lost' } };
    for (const listener of this.listeners) listener(status);
    this.listeners.clear();
  }
  readDevice(expected = this.deviceGeneration): Result<GPUDevice> {
    if (this.closed) return refusal('disposed', 'Backend GPU bridge is closed');
    if (this.lost) return refusal('device-lost', 'Backend GPU device was lost');
    if (expected !== this.deviceGeneration) return refusal('stale', 'GPU generation changed');
    return success(this.context.device);
  }
  onTerminal(listener: (status: GpuContextStatus) => void): () => void {
    if (this.lost || this.closed) listener({ state: this.lost ? 'device-lost' : 'disposed',
      deviceGeneration: this.deviceGeneration, loss: null });
    else this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  dispose(): void { this.closed = true; this.listeners.clear(); }
}

/** Fixed-slot single-liquid v2 bridge. Hot capacity and body coupling remain RF-23/24. */
export class ExteriorMpmBackendV2 implements SimBackendV2 {
  readonly kind = 'mpm' as const;
  readonly dimension = 3 as const;
  readonly contractVersion = 2 as const;
  private owner: ExteriorMpmSessionOwner3d | null = null;
  private bridge: ContractDeviceBridge | null = null;
  private tier: SimTier | null = null;
  private initializing = false;
  private closed = false;
  private readonly profile: ExteriorMpmBackendProfile3d;

  constructor(private readonly registry: ParamRegistry,
    profile: ExteriorMpmBackendProfile3d,
    private readonly submissions?: GpuSubmissionOwner) {
    this.profile = structuredClone(profile);
  }

  async init(ctx: ContractGpuContext, scene: SceneDoc4, tier: SimTier,
    options: OperationOptions = {}): Promise<Result<Revision>> {
    if (this.closed) return refusal('disposed', 'Exterior backend is closed');
    if (this.initializing) return refusal('busy', 'Exterior backend is initializing');
    if (this.owner) return refusal('stale', 'Exterior backend is already initialized');
    if (options.signal?.aborted) return refusal('aborted', 'Exterior backend initialization aborted');
    if (options.expected) return refusal('stale', 'Uninitialized backend has no source revision');
    if (!ctx?.device?.queue || !ctx.device.lost || !Number.isSafeInteger(ctx.deviceGeneration)
      || ctx.deviceGeneration < 1 || !tier || !Number.isSafeInteger(tier.capacity)
      || tier.capacity < 1 || tier.maxSubstepsPerFrame !== 1
      || !Number.isSafeInteger(tier.residentBudgetBytes) || tier.residentBudgetBytes < 1
      || !Number.isSafeInteger(tier.transitionBudgetBytes)
      || tier.transitionBudgetBytes < tier.residentBudgetBytes) {
      return refusal('invalid-input', 'Fixed-slot backend needs a live device and one-substep tier');
    }
    if (this.submissions && (this.submissions.device !== ctx.device
      || this.submissions.deviceGeneration !== ctx.deviceGeneration)) {
      return refusal('stale', 'Shared GPU tickets belong to another device');
    }
    const revision: Revision = { ownerId: this.profile.ownerId,
      deviceGeneration: ctx.deviceGeneration, epoch: 0, revision: 0,
      allocationGeneration: 0 };
    if (!validRevision(revision)) return refusal('invalid-input', 'Exterior owner ID is invalid');
    const initial = createExteriorInitialCheckpoint3d(scene, this.registry,
      { ...this.profile, revision });
    if (!initial.ok) return initial;
    if (initial.value.snapshot.capacity !== tier.capacity) {
      return refusal('unsupported', 'Fixed-slot tier capacity must equal the seeded water count');
    }
    this.initializing = true;
    const bridge = new ContractDeviceBridge(ctx);
    try {
      const started = await ExteriorMpmSessionOwner3d.start(bridge,
        { kind: 'scene', scene, targetSpacingMetres: this.profile.targetSpacingMetres,
          grid: this.profile.grid, limits: this.profile.limits, revision },
        this.registry, this.profile.shaders,
        tier.residentBudgetBytes, tier.transitionBudgetBytes,
        options.signal, this.submissions);
      if (!started.ok) { bridge.dispose(); return started; }
      if (this.closed || options.signal?.aborted || !bridge.readDevice().ok) {
        started.value.dispose(); bridge.dispose();
        return this.closed ? refusal('disposed', 'Backend closed during initialization')
          : options.signal?.aborted ? refusal('aborted', 'Backend initialization aborted')
            : refusal('device-lost', 'GPU device lost during initialization');
      }
      this.owner = started.value;
      this.bridge = bridge;
      this.tier = { ...tier };
      return success(started.value.revision);
    } finally { this.initializing = false; }
  }

  private ready(options: OperationOptions = {}): Result<ExteriorMpmSessionOwner3d> {
    if (this.closed) return refusal('disposed', 'Exterior backend is closed');
    if (this.initializing) return refusal('busy', 'Exterior backend is initializing');
    if (!this.owner) return refusal('unresolved', 'Exterior backend is not initialized');
    const live = this.bridge?.readDevice();
    if (!live?.ok) return live ?? refusal('unresolved', 'Exterior backend has no GPU bridge');
    if (options.signal?.aborted) return refusal('aborted', 'Exterior backend operation aborted');
    if (options.expected && !sameRevision(this.owner.revision, options.expected)) {
      return refusal('stale', 'Exterior backend source revision changed');
    }
    return success(this.owner);
  }

  encodeFrame(encoder: GPUCommandEncoder, request: FrameRequest,
    input: SimFrameInput): Result<SimFrameTransactionV2> {
    const owner = this.ready();
    return owner.ok ? owner.value.encodeFrame(encoder, request, input) : owner;
  }
  acquireParticles(options: OperationOptions = {}): Result<Lease<ParticleViews>> {
    const owner = this.ready(options);
    return owner.ok ? owner.value.acquireParticles(options) : owner;
  }
  acquireGrid(options: OperationOptions = {}): Result<Lease<GridViews | null>> {
    const owner = this.ready(options);
    return owner.ok ? owner.value.acquireGrid(options) : owner;
  }
  async setCapacity(requested: number,
    options: OperationOptions = {}): Promise<Result<CapacityResult>> {
    const owner = this.ready(options);
    if (!owner.ok) return owner;
    if (!Number.isSafeInteger(requested) || requested < 1) {
      return refusal('invalid-input', 'Exterior capacity must be a positive integer');
    }
    if (requested !== owner.value.capacity) {
      return refusal('unsupported', 'Hot capacity change needs RF-23 variable-slot allocation');
    }
    const inspected = owner.value.inspect();
    return inspected.ok ? success({ requested, effective: owner.value.capacity,
      revision: inspected.value.revision }) : inspected;
  }
  async reset(scene: SceneDoc4, options: OperationOptions = {}): Promise<Result<Revision>> {
    const owner = this.ready(options);
    if (!owner.ok) return owner;
    const probe = createExteriorInitialCheckpoint3d(scene, this.registry,
      { ...this.profile, revision: owner.value.revision });
    if (!probe.ok) return probe;
    if (probe.value.snapshot.capacity !== this.tier?.capacity) {
      return refusal('unsupported', 'Reset changes fixed-slot tier capacity');
    }
    return owner.value.reset(scene, options);
  }
  snapshot(options: OperationOptions = {}): Promise<Result<SimSnapshotV2>> {
    const owner = this.ready(options);
    return owner.ok ? owner.value.snapshot(options) : Promise.resolve(owner);
  }
  restore(snapshot: SimSnapshotV2,
    options: OperationOptions = {}): Promise<Result<Revision>> {
    const owner = this.ready(options);
    if (!owner.ok) return Promise.resolve(owner);
    if (snapshot?.capacity !== this.tier?.capacity) {
      return Promise.resolve(refusal('unsupported', 'Checkpoint changes fixed-slot tier capacity'));
    }
    return owner.value.restore(snapshot, options);
  }
  stats(): SimStats {
    const owner = this.ready();
    if (!owner.ok) return { status: owner.code === 'busy' ? 'pending'
      : owner.code === 'stale' ? 'stale' : 'unavailable',
      revision: this.owner?.revision ?? null };
    const inspected = owner.value.inspect();
    return inspected.ok ? { status: 'current', ...inspected.value }
      : { status: inspected.code === 'busy' ? 'pending'
        : inspected.code === 'stale' ? 'stale' : 'unavailable',
      revision: owner.value.revision };
  }
  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.owner?.dispose();
    this.bridge?.dispose();
  }
}
