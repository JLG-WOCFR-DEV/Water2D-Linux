import { refusal, sameRevision, success, validRevision, type Lease,
  type OperationOptions, type Result, type Revision } from '../contracts/common';
import type { FrameRequest, GridViews, ParticleViews, SimFrameInput } from '../contracts/simulation';
import type { ParamRegistry } from '../params/registry';
import type { GpuContext } from '../runtime/GpuContext';
import type { GpuSubmissionOwner } from '../runtime/GpuSubmissionOwner';
import type { SimSnapshotV2 } from '../scene-v2/backend';
import type { SceneDoc4 } from '../scene-v2/types';
import type { ExteriorGpuPilot3dShaders } from './exteriorGpuPilot3d';
import { createExteriorInitialCheckpoint3d } from './exteriorInitialCheckpoint3d';
import type { ExteriorMpmGpuTransaction3d } from './exteriorPublication3d';
import { startExteriorMpmSession3d, type ExteriorMpmSession3d,
  type ExteriorMpmSessionFrame3d, type ExteriorMpmSessionSource3d } from './exteriorSession3d';
import { restoreExteriorMpm3d } from './exteriorSnapshot3d';

export type ExteriorMpmInitialSource3d = Extract<ExteriorMpmSessionSource3d, { kind: 'scene' }>;
type ContextOwner = Pick<GpuContext, 'deviceGeneration' | 'readDevice' | 'onTerminal'>;

/** Stages a new fixed-slot pilot before revoking the previous epoch. */
export class ExteriorMpmSessionOwner3d {
  private closed = false;
  private replacing = false;
  private runningFrames = 0;

  private constructor(private readonly context: ContextOwner,
    private readonly source: ExteriorMpmInitialSource3d,
    private readonly registry: ParamRegistry,
    private readonly shaders: ExteriorGpuPilot3dShaders,
    private readonly residentBudgetBytes: number,
    private readonly transitionBudgetBytes: number,
    private session: ExteriorMpmSession3d,
    private readonly submissions?: GpuSubmissionOwner) {}

  static async start(context: ContextOwner, source: ExteriorMpmInitialSource3d,
    registry: ParamRegistry, shaders: ExteriorGpuPilot3dShaders,
    residentBudgetBytes: number, transitionBudgetBytes: number,
    signal?: AbortSignal, submissions?: GpuSubmissionOwner): Promise<Result<ExteriorMpmSessionOwner3d>> {
    if (!context || !source || !registry || !shaders
      || !Number.isSafeInteger(transitionBudgetBytes) || transitionBudgetBytes < residentBudgetBytes
      || !Number.isSafeInteger(residentBudgetBytes) || residentBudgetBytes < 1) {
      return refusal('invalid-input', 'Exterior owner needs finite resident and transition budgets');
    }
    let profile: ExteriorMpmInitialSource3d;
    try { profile = structuredClone(source); }
    catch { return refusal('invalid-input', 'Exterior initial source cannot be cloned'); }
    try {
      const session = await startExteriorMpmSession3d(context, profile, registry,
        shaders, residentBudgetBytes, signal, submissions);
      if (!session.ok) return session;
      return success(new ExteriorMpmSessionOwner3d(context, profile, registry, shaders,
        residentBudgetBytes, transitionBudgetBytes, session.value, submissions));
    } catch (error) {
      return refusal('faulted', `Exterior owner startup failed: ${String(error)}`);
    }
  }

  get revision(): Revision { return this.session.publication.revision; }
  get residentBytes(): number { return this.session.residentBytes; }
  get capacity(): number { return this.session.initialSnapshot.capacity; }

  private ready(options: OperationOptions = {}): Result<void> {
    if (this.closed) return refusal('disposed', 'Exterior session owner is closed');
    if (this.replacing) return refusal('busy', 'Exterior session replacement is pending');
    if (options.signal?.aborted) return refusal('aborted', 'Exterior session operation aborted');
    if (options.expected && !sameRevision(this.revision, options.expected)) {
      return refusal('stale', 'Exterior session revision changed');
    }
    return success(undefined);
  }

  encodeFrame(encoder: GPUCommandEncoder, request: FrameRequest,
    input: SimFrameInput): Result<ExteriorMpmGpuTransaction3d> {
    const ready = this.ready();
    return ready.ok ? this.session.encodeFrame(encoder, request, input) : ready;
  }

  acquireParticles(options: OperationOptions = {}): Result<Lease<ParticleViews>> {
    const ready = this.ready(options);
    return ready.ok ? this.session.publication.acquireParticles(options) : ready;
  }

  /** A null grid is explicit until the MPM grid has a published lease. */
  acquireGrid(options: OperationOptions = {}): Result<Lease<GridViews | null>> {
    const ready = this.ready(options);
    if (!ready.ok) return ready;
    const source = this.session.publication.acquire(options);
    if (!source.ok) return source;
    return success(Object.freeze({ revision: source.value.revision,
      read: (): Result<GridViews | null> => {
        const read = source.value.read();
        return read.ok ? success(null) : read;
      },
      release: () => source.value.release(),
    }));
  }

  inspect(): Result<Readonly<{ revision: Revision; liveCount: number;
    completedSeconds: number; tick: number }>> {
    const ready = this.ready();
    if (!ready.ok) return ready;
    const source = this.session.publication.acquire();
    if (!source.ok) return source;
    try {
      const read = source.value.read();
      return read.ok ? success(Object.freeze({ revision: source.value.revision,
        liveCount: this.session.initialSnapshot.liveCount,
        completedSeconds: read.value.completedSeconds, tick: read.value.tick })) : read;
    } finally { source.value.release(); }
  }

  snapshot(options: OperationOptions = {}): Promise<Result<SimSnapshotV2>> {
    const ready = this.ready(options);
    return ready.ok ? this.session.publication.snapshot(options) : Promise.resolve(ready);
  }

  async advanceFrame(seconds: number, maxSubsteps: number, input?: SimFrameInput,
    signal?: AbortSignal): Promise<Result<ExteriorMpmSessionFrame3d>> {
    const ready = this.ready({ signal });
    if (!ready.ok) return ready;
    this.runningFrames++;
    try { return await this.session.advanceFrame(seconds, maxSubsteps, input, signal); }
    finally { this.runningFrames--; }
  }

  private nextEpoch(options: OperationOptions): Result<Revision> {
    const ready = this.ready(options);
    if (!ready.ok) return ready;
    if (this.runningFrames) return refusal('busy', 'Exterior frame is still running');
    const idle = this.session.publication.canReplace(options);
    if (!idle.ok) return idle;
    const current = this.revision;
    const next: Revision = { ...current, epoch: current.epoch + 1,
      revision: current.revision + 1,
      allocationGeneration: current.allocationGeneration + 1 };
    if (!validRevision(next)) return refusal('budget', 'Exterior epoch or revision is exhausted');
    if (this.session.residentBytes + this.residentBudgetBytes > this.transitionBudgetBytes) {
      return refusal('budget', 'Exterior replacement exceeds conservative transition budget');
    }
    return success(next);
  }

  private async install(snapshot: SimSnapshotV2, expected: Revision,
    options: OperationOptions): Promise<Result<Revision>> {
    this.replacing = true;
    const previous = this.session;
    try {
      let staged: Result<ExteriorMpmSession3d>;
      try {
        staged = await startExteriorMpmSession3d(this.context,
          { kind: 'checkpoint', snapshot }, this.registry, this.shaders,
          this.residentBudgetBytes, options.signal, this.submissions);
      } catch (error) {
        return refusal('faulted', `Exterior replacement failed: ${String(error)}`);
      }
      if (!staged.ok) return staged;
      if (this.closed || options.signal?.aborted || previous !== this.session
        || !sameRevision(previous.publication.revision, expected)) {
        staged.value.dispose();
        return this.closed ? refusal('disposed', 'Exterior owner closed during replacement')
          : options.signal?.aborted ? refusal('aborted', 'Exterior replacement aborted')
            : refusal('stale', 'Exterior source changed during replacement');
      }
      this.session = staged.value;
      previous.dispose();
      return success(staged.value.publication.revision);
    } finally { this.replacing = false; }
  }

  async reset(scene: SceneDoc4, options: OperationOptions = {}): Promise<Result<Revision>> {
    const next = this.nextEpoch(options);
    if (!next.ok) return next;
    const prepared = createExteriorInitialCheckpoint3d(scene, this.registry,
      { targetSpacingMetres: this.source.targetSpacingMetres,
        grid: this.source.grid, limits: this.source.limits,
        revision: next.value });
    if (!prepared.ok) return prepared;
    const expected = this.revision;
    return this.install(prepared.value.snapshot, expected, options);
  }

  async restore(snapshot: SimSnapshotV2,
    options: OperationOptions = {}): Promise<Result<Revision>> {
    const next = this.nextEpoch(options);
    if (!next.ok) return next;
    let checked: ReturnType<typeof restoreExteriorMpm3d>;
    try { checked = restoreExteriorMpm3d(snapshot, this.registry); }
    catch (error) { return refusal('invalid-input', `Exterior checkpoint is invalid: ${String(error)}`); }
    if (!checked.ok) return checked;
    let candidate: SimSnapshotV2;
    try { candidate = { ...structuredClone(snapshot), revision: next.value }; }
    catch { return refusal('invalid-input', 'Exterior checkpoint cannot be cloned'); }
    const expected = this.revision;
    return this.install(candidate, expected, options);
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.session.dispose();
  }
}
