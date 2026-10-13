import { describe, expect, it } from 'vitest';
import { parseSceneDoc4, serializeSceneDoc4 } from '../src/next/scene-v2';
import { params } from '../src/next/params';
import { freshPreviewGravityScene, PREVIEW_GRAVITY_SCENE_KEY,
  readPreviewGravityScene, writePreviewGravityScene } from '../src/next/water/previewGravityScene';

const field = { id: 'field-1', kind: 'repulsor' as const, centerMetres: [0, 1.5, 0] as const,
  rangeMetres: 0.8, softeningMetres: 0.05, maxAccelerationMPerSecond2: 3,
  profile: 'softened-quadratic-v1' as const, contribution: 'external' as const,
  affectOutsideTank: false, affectFluid: true, affectBodies: true, enabled: true };

describe('preview field state in a versioned SceneDoc4 envelope', () => {
  it('saves and reloads the field without changing the scene template or scale', () => {
    const packets = new Map<string, string>();
    const storage = { getItem: (key: string) => packets.get(key) ?? null,
      setItem: (key: string, value: string) => { packets.set(key, value); } };
    const source = readPreviewGravityScene(storage);
    expect(source.ok).toBe(true); if (!source.ok) return;
    const written = writePreviewGravityScene(storage, { ...source.value, gravityFields: [field] });
    expect(written.ok).toBe(true); if (!written.ok) return;
    const parsed = parseSceneDoc4(packets.get(PREVIEW_GRAVITY_SCENE_KEY)!, params);
    expect(parsed.ok).toBe(true);
    expect(readPreviewGravityScene(storage)).toEqual(written);
    expect(written.value.gravityFields).toEqual([field]);
    expect(written.value.provenance.legacyMetresPerWorldUnit).toBe(0.01);
    expect(source.value.gravityFields).toEqual([]);
  });
  it('preserves malformed saved bytes and refuses unsupported domains and quota failures', () => {
    let packet = '{broken', writes = 0;
    const storage = { getItem: () => packet, setItem: (_key: string, value: string) => { writes++; packet = value; } };
    expect(readPreviewGravityScene(storage).ok).toBe(false);
    expect(packet).toBe('{broken'); expect(writes).toBe(0);
    const source = freshPreviewGravityScene();
    expect(writePreviewGravityScene(storage, { ...source,
      provenance: { ...source.provenance, legacyMetresPerWorldUnit: 1 } }).ok).toBe(false);
    expect(writes).toBe(0);
    const full = { getItem: () => null, setItem: () => { throw Error('quota'); } };
    expect(writePreviewGravityScene(full, { ...source, gravityFields: [field] })).toMatchObject({ ok: false, code: 'faulted' });
  });
  it('refuses a field outside this GPU preview budget before writing', () => {
    let writes = 0;
    const storage = { setItem: () => { writes++; } };
    const source = freshPreviewGravityScene();
    const result = writePreviewGravityScene(storage, { ...source,
      gravityFields: [{ ...field, maxAccelerationMPerSecond2: 21 }] });
    expect(result).toMatchObject({ ok: false, code: 'unsupported' });
    expect(writes).toBe(0);
  });
  it('refuses a saved exterior collider that this preview cannot simulate, without rewriting it', () => {
    const source = freshPreviewGravityScene();
    const withPlateau = { ...source,
      world: { ...source.world, exteriorColliderIds: ['plateau'] },
      colliders: [{ id: 'plateau', shape: { kind: 'box' as const,
        halfExtentMetres: [0.1, 0.1, 0.1] as const },
      transform: { position: [0, 1, 0] as const, orientation: [0, 0, 0, 1] as const,
        scale: [1, 1, 1] as const }, friction: 0 }],
    };
    const encoded = serializeSceneDoc4(withPlateau, params);
    expect(encoded.ok).toBe(true);
    if (!encoded.ok) return;
    let saved = encoded.value, writes = 0;
    const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; writes++; } };
    expect(readPreviewGravityScene(storage)).toMatchObject({ ok: false, code: 'unsupported' });
    expect(writePreviewGravityScene(storage, withPlateau)).toMatchObject({ ok: false, code: 'unsupported' });
    expect(saved).toBe(encoded.value);
    expect(writes).toBe(0);
  });
});
