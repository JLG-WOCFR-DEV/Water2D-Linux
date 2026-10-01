import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sim3D } from '../src/sim3d';

afterEach(() => vi.unstubAllGlobals());

describe('croissance de capacité annulée', () => {
  it('détruit les buffers candidats et garde la capacité publiée si abort suit la copie', async () => {
    vi.stubGlobal('GPUBufferUsage', { STORAGE: 1, COPY_DST: 2, COPY_SRC: 4, UNIFORM: 8, MAP_READ: 16 });
    let finishCopy!: () => void;
    const copyDone = new Promise<void>(resolve => { finishCopy = resolve; });
    const created: { destroy: ReturnType<typeof vi.fn> }[] = [];
    const queue = {
      onSubmittedWorkDone: vi.fn().mockResolvedValueOnce(undefined).mockReturnValueOnce(copyDone),
      submit: vi.fn(),
    };
    const device = {
      limits: {}, queue,
      pushErrorScope: vi.fn(),
      popErrorScope: vi.fn().mockResolvedValue(null),
      createBuffer: vi.fn(() => {
        const buffer = { destroy: vi.fn() };
        created.push(buffer);
        return buffer;
      }),
      createCommandEncoder: () => ({ copyBufferToBuffer: vi.fn(), finish: () => ({}) }),
    };
    const sim = Object.create(Sim3D.prototype) as Sim3D;
    const old = { destroy: vi.fn() };
    Object.assign(sim, { device, CAP: 6000, N: 1, aliveN: 1, aniso: false, _aliveScanLevels: [] });
    for (const name of [
      'pvBuf', 'velBuf', 'qqBuf', 'qvBuf', 'tmpBuf', 'tmp2Buf', 'velOldBuf', 'accBuf',
      'outBuf', 'curlVBuf', 'lamBuf', 'aliveBuf', 'aliveDstBuf', 'sidxBuf', 'renderIndexBuf', '_stageA',
    ]) Object.assign(sim, { [name]: old });
    const abort = new AbortController();
    const growth = sim.growCapacity(8192, abort.signal);
    for (let i = 0; i < 20 && !queue.submit.mock.calls.length; i++) await Promise.resolve();
    expect(queue.submit).toHaveBeenCalledOnce();
    expect(created.length).toBeGreaterThan(0);
    abort.abort();
    finishCopy();
    await expect(growth).rejects.toMatchObject({ name: 'AbortError' });
    expect(sim.CAP).toBe(6000);
    expect(old.destroy).not.toHaveBeenCalled();
    for (const buffer of created) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('garde la capacité publiée si la croissance est refusée pour mémoire', async () => {
    vi.stubGlobal('GPUBufferUsage', { STORAGE: 1, COPY_DST: 2, COPY_SRC: 4, UNIFORM: 8, MAP_READ: 16 });
    const created: { destroy: ReturnType<typeof vi.fn> }[] = [];
    const device = {
      limits: {},
      queue: { onSubmittedWorkDone: vi.fn().mockResolvedValue(undefined), submit: vi.fn() },
      pushErrorScope: vi.fn(),
      popErrorScope: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' }),
      createBuffer: vi.fn(() => {
        const buffer = { destroy: vi.fn() };
        created.push(buffer);
        return buffer;
      }),
      createCommandEncoder: vi.fn(),
    };
    const sim = Object.create(Sim3D.prototype) as Sim3D;
    const old = { destroy: vi.fn() };
    Object.assign(sim, { device, CAP: 6000, N: 1, aliveN: 1, aniso: false, _aliveScanLevels: [] });
    for (const name of [
      'pvBuf', 'velBuf', 'qqBuf', 'qvBuf', 'tmpBuf', 'tmp2Buf', 'velOldBuf', 'accBuf',
      'outBuf', 'curlVBuf', 'lamBuf', 'aliveBuf', 'aliveDstBuf', 'sidxBuf', 'renderIndexBuf', '_stageA',
    ]) Object.assign(sim, { [name]: old });
    await expect(sim.growCapacity(8192)).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(sim.CAP).toBe(6000);
    expect(sim.pvBuf).toBe(old);
    expect(old.destroy).not.toHaveBeenCalled();
    expect(device.queue.submit).not.toHaveBeenCalled();
    expect(created.length).toBeGreaterThan(0);
    for (const buffer of created) expect(buffer.destroy).toHaveBeenCalledOnce();
  });
});
