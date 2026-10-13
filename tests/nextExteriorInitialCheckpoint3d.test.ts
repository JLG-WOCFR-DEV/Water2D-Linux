import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { createExteriorInitialCheckpoint3d } from '../src/next/mpm/exteriorInitialCheckpoint3d';
import { restoreExteriorMpm3d } from '../src/next/mpm/exteriorSnapshot3d';
import { freshPreviewGravityScene } from '../src/next/water/previewGravityScene';
import type { SceneDoc4 } from '../src/next/scene-v2';

const base = freshPreviewGravityScene();
const scene = (): SceneDoc4 => ({ ...base,
  tank: { ...base.tank, bounds: { min: [0.5, 0.8, 0.5], max: [1.5, 1.5, 1.5] } },
  world: { bounds: { min: [0, 0, 0], max: [2.4, 2.4, 2.4] },
    boundary: 'closed', tankTopBoundary: 'open', exteriorColliderIds: ['plateau'] },
  colliders: [{ id: 'plateau', shape: { kind: 'box', halfExtentMetres: [0.9, 0.1, 0.9] },
    transform: { position: [1.2, 0.35, 1.2], orientation: [0, 0, 0, 1], scale: [1, 1, 1] }, friction: 0 }],
  initialFluidRegions: [{ id: 'initial-water', bounds: { min: [1.1, 1.1, 1.1], max: [1.2, 1.2, 1.2] },
    fluidMaterialId: 'water', velocityMPerSecond: [0.2, -0.1, 0],
    dyeConcentration: 0.25, colorLinear: [0.2, 0.4, 0.8, 1] }],
});
const grid = { nodeDimensions: [25, 25, 25] as const,
  originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2] as const,
  nodeOccupancyMax: 8, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
  speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
const options = { targetSpacingMetres: 0.05, grid, limits,
  revision: { ownerId: 'initial-water', deviceGeneration: 1,
    epoch: 0, revision: 0, allocationGeneration: 0 } };

function accepted<T>(result: { ok: true; value: T } | { ok: false; detail: string }): T {
  if (!result.ok) throw Error(result.detail);
  return result.value;
}

describe('RF-14/RF-23 physical scene to GPU checkpoint', () => {
  it('creates a restorable full-capacity checkpoint with material mass and dye intact', () => {
    const source = scene();
    const made = accepted(createExteriorInitialCheckpoint3d(source, params, options));
    expect(made.snapshot.liveCount).toBe(8);
    expect(made.snapshot.capacity).toBe(8);
    expect(made.prescribedVolumeCubicMetres).toBeCloseTo(0.001, 12);
    expect(made.prescribedMassKg).toBeCloseTo(1, 12);
    expect(made.representedMassKg).toBeCloseTo(made.prescribedMassKg, 6);
    const restored = accepted(restoreExteriorMpm3d(made.snapshot, params));
    expect(restored.identities.map(identity => identity.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(restored.identities.map(identity => identity.material)).toEqual(Array(8).fill(0));
    expect(restored.identities.every(identity => identity.dye === 0.25)).toBe(true);
    expect(restored.particles.reduce((sum, particle) => sum + particle.massKg, 0))
      .toBeCloseTo(made.representedMassKg, 6);
    expect(restored.state.nextParticleId).toBe(9);
    expect(made.snapshot.scene.initialFluidRegions).toEqual(source.initialFluidRegions);
    expect(made.snapshot.completedSeconds).toBe(0);
    expect(made.snapshot.tick).toBe(0);
  });

  it('refuses unsupported phases and a resolution beyond the fixed-slot pilot', () => {
    const source = scene();
    expect(createExteriorInitialCheckpoint3d(source, params,
      { ...options, targetSpacingMetres: 0.005 })).toEqual(
      expect.objectContaining({ ok: false, code: 'budget' }));
    const oil: SceneDoc4 = { ...source, fluidMaterials: [...source.fluidMaterials,
      { ...source.fluidMaterials[0], id: 'oil', model: 'viscous', densityKgPerM3: 850 }],
    initialFluidRegions: [...source.initialFluidRegions!, { id: 'initial-oil',
      bounds: { min: [1.2, 1.1, 1.1], max: [1.3, 1.2, 1.2] },
      fluidMaterialId: 'oil', velocityMPerSecond: [0, 0, 0],
      dyeConcentration: 0, colorLinear: [1, 1, 1, 1] }] };
    expect(createExteriorInitialCheckpoint3d(oil, params, options)).toEqual(
      expect.objectContaining({ ok: false, code: 'unsupported' }));
  });
});
