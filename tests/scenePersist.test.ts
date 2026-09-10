import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAX_SCENE_BYTES,
  SCENE_EXPORT_RESTORES,
  SCENE_SCHEMA,
  canonicalizeQuaternion,
  emptySceneDocument,
  parseSceneDocument,
  serializeSceneDocument,
  tryImportSceneDocument,
} from '../src/sceneDocument';
import {
  attachSceneDocumentPersist,
  buildSceneDocument,
  documentToLiveCapture,
  isQuotaExceededError,
  joinStoredCamera,
  localSceneKeyPresent,
  nextObjectId,
  persistModeToSceneMode,
  readLocalSceneDocument,
  sceneExportFilename,
  sceneStatusMessage,
  syncPackedIds,
  writeLocalSceneDocument,
  writeLocalSceneText,
} from '../src/scenePersist';
import { saveScene, saveView3D, sceneStorageKey } from '../src/persist';

const examples = join(dirname(fileURLToPath(import.meta.url)), '../docs/contracts/examples/c6');

function withStorage<T>(fn: () => T): T {
  const store: Record<string, string> = {};
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { store[k] = String(v); },
      removeItem: (k: string) => { delete store[k]; },
    },
  });
  try { return fn(); }
  finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}

describe('serializer G8', () => {
  it('round-trip un canard 3D incliné avec quaternion et IDs', () => {
    const q = canonicalizeQuaternion([0, 0.3826834323650898, 0, 0.9238795325112867]);
    const doc = buildSceneDocument({
      mode: '3d',
      id: 'atelier-tilt',
      seed: 7,
      bodies: [{
        id: 'body-1',
        type: 1,
        r: 30,
        x: 12,
        y: 140,
        z: -8,
        ratio: 0.68,
        quaternion: q,
      }],
      rocks: [{ id: 'rock-1', x: 4, y: 18, z: 6, r: 20 }],
      lights: [{
        id: 'light-1',
        x: 10, y: 80, z: 9,
        kind: 'point',
        intensity: 1.2,
        ax: 0, ay: -1, az: 0,
        cone: 32,
        r: 1, g: 0.9, b: 0.8,
      }],
      camera: {
        kind: '3d', yaw: 0.5, pitch: -0.2, dist: 700,
        tx: 1, ty: 110, tz: -2, fly: false, fx: 0, fy: 48, fz: 90,
      },
      simulation: { particleCount: 6000, gravity: 1400 },
    });
    const live = documentToLiveCapture(doc);
    expect(live.bodies[0]?.id).toBe('body-1');
    expect(live.bodies[0]?.quaternion).toEqual(q);
    expect(live.rocks[0]?.id).toBe('rock-1');
    expect(live.lights[0]?.id).toBe('light-1');
    const text = serializeSceneDocument(doc);
    expect(text).not.toMatch(/pause|particles|aliveN|"N":/);
    expect(SCENE_EXPORT_RESTORES.dynamicSnapshot).toBe(false);
    expect(SCENE_EXPORT_RESTORES.replay).toBe(false);
    const again = parseSceneDocument(text, { expectedMode: '3d' });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.document.objects.map(o => o.id)).toEqual(['body-1', 'rock-1', 'light-1']);
  });

  it('assigne des IDs stables sans collision', () => {
    const used = new Set(['body-1', 'body-2']);
    expect(nextObjectId('body', used)).toBe('body-3');
    const ids = ['rock-1'];
    syncPackedIds(ids, 3, 'rock', used);
    expect(ids).toEqual(['rock-1', 'rock-2', 'rock-3']);
  });

  it('nomme le fichier d’export d’après le titre', () => {
    const parsed = parseSceneDocument(readFileSync(join(examples, 'valid-3d-duck.json'), 'utf8'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(sceneExportFilename(parsed.document)).toBe('canard-incline.json');
  });
});

describe('clés locales et migration', () => {
  afterEach(() => { /* withStorage restaure */ });

  it('écrit du v1 et relit le quaternion', () => {
    withStorage(() => {
      const q = canonicalizeQuaternion([0, 0.3826834323650898, 0, 0.9238795325112867]);
      const doc = buildSceneDocument({
        mode: '3d',
        id: 'atelier-3d',
        bodies: [{ type: 1, r: 30, x: 12, y: 140, z: -8, ratio: 0.68, quaternion: q }],
        rocks: [],
        lights: [],
      });
      const written = writeLocalSceneDocument('pbf', doc);
      expect(written.ok).toBe(true);
      const raw = localStorage.getItem(sceneStorageKey('pbf'));
      expect(raw).toContain(SCENE_SCHEMA);
      const loaded = readLocalSceneDocument('pbf');
      expect(loaded.ok).toBe(true);
      expect(loaded.document?.objects[0] && 'quaternion' in loaded.document.objects[0]
        ? loaded.document.objects[0].quaternion
        : null).toEqual(q);
    });
  });

  it('joint la caméra stockée à une scène v0', () => {
    withStorage(() => {
      saveScene('pbf', {
        bodies: [{ type: 1, r: 30, x: 12, y: 140, z: -8, ratio: 0.68 }],
        rocks: [],
      });
      saveView3D('pbf', {
        yaw: 1.1, pitch: -0.4, dist: 640, tx: 2, ty: 100, tz: -3,
        fly: false, fx: 0, fy: 48, fz: 90,
      });
      const loaded = readLocalSceneDocument('pbf');
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) return;
      expect(loaded.migrated).toBe(true);
      expect(loaded.document?.id).toBe('legacy-3d');
      expect(loaded.document?.camera).toMatchObject({ kind: '3d', yaw: 1.1, dist: 640, ty: 100 });
      expect(joinStoredCamera(loaded.document!, 'pbf').camera).toEqual(loaded.document?.camera);
    });
  });

  it('pbf et 3d partagent le mode de document 3d', () => {
    expect(persistModeToSceneMode('pbf')).toBe('3d');
    expect(persistModeToSceneMode('flex')).toBe('flex');
    expect(persistModeToSceneMode('2d')).toBe('2d');
  });
});

describe('échec transactionnel', () => {
  it('laisse la scène active intacte si le JSON est tronqué', () => {
    const current = emptySceneDocument('3d', 0, 'active');
    const result = tryImportSceneDocument(current, '{ "schema": "water2d.scene"', { expectedMode: '3d' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('truncated');
    expect(result.document).toBe(current);
  });

  it('refuse une version future sans remplacer', () => {
    const current = emptySceneDocument('3d', 0, 'active');
    const result = tryImportSceneDocument(
      current,
      readFileSync(join(examples, 'future-version.json'), 'utf8'),
      { expectedMode: '3d' },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('future-version');
    expect(result.document.id).toBe('active');
  });

  it('refuse un NaN d’import v1 sans corriger en silence', () => {
    const current = emptySceneDocument('3d', 0, 'active');
    const result = tryImportSceneDocument(current, {
      schema: SCENE_SCHEMA, version: 1, units: 'world', mode: '3d', id: 'nan-pose', seed: 0,
      objects: [{
        kind: 'duck', id: 'body-1', asset: 'duck', position: [0, Number.NaN, 0],
        radius: 30, ratio: 0.68, quaternion: [0, 0, 0, 1],
      }],
    }, { expectedMode: '3d' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('non-finite');
    expect(result.document).toBe(current);
  });

  it('ne touche pas la clé locale si le quota est plein', () => {
    withStorage(() => {
      const first = buildSceneDocument({
        mode: '3d', id: 'kept', bodies: [{ type: 1, r: 30, x: 1, y: 2, z: 3, ratio: 0.68 }], rocks: [], lights: [],
      });
      expect(writeLocalSceneDocument('pbf', first).ok).toBe(true);
      const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      const storeKey = sceneStorageKey('pbf');
      const existing = localStorage.getItem(storeKey);
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => (k === storeKey ? existing : null),
          setItem: () => {
            const err = new Error('quota');
            (err as Error & { name: string; code: number }).name = 'QuotaExceededError';
            (err as Error & { name: string; code: number }).code = 22;
            throw err;
          },
        },
      });
      try {
        const next = buildSceneDocument({
          mode: '3d', id: 'lost', bodies: [{ type: 0, r: 22, x: 9, y: 8, z: 7, ratio: 0.82 }], rocks: [], lights: [],
        });
        const written = writeLocalSceneDocument('pbf', next);
        expect(written.ok).toBe(false);
        if (!written.ok) expect(written.code).toBe('quota');
        expect(isQuotaExceededError(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }))).toBe(true);
      } finally {
        if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
      }
      expect(readLocalSceneDocument('pbf').document?.id).toBe('kept');
    });
  });

  it('refuse un texte trop grand avant d’écrire', () => {
    withStorage(() => {
      const huge = `{${'x'.repeat(MAX_SCENE_BYTES + 8)}`;
      const result = writeLocalSceneText('2d', huge);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('too-large');
      expect(localSceneKeyPresent('2d')).toBe(false);
    });
  });

  it('n’écrase pas la scène live si la clé locale est illisible', () => {
    withStorage(() => {
      localStorage.setItem(sceneStorageKey('pbf'), '{ "schema": "water2d.scene"');
      let restored = 0;
      attachSceneDocumentPersist('pbf', () => emptySceneDocument('3d'), () => { restored++; });
      expect(restored).toBe(0);
      expect(localStorage.getItem(sceneStorageKey('pbf'))?.startsWith('{ "schema"')).toBe(true);
    });
  });

  it('peut ignorer la restauration locale pour une expérience guidée', () => {
    withStorage(() => {
      writeLocalSceneDocument('2d', emptySceneDocument('2d', 1, 'atelier-2d'));
      let restored = 0;
      attachSceneDocumentPersist(
        '2d',
        () => emptySceneDocument('2d'),
        () => { restored++; },
        undefined,
        undefined,
        { restore: false, write: false },
      );
      expect(restored).toBe(0);
      expect(localSceneKeyPresent('2d')).toBe(true);
    });
  });
});

describe('messages', () => {
  it('reste en français sans jargon de solveur', () => {
    const all = [
      sceneStatusMessage('exported'),
      sceneStatusMessage('imported'),
      sceneStatusMessage('truncated'),
      sceneStatusMessage('future-version'),
      sceneStatusMessage('quota'),
      sceneStatusMessage('mode-mismatch'),
      sceneStatusMessage('non-finite'),
    ].join(' ');
    expect(all).not.toMatch(/PBF|SSFR|GPU|quaternion/i);
    expect(sceneStatusMessage('exported')).toMatch(/pas l.eau/);
  });
});
