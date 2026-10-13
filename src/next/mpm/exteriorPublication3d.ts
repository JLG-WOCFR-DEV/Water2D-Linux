import { refusal, success, type Lease, type OperationOptions, type Result,
  type Revision } from '../contracts/common';
import { PublicationOwner, type PublicationTransaction } from '../contracts/publication';
import { planTime } from '../contracts/time';
import type { FrameRequest, ParticleViews, SimFrameReport, SubmissionTicket, TimePlan } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import type { SimFrameTransactionV2, SimSnapshotV2 } from '../scene-v2/backend';
import type { SceneDoc4 } from '../scene-v2/types';
import { GpuSubmissionOwner } from '../runtime/GpuSubmissionOwner';
import { classifyWorldMass3d } from './exteriorBox3d';
import { waitForExteriorQueueRetirement, type ExteriorGpuEncodedStep3d, type ExteriorGpuPilot3d } from './exteriorGpuPilot3d';
import { exteriorParticleViews3d, packExteriorParticleMetadata3d } from './exteriorParticleViews3d';
import { depositMaterialVolumeGrid3d } from './materialVolumeGrid3d';
import type { ExteriorVolumeGrid3d } from './exteriorVolumeField3d';
import type { GridImpulse3d } from './radialGridForce3d';
import { restoreExteriorMpm3d, snapshotExteriorMpm3d,
  type ExteriorMpmCheckpointState3d, type ExteriorParticleIdentity3d } from './exteriorSnapshot3d';
import { mpm3dStabilityBound } from './stability3d';
import { planExteriorMpm3dTime } from './time3d';
import type { TransferParticle3d } from './transfer3d';

interface Published {
  readonly packed: Float32Array;
  readonly particles: readonly TransferParticle3d[];
  readonly sourceIndex: 0 | 1;
  readonly completedSeconds: number;
  readonly tick: number;
  readonly debtSeconds: number;
}
export interface ExteriorMpmPublishedView3d {
  readonly particles: readonly TransferParticle3d[];
  readonly completedSeconds: number;
  readonly tick: number;
  readonly debtSeconds: number;
}
/** On-demand diagnostic; tank shares are a sampled-kernel proxy, not a water/air mask. */
export interface ExteriorMpmMaterialBalance3d {
  readonly revision: Revision;
  readonly reconstruction: 'discrete-normalized-kernel';
  readonly totalMassKg: number;
  readonly centerTankMassKg: number;
  readonly centerExteriorMassKg: number;
  readonly tankMassKg: number;
  readonly exteriorMassKg: number;
  readonly escapedWorldMassKg: number;
  readonly totalMaterialVolumeCubicMetres: number;
  readonly tankMaterialVolumeCubicMetres: number;
  readonly exteriorMaterialVolumeCubicMetres: number;
  readonly escapedWorldMaterialVolumeCubicMetres: number;
  readonly aboveRimMaterialVolumeCubicMetres: number;
  readonly lateralMaterialVolumeCubicMetres: number;
  readonly belowFloorMaterialVolumeCubicMetres: number;
  readonly overfilledVolumeCubicMetres: number;
  readonly maximumFillRatio: number;
}
/** Fixed-slot physical packet only. Identity/material/dye remain in the v2 checkpoint. */
export interface ExteriorMpmPackedGpuView3d {
  readonly revision: Revision;
  readonly sourceRevision: Revision;
  readonly publication: 'encoded' | 'published';
  readonly buffer: GPUBuffer;
  readonly byteLength: number;
  readonly strideBytes: 144;
  readonly capacity: number;
  readonly liveCount: number;
  readonly dimension: 3;
  readonly units: 'si';
}
export interface ExteriorMpmGpuTransaction3d extends SimFrameTransactionV2 {
  /** The candidate is valid only while this transaction is encoded. */
  acquireEncodedPacked(): Result<Lease<ExteriorMpmPackedGpuView3d>>;
  /** Submit this exact encoder to the pilot device and issue its unique ticket. */
  issueTicket(): Result<SubmissionTicket>;
  submit(ticket: SubmissionTicket): Promise<Result<ExteriorMpmStepReport3d>>;
}
export interface ExteriorMpmStepReport3d extends SimFrameReport {
  readonly externalImpulseKgMPerSecond: readonly [number, number, number];
  readonly externalWorkJ: number;
}

const copyParticles = (particles: readonly TransferParticle3d[]): readonly TransferParticle3d[] =>
  particles.map(particle => ({ ...particle,
    positionMetres: [...particle.positionMetres] as [number, number, number],
    velocityMPerSecond: [...particle.velocityMPerSecond] as [number, number, number],
    affine: [...particle.affine], deformation: [...particle.deformation] }));

const particleLease = (packed: Lease<ExteriorMpmPackedGpuView3d>,
  metadata: GPUBuffer): Lease<ParticleViews> => Object.freeze({
  revision: packed.revision,
  read: (): Result<ParticleViews> => {
    const read = packed.read();
    return read.ok ? success(exteriorParticleViews3d(read.value.revision,
      read.value.publication, read.value.buffer, metadata, read.value.capacity)) : read;
  },
  release: () => packed.release(),
});

/** Fixed-capacity RF-23 transaction owner. Takes exclusive ownership of the pilot. */
export class ExteriorMpmPublication3d {
  private readonly owner: PublicationOwner<Published>;
  private current: Published;
  private readonly scene: SceneDoc4;
  private readonly identities: readonly ExteriorParticleIdentity3d[];
  private readonly state: ExteriorMpmCheckpointState3d;
  private readonly capacity: number;
  private readonly metadata: GPUBuffer;
  private readonly gpuLeases = new Set<{ released: boolean }>();
  private closed = false;
  private pilotDisposed = false;
  private retirePilot(): void {
    if (this.pilotDisposed || !this.closed || this.gpuLeases.size) return;
    this.pilotDisposed = true;
    this.pilot.dispose();
  }

  private constructor(private readonly pilot: ExteriorGpuPilot3d,
    initial: SimSnapshotV2, restored: ReturnType<typeof restoreExteriorMpm3d> & { ok: true },
    metadata: GPUBuffer, private readonly registry: ParamRegistry,
    private readonly submissions: GpuSubmissionOwner) {
    this.metadata = metadata;
    this.scene = structuredClone(initial.scene);
    this.identities = structuredClone(restored.value.identities);
    this.state = structuredClone(restored.value.state);
    this.capacity = initial.capacity;
    this.current = { packed: new Float32Array(restored.value.packed),
      particles: copyParticles(restored.value.particles), sourceIndex: 0,
      completedSeconds: initial.completedSeconds, tick: initial.tick,
      debtSeconds: restored.value.state.debtSeconds };
    this.owner = new PublicationOwner(initial.revision, this.current);
  }

  static create(pilot: ExteriorGpuPilot3d, initial: SimSnapshotV2,
    registry: ParamRegistry, submissions: GpuSubmissionOwner): Result<ExteriorMpmPublication3d> {
    const restored = restoreExteriorMpm3d(initial, registry);
    if (!restored.ok) return restored;
    const activeMaterials = new Set(restored.value.identities.map(identity => identity.material));
    const material = initial.scene.fluidMaterials[[...activeMaterials][0]];
    if (activeMaterials.size !== 1 || material?.model !== 'liquid'
      || initial.scene.dyeZones.length) {
      return refusal('unsupported', 'Exterior pilot needs one liquid phase without unsupported dye zones');
    }
    if (restored.value.particles.some(particle => Math.abs(particle.massKg
      - particle.restVolumeM3 * material.densityKgPerM3)
      > 1e-5 * particle.massKg)) {
      return refusal('invalid-input', 'Exterior particle mass and material rest density disagree');
    }
    if (!pilot || !submissions || submissions.device !== pilot.device
      || submissions.deviceGeneration !== pilot.deviceGeneration
      || initial.revision.deviceGeneration !== pilot.deviceGeneration
      || initial.capacity !== initial.liveCount || initial.liveCount !== pilot.particleCount
      || initial.scene.bodies.length || initial.scene.emitters.length) {
      return refusal('unsupported', 'Exterior publication needs a matching fixed-capacity pilot without dynamic bodies/emitters');
    }
    const seeded = pilot.seed(restored.value.seedPacket, 0);
    if (!seeded.ok) return seeded;
    const metadata = pilot.seedMetadata(packExteriorParticleMetadata3d(restored.value.identities));
    if (!metadata.ok) return metadata;
    return success(new ExteriorMpmPublication3d(pilot, initial, restored, metadata.value, registry, submissions));
  }

  get revision(): Revision { return this.owner.revision; }

  /** Admission before staging a replacement; no source lease or frame may be pending. */
  canReplace(options: OperationOptions = {}): Result<void> {
    if (this.closed) return refusal('disposed', 'Exterior publication is closed');
    if (this.owner.outstandingLeases) return refusal('busy', 'Exterior source is borrowed');
    const probe = this.owner.acquire(options);
    if (!probe.ok) return probe;
    probe.value.release();
    return success(undefined);
  }

  acquire(options: OperationOptions = {}): Result<Lease<ExteriorMpmPublishedView3d>> {
    const acquired = this.owner.acquire(options);
    if (!acquired.ok) return acquired;
    const source = acquired.value;
    return success(Object.freeze({ revision: source.revision,
      read: (): Result<ExteriorMpmPublishedView3d> => {
        const read = source.read();
        return read.ok ? success({ particles: copyParticles(read.value.particles),
          completedSeconds: read.value.completedSeconds, tick: read.value.tick,
          debtSeconds: read.value.debtSeconds }) : read;
      },
      release: () => source.release(),
    }));
  }

  /** Reconcile the accepted GPU state with an RF-31 material-volume proxy. */
  materialBalance(grid: ExteriorVolumeGrid3d,
    options: OperationOptions = {}): Result<ExteriorMpmMaterialBalance3d> {
    const world = this.scene.world.bounds;
    if (!grid || !Array.isArray(grid.originMetres) || !Array.isArray(grid.dimensions)
      || grid.originMetres.length !== 3 || grid.dimensions.length !== 3
      || !Number.isFinite(grid.voxelSizeMetres)
      || [0, 1, 2].some(axis => {
        const low = grid.originMetres[axis];
        const high = low + grid.dimensions[axis] * grid.voxelSizeMetres;
        const tolerance = 64 * Number.EPSILON
          * Math.max(1, Math.abs(world.min[axis]), Math.abs(world.max[axis]));
        return !Number.isFinite(low) || !Number.isFinite(high)
          || Math.abs(low - world.min[axis]) > tolerance
          || Math.abs(high - world.max[axis]) > tolerance;
      })) return refusal('invalid-input', 'Material balance grid must tile the scene world');
    const acquired = this.owner.acquire(options);
    if (!acquired.ok) return acquired;
    try {
      const current = acquired.value.read();
      if (!current.ok) return current;
      const particles = current.value.particles;
      const center = classifyWorldMass3d(this.scene, particles);
      if (!center.ok) return center;
      const deposited = depositMaterialVolumeGrid3d({ grid, tank: this.scene.tank.bounds,
        particles: particles.map(particle => ({ positionMetres: particle.positionMetres,
          massKg: particle.massKg, restVolumeCubicMetres: particle.restVolumeM3,
          deformationDeterminant: particle.J })) });
      const physicalVolume = particles.reduce((total, particle) =>
        total + particle.restVolumeM3 * particle.J, 0);
      if (Math.abs(deposited.totalMassKg - center.value.worldKg)
        > 1e-10 * center.value.worldKg
        || Math.abs(deposited.totalMaterialVolumeCubicMetres - physicalVolume)
          > 1e-10 * physicalVolume) {
        return refusal('unresolved', 'Published particle and material-volume totals differ');
      }
      // Deposit has already checked closure. Convert only negative f64 summation
      // residuals within that bound to zero; a substantive negative is refused.
      const nonnegative = (value: number, total: number) => value >= 0
        ? value : value >= -1e-10 * total ? 0 : NaN;
      const measures = {
        tankMassKg: nonnegative(deposited.insideTankMassKg, deposited.totalMassKg),
        exteriorMassKg: nonnegative(deposited.outsideTankWorldMassKg, deposited.totalMassKg),
        escapedWorldMassKg: nonnegative(deposited.escapedWorldMassKg, deposited.totalMassKg),
        tankMaterialVolumeCubicMetres: nonnegative(deposited.insideTankVolumeCubicMetres,
          deposited.totalMaterialVolumeCubicMetres),
        exteriorMaterialVolumeCubicMetres: nonnegative(deposited.outsideTankWorldVolumeCubicMetres,
          deposited.totalMaterialVolumeCubicMetres),
        escapedWorldMaterialVolumeCubicMetres: nonnegative(deposited.escapedWorldVolumeCubicMetres,
          deposited.totalMaterialVolumeCubicMetres),
        aboveRimMaterialVolumeCubicMetres: nonnegative(deposited.aboveRimWorldVolumeCubicMetres,
          deposited.totalMaterialVolumeCubicMetres),
        lateralMaterialVolumeCubicMetres: nonnegative(deposited.lateralWorldVolumeCubicMetres,
          deposited.totalMaterialVolumeCubicMetres),
        belowFloorMaterialVolumeCubicMetres: nonnegative(deposited.belowFloorWorldVolumeCubicMetres,
          deposited.totalMaterialVolumeCubicMetres),
      };
      if (Object.values(measures).some(value => !Number.isFinite(value)))
        return refusal('unresolved', 'Published material-volume category is negative beyond roundoff');
      return success(Object.freeze({ revision: acquired.value.revision,
        reconstruction: 'discrete-normalized-kernel' as const,
        totalMassKg: deposited.totalMassKg,
        centerTankMassKg: center.value.tankKg,
        centerExteriorMassKg: center.value.exteriorKg,
        ...measures,
        totalMaterialVolumeCubicMetres: deposited.totalMaterialVolumeCubicMetres,
        overfilledVolumeCubicMetres: deposited.overfilledVolumeCubicMetres,
        maximumFillRatio: deposited.maximumFillRatio }));
    } catch (error) { return refusal('unresolved', `Published material-volume balance: ${String(error)}`); }
    finally { acquired.value.release(); }
  }

  /** Published physical buffer, guarded by the same lease that blocks a new step. */
  acquirePublishedPacked(options: OperationOptions = {}): Result<Lease<ExteriorMpmPackedGpuView3d>> {
    const acquired = this.owner.acquire(options);
    if (!acquired.ok) return acquired;
    const source = acquired.value;
    const read = source.read();
    if (!read.ok) { source.release(); return read; }
    const gpu = this.pilot.sourceBuffer(read.value.sourceIndex);
    if (!gpu.ok) { source.release(); return gpu; }
    const record = { released: false };
    this.gpuLeases.add(record);
    const view = Object.freeze({ revision: source.revision, sourceRevision: source.revision,
      publication: 'published' as const, buffer: gpu.value,
      byteLength: this.capacity * 144, strideBytes: 144 as const,
      capacity: this.capacity, liveCount: this.capacity,
      dimension: 3 as const, units: 'si' as const });
    return success(Object.freeze({ revision: source.revision,
      read: (): Result<ExteriorMpmPackedGpuView3d> => {
        const checked = source.read(); return checked.ok ? success(view) : checked;
      },
      release: () => {
        if (record.released) return;
        record.released = true;
        source.release();
        this.gpuLeases.delete(record);
        this.retirePilot();
      },
    }));
  }

  /** Full fixed-slot GPU channels in snapshot order, guarded by publication ownership. */
  acquireParticles(options: OperationOptions = {}): Result<Lease<ParticleViews>> {
    const packed = this.acquirePublishedPacked(options);
    return packed.ok ? success(particleLease(packed.value, this.metadata)) : packed;
  }

  /** Publish simulation time below one physical step; checkpoints keep this debt. */
  accrueTime(seconds: number, options: OperationOptions = {}): Result<Revision> {
    if (this.closed) return refusal('disposed', 'Exterior publication is closed');
    if (!Number.isFinite(seconds) || seconds < 0) {
      return refusal('invalid-input', 'Exterior time increment must be finite and nonnegative');
    }
    if (!Number.isFinite(this.current.debtSeconds + seconds)
      || !Number.isFinite(this.current.completedSeconds + this.current.debtSeconds + seconds)) {
      return refusal('budget', 'Exterior accumulated time is not representable');
    }
    if (seconds === 0) {
      const lease = this.owner.acquire(options);
      if (!lease.ok) return lease;
      lease.value.release();
      return success(this.owner.revision);
    }
    const begun = this.owner.begin('step', options);
    if (!begun.ok) return begun;
    const marked = begun.value.markSubmitted();
    if (!marked.ok) return marked;
    const next: Published = { ...this.current, debtSeconds: this.current.debtSeconds + seconds };
    const published = begun.value.complete(next);
    if (!published.ok) return published;
    this.current = next;
    return published;
  }

  /** State-derived budget shared by the sequential pilot and v2 frame transaction. */
  planAdvance(seconds: number,
    impulses: readonly GridImpulse3d[] = []): Result<TimePlan> {
    if (this.closed) return refusal('disposed', 'Exterior publication is closed');
    if (!Number.isFinite(seconds) || seconds < 0) {
      return refusal('invalid-input', 'Exterior advance time must be finite and nonnegative');
    }
    const requested = this.current.debtSeconds + seconds;
    const admission = planExteriorMpm3dTime(this.scene, this.registry, this.state.grid,
      this.current.particles, this.state.limits, requested, 1, undefined, impulses);
    return admission.ok ? success(admission.value.plan) : admission;
  }

  /** Bounded v2 frame encoding: one state-admitted substep at most. */
  encodeFrame(encoder: GPUCommandEncoder, request: FrameRequest,
    options: OperationOptions = {},
    impulses: readonly GridImpulse3d[] = []): Result<ExteriorMpmGpuTransaction3d> {
    if (this.closed) return refusal('disposed', 'Exterior publication is closed');
    if (!request || (request.kind !== 'advance' && request.kind !== 'single-step')) {
      return refusal('invalid-input', 'Exterior frame request is invalid');
    }
    if (request.kind === 'advance') {
      const plan = this.planAdvance(request.seconds, impulses);
      if (!plan.ok) return plan;
      return plan.value.substeps === 0
        ? this.encodeTimeOnly(encoder, request.seconds, options)
        : this.encodeOneStep(encoder, request.seconds, options, impulses);
    }
    const stability = mpm3dStabilityBound(this.scene, this.state.grid,
      this.current.particles, this.state.limits);
    if (!stability.ok) return stability;
    const quantum = planTime(stability.value.stabilityDtSeconds,
      stability.value.stabilityDtSeconds, 1);
    if (!quantum.ok || quantum.value.substeps !== 1) {
      return quantum.ok ? refusal('budget', 'Exterior physical quantum is unavailable') : quantum;
    }
    const additionalSeconds = Math.max(0,
      quantum.value.substepSeconds - this.current.debtSeconds);
    return this.encodeOneStep(encoder, additionalSeconds, options, impulses);
  }

  /** Zero-substep frame: retain time and the source buffer only after its GPU fence. */
  encodeTimeOnly(encoder: GPUCommandEncoder, seconds: number,
    options: OperationOptions = {}): Result<ExteriorMpmGpuTransaction3d> {
    if (this.closed) return refusal('disposed', 'Exterior publication is closed');
    if (!Number.isFinite(seconds) || seconds < 0) {
      return refusal('invalid-input', 'Exterior frame time must be finite and nonnegative');
    }
    const prior = this.current;
    const requested = prior.debtSeconds + seconds;
    if (!Number.isFinite(requested)
      || !Number.isFinite(prior.completedSeconds + requested)
      || this.owner.revision.revision >= Number.MAX_SAFE_INTEGER) {
      return refusal('budget', 'Exterior frame time or revision is exhausted');
    }
    if (options.signal?.aborted) return refusal('aborted', 'Exterior frame aborted before encoding');
    const admission = planExteriorMpm3dTime(this.scene, this.registry, this.state.grid,
      prior.particles, this.state.limits, requested, 1);
    if (!admission.ok) return admission;
    if (admission.value.plan.substeps !== 0) {
      return refusal('budget', 'Exterior frame has a physical substep to encode');
    }
    const begun = this.owner.begin('step', { expected: options.expected });
    if (!begun.ok) return begun;
    const source = this.pilot.sourceBuffer(prior.sourceIndex);
    if (!source.ok) { begun.value.cancel(); return source; }
    const pin = { released: false };
    this.gpuLeases.add(pin);
    const releasePin = () => {
      if (pin.released) return;
      pin.released = true;
      this.gpuLeases.delete(pin);
      this.retirePilot();
    };
    const plan = admission.value.plan;
    const sourceRevision = this.owner.revision;
    const candidateRevision = Object.freeze({ ...sourceRevision,
      revision: sourceRevision.revision + 1 });
    const view: ExteriorMpmPackedGpuView3d = Object.freeze({ revision: candidateRevision,
      sourceRevision, publication: 'encoded', buffer: source.value,
      byteLength: this.capacity * 144, strideBytes: 144,
      capacity: this.capacity, liveCount: this.capacity, dimension: 3, units: 'si' });
    let phase: 'encoded' | 'awaiting-ticket' | 'submitted' | 'closed' = 'encoded';
    let issuedTicket: SubmissionTicket | null = null;
    let settling = false;
    const leases = new Set<{ released: boolean }>();
    const cancelBeforeSubmission = (): Result<void> => {
      phase = 'closed';
      const cancelled = begun.value.cancel();
      releasePin();
      return cancelled;
    };
    const faultUnknownSubmission = (detail: string): Result<never> => {
      phase = 'closed';
      const marked = begun.value.markSubmitted();
      const failed = marked.ok ? begun.value.failAfterSubmission(detail) : marked;
      void waitForExteriorQueueRetirement(this.submissions.device).then(releasePin);
      return failed;
    };
    const acquireEncodedPacked = (): Result<Lease<ExteriorMpmPackedGpuView3d>> => {
      if (this.closed) return refusal('disposed', 'Exterior publication is closed');
      if (options.signal?.aborted) return refusal('aborted', 'Exterior frame operation aborted');
      if (phase !== 'encoded') return refusal('stale', 'Exterior frame is no longer encoded');
      const record = { released: false };
      leases.add(record);
      return success(Object.freeze({ revision: candidateRevision,
        read: (): Result<ExteriorMpmPackedGpuView3d> =>
          this.closed ? refusal('disposed', 'Exterior publication is closed')
            : options.signal?.aborted ? refusal('aborted', 'Exterior frame operation aborted')
            : phase !== 'encoded' || record.released
              ? refusal('stale', 'Exterior frame lease expired') : success(view),
        release: () => { record.released = true; leases.delete(record); },
      }));
    };
    return success(Object.freeze({ plan, acquireEncodedPacked,
      acquireEncodedParticles: (): Result<Lease<ParticleViews>> => {
        const packed = acquireEncodedPacked();
        return packed.ok ? success(particleLease(packed.value, this.metadata)) : packed;
      },
      issueTicket: (): Result<SubmissionTicket> => {
        if (phase !== 'encoded') return refusal('stale', 'Exterior frame already submitted or consumed');
        if (leases.size) return refusal('busy', 'Encoded source is still borrowed');
        if (options.signal?.aborted) {
          cancelBeforeSubmission();
          return refusal('aborted', 'Exterior frame aborted before submission');
        }
        const submitted = this.submissions.submit(encoder);
        if (!submitted.ok) return faultUnknownSubmission(submitted.detail);
        issuedTicket = submitted.value;
        phase = 'submitted';
        return submitted;
      },
      prepareExternalSubmission: (): Result<void> => {
        if (phase !== 'encoded') return refusal('stale', 'Exterior frame already prepared or consumed');
        if (leases.size) return refusal('busy', 'Encoded source is still borrowed');
        if (options.signal?.aborted) {
          cancelBeforeSubmission();
          return refusal('aborted', 'Exterior frame aborted before external submission');
        }
        phase = 'awaiting-ticket';
        return success(undefined);
      },
      failExternalSubmission: (detail: string): Result<never> =>
        phase === 'awaiting-ticket' ? faultUnknownSubmission(detail)
          : refusal('stale', 'No exterior frame is awaiting a ticket'),
      submit: async (ticket: SubmissionTicket): Promise<Result<ExteriorMpmStepReport3d>> => {
        if ((phase !== 'submitted' && phase !== 'awaiting-ticket') || settling) {
          return refusal('stale', 'Exterior frame ticket is not pending');
        }
        if ((phase === 'submitted' && ticket !== issuedTicket)
          || !this.submissions.recognizes(encoder, ticket)) {
          return refusal('invalid-input', 'Exterior frame ticket is not from this encoder');
        }
        issuedTicket = ticket;
        phase = 'submitted';
        settling = true;
        let completed: Result<void>;
        try { completed = await ticket.completed; }
        catch (error) { completed = refusal('faulted', `Exterior frame fence failed: ${String(error)}`); }
        if (options.signal?.aborted) {
          const fault = begun.value.markSubmitted();
          if (fault.ok) begun.value.failAfterSubmission('Exterior frame aborted after submission');
          phase = 'closed'; releasePin();
          return refusal('aborted', 'Exterior frame aborted after submission');
        }
        if (!completed.ok) {
          const marked = begun.value.markSubmitted();
          const failed = marked.ok ? begun.value.failAfterSubmission(completed.detail) : marked;
          phase = 'closed'; releasePin();
          return failed;
        }
        const next: Published = { ...prior, debtSeconds: requested };
        const marked = begun.value.markSubmitted();
        if (!marked.ok) { phase = 'closed'; releasePin(); return marked; }
        const published = begun.value.complete(next);
        phase = 'closed'; releasePin();
        if (!published.ok) return published;
        this.current = next;
        return success({ ...plan, revision: published.value, consumedCommands: 0,
          externalImpulseKgMPerSecond: [0, 0, 0], externalWorkJ: 0,
          completedSeconds: prior.completedSeconds, tick: prior.tick });
      },
      cancel: (): Result<void> => {
        if (phase === 'awaiting-ticket' || phase === 'submitted') {
          return refusal('unsupported', 'Submitted exterior frame cannot be cancelled');
        }
        if (phase !== 'encoded') return refusal('stale', 'Exterior frame already consumed');
        return cancelBeforeSubmission();
      },
    }));
  }

  /** One state-derived physical substep. Caller retains requested time on a no-step refusal. */
  encodeOneStep(encoder: GPUCommandEncoder, requestedSeconds: number,
    options: OperationOptions = {},
    impulses: readonly GridImpulse3d[] = []): Result<ExteriorMpmGpuTransaction3d> {
    if (this.closed) return refusal('disposed', 'Exterior publication is closed');
    if (!Number.isFinite(requestedSeconds) || requestedSeconds < 0) {
      return refusal('invalid-input', 'Exterior publication needs nonnegative simulated seconds');
    }
    if (this.owner.revision.revision >= Number.MAX_SAFE_INTEGER
      || this.current.tick >= Number.MAX_SAFE_INTEGER) {
      return refusal('budget', 'Exterior publication revision or tick is exhausted');
    }
    if (options.signal?.aborted) return refusal('aborted', 'Exterior publication aborted before encoding');
    // This v2 pilot owns the in-flight abort; the v1 metadata guard remains pending
    // until a detached candidate passes physical admission after the GPU fence.
    const begun = this.owner.begin('step', { expected: options.expected });
    if (!begun.ok) return begun;
    const current = this.current;
    const requested = requestedSeconds + current.debtSeconds;
    const admission = planExteriorMpm3dTime(this.scene, this.registry, this.state.grid,
      current.particles, this.state.limits, requested, 1, undefined, impulses);
    if (!admission.ok || !admission.value.firstStepPacket) {
      begun.value.cancel();
      return admission.ok ? refusal('budget', 'No exterior GPU substep fits the requested time') : admission;
    }
    const encoded = this.pilot.encodeStep(admission.value.firstStepPacket,
      current.sourceIndex, encoder);
    if (!encoded.ok) { begun.value.cancel(); return encoded; }
    if (encoded.value.candidateBytes !== this.capacity * 144) {
      encoded.value.cancel(); begun.value.cancel();
      return refusal('faulted', 'Exterior candidate has an incompatible particle stride or length');
    }
    return success(this.transaction(begun.value, encoded.value, current, admission.value.plan,
      encoder, impulses.length, options.signal));
  }

  private transaction(ownerStep: PublicationTransaction<Published>,
    encoded: ExteriorGpuEncodedStep3d, prior: Published, plan: TimePlan,
    encoder: GPUCommandEncoder, commandCount: number, signal?: AbortSignal): ExteriorMpmGpuTransaction3d {
    let phase: 'encoded' | 'awaiting-ticket' | 'submitted' | 'closed' = 'encoded';
    let issuedTicket: SubmissionTicket | null = null;
    let settling = false;
    const candidateLeases = new Set<{ released: boolean }>();
    const sourceRevision = this.owner.revision;
    const candidateRevision = Object.freeze({ ...sourceRevision, revision: sourceRevision.revision + 1 });
    const faultSubmitted = (detail: string): Result<never> => {
      phase = 'closed';
      const marked = ownerStep.markSubmitted();
      return marked.ok ? ownerStep.failAfterSubmission(detail) : marked;
    };
    const candidateView = Object.freeze({ revision: candidateRevision, sourceRevision,
      publication: 'encoded' as const, buffer: encoded.candidateBuffer,
      byteLength: encoded.candidateBytes, strideBytes: 144 as const,
      capacity: this.capacity, liveCount: this.capacity,
      dimension: 3 as const, units: 'si' as const });
    const acquireEncodedPacked = (): Result<Lease<ExteriorMpmPackedGpuView3d>> => {
        if (this.closed) return refusal('disposed', 'Exterior publication is closed');
        if (signal?.aborted) return refusal('aborted', 'Exterior candidate operation aborted');
        if (phase !== 'encoded') return refusal('stale', 'Exterior candidate is no longer encoded');
        const record = { released: false }; candidateLeases.add(record);
        return success(Object.freeze({ revision: candidateRevision,
          read: (): Result<ExteriorMpmPackedGpuView3d> =>
            this.closed ? refusal('disposed', 'Exterior publication is closed')
              : signal?.aborted ? refusal('aborted', 'Exterior candidate operation aborted')
              : phase !== 'encoded' || record.released
                ? refusal('stale', 'Exterior candidate lease expired') : success(candidateView),
          release: () => { record.released = true; candidateLeases.delete(record); },
        }));
    };
    return Object.freeze({ plan, acquireEncodedPacked,
      acquireEncodedParticles: (): Result<Lease<ParticleViews>> => {
        const packed = acquireEncodedPacked();
        return packed.ok ? success(particleLease(packed.value, this.metadata)) : packed;
      },
      issueTicket: (): Result<SubmissionTicket> => {
        if (phase !== 'encoded') return refusal('stale', 'Exterior publication already submitted or consumed');
        if (candidateLeases.size) return refusal('busy', 'Encoded candidate is still borrowed');
        if (signal?.aborted) {
          encoded.cancel(); phase = 'closed'; ownerStep.cancel();
          return refusal('aborted', 'Exterior publication aborted before submission');
        }
        const sealed = encoded.sealReadback();
        if (!sealed.ok) { encoded.cancel(); phase = 'closed'; ownerStep.cancel(); return sealed; }
        const reserved = encoded.reserveSubmission();
        if (!reserved.ok) { encoded.cancel(); phase = 'closed'; ownerStep.cancel(); return reserved; }
        const submitted = this.submissions.submit(encoder);
        if (!submitted.ok) {
          encoded.abandonSubmission(); return faultSubmitted(submitted.detail);
        }
        issuedTicket = submitted.value;
        phase = 'submitted';
        return submitted;
      },
      prepareExternalSubmission: (): Result<void> => {
        if (phase !== 'encoded') return refusal('stale', 'Exterior publication already prepared or consumed');
        if (candidateLeases.size) return refusal('busy', 'Encoded candidate is still borrowed');
        if (signal?.aborted) {
          encoded.cancel(); phase = 'closed'; ownerStep.cancel();
          return refusal('aborted', 'Exterior publication aborted before external submission');
        }
        const sealed = encoded.sealReadback();
        if (!sealed.ok) { encoded.cancel(); phase = 'closed'; ownerStep.cancel(); return sealed; }
        const reserved = encoded.reserveSubmission();
        if (!reserved.ok) { encoded.cancel(); phase = 'closed'; ownerStep.cancel(); return reserved; }
        phase = 'awaiting-ticket';
        return success(undefined);
      },
      failExternalSubmission: (detail: string): Result<never> => {
        if (phase !== 'awaiting-ticket') return refusal('stale', 'No external submission is awaiting a ticket');
        encoded.abandonSubmission();
        return faultSubmitted(detail);
      },
      submit: async (ticket: SubmissionTicket): Promise<Result<ExteriorMpmStepReport3d>> => {
        if ((phase !== 'submitted' && phase !== 'awaiting-ticket') || settling) {
          return refusal('stale', 'Exterior publication ticket is not pending');
        }
        if ((phase === 'submitted' && ticket !== issuedTicket)
          || !this.submissions.recognizes(encoder, ticket)) {
          return refusal('invalid-input', 'Exterior publication ticket is not from this encoder');
        }
        if (phase === 'awaiting-ticket') { issuedTicket = ticket; phase = 'submitted'; }
        settling = true;
        let result: Awaited<ReturnType<ExteriorGpuEncodedStep3d['submit']>>;
        try { result = await encoded.submit(ticket); }
        catch (error) {
          return faultSubmitted(`Exterior GPU ticket failed: ${String(error)}`);
        }
        if (signal?.aborted) {
          faultSubmitted('Exterior publication aborted after GPU submission');
          return refusal('aborted', 'Exterior publication aborted after GPU submission');
        }
        if (!result.ok || result.value.status !== 0) {
          return faultSubmitted(result.ok
            ? `Exterior GPU candidate status ${result.value.status}` : result.detail);
        }
        const packed = result.value.candidate;
        let conserved = packed instanceof Float32Array && packed.length === prior.packed.length;
        for (let slot = 0; conserved && slot < this.capacity; slot++) {
          const offset = slot * 36;
          conserved = packed[offset + 8] === prior.packed[offset + 8]
            && packed[offset + 9] === prior.packed[offset + 9];
        }
        if (!conserved) {
          return faultSubmitted('Exterior candidate changed fixed-slot mass or rest volume');
        }
        const nextSeconds = prior.completedSeconds + plan.encodedSeconds;
        const nextTick = prior.tick + 1;
        const candidateSnapshot = snapshotExteriorMpm3d({ scene: this.scene,
          revision: { ...this.owner.revision, revision: this.owner.revision.revision + 1 },
          capacity: this.capacity, completedSeconds: nextSeconds, tick: nextTick,
          packed: result.value.candidate, identities: this.identities,
          state: { ...this.state, debtSeconds: plan.returnedSeconds },
          bodyStates: [], emitterStates: [] }, this.registry);
        if (!candidateSnapshot.ok) {
          phase = 'closed';
          const released = ownerStep.cancel();
          return released.ok ? candidateSnapshot : released;
        }
        const restored = restoreExteriorMpm3d(candidateSnapshot.value, this.registry);
        if (!restored.ok) {
          phase = 'closed';
          const released = ownerStep.cancel();
          return released.ok ? restored : released;
        }
        const next: Published = { packed: new Float32Array(result.value.candidate),
          particles: copyParticles(restored.value.particles), sourceIndex: 1 - prior.sourceIndex as 0 | 1,
          completedSeconds: nextSeconds, tick: nextTick, debtSeconds: plan.returnedSeconds };
        const marked = ownerStep.markSubmitted();
        if (!marked.ok) { phase = 'closed'; return marked; }
        const published = ownerStep.complete(next);
        phase = 'closed';
        if (!published.ok) return published;
        this.current = next;
        return success({ ...plan, revision: published.value, consumedCommands: commandCount,
          externalImpulseKgMPerSecond: result.value.externalImpulseKgMPerSecond,
          externalWorkJ: result.value.externalWorkJ,
          completedSeconds: nextSeconds, tick: nextTick });
      },
      cancel: (): Result<void> => {
        if (phase === 'awaiting-ticket' || phase === 'submitted') {
          return refusal('unsupported', 'Submitted exterior work cannot be cancelled');
        }
        if (phase !== 'encoded') return refusal('stale', 'Exterior publication transaction already consumed');
        const cancelled = encoded.cancel();
        if (!cancelled.ok) return cancelled;
        phase = 'closed';
        return ownerStep.cancel();
      },
    });
  }

  async snapshot(options: OperationOptions = {}): Promise<Result<SimSnapshotV2>> {
    const lease = this.owner.acquire(options);
    if (!lease.ok) return lease;
    try {
      const current = lease.value.read();
      if (!current.ok) return current;
      return snapshotExteriorMpm3d({ scene: this.scene, revision: lease.value.revision,
        capacity: this.capacity, completedSeconds: current.value.completedSeconds,
        tick: current.value.tick, packed: current.value.packed,
        identities: this.identities,
        state: { ...this.state, debtSeconds: current.value.debtSeconds },
        bodyStates: [], emitterStates: [] }, this.registry);
    } finally { lease.value.release(); }
  }

  deviceLost(): void {
    if (!this.closed) { this.closed = true; this.owner.deviceLost(); }
    // The device is terminal; its resources no longer need a live GPU lease.
    this.gpuLeases.clear(); this.retirePilot();
  }
  dispose(): void {
    if (this.closed) return;
    this.closed = true; this.owner.dispose(); this.retirePilot();
  }
}
