import { publishSceneFileStatus } from './hudCopy';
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
  libraryStatusMessage,
  loadLibraryIndex,
  readLibraryDocument,
  readLibraryThumb,
  removeLibraryEntry,
  renameLibraryEntry,
  restoreLibraryTrash,
  saveLibraryDocument,
  type LibraryEntry,
  type LibraryTrash,
} from './sceneLibrary';
import { sceneStatusMessage } from './scenePersist';
import type { SceneDocument, SceneMode } from './sceneDocument';

export type SceneLibraryHost = {
  mode: SceneMode;
  captureDoc: () => SceneDocument;
  applyDoc: (doc: SceneDocument) => void;
  grabPixels: () => Promise<FramePixels>;
  hudText: () => string;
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
    dialog.hidden = !open;
    openBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      const help = document.getElementById('helpDialog');
      if (help) help.hidden = true;
      paint();
      title?.focus();
    } else {
      openBtn?.focus();
    }
  };

  const paint = () => {
    const index = loadLibraryIndex();
    const entries = index.entries.filter(entry => entry.mode === host.mode);
    if (selectedId && !entries.some(entry => entry.id === selectedId)) selectedId = entries[0]?.id ?? null;
    if (list) {
      if (entries.length === 0) {
        list.innerHTML = '<p class="library-empty">Aucune scène enregistrée dans cette expérience.</p>';
      } else {
        list.replaceChildren(...entries.map(entry => rowEl(entry)));
      }
    }
    if (undoBtn) {
      undoBtn.hidden = !trash;
      undoBtn.disabled = !trash;
    }
    const count = document.getElementById('libraryCount');
    if (count) count.textContent = `${entries.length} / ${LIBRARY_MAX_ITEMS}`;
    if (typeof window !== 'undefined') {
      window.__sceneLibrary = () => ({
        open: dialog ? !dialog.hidden : false,
        count: entries.length,
        titles: entries.map(entry => entry.title),
        selected: selectedId,
        trash: !!trash,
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
    const thumb = readLibraryThumb(entry.id);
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

  const status = (message: string) => {
    publishSceneFileStatus(message);
    const live = document.getElementById('libraryStatus');
    if (live) live.textContent = message;
  };

  const withBusy = async (work: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    try { await work(); }
    finally { busy = false; }
  };

  const currentTitle = () => (title?.value.trim() || host.captureDoc().title || 'Scène sans nom');

  document.getElementById('librarySave')?.addEventListener('click', () => {
    void withBusy(async () => {
      let thumb: string | null = null;
      try {
        const pixels = await host.grabPixels();
        thumb = rgbaToPngDataUrl(downsampleRgba(pixels, THUMB_WIDTH, THUMB_HEIGHT));
      } catch {
        thumb = null;
      }
      const written = saveLibraryDocument(host.captureDoc(), currentTitle(), thumb);
      if (!written.ok) {
        status(libraryStatusMessage(written.code));
        return;
      }
      selectedId = written.entry.id;
      trash = null;
      status(libraryStatusMessage('saved'));
      paint();
    });
  }, opts);

  const capture = (withUi: boolean) => {
    void withBusy(async () => {
      try {
        if (typeof window !== 'undefined') window.__lastCaptureError = undefined;
        const pixels = await host.grabPixels();
        const dataUrl = encodeCapturePng(pixels, withUi ? { hud: host.hudText() } : undefined);
        rememberCapture(dataUrl, withUi);
        downloadPngDataUrl(captureFilename(withUi ? 'ui' : 'scene'), dataUrl);
        status(libraryStatusMessage('captured') + ` ${CAPTURE_WIDTH}×${CAPTURE_HEIGHT}.`);
      } catch (error) {
        if (typeof window !== 'undefined') {
          window.__lastCaptureError = error instanceof Error ? error.message : String(error);
        }
        status('Capture impossible sur ce GPU.');
      }
    });
  };

  document.getElementById('libraryCapture')?.addEventListener('click', () => capture(false), opts);
  document.getElementById('libraryCaptureUi')?.addEventListener('click', () => capture(true), opts);
  captureBtn?.addEventListener('click', () => {
    if (dialog && dialog.hidden) setOpen(true);
    capture(false);
  }, opts);

  document.getElementById('libraryOpen')?.addEventListener('click', () => {
    if (!selectedId) return;
    const doc = readLibraryDocument(selectedId);
    if (!doc) {
      status(libraryStatusMessage('invalid-json'));
      return;
    }
    if (doc.mode !== host.mode) {
      status(sceneStatusMessage('mode-mismatch'));
      return;
    }
    host.applyDoc(doc);
    status(libraryStatusMessage('opened'));
    setOpen(false);
  }, opts);

  document.getElementById('libraryDup')?.addEventListener('click', () => {
    if (!selectedId) return;
    const written = duplicateLibraryEntry(selectedId);
    if (!written.ok) {
      status(libraryStatusMessage(written.code));
      return;
    }
    selectedId = written.entry.id;
    status(libraryStatusMessage('copied'));
    paint();
  }, opts);

  document.getElementById('libraryRename')?.addEventListener('click', () => {
    if (!selectedId) return;
    const from = renameLibraryEntry(selectedId, currentTitle());
    if (from == null) return;
    status(libraryStatusMessage('renamed'));
    paint();
  }, opts);

  document.getElementById('libraryRemove')?.addEventListener('click', () => {
    if (!selectedId) return;
    const removed = removeLibraryEntry(selectedId);
    if (!removed) return;
    trash = removed;
    selectedId = null;
    status(libraryStatusMessage('removed'));
    paint();
  }, opts);

  undoBtn?.addEventListener('click', () => {
    if (!trash) return;
    const restored = restoreLibraryTrash(trash);
    if (!restored.ok) {
      status(libraryStatusMessage(restored.code));
      return;
    }
    selectedId = restored.entry.id;
    trash = null;
    status(libraryStatusMessage('restored'));
    paint();
  }, opts);

  openBtn?.addEventListener('click', () => setOpen(!!dialog?.hidden), opts);
  document.getElementById('libraryClose')?.addEventListener('click', () => setOpen(false), opts);
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || !dialog || dialog.hidden) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    setOpen(false);
  }, { capture: true, signal });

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
