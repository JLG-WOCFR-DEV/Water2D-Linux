import { afterEach, describe, expect, it, vi } from 'vitest';
import { Renderer } from '../src/renderer';
import { TILE_TEX_SIZE } from '../src/tileTex';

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
    queue: { writeTexture: vi.fn((...args: unknown[]) => { writes.push(args); }) },
  };
  return { device: device as unknown as GPUDevice, raw: device, textures, descriptors, writes };
}

describe('2D tile texture allocation', () => {
  it('publishes albedo and normal maps only after the scopes settle', async () => {
    const f = gpu();
    const renderer = Object.assign(Object.create(Renderer.prototype), { device: f.device }) as Renderer;
    const fields = renderer as unknown as { tileAlbedoTex?: GPUTexture; tileNormalTex?: GPUTexture };
    let finish!: (error: GPUError | null) => void;
    f.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = renderer.allocateTileTextures();
    expect(fields.tileAlbedoTex).toBeUndefined();
    expect(fields.tileNormalTex).toBeUndefined();
    expect(f.writes.length).toBeGreaterThan(0);
    finish(null);
    await pending;
    const levels = Math.round(Math.log2(TILE_TEX_SIZE)) + 1;
    const descriptor = {
      size: [TILE_TEX_SIZE, TILE_TEX_SIZE],
      format: 'rgba8unorm',
      mipLevelCount: levels,
      usage: 2 | 8,
    };
    expect(f.descriptors).toEqual([descriptor, descriptor]);
    expect(fields.tileAlbedoTex).toBe(f.textures[0]);
    expect(fields.tileNormalTex).toBe(f.textures[1]);
    expect(f.writes).toHaveLength(levels * 2);
    expect(f.writes[0][0]).toMatchObject({ texture: f.textures[0], mipLevel: 0 });
    expect(f.writes[levels][0]).toMatchObject({ texture: f.textures[1], mipLevel: 0 });
    const count = f.raw.createTexture.mock.calls.length;
    await renderer.allocateTileTextures();
    expect(f.raw.createTexture).toHaveBeenCalledTimes(count);

    const again = gpu();
    const failed = Object.assign(Object.create(Renderer.prototype), { device: again.device }) as Renderer;
    const failedFields = failed as unknown as { tileAlbedoTex?: GPUTexture; tileNormalTex?: GPUTexture };
    again.raw.popErrorScope.mockResolvedValueOnce(null).mockResolvedValueOnce({ message: 'exhausted' });
    await expect(failed.allocateTileTextures()).rejects.toMatchObject({ reason: 'out-of-memory' });
    expect(failedFields.tileAlbedoTex).toBeUndefined();
    expect(failedFields.tileNormalTex).toBeUndefined();
    for (const texture of again.textures) expect(texture.destroy).toHaveBeenCalledOnce();

    const aborted = gpu();
    const late = Object.assign(Object.create(Renderer.prototype), { device: aborted.device }) as Renderer;
    const lateFields = late as unknown as { tileAlbedoTex?: GPUTexture; tileNormalTex?: GPUTexture };
    const ac = new AbortController();
    let settle!: (error: GPUError | null) => void;
    aborted.raw.popErrorScope.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const pendingAbort = late.allocateTileTextures(ac.signal);
    ac.abort();
    settle(null);
    await expect(pendingAbort).rejects.toMatchObject({ name: 'AbortError' });
    expect(lateFields.tileAlbedoTex).toBeUndefined();
    expect(lateFields.tileNormalTex).toBeUndefined();
    for (const texture of aborted.textures) expect(texture.destroy).toHaveBeenCalledOnce();
  });
});
