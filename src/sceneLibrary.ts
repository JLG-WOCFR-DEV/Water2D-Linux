/** Local library: one atomic snapshot, with read compatibility for G13/v1. */

import {
  MAX_SCENE_BYTES, MAX_SCENE_TITLE, parseSceneDocument, serializeSceneDocument,
  utf8Bytes, type SceneDocument, type SceneMode,
} from './sceneDocument';
import { isQuotaExceededError } from './scenePersist';

// Keep the original key so existing libraries are discovered without a second authority.
export const LIBRARY_INDEX_KEY = 'water2d.library.v1';
export const LIBRARY_DOC_PREFIX = 'water2d.library.doc.';
export const LIBRARY_THUMB_PREFIX = 'water2d.library.thumb.';
export const LIBRARY_VERSION = 2;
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
  error?: LibraryWriteErr['code'];
};

export type LibraryTrash = { entry: LibraryEntry; document: string; thumb: string | null };
export type LibraryWriteOk = { ok: true; entry: LibraryEntry; bytes: number };
export type LibraryWriteErr = {
  ok: false;
  code: 'quota' | 'too-large' | 'invalid-json' | 'full' | 'unavailable' | 'conflict';
  message: string;
};
export type LibraryWrite = LibraryWriteOk | LibraryWriteErr;

class LibraryError extends Error {
  constructor(readonly code: LibraryWriteErr['code']) {
    super(libraryStatusMessage(code));
  }
}

function writeError(error: unknown): LibraryWriteErr {
  const code = error instanceof LibraryError ? error.code
    : isQuotaExceededError(error) ? 'quota' : 'unavailable';
  return { ok: false, code, message: libraryStatusMessage(code) };
}

export function libraryErrorMessage(error: unknown): string {
  return writeError(error).message;
}

const unavailableStore: KeyValueStore = {
  getItem: () => { throw new LibraryError('unavailable'); },
  setItem: () => { throw new LibraryError('unavailable'); },
  removeItem: () => { throw new LibraryError('unavailable'); },
};

export function defaultLibraryStore(): KeyValueStore {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* A denied origin must not report an ephemeral save as durable. */ }
  return unavailableStore;
}

export function sanitizeLibraryTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_SCENE_TITLE) || 'Scène sans nom';
}

export function nextLibraryId(existing: Iterable<string>, now = Date.now()): string {
  const used = new Set(existing);
  let id = `lib-${now.toString(36)}`;
  let n = 1;
  while (used.has(id)) id = `lib-${now.toString(36)}-${++n}`;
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

type StoredEntry = LibraryEntry & { document: string; thumb: string | null };
type Snapshot = { entries: StoredEntry[]; legacyIds: string[] };

function entryOnly(row: StoredEntry): LibraryEntry {
  return { id: row.id, title: row.title, mode: row.mode, savedAt: row.savedAt, bytes: row.bytes, hasThumb: row.hasThumb };
}

function storedEntry(entry: LibraryEntry, document: string, thumb: string | null): StoredEntry {
  if (utf8Bytes(document) > MAX_SCENE_BYTES) throw new LibraryError('too-large');
  const parsed = parseSceneDocument(document);
  if (!parsed.ok || parsed.document.mode !== entry.mode) throw new LibraryError('invalid-json');
  // The library title is authoritative, including legacy partial renames.
  const text = serializeSceneDocument({ ...parsed.document, title: entry.title });
  const bytes = utf8Bytes(text);
  if (bytes > MAX_SCENE_BYTES) throw new LibraryError('too-large');
  const image = thumb?.startsWith('data:image/png') ? thumb : null;
  return { ...entry, bytes, hasThumb: image !== null, document: text, thumb: image };
}

function readSnapshot(store: KeyValueStore): Snapshot {
  const text = store.getItem(LIBRARY_INDEX_KEY);
  if (text === null) return { entries: [], legacyIds: [] };
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text) as Record<string, unknown>; }
  catch { throw new LibraryError('invalid-json'); }
  if (!raw || (raw.version !== 1 && raw.version !== LIBRARY_VERSION) || !Array.isArray(raw.entries)) {
    throw new LibraryError('invalid-json');
  }
  const index = parseLibraryIndex(raw);
  // Never silently drop a malformed, unknown or duplicate entry during a write.
  if (index.entries.length !== raw.entries.length || new Set(index.entries.map(e => e.id)).size !== index.entries.length) {
    throw new LibraryError('invalid-json');
  }
  const legacyIds = raw.version === 1 ? index.entries.map(e => e.id) : [];
  const rows = raw.entries as Record<string, unknown>[];
  const entries = index.entries.map((entry, i) => {
    const document = raw.version === 1 ? store.getItem(LIBRARY_DOC_PREFIX + entry.id) : rows[i].document;
    const thumb = raw.version === 1 ? store.getItem(LIBRARY_THUMB_PREFIX + entry.id) : rows[i].thumb;
    if (typeof document !== 'string' || (thumb !== null && typeof thumb !== 'string')) throw new LibraryError('invalid-json');
    return storedEntry(entry, document, thumb);
  });
  return { entries, legacyIds };
}

function commitSnapshot(store: KeyValueStore, snapshot: Snapshot): void {
  const text = JSON.stringify({ version: LIBRARY_VERSION, entries: snapshot.entries });
  if (utf8Bytes(text) > LIBRARY_MAX_BYTES) throw new LibraryError('quota');
  // localStorage.setItem is atomic on failure. Publish metadata, documents and
  // thumbnails together; no rollback write can itself fail after losing data.
  store.setItem(LIBRARY_INDEX_KEY, text);
  for (const id of snapshot.legacyIds) {
    for (const prefix of [LIBRARY_DOC_PREFIX, LIBRARY_THUMB_PREFIX]) {
      try { store.removeItem(prefix + id); }
      catch { /* Old keys are unreachable after publication, even if cleanup is denied. */ }
    }
  }
}

export function loadLibraryIndex(store: KeyValueStore = defaultLibraryStore()): LibraryIndex {
  try { return { version: LIBRARY_VERSION, entries: readSnapshot(store).entries.map(entryOnly) }; }
  catch (error) { return { version: LIBRARY_VERSION, entries: [], error: writeError(error).code }; }
}

export function libraryUsedBytes(store: KeyValueStore, index = loadLibraryIndex(store)): number {
  const raw = store.getItem(LIBRARY_INDEX_KEY) ?? '';
  let total = utf8Bytes(raw);
  if (raw && (JSON.parse(raw) as { version: number }).version === 1) {
    for (const entry of index.entries) {
      total += utf8Bytes(store.getItem(LIBRARY_DOC_PREFIX + entry.id) ?? '');
      total += utf8Bytes(store.getItem(LIBRARY_THUMB_PREFIX + entry.id) ?? '');
    }
  }
  return total;
}

export function readLibraryDocument(id: string, store: KeyValueStore = defaultLibraryStore()): SceneDocument | null {
  try {
    const row = readSnapshot(store).entries.find(e => e.id === id);
    if (!row) return null;
    const parsed = parseSceneDocument(row.document);
    return parsed.ok ? parsed.document : null;
  } catch { return null; }
}

export function readLibraryThumb(id: string, store: KeyValueStore = defaultLibraryStore()): string | null {
  try { return readSnapshot(store).entries.find(e => e.id === id)?.thumb ?? null; }
  catch { return null; }
}

export function saveLibraryDocument(
  doc: SceneDocument, title: string, thumb: string | null,
  store: KeyValueStore = defaultLibraryStore(), now = Date.now(),
): LibraryWrite {
  try {
    const snapshot = readSnapshot(store);
    if (snapshot.entries.length >= LIBRARY_MAX_ITEMS) throw new LibraryError('full');
    const entry = storedEntry({
      id: nextLibraryId(snapshot.entries.map(e => e.id), now), title: sanitizeLibraryTitle(title),
      mode: doc.mode, savedAt: now, bytes: 0, hasThumb: false,
    }, serializeSceneDocument(doc), thumb);
    snapshot.entries.unshift(entry);
    commitSnapshot(store, snapshot);
    return { ok: true, entry: entryOnly(entry), bytes: entry.bytes };
  } catch (error) { return writeError(error); }
}

export function renameLibraryEntry(id: string, title: string, store: KeyValueStore = defaultLibraryStore()): string | null {
  const snapshot = readSnapshot(store);
  const at = snapshot.entries.findIndex(e => e.id === id);
  if (at < 0) return null;
  const entry = snapshot.entries[at];
  snapshot.entries[at] = storedEntry({ ...entry, title: sanitizeLibraryTitle(title) }, entry.document, entry.thumb);
  commitSnapshot(store, snapshot);
  return entry.title;
}

export function duplicateLibraryEntry(id: string, store: KeyValueStore = defaultLibraryStore(), now = Date.now()): LibraryWrite {
  try {
    const src = readSnapshot(store).entries.find(e => e.id === id);
    if (!src) throw new LibraryError('invalid-json');
    const parsed = parseSceneDocument(src.document);
    if (!parsed.ok) throw new LibraryError('invalid-json');
    return saveLibraryDocument(parsed.document, `${src.title} — copie`, src.thumb, store, now);
  } catch (error) { return writeError(error); }
}

export function removeLibraryEntry(id: string, store: KeyValueStore = defaultLibraryStore()): LibraryTrash | null {
  const snapshot = readSnapshot(store);
  const at = snapshot.entries.findIndex(e => e.id === id);
  if (at < 0) return null;
  const [entry] = snapshot.entries.splice(at, 1);
  commitSnapshot(store, snapshot);
  return { entry: entryOnly(entry), document: entry.document, thumb: entry.thumb };
}

export function restoreLibraryTrash(trash: LibraryTrash, store: KeyValueStore = defaultLibraryStore()): LibraryWrite {
  try {
    const snapshot = readSnapshot(store);
    if (snapshot.entries.some(e => e.id === trash.entry.id)) throw new LibraryError('conflict');
    if (snapshot.entries.length >= LIBRARY_MAX_ITEMS) throw new LibraryError('full');
    const entry = storedEntry(trash.entry, trash.document, trash.thumb);
    snapshot.entries.unshift(entry);
    commitSnapshot(store, snapshot);
    return { ok: true, entry: entryOnly(entry), bytes: entry.bytes };
  } catch (error) { return writeError(error); }
}

export function libraryStatusMessage(code: LibraryWriteErr['code'] | 'saved' | 'opened' | 'removed' | 'restored' | 'renamed' | 'copied' | 'captured'): string {
  switch (code) {
    case 'saved': return 'Scène ajoutée à la bibliothèque.';
    case 'opened': return 'Scène ouverte depuis la bibliothèque.';
    case 'removed': return 'Scène retirée. Vous pouvez rétablir.';
    case 'restored': return 'Scène rétablie.';
    case 'renamed': return 'Scène renommée.';
    case 'copied': return 'Scène dupliquée.';
    case 'captured': return 'Image PNG enregistrée.';
    case 'quota': return 'Stockage local plein. Exportez votre scène ou libérez de la place.';
    case 'full': return 'Bibliothèque pleine. Supprimez une scène.';
    case 'too-large': return 'Scène trop volumineuse pour la bibliothèque.';
    case 'invalid-json': return 'Bibliothèque illisible. Les données existantes sont conservées.';
    case 'unavailable': return 'Stockage local indisponible. Exportez votre scène pour la conserver.';
    case 'conflict': return 'Cette scène existe déjà dans la bibliothèque.';
  }
}
