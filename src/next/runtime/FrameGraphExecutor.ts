import { refusal, success, type Result } from '../contracts/common';
import type { SubmissionTicket } from '../contracts/simulation';
import type { GpuContext } from './GpuContext';
import type { FrameGraphPlan } from './FrameGraph';
import { GpuSubmissionOwner } from './GpuSubmissionOwner';
import { ResourcePool, type PoolLease } from './ResourcePool';

type ContextOwner = Pick<GpuContext, 'deviceGeneration' | 'readDevice' | 'onTerminal'>;
type TextureLease = PoolLease<GPUTexture>;

export interface FrameGraphSubmission {
  readonly deviceGeneration: number;
  /** Ticket issued for this exact graph encoder after queue submission. */
  readonly ticket: SubmissionTicket;
  /** Publishes output owners only after the submission fence. The caller releases
   * each output lease after all later GPU submissions using it have completed. */
  readonly completed: Promise<Result<ReadonlyMap<string, TextureLease>>>;
}
/** One publication encoded into this graph's GPU command encoder. */
export interface FrameGraphPublicationParticipant {
  prepare(encoder: GPUCommandEncoder): Result<void>;
  abort(detail: string): void;
}
export interface FrameGraphExecutionOptions<Context> {
  readonly importedTextures?: ReadonlyMap<string, GPUTexture>;
  readonly makeContext: (
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    textures: ReadonlyMap<string, GPUTexture>,
  ) => Context;
  /** Optional copy/readback commands in the same encoder, after graph passes. */
  readonly encodeTail?: (
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    textures: ReadonlyMap<string, GPUTexture>,
  ) => void;
  readonly publication?: FrameGraphPublicationParticipant;
  readonly signal?: AbortSignal;
}

const detail = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Owns physical alias slots for one graph submission. It never publishes an
 * output before the GPU fence, and never releases a submitted slot before that
 * fence or device loss. Imported resources remain owned by the caller. */
export class FrameGraphExecutor {
  private submissions: GpuSubmissionOwner | null;
  constructor(
    private readonly owner: ContextOwner,
    private readonly pool: ResourcePool,
    submissions?: GpuSubmissionOwner,
  ) {
    this.submissions = submissions ?? null;
  }

  async submit<Context>(
    plan: FrameGraphPlan<Context>,
    options: FrameGraphExecutionOptions<Context>,
  ): Promise<Result<FrameGraphSubmission>> {
    if (
      !plan ||
      !Array.isArray(plan.textureSlots) ||
      !Array.isArray(plan.outputs) ||
      !options ||
      typeof options.makeContext !== 'function' ||
      (options.publication !== undefined &&
        (!options.publication ||
          typeof options.publication.prepare !== 'function' ||
          typeof options.publication.abort !== 'function')) ||
      options.signal?.aborted
    ) {
      return refusal(
        options?.signal?.aborted ? 'aborted' : 'invalid-input',
        'Invalid or aborted frame graph execution',
      );
    }
    const generation = this.owner.deviceGeneration;
    const admitted = this.owner.readDevice(generation);
    if (!admitted.ok) return admitted;
    const device = admitted.value;
    if (!this.submissions) {
      const created = GpuSubmissionOwner.create(device, generation);
      if (!created.ok) return created;
      this.submissions = created.value;
    }
    if (this.submissions.device !== device || this.submissions.deviceGeneration !== generation) {
      return refusal('stale', 'Frame graph submission owner belongs to another device');
    }
    const requests = plan.textureSlots.map((slot) => ({
      // Aliases are uninitialized within each execution. A descriptor key lets
      // independently recompiled plans reuse the same idle physical owners.
      descriptor: slot.descriptor,
      key: `framegraph:${JSON.stringify(slot.descriptor)}`,
    }));
    const allocated = requests.length
      ? await this.pool.acquireTransientTextures(requests, { signal: options.signal })
      : success([] as readonly TextureLease[]);
    if (!allocated.ok) return allocated;
    const leases = allocated.value as readonly TextureLease[];
    const releaseAll = () => {
      for (const lease of leases) lease.release();
    };
    const abandon = (reason: string) => {
      try {
        options.publication?.abort(reason);
      } catch {
        /* preserve the primary failure */
      }
      releaseAll();
    };
    const stillCurrent = this.owner.readDevice(generation);
    if (!stillCurrent.ok || stillCurrent.value !== device || options.signal?.aborted) {
      releaseAll();
      return options.signal?.aborted
        ? refusal('aborted', 'Frame graph execution aborted before submission')
        : refusal('device-lost', 'GPU context changed during graph allocation');
    }
    const textures = new Map(options.importedTextures ?? []);
    for (const slot of plan.textureSlots) {
      const owner = leases[slot.slot]?.read();
      if (!owner?.ok) {
        releaseAll();
        return refusal('stale', 'Frame graph alias owner is unavailable');
      }
      for (const id of slot.resourceIds) {
        if (textures.has(id)) {
          releaseAll();
          return refusal('invalid-input', `Imported texture conflicts with graph resource ${id}`);
        }
        textures.set(id, owner.value);
      }
    }
    const outputSlots = new Set(
      plan.textureSlots
        .filter((slot) => slot.resourceIds.some((id: string) => plan.outputs.includes(id)))
        .map((slot) => slot.slot),
    );
    let encoder: GPUCommandEncoder;
    let ticket: SubmissionTicket;
    try {
      encoder = device.createCommandEncoder({ label: 'next.framegraph' });
      const encoded = plan.encode(options.makeContext(device, encoder, textures));
      if (!encoded.ok) {
        abandon(encoded.detail);
        return encoded;
      }
      options.encodeTail?.(device, encoder, textures);
      if (options.signal?.aborted) {
        abandon('Frame graph aborted before submission');
        return refusal('aborted', 'Frame graph aborted before submission');
      }
      const current = this.owner.readDevice(generation);
      if (!current.ok || current.value !== device) {
        abandon('GPU context changed before submission');
        return refusal('device-lost', 'GPU context changed before submission');
      }
      const prepared = options.publication?.prepare(encoder);
      if (options.publication && (!prepared || typeof prepared.ok !== 'boolean')) {
        if (prepared && typeof prepared === 'object' && 'then' in prepared) {
          void Promise.resolve(prepared).catch(() => undefined);
        }
        abandon('Frame graph publication returned no synchronous Result');
        return refusal('faulted', 'Frame graph publication returned no synchronous Result');
      }
      if (prepared && !prepared.ok) {
        abandon(prepared.detail);
        return prepared;
      }
      if (options.signal?.aborted) {
        abandon('Frame graph aborted after publication preparation');
        return refusal('aborted', 'Frame graph aborted after publication preparation');
      }
      const afterPreparation = this.owner.readDevice(generation);
      if (!afterPreparation.ok || afterPreparation.value !== device) {
        abandon('GPU context changed after publication preparation');
        return refusal('device-lost', 'GPU context changed after publication preparation');
      }
      const submitted = this.submissions.submit(encoder);
      if (!submitted.ok) {
        abandon(submitted.detail);
        return submitted;
      }
      ticket = submitted.value;
    } catch (error) {
      abandon(`Frame graph encode or submit failed: ${detail(error)}`);
      return refusal('faulted', `Frame graph encode or submit failed: ${detail(error)}`);
    }
    let stopTerminal = () => {};
    const terminal = new Promise<never>((_resolve, reject) => {
      stopTerminal = this.owner.onTerminal(() => reject(Error('GPU context became terminal')));
    });
    const completed = (async (): Promise<Result<ReadonlyMap<string, TextureLease>>> => {
      let published = false;
      try {
        await Promise.race([
          ticket.completed.then((result) => {
            if (!result.ok) throw Error(result.detail);
          }),
          terminal,
        ]);
        const current = this.owner.readDevice(generation);
        if (!current.ok || current.value !== device)
          return refusal('device-lost', 'GPU context lost before graph publication');
        if (options.signal?.aborted) return refusal('aborted', 'Frame graph aborted after submission');
        if (leases.some((lease) => !lease.read().ok))
          return refusal('stale', 'Frame graph pool closed before publication');
        const outputs = new Map<string, TextureLease>();
        for (const slot of plan.textureSlots) {
          if (!outputSlots.has(slot.slot)) continue;
          for (const id of slot.resourceIds)
            if (plan.outputs.includes(id)) {
              outputs.set(id, leases[slot.slot]);
            }
        }
        published = true;
        return success(outputs as ReadonlyMap<string, TextureLease>);
      } catch (error) {
        const current = this.owner.readDevice(generation);
        return current.ok
          ? refusal('faulted', `Frame graph submission did not complete: ${detail(error)}`)
          : current;
      } finally {
        stopTerminal();
        for (const [index, lease] of leases.entries()) {
          if (!published || !outputSlots.has(index)) lease.release();
        }
      }
    })();
    return success({ deviceGeneration: generation, ticket, completed });
  }
}
