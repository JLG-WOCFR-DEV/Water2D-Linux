import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimGPU } from '../src/simGpu';

vi.stubGlobal('GPUBufferUsage', {
  UNIFORM: 16, STORAGE: 32, COPY_DST: 8, COPY_SRC: 4, INDIRECT: 512, MAP_READ: 1,
});
afterEach(() => vi.restoreAllMocks());

function gpu() {
  const buffers: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const device = {
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    createBuffer: vi.fn(() => {
      const buffer = { destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    }),
    createCommandEncoder: vi.fn(),
    queue: {
      writeBuffer: vi.fn(),
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn().mockResolvedValue(undefined),
    },
  };
  return { device: device as unknown as GPUDevice, raw: device, buffers };
}

describe('2D simulation buffer allocation', () => {
  it('publishes particle and readback buffers only after the scopes settle', async () => {
    const f = gpu();
    const sim = Object.assign(Object.create(SimGPU.prototype), { device: f.device }) as SimGPU;
    let finish!: (error: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = sim.allocateSimulationBuffers();
    expect(sim.pvBuf).toBeUndefined();
    expect(sim._stageC).toBeUndefined();
    finish(null);
    await pending;
    expect(sim.pvBuf).toBe(f.buffers[0]);
    expect(sim._stageC).toBe(f.buffers.at(-1));
    const count = f.raw.createBuffer.mock.calls.length;
    await sim.allocateSimulationBuffers();
    expect(f.raw.createBuffer).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = Object.assign(Object.create(SimGPU.prototype), { device: again.device }) as SimGPU;
    again.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocateSimulationBuffers()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failed.pvBuf).toBeUndefined();
    expect(failed._stageC).toBeUndefined();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('publishes the 2D grid only after the scopes settle and keeps the previous grid', async () => {
    const box = { W: 26, H: 26, tankCfg: { w: 0.94, h: 0.62, cx: 0.5 } };
    const f = gpu();
    const oldCount = { destroy: vi.fn() };
    const oldStart = { destroy: vi.fn() };
    const oldCur = { destroy: vi.fn() };
    const sim = Object.assign(Object.create(SimGPU.prototype), {
      device: f.device, ...box, _nc: 1,
      _gcount: oldCount, _gstart: oldStart, _gcur: oldCur,
      _buildEntries: vi.fn(),
    }) as SimGPU;
    let finish!: (error: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = sim.regrid();
    expect(sim._nc).toBe(1);
    expect(sim._gcount).toBe(oldCount);
    finish(null);
    await pending;
    expect(sim._nc).toBe(4);
    expect(sim.gw).toBe(2);
    expect(sim.gh).toBe(2);
    expect(sim._gcount).toBe(f.buffers[0]);
    expect(oldCount.destroy).toHaveBeenCalledOnce();
    expect(oldStart.destroy).toHaveBeenCalledOnce();
    expect(oldCur.destroy).toHaveBeenCalledOnce();
    const count = f.raw.createBuffer.mock.calls.length;
    await sim.regrid();
    expect(f.raw.createBuffer).toHaveBeenCalledTimes(count);
    expect(sim._buildEntries).toHaveBeenCalledOnce();

    const again = gpu();
    const kept = { destroy: vi.fn() };
    const failed = Object.assign(Object.create(SimGPU.prototype), {
      device: again.device, ...box, _nc: 1, _gcount: kept, _gstart: kept, _gcur: kept,
      _buildEntries: vi.fn(),
    }) as SimGPU;
    again.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await failed.regrid();
    expect(failed._nc).toBe(1);
    expect(failed.W).toBe(26);
    expect(failed._gcount).toBe(kept);
    expect(kept.destroy).not.toHaveBeenCalled();
    expect(failed.lastErr).toContain('exhausted');
    expect(failed._buildEntries).not.toHaveBeenCalled();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('drops the resize readback when memory is refused before the copy', async () => {
    const f = gpu();
    const sim = Object.assign(Object.create(SimGPU.prototype), {
      device: f.device, _gen: 0, pvBuf: {},
    }) as SimGPU;
    f.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(sim._doGpuResize(2, 2)).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(f.buffers[0].destroy).toHaveBeenCalledOnce();
    expect(f.raw.queue.submit).not.toHaveBeenCalled();
  });
});