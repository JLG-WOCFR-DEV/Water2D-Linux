import { publishSceneFileStatus } from './hudCopy';
import { libraryMessageKind, type ActionStatusKind } from './actionStatus';
import {
  CAPTURE_HEIGHT,
  CAPTURE_WIDTH,
  captureFilename,
  downloadPngDataUrl,
  downsampleRgba,
  encodeCapturePng,
  isPngDataUrl,
  rgbaToPngDataUrl,
  THUMB_HEIGHT,
  THUMB_WIDTH,
  type FramePixels,
} from './frameCapture';
import {
  duplicateLibraryEntry,
  LIBRARY_MAX_ITEMS,
  libraryErrorMessage,
  libraryStatusMessage,
  loadLibraryIndex,
  readLibraryDocument,
  readLibraryThumb,
  removeLibraryEntry,
  renameLibraryEntry,
  restoreLibraryTrash,
  saveLibraryDocument,
  type KeyValueStore,
  type LibraryEntry,
  type LibraryTrash,
} from './sceneLibrary';
import { sceneStatusMessage } from './scenePersist';
import type { SceneDocument, SceneMode } from './sceneDocument';
import { closeWorkshopDialog, openWorkshopDialog } from './workshopDialog';
import {
  freezeLibraryCopy, grabOptionalThumb, grabRequiredFrame, isAbortError, throwIfLibraryAbandoned,
} from './libraryOp';

export type SceneLibraryHost = {
  mode: SceneMode;
  captureDoc: () => SceneDocument;
  applyDoc: (doc: SceneDocument) => void;
  grabPixels: () => Promise<FramePixels>;
  hudText: () => string;
  /** Isolated store for tests. Production omits this and uses defaultLibraryStore(). */
  store?: KeyValueStore;
};

function modeLabel(mode: SceneMode): string {
  if (mode === '2d') return 'Bac 2D';
  if (mode === 'flex') return 'Eau + objets';
  return 'Bassin 3D';
}

function formatSaved(at: number): string {
  try {
    return new Date(at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return '';
  }
}

function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
  return Math.floor(b64.length * 0.75);
}

function rememberCapture(dataUrl: string, withUi: boolean): void {
  if (typeof window === 'undefined') return;
  window.__lastPngCapture = {
    width: CAPTURE_WIDTH,
    height: CAPTURE_HEIGHT,
    bytes: dataUrlBytes(dataUrl),
    png: isPngDataUrl(dataUrl),
    withUi,
    dataUrl,
  };
}

export function installSceneLibraryBar(host: SceneLibraryHost, signal?: AbortSignal): void {
  if (typeof document === 'undefined') return;
  const store = host.store;
  const dialog = document.getElementById('libraryDialog');
  const list = document.getElementById('libraryList');
  const title = document.getElementById('libraryTitle') as HTMLInputElement | null;
  const undoBtn = document.getElementById('libraryUndo') as HTMLButtonElement | null;
  const openBtn = document.getElementById('o_library');
  const captureBtn = document.getElementById('o_capturePng');
  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  let selectedId: string | null = null;
  let trash: LibraryTrash | null = null;
  let busy = false;

  const setOpen = (open: boolean) => {
    if (!dialog) return;
    if (open) {
      openWorkshopDialog('libraryDialog', openBtn instanceof HTMLElement ? openBtn : null, 'libraryTitle');
      paint();
    } else {
      closeWorkshopDialog('libraryDialog');
    }
  };

  const selectionButtons = () => ['libraryOpen', 'libraryDup', 'libraryRename', 'libraryRemove']
    .map(id => document.getElementById(id) as HTMLButtonElement | null);

  const syncActions = () => {
    const has = !!selectedId && !busy;
    for (const btn of selectionButtons()) {
      if (!btn) continue;
      btn.disabled = !has;
    }
    const save = document.getElementById('librarySave') as HTMLButtonElement | null;
    const cap = document.getElementById('libraryCapture') as HTMLButtonElement | null;
    const capUi = document.getElementById('libraryCaptureUi') as HTMLButtonElement | null;
    if (save) save.disabled = busy;
    if (cap) cap.disabled = busy;
    if (capUi) capUi.disabled = busy;
    if (captureBtn instanceof HTMLButtonElement) captureBtn.disabled = busy;
    if (undoBtn) {
      undoBtn.hidden = !trash;
      undoBtn.disabled = !trash || busy;
    }
    dialog?.setAttribute('aria-busy', busy ? 'true' : 'false');
  };

  const paint = () => {
    const index = loadLibraryIndex(store);
    if (index.error) status(libraryStatusMessage(index.error), 'error');
    const all = index.entries;
    const entries = all.filter(entry => entry.mode === host.mode);
    const elsewhere = all.length - entries.length;
    if (selectedId && !entries.some(entry => entry.id === selectedId)) selectedId = null;
    const focusId = (document.activeElement instanceof HTMLElement && document.activeElement.dataset.id)
      || selectedId;
    if (list) {
      if (index.error && all.length === 0) {
        list.innerHTML = `<p class="library-empty">${libraryStatusMessage(index.error)}</p>`;
      } else if (entries.length === 0) {
        const empty = elsewhere > 0
          ? `Aucune scène ${modeLabel(host.mode)} ici. ${all.length} / ${LIBRARY_MAX_ITEMS} occupées ailleurs dans l’atelier.`
          : 'Aucune scène enregistrée dans cette expérience.';
        list.innerHTML = `<p class="library-empty">${empty}</p>`;
      } else {
        list.replaceChildren(...entries.map(entry => rowEl(entry)));
        const row = focusId ? list.querySelector(`[data-id="${CSS.escape(focusId)}"]`) : null;
        if (row instanceof HTMLElement) row.focus({ preventScroll: true });
      }
    }
    const count = document.getElementById('libraryCount');
    if (count) {
      const filter = elsewhere > 0
        ? ` · liste ${modeLabel(host.mode)} : ${entries.length}`
        : ` · ${modeLabel(host.mode)}`;
      count.textContent = `${all.length} / ${LIBRARY_MAX_ITEMS} au total${filter}`;
    }
    syncActions();
    if (typeof window !== 'undefined') {
      window.__sceneLibrary = () => ({
        open: dialog instanceof HTMLDialogElement ? dialog.open : !!(dialog && !dialog.hidden),
        count: entries.length,
        total: all.length,
        titles: entries.map(entry => entry.title),
        selected: selectedId,
        trash: !!trash,
        busy,
        mode: host.mode,
      });
    }
  };

  const rowEl = (entry: LibraryEntry): HTMLElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'library-row';
    btn.dataset.id = entry.id;
    btn.setAttribute('aria-pressed', entry.id === selectedId ? 'true' : 'false');
    const thumb = readLibraryThumb(entry.id, store);
    const img = thumb
      ? `<img alt="" width="${THUMB_WIDTH}" height="${THUMB_HEIGHT}" src="${thumb}">`
      : '<span class="library-thumb" aria-hidden="true"></span>';
    btn.innerHTML = `${img}<span><strong>${escapeHtml(entry.title)}</strong><small>${modeLabel(entry.mode)} · ${formatSaved(entry.savedAt)}</small></span>`;
    btn.addEventListener('click', () => {
      selectedId = entry.id;
      if (title) title.value = entry.title;
      paint();
    });
    return btn;
  };

  const status = (message: string, kind: ActionStatusKind = 'success') => {
    publishSceneFileStatus(message, kind);
    const live = document.getElementById('libraryStatus');
    if (live) live.textContent = message;
  };

  const withBusy = async (work: () => Promise<void>, pending?: string) => {
    if (busy || signal?.aborted) return;
    busy = true;
    syncActions();
    if (pending) status(pending, 'progress');
    try { await work(); }
    catch (error) {
      if (signal?.aborted || isAbortError(error)) return;
      status(libraryErrorMessage(error), 'error');
    } finally {
      if (signal?.aborted) return;
      busy = false;
      syncActions();
    }
  };

  const currentTitle = () => (title?.value.trim() || host.captureDoc().title || 'Scène sans nom');

  document.getElementById('librarySave')?.addEventListener('click', () => {
    void withBusy(async () => {
      const frozen = freezeLibraryCopy(host.captureDoc(), currentTitle());
      const thumb = await grabOptionalThumb(
        () => host.grabPixels(),
        pixels => rgbaToPngDataUrl(downsampleRgba(pixels, THUMB_WIDTH, THUMB_HEIGHT)),
        signal,
      );
      throwIfLibraryAbandoned(signal);
      const written = saveLibraryDocument(frozen.doc, frozen.title, thumb, store);
      if (!written.ok) {
        status(libraryStatusMessage(written.code), libraryMessageKind(written.code));
        return;
      }
      selectedId = written.entry.id;
      trash = null;
      status(libraryStatusMessage('saved'));
      paint();
    }, 'Ajout d’une copie…');
  }, opts);

  const capture = (withUi: boolean) => {
    void withBusy(async () => {
      const hud = host.hudText();
      try {
        if (typeof window !== 'undefined') window.__lastCaptureError = undefined;
        const pixels = await grabRequiredFrame(() => host.grabPixels(), signal);
        const dataUrl = encodeCapturePng(pixels, withUi ? { hud } : undefined);
        throwIfLibraryAbandoned(signal);
        rememberCapture(dataUrl, withUi);
        downloadPngDataUrl(captureFilename(withUi ? 'ui' : 'scene'), dataUrl);
        status(libraryStatusMessage('captured') + ` ${CAPTURE_WIDTH}×${CAPTURE_HEIGHT}.`);
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) throw error;
        if (typeof window !== 'undefined') {
          window.__lastCaptureError = error instanceof Error ? error.message : String(error);
        }
        status('Capture impossible sur ce GPU.', 'error');
      }
    }, 'Capture en cours…');
  };

  document.getElementById('libraryCapture')?.addEventListener('click', () => capture(false), opts);
  document.getElementById('libraryCaptureUi')?.addEventListener('click', () => capture(true), opts);
  captureBtn?.addEventListener('click', () => {
    if (dialog instanceof HTMLDialogElement ? !dialog.open : dialog?.hidden) setOpen(true);
    capture(false);
  }, opts);

  document.getElementById('libraryOpen')?.addEventListener('click', () => {
    if (!selectedId) return;
    const doc = readLibraryDocument(selectedId, store);
    if (!doc) {
      status(libraryStatusMessage('invalid-json'), 'error');
      return;
    }
    if (doc.mode !== host.mode) {
      status(sceneStatusMessage('mode-mismatch'), 'error');
      return;
    }
    host.applyDoc(doc);
    status(libraryStatusMessage('opened'));
    setOpen(false);
  }, opts);

  document.getElementById('libraryDup')?.addEventListener('click', () => {
    if (!selectedId) return;
    const written = duplicateLibraryEntry(selectedId, store);
    if (!written.ok) {
      status(libraryStatusMessage(written.code), libraryMessageKind(written.code));
      return;
    }
    selectedId = written.entry.id;
    status(libraryStatusMessage('copied'));
    paint();
  }, opts);

  document.getElementById('libraryRename')?.addEventListener('click', () => {
    if (!selectedId) return;
    try {
      const from = renameLibraryEntry(selectedId, currentTitle(), store);
      if (from == null) return;
      status(libraryStatusMessage('renamed'));
      paint();
    } catch (error) { status(libraryErrorMessage(error), 'error'); }
  }, opts);

  document.getElementById('libraryRemove')?.addEventListener('click', () => {
    if (!selectedId) return;
    try {
      const removed = removeLibraryEntry(selectedId, store);
      if (!removed) return;
      trash = removed;
      selectedId = null;
      status(libraryStatusMessage('removed'));
      paint();
    } catch (error) { status(libraryErrorMessage(error), 'error'); }
  }, opts);

  undoBtn?.addEventListener('click', () => {
    if (!trash) return;
    const restored = restoreLibraryTrash(trash, store);
    if (!restored.ok) {
      status(libraryStatusMessage(restored.code), libraryMessageKind(restored.code));
      return;
    }
    selectedId = restored.entry.id;
    trash = null;
    status(libraryStatusMessage('restored'));
    paint();
  }, opts);

  openBtn?.addEventListener('click', () => {
    const open = dialog instanceof HTMLDialogElement ? !dialog.open : !!dialog?.hidden;
    setOpen(open);
  }, opts);
  document.getElementById('libraryClose')?.addEventListener('click', () => setOpen(false), opts);

  paint();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => (
    ch === '&' ? '&amp;'
      : ch === '<' ? '&lt;'
        : ch === '>' ? '&gt;'
          : ch === '"' ? '&quot;'
            : '&#39;'
  ));
}
