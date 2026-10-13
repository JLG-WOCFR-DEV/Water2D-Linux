import { describe, expect, it, vi } from 'vitest';
import { success } from '../src/next/contracts/common';
import { params } from '../src/next/params';
import { createExteriorInitialCheckpoint3d } from '../src/next/mpm/exteriorInitialCheckpoint3d';
import { admitExteriorFrameInput3d, startExteriorMpmSession3d } from '../src/next/mpm/exteriorSession3d';
import { ExteriorMpmBackendV2 } from '../src/next/mpm/exteriorBackendV2';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';
import type { SceneDoc4 } from '../src/next/scene-v2';
import type { GpuSubmissionOwner } from '../src/next/runtime/GpuSubmissionOwner';

const base = freshPreviewGravityScene();
const scene: SceneDoc4 = { ...base,
  tank: { ...base.tank, bounds: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] } },
  world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] },
    boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: ['plateau'] },
  colliders: [{ id: 'plateau', shape: { kind: 'box', halfExtentMetres: [0.9, 0.1, 0.9] },
    transform: { position: [1.2, 0.35, 1.2], orientation: [0, 0, 0, 1], scale: [1, 1, 1] }, friction: 0 }],
  initialFluidRegions: [{ id: 'initial-water', bounds: { min: [1.1, 1.1, 1.1], max: [1.2, 1.2, 1.2] },
    fluidMaterialId: 'water', velocityMPerSecond: [0, 0, 0],
    dyeConcentration: 0, colorLinear: [1, 1, 1, 1] }],
};
const grid = { nodeDimensions: [25, 25, 25] as const,
  originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2] as const,
  nodeOccupancyMax: 8, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
  speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
const revision = { ownerId: 'session-admission', deviceGeneration: 1,
  epoch: 0, revision: 0, allocationGeneration: 0 };
const source = { kind: 'scene' as const, scene, targetSpacingMetres: 0.05, grid, limits, revision };
const shaders = { transfer: 'valid', radial: 'valid', exterior: 'valid' };

describe('RF-23 exterior session startup admission', () => {
  it('refuses an unsupported backend tier before touching the GPU', async () => {
    const queue = { submit: vi.fn() };
    const device = { queue, lost: new Promise(() => {}) } as unknown as GPUDevice;
    const context = { device, deviceGeneration: 1, features: new Set<GPUFeatureName>(),
      limits: {} as GPUSupportedLimits, qualification: 'unqualified' as const };
    const backend = new ExteriorMpmBackendV2(params,
      { ownerId: 'fixed-backend-test', targetSpacingMetres: 0.05, grid, limits, shaders });
    const tier = { capacity: 8, maxSubstepsPerFrame: 2,
      residentBudgetBytes: 16 * 1024 * 1024,
      transitionBudgetBytes: 32 * 1024 * 1024 };
    expect(await backend.init(context, scene, tier)).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(await backend.init(context, scene,
      { ...tier, capacity: 9, maxSubstepsPerFrame: 1 }))
      .toMatchObject({ ok: false, code: 'unsupported' });
    expect(queue.submit).not.toHaveBeenCalled();
    expect(backend.stats()).toMatchObject({ status: 'unavailable', revision: null });
    backend.dispose();
  });
  it('preflights command shape and epoch before any frame time is accrued', () => {
    const command = { kind: 'impulse' as const, centerMetres: [1, 1, 1] as const,
      radiusMetres: 0.3, deltaVelocityMPerSecond: [0, 1, 0] as const };
    expect(admitExteriorFrameInput3d({ sourceEpoch: revision, commands: [command] }, revision))
      .toMatchObject({ ok: true, value: [command] });
    expect(admitExteriorFrameInput3d({ sourceEpoch: { ...revision, epoch: 1 },
      commands: [command] }, revision)).toMatchObject({ ok: false, code: 'stale' });
    expect(admitExteriorFrameInput3d({ sourceEpoch: revision,
      commands: [{ ...command, radiusMetres: NaN }] }, revision))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorFrameInput3d({ sourceEpoch: revision,
      commands: Array(1) }, revision)).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(admitExteriorFrameInput3d({ sourceEpoch: revision,
      commands: [{ kind: 'grab', bodyId: 'body', targetMetres: [1, 1, 1],
        stiffnessNewtonsPerMetre: 1 }] }, revision))
      .toMatchObject({ ok: false, code: 'unsupported' });
    expect(admitExteriorFrameInput3d({ sourceEpoch: null,
      commands: [] } as unknown as Parameters<typeof admitExteriorFrameInput3d>[0], revision))
      .toMatchObject({ ok: false, code: 'invalid-input' });
  });
  it('refuses a scene without source water before touching the GPU', async () => {
    const readDevice = vi.fn();
    const context = { deviceGeneration: 1, readDevice, onTerminal: vi.fn() };
    expect(await startExteriorMpmSession3d(context,
      { ...source, scene: { ...scene, initialFluidRegions: [] } },
      params, shaders, 16 * 1024 * 1024)).toMatchObject({ ok: false, code: 'unsupported' });
    expect(readDevice).not.toHaveBeenCalled();
  });

  it('refuses a checkpoint from another device generation before allocation', async () => {
    const prepared = createExteriorInitialCheckpoint3d(scene, params, source);
    if (!prepared.ok) throw Error(prepared.detail);
    const readDevice = vi.fn();
    const context = { deviceGeneration: 2, readDevice, onTerminal: vi.fn() };
    expect(await startExteriorMpmSession3d(context,
      { kind: 'checkpoint', snapshot: prepared.value.snapshot },
      params, shaders, 16 * 1024 * 1024)).toMatchObject({ ok: false, code: 'stale' });
    expect(readDevice).not.toHaveBeenCalled();
  });

  it('honors cancellation before allocating GPU resources', async () => {
    const readDevice = vi.fn();
    const context = { deviceGeneration: 1, readDevice, onTerminal: vi.fn() };
    const controller = new AbortController(); controller.abort();
    expect(await startExteriorMpmSession3d(context,
      source, params, shaders, 16 * 1024 * 1024, controller.signal))
      .toMatchObject({ ok: false, code: 'aborted' });
    expect(readDevice).not.toHaveBeenCalled();
  });

  it('rejects a shared submission owner from another device before pilot allocation', async () => {
    const device = {} as GPUDevice;
    const readDevice = vi.fn(() => success(device));
    const context = { deviceGeneration: 1, readDevice, onTerminal: vi.fn() };
    const foreign = { device: {} as GPUDevice, deviceGeneration: 1 } as GpuSubmissionOwner;
    expect(await startExteriorMpmSession3d(context, source, params, shaders,
      16 * 1024 * 1024, undefined, foreign)).toMatchObject({ ok: false, code: 'stale' });
    expect(readDevice).toHaveBeenCalledOnce();
  });
});
