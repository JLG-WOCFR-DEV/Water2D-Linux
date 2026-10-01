import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { emptySceneDocument } from '../src/sceneDocument';
import {
  LIBRARY_INDEX_KEY,
  LIBRARY_MAX_BYTES,
  LIBRARY_MAX_ITEMS,
  duplicateLibraryEntry,
  libraryStatusMessage,
  libraryUsedBytes,
  loadLibraryIndex,
  nextLibraryId,
  readLibraryDocument,
  removeLibraryEntry,
  renameLibraryEntry,
  restoreLibraryTrash,
  sanitizeLibraryTitle,
  saveLibraryDocument,
  type KeyValueStore,
} from '../src/sceneLibrary';

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: key => { map.delete(key); },
  };
}

describe('bibliothèque locale G13', () => {
  it('enregistre, retrouve, renomme, duplique et rétablit', () => {
    const store = memoryStore();
    const doc = { ...emptySceneDocument('3d', 7, 'atelier-g13'), title: 'Atelier' };
    const saved = saveLibraryDocument(doc, '  Atelier midi  ', TINY_PNG, store, 1_700_000_000_000);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.entry.title).toBe('Atelier midi');
    expect(saved.entry.hasThumb).toBe(true);
    expect(readLibraryDocument(saved.entry.id, store)?.title).toBe('Atelier midi');
    expect(loadLibraryIndex(store).entries).toHaveLength(1);

    expect(renameLibraryEntry(saved.entry.id, 'Nuit calme', store)).toBe('Atelier midi');
    expect(readLibraryDocument(saved.entry.id, store)?.title).toBe('Nuit calme');

    const copy = duplicateLibraryEntry(saved.entry.id, store, 1_700_000_000_001);
    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(copy.entry.title).toBe('Nuit calme — copie');
    expect(loadLibraryIndex(store).entries).toHaveLength(2);

    const trash = removeLibraryEntry(saved.entry.id, store);
    expect(trash?.entry.title).toBe('Nuit calme');
    expect(readLibraryDocument(saved.entry.id, store)).toBeNull();
    const restored = restoreLibraryTrash(trash!, store);
    expect(restored.ok).toBe(true);
    expect(readLibraryDocument(saved.entry.id, store)?.title).toBe('Nuit calme');
  });

  it('refuse le quota et la bibliothèque pleine, sans éviction', () => {
    const store = memoryStore();
    const fat = TINY_PNG + 'A'.repeat(LIBRARY_MAX_BYTES);
    const first = saveLibraryDocument(emptySceneDocument('2d', 1, 'a'), 'Gros', fat, store, 10);
    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.code).toBe('quota');
    expect(loadLibraryIndex(store).entries).toHaveLength(0);

    for (let i = 0; i < LIBRARY_MAX_ITEMS; i++) {
      const row = saveLibraryDocument(emptySceneDocument('2d', i, `s${i}`), `S${i}`, null, store, 20 + i);
      expect(row.ok).toBe(true);
    }
    const extra = saveLibraryDocument(emptySceneDocument('2d', 99, 'full'), 'Trop', null, store, 99);
    expect(extra.ok).toBe(false);
    if (!extra.ok) expect(extra.code).toBe('full');
    expect(loadLibraryIndex(store).entries).toHaveLength(LIBRARY_MAX_ITEMS);
    expect(libraryUsedBytes(store)).toBe(new TextEncoder().encode(store.getItem(LIBRARY_INDEX_KEY) ?? '').byteLength);
    expect(libraryStatusMessage('quota')).toMatch(/plein/i);
    expect(libraryStatusMessage('full')).toMatch(/pleine/i);
  });

  it('nettoie le titre et fabrique un id stable', () => {
    expect(sanitizeLibraryTitle('   ')).toBe('Scène sans nom');
    expect(sanitizeLibraryTitle('x'.repeat(200)).length).toBeLessThanOrEqual(80);
    expect(nextLibraryId(['lib-k'], 20)).toMatch(/^lib-/);
    expect(nextLibraryId(['lib-k'], 20)).not.toBe('lib-k');
  });
});

describe('chrome G13', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const main3d = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
  const capture = readFileSync(new URL('../src/frameCapture.ts', import.meta.url), 'utf8');
  const bar = readFileSync(new URL('../src/sceneLibraryBar.ts', import.meta.url), 'utf8');

  it('expose bibliothèque et capture PNG hors canvas WebGPU', () => {
    expect(html).toContain('id="o_library"');
    expect(html).toContain('id="o_capturePng"');
    expect(html).toContain('id="libraryDialog"');
    expect(html).toContain('id="libraryCapture"');
    expect(html).toContain('id="libraryCaptureUi"');
    expect(html).toContain('id="libraryUndo"');
    expect(html).toContain('1280×720');
    expect(html).toContain('Bibliothèque garde une scène nommée');
    expect(html).toContain('Ajouter une copie');
    expect(html).toContain('Image du bassin');
    expect(html).toContain('Avec titre et légende');
    expect(html).toContain('sans l’état instantané de l’eau');
    expect(html).toContain('12 scènes pour tout l’atelier');
    expect(bar).toContain('au total');
    expect(main).toContain('installSceneLibraryBar');
    expect(main3d).toContain('installSceneLibraryBar');
    expect(main3d).toContain('frameOnce(99, 99, FRAME_DT, false)');
    expect(bar).toContain('grabPixels');
    expect(bar).toContain('freezeLibraryCopy');
    expect(bar).toContain('throwIfLibraryAbandoned');
    expect(bar).toContain('grabOptionalThumb');
    expect(main).toContain('signal?.throwIfAborted()');
    expect(main3d).toContain('signal?.throwIfAborted()');
    expect(main).toContain('withGpuFrameLock');
    // 3D uses a session-wide reservation; its readback/switch ordering is
    // exercised behaviorally in gpuExclusive3d and rendererReplacement tests.
    expect(main3d).toContain("gpuGate.acquire('capture'");
    expect(bar).not.toMatch(/toDataURL/);
    expect(capture).toContain('copyTextureToBuffer');
    expect(capture).toContain('document.createElement(\'canvas\')');
    expect(main).not.toMatch(/getElementById\('c'\)[\s\S]{0,80}toDataURL/);
    expect(main3d).not.toMatch(/getElementById\('c'\)[\s\S]{0,80}toDataURL/);
  });
});
