import {
  refusal,
  sameRevision,
  success,
  validRevision,
  type Lease,
  type OperationOptions,
  type Result,
  type Revision,
} from '../contracts/common';
import type { SubmissionTicket } from '../contracts/simulation';
import { GpuSubmissionOwner } from '../runtime/GpuSubmissionOwner';

export interface DetachedGpuState<T> {
  readonly buffer: GPUBuffer;
  readonly value: T;
}
export interface DetachedGpuTransaction<T> {
  issueTicket(): Result<SubmissionTicket>;
  prepareExternalSubmission(): Result<void>;
  failExternalSubmission(detail: string): Result<never>;
  settle(ticket: SubmissionTicket, admit: () => Result<T> | Promise<Result<T>>): Promise<Result<Revision>>;
  cancel(): Result<void>;
}

/** V2 step owner: the GPU writes a different buffer, so a rejected fenced candidate can be discarded. */
export class DetachedGpuPublication<T> {
  private phase: 'ready' | 'pending' | 'faulted' | 'device-lost' | 'disposed' = 'ready';
  private stamp: Revision;
  private state: DetachedGpuState<T>;
  private readonly leases = new Set<{ released: boolean }>();
  constructor(
    revision: Revision,
    initial: DetachedGpuState<T>,
    private readonly submissions: GpuSubmissionOwner,
  ) {
    if (
      !validRevision(revision) ||
      !initial?.buffer ||
      !submissions ||
      revision.deviceGeneration !== submissions.deviceGeneration
    ) {
      throw Error('Detached GPU publication needs a matching device and revision');
    }
    this.stamp = Object.freeze({ ...revision });
    this.state = initial;
  }
  get revision(): Revision {
    return this.stamp;
  }
  private blocked(): Result<never> | null {
    return this.phase === 'ready'
      ? null
      : refusal(this.phase === 'pending' ? 'busy' : this.phase, `Owner is ${this.phase}`);
  }
  acquire(options: OperationOptions = {}): Result<Lease<DetachedGpuState<T>>> {
    const blocked = this.blocked();
    if (blocked) return blocked;
    if (options.signal?.aborted) return refusal('aborted', 'GPU source lease aborted');
    if (options.expected && !sameRevision(options.expected, this.stamp)) {
      return refusal('stale', 'GPU source revision changed');
    }
    const record = { released: false },
      revision = this.stamp,
      value = this.state;
    this.leases.add(record);
    return success(
      Object.freeze({
        revision,
        read: (): Result<DetachedGpuState<T>> => {
          if (this.phase === 'disposed' || this.phase === 'device-lost' || this.phase === 'faulted') {
            return this.blocked()!;
          }
          if (options.signal?.aborted) return refusal('aborted', 'GPU source lease aborted');
          if (record.released || !sameRevision(revision, this.stamp))
            return refusal('stale', 'GPU source lease expired');
          return success(value);
        },
        release: () => {
          record.released = true;
          this.leases.delete(record);
        },
      }),
    );
  }
  /** Caller must encode source as read-only and retain both GPU buffers through the fence. */
  begin(
    encoder: GPUCommandEncoder,
    candidateBuffer: GPUBuffer,
    options: OperationOptions = {},
  ): Result<DetachedGpuTransaction<T>> {
    const blocked = this.blocked();
    if (blocked) return blocked;
    if (options.signal?.aborted) return refusal('aborted', 'Detached GPU step aborted');
    if (options.expected && !sameRevision(options.expected, this.stamp))
      return refusal('stale', 'Source changed');
    if (this.leases.size) return refusal('busy', 'GPU source is borrowed');
    if (
      !encoder ||
      typeof encoder.finish !== 'function' ||
      !candidateBuffer ||
      candidateBuffer === this.state.buffer
    ) {
      return refusal('invalid-input', 'Candidate must use a detached GPU output buffer');
    }
    if (this.stamp.revision >= Number.MAX_SAFE_INTEGER) return refusal('budget', 'Revision exhausted');
    this.phase = 'pending';
    let stage: 'encoded' | 'awaiting-ticket' | 'submitted' | 'settling' | 'closed' = 'encoded';
    let issued: SubmissionTicket | null = null;
    return success(
      Object.freeze({
        issueTicket: (): Result<SubmissionTicket> => {
          if (stage !== 'encoded' || this.phase !== 'pending')
            return refusal('stale', 'Detached step consumed');
          if (options.signal?.aborted) {
            stage = 'closed';
            this.phase = 'ready';
            return refusal('aborted', 'Detached step aborted before submission');
          }
          const submitted = this.submissions.submit(encoder);
          if (!submitted.ok) {
            stage = 'closed';
            this.phase = submitted.code === 'device-lost' ? 'device-lost' : 'faulted';
            return submitted;
          }
          issued = submitted.value;
          stage = 'submitted';
          return submitted;
        },
        prepareExternalSubmission: (): Result<void> => {
          if (stage !== 'encoded' || this.phase !== 'pending')
            return refusal('stale', 'Detached step consumed');
          if (options.signal?.aborted) {
            stage = 'closed';
            this.phase = 'ready';
            return refusal('aborted', 'Detached step aborted before external submission');
          }
          stage = 'awaiting-ticket';
          return success(undefined);
        },
        failExternalSubmission: (detail: string): Result<never> => {
          if (stage !== 'awaiting-ticket' || this.phase !== 'pending') {
            return refusal('stale', 'No external GPU submission is pending');
          }
          stage = 'closed';
          this.phase = 'faulted';
          return refusal('faulted', `Detached external submission failed: ${detail}`);
        },
        settle: async (
          ticket: SubmissionTicket,
          admit: () => Result<T> | Promise<Result<T>>,
        ): Promise<Result<Revision>> => {
          if (stage !== 'submitted' && stage !== 'awaiting-ticket') {
            return refusal('stale', 'Detached step is not awaiting admission');
          }
          if ((stage === 'submitted' && ticket !== issued) || !this.submissions.recognizes(encoder, ticket)) {
            return refusal('invalid-input', 'Detached step ticket does not belong to this encoder');
          }
          if (stage === 'awaiting-ticket') issued = ticket;
          stage = 'settling';
          let fence: Result<void>;
          try {
            fence = await ticket.completed;
          } catch (error) {
            fence = refusal('faulted', String(error));
          }
          if (!fence.ok) {
            stage = 'closed';
            if (this.phase === 'pending')
              this.phase = fence.code === 'device-lost' ? 'device-lost' : 'faulted';
            return fence;
          }
          if (this.phase !== 'pending') {
            stage = 'closed';
            return this.blocked()!;
          }
          if (options.signal?.aborted) {
            stage = 'closed';
            this.phase = 'ready';
            return refusal('aborted', 'Detached step aborted after fence');
          }
          let candidate: Result<T>;
          try {
            candidate = await admit();
          } catch (error) {
            candidate = refusal('faulted', `Detached admission threw: ${String(error)}`);
          }
          if (this.phase !== 'pending') {
            stage = 'closed';
            return this.blocked()!;
          }
          if (options.signal?.aborted) {
            stage = 'closed';
            this.phase = 'ready';
            return refusal('aborted', 'Detached step aborted during admission');
          }
          if (!candidate?.ok) {
            stage = 'closed';
            const recoverable =
              candidate &&
              ['budget', 'invalid-input', 'unsupported', 'unresolved', 'overflow'].includes(candidate.code);
            this.phase = recoverable ? 'ready' : 'faulted';
            return candidate ?? refusal('faulted', 'Detached candidate result is missing');
          }
          const next = { ...this.stamp, revision: this.stamp.revision + 1 };
          if (!validRevision(next)) {
            stage = 'closed';
            this.phase = 'faulted';
            return refusal('faulted', 'Detached publication revision exhausted');
          }
          this.stamp = Object.freeze(next);
          this.state = { buffer: candidateBuffer, value: candidate.value };
          this.phase = 'ready';
          stage = 'closed';
          return success(this.stamp);
        },
        cancel: (): Result<void> => {
          if (stage !== 'encoded' || this.phase !== 'pending') {
            return refusal(
              stage === 'closed' ? 'stale' : 'unsupported',
              'Submitted step cannot be cancelled',
            );
          }
          stage = 'closed';
          this.phase = 'ready';
          return success(undefined);
        },
      }),
    );
  }
  deviceLost(): void {
    if (this.phase !== 'disposed') this.phase = 'device-lost';
  }
  dispose(): void {
    this.phase = 'disposed';
    this.leases.clear();
  }
}
