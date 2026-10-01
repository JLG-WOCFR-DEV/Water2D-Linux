import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_BYTES, LIGHT_STRIDE } from '../src/light2d';
import { Renderer } from '../src/renderer';
import { CAP2D_MAX, MAX_LIGHTS, MAX_ROCKS } from '../src/renderSafety';
import { MAX_SOLID2 } from '../src/shapeMatch';
import { FX_SIZE, PARAMS_SIZE } from '../src/wgsl';

vi.stubGlobal('GPUBufferUsage', { UNIFORM: 16, STORAGE: 32, COPY_DST: 8, COPY_SRC: 4 });
afterEach(() => vi.restoreAllMocks());

function gpu() {
  const buffers: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const descriptors: Array<{ size: number; usage: number }> = [];
  const writes: unknown[][] = [];
  const device = {
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    createBuffer: vi.fn((descriptor: { size: number; usage: number }) => {
      descriptors.push(descriptor);
      const buffer = { destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    }),
    queue: {
      writeBuffer: vi.fn((...args: unknown[]) => { writes.push(args); }),
    },
  };
  return { device: device as unknown as GPUDevice, raw: device, buffers, descriptors, writes };
}

describe('2D renderer buffer allocation', () => {
  it('publishes constructor buffers only after the scopes settle', async () => {
    const f = gpu();
    const renderer = Object.assign(Object.create(Renderer.prototype), { device: f.device }) as Renderer;
    let finish!: (error: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = renderer.allocateOwnedBuffers();
    expect(renderer.particleBuf).toBeUndefined();
    expect(renderer.dirBufs).toBeUndefined();
    finish(null);
    await pending;
    const storage = 32 | 8;
    const uniform = 16 | 8;
    expect(f.descriptors).toEqual([
      { size: CAP2D_MAX * 16, usage: storage },
      { size: PARAMS_SIZE, usage: uniform },
      { size: MAX_ROCKS * 16, usage: storage },
      { size: FX_SIZE, usage: uniform },
      { size: 4 * 8 * 16, usage: storage },
      { size: MAX_SOLID2 * 16, usage: storage },
      { size: 16, usage: storage },
      { size: MAX_LIGHTS * LIGHT_BYTES, usage: storage },
      { size: 16, usage: uniform },
      { size: 16, usage: uniform },
      { size: 16, usage: uniform },
      { size: 16, usage: uniform },
    ]);
    expect(renderer.particleBuf).toBe(f.buffers[0]);
    expect(renderer.lightBuf).toBe(f.buffers[7]);
    expect(renderer.dirBufs.bv).toBe(f.buffers.at(-1));
    expect(f.writes).toHaveLength(2);
    expect((f.writes[0][2] as Float32Array).length).toBe(4);
    expect((f.writes[1][2] as Float32Array).length).toBe(MAX_LIGHTS * LIGHT_STRIDE);
    const count = f.raw.createBuffer.mock.calls.length;
    await renderer.allocateOwnedBuffers();
    expect(f.raw.createBuffer).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = Object.assign(Object.create(Renderer.prototype), { device: again.device }) as Renderer;
    again.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocateOwnedBuffers()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failed.particleBuf).toBeUndefined();
    expect(failed.lightBuf).toBeUndefined();
    expect(failed.dirBufs).toBeUndefined();
    for (const buffer of again.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();

    const aborted = gpu();
    const late = Object.assign(Object.create(Renderer.prototype), { device: aborted.device }) as Renderer;
    const ac = new AbortController();
    let settle!: (error: GPUError | null) => void;
    aborted.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const pendingAbort = late.allocateOwnedBuffers(ac.signal);
    ac.abort();
    settle(null);
    await expect(pendingAbort).rejects.toMatchObject({ name: 'AbortError' });
    expect(late.particleBuf).toBeUndefined();
    expect(late.dirBufs).toBeUndefined();
    for (const buffer of aborted.buffers) expect(buffer.destroy).toHaveBeenCalledOnce();
  });
});
