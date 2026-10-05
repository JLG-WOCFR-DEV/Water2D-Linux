import { parseScene, type MockScene } from './scene';

export const LIBRARY_KEY = 'water2d.next.rf41.library.v1';
export interface StoragePort { getItem(key: string): string | null; setItem(key: string, value: string): void }
export interface SavedComposition { readonly scene: MockScene; readonly savedAt: number }
export type LibraryResult<T> = { ok: true; value: T } | { ok: false; reason: 'unavailable' | 'invalid' | 'full' };
const MAX_LIBRARY_BYTES = 256 * 1024, MAX_SAVED = 50;
export function readLibrary(storage: StoragePort): LibraryResult<readonly SavedComposition[]> {
  try {
    const raw = storage.getItem(LIBRARY_KEY); if (raw === null) return { ok: true, value: [] };
    if (raw.length > MAX_LIBRARY_BYTES || new TextEncoder().encode(raw).byteLength > MAX_LIBRARY_BYTES) return { ok: false, reason: 'invalid' };
    const value = JSON.parse(raw);
    if (!value || value.version !== 1 || !Array.isArray(value.entries) || value.entries.length > MAX_SAVED) return { ok: false, reason: 'invalid' };
    const entries: SavedComposition[] = Array.from(value.entries).map((entry: unknown) => {
      if (!entry || typeof entry !== 'object' || !('scene' in entry) || !('savedAt' in entry)
        || typeof entry.savedAt !== 'number' || !Number.isFinite(entry.savedAt) || entry.savedAt < 0) throw Error('Invalid library entry');
      return { scene: parseScene(entry.scene), savedAt: entry.savedAt };
    });
    if (new Set(entries.map(entry => entry.scene.id)).size !== entries.length) return { ok: false, reason: 'invalid' };
    return { ok: true, value: entries };
  } catch (error) { return { ok: false, reason: error instanceof SyntaxError || error instanceof Error && error.message.startsWith('Invalid') ? 'invalid' : 'unavailable' }; }
}
export function saveComposition(storage: StoragePort, scene: MockScene, savedAt: number): LibraryResult<readonly SavedComposition[]> {
  if (!Number.isFinite(savedAt) || savedAt < 0) return { ok: false, reason: 'invalid' };
  const current = readLibrary(storage); if (!current.ok) return current; // Never replace a corrupt/unreadable blob.
  try {
    const canonical = parseScene(scene), entries = [{ scene: canonical, savedAt }, ...current.value.filter(entry => entry.scene.id !== scene.id)];
    if (entries.length > MAX_SAVED) return { ok: false, reason: 'full' };
    const raw = JSON.stringify({ version: 1, entries }); if (new TextEncoder().encode(raw).byteLength > MAX_LIBRARY_BYTES) return { ok: false, reason: 'full' };
    storage.setItem(LIBRARY_KEY, raw); return { ok: true, value: entries };
  } catch { return { ok: false, reason: 'unavailable' }; }
}
