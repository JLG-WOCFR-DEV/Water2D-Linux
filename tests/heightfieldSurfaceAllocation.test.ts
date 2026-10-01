import { afterEach, describe, expect, it, vi } from 'vitest';
import { HEIGHTFIELD_MAX_DISTURBANCES, HeightfieldSurface3D } from '../src/heightfieldSurface3d';

vi.stubGlobal('GPUBufferUsage', {
  UNIFORM: 16, STORAGE: 32, COPY_DST: 8, COPY_SRC: 4, MAP_READ: 1,
});
vi.stubGlobal('GPUShaderStage', { COMPUTE: 4 });
afterEach(() => vi.restoreAllMocks());

function gpu() {
  const buffers: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const descriptors: Array<{ size: number; usage: number }> = [];
  const device = {
    features: { has: vi.fn(() => false) },
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    createBuffer: vi.fn((descriptor: { size: number; usage: number }) => {
      descriptors.push(descriptor);
      const buffer = { destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    }),
    createShaderModule: vi.fn(() => ({ getCompilationInfo: vi.fn().mockResolvedValue({ messages: [] }) })),
    createBindGroupLayout: vi.fn(() => ({})),
    createPipelineLayout: vi.fn(() => ({})),
    createComputePipeline: vi.fn(() => ({})),
    createBindGroup: vi.fn(() => ({})),
    queue: { writeBuffer: vi.fn() },
  };
  return { device: device as unknown as GPUDevice, raw: device, buffers, descriptors };
}

describe('heightfield surface buffer allocation', () => {
  it('publishes state and readback buffers only after the scopes settle', async () => {
    const resolution = 32;
    const bytes = resolution * resolution * 8;
    const f = gpu();
    const surface = Object.assign(Object.create(HeightfieldSurface3D.prototype), {
      device: f.device, resolution,
    }) as HeightfieldSurface3D;
    const fields = surface as unknown as { stateBuffer?: GPUBuffer; readbackBuffer?: GPUBuffer };
    let finish!: (error: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = surface.allocateSurfaceBuffers();
    expect(fields.stateBuffer).toBeUndefined();
    expect(fields.readbackBuffer).toBeUndefined();
    finish(null);
    await pending;
    const storage = 32 | 4 | 8;
    expect(f.descriptors).toEqual([
      { size: bytes, usage: storage },
      { size: bytes, usage: storage },
      { size: 32, usage: 16 | 8 },
      { size: HEIGHTFIELD_MAX_DISTURBANCES * 16, usage: 32 | 8 },
      { size: bytes, usage: 8 | 1 },
    ]);
    expect(fields.stateBuffer).toBe(f.buffers[0]);
    expect(fields.readbackBuffer).toBe(f.buffers.at(-1));
    const count = f.raw.createBuffer.mock.calls.length;
    await surface.allocateSurfaceBuffers();
    expect(f.raw.createBuffer).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = Object.assign(Object.create(HeightfieldSurface3D.prototype), {
      device: again.device, resolution,
    }) as HeightfieldSurface3D;
    const failedFields = failed as unknown as { stateBuffer?: GPUBuffer; readbackBuffer?: GPUBuffer };
    again.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocateSurfaceBuffers()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failedFields.stateBuffer).toBeUndefined();
    expect(failedFields.readbackBuffer).toBeUndefined();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();

    const aborted = gpu();
    const late = Object.assign(Object.create(HeightfieldSurface3D.prototype), {
      device: aborted.device, resolution,
    }) as HeightfieldSurface3D;
    const lateFields = late as unknown as { stateBuffer?: GPUBuffer; readbackBuffer?: GPUBuffer };
    const ac = new AbortController();
    let settle!: (error: GPUError | null) => void;
    aborted.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const pendingAbort = late.allocateSurfaceBuffers(ac.signal);
    ac.abort();
    settle(null);
    await expect(pendingAbort).rejects.toMatchObject({ name: 'AbortError' });
    expect(lateFields.stateBuffer).toBeUndefined();
    expect(lateFields.readbackBuffer).toBeUndefined();
    for (const buffer of aborted.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the surface unpublished when create is refused', async () => {
    const f = gpu();
    f.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(HeightfieldSurface3D.create(f.device, { resolution: 32 })).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(f.raw.createShaderModule).not.toHaveBeenCalled();
    expect(f.raw.queue.writeBuffer).not.toHaveBeenCalled();
    for (const buffer of f.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });
});
