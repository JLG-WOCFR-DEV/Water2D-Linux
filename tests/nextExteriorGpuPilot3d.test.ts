import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { packExteriorMpm3d, type PackedExteriorMpm3d } from '../src/next/mpm/exteriorBox3d';
import { createExteriorGpuPilot3d } from '../src/next/mpm/exteriorGpuPilot3d';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';

const source = freshPreviewGravityScene();
const scene = { ...source,
  tank: { ...source.tank, bounds: { min: [0.5, 0.8, 0.5] as const, max: [1.5, 1.5, 1.5] as const } },
  world: { bounds: { min: [0, 0, 0] as const, max: [2.4, 2.4, 2.4] as const },
    boundary: 'closed' as const, tankTopBoundary: 'open' as const, exteriorColliderIds: ['plateau'] },
  colliders: [{ id: 'plateau', shape: { kind: 'box' as const,
    halfExtentMetres: [0.9, 0.1, 0.9] as const },
    transform: { position: [1.2, 0.35, 1.2] as const,
      orientation: [0, 0, 0, 1] as const, scale: [1, 1, 1] as const }, friction: 0 }],
};
const shaders = { transfer: 'transfer', radial: 'radial', exterior: 'exterior' };
const device = { createShaderModule() { throw Error('GPU must not be touched by preflight'); } } as unknown as GPUDevice;

describe('RF-23 bounded exterior GPU pilot admission', () => {
  it('rejects malformed packets before allocating or compiling GPU resources', async () => {
    expect(await createExteriorGpuPilot3d(device, null as unknown as PackedExteriorMpm3d,
      shaders, 16 * 1024 * 1024, 1)).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(await createExteriorGpuPilot3d(device, { transfer: { slots: 1 } } as PackedExteriorMpm3d,
      shaders, 16 * 1024 * 1024, 1)).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('rejects an otherwise valid packet when its resident buffers exceed budget', async () => {
    const packet = packExteriorMpm3d(scene, params,
      { nodeDimensions: [25, 25, 25], originMetres: [0, 0, 0], cellSizeMetres: 0.1 },
      0.001, [{ positionMetres: [1.2, 1.2, 1.2], velocityMPerSecond: [0, 0, 0],
        massKg: 0.2, restVolumeM3: 0.0002, J: 1, affine: Array(9).fill(0),
        deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }],
      { bulkModulusPa: 10000, jBounds: [0.2, 2], nodeOccupancyMax: 1,
        massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
        speedMaxMPerSecond: 8, affineMaxPerSecond: 150 });
    expect(packet.ok).toBe(true);
    if (!packet.ok) return;
    expect(await createExteriorGpuPilot3d(device, packet.value, shaders, 16 * 1024 * 1024, 0))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(await createExteriorGpuPilot3d(device, packet.value, shaders, 1024, 1))
      .toMatchObject({ ok: false, code: 'budget' });
  });

  it('admits only isotropic liquid history for the optional volumetric projection', async () => {
    const grid = { nodeDimensions: [25, 25, 25] as const,
      originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
    const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2] as const,
      nodeOccupancyMax: 1, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
      speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
    const particle = { positionMetres: [1.2, 1.2, 1.2] as const,
      velocityMPerSecond: [0, 0, 0] as const, massKg: 0.2,
      restVolumeM3: 0.0002, J: 1, affine: Array(9).fill(0) };
    const pureLiquid = packExteriorMpm3d(scene, params, grid, 0.001,
      [{ ...particle, deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }], limits);
    const shearHistory = packExteriorMpm3d(scene, params, grid, 0.001,
      [{ ...particle, deformation: [1, 0.2, 0, 0, 1, 0, 0, 0, 1] }], limits);
    expect(pureLiquid.ok && shearHistory.ok).toBe(true);
    if (!pureLiquid.ok || !shearHistory.ok) return;
    const projectedShaders = { ...shaders, volumeProjection: 'volume' };
    expect(await createExteriorGpuPilot3d(device, pureLiquid.value,
      projectedShaders, 1024, 1)).toMatchObject({ ok: false, code: 'budget' });
    expect(await createExteriorGpuPilot3d(device, shearHistory.value,
      projectedShaders, 16 * 1024 * 1024, 1)).toMatchObject({ ok: false,
      code: 'invalid-input', detail: expect.stringContaining('isotropic') });
    const inconsistent = new Float32Array(pureLiquid.value.transfer.particles);
    inconsistent[10] = 1.2;
    expect(await createExteriorGpuPilot3d(device, { ...pureLiquid.value,
      transfer: { ...pureLiquid.value.transfer, particles: inconsistent } },
    projectedShaders, 16 * 1024 * 1024, 1)).toMatchObject({ ok: false,
      code: 'invalid-input', detail: expect.stringContaining('isotropic') });
  });
});
