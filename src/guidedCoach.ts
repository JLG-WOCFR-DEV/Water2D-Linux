import { announceAction } from './hudCopy';
import {
  GUIDED_GAP_WIDTH,
  buildGuidedSceneDocument,
  guidedExperience,
  parseGuidedExperienceId,
  workshopUrlFromGuided,
  type GuidedActionId,
  type GuidedExperienceId,
  type Tank2D,
} from './guidedExperience';
import type { SceneDocument } from './sceneDocument';

export type GuidedCoachHost = {
  tank: () => Tank2D;
  restore: (doc: SceneDocument) => void;
  resetWater: () => void;
  setHole: (width: number, x: number) => void;
  setTap: (on: boolean) => void;
  setPaused: (paused: boolean) => void;
  pulseStir: () => void;
  invertDensities: () => void;
  enablePersist: (on: boolean) => void;
  setInteractTool: () => void;
};

export type GuidedPublicState = {
  id: GuidedExperienceId;
  title: string;
  objective: string;
  actions: GuidedActionId[];
  holeW: number;
  tapOn: boolean;
  persist: boolean;
};

function coachEls() {
  return {
    root: document.getElementById('guidedCoach'),
    title: document.getElementById('guidedTitle'),
    objective: document.getElementById('guidedObjective'),
    actions: document.getElementById('guidedActions'),
    exit: document.getElementById('guidedExit') as HTMLButtonElement | null,
  };
}

function setHud(text: string): void {
  const hud = document.getElementById('hud');
  if (hud) hud.textContent = text;
}

export function installGuidedCoach(host: GuidedCoachHost, search: string, signal?: AbortSignal): GuidedPublicState | null {
  const id = parseGuidedExperienceId(search);
  if (!id) {
    document.body.classList.remove('guided');
    const { root } = coachEls();
    if (root) root.hidden = true;
    return null;
  }
  const spec = guidedExperience(id);
  let persist = false;
  let holeW = spec.runtime.holeW;
  let tapOn = spec.runtime.tapOn;

  const applyScene = () => {
    host.restore(buildGuidedSceneDocument(id, host.tank()));
    holeW = spec.runtime.holeW;
    tapOn = spec.runtime.tapOn;
    host.setHole(holeW, spec.runtime.holeX);
    host.setTap(tapOn);
    host.resetWater();
    host.setPaused(false);
    host.setInteractTool();
  };

  const runAction = (action: GuidedActionId) => {
    if (action === 'invert-density') {
      host.invertDensities();
      announceAction('Densités inversées.');
    } else if (action === 'reset-water') {
      host.resetWater();
      announceAction('Eau réinitialisée');
    } else if (action === 'restart') {
      applyScene();
      announceAction('Expérience recommencée.');
    } else if (action === 'open-gap') {
      holeW = GUIDED_GAP_WIDTH;
      host.setHole(holeW, spec.runtime.holeX);
      announceAction('Passage ouvert.');
    } else if (action === 'open-tap') {
      tapOn = true;
      host.setTap(true);
      announceAction('Robinet ouvert.');
    } else if (action === 'pulse-stir') {
      host.setPaused(false);
      host.pulseStir();
      announceAction('Une agitation.');
    }
    setHud(spec.objective);
  };

  const paint = () => {
    const els = coachEls();
    document.body.classList.add('guided');
    if (els.root) els.root.hidden = false;
    if (els.title) els.title.textContent = spec.title;
    if (els.objective) els.objective.textContent = spec.objective;
    if (els.actions) {
      els.actions.replaceChildren();
      for (const action of spec.actions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.guidedAction = action.id;
        btn.textContent = action.label;
        els.actions.appendChild(btn);
      }
    }
    setHud(spec.objective);
  };

  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  const els = coachEls();
  els.actions?.addEventListener('click', event => {
    const btn = (event.target as HTMLElement | null)?.closest('button[data-guided-action]') as HTMLButtonElement | null;
    const action = btn?.dataset.guidedAction as GuidedActionId | undefined;
    if (!action) return;
    runAction(action);
  }, opts);
  els.exit?.addEventListener('click', () => {
    persist = true;
    host.enablePersist(true);
    document.body.classList.remove('guided');
    if (els.root) els.root.hidden = true;
    history.replaceState({}, '', `${location.pathname}${workshopUrlFromGuided()}`);
    host.setInteractTool();
    setHud("Glissez sur l'eau pour l'agiter.");
    announceAction('Atelier libre.');
  }, opts);
  signal?.addEventListener('abort', () => {
    document.body.classList.remove('guided');
    const { root } = coachEls();
    if (root) root.hidden = true;
  });

  host.enablePersist(false);
  applyScene();
  paint();

  const state = (): GuidedPublicState => ({
    id,
    title: spec.title,
    objective: spec.objective,
    actions: spec.actions.map(action => action.id),
    holeW,
    tapOn,
    persist,
  });
  if (typeof window !== 'undefined') {
    window.__guidedExperience = state;
  }
  return state();
}
