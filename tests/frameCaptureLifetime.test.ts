import { afterEach, expect, it, vi } from 'vitest';
import { readGpuTextureRgba } from '../src/frameCapture';

afterEach(() => vi.unstubAllGlobals());

function fixture(failure?: 'encoder' | 'queue' | 'map' | 'range') {
  vi.stubGlobal('GPUBufferUsage', { COPY_DST: 8, MAP_READ: 1 });
  vi.stubGlobal('GPUMapMode', { READ: 1 });
  const fail = new Error(`injected ${failure}`);
  const raw = new Uint8Array(512);
  raw.set([30, 20, 10, 255], 0);
  raw.set([60, 50, 40, 255], 256);
  const buffer = {
    mapAsync: vi.fn(async () => { if (failure === 'map') throw fail; }),
    getMappedRange: vi.fn(() => { if (failure === 'range') throw fail; return raw.buffer; }),
    unmap: vi.fn(), destroy: vi.fn(),
  };
  const device = {
    createBuffer: () => buffer,
    createCommandEncoder: () => {
      if (failure === 'encoder') throw fail;
      return { copyTextureToBuffer: vi.fn(), finish: () => ({}) };
    },
    queue: { submit: vi.fn(), onSubmittedWorkDone: async () => { if (failure === 'queue') throw fail; } },
  } as unknown as GPUDevice;
  const texture = { width: 1, height: 2, format: 'bgra8unorm' } as GPUTexture;
  return { buffer, device, texture, fail };
}

it.each(['encoder', 'queue', 'map', 'range'] as const)('libère le buffer lorsque %s échoue', async failure => {
  const f = fixture(failure);
  await expect(readGpuTextureRgba(f.device, f.texture)).rejects.toBe(f.fail);
  expect(f.buffer.destroy).toHaveBeenCalledTimes(1);
  expect(f.buffer.unmap).toHaveBeenCalledTimes(failure === 'range' ? 1 : 0);
});

it('copie les lignes alignées BGRA avant de libérer le buffer', async () => {
  const f = fixture();
  const pixels = await readGpuTextureRgba(f.device, f.texture);
  expect(Array.from(pixels.rgba)).toEqual([10, 20, 30, 255, 40, 50, 60, 255]);
  expect(f.buffer.unmap).toHaveBeenCalledTimes(1);
  expect(f.buffer.destroy).toHaveBeenCalledTimes(1);
});
