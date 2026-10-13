import { describe, expect, it } from 'vitest';
import { params } from '../src/next/params';
import { packExteriorMpm3d } from '../src/next/mpm/exteriorBox3d';
import { restoreExteriorMpm3d, snapshotExteriorMpm3d,
  EXTERIOR_MPM_SNAPSHOT_BYTES_PER_SLOT } from '../src/next/mpm/exteriorSnapshot3d';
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
  nodeOccupancyMax: 2, massMaxKg: 0.3, restVolumeMaxM3: 0.0003,
  speedMaxMPerSecond: 8, affineMaxPerSecond: 150 };
const baseParticle = { velocityMPerSecond: [0.2, -0.1, 0] as const,
  massKg: 0.2, restVolumeM3: 0.0002, J: 1, affine: Array(9).fill(0),
  deformation: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
const packet = packExteriorMpm3d(scene, params, grid, 0.001, [
  { ...baseParticle, positionMetres: [1.2, 1.2, 1.2] },
  { ...baseParticle, positionMetres: [1.8, 0.8, 1.2], massKg: 0.1, restVolumeM3: 0.0001 },
], limits);
if (!packet.ok) throw new Error(`Snapshot fixture: ${packet.detail}`);
const identities = [
  { id: 5, material: 0, dye: 0.2, colorLinear: [0.1, 0.2, 0.3, 1] as const },
  { id: 7, material: 0, dye: 0, colorLinear: [1, 1, 1, 1] as const },
];
const input = () => ({ scene, revision: { ownerId: 'rf23-snapshot', deviceGeneration: 1,
  epoch: 2, revision: 9, allocationGeneration: 1 }, capacity: 4,
completedSeconds: 0.75, tick: 510, packed: new Float32Array(packet.value.transfer.particles),
identities, state: { grid, limits, debtSeconds: 0.00125, rngState: [1, 7], nextParticleId: 8 },
bodyStates: [], emitterStates: [] });

describe('RF-23 exterior MPM checkpoint bridge', () => {
  it('round-trips packed f32 state, IDs and solver history through a full v2 snapshot', () => {
    const source = input();
    const made = snapshotExteriorMpm3d(source, params);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(Object.values(made.value.channels).reduce((sum, channel) => sum + channel.bytes.byteLength, 0))
      .toBe(4 * EXTERIOR_MPM_SNAPSHOT_BYTES_PER_SLOT);
    expect(new Uint32Array(made.value.channels.alive.bytes)).toEqual(new Uint32Array([1, 1, 0, 0]));
    expect(new Uint32Array(made.value.channels.id.bytes)).toEqual(new Uint32Array([5, 7, 0, 0]));
    expect(new Float32Array(made.value.channels.j.bytes)).toEqual(new Float32Array([1, 1, 0, 0]));
    source.packed.fill(0);
    const restored = restoreExteriorMpm3d(made.value, params);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.value.packed).toEqual(packet.value.transfer.particles);
    expect(restored.value.identities.map(identity => identity.id)).toEqual([5, 7]);
    expect(restored.value.identities[0].dye).toBeCloseTo(0.2);
    expect(restored.value.state.debtSeconds).toBe(0.00125);
    expect(restored.value.state.rngState).toEqual([1, 7]);
    expect(restored.value.state.nextParticleId).toBe(8);
    expect(made.value.scene.world.exteriorColliderIds).toEqual(['plateau']);
  });

  it('refuses fabricated identity, incomplete packet and corrupted J before restore', () => {
    const source = input();
    expect(snapshotExteriorMpm3d({ ...source, identities: [identities[0], identities[0]] }, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(snapshotExteriorMpm3d({ ...source, identities: identities.slice(0, 1) }, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(snapshotExteriorMpm3d({ ...source, capacity: 1 }, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(snapshotExteriorMpm3d({ ...source, packed: Array.from(source.packed) as unknown as Float32Array }, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const malformed = input(); malformed.packed[3] = 1;
    expect(snapshotExteriorMpm3d(malformed, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const wrongJ = input(); wrongJ.packed[10] = 0.9;
    expect(snapshotExteriorMpm3d(wrongJ, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const tinyMass = input(); tinyMass.packed[8] = 1e-20;
    expect(snapshotExteriorMpm3d(tinyMass, params).ok).toBe(false);
    expect(snapshotExteriorMpm3d({ ...input(), state: { ...input().state,
      limits: { ...limits, bulkModulusPa: 1e40 } } }, params).ok).toBe(false);
    expect(snapshotExteriorMpm3d({ ...input(), state: { ...input().state,
      grid: { ...grid, nodeDimensions: [6, 6, 6] as const } } }, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const insideSolid = input(); insideSolid.packed.set([1.2, 0.35, 1.2], 0);
    expect(snapshotExteriorMpm3d(insideSolid, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    expect(snapshotExteriorMpm3d({ ...input(), scene: { ...scene,
      world: { ...scene.world, exteriorColliderIds: [] } } }, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const made = snapshotExteriorMpm3d(input(), params);
    if (!made.ok) throw new Error(made.detail);
    new Float32Array(made.value.channels.j.bytes)[0] = 0;
    expect(restoreExteriorMpm3d(made.value, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
    const valid = snapshotExteriorMpm3d(input(), params);
    if (!valid.ok) throw new Error(valid.detail);
    new Float32Array(valid.value.channels.affine.bytes)[0] = 151;
    expect(restoreExteriorMpm3d(valid.value, params))
      .toMatchObject({ ok: false, code: 'invalid-input' });
  });
});
