import { afterEach, describe, expect, it, vi } from 'vitest';
import { PbrTextures3D } from '../src/pbrTextures3d';

vi.stubGlobal('GPUTextureUsage', { TEXTURE_BINDING: 2, COPY_DST: 8 });
afterEach(() => vi.restoreAllMocks());

function gpu() {
  const textures: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const descriptors: unknown[] = [];
  const writes: unknown[][] = [];
  const device = {
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn().mockResolvedValue(null),
    createTexture: vi.fn((descriptor: unknown) => {
      descriptors.push(descriptor);
      const texture = { destroy: vi.fn() };
      textures.push(texture);
      return texture;
    }),
    createSampler: vi.fn(() => ({})),
    queue: { writeTexture: vi.fn((...args: unknown[]) => { writes.push(args); }) },
  };
  return { device: device as unknown as GPUDevice, raw: device, textures, descriptors, writes };
}

function maps(size: number) {
  const pixels = new Uint8Array(new ArrayBuffer(size * size * 4));
  return [
    { color: pixels, normal: pixels, size },
    { color: pixels, normal: pixels, size },
  ];
}

describe('PBR texture allocation', () => {
  it('publishes color and normal arrays only after the scopes settle', async () => {
    const size = 4;
    const levels = Math.round(Math.log2(size)) + 1;
    const f = gpu();
    const textures = Object.assign(Object.create(PbrTextures3D.prototype), { device: f.device }) as PbrTextures3D;
    const fields = textures as unknown as { color?: GPUTexture; normal?: GPUTexture; sampler?: GPUSampler };
    let finish!: (error: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = textures.allocate(maps(size));
    expect(fields.color).toBeUndefined();
    expect(fields.normal).toBeUndefined();
    expect(fields.sampler).toBeUndefined();
    expect(f.raw.createSampler).not.toHaveBeenCalled();
    expect(f.writes).toHaveLength(levels * 2 * 2);
    finish(null);
    await pending;
    const usage = 2 | 8;
    const descriptor = (label: string) => ({
      label, size: [size, size, 2], format: 'rgba8unorm', mipLevelCount: levels, usage,
    });
    expect(f.descriptors).toEqual([descriptor('scene.pbr.color'), descriptor('scene.pbr.normal')]);
    expect(fields.color).toBe(f.textures[0]);
    expect(fields.normal).toBe(f.textures[1]);
    expect(f.raw.createSampler).toHaveBeenCalledOnce();
    expect(f.writes[0][0]).toMatchObject({ texture: f.textures[0], mipLevel: 0, origin: [0, 0, 0] });
    expect(f.writes[levels][0]).toMatchObject({ texture: f.textures[0], mipLevel: 0, origin: [0, 0, 1] });
    const count = f.raw.createTexture.mock.calls.length;
    await textures.allocate(maps(size));
    expect(f.raw.createTexture).toHaveBeenCalledTimes(count);
    expect(f.raw.createSampler).toHaveBeenCalledOnce();

    const again = gpu();
    const failed = Object.assign(Object.create(PbrTextures3D.prototype), { device: again.device }) as PbrTextures3D;
    const failedFields = failed as unknown as { color?: GPUTexture; normal?: GPUTexture };
    again.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocate(maps(size))).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failedFields.color).toBeUndefined();
    expect(failedFields.normal).toBeUndefined();
    expect(again.raw.createSampler).not.toHaveBeenCalled();
    for (const texture of again.textures) expect(texture.destroy).toHaveBeenCalledOnce();

    const aborted = gpu();
    const late = Object.assign(Object.create(PbrTextures3D.prototype), { device: aborted.device }) as PbrTextures3D;
    const lateFields = late as unknown as { color?: GPUTexture; normal?: GPUTexture };
    const ac = new AbortController();
    let settle!: (error: GPUError | null) => void;
    aborted.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const pendingAbort = late.allocate(maps(size), ac.signal);
    ac.abort();
    settle(null);
    await expect(pendingAbort).rejects.toMatchObject({ name: 'AbortError' });
    expect(lateFields.color).toBeUndefined();
    expect(lateFields.normal).toBeUndefined();
    expect(aborted.raw.createSampler).not.toHaveBeenCalled();
    for (const texture of aborted.textures) expect(texture.destroy).toHaveBeenCalledOnce();
  });
});
