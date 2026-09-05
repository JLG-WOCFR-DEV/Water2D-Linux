import { describe, expect, it } from 'vitest';
import { CAP3D_DEFAULT, CAP3D_MAX, fitGrid2D, fitParticleCapacity3D, fitRenderSize, isSoftwareAdapterInfo, GRID_CELL_MAX, MAX_BODIES, MAX_ROCKS, RENDER_PIXEL_BUDGET, RENDER_PIXEL_BUDGET_2D, gpuDeviceDescriptor } from '../src/renderSafety';

describe('budget des cibles de rendu', () => {
  it('conserve une taille 1080p raisonnable', () => {
    const size = fitRenderSize(1920, 1080, 1, 8192);
    expect(size).toMatchObject({ width: 1920, height: 1080, limited: false });
  });

  it('borne le mode 4K HiDPI par pixels et dimension GPU', () => {
    const size = fitRenderSize(3840, 2160, 2.25, 8192);
    expect(size.width).toBeLessThanOrEqual(8192);
    expect(size.height).toBeLessThanOrEqual(8192);
    expect(size.width * size.height).toBeLessThanOrEqual(RENDER_PIXEL_BUDGET);
    expect(size.limited).toBe(true);
  });

  it('autorise 1080p à 150% sans borner', () => {
    const size = fitRenderSize(1920, 1080, 1.5, 8192);
    expect(size.limited).toBe(false);
    expect(size.width).toBe(2880);
    expect(size.height).toBe(1620);
  });

  it('plafonne la 2D plus bas (2 champs rgba16float)', () => {
    expect(RENDER_PIXEL_BUDGET_2D).toBeLessThan(RENDER_PIXEL_BUDGET);
    const full = fitRenderSize(1920, 1080, 1, 8192, RENDER_PIXEL_BUDGET_2D);
    expect(full.limited).toBe(false);
    const hidpi = fitRenderSize(1920, 1080, 2, 8192, RENDER_PIXEL_BUDGET_2D);
    expect(hidpi.width * hidpi.height).toBeLessThanOrEqual(RENDER_PIXEL_BUDGET_2D);
    expect(hidpi.limited).toBe(true);
  });

  it('respecte une limite de texture plus petite que le budget pixels', () => {
    const size = fitRenderSize(9000, 1200, 1, 4096, 20_000_000);
    expect(size.width).toBe(4096);
    expect(size.height).toBeLessThan(1200);
    expect(size.limited).toBe(true);
  });

  it('assainit les dimensions et DPR non finis', () => {
    const size = fitRenderSize(Number.NaN, 0, Number.POSITIVE_INFINITY, Number.NaN);
    expect(size.width).toBeGreaterThanOrEqual(8);
    expect(size.height).toBeGreaterThanOrEqual(8);
    expect(Number.isFinite(size.effectiveDpr)).toBe(true);
  });

  it('bloque les adaptateurs logiciels ou non identifiés', () => {
    expect(isSoftwareAdapterInfo({})).toBe(true);
    expect(isSoftwareAdapterInfo({ description: 'Google SwiftShader' })).toBe(true);
    expect(isSoftwareAdapterInfo({ vendor: 'NVIDIA', device: 'GeForce GTX 1070' })).toBe(false);
  });
});

describe('budget de grille 2D', () => {
  it('conserve une fenêtre 1080p', () => {
    const grid = fitGrid2D(1920, 1080, 26);
    expect(grid.limited).toBe(false);
    expect(grid.nc).toBeLessThanOrEqual(GRID_CELL_MAX);
    expect(grid.gw).toBeGreaterThan(1);
    expect(grid.gh).toBeGreaterThan(1);
  });

  it('borne une fenêtre 8K au lieu d\'allouer des dizaines de milliers de cellules', () => {
    const grid = fitGrid2D(7680, 4320, 26);
    expect(grid.nc).toBeLessThanOrEqual(GRID_CELL_MAX);
    expect(grid.limited).toBe(true);
  });

  it('assainit les dimensions infinies', () => {
    const grid = fitGrid2D(Number.POSITIVE_INFINITY, Number.NaN, 0);
    expect(grid.gw).toBeGreaterThanOrEqual(1);
    expect(grid.gh).toBeGreaterThanOrEqual(1);
    expect(grid.nc).toBeLessThanOrEqual(GRID_CELL_MAX);
  });

  it('plafonne corps et rochers au-delà des anciens 4 / 16', () => {
    expect(MAX_BODIES).toBe(8);
    expect(MAX_ROCKS).toBe(24);
  });

  it('demande plus de storage buffers seulement si l adaptateur le permet', () => {
    const low = gpuDeviceDescriptor({ limits: { maxStorageBuffersPerShaderStage: 8 } } as GPUAdapter);
    expect(low.requiredLimits).toBeUndefined();
    const high = gpuDeviceDescriptor({ limits: { maxStorageBuffersPerShaderStage: 16 } } as GPUAdapter);
    expect(high.requiredLimits?.maxStorageBuffersPerShaderStage).toBe(16);
  });
});

describe('budget de particules 3D', () => {
  const desktop = {
    maxStorageBufferBindingSize: 128 * 1024 * 1024,
    maxBufferSize: 256 * 1024 * 1024,
    maxComputeWorkgroupsPerDimension: 65_535,
  };

  it('conserve l allocation produit par défaut', () => {
    expect(fitParticleCapacity3D(undefined, desktop)).toBe(CAP3D_DEFAULT);
  });

  it('dimensionne une demande explicite jusqu au jalon 100 k', () => {
    expect(fitParticleCapacity3D(25_000, desktop)).toBe(25_088);
    expect(fitParticleCapacity3D(100_000, desktop)).toBe(CAP3D_MAX);
  });

  it('respecte aussi les limites de binding et de dispatch', () => {
    expect(fitParticleCapacity3D(100_000, {
      maxStorageBufferBindingSize: 32 * 20_000,
      maxBufferSize: 1_000_000,
      maxComputeWorkgroupsPerDimension: 65_535,
    })).toBe(20_000);
    expect(fitParticleCapacity3D(100_000, {
      ...desktop,
      maxComputeWorkgroupsPerDimension: 100,
    })).toBe(6_400);
  });
});

describe('descripteur de device', () => {
  const adapter = (timestamp: boolean, subgroups = false) => ({
    limits: { maxStorageBuffersPerShaderStage: 12 },
    features: new Set([
      ...(timestamp ? ['timestamp-query'] : []),
      ...(subgroups ? ['subgroups'] : []),
    ]),
  }) as unknown as GPUAdapter;

  it('active timestamp-query seulement sur demande et si disponible', () => {
    expect(gpuDeviceDescriptor(adapter(true), { timestampQuery: true }).requiredFeatures)
      .toEqual(['timestamp-query']);
    expect(gpuDeviceDescriptor(adapter(true)).requiredFeatures).toBeUndefined();
    expect(gpuDeviceDescriptor(adapter(false), { timestampQuery: true }).requiredFeatures).toBeUndefined();
  });

  it('combine les features optionnelles sans les imposer aux adaptateurs portables', () => {
    expect(gpuDeviceDescriptor(adapter(true, true), { timestampQuery: true, subgroups: true }).requiredFeatures)
      .toEqual(['timestamp-query', 'subgroups']);
    expect(gpuDeviceDescriptor(adapter(true, false), { subgroups: true }).requiredFeatures)
      .toBeUndefined();
  });
});
