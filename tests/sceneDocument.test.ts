import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_SCENE_SEED,
  SCENE_EXPORT_RESTORES,
  SCENE_SCHEMA,
  SCENE_VERSION,
  canonicalizeQuaternion,
  documentToLegacyScene,
  emptySceneDocument,
  migrateLegacyScene,
  parseSceneDocument,
  quaternionNorm,
  reconcileSelection,
  serializeSceneDocument,
  tryImportSceneDocument,
} from '../src/sceneDocument';

const examples = join(dirname(fileURLToPath(import.meta.url)), '../docs/contracts/examples/c6');

function readExample(name: string): string {
  return readFileSync(join(examples, name), 'utf8');
}

describe('contrat C6 — couches', () => {
  it('distingue export, préférences, snapshot et replay', () => {
    expect(SCENE_EXPORT_RESTORES).toEqual({
      editableScene: true,
      camera: true,
      experienceSimulationParams: true,
      userPreferences: false,
      dynamicSnapshot: false,
      replay: false,
    });
  });
});

describe('parse / serialize', () => {
  it('round-trip un canard 3D incliné sans perte de quaternion ni d’ID', () => {
    const parsed = parseSceneDocument(readExample('valid-3d-duck.json'), { expectedMode: '3d' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.migrated).toBe(false);
    expect(parsed.document.schema).toBe(SCENE_SCHEMA);
    expect(parsed.document.version).toBe(SCENE_VERSION);
    expect(parsed.document.seed).toBe(DEFAULT_SCENE_SEED);
    const duck = parsed.document.objects[0];
    expect(duck?.id).toBe('body-1');
    expect(duck && 'quaternion' in duck ? duck.quaternion : null).toEqual(
      canonicalizeQuaternion([0, 0.3826834323650898, 0, 0.9238795325112867]),
    );
    const again = parseSceneDocument(serializeSceneDocument(parsed.document), { expectedMode: '3d' });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.document).toEqual(parsed.document);
    const q = again.document.objects[0] && 'quaternion' in again.document.objects[0]
      ? again.document.objects[0].quaternion
      : [0, 0, 0, 0];
    expect(quaternionNorm(q ?? [])).toBeCloseTo(1, 12);
  });

  it('préserve une planche 3D et son type au chargement', () => {
    const board = {
      kind: 'surfboard', id: 'body-1', asset: 'surfboard',
      position: [30, 106, -42], quaternion: [0.5, 0, 0, Math.sqrt(0.75)],
      radius: 24, ratio: 0.34,
    } as const;
    const text = serializeSceneDocument({ ...emptySceneDocument('3d'), objects: [board] });
    const roundTrip = parseSceneDocument(text, { expectedMode: '3d' });
    expect(roundTrip).toMatchObject({ ok: true, document: { objects: [board] } });
    if (roundTrip.ok) expect(documentToLegacyScene(roundTrip.document).bodies[0].type).toBe(2);

    const flat = { ...board, position: [30, 106] as const };
    expect(parseSceneDocument(serializeSceneDocument({
      ...emptySceneDocument('2d'), objects: [flat],
    }))).toMatchObject({ ok: false });
  });

  it('ramène la double couverture quaternion à w ≥ 0', () => {
    const q = canonicalizeQuaternion([0, -0.3826834323650898, 0, -0.9238795325112867]);
    expect(q[3]).toBeGreaterThanOrEqual(0);
    expect(canonicalizeQuaternion(q)).toEqual(q);
  });

  it('round-trip une balle 2D et son angle', () => {
    const parsed = parseSceneDocument(readExample('valid-2d-ball.json'), { expectedMode: '2d' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const ball = parsed.document.objects[0];
    expect(ball && 'angle' in ball ? ball.angle : null).toBe(0.4);
    expect(parseSceneDocument(serializeSceneDocument(parsed.document)).ok).toBe(true);
  });

  it('conserve un ratio fini hors plage d’édition, sans clamp 0,35', () => {
    const parsed = parseSceneDocument(readExample('valid-3d-duck.json'), { expectedMode: '3d' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const duck = parsed.document.objects[0];
    if (!duck || (duck.kind !== 'duck' && duck.kind !== 'ball')) return;
    const odd = { ...parsed.document, objects: [{ ...duck, ratio: 0.3437 }] };
    const again = parseSceneDocument(serializeSceneDocument(odd), { expectedMode: '3d' });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    const body = again.document.objects[0];
    expect(body && 'ratio' in body ? body.ratio : null).toBe(0.3437);
    const nominal = { ...parsed.document, objects: [{ ...duck, ratio: 0.34 }] };
    const kept = parseSceneDocument(serializeSceneDocument(nominal), { expectedMode: '3d' });
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const keptBody = kept.document.objects[0];
    expect(keptBody && 'ratio' in keptBody ? keptBody.ratio : null).toBe(0.34);
  });
});

describe('migration v0', () => {
  it('assigne des IDs et un quaternion identité', () => {
    const parsed = parseSceneDocument(readExample('legacy-unversioned.json'), { expectedMode: '3d' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.migrated).toBe(true);
    expect(parsed.document.id).toBe('legacy-3d');
    expect(parsed.document.seed).toBe(0);
    expect(parsed.document.objects[0]).toMatchObject({
      kind: 'duck', id: 'body-1', asset: 'duck', position: [12, 140, -8],
    });
    expect(parsed.document.objects[0] && 'quaternion' in parsed.document.objects[0]
      ? parsed.document.objects[0].quaternion
      : null).toEqual([0, 0, 0, 1]);
  });

  it('le pont legacy perd le quaternion : G8 doit persister le v1', () => {
    const parsed = parseSceneDocument(readExample('valid-3d-duck.json'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const legacy = documentToLegacyScene(parsed.document);
    expect(legacy.bodies[0]).not.toHaveProperty('qx');
    const back = migrateLegacyScene(legacy, '3d');
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const q = back.document.objects[0] && 'quaternion' in back.document.objects[0]
      ? back.document.objects[0].quaternion
      : [0, 0, 0, 1];
    expect(q).toEqual([0, 0, 0, 1]);
  });
});

describe('erreurs d’import transactionnel', () => {
  it('laisse la scène active intacte', () => {
    const current = emptySceneDocument('3d', DEFAULT_SCENE_SEED, 'active');
    const nanDoc = {
      schema: SCENE_SCHEMA, version: 1, units: 'world', mode: '3d', id: 'nan-pose', seed: 0,
      objects: [{
        kind: 'duck', id: 'body-1', asset: 'duck', position: [0, Number.NaN, 0],
        radius: 30, ratio: 0.68, quaternion: [0, 0, 0, 1],
      }],
    };
    const cases: Array<[string | object, string]> = [
      [readExample('future-version.json'), 'future-version'],
      [readExample('truncated.json'), 'truncated'],
      [readExample('invalid-null-position.json'), 'invalid-json'],
      [nanDoc, 'non-finite'],
      [readExample('valid-2d-ball.json'), 'mode-mismatch'],
      ['not-json', 'invalid-json'],
    ];
    for (const [raw, code] of cases) {
      const result = tryImportSceneDocument(current, raw);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.code).toBe(code);
      expect(result.document).toBe(current);
      expect(result.document.objects).toHaveLength(0);
    }
  });

  it('rejette un document trop gros, une norme nulle et un asset inconnu', () => {
    const current = emptySceneDocument('3d');
    const huge = `{"schema":"water2d.scene","pad":"${'x'.repeat(256 * 1024)}"}`;
    const tooLarge = tryImportSceneDocument(current, huge);
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) expect(tooLarge.code).toBe('too-large');

    const zeroQ = serializeSceneDocument(emptySceneDocument('3d'));
    const parsed = JSON.parse(zeroQ) as Record<string, unknown>;
    parsed.objects = [{
      kind: 'duck', id: 'body-1', asset: 'duck', position: [0, 140, 0],
      radius: 30, ratio: 0.68, quaternion: [0, 0, 0, 0],
    }];
    const invalidQ = tryImportSceneDocument(current, JSON.stringify(parsed));
    expect(invalidQ.ok).toBe(false);
    if (!invalidQ.ok) expect(invalidQ.code).toBe('invalid-quaternion');

    parsed.objects = [{
      kind: 'duck', id: 'body-1', asset: 'unicorn', position: [0, 140, 0],
      radius: 30, ratio: 0.68, quaternion: [0, 0, 0, 1],
    }];
    const missing = tryImportSceneDocument(current, JSON.stringify(parsed));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('missing-asset');
  });

  it('rejette les IDs dupliqués et un schéma inconnu', () => {
    const current = emptySceneDocument('2d');
    const dup = {
      schema: SCENE_SCHEMA, version: 1, units: 'world', mode: '2d', id: 'dup', seed: 0,
      objects: [
        { kind: 'ball', id: 'body-1', position: [1, 2], radius: 22, ratio: 0.8, angle: 0 },
        { kind: 'rock', id: 'body-1', position: [3, 4], radius: 18 },
      ],
    };
    const result = tryImportSceneDocument(current, dup);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('duplicate-id');
    const unknown = tryImportSceneDocument(current, { schema: 'other.scene', version: 1 });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.code).toBe('unknown-schema');
  });
});

describe('sélection', () => {
  it('annule une sélection disparue après import', () => {
    const parsed = parseSceneDocument(readExample('valid-3d-duck.json'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(reconcileSelection('body-1', parsed.document)).toBe('body-1');
    expect(reconcileSelection('body-9', parsed.document)).toBeNull();
    expect(reconcileSelection('body-1', emptySceneDocument('3d'))).toBeNull();
  });
});
