import { describe, expect, it, vi } from 'vitest';
import { admitExteriorVolumeField3d, admitExteriorVolumeTarget3d, createExteriorVolumeField3d,
  exteriorVolumeKernel3d } from '../src/next/mpm/exteriorVolumeField3d';

describe('RF-31 exterior field from MPM current volume', () => {
  it('encodes into a frame-graph target without allocating or disposing a duplicate texture', async () => {
    vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, COPY_DST: 8, STORAGE: 128 });
    vi.stubGlobal('GPUTextureUsage', { STORAGE_BINDING: 8, TEXTURE_BINDING: 4, COPY_SRC: 1 });
    try {
      const grid = { originMetres: [0, 0, 0] as const, dimensions: [8, 8, 8] as const,
        voxelSizeMetres: 0.025, supportRadiusMetres: 0.1 };
      expect(admitExteriorVolumeField3d(grid, 8, 80, undefined, true))
        .toMatchObject({ ok: true, value: 80 });
      expect(admitExteriorVolumeField3d(grid, 8, 80))
        .toMatchObject({ ok: false, code: 'budget' });
      const buffers: { destroy: ReturnType<typeof vi.fn> }[] = [];
      const pipeline = { getBindGroupLayout: vi.fn(() => ({})) };
      const device = { limits: { maxTextureDimension3D: 64, maxStorageBufferBindingSize: 4096 },
        queue: { writeBuffer: vi.fn() },
        createShaderModule: vi.fn(() => ({ getCompilationInfo: async () => ({ messages: [] }) })),
        createComputePipelineAsync: vi.fn(async () => pipeline),
        createBuffer: vi.fn(() => { const buffer = { destroy: vi.fn() }; buffers.push(buffer); return buffer; }),
        createTexture: vi.fn(), createBindGroup: vi.fn(() => ({})),
      } as unknown as GPUDevice;
      const created = await createExteriorVolumeField3d(device, grid, 8, 80,
        '@compute fn main() {}', { externalTargetOnly: true });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      expect(device.createTexture).not.toHaveBeenCalled();
      expect(created.value.logicalBytes).toBe(80);
      const target = { dimension: '3d', format: 'r32float', width: 8, height: 8,
        depthOrArrayLayers: 8, sampleCount: 1, mipLevelCount: 1, usage: 8,
        createView: vi.fn(() => ({})), destroy: vi.fn() } as unknown as GPUTexture;
      const candidate = { size: 8 * 144, usage: 128 } as GPUBuffer;
      const pass = { setPipeline: vi.fn(), setBindGroup: vi.fn(), dispatchWorkgroups: vi.fn(),
        end: vi.fn() };
      const encoder = { beginComputePass: vi.fn(() => pass) } as unknown as GPUCommandEncoder;
      expect(created.value.encode(encoder, candidate, undefined as unknown as GPUTexture))
        .toMatchObject({ ok: false, code: 'invalid-input' });
      expect(created.value.encode(encoder, candidate, target)).toMatchObject({ ok: true });
      expect(target.createView).toHaveBeenCalledOnce();
      expect(encoder.beginComputePass).toHaveBeenCalledTimes(2);
      created.value.dispose();
      expect(buffers.every(buffer => buffer.destroy.mock.calls.length === 1)).toBe(true);
      expect(target.destroy).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it('admits only a matching frame-graph storage target', () => {
    vi.stubGlobal('GPUTextureUsage', { STORAGE_BINDING: 8 });
    try {
      const grid = { originMetres: [0, 0, 0] as const, dimensions: [8, 12, 16] as const,
        voxelSizeMetres: 0.02, supportRadiusMetres: 0.1 };
      const target = { dimension: '3d', format: 'r32float', width: 8, height: 12,
        depthOrArrayLayers: 16, sampleCount: 1, mipLevelCount: 1, usage: 8 } as GPUTexture;
      expect(admitExteriorVolumeTarget3d(target, grid)).toMatchObject({ ok: true });
      expect(admitExteriorVolumeTarget3d({ ...target, width: 7 } as GPUTexture, grid))
        .toMatchObject({ ok: false, code: 'invalid-input' });
      expect(admitExteriorVolumeTarget3d({ ...target, usage: 4 } as GPUTexture, grid))
        .toMatchObject({ ok: false, code: 'invalid-input' });
      expect(admitExteriorVolumeTarget3d({ ...target, format: 'r16float' } as GPUTexture, grid))
        .toMatchObject({ ok: false, code: 'invalid-input' });
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps the continuous reference kernel unit-integral on a fine lattice', () => {
    const radius = 0.2, voxel = 0.02, currentVolume = 0.00024;
    let integrated = 0;
    for (let z = -20; z < 20; z++) for (let y = -20; y < 20; y++) for (let x = -20; x < 20; x++) {
      const squared = ((x + 0.5) ** 2 + (y + 0.5) ** 2 + (z + 0.5) ** 2) * voxel ** 2;
      integrated += currentVolume * exteriorVolumeKernel3d(squared, radius) * voxel ** 3;
    }
    expect(Math.abs(integrated / currentVolume - 1)).toBeLessThan(0.002);
    expect(exteriorVolumeKernel3d(radius ** 2, radius)).toBe(0);
  });

  it('admits local deposition and refuses budgets, unresolved scales and excessive stencil work', () => {
    const grid = { originMetres: [-0.2, -0.2, -0.2] as const,
      dimensions: [40, 40, 40] as const, voxelSizeMetres: 0.01,
      supportRadiusMetres: 0.2 };
    expect(admitExteriorVolumeField3d(grid, 8, 256_080)).toMatchObject({ ok: true });
    expect(admitExteriorVolumeField3d(grid, 8, 256_079)).toMatchObject({ ok: false, code: 'budget' });
    expect(admitExteriorVolumeField3d(grid, 64, 512_308)).toMatchObject({ ok: true });
    expect(admitExteriorVolumeField3d(grid, 64, 512_307)).toMatchObject({ ok: false, code: 'budget' });
    expect(admitExteriorVolumeField3d(grid, 128, 1_000_000)).toMatchObject({ ok: true });
    expect(admitExteriorVolumeField3d(grid, 10_000, 50_000_000))
      .toMatchObject({ ok: false, code: 'unsupported' });
    expect(admitExteriorVolumeField3d({ ...grid, supportRadiusMetres: 1e-30 }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid, voxelSizeMetres: 1e-50 }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid,
      voxelSizeMetres: 1e-13, supportRadiusMetres: 1e-12,
      dimensions: [20, 20, 20], originMetres: [0, 0, 0] }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid,
      voxelSizeMetres: 1e11, supportRadiusMetres: 1e11,
      dimensions: [20, 20, 20], originMetres: [0, 0, 0] }, 1, 1_000_000))
      .toMatchObject({ ok: true });
    expect(admitExteriorVolumeField3d({ ...grid,
      voxelSizeMetres: 1e13, supportRadiusMetres: 1e13,
      dimensions: [20, 20, 20], originMetres: [0, 0, 0] }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid,
      originMetres: [1e10, 1e10, 1e10] }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid,
      originMetres: [2 ** 23, 2 ** 23, 2 ** 23],
      voxelSizeMetres: 1, supportRadiusMetres: 1,
      dimensions: [20, 20, 20] }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid,
      originMetres: [1000, 1000, 1000],
      voxelSizeMetres: 0.1, supportRadiusMetres: 0.1,
      dimensions: [20, 20, 20] }, 1, 1_000_000))
      .toMatchObject({ ok: true });
    expect(admitExteriorVolumeField3d({ ...grid, supportRadiusMetres: 0.005 }, 1, 1_000_000))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorVolumeField3d({ ...grid,
      dimensions: [2, 2, 2], supportRadiusMetres: 0.31 }, 16, 1_000_000))
      .toMatchObject({ ok: true });
  });
});
