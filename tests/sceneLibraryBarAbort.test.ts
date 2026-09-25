import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptySceneDocument } from '../src/sceneDocument';
import { freezeLibraryCopy } from '../src/libraryOp';
import { installSceneLibraryBar, type SceneLibraryHost } from '../src/sceneLibraryBar';
import {
  LIBRARY_INDEX_KEY,
  loadLibraryIndex,
  type KeyValueStore,
} from '../src/sceneLibrary';
import { resetActionStatusForTests } from '../src/actionStatus';
import type { FramePixels } from '../src/frameCapture';

type FakeEl = {
  id: string;
  textContent: string;
  hidden: boolean;
  disabled: boolean;
  value: string;
  href: string;
  download: string;
  innerHTML: string;
  open?: boolean;
  dataset: Record<string, string>;
  listeners: Record<string, ((ev?: Event) => void)[]>;
  addEventListener(type: string, fn: (ev?: Event) => void, opts?: { signal?: AbortSignal }): void;
  click(): void;
  focus(): void;
  remove(): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  querySelector(): null;
  querySelectorAll(): [];
  replaceChildren(..._nodes: unknown[]): void;
};

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const PIXELS: FramePixels = { width: 4, height: 4, rgba: new Uint8ClampedArray(64) };

function fakeEl(id: string, extra: Partial<FakeEl> = {}): FakeEl {
  const el: FakeEl = {
    id,
    textContent: '',
    hidden: false,
    disabled: false,
    value: '',
    href: '',
    download: '',
    innerHTML: '',
    dataset: {},
    listeners: {},
    addEventListener(type, fn, opts) {
      (this.listeners[type] ||= []).push(fn);
      opts?.signal?.addEventListener('abort', () => {
        this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn);
      });
    },
    click() {
      for (const fn of this.listeners.click || []) fn();
    },
    focus() { /* no-op */ },
    remove() { /* no-op */ },
    setAttribute() { /* no-op */ },
    getAttribute() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    replaceChildren() { /* no-op */ },
    ...extra,
  };
  return el;
}

function fakeCanvas() {
  return {
    width: 0,
    height: 0,
    getContext() {
      return {
        createImageData(w: number, h: number) {
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        },
        putImageData() { /* no-op */ },
        fillRect() { /* no-op */ },
        fillText() { /* no-op */ },
        beginPath() { /* no-op */ },
        roundRect() { /* no-op */ },
        rect() { /* no-op */ },
        fill() { /* no-op */ },
        fillStyle: '',
        font: '',
      };
    },
    toDataURL() { return PNG; },
  };
}

function memoryStore() {
  const data = new Map<string, string>();
  const store: KeyValueStore = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: key => { data.delete(key); },
  };
  return { data, store };
}

function deferredGrab() {
  let resolve!: (value: FramePixels) => void;
  let reject!: (error: Error) => void;
  return {
    grab: () => new Promise<FramePixels>((res, rej) => {
      resolve = res;
      reject = rej;
    }),
    finish: (value: FramePixels) => resolve(value),
    fail: (error: Error) => reject(error),
  };
}

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

function mountDom(store: KeyValueStore) {
  vi.stubGlobal('HTMLElement', class HTMLElement {});
  vi.stubGlobal('HTMLButtonElement', class HTMLButtonElement {});
  vi.stubGlobal('HTMLInputElement', class HTMLInputElement {});
  vi.stubGlobal('HTMLDialogElement', class HTMLDialogElement {});
  vi.stubGlobal('CSS', { escape: (value: string) => String(value) });

  const downloads: { href: string; download: string }[] = [];
  const nodes: Record<string, FakeEl> = {
    librarySave: fakeEl('librarySave'),
    libraryTitle: fakeEl('libraryTitle', { value: 'Copie A' }),
    libraryStatus: fakeEl('libraryStatus'),
    sceneFileStatus: fakeEl('sceneFileStatus'),
    actionStatus: fakeEl('actionStatus'),
    libraryCount: fakeEl('libraryCount'),
    libraryList: fakeEl('libraryList'),
    libraryDialog: fakeEl('libraryDialog', { open: true, hidden: false }),
    libraryOpen: fakeEl('libraryOpen'),
    libraryCapture: fakeEl('libraryCapture'),
    libraryCaptureUi: fakeEl('libraryCaptureUi'),
    libraryUndo: fakeEl('libraryUndo', { hidden: true }),
  };
  const prev = globalThis.document;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById(id: string) { return nodes[id] ?? null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      activeElement: null,
      body: {
        appendChild(el: FakeEl) { return el; },
      },
      createElement(tag: string) {
        if (tag === 'canvas') return fakeCanvas();
        const el = fakeEl(tag);
        if (tag === 'a') {
          el.click = () => { downloads.push({ href: el.href, download: el.download }); };
        }
        return el;
      },
    },
  });
  return {
    nodes,
    store,
    downloads,
    restore() {
      if (prev) Object.defineProperty(globalThis, 'document', { configurable: true, value: prev });
      else delete (globalThis as { document?: unknown }).document;
    },
  };
}

function hostOf(
  grab: () => Promise<FramePixels>,
  store: KeyValueStore,
  extra: Partial<SceneLibraryHost> = {},
): SceneLibraryHost {
  return {
    mode: '3d',
    captureDoc: () => emptySceneDocument('3d', 1, 'atelier'),
    applyDoc() { /* unused */ },
    grabPixels: grab,
    hudText: () => 'Bassin 3D',
    store,
    ...extra,
  };
}

afterEach(() => {
  resetActionStatusForTests();
  vi.unstubAllGlobals();
});

describe('A17-4 UI — abandon de copie sur la barre réelle', () => {
  it('freezeLibraryCopy ne clone pas le document', () => {
    const doc = emptySceneDocument('3d', 1, 'atelier');
    const frozen = freezeLibraryCopy(doc, 'Nom figé');
    expect(frozen.doc).toBe(doc);
    doc.title = 'édité pendant l’attente';
    expect(frozen.doc.title).toBe('édité pendant l’attente');
  });

  it('une copie A résolue après abort n’écrit pas et ne réactive pas les boutons de B', async () => {
    const { store } = memoryStore();
    const dom = mountDom(store);
    try {
      const grabA = deferredGrab();
      const grabB = deferredGrab();
      const acA = new AbortController();
      installSceneLibraryBar(hostOf(grabA.grab, store), acA.signal);
      dom.nodes.librarySave.click();
      expect(dom.nodes.librarySave.disabled).toBe(true);
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/Ajout/);

      acA.abort();
      const acB = new AbortController();
      dom.nodes.libraryTitle.value = 'Copie B';
      installSceneLibraryBar(hostOf(grabB.grab, store), acB.signal);
      expect(dom.nodes.librarySave.disabled).toBe(false);
      dom.nodes.librarySave.click();
      expect(dom.nodes.librarySave.disabled).toBe(true);
      expect(dom.nodes.libraryOpen.disabled).toBe(true);

      grabA.finish(PIXELS);
      await flush();
      expect(loadLibraryIndex(store).entries).toHaveLength(0);
      expect(dom.nodes.sceneFileStatus.textContent).not.toMatch(/ajoutée/);
      expect(dom.nodes.librarySave.disabled).toBe(true);

      grabB.finish(PIXELS);
      await flush();
      const index = loadLibraryIndex(store);
      expect(index.entries).toHaveLength(1);
      expect(index.entries[0]?.title).toBe('Copie B');
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/ajoutée/);
      expect(dom.nodes.librarySave.disabled).toBe(false);
    } finally {
      dom.restore();
    }
  });

  it('une copie A rejetée après abort n’écrit pas et laisse B occupé', async () => {
    const { store } = memoryStore();
    const dom = mountDom(store);
    try {
      const grabA = deferredGrab();
      const grabB = deferredGrab();
      const acA = new AbortController();
      installSceneLibraryBar(hostOf(grabA.grab, store), acA.signal);
      dom.nodes.librarySave.click();
      acA.abort();
      const acB = new AbortController();
      dom.nodes.libraryTitle.value = 'Copie B';
      installSceneLibraryBar(hostOf(grabB.grab, store), acB.signal);
      dom.nodes.librarySave.click();
      expect(dom.nodes.librarySave.disabled).toBe(true);

      grabA.fail(new Error('GPU occupé'));
      await flush();
      expect(loadLibraryIndex(store).entries).toHaveLength(0);
      expect(dom.nodes.sceneFileStatus.textContent).not.toMatch(/ajoutée/);
      expect(dom.nodes.librarySave.disabled).toBe(true);

      grabB.finish(PIXELS);
      await flush();
      expect(loadLibraryIndex(store).entries).toHaveLength(1);
      expect(loadLibraryIndex(store).entries[0]?.title).toBe('Copie B');
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/ajoutée/);
      expect(dom.nodes.librarySave.disabled).toBe(false);
    } finally {
      dom.restore();
    }
  });

  it('fige le titre saisi au clic, pas après l’attente', async () => {
    const { store } = memoryStore();
    const dom = mountDom(store);
    try {
      const grab = deferredGrab();
      installSceneLibraryBar(hostOf(grab.grab, store));
      dom.nodes.libraryTitle.value = 'Midi';
      dom.nodes.librarySave.click();
      dom.nodes.libraryTitle.value = 'Nuit';
      grab.finish(PIXELS);
      await flush();
      expect(loadLibraryIndex(store).entries[0]?.title).toBe('Midi');
    } finally {
      dom.restore();
    }
  });

  it('une miniature refusée d’une opération vivante enregistre quand même la copie', async () => {
    const { store } = memoryStore();
    const dom = mountDom(store);
    try {
      installSceneLibraryBar(hostOf(async () => {
        throw new Error('aucune image à capturer');
      }, store));
      dom.nodes.libraryTitle.value = 'Sans vignette';
      dom.nodes.librarySave.click();
      await flush();
      const index = loadLibraryIndex(store);
      expect(index.entries).toHaveLength(1);
      expect(index.entries[0]?.title).toBe('Sans vignette');
      expect(index.entries[0]?.hasThumb).toBe(false);
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/ajoutée/);
    } finally {
      dom.restore();
    }
  });

  it('une capture A résolue après abort ne télécharge pas et ne réactive pas B', async () => {
    const { store } = memoryStore();
    const dom = mountDom(store);
    try {
      const grabA = deferredGrab();
      const grabB = deferredGrab();
      const acA = new AbortController();
      installSceneLibraryBar(hostOf(grabA.grab, store), acA.signal);
      dom.nodes.libraryCapture.click();
      expect(dom.nodes.libraryCapture.disabled).toBe(true);
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/Capture/);

      acA.abort();
      const acB = new AbortController();
      installSceneLibraryBar(hostOf(grabB.grab, store), acB.signal);
      expect(dom.nodes.libraryCapture.disabled).toBe(false);
      dom.nodes.libraryCapture.click();
      expect(dom.nodes.libraryCapture.disabled).toBe(true);

      grabA.finish(PIXELS);
      await flush();
      expect(dom.downloads).toHaveLength(0);
      expect(dom.nodes.libraryCapture.disabled).toBe(true);
      expect(dom.nodes.sceneFileStatus.textContent).not.toMatch(/PNG enregistrée/);

      grabB.finish(PIXELS);
      await flush();
      expect(dom.downloads).toHaveLength(1);
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/PNG enregistrée/);
      expect(dom.nodes.libraryCapture.disabled).toBe(false);
    } finally {
      dom.restore();
    }
  });

  it('ouvre la copie enregistrée depuis le magasin isolé', async () => {
    const { store } = memoryStore();
    const dom = mountDom(store);
    const applyDoc = vi.fn();
    try {
      const grab = deferredGrab();
      installSceneLibraryBar(hostOf(grab.grab, store, { applyDoc }), undefined);
      dom.nodes.libraryTitle.value = 'Atelier midi';
      dom.nodes.librarySave.click();
      grab.finish(PIXELS);
      await flush();
      expect(dom.nodes.libraryOpen.disabled).toBe(false);
      dom.nodes.libraryOpen.click();
      expect(applyDoc).toHaveBeenCalledTimes(1);
      expect(applyDoc.mock.calls[0]?.[0]?.title).toBe('Atelier midi');
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/ouverte/);
    } finally {
      dom.restore();
    }
  });

  it('affiche l’erreur de quota sans écrire', async () => {
    const { store } = memoryStore();
    store.setItem = () => {
      throw new DOMException('injected quota', 'QuotaExceededError');
    };
    const dom = mountDom(store);
    try {
      const grab = deferredGrab();
      installSceneLibraryBar(hostOf(grab.grab, store));
      dom.nodes.librarySave.click();
      grab.finish(PIXELS);
      await flush();
      expect(loadLibraryIndex(store).entries).toHaveLength(0);
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/plein/i);
      expect(dom.nodes.librarySave.disabled).toBe(false);
    } finally {
      dom.restore();
    }
  });

  it('peint une bibliothèque illisible sans la remplacer par une liste vide réelle', () => {
    const { store, data } = memoryStore();
    data.set(LIBRARY_INDEX_KEY, '{broken');
    const dom = mountDom(store);
    try {
      installSceneLibraryBar(hostOf(async () => PIXELS, store));
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/illisible/);
      expect(data.get(LIBRARY_INDEX_KEY)).toBe('{broken');
      expect(loadLibraryIndex(store).error).toBe('invalid-json');
    } finally {
      dom.restore();
    }
  });
});
