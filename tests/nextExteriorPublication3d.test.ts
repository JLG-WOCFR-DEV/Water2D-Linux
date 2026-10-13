import { describe, expect, it, vi } from 'vitest';
import { refusal, success, type Result } from '../src/next/contracts/common';
import type { ExteriorGpuPilot3d } from '../src/next/mpm/exteriorGpuPilot3d';
import { packExteriorMpm3d } from '../src/next/mpm/exteriorBox3d';
import { ExteriorMpmPublication3d } from '../src/next/mpm/exteriorPublication3d';
import { exteriorParticleViews3d, packExteriorParticleMetadata3d } from '../src/next/mpm/exteriorParticleViews3d';
import { snapshotExteriorMpm3d } from '../src/next/mpm/exteriorSnapshot3d';
import { params } from '../src/next/params';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';
import { GpuSubmissionOwner } from '../src/next/runtime/GpuSubmissionOwner';

const source = freshPreviewGravityScene();
const scene = { ...source,
  tank: { ...source.tank, bounds: { min: [0.5, 0.8, 0.5] as const, max: [1.5, 1.5, 1.5] as const } },
  world: { bounds: { min: [0, 0, 0] as const, max: [2.4, 2.4, 2.4] as const },
    boundary: 'closed' as const, tankTopBoundary: 'open' as const, exteriorColliderIds: ['plateau'] },
  colliders: [{ id: 'plateau', shape: { kind: 'box' as const,
    halfExtentMetres: [0.9, 0.1, 0.9] as const },
    transform: { position: [1.2, 0.35, 1.2] as const,
      orientation: [0, 0, 0, 1] as const, scale: [1, 1, 1] as const }, friction: 0 }],
};
const grid = { nodeDimensions: [25, 25, 25] as const,
  originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2] as const,
  nodeOccupancyMax: 1, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
  speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
const packet = packExteriorMpm3d(scene, params, grid, 0.001, [{
  positionMetres: [1.2, 1.2, 1.2], velocityMPerSecond: [0, 0, 0],
  massKg: 0.2, restVolumeM3: 0.0002, J: 1, affine: Array(9).fill(0),
  deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
}], limits);
if (!packet.ok) throw new Error(packet.detail);
const validPacket = packet.value;
const balanceGrid = { originMetres: [0, 0, 0] as const,
  dimensions: [48, 48, 48] as const,
  voxelSizeMetres: 0.05, supportRadiusMetres: 0.15 };
const initial = snapshotExteriorMpm3d({ scene,
  revision: { ownerId: 'rf23-publication', deviceGeneration: 1, epoch: 0,
    revision: 0, allocationGeneration: 0 },
  capacity: 1, completedSeconds: 0, tick: 0, packed: validPacket.transfer.particles,
  identities: [{ id: 1, material: 0, dye: 0, colorLinear: [1, 1, 1, 1] }],
  state: { grid, limits, debtSeconds: 0, rngState: [1], nextParticleId: 2 },
  bodyStates: [], emitterStates: [] }, params);
if (!initial.ok) throw new Error(initial.detail);
const take = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(result.detail); return result.value; };
const encoder = () => ({ finish: () => ({}) }) as GPUCommandEncoder;
function pilot(candidateBytesOverride?: number) {
  let seeds = 0, disposals = 0, cancellations = 0, reservations = 0, abandonments = 0, gpuStatus = 0;
  let alterCandidate: ((candidate: Float32Array) => void) | null = null;
  const buffers = [{ slot: 0 }, { slot: 1 }] as unknown as [GPUBuffer, GPUBuffer];
  const metadata = { slot: 'metadata' } as unknown as GPUBuffer;
  let metadataBytes: Uint8Array | null = null;
  let loseDevice!: (info: GPUDeviceLostInfo) => void;
  const lost = new Promise<GPUDeviceLostInfo>(resolve => { loseDevice = resolve; });
  const fences: Array<() => void> = [];
  const device = { lost, queue: { submit: vi.fn(), onSubmittedWorkDone: vi.fn(() =>
    new Promise<void>(resolve => { fences.push(resolve); })) } } as unknown as GPUDevice;
  const submissions = take(GpuSubmissionOwner.create(device, 1));
  const api: ExteriorGpuPilot3d = {
    device, deviceGeneration: 1, residentBytes: 4096, particleCount: 1, slots: validPacket.transfer.slots,
    seed: () => { seeds++; return success(undefined); },
    seedMetadata: bytes => { metadataBytes = new Uint8Array(bytes); return success(metadata); },
    sourceBuffer: index => success(buffers[index]),
    encodeStep: (sourcePacket, sourceIndex) => {
      let consumed = false, sealed = false, reserved = false;
      return success({ candidateBuffer: buffers[1 - sourceIndex],
        candidateBytes: candidateBytesOverride ?? sourcePacket.transfer.particles.byteLength,
        sealReadback: () => { sealed = true; return success(undefined); },
        reserveSubmission: () => {
          if (!sealed || consumed || reserved) return refusal('stale', 'Not sealable');
          reserved = true; reservations++; return success(undefined);
        },
        abandonSubmission: () => {
          if (!reserved || consumed) return refusal('stale', 'Not reserved');
          consumed = true; abandonments++; return success(undefined);
        },
        submit: async ticket => {
          if (consumed || !reserved) return refusal('stale', 'Not reserved or consumed');
          consumed = true;
          const completed = await ticket.completed;
          const candidate = new Float32Array(sourcePacket.transfer.particles);
          alterCandidate?.(candidate);
          return completed.ok ? success({ candidate,
            status: gpuStatus, externalImpulseKgMPerSecond: [0, 0, 0], externalWorkJ: 0,
            wallImpulseKgMPerSecond: [0, 0, 0],
            wallImpulseYKgMPerSecond: 0, particleContacts: 0 }) : completed;
        },
        cancel: () => { if (consumed) return refusal('unsupported', 'Submitted');
          consumed = true; cancellations++; return success(undefined); },
      });
    },
    step: async () => refusal('unsupported', 'Use external encoding'),
    readSource: async () => refusal('unsupported', 'No GPU in unit test'),
    dispose: () => { disposals++; },
  };
  return { api, buffers, metadata, metadataBytes: () => metadataBytes,
    submissions, device, complete: () => fences.shift()?.(),
    lose: () => loseDevice({ reason: 'destroyed', message: 'test loss' } as GPUDeviceLostInfo),
    stats: () => ({ seeds, disposals, cancellations, reservations, abandonments }), setStatus: (value: number) => { gpuStatus = value; },
    setCandidateMutation: (mutate: (candidate: Float32Array) => void) => { alterCandidate = mutate; } };
}

describe('RF-23 exterior publication owner', () => {
  it('holds a zero-substep frame and its source buffer through the shared GPU fence', async () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const shared = encoder();
    const frame = take(owner.encodeTimeOnly(shared, 0.0001));
    expect(frame.plan).toEqual({ requestedSeconds: 0.0001, encodedSeconds: 0,
      returnedSeconds: 0.0001, substepSeconds: 0, substeps: 0 });
    const candidate = take(frame.acquireEncodedPacked());
    expect(take(candidate.read())).toMatchObject({ publication: 'encoded',
      buffer: gpu.buffers[0], sourceRevision: { revision: 0 }, revision: { revision: 1 } });
    expect(frame.prepareExternalSubmission()).toMatchObject({ ok: false, code: 'busy' });
    candidate.release();
    expect(frame.prepareExternalSubmission().ok).toBe(true);
    expect(owner.revision.revision).toBe(0);
    await expect(owner.snapshot()).resolves.toMatchObject({ ok: false, code: 'busy' });
    const ticket = take(gpu.submissions.submit(shared));
    expect(await frame.submit({ ...ticket })).toMatchObject({ ok: false, code: 'invalid-input' });
    const pending = frame.submit(ticket);
    owner.dispose();
    expect(gpu.stats().disposals).toBe(0);
    gpu.complete();
    expect(await pending).toMatchObject({ ok: false, code: 'disposed' });
    expect(gpu.stats().disposals).toBe(1);
  });
  it('rejects a time-only frame when the state admits a physical substep', () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    expect(owner.encodeTimeOnly(encoder(), 1)).toMatchObject({ ok: false, code: 'budget' });
    expect(owner.revision.revision).toBe(0);
    owner.dispose();
  });
  it('retains a time-only source after an external ticket failure until queue retirement', async () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const frame = take(owner.encodeTimeOnly(encoder(), 0.0001));
    expect(frame.prepareExternalSubmission().ok).toBe(true);
    expect(frame.failExternalSubmission('ticket unavailable')).toMatchObject({ ok: false, code: 'faulted' });
    owner.dispose();
    expect(gpu.stats().disposals).toBe(0);
    gpu.complete();
    await vi.waitFor(() => expect(gpu.stats().disposals).toBe(1));
  });
  it('publishes only time debt for a zero-substep GPU frame and preserves cancellation', async () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const cancelled = take(owner.encodeTimeOnly(encoder(), 0.0001));
    expect(cancelled.cancel().ok).toBe(true);
    expect(owner.revision.revision).toBe(0);
    const frame = take(owner.encodeTimeOnly(encoder(), 0.0002));
    const ticket = take(frame.issueTicket());
    expect(owner.revision.revision).toBe(0);
    const pending = frame.submit(ticket);
    gpu.complete();
    const report = take(await pending);
    expect(report).toMatchObject({ revision: { revision: 1 }, encodedSeconds: 0,
      returnedSeconds: 0.0002, completedSeconds: 0, tick: 0, consumedCommands: 0,
      externalImpulseKgMPerSecond: [0, 0, 0], externalWorkJ: 0 });
    const checkpoint = take(await owner.snapshot());
    expect(checkpoint).toMatchObject({ revision: { revision: 1 }, tick: 0,
      completedSeconds: 0, backendState: { values: { debtSeconds: 0.0002 } } });
    const next = take(owner.acquirePublishedPacked());
    expect(take(next.read()).buffer).toBe(gpu.buffers[0]);
    next.release();
    owner.dispose();
  });
  it('admits replacement only when no source lease or candidate is pending', () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const lease = take(owner.acquireParticles());
    expect(owner.canReplace()).toMatchObject({ ok: false, code: 'busy' });
    lease.release();
    expect(owner.canReplace({ expected: { ...owner.revision, revision: 1 } }))
      .toMatchObject({ ok: false, code: 'stale' });
    const frame = take(owner.encodeTimeOnly(encoder(), 0.0001));
    expect(owner.canReplace()).toMatchObject({ ok: false, code: 'busy' });
    expect(frame.cancel().ok).toBe(true);
    expect(owner.canReplace().ok).toBe(true);
    owner.dispose();
  });
  it('dispatches a v2 advance and a single physical step from the current debt', async () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const time = take(owner.encodeFrame(encoder(), { kind: 'advance', seconds: 0.0001 }));
    expect(time.plan.substeps).toBe(0);
    const timeTicket = take(time.issueTicket());
    const timePending = time.submit(timeTicket);
    gpu.complete();
    expect(take(await timePending)).toMatchObject({ tick: 0, returnedSeconds: 0.0001 });
    const physical = take(owner.encodeFrame(encoder(), { kind: 'single-step' }));
    expect(physical.plan.substeps).toBe(1);
    expect(physical.plan.encodedSeconds).toBeGreaterThan(0);
    expect(physical.plan.returnedSeconds).toBeCloseTo(0, 12);
    const physicalTicket = take(physical.issueTicket());
    const physicalPending = physical.submit(physicalTicket);
    gpu.complete();
    expect(take(await physicalPending)).toMatchObject({ tick: 1, revision: { revision: 2 } });
    owner.dispose();
  });
  it('returns excess advance time after its one-substep budget', () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const frame = take(owner.encodeFrame(encoder(), { kind: 'advance', seconds: 0.02 }));
    expect(frame.plan.substeps).toBe(1);
    expect(frame.plan.returnedSeconds).toBeGreaterThan(0);
    expect(frame.cancel().ok).toBe(true);
    owner.dispose();
  });
  it('reports a continuous kernel share at the rim without changing center classification', () => {
    const atRim = new Float32Array(validPacket.transfer.particles);
    atRim[1] = scene.tank.bounds.max[1];
    const checkpoint = snapshotExteriorMpm3d({ scene,
      revision: initial.value.revision, capacity: 1, completedSeconds: 0,
      tick: 0, packed: atRim,
      identities: [{ id: 1, material: 0, dye: 0, colorLinear: [1, 1, 1, 1] }],
      state: { grid, limits, debtSeconds: 0, rngState: [1], nextParticleId: 2 },
      bodyStates: [], emitterStates: [] }, params);
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, take(checkpoint), params, gpu.submissions));
    const balance = take(owner.materialBalance(balanceGrid));
    expect(balance.centerTankMassKg).toBe(balance.totalMassKg);
    expect(balance.tankMassKg / balance.totalMassKg).toBeCloseTo(0.5, 10);
    expect(balance.tankMaterialVolumeCubicMetres
      + balance.exteriorMaterialVolumeCubicMetres
      + balance.escapedWorldMaterialVolumeCubicMetres)
      .toBeCloseTo(balance.totalMaterialVolumeCubicMetres, 12);
    owner.dispose();
  });
  it('keeps per-slot identity and dye in a distinct interleaved GPU sidecar', () => {
    const identities = [
      { id: 7, material: 0, dye: 0.25, colorLinear: [0.2, 0.4, 0.6, 1] as const },
      { id: 9, material: 1, dye: 0.75, colorLinear: [0.8, 0.1, 0.3, 1] as const },
    ];
    const bytes = packExteriorParticleMetadata3d(identities), data = new DataView(bytes.buffer);
    expect(bytes.byteLength).toBe(64);
    expect([data.getUint32(0, true), data.getUint32(4, true), data.getUint32(8, true)])
      .toEqual([1, 7, 0]);
    expect([data.getUint32(32, true), data.getUint32(36, true), data.getUint32(40, true)])
      .toEqual([1, 9, 1]);
    expect(data.getFloat32(44, true)).toBe(0.75);
    const physical = { size: 288 } as GPUBuffer, metadata = { size: 64 } as GPUBuffer;
    const view = exteriorParticleViews3d(initial.value.revision, 'published', physical, metadata, 2);
    expect(view.channels.deformation.byteOffset + view.channels.deformation.byteLength).toBe(288);
    expect(view.channels.color.byteOffset + view.channels.color.byteLength).toBe(64);
    expect(view.channels.id.buffer).toBe(metadata);
  });
  it('holds publication until the GPU ticket resolves and snapshots the accepted state', async () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    expect(gpu.stats().seeds).toBe(1);
    const initialBalance = take(owner.materialBalance(balanceGrid));
    expect(initialBalance).toMatchObject({ revision: { revision: 0 },
      reconstruction: 'discrete-normalized-kernel' });
    expect(initialBalance.totalMassKg).toBeCloseTo(validPacket.transfer.particles[8], 12);
    expect(initialBalance.totalMaterialVolumeCubicMetres)
      .toBeCloseTo(validPacket.transfer.particles[9], 12);
    expect(initialBalance.escapedWorldMassKg).toBeGreaterThanOrEqual(0);
    expect(initialBalance.lateralMaterialVolumeCubicMetres).toBeGreaterThanOrEqual(0);
    expect(initialBalance.tankMaterialVolumeCubicMetres
      + initialBalance.exteriorMaterialVolumeCubicMetres
      + initialBalance.escapedWorldMaterialVolumeCubicMetres)
      .toBeCloseTo(initialBalance.totalMaterialVolumeCubicMetres, 12);
    expect(owner.materialBalance({ ...balanceGrid,
      originMetres: [0.1, 0, 0] as const })).toMatchObject({ ok: false, code: 'invalid-input' });
    const lease = take(owner.acquire());
    expect(owner.encodeOneStep(encoder(), 0.003)).toMatchObject({ ok: false, code: 'busy' });
    const view = take(lease.read());
    (view.particles[0].affine as number[])[0] = 99;
    expect(take(lease.read()).particles[0].affine[0]).toBe(0);
    lease.release(); lease.release();
    const fullGpu = take(owner.acquireParticles());
    const fullView = take(fullGpu.read());
    expect(fullView).toMatchObject({ publication: 'published', liveCount: 1,
      channels: { position: { buffer: gpu.buffers[0], byteOffset: 0, strideBytes: 144 },
        deformation: { byteOffset: 96, byteLength: 48, strideBytes: 144 },
        id: { buffer: gpu.metadata, byteOffset: 4, strideBytes: 32 },
        color: { byteOffset: 16, byteLength: 16, strideBytes: 32 } } });
    expect(new DataView(gpu.metadataBytes()!.buffer).getUint32(4, true)).toBe(1);
    expect(owner.encodeOneStep(encoder(), 0.003)).toMatchObject({ ok: false, code: 'busy' });
    fullGpu.release();
    expect(fullGpu.read()).toMatchObject({ ok: false, code: 'stale' });
    const publishedGpu = take(owner.acquirePublishedPacked());
    expect(take(publishedGpu.read())).toMatchObject({ publication: 'published',
      buffer: gpu.buffers[0], strideBytes: 144, capacity: 1 });
    expect(owner.encodeOneStep(encoder(), 0.003)).toMatchObject({ ok: false, code: 'busy' });
    publishedGpu.release();
    expect(publishedGpu.read()).toMatchObject({ ok: false, code: 'stale' });
    const cancelled = take(owner.encodeOneStep(encoder(), 0.003));
    const discarded = take(cancelled.acquireEncodedPacked());
    expect(take(discarded.read()).buffer).toBe(gpu.buffers[1]);
    expect(cancelled.cancel().ok).toBe(true);
    expect(discarded.read()).toMatchObject({ ok: false, code: 'stale' });
    discarded.release();
    expect(gpu.stats().cancellations).toBe(1);
    expect(owner.revision.revision).toBe(0);
    const transaction = take(owner.encodeOneStep(encoder(), 0.003));
    const candidate = take(transaction.acquireEncodedPacked());
    const candidateFull = take(transaction.acquireEncodedParticles());
    expect(take(candidateFull.read())).toMatchObject({ publication: 'encoded',
      channels: { position: { buffer: gpu.buffers[1] }, dye: { buffer: gpu.metadata } } });
    expect(take(candidate.read())).toMatchObject({ publication: 'encoded',
      buffer: gpu.buffers[1], sourceRevision: { revision: 0 }, revision: { revision: 1 } });
    expect(transaction.issueTicket()).toMatchObject({ ok: false, code: 'busy' });
    candidate.release(); candidate.release(); candidateFull.release();
    expect(candidate.read()).toMatchObject({ ok: false, code: 'stale' });
    const ticket = take(transaction.issueTicket());
    expect(transaction.acquireEncodedPacked()).toMatchObject({ ok: false, code: 'stale' });
    expect(await transaction.submit({ deviceGeneration: 1, id: ticket.id,
      completed: ticket.completed })).toMatchObject({ ok: false, code: 'invalid-input' });
    const pending = transaction.submit(ticket);
    expect(owner.revision.revision).toBe(0);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'busy' });
    expect(owner.materialBalance(balanceGrid)).toMatchObject({ ok: false, code: 'busy' });
    expect(transaction.cancel()).toMatchObject({ ok: false, code: 'unsupported' });
    gpu.complete();
    const report = take(await pending);
    expect(report.revision.revision).toBe(1);
    expect(report.tick).toBe(1);
    expect(report.completedSeconds).toBe(report.encodedSeconds);
    expect(report.returnedSeconds + report.encodedSeconds).toBe(report.requestedSeconds);
    const nextBalance = take(owner.materialBalance(balanceGrid));
    expect(nextBalance.revision.revision).toBe(1);
    expect(nextBalance.totalMassKg).toBeCloseTo(initialBalance.totalMassKg, 12);
    const nextGpu = take(owner.acquirePublishedPacked());
    expect(take(nextGpu.read())).toMatchObject({ publication: 'published',
      buffer: gpu.buffers[1], revision: { revision: 1 } });
    nextGpu.release();
    expect(await transaction.submit(ticket)).toMatchObject({ ok: false, code: 'stale' });
    const snapshot = take(await owner.snapshot());
    expect(snapshot.revision.revision).toBe(1);
    expect(snapshot.tick).toBe(1);
    expect(snapshot.backendState.values.debtSeconds).toBe(report.returnedSeconds);
    owner.dispose();
    expect(gpu.stats().disposals).toBe(1);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'disposed' });
    expect(nextGpu.read()).toMatchObject({ ok: false, code: 'disposed' });
  });
  it('holds published GPU leases through disposal and releases the pilot exactly once', () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const packed = take(owner.acquirePublishedPacked());
    const particles = take(owner.acquireParticles());
    expect(take(packed.read()).buffer).toBe(gpu.buffers[0]);
    owner.dispose();
    expect(gpu.stats().disposals).toBe(0);
    expect(packed.read()).toMatchObject({ ok: false, code: 'disposed' });
    expect(particles.read()).toMatchObject({ ok: false, code: 'disposed' });
    packed.release(); packed.release();
    expect(gpu.stats().disposals).toBe(0);
    particles.release(); particles.release();
    expect(gpu.stats().disposals).toBe(1);
  });

  it('retires published GPU leases immediately on device loss', () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const packed = take(owner.acquirePublishedPacked());
    owner.deviceLost();
    expect(packed.read()).toMatchObject({ ok: false, code: 'device-lost' });
    expect(gpu.stats().disposals).toBe(1);
    packed.release(); owner.dispose(); owner.deviceLost();
    expect(gpu.stats().disposals).toBe(1);
  });

  it('retires a lease held after disposal when the device is subsequently lost', () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const packed = take(owner.acquirePublishedPacked());
    owner.dispose();
    expect(gpu.stats().disposals).toBe(0);
    owner.deviceLost();
    expect(gpu.stats().disposals).toBe(1);
    packed.release(); packed.release();
    expect(gpu.stats().disposals).toBe(1);
  });

  it('faults on a submitted queue failure without publishing a candidate', async () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const tx = take(owner.encodeOneStep(encoder(), 0.003));
    const ticket = take(tx.issueTicket());
    const pending = tx.submit(ticket);
    gpu.lose();
    expect(await pending)
      .toMatchObject({ ok: false, code: 'faulted' });
    expect(owner.revision.revision).toBe(0);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    owner.dispose();
  });

  it('publishes only the shared runtime ticket for the same encoder after its fence', async () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const sharedEncoder = encoder();
    const tx = take(owner.encodeOneStep(sharedEncoder, 0.003));
    const candidate = take(tx.acquireEncodedParticles());
    expect(tx.prepareExternalSubmission()).toMatchObject({ ok: false, code: 'busy' });
    candidate.release();
    expect(tx.prepareExternalSubmission()).toEqual({ ok: true, value: undefined });
    expect(gpu.stats().reservations).toBe(1);
    expect(tx.issueTicket()).toMatchObject({ ok: false, code: 'stale' });
    expect(tx.cancel()).toMatchObject({ ok: false, code: 'unsupported' });
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'busy' });
    const ticket = take(gpu.submissions.submit(sharedEncoder));
    expect(await tx.submit({ ...ticket })).toMatchObject({ ok: false, code: 'invalid-input' });
    const pending = tx.submit(ticket);
    expect(owner.revision.revision).toBe(0);
    gpu.complete();
    const report = take(await pending);
    expect(report.revision.revision).toBe(1);
    expect(report.tick).toBe(1);
    expect(await tx.submit(ticket)).toMatchObject({ ok: false, code: 'stale' });
    owner.dispose();
  });

  it('faults rather than reusing candidate buffers after external submission failure', () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const sharedEncoder = encoder();
    const tx = take(owner.encodeOneStep(sharedEncoder, 0.003));
    expect(tx.prepareExternalSubmission().ok).toBe(true);
    vi.mocked(gpu.device.queue.submit).mockImplementationOnce(() => { throw Error('queue rejected'); });
    const rejected = gpu.submissions.submit(sharedEncoder);
    expect(rejected).toMatchObject({ ok: false, code: 'faulted' });
    if (rejected.ok) throw Error('Expected queue failure');
    expect(tx.failExternalSubmission(rejected.detail)).toMatchObject({ ok: false, code: 'faulted' });
    expect(gpu.stats()).toMatchObject({ reservations: 1, abandonments: 1 });
    expect(owner.revision.revision).toBe(0);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    owner.dispose();
  });

  it('does not turn an abort after external preparation into a reusable source', async () => {
    const gpu = pilot(), controller = new AbortController();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const sharedEncoder = encoder();
    const tx = take(owner.encodeOneStep(sharedEncoder, 0.003, { signal: controller.signal }));
    expect(tx.prepareExternalSubmission().ok).toBe(true);
    controller.abort();
    const ticket = take(gpu.submissions.submit(sharedEncoder));
    const pending = tx.submit(ticket);
    gpu.complete();
    expect(await pending).toMatchObject({ ok: false, code: 'aborted' });
    expect(owner.revision.revision).toBe(0);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    owner.dispose();
  });

  it('persists sub-quantum time debt without advancing the physical tick', async () => {
    const gpu = pilot();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    expect(owner.accrueTime(0.0001)).toMatchObject({ ok: true,
      value: { revision: 1 } });
    expect(owner.encodeOneStep(encoder(), 0)).toMatchObject({ ok: false, code: 'budget' });
    const checkpoint = take(await owner.snapshot());
    expect(checkpoint.tick).toBe(0);
    expect(checkpoint.completedSeconds).toBe(0);
    expect(checkpoint.backendState.values.debtSeconds).toBe(0.0001);
    expect(owner.accrueTime(Number.POSITIVE_INFINITY)).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(gpu.stats().seeds).toBe(1);
    owner.dispose();
  });

  it('keeps the published source and time debt after physical admission rejects a fenced candidate', async () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    expect(owner.accrueTime(0.003)).toMatchObject({ ok: true, value: { revision: 1 } });
    const before = take(await owner.snapshot());
    gpu.setCandidateMutation(candidate => { candidate[0] = Number.NaN; });
    const sharedEncoder = encoder();
    const tx = take(owner.encodeOneStep(sharedEncoder, 0));
    expect(tx.prepareExternalSubmission()).toMatchObject({ ok: true });
    const ticket = take(gpu.submissions.submit(sharedEncoder));
    const pending = tx.submit(ticket);
    gpu.complete();
    expect(await pending).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(owner.revision).toEqual(before.revision);
    const retained = take(owner.acquirePublishedPacked());
    expect(take(retained.read()).buffer).toBe(gpu.buffers[0]);
    retained.release();
    const after = take(await owner.snapshot());
    expect(after.tick).toBe(0);
    expect(after.backendState.values.debtSeconds).toBe(before.backendState.values.debtSeconds);
    expect(new Uint8Array(after.channels.position.bytes))
      .toEqual(new Uint8Array(before.channels.position.bytes));
    gpu.setCandidateMutation(() => {});
    const retry = take(owner.encodeOneStep(encoder(), 0));
    const retried = retry.submit(take(retry.issueTicket()));
    gpu.complete();
    expect(take(await retried).revision.revision).toBe(before.revision.revision + 1);
    owner.dispose();
  });

  it('faults on an invalid GPU status and keeps the last accepted revision', async () => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    gpu.setStatus(64);
    const tx = take(owner.encodeOneStep(encoder(), 0.003));
    const pending = tx.submit(take(tx.issueTicket()));
    gpu.complete();
    expect(await pending)
      .toMatchObject({ ok: false, code: 'faulted' });
    expect(owner.revision.revision).toBe(0);
    owner.dispose();
  });

  it.each([8, 9])('rejects a changed fixed-slot mass or rest volume at packed lane %i', async lane => {
    const gpu = pilot(), owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    gpu.setCandidateMutation(candidate => { candidate[lane] *= 0.5; });
    const tx = take(owner.encodeOneStep(encoder(), 0.003));
    const pending = tx.submit(take(tx.issueTicket()));
    gpu.complete();
    expect(await pending).toMatchObject({ ok: false, code: 'faulted' });
    expect(owner.revision.revision).toBe(0);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    owner.dispose();
  });

  it('refuses a different submission device and faults conservatively if queue submit throws', () => {
    const gpu = pilot();
    const other = pilot();
    expect(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, other.submissions))
      .toMatchObject({ ok: false, code: 'unsupported' });
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    vi.mocked(gpu.device.queue.submit).mockImplementationOnce(() => { throw Error('queue rejected'); });
    const tx = take(owner.encodeOneStep(encoder(), 0.003));
    expect(tx.issueTicket()).toMatchObject({ ok: false, code: 'faulted' });
    expect(owner.revision.revision).toBe(0);
    expect(owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    expect(gpu.stats()).toMatchObject({ reservations: 1, abandonments: 1, cancellations: 0 });
    owner.dispose();
  });

  it('refuses a restored phase or mass inconsistent with the single-liquid pilot', () => {
    const gpu = pilot();
    const nonLiquid = { ...initial.value, scene: { ...initial.value.scene,
      fluidMaterials: initial.value.scene.fluidMaterials.map(material =>
        ({ ...material, model: 'viscous' as const })) } };
    expect(ExteriorMpmPublication3d.create(gpu.api, nonLiquid, params, gpu.submissions))
      .toMatchObject({ ok: false, code: 'unsupported' });
    const wrongDensity = { ...initial.value, scene: { ...initial.value.scene,
      fluidMaterials: initial.value.scene.fluidMaterials.map(material =>
        ({ ...material, densityKgPerM3: material.densityKgPerM3 * 0.9 })) } };
    expect(ExteriorMpmPublication3d.create(gpu.api, wrongDensity, params, gpu.submissions))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(gpu.stats().seeds).toBe(0);
  });

  it('rejects an incompatible encoded packet before submission and keeps the source usable', () => {
    const gpu = pilot(0);
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    expect(owner.encodeOneStep(encoder(), 0.003)).toMatchObject({ ok: false, code: 'faulted' });
    expect(gpu.stats().cancellations).toBe(1);
    expect(owner.revision.revision).toBe(0);
    const published = take(owner.acquirePublishedPacked());
    expect(published.read().ok).toBe(true);
    published.release();
    owner.dispose();
  });

  it('refuses exhausted revision or tick before encoding GPU work', () => {
    const gpu = pilot();
    const snapshot = { ...initial.value,
      revision: { ...initial.value.revision, revision: Number.MAX_SAFE_INTEGER } };
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, snapshot, params, gpu.submissions));
    expect(owner.encodeOneStep(encoder(), 0.003)).toMatchObject({ ok: false, code: 'budget' });
    expect(owner.revision.revision).toBe(Number.MAX_SAFE_INTEGER);
    owner.dispose();
  });

  it('revokes an encoded GPU lease when its operation is aborted', () => {
    const gpu = pilot(), controller = new AbortController();
    const owner = take(ExteriorMpmPublication3d.create(gpu.api, initial.value, params, gpu.submissions));
    const tx = take(owner.encodeOneStep(encoder(), 0.003, { signal: controller.signal }));
    const candidate = take(tx.acquireEncodedPacked());
    controller.abort();
    expect(candidate.read()).toMatchObject({ ok: false, code: 'aborted' });
    candidate.release();
    expect(tx.issueTicket()).toMatchObject({ ok: false, code: 'aborted' });
    const published = take(owner.acquirePublishedPacked());
    expect(published.read().ok).toBe(true);
    published.release();
    owner.dispose();
  });
});
