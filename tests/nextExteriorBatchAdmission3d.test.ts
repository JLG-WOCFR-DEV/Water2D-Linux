import { describe, expect, it } from 'vitest';
import { admitExteriorBatchCandidates3d } from '../src/next/mpm/exteriorBatchAdmission3d';
import { packExteriorMpm3d } from '../src/next/mpm/exteriorBox3d';
import { snapshotExteriorMpm3d } from '../src/next/mpm/exteriorSnapshot3d';
import { params } from '../src/next/params';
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
const grid = { nodeDimensions: [25, 25, 25] as const,
  originMetres: [0, 0, 0] as const, cellSizeMetres: 0.1 };
const limits = { bulkModulusPa: 10000, jBounds: [0.2, 2] as const,
  nodeOccupancyMax: 1, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
  speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
const dt = Math.fround(0.001);
const packet = packExteriorMpm3d(scene, params, grid, dt, [{
  positionMetres: [1.2, 1.2, 1.2], velocityMPerSecond: [0, 0, 0],
  massKg: 0.2, restVolumeM3: 0.0002, J: 1, affine: Array(9).fill(0),
  deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
}], limits);
if (!packet.ok) throw Error(packet.detail);
const initial = snapshotExteriorMpm3d({ scene,
  revision: { ownerId: 'batch-admission', deviceGeneration: 1, epoch: 0,
    revision: 0, allocationGeneration: 0 },
  capacity: 1, completedSeconds: 0, tick: 0, packed: packet.value.transfer.particles,
  identities: [{ id: 1, material: 0, dye: 0, colorLinear: [1, 1, 1, 1] }],
  state: { grid, limits, debtSeconds: 0, rngState: [1], nextParticleId: 2 },
  bodyStates: [], emitterStates: [] }, params);
if (!initial.ok) throw Error(initial.detail);

describe('RF-23 speculative exterior batch admission', () => {
  it('admits two unchanged fixed-slot candidates after checking both source bounds', () => {
    const first = new Float32Array(packet.value.transfer.particles);
    const second = new Float32Array(first);
    const admitted = admitExteriorBatchCandidates3d(initial.value, params, dt, [first, second]);
    expect(admitted.ok).toBe(true);
    if (!admitted.ok) return;
    expect(admitted.value.preStepStabilityDtSeconds).toHaveLength(2);
    expect(admitted.value.preStepStabilityDtSeconds.every(bound => bound >= dt)).toBe(true);
    expect(admitted.value.finalPacked).toEqual(second);
  });
  it('rejects the entire batch when the first candidate tightens the second timestep', () => {
    const fast = new Float32Array(packet.value.transfer.particles);
    for (const lane of [12, 13, 14, 16, 17, 18, 20, 21, 22]) fast[lane] = 150;
    const result = admitExteriorBatchCandidates3d(initial.value, params, dt,
      [fast, new Float32Array(packet.value.transfer.particles)]);
    expect(result).toMatchObject({ ok: false, code: 'budget' });
  });
  it('refuses altered mass and volume without an accepted prefix', () => {
    for (const lane of [8, 9]) {
      const altered = new Float32Array(packet.value.transfer.particles);
      altered[lane] *= 0.5;
      expect(admitExteriorBatchCandidates3d(initial.value, params, dt,
        [altered, new Float32Array(packet.value.transfer.particles)]))
        .toMatchObject({ ok: false, code: 'invalid-input' });
    }
    expect(admitExteriorBatchCandidates3d(initial.value, params, 0.001,
      [new Float32Array(packet.value.transfer.particles)]))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const invalidFinal = new Float32Array(packet.value.transfer.particles);
    invalidFinal[0] = 3;
    expect(admitExteriorBatchCandidates3d(initial.value, params, dt,
      [new Float32Array(packet.value.transfer.particles), invalidFinal]))
      .toMatchObject({ ok: false, code: 'invalid-input' });
  });
});
