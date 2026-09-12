// Diagnostic reproducer, not an acceptance test: reports the observed defects.
// Run: npx vite-node docs/reviews/2026-09-12-bilan/reproduce-storage.ts
import { writeFileSync } from 'node:fs';
import { emptySceneDocument } from '../../../src/sceneDocument';
import {
  LIBRARY_INDEX_KEY, LIBRARY_DOC_PREFIX, loadLibraryIndex,
  saveLibraryDocument, readLibraryDocument, renameLibraryEntry, removeLibraryEntry,
  type KeyValueStore,
} from '../../../src/sceneLibrary';
import { readGpuTextureRgba } from '../../../src/frameCapture';

const results: Record<string, unknown>[] = [];
const doc = emptySceneDocument('3d');
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
try {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('Blocked for this origin', 'SecurityError'); },
  });
  const saved = saveLibraryDocument(doc, 'Privé', null);
  const loaded = loadLibraryIndex();
  results.push({ id: 'storage-unavailable-false-success', saved: saved.ok, entriesAfterSave: loaded.entries.length,
    reproduced: saved.ok && loaded.entries.length === 0 });
} finally {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
}

function fixture() {
  const entries = new Map<string, string>();
  let rejectedKey: string | null = null;
  const store: KeyValueStore = {
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      if (key === rejectedKey) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      entries.set(key, value);
    },
    removeItem: key => { entries.delete(key); },
  };
  const saved = saveLibraryDocument(doc, 'Original', null, store, 1);
  if (!saved.ok) throw new Error('Fixture could not be saved');
  return { store, id: saved.entry.id, reject: (key: string) => { rejectedKey = key; } };
}

{
  const f = fixture();
  f.reject(LIBRARY_DOC_PREFIX + f.id);
  const result = renameLibraryEntry(f.id, 'Renommée', f.store);
  const indexTitle = loadLibraryIndex(f.store).entries[0]?.title;
  const documentTitle = readLibraryDocument(f.id, f.store)?.title;
  results.push({ id: 'rename-partial-write', result, indexTitle, documentTitle,
    reproduced: result !== null && indexTitle !== documentTitle });
}
{
  const f = fixture();
  f.reject(LIBRARY_INDEX_KEY);
  let error: string | null = null;
  let undoReturned = false;
  try { undoReturned = removeLibraryEntry(f.id, f.store) !== null; }
  catch (e) { error = String(e); }
  const indexStillReferencesDocument = loadLibraryIndex(f.store).entries.some(e => e.id === f.id);
  const documentMissing = readLibraryDocument(f.id, f.store) === null;
  results.push({ id: 'delete-partial-write', error, undoReturned, indexStillReferencesDocument, documentMissing,
    reproduced: !!error && !undoReturned && indexStillReferencesDocument && documentMissing });
}
{
  let destroyed = false;
  Object.assign(globalThis, { GPUBufferUsage: { COPY_DST: 8, MAP_READ: 1 }, GPUMapMode: { READ: 1 } });
  const buffer = { mapAsync: async () => { throw new Error('injected mapping failure'); }, destroy: () => { destroyed = true; } };
  const device = {
    createBuffer: () => buffer,
    createCommandEncoder: () => ({ copyTextureToBuffer: () => {}, finish: () => ({}) }),
    queue: { submit: () => {}, onSubmittedWorkDone: async () => {} },
  };
  let error: string | null = null;
  try { await readGpuTextureRgba(device as unknown as GPUDevice, { width: 10, height: 10, format: 'rgba8unorm' } as GPUTexture); }
  catch (e) { error = String(e); }
  results.push({ id: 'capture-map-failure-buffer-cleanup', error, destroyed, reproduced: !!error && !destroyed });
}

writeFileSync('docs/reviews/2026-09-12-bilan/bug-reproductions.json', JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
if (!results.every(result => result.reproduced)) process.exitCode = 1;
