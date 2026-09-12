import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptySceneDocument, serializeSceneDocument, utf8Bytes } from '../src/sceneDocument';
import {
  LIBRARY_DOC_PREFIX, LIBRARY_INDEX_KEY, LIBRARY_THUMB_PREFIX,
  loadLibraryIndex, readLibraryDocument, readLibraryThumb, libraryUsedBytes,
  saveLibraryDocument, renameLibraryEntry, removeLibraryEntry, restoreLibraryTrash,
  type KeyValueStore,
} from '../src/sceneLibrary';

const doc = emptySceneDocument('3d', 7, 'integrity');
const thumb = 'data:image/png;base64,iVBORw0KGgo=';

function fixture() {
  const data = new Map<string, string>();
  let rejectWrites = false;
  let rejectCleanup = false;
  const store: KeyValueStore = {
    getItem: key => data.get(key) ?? null,
    setItem(key, value) {
      if (rejectWrites) throw new DOMException('injected quota', 'QuotaExceededError');
      data.set(key, value);
    },
    removeItem(key) {
      if (rejectCleanup) throw new DOMException('injected cleanup denial', 'SecurityError');
      data.delete(key);
    },
  };
  return { data, store, rejectWrites: () => { rejectWrites = true; }, rejectCleanup: () => { rejectCleanup = true; } };
}

function saved(f: ReturnType<typeof fixture>) {
  const result = saveLibraryDocument(doc, 'Original', thumb, f.store, 10);
  if (!result.ok) throw new Error(result.message);
  return result.entry.id;
}

function legacy(f: ReturnType<typeof fixture>) {
  const id = 'lib-legacy';
  const document = serializeSceneDocument({ ...doc, title: 'Original' });
  f.data.set(LIBRARY_INDEX_KEY, JSON.stringify({ version: 1, entries: [{
    id, title: 'Original', mode: '3d', savedAt: 10, bytes: utf8Bytes(document), hasThumb: true,
  }] }));
  f.data.set(LIBRARY_DOC_PREFIX + id, document);
  f.data.set(LIBRARY_THUMB_PREFIX + id, thumb);
  return id;
}

afterEach(() => vi.unstubAllGlobals());

describe('bibliothèque : conservation après erreur réelle de stockage', () => {
  it('ne promet pas une sauvegarde lorsque localStorage est inaccessible', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('injected origin denial', 'SecurityError'); },
    });
    try {
      expect(saveLibraryDocument(doc, 'Privé', null)).toMatchObject({ ok: false, code: 'unavailable' });
      expect(loadLibraryIndex().entries).toHaveLength(0);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('un renommage refusé conserve le titre du document et celui de la liste', () => {
    const f = fixture();
    const id = saved(f);
    const before = new Map(f.data);
    f.rejectWrites();
    expect(() => renameLibraryEntry(id, 'Renommée', f.store)).toThrow();
    expect(f.data).toEqual(before);
    expect(readLibraryDocument(id, f.store)?.title).toBe('Original');
    expect(loadLibraryIndex(f.store).entries[0].title).toBe('Original');
  });

  it('une suppression refusée ne détruit ni document ni miniature', () => {
    const f = fixture();
    const id = saved(f);
    const before = new Map(f.data);
    f.rejectWrites();
    expect(() => removeLibraryEntry(id, f.store)).toThrow();
    expect(f.data).toEqual(before);
    expect(readLibraryDocument(id, f.store)?.title).toBe('Original');
    expect(readLibraryThumb(id, f.store)).toBe(thumb);
  });

  it('une restauration refusée ne laisse aucune écriture partielle', () => {
    const f = fixture();
    const id = saved(f);
    const trash = removeLibraryEntry(id, f.store)!;
    const before = new Map(f.data);
    f.rejectWrites();
    expect(restoreLibraryTrash(trash, f.store).ok).toBe(false);
    expect(f.data).toEqual(before);
    expect(readLibraryDocument(id, f.store)).toBeNull();
  });

  it('rétablir deux fois ne duplique pas un identifiant ni ne remplace une scène', () => {
    const f = fixture();
    const id = saved(f);
    const trash = removeLibraryEntry(id, f.store)!;
    expect(restoreLibraryTrash(trash, f.store).ok).toBe(true);
    const before = new Map(f.data);
    expect(restoreLibraryTrash(trash, f.store).ok).toBe(false);
    expect(f.data).toEqual(before);
    expect(loadLibraryIndex(f.store).entries).toHaveLength(1);
  });

  it('ne remplace pas un index illisible par une bibliothèque vide', () => {
    const f = fixture();
    f.data.set(LIBRARY_INDEX_KEY, '{broken');
    expect(saveLibraryDocument(doc, 'Nouveau', null, f.store).ok).toBe(false);
    expect(f.data.get(LIBRARY_INDEX_KEY)).toBe('{broken');
  });
});

describe('compatibilité bibliothèque v1 et publication atomique', () => {
  it('lit les scènes v1 puis publie document, miniature et titre en une seule écriture', () => {
    const f = fixture();
    const id = legacy(f);
    expect(readLibraryDocument(id, f.store)?.title).toBe('Original');
    expect(readLibraryThumb(id, f.store)).toBe(thumb);
    const write = vi.spyOn(f.store, 'setItem');
    expect(renameLibraryEntry(id, 'Nuit été', f.store)).toBe('Original');
    expect(write).toHaveBeenCalledTimes(1);
    expect(readLibraryDocument(id, f.store)?.title).toBe('Nuit été');
    expect(loadLibraryIndex(f.store).entries[0].title).toBe('Nuit été');
    expect(readLibraryThumb(id, f.store)).toBe(thumb);
    expect(libraryUsedBytes(f.store)).toBe(utf8Bytes(f.store.getItem(LIBRARY_INDEX_KEY)!));
  });

  it('un quota pendant la migration laisse toutes les données v1 intactes', () => {
    const f = fixture();
    const id = legacy(f);
    const before = new Map(f.data);
    f.rejectWrites();
    expect(() => renameLibraryEntry(id, 'Échec', f.store)).toThrow();
    expect(f.data).toEqual(before);
  });

  it('un nettoyage ancien refusé après publication ne fait pas disparaître la sauvegarde', () => {
    const f = fixture();
    const id = legacy(f);
    f.rejectCleanup();
    expect(renameLibraryEntry(id, 'Nouveau', f.store)).toBe('Original');
    expect(readLibraryDocument(id, f.store)?.title).toBe('Nouveau');
    const trash = removeLibraryEntry(id, f.store)!;
    expect(readLibraryDocument(id, f.store)).toBeNull();
    expect(restoreLibraryTrash(trash, f.store).ok).toBe(true);
    expect(readLibraryDocument(id, f.store)?.title).toBe('Nouveau');
  });
});
