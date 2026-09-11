/** Bibliothèque locale G13 : scènes nommées, quota, pas de replay. */

import {
  MAX_SCENE_BYTES,
  MAX_SCENE_TITLE,
  parseSceneDocument,
  serializeSceneDocument,
  utf8Bytes,
  type SceneDocument,
  type SceneMode,
} from './sceneDocument';
import { isQuotaExceededError } from './scenePersist';

export const LIBRARY_INDEX_KEY = 'water2d.library.v1';
export const LIBRARY_DOC_PREFIX = 'water2d.library.doc.';
export const LIBRARY_THUMB_PREFIX = 'water2d.library.thumb.';
export const LIBRARY_VERSION = 1;
export const LIBRARY_MAX_ITEMS = 12;
export const LIBRARY_MAX_BYTES = 1_800_000;
export const LIBRARY_THUMB_WIDTH = 320;
export const LIBRARY_THUMB_HEIGHT = 180;
export const CAPTURE_WIDTH = 1280;
export const CAPTURE_HEIGHT = 720;

export type KeyValueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type LibraryEntry = {
  id: string;
  title: string;
  mode: SceneMode;
  savedAt: number;
  bytes: number;
  hasThumb: boolean;
};

export type LibraryIndex = {
  version: number;
  entries: LibraryEntry[];
};

export type LibraryTrash = {
  entry: LibraryEntry;
  document: string;
  thumb: string | null;
};

export type LibraryWriteOk = { ok: true; entry: LibraryEntry; bytes: number };
export type LibraryWriteErr = { ok: false; code: 'quota' | 'too-large' | 'invalid-json' | 'full'; message: string };
export type LibraryWrite = LibraryWriteOk | LibraryWriteErr;

const memoryStore = (): KeyValueStore => {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: key => { map.delete(key); },
  };
};

export function defaultLibraryStore(): KeyValueStore {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* privé */ }
  return memoryStore();
}

export function sanitizeLibraryTitle(raw: string): string {
  const title = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_SCENE_TITLE);
  return title || 'Scène sans nom';
}

export function nextLibraryId(existing: Iterable<string>, now = Date.now()): string {
  const used = new Set(existing);
  let id = `lib-${now.toString(36)}`;
  let n = 1;
  while (used.has(id)) {
    n += 1;
    id = `lib-${now.toString(36)}-${n}`;
  }
  return id;
}

export function parseLibraryIndex(raw: unknown): LibraryIndex {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { version: LIBRARY_VERSION, entries: [] };
  const rec = raw as Record<string, unknown>;
  const list = Array.isArray(rec.entries) ? rec.entries : [];
  const entries: LibraryEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !row.id.startsWith('lib-')) continue;
    if (row.mode !== '2d' && row.mode !== '3d' && row.mode !== 'flex') continue;
    entries.push({
      id: row.id,
      title: sanitizeLibraryTitle(typeof row.title === 'string' ? row.title : ''),
      mode: row.mode,
      savedAt: Number.isFinite(row.savedAt) ? Number(row.savedAt) : 0,
      bytes: Number.isFinite(row.bytes) ? Number(row.bytes) : 0,
      hasThumb: row.hasThumb === true,
    });
  }
  return { version: LIBRARY_VERSION, entries: entries.slice(0, LIBRARY_MAX_ITEMS) };
}

export function loadLibraryIndex(store: KeyValueStore = defaultLibraryStore()): LibraryIndex {
  try {
    const raw = store.getItem(LIBRARY_INDEX_KEY);
    return parseLibraryIndex(raw ? JSON.parse(raw) : null);
  } catch {
    return { version: LIBRARY_VERSION, entries: [] };
  }
}

function writeIndex(store: KeyValueStore, index: LibraryIndex): void {
  store.setItem(LIBRARY_INDEX_KEY, JSON.stringify({ version: LIBRARY_VERSION, entries: index.entries }));
}

export function libraryUsedBytes(store: KeyValueStore, index = loadLibraryIndex(store)): number {
  let total = utf8Bytes(store.getItem(LIBRARY_INDEX_KEY) ?? '');
  for (const entry of index.entries) {
    total += utf8Bytes(store.getItem(LIBRARY_DOC_PREFIX + entry.id) ?? '');
    total += utf8Bytes(store.getItem(LIBRARY_THUMB_PREFIX + entry.id) ?? '');
  }
  return total;
}

export function readLibraryDocument(id: string, store: KeyValueStore = defaultLibraryStore()): SceneDocument | null {
  const raw = store.getItem(LIBRARY_DOC_PREFIX + id);
  if (!raw) return null;
  const parsed = parseSceneDocument(raw);
  return parsed.ok ? parsed.document : null;
}

export function readLibraryThumb(id: string, store: KeyValueStore = defaultLibraryStore()): string | null {
  const raw = store.getItem(LIBRARY_THUMB_PREFIX + id);
  return raw && raw.startsWith('data:image/png') ? raw : null;
}

export function saveLibraryDocument(
  doc: SceneDocument,
  title: string,
  thumb: string | null,
  store: KeyValueStore = defaultLibraryStore(),
  now = Date.now(),
): LibraryWrite {
  const text = serializeSceneDocument({ ...doc, title: sanitizeLibraryTitle(title) });
  const bytes = utf8Bytes(text);
  if (bytes > MAX_SCENE_BYTES) {
    return { ok: false, code: 'too-large', message: `document ${bytes} octets` };
  }
  const index = loadLibraryIndex(store);
  if (index.entries.length >= LIBRARY_MAX_ITEMS) {
    return { ok: false, code: 'full', message: `bibliothèque pleine (${LIBRARY_MAX_ITEMS})` };
  }
  const used = libraryUsedBytes(store, index);
  const thumbBytes = thumb ? utf8Bytes(thumb) : 0;
  if (used + bytes + thumbBytes > LIBRARY_MAX_BYTES) {
    return { ok: false, code: 'quota', message: 'stockage local plein' };
  }
  const id = nextLibraryId(index.entries.map(entry => entry.id), now);
  const entry: LibraryEntry = {
    id,
    title: sanitizeLibraryTitle(title),
    mode: doc.mode,
    savedAt: now,
    bytes,
    hasThumb: false,
  };
  try {
    store.setItem(LIBRARY_DOC_PREFIX + id, text);
    if (thumb) {
      store.setItem(LIBRARY_THUMB_PREFIX + id, thumb);
      entry.hasThumb = true;
    }
    index.entries.unshift(entry);
    writeIndex(store, index);
    return { ok: true, entry, bytes };
  } catch (error) {
    store.removeItem(LIBRARY_DOC_PREFIX + id);
    store.removeItem(LIBRARY_THUMB_PREFIX + id);
    if (isQuotaExceededError(error)) return { ok: false, code: 'quota', message: 'stockage local plein' };
    return { ok: false, code: 'invalid-json', message: 'écriture locale refusée' };
  }
}

export function renameLibraryEntry(
  id: string,
  title: string,
  store: KeyValueStore = defaultLibraryStore(),
): string | null {
  const index = loadLibraryIndex(store);
  const entry = index.entries.find(item => item.id === id);
  if (!entry) return null;
  const from = entry.title;
  entry.title = sanitizeLibraryTitle(title);
  const doc = readLibraryDocument(id, store);
  if (doc) {
    try {
      store.setItem(LIBRARY_DOC_PREFIX + id, serializeSceneDocument({ ...doc, title: entry.title }));
    } catch { /* garder l’index */ }
  }
  writeIndex(store, index);
  return from;
}

export function duplicateLibraryEntry(
  id: string,
  store: KeyValueStore = defaultLibraryStore(),
  now = Date.now(),
): LibraryWrite {
  const doc = readLibraryDocument(id, store);
  const src = loadLibraryIndex(store).entries.find(item => item.id === id);
  if (!doc || !src) return { ok: false, code: 'invalid-json', message: 'scène introuvable' };
  return saveLibraryDocument(doc, `${src.title} — copie`, readLibraryThumb(id, store), store, now);
}

export function removeLibraryEntry(
  id: string,
  store: KeyValueStore = defaultLibraryStore(),
): LibraryTrash | null {
  const index = loadLibraryIndex(store);
  const at = index.entries.findIndex(item => item.id === id);
  if (at < 0) return null;
  const [entry] = index.entries.splice(at, 1);
  const document = store.getItem(LIBRARY_DOC_PREFIX + id) ?? '';
  const thumb = store.getItem(LIBRARY_THUMB_PREFIX + id);
  store.removeItem(LIBRARY_DOC_PREFIX + id);
  store.removeItem(LIBRARY_THUMB_PREFIX + id);
  writeIndex(store, index);
  return { entry, document, thumb };
}

export function restoreLibraryTrash(
  trash: LibraryTrash,
  store: KeyValueStore = defaultLibraryStore(),
): LibraryWrite {
  const index = loadLibraryIndex(store);
  if (index.entries.length >= LIBRARY_MAX_ITEMS) {
    return { ok: false, code: 'full', message: `bibliothèque pleine (${LIBRARY_MAX_ITEMS})` };
  }
  if (libraryUsedBytes(store, index) + utf8Bytes(trash.document) + utf8Bytes(trash.thumb ?? '') > LIBRARY_MAX_BYTES) {
    return { ok: false, code: 'quota', message: 'stockage local plein' };
  }
  try {
    store.setItem(LIBRARY_DOC_PREFIX + trash.entry.id, trash.document);
    if (trash.thumb) store.setItem(LIBRARY_THUMB_PREFIX + trash.entry.id, trash.thumb);
    index.entries.unshift(trash.entry);
    writeIndex(store, index);
    return { ok: true, entry: trash.entry, bytes: trash.entry.bytes };
  } catch (error) {
    if (isQuotaExceededError(error)) return { ok: false, code: 'quota', message: 'stockage local plein' };
    return { ok: false, code: 'invalid-json', message: 'écriture locale refusée' };
  }
}

export function libraryStatusMessage(code: LibraryWriteErr['code'] | 'saved' | 'opened' | 'removed' | 'restored' | 'renamed' | 'copied' | 'captured'): string {
  switch (code) {
    case 'saved':
      return 'Scène ajoutée à la bibliothèque.';
    case 'opened':
      return 'Scène ouverte depuis la bibliothèque.';
    case 'removed':
      return 'Scène retirée. Vous pouvez rétablir.';
    case 'restored':
      return 'Scène rétablie.';
    case 'renamed':
      return 'Scène renommée.';
    case 'copied':
      return 'Scène dupliquée.';
    case 'captured':
      return 'Image PNG enregistrée.';
    case 'quota':
      return 'Stockage local plein. Supprimez une scène.';
    case 'full':
      return 'Bibliothèque pleine. Supprimez une scène.';
    case 'too-large':
      return 'Scène trop volumineuse pour la bibliothèque.';
    case 'invalid-json':
      return 'Impossible d’écrire cette scène.';
  }
}
