import {
  refusal,
  sameRevision,
  success,
  validRevision,
  type Lease,
  type OperationOptions,
  type Result,
  type Revision,
} from './common';

type Change = 'step' | 'capacity' | 'reset' | 'restore';
type Phase = 'ready' | 'transition' | 'faulted' | 'device-lost' | 'disposed';
export interface PublicationTransaction<T> {
  markSubmitted(): Result<void>;
  complete(candidate: T): Result<Revision>;
  cancel(): Result<void>;
  failAfterSubmission(detail: string): Result<never>;
}

/** CPU contract guard only: owns metadata/leases, not GPU allocations, fences or staging maps (RF-12). */
export class PublicationOwner<T> {
  private phase: Phase = 'ready';
  private stamp: Revision;
  private leases = new Set<{ revoked: boolean }>();
  private pending: { submitted: boolean; cancelled: boolean; options: OperationOptions } | null = null;
  constructor(
    revision: Revision,
    private payload: T,
  ) {
    if (!validRevision(revision)) throw new Error('Invalid initial revision');
    this.stamp = Object.freeze({ ...revision });
  }
  get revision(): Revision {
    return this.stamp;
  }
  get outstandingLeases(): number {
    return this.leases.size;
  }
  private unavailable(): Result<never> | null {
    return this.phase === 'ready'
      ? null
      : refusal(this.phase === 'transition' ? 'busy' : this.phase, `Owner is ${this.phase}`);
  }
  private invalidateLeases() {
    for (const lease of this.leases) lease.revoked = true;
  }
  acquire(options: OperationOptions = {}): Result<Lease<T>> {
    const blocked = this.unavailable();
    if (blocked) return blocked;
    if (options.signal?.aborted) return refusal('aborted', 'Lease aborted');
    if (options.expected && !sameRevision(this.stamp, options.expected))
      return refusal('stale', 'Expected source revision is not current');
    const record = { revoked: false },
      stamp = this.stamp,
      payload = this.payload;
    this.leases.add(record);
    return success(
      Object.freeze({
        revision: stamp,
        read: (): Result<T> => {
          if (options.signal?.aborted) return refusal('aborted', 'Lease aborted');
          if (this.phase === 'device-lost' || this.phase === 'disposed' || this.phase === 'faulted')
            return refusal(this.phase, 'Terminal owner');
          if (record.revoked || !sameRevision(stamp, this.stamp))
            return refusal('stale', 'Lease invalidated');
          return success(payload);
        },
        release: () => {
          record.revoked = true;
          this.leases.delete(record);
        },
      }),
    );
  }
  begin(change: Change, options: OperationOptions = {}): Result<PublicationTransaction<T>> {
    if (this.phase === 'disposed' || this.phase === 'device-lost')
      return refusal(this.phase, 'Terminal owner');
    if (options.signal?.aborted) return refusal('aborted', 'Operation aborted');
    if (options.expected && !sameRevision(this.stamp, options.expected))
      return refusal('stale', 'Operation source is stale');
    const resets = change === 'reset' || change === 'restore';
    if (!resets && this.phase !== 'ready')
      return refusal(this.phase === 'transition' ? 'busy' : 'faulted', 'Operation not admitted');
    if (!resets && [...this.leases].some((lease) => !lease.revoked))
      return refusal('busy', 'Source is borrowed');
    if (resets) {
      if (this.pending) this.pending.cancelled = true;
      this.invalidateLeases();
    }
    const priorPhase = this.phase === 'transition' && this.pending?.submitted ? 'faulted' : this.phase;
    const pending = { submitted: false, cancelled: false, options };
    this.pending = pending;
    this.phase = 'transition';
    const usable = (): Result<never> | null => {
      if (this.phase === 'disposed' || this.phase === 'device-lost' || this.phase === 'faulted')
        return refusal(this.phase, 'Terminal owner');
      if (pending.cancelled || this.pending !== pending) return refusal('stale', 'Superseded transaction');
      if (pending.options.signal?.aborted) {
        if (pending.submitted) {
          this.phase = 'faulted';
          this.invalidateLeases();
          this.pending = null;
        } else {
          this.phase = priorPhase === 'faulted' ? 'faulted' : 'ready';
          this.pending = null;
          pending.cancelled = true;
        }
        return refusal('aborted', 'Operation aborted');
      }
      return null;
    };
    return success(
      Object.freeze({
        markSubmitted: () => {
          const blocked = usable();
          if (blocked) return blocked;
          if (pending.submitted) return refusal('invalid-input', 'Already submitted');
          pending.submitted = true;
          return success(undefined);
        },
        complete: (candidate: T) => {
          const blocked = usable();
          if (blocked) return blocked;
          if (!pending.submitted) return refusal('invalid-input', 'Completion before submission');
          const next = {
            ...this.stamp,
            epoch: this.stamp.epoch + Number(resets),
            revision: this.stamp.revision + 1,
            allocationGeneration: this.stamp.allocationGeneration + Number(change !== 'step'),
          };
          if (!validRevision(next)) {
            this.phase = 'faulted';
            this.invalidateLeases();
            this.pending = null;
            return refusal('faulted', 'Revision exhausted');
          }
          this.payload = candidate;
          this.stamp = Object.freeze(next);
          this.phase = 'ready';
          this.pending = null;
          pending.cancelled = true;
          return success(this.stamp);
        },
        cancel: () => {
          const blocked = usable();
          if (blocked) return blocked;
          if (pending.submitted) return refusal('unsupported', 'Submitted GPU work cannot be rolled back');
          pending.cancelled = true;
          this.pending = null;
          this.phase = priorPhase === 'faulted' ? 'faulted' : 'ready';
          return success(undefined);
        },
        failAfterSubmission: (detail: string) => {
          const blocked = usable();
          if (blocked) return blocked;
          if (!pending.submitted) return refusal('invalid-input', 'No submitted work');
          this.phase = 'faulted';
          this.pending = null;
          pending.cancelled = true;
          this.invalidateLeases();
          return refusal('faulted', detail);
        },
      }),
    );
  }
  deviceLost(): void {
    if (this.phase !== 'disposed') {
      this.phase = 'device-lost';
      this.invalidateLeases();
      if (this.pending) this.pending.cancelled = true;
      this.pending = null;
    }
  }
  dispose(): void {
    this.phase = 'disposed';
    this.invalidateLeases();
    if (this.pending) this.pending.cancelled = true;
    this.pending = null;
  }
}
