import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeGpuTimestamps, GpuPassProfiler } from '../src/gpuProfiler';

vi.stubGlobal('GPUBufferUsage', {
  QUERY_RESOLVE: 256,
  COPY_SRC: 4,
  COPY_DST: 8,
  MAP_READ: 1,
});
afterEach(() => vi.restoreAllMocks());

function profilerDevice(features: string[] = ['timestamp-query']) {
  const buffers: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const querySets: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const device = {
    features: { has: (name: string) => features.includes(name) },
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    createQuerySet: vi.fn(() => {
      const query = { destroy: vi.fn() };
      querySets.push(query);
      return query;
    }),
    createBuffer: vi.fn(() => {
      const buffer = { destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    }),
  };
  return { device, gpu: device as unknown as GPUDevice, buffers, querySets };
}

type PublishedProfiler = {
  querySet: { destroy: ReturnType<typeof vi.fn> } | null;
  resolveBuffer: { destroy: ReturnType<typeof vi.fn> } | null;
  readBuffer: { destroy: ReturnType<typeof vi.fn> } | null;
};

describe('decodeGpuTimestamps', () => {
  it('convertit les nanosecondes en millisecondes par passe', () => {
    expect(decodeGpuTimestamps(
      ['grid', 'solve'],
      new BigUint64Array([1_000_000n, 2_500_000n, 4_000_000n, 7_250_000n]),
    )).toEqual([
      { name: 'grid', ms: 1.5 },
      { name: 'solve', ms: 3.25 },
    ]);
  });

  it('ignore une paire inversée et borne les noms aux données disponibles', () => {
    expect(decodeGpuTimestamps(
      ['bad', 'missing'],
      new BigUint64Array([5n, 4n]),
    )).toEqual([]);
  });
});

describe('GpuPassProfiler allocation', () => {
  it('n’alloue rien sans timestamp-query', async () => {
    const f = profilerDevice([]);
    const profiler = new GpuPassProfiler(f.gpu, 8);
    expect(profiler.supported).toBe(false);
    await profiler.allocate();
    expect(f.device.createQuerySet).not.toHaveBeenCalled();
    expect(f.device.createBuffer).not.toHaveBeenCalled();
  });

  it('publie le query set et les buffers seulement après les scopes', async () => {
    const f = profilerDevice();
    const profiler = new GpuPassProfiler(f.gpu, 8);
    let finish!: (error: GPUError | null) => void;
    f.device.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = profiler.allocate();
    const published = profiler as unknown as PublishedProfiler;
    expect(published.querySet).toBeNull();
    expect(published.resolveBuffer).toBeNull();
    finish(null);
    await pending;
    expect(published.querySet).toBe(f.querySets[0]);
    expect(published.resolveBuffer).toBe(f.buffers[0]);
    expect(published.readBuffer).toBe(f.buffers[1]);
    expect(f.device.createBuffer).toHaveBeenCalledWith({
      size: 8 * 2 * 8,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const queries = f.device.createQuerySet.mock.calls.length;
    const buffers = f.device.createBuffer.mock.calls.length;
    await profiler.allocate();
    expect(f.device.createQuerySet).toHaveBeenCalledTimes(queries);
    expect(f.device.createBuffer).toHaveBeenCalledTimes(buffers);
  });

  it('détruit les candidats et ne publie rien si la mémoire est refusée', async () => {
    const f = profilerDevice();
    const profiler = new GpuPassProfiler(f.gpu);
    f.device.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(profiler.allocate()).rejects.toMatchObject({ reason: 'out-of-memory' });
    const published = profiler as unknown as PublishedProfiler;
    expect(published.querySet).toBeNull();
    expect(published.resolveBuffer).toBeNull();
    expect(published.readBuffer).toBeNull();
    expect(f.querySets[0].destroy).toHaveBeenCalledOnce();
    for (const buffer of f.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });
});
