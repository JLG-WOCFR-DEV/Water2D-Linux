import { refusal, sameRevision, success, validBounds, type Lease, type Result, type Revision } from '../../../contracts/common';
import { PublicationOwner } from '../../../contracts/publication';
import type { ParticleViews } from '../../../contracts/simulation';
import type { FieldStorage, SurfaceField, SurfaceViews } from '../../../contracts/surface';

export type WorldSurfaceMetadata = Omit<SurfaceViews, 'revision' | 'publication' | 'storage'>;
/** Snapshot-only SurfaceField adapter. Two disjoint slots preserve the prior publication on cancellation.
 * The source is an owned frozen SI snapshot; arbitrary live simulation leases are refused, not reinterpreted.
 * GPU hooks only encode the precomputed snapshot field; all lease/publication behaviour is shared with the CPU fake.
 */
export function createSnapshotSurfaceField(metadata: WorldSurfaceMetadata, frozenSource: ParticleViews,
  slots: readonly [FieldStorage, FieldStorage], encode: (encoder: GPUCommandEncoder, slot: number) => void,
  destroy: () => void, ownerId: string, deviceLost?: Promise<unknown>): SurfaceField {
  if (!sameRevision(metadata.sourceRevision, frozenSource.revision) || frozenSource.units !== 'si' || frozenSource.dimension !== 3
    || !Number.isSafeInteger(frozenSource.liveCount) || frozenSource.liveCount < 1 || frozenSource.channels.position?.strideBytes !== 16
    || metadata.dimension !== 3 || !validBounds(metadata.bounds, 3)) throw new Error('Invalid frozen SI field metadata/source');
  const count = frozenSource.liveCount;
  const sourceRevision = Object.freeze({ ...frozenSource.revision });
  const position = { ...frozenSource.channels.position };
  const meta: WorldSurfaceMetadata = { ...metadata, sourceRevision, nodeCount: [...metadata.nodeCount], voxelSizeMetres: [...metadata.voxelSizeMetres],
    bounds: { min: [...metadata.bounds.min], max: [...metadata.bounds.max] }, certificate: { ...metadata.certificate } };
  const owner = new PublicationOwner<SurfaceViews | null>({ ownerId, deviceGeneration: sourceRevision.deviceGeneration, epoch: 0, revision: 0, allocationGeneration: 0 }, null);
  let active = 0, pending: object | null = null, disposed = false, lost = false, retired = false;
  const retire = () => { if (!retired) { retired = true; destroy(); } };
  const expired = () => disposed ? 'disposed' as const : lost ? 'device-lost' as const : 'stale' as const;
  void deviceLost?.then(() => { if (!disposed) { lost = true; pending = null; owner.deviceLost(); retire(); } });
  const tickets = new Set<string>();
  const sourceMatches = (source: Lease<ParticleViews>): Result<void> => {
    const read = source.read(); if (!read.ok) return read;
    const view = read.value, p = view.channels.position;
    if (!sameRevision(view.revision, sourceRevision) || !sameRevision(source.revision, sourceRevision)
      || view.dimension !== 3 || view.units !== 'si' || view.liveCount !== count || !p || p.buffer !== position.buffer
      || p.byteOffset !== position.byteOffset || p.byteLength !== position.byteLength || p.strideBytes !== 16) return refusal('stale', 'Field belongs to a different frozen SI particle snapshot');
    return success(undefined);
  };
  return {
    acquire(options) {
      const lease = owner.acquire(options); if (!lease.ok) return lease;
      const read = lease.value.read();
      if (!read.ok || !read.value) { lease.value.release(); return refusal('busy', 'No completed world field'); }
      return success({ revision: lease.value.revision, read: () => {
        const current = lease.value.read(); return current.ok && current.value ? success(current.value) : current.ok ? refusal('busy', 'No completed world field') : current;
      }, release: lease.value.release });
    },
    encodeBuild(encoder, source) {
      if (disposed) return refusal('disposed', 'World field disposed');
      if (lost) return refusal('device-lost', 'World field device lost');
      const matched = sourceMatches(source); if (!matched.ok) return matched;
      const begun = owner.begin('step'); if (!begun.ok) return begun;
      const token = {}, candidateSlot = 1 - active, revision: Revision = { ...owner.revision, revision: owner.revision.revision + 1 };
      const candidate: SurfaceViews = { ...meta, storage: slots[candidateSlot], revision, publication: 'encoded' };
      let submitted = false; const leases = new Set<object>(); pending = token;
      try { encode(encoder, candidateSlot); } catch (error) { begun.value.cancel(); pending = null; return refusal('faulted', String(error)); }
      const current = () => !disposed && !lost && pending === token;
      return success({
        acquireEncodedField() {
          if (!current() || submitted) return refusal(expired(), 'Candidate is no longer borrowable');
          const record = {}; leases.add(record);
          return success({ revision, read: () => current() && !submitted && leases.has(record) ? success(candidate) : refusal(expired(), 'Candidate lease expired'), release: () => { leases.delete(record); } });
        },
        cancel() {
          const result = begun.value.cancel(); if (result.ok) pending = null; return result;
        },
        async submit(ticket) {
          if (!current()) return refusal(expired(), 'Candidate expired');
          if (submitted || tickets.has(ticket.id)) return refusal('invalid-input', 'Submission ticket already consumed');
          if (leases.size) return refusal('busy', 'Release encoded field leases before submission');
          if (!ticket.id || ticket.deviceGeneration !== revision.deviceGeneration) return refusal('invalid-input', 'Wrong submission device or empty ticket');
          const before = sourceMatches(source); if (!before.ok) return before;
          const marked = begun.value.markSubmitted(); if (!marked.ok) return marked;
          submitted = true; tickets.add(ticket.id);
          try {
            const done = await ticket.completed;
            if (!current()) return refusal(expired(), 'Field invalidated while GPU work was in flight');
            const after = sourceMatches(source);
            if (!done.ok || !after.ok) { pending = null; return begun.value.failAfterSubmission(!done.ok ? done.detail : 'Snapshot lease expired during submission'); }
            const result = begun.value.complete({ ...candidate, publication: 'published' });
            if (result.ok) active = candidateSlot; pending = null; return result;
          } catch (error) { pending = null; return begun.value.failAfterSubmission(String(error)); }
        },
      });
    },
    dispose() { if (disposed) return; disposed = true; pending = null; owner.dispose(); retire(); },
  };
}

/** CPU contract fake. Its texture tokens are opaque objects, never real GPU allocations. */
export function createWorldSurfaceFieldFake(metadata: WorldSurfaceMetadata, source: ParticleViews, deviceLost?: Promise<unknown>): SurfaceField {
  const slots = [0, 1].map(slot => ({ kind: 'texture' as const, format: 'r32float' as const, texture: { fakeWorldSlot: slot } as unknown as GPUTexture })) as [FieldStorage, FieldStorage];
  return createSnapshotSurfaceField(metadata, source, slots, () => {}, () => {}, 'world-surface-fake', deviceLost);
}
