import { afterEach, describe, expect, it, vi } from 'vitest';
import { PassiveInkGpu, MaterialBusyError } from '../src/fluidMaterialGpu';
import { PassiveInkState, type InkProfile } from '../src/fluidMaterial';
import { SimGPU } from '../src/simGpu';

vi.stubGlobal('GPUBufferUsage', {
  UNIFORM: 16,
  STORAGE: 32,
  COPY_DST: 8,
  COPY_SRC: 4,
  MAP_READ: 1,
  INDIRECT: 512,
});
vi.stubGlobal('GPUShaderStage', { COMPUTE: 4 });
vi.stubGlobal('GPUMapMode', { READ: 1 });
afterEach(() => vi.restoreAllMocks());
const profile: InkProfile = {
  schema: 1,
  speciesId: 1,
  reference: 'artistic-dilute',
  absorptionPerUnitAtReference: [0.16, 0.08, 0.02],
  diffusionPerSecond: 0,
};
type BufferDouble = {
  data: ArrayBuffer;
  destroy: ReturnType<typeof vi.fn>;
  unmap: ReturnType<typeof vi.fn>;
  mapAsync: ReturnType<typeof vi.fn>;
  getMappedRange: () => ArrayBuffer;
};

/** Copies/scopes/maps only. The small init/census fixture establishes valid empty/prefix state;
 * this double does not pretend to execute transport, injection, or reduction WGSL. */
function gpu(capacity = 12, live = 0) {
  const buffers: BufferDouble[] = [];
  let mapAction: (buffer: BufferDouble) => Promise<void> = async () => {};
  const make = (size: number): BufferDouble => {
    const b: BufferDouble = {
      data: new ArrayBuffer(size),
      destroy: vi.fn(),
      unmap: vi.fn(),
      mapAsync: vi.fn(() => mapAction(b)),
      getMappedRange: () => b.data,
    };
    buffers.push(b);
    return b;
  };
  const raw = {
    features: new Set<string>(),
    limits: {
      minUniformBufferOffsetAlignment: 256,
      maxStorageBuffersPerShaderStage: 8,
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
    },
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    addEventListener: vi.fn(),
    createBuffer: vi.fn((d: GPUBufferDescriptor) => make(d.size)),
    createShaderModule: vi.fn((d: GPUShaderModuleDescriptor) => ({ code: d.code })),
    createBindGroupLayout: vi.fn((d: unknown) => d),
    createPipelineLayout: vi.fn((d: unknown) => d),
    createComputePipeline: vi.fn((d: GPUComputePipelineDescriptor) => ({
      code: (d.compute.module as unknown as { code: string }).code,
    })),
    createBindGroup: vi.fn((d: GPUBindGroupDescriptor) => d),
    createCommandEncoder: vi.fn(() => {
      const operations: Array<() => void> = [];
      return {
        beginComputePass: () => {
          let code = '',
            group: GPUBindGroupDescriptor | undefined,
            offset = 0;
          return {
            setPipeline: (p: { code: string }) => {
              code = p.code;
            },
            setBindGroup: (_i: number, g: GPUBindGroupDescriptor, offsets: number[]) => {
              group = g;
              offset = offsets[0];
            },
            dispatchWorkgroups: vi.fn(),
            end: () => {
              const entries = Array.from(group!.entries);
              const b = (index: number) =>
                (entries[index].resource as GPUBufferBinding).buffer as unknown as BufferDouble;
              operations.push(() => {
                const prm = new Uint32Array(b(0).data, offset, 16);
                if (code.includes('mat[i].id=P.idBase+i')) {
                  const alive = new Uint32Array(b(1).data),
                    mat = new Uint32Array(b(2).data);
                  mat.fill(0);
                  for (let i = 0; i < prm[0]; i++) if (alive[i]) mat[i * 4] = prm[2] + i;
                }
                if (code.includes('var<workgroup> counts')) {
                  const alive = new Uint32Array(b(1).data),
                    state = new Uint32Array(b(3).data);
                  state.set([Array.from(alive).filter(Boolean).length, 0, prm[4], prm[6]]);
                }
              });
            },
          };
        },
        copyBufferToBuffer: (
          from: BufferDouble,
          fromOffset: number,
          to: BufferDouble,
          toOffset: number,
          size: number,
        ) =>
          operations.push(() =>
            new Uint8Array(to.data, toOffset, size).set(new Uint8Array(from.data, fromOffset, size)),
          ),
        finish: () => operations,
      };
    }),
    queue: {
      writeBuffer: vi.fn((buffer: BufferDouble, offset: number, data: ArrayBuffer | ArrayBufferView) => {
        const bytes = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        new Uint8Array(buffer.data, offset, bytes.length).set(bytes);
      }),
      submit: vi.fn((commands: Array<Array<() => void>>) => {
        for (const command of commands) for (const execute of command) execute();
      }),
      onSubmittedWorkDone: vi.fn().mockResolvedValue(undefined),
    },
  };
  const sources = {
    pv: make(capacity * 16),
    alive: make(capacity * 4),
    aliveDst: make(capacity * 4),
    counters: make(64),
  };
  new Uint32Array(sources.alive.data).fill(1, 0, live);
  return {
    raw,
    device: raw as unknown as GPUDevice,
    buffers,
    sources: sources as unknown as {
      pv: GPUBuffer;
      alive: GPUBuffer;
      aliveDst: GPUBuffer;
      counters: GPUBuffer;
    },
    setMap: (action: typeof mapAction) => {
      mapAction = action;
    },
  };
}
async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !predicate(); i++) await Promise.resolve();
  expect(predicate()).toBe(true);
}
function journal(epoch: number, quantities: number[][], first = 1): ArrayBuffer {
  const data = new ArrayBuffer(quantities.length * 32);
  quantities.forEach((q, i) => {
    new Uint32Array(data, i * 32, 4).set([epoch, first + i, first + i, 1]);
    new Float32Array(data, i * 32 + 16, 4).set(q);
  });
  return data;
}

describe('M1 optional GPU ownership, transactions and journal admissions', () => {
  it('keeps the real SimGPU default free of optional allocations and refuses unrepresentable D before allocation', async () => {
    const f = gpu();
    const before = f.raw.createBuffer.mock.calls.length;
    const sim = new SimGPU(1280, 800, f.device);
    expect(f.raw.createBuffer).toHaveBeenCalledTimes(before);
    expect(sim.materialEnabled).toBe(false);
    expect(await sim.enablePassiveInk({ ...profile, diffusionPerSecond: Number.MIN_VALUE })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(f.raw.createBuffer).toHaveBeenCalledTimes(before);
    expect(f.raw.createComputePipeline).not.toHaveBeenCalled();
    sim.destroyPassiveInk();
    expect(await sim.enablePassiveInk(profile)).toEqual({ ok: false, reason: 'aborted' });
  });
  it('publishes the SimGPU attachment after all allocation scopes and drops the entire refused candidate', async () => {
    const f = gpu(12000);
    const sim = new SimGPU(1280, 800, f.device);
    Object.assign(sim, {
      pvBuf: f.sources.pv,
      aliveBuf: f.sources.alive,
      aliveDstBuf: f.sources.aliveDst,
      statsBuf: f.sources.counters,
    });
    let settle!: (e: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const pending = sim.enablePassiveInk(profile);
    expect(sim.materialBusy).toBe(true);
    expect(sim.materialEnabled).toBe(false);
    expect(() => sim.step(1 / 120, false, false)).toThrow(MaterialBusyError);
    await until(() => !!settle);
    settle({ message: 'refused' } as GPUError);
    expect(await pending).toEqual({ ok: false, reason: 'allocation' });
    expect(sim.materialEnabled).toBe(false);
    expect(sim.materialBusy).toBe(false);
    for (const b of f.buffers.slice(4)) expect(b.destroy).toHaveBeenCalledOnce();
  });
  it('checks limits/budgets before creation and cleans a candidate arriving after abort', async () => {
    const limited = gpu();
    limited.raw.limits.maxStorageBufferBindingSize = 16;
    const state = new PassiveInkGpu(2, profile, limited.device, 12, limited.sources);
    await expect(state.initialize()).rejects.toMatchObject({ reason: 'budget' });
    expect(limited.raw.createBuffer).not.toHaveBeenCalled();
    const f = gpu(),
      controller = new AbortController();
    const material = new PassiveInkGpu(3, profile, f.device, 12, f.sources);
    let settle!: (e: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const pending = material.initialize(controller.signal);
    controller.abort();
    settle(null);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    for (const b of f.buffers.slice(4)) expect(b.destroy).toHaveBeenCalledOnce();
    expect(material.closed).toBe(true);
  });
  it('owns maps through finally, rejects a reset-invalidated read, and releases the next operation', async () => {
    const f = gpu(12, 3),
      material = new PassiveInkGpu(4, profile, f.device, 12, f.sources);
    await material.initialize();
    let finish!: () => void;
    f.setMap(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const read = material.snapshot(11, () => 0);
    await until(() => !!finish);
    expect(material.busy).toBe(true);
    expect(() => material.prepareStep(3, 0)).toThrow(MaterialBusyError);
    material.invalidateReads();
    finish();
    await expect(read).rejects.toMatchObject({ reason: 'stale' });
    expect(material.busy).toBe(false);
    expect(f.buffers.at(-1)!.destroy).toHaveBeenCalledOnce();
    f.setMap(async () => {});
    const snapshot = await material.snapshot(11, () => 0);
    expect(snapshot.liveCount).toBe(3);
    expect(snapshot.particleIds).toEqual(new Uint32Array([1, 2, 3]));
    snapshot.material.fill(0);
    expect((await material.snapshot(11, () => 0)).particleIds).toEqual(new Uint32Array([1, 2, 3]));
  });
  it('closes terminally during map, rejects queued owners, and never publishes late', async () => {
    const f = gpu(),
      material = new PassiveInkGpu(5, profile, f.device, 12, f.sources);
    await material.initialize();
    let finish!: () => void;
    f.setMap(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const read = material.snapshot(11, () => 0);
    await until(() => !!finish);
    const queued = material.snapshot(11, () => 0);
    const queuedRejection = expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    material.destroy();
    finish();
    await expect(read).rejects.toMatchObject({ reason: 'aborted' });
    await queuedRejection;
    expect(material.add({ epoch: 5, center: [0, 0], radius: 1, dose01: 0.1 })).toEqual({
      ok: false,
      reason: 'aborted',
    });
    for (const b of f.buffers.slice(4)) expect(b.destroy).toHaveBeenCalledOnce();
  });
  it('does not encode copies from destroyed sources when staging allocation scopes settle late', async () => {
    const f = gpu(),
      material = new PassiveInkGpu(9, profile, f.device, 12, f.sources);
    await material.initialize();
    let settle!: (e: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const read = material.snapshot(11, () => 0);
    await until(() => !!settle);
    const submits = f.raw.queue.submit.mock.calls.length;
    material.destroy();
    settle(null);
    await expect(read).rejects.toMatchObject({ reason: 'aborted' });
    expect(f.raw.queue.submit).toHaveBeenCalledTimes(submits);
    expect(f.buffers.at(-1)!.destroy).toHaveBeenCalledOnce();
  });
  it('validates a full journal copy before ACK, sums host totals in f64 and never readds retries', () => {
    const f = gpu(),
      material = new PassiveInkGpu(6, profile, f.device, 12, f.sources);
    const seam = material as unknown as {
      consumeJournal: (data: ArrayBuffer, offset: number, count: number) => void;
      journalCount: number;
    };
    seam.journalCount = 2;
    const bad = journal(6, [
      [0.1234567, 0, 0, 0],
      [NaN, 0, 0, 0],
    ]);
    expect(() => seam.consumeJournal(bad, 0, 2)).toThrow();
    expect(material.ledger().injectedQ).toBe(0);
    expect(seam.journalCount).toBe(2);
    const data = journal(6, [
      [0.1234567, 0, 0, 0],
      [1e-8, 0, 0, 0],
    ]);
    seam.consumeJournal(data, 0, 2);
    expect(material.ledger().injectedQ).toBe(Math.fround(0.1234567) + Math.fround(1e-8));
    expect(seam.journalCount).toBe(0);
    const before = material.ledger();
    expect(() => seam.consumeJournal(data, 0, 2)).toThrow();
    expect(material.ledger()).toEqual(before);
    expect(before.historyFromSequence).toBe(1);
    expect(before.historyToSequence).toBe(2);
    expect(before.lastConsumedSequence).toBe(2);
  });
  it('reserves complete batches before IDs/journal mutation and retains commands on encoding refusal', async () => {
    const f = gpu(),
      material = new PassiveInkGpu(7, profile, f.device, 12, f.sources);
    await material.initialize();
    const seam = material as unknown as { journalCount: number; sequence: number };
    material.add({ epoch: 7, center: [0, 0], radius: 1, dose01: 0.1 });
    seam.journalCount = 1024;
    const nextId = material.nextId;
    expect(material.canBatch(1, 2)).toBe(false);
    expect(() => material.prepareStep(3, 2)).toThrow();
    expect(material.nextId).toBe(nextId);
    expect(() =>
      material.encodeInjections(f.raw.createCommandEncoder() as unknown as GPUCommandEncoder),
    ).toThrow();
    expect(material.commands).toHaveLength(1);
    seam.journalCount = 0;
    seam.sequence = 0xffffffff;
    expect(material.add({ epoch: 7, center: [0, 0], radius: 1, dose01: 0.1 })).toEqual({
      ok: false,
      reason: 'budget',
    });
    expect(() =>
      material.encodeInjections(f.raw.createCommandEncoder() as unknown as GPUCommandEncoder),
    ).toThrow();
    expect(material.commands).toHaveLength(1);
  });
  it('bounds host history while keeping full-epoch aggregates and explicit summarized coverage', () => {
    const material = new PassiveInkState(8, profile);
    for (let i = 0; i < 1100; i++)
      material.record({
        revision: i,
        kind: 'transport',
        acceptedQ: 0,
        emittedQ: Math.fround(0.1),
        removedQ: 0,
        clippedQ: 0,
      });
    const ledger = material.ledger();
    expect(ledger.events).toHaveLength(1024);
    expect(ledger.archivedEvents).toBe(76);
    expect(ledger.historyFromSequence).toBe(77);
    expect(ledger.historyToSequence).toBe(1100);
    expect(ledger.emittedQ).toBe(1100 * Math.fround(0.1));
  });
});
