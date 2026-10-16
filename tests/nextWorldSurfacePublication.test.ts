import { describe, expect, it } from 'vitest';
import { success, refusal, type Result } from '../src/next/contracts/common';
import { PublicationOwner } from '../src/next/contracts/publication';
import type { ParticleViews, SubmissionTicket } from '../src/next/contracts/simulation';
import { createWorldSurfaceFieldFake, type WorldSurfaceMetadata } from '../src/next/render/core/world/publication';

const stamp = { ownerId: 'frozen-si', deviceGeneration: 1, epoch: 0, revision: 3, allocationGeneration: 0 };
function fixture(deviceLost?: Promise<unknown>) {
  const source: ParticleViews = { revision: stamp, publication: 'published', dimension: 3, units: 'si', capacity: 1, liveCount: 1,
    channels: { position: { buffer: {} as GPUBuffer, byteOffset: 0, byteLength: 16, strideBytes: 16 } } };
  const metadata: WorldSurfaceMetadata = { sourceRevision: stamp, dimension: 3, bounds: { min: [0, 0, 0], max: [1, 1, 1] }, velocity: null, nodeCount: [3, 3, 3], voxelSizeMetres: [0.5, 0.5, 0.5],
    validity: { kind: 'whole-domain' }, logicalBytes: 108, certificate: { reference: 'declared-reconstruction', quantity: 'signed-distance-metres', sign: 'negative-inside', zero: 'boundary', quantizationError: 0, interpolationError: 0, evaluationError: 0, lipschitzUpper: 2, outside: 'unknown' } };
  const field = createWorldSurfaceFieldFake(metadata, source, deviceLost), sourceOwner = new PublicationOwner(stamp, source), lease = sourceOwner.acquire();
  if (!lease.ok) throw new Error(lease.detail);
  const build = () => { const result = field.encodeBuild({} as GPUCommandEncoder, lease.value); if (!result.ok) throw new Error(result.detail); return result.value; };
  const ticket = (id = 'submitted-1', completed: Promise<Result<void>> = Promise.resolve(success(undefined))): SubmissionTicket => ({ id, deviceGeneration: 1, completed });
  return { field, source, sourceOwner, lease: lease.value, build, ticket, metadata };
}
describe('M13 SurfaceField snapshot publication contract, GPU-free fake', () => {
  it('refuses mismatched source metadata and non-SI or interleaved channels before any GPU allocation', () => {
    const f = fixture();
    expect(() => createWorldSurfaceFieldFake({ ...f.metadata, sourceRevision: { ...stamp, revision: 4 } }, f.source)).toThrow('metadata/source');
    expect(() => createWorldSurfaceFieldFake(f.metadata, { ...f.source, units: 'legacy-world' as never })).toThrow('metadata/source');
    expect(() => createWorldSurfaceFieldFake(f.metadata, { ...f.source, channels: { position: { ...f.source.channels.position, strideBytes: 80 } } })).toThrow('metadata/source');
  });
  it('publishes only after the submission fence, with distinct field and source revisions', async () => {
    const f = fixture(); expect(f.field.acquire()).toMatchObject({ code: 'busy' });
    const tx = f.build(), encoded = tx.acquireEncodedField(); if (!encoded.ok) throw new Error(encoded.detail);
    expect(encoded.value.read()).toMatchObject({ value: { publication: 'encoded', sourceRevision: stamp, revision: { ownerId: 'world-surface-fake', revision: 1 } } });
    expect(await tx.submit(f.ticket())).toMatchObject({ code: 'busy' }); encoded.value.release(); encoded.value.release();
    let finish!: (value: Result<void>) => void; const pending = tx.submit(f.ticket('fence', new Promise(resolve => { finish = resolve; })));
    expect(f.field.acquire()).toMatchObject({ code: 'busy' }); expect(tx.cancel()).toMatchObject({ code: 'unsupported' });
    finish(success(undefined)); expect(await pending).toMatchObject({ ok: true, value: { revision: 1 } });
    expect(encoded.value.read()).toMatchObject({ code: 'stale' }); const published = f.field.acquire(); if (!published.ok) throw new Error(published.detail);
    expect(published.value.read()).toMatchObject({ value: { publication: 'published', sourceRevision: stamp } });
    expect(f.field.encodeBuild({} as GPUCommandEncoder, f.lease)).toMatchObject({ code: 'busy' });
    published.value.release(); expect(published.value.read()).toMatchObject({ code: 'stale' }); f.lease.release(); f.field.dispose();
  });
  it('cancels an encoded candidate without replacing the prior completed texture', async () => {
    const f = fixture(); expect((await f.build().submit(f.ticket())).ok).toBe(true);
    const first = f.field.acquire(); if (!first.ok) throw new Error(first.detail); const before = first.value.read(); first.value.release();
    const next = f.build(), encoded = next.acquireEncodedField(); if (!encoded.ok) throw new Error(encoded.detail);
    expect(next.cancel().ok).toBe(true); expect(encoded.value.read()).toMatchObject({ code: 'stale' });
    const after = f.field.acquire(); if (!after.ok) throw new Error(after.detail); expect(after.value.read()).toEqual(before); after.value.release();
  });
  it('rejects a foreign source buffer and wrong device ticket, and prevents reuse of a consumed ticket', async () => {
    const f = fixture(), other = fixture();
    expect(f.field.encodeBuild({} as GPUCommandEncoder, other.lease)).toMatchObject({ code: 'stale' });
    const tx = f.build(); expect(await tx.submit({ ...f.ticket(), deviceGeneration: 2 })).toMatchObject({ code: 'invalid-input' });
    expect((await tx.submit(f.ticket('one'))).ok).toBe(true); expect(await f.build().submit(f.ticket('one'))).toMatchObject({ code: 'invalid-input' });
  });
  it('faults a submitted build on a failed fence or source lease revocation', async () => {
    for (const revoke of [false, true]) {
      const f = fixture(), tx = f.build(); let finish!: (value: Result<void>) => void;
      const pending = tx.submit(f.ticket('fail', new Promise(resolve => { finish = resolve; })));
      if (revoke) f.lease.release(); finish(revoke ? success(undefined) : refusal('device-lost', 'test loss'));
      expect(await pending).toMatchObject({ code: 'faulted' }); expect(f.field.acquire()).toMatchObject({ code: 'faulted' });
    }
  });
  it('rechecks expected revisions and abort signals, owns metadata, and revokes leases on disposal', async () => {
    const f = fixture(); (f.metadata.bounds.min as unknown as number[])[0] = -10;
    await f.build().submit(f.ticket()); expect(f.field.acquire({ expected: stamp })).toMatchObject({ code: 'stale' });
    const controller = new AbortController(); controller.abort(); expect(f.field.acquire({ signal: controller.signal })).toMatchObject({ code: 'aborted' });
    const lease = f.field.acquire(); if (!lease.ok) throw new Error(lease.detail); expect(lease.value.read()).toMatchObject({ value: { bounds: { min: [0, 0, 0] } } });
    f.field.dispose(); expect(lease.value.read()).toMatchObject({ code: 'disposed' }); expect(f.field.acquire()).toMatchObject({ code: 'disposed' }); lease.value.release();
  });
  it('revokes published and encoded leases on device loss, including a pending submission', async () => {
    for (const phase of ['published', 'encoded', 'submitted'] as const) {
      let lose!: () => void; const f = fixture(new Promise(resolve => { lose = () => resolve(undefined); }));
      await f.build().submit(f.ticket()); const published = f.field.acquire(); if (!published.ok) throw new Error(published.detail);
      if (phase === 'published') { lose(); await Promise.resolve(); expect(published.value.read()).toMatchObject({ code: 'device-lost' }); }
      else if (phase === 'encoded') { published.value.release(); const encoded = f.build().acquireEncodedField(); if (!encoded.ok) throw new Error(encoded.detail); lose(); await Promise.resolve(); expect(encoded.value.read()).toMatchObject({ code: 'device-lost' }); encoded.value.release(); }
      else { published.value.release(); const tx = f.build(); let finish!: (value: Result<void>) => void;
        const pending = tx.submit(f.ticket('lost-fence', new Promise(resolve => { finish = resolve; }))); lose(); await Promise.resolve(); finish(success(undefined)); expect(await pending).toMatchObject({ code: 'device-lost' }); }
      expect(f.field.acquire()).toMatchObject({ code: 'device-lost' }); expect(f.field.encodeBuild({} as GPUCommandEncoder, f.lease)).toMatchObject({ code: 'device-lost' }); f.field.dispose();
    }
  });
});
