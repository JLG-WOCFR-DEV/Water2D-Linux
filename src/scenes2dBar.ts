import { announceAction, HUD_SCENE_CALM, HUD_SCENE_FLOW } from './hudCopy';
import type { SceneDocument } from './sceneDocument';
import {
  buildScene2dDocument,
  replaceScene2dUrl,
  scene2d,
  scene2dLook,
  type Look2D,
  type Scene2dId,
  type Tank2D,
} from './scenes2d';

export type Scene2dHost = {
  tank: () => Tank2D;
  restore: (doc: SceneDocument) => void;
  resetWater: () => void;
  setHole: (width: number, x: number) => void;
  setTap: (on: boolean) => void;
  applyLook: (look: Look2D) => void;
  setInteractTool: () => void;
  setPaused: (paused: boolean) => void;
  enablePersist: (on: boolean) => void;
  schedule: () => void;
  setHud: (text: string) => void;
  capture: () => SceneDocument;
  recordReplace: (from: SceneDocument, to: SceneDocument) => void;
};

export type Scene2dBarOptions = {
  guided: boolean;
  urlScene: Scene2dId | null;
  restored: boolean;
  restoredId: Scene2dId | null;
};

export type Scene2dPublicState = {
  id: Scene2dId | null;
  look: Look2D | null;
  persist: boolean;
};

function hudFor(id: Scene2dId): string {
  return id === 'calm' ? HUD_SCENE_CALM : HUD_SCENE_FLOW;
}

function switchEls() {
  return {
    root: document.getElementById('scene2dSwitch'),
    calm: document.getElementById('scene2dCalm'),
    flow: document.getElementById('scene2dFlow'),
  };
}

let adoptCurrent: (id: Scene2dId | null) => void = () => {};

export function adoptScene2dId(id: Scene2dId | null): void {
  adoptCurrent(id);
}

export function paintScene2dSwitch(id: Scene2dId | null): void {
  const { calm, flow } = switchEls();
  calm?.setAttribute('aria-pressed', id === 'calm' ? 'true' : 'false');
  flow?.setAttribute('aria-pressed', id === 'flow' ? 'true' : 'false');
}

export function installScene2dBar(
  host: Scene2dHost,
  options: Scene2dBarOptions,
  signal?: AbortSignal,
): Scene2dPublicState {
  let current: Scene2dId | null = null;
  let persist = !options.guided;
  adoptCurrent = id => {
    current = id;
    paintScene2dSwitch(id);
  };

  const applyFull = (id: Scene2dId, opts: { updateUrl: boolean; record: boolean }) => {
    const spec = scene2d(id);
    const from = opts.record ? host.capture() : null;
    host.restore(buildScene2dDocument(id, host.tank()));
    host.applyLook(spec.look);
    host.setHole(spec.runtime.holeW, spec.runtime.holeX);
    host.setTap(spec.runtime.tapOn);
    host.resetWater();
    host.setPaused(false);
    host.setInteractTool();
    host.setHud(hudFor(id));
    current = id;
    paintScene2dSwitch(id);
    if (opts.updateUrl) replaceScene2dUrl(id);
    if (opts.record && from) host.recordReplace(from, host.capture());
    if (persist) host.schedule();
    announceAction(id === 'calm' ? 'Bac calme.' : 'Passage ouvert.');
  };

  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  const { root } = switchEls();
  root?.addEventListener('click', event => {
    if (document.body.classList.contains('guided')) return;
    const btn = (event.target as HTMLElement | null)?.closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    const id: Scene2dId | null = btn.id === 'scene2dCalm' ? 'calm' : btn.id === 'scene2dFlow' ? 'flow' : null;
    if (!id) return;
    persist = true;
    host.enablePersist(true);
    applyFull(id, { updateUrl: true, record: true });
  }, opts);

  if (!options.guided) {
    const initial = options.urlScene ?? (options.restored ? null : 'calm');
    if (initial) {
      persist = true;
      host.enablePersist(true);
      applyFull(initial, { updateUrl: !!options.urlScene, record: false });
    } else if (options.restoredId) {
      current = options.restoredId;
      host.applyLook(scene2dLook(options.restoredId));
      host.setHud(hudFor(options.restoredId));
      paintScene2dSwitch(options.restoredId);
    } else {
      paintScene2dSwitch(null);
    }
  } else {
    paintScene2dSwitch(null);
  }

  const state = (): Scene2dPublicState => ({
    id: current,
    look: current ? scene2dLook(current) : null,
    persist,
  });
  if (typeof window !== 'undefined') window.__scene2d = state;
  return state();
}
