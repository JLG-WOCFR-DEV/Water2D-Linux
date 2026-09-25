import { afterEach, describe, expect, it } from 'vitest';
import {
  ACTION_SUCCESS_MS,
  actionStatusSnapshot,
  announceLiveAction,
  currentActionRevision,
  invalidateModeActionStatus,
  libraryMessageKind,
  publishActionStatus,
  resetActionStatusForTests,
  sceneStatusKind,
} from '../src/actionStatus';

function mockDom() {
  const nodes: Record<string, { textContent: string }> = {
    sceneFileStatus: { textContent: '' },
    actionStatus: { textContent: '' },
    libraryStatus: { textContent: '' },
  };
  const prev = globalThis.document;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById(id: string) { return nodes[id] ?? null; },
    },
  });
  return {
    nodes,
    restore() {
      if (prev) Object.defineProperty(globalThis, 'document', { configurable: true, value: prev });
      else delete (globalThis as { document?: unknown }).document;
    },
  };
}

function fakeClock() {
  let nextId = 1;
  const pending = new Map<number, () => void>();
  const callbacks: Array<() => void> = [];
  return {
    clock: {
      setTimeout(fn: () => void, _ms: number) {
        const id = nextId++;
        pending.set(id, fn);
        callbacks.push(fn);
        return id as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimeout(id: ReturnType<typeof setTimeout>) {
        pending.delete(id as unknown as number);
      },
    },
    fire() {
      for (const fn of [...pending.values()]) fn();
      pending.clear();
    },
    get pending() { return pending.size; },
    callbacks,
  };
}

afterEach(() => {
  resetActionStatusForTests();
});

describe('cycle de vie A17-1b', () => {
  it('une annonce de pause ne rend pas un succès visible permanent', () => {
    const time = fakeClock();
    const dom = mockDom();
    resetActionStatusForTests(time.clock);
    try {
      publishActionStatus('Scène ajoutée à la bibliothèque.');
      announceLiveAction('Simulation en pause.');
      time.fire();
      expect(dom.nodes.sceneFileStatus.textContent).toBe('');
      expect(dom.nodes.libraryStatus.textContent).toBe('');
      expect(dom.nodes.actionStatus.textContent).toBe('Simulation en pause.');
    } finally { dom.restore(); }
  });

  it('une annonce ponctuelle conserve la nature et le contenu d’une erreur visible', () => {
    const dom = mockDom();
    try {
      publishActionStatus('Stockage local plein.', 'error');
      announceLiveAction('Simulation en pause.');
      expect(actionStatusSnapshot().kind).toBe('error');
      expect(dom.nodes.sceneFileStatus.textContent).toBe('Stockage local plein.');
      expect(dom.nodes.actionStatus.textContent).toBe('Simulation en pause.');
    } finally { dom.restore(); }
  });

  it('un succès B avant l’expiration de A remplace A ; le minuteur A est inerte', () => {
    const time = fakeClock();
    const dom = mockDom();
    resetActionStatusForTests(time.clock);
    try {
      publishActionStatus('Scène ajoutée à la bibliothèque.');
      expect(dom.nodes.sceneFileStatus.textContent).toBe('Scène ajoutée à la bibliothèque.');
      const revA = currentActionRevision();
      publishActionStatus('Scène exportée — objets et caméra, pas l’eau.');
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/exportée/);
      expect(currentActionRevision()).toBeGreaterThan(revA);
      time.fire();
      expect(dom.nodes.sceneFileStatus.textContent).toBe('');
      expect(dom.nodes.actionStatus.textContent).toBe('');
    } finally { dom.restore(); }
  });

  it('une erreur après un succès reste ; le minuteur du succès n’efface pas', () => {
    const time = fakeClock();
    const dom = mockDom();
    resetActionStatusForTests(time.clock);
    try {
      publishActionStatus('Scène ajoutée à la bibliothèque.');
      publishActionStatus('Stockage local plein. Exportez votre scène ou libérez de la place.', 'error');
      expect(actionStatusSnapshot().kind).toBe('error');
      time.fire();
      expect(dom.nodes.sceneFileStatus.textContent).toMatch(/plein/);
      expect(time.pending).toBe(0);
    } finally { dom.restore(); }
  });

  it('un progrès n’expire pas en succès', () => {
    const time = fakeClock();
    const dom = mockDom();
    resetActionStatusForTests(time.clock);
    try {
      publishActionStatus('Ajout d’une copie…', 'progress');
      expect(time.pending).toBe(0);
      time.fire();
      expect(dom.nodes.sceneFileStatus.textContent).toBe('Ajout d’une copie…');
    } finally { dom.restore(); }
  });

  it('changement de mode invalide toast, live et bibliothèque', () => {
    const dom = mockDom();
    try {
      publishActionStatus('Scène ajoutée à la bibliothèque.');
      invalidateModeActionStatus();
      expect(dom.nodes.sceneFileStatus.textContent).toBe('');
      expect(dom.nodes.actionStatus.textContent).toBe('');
      expect(dom.nodes.libraryStatus.textContent).toBe('');
      expect(actionStatusSnapshot().kind).toBe('clear');
    } finally { dom.restore(); }
  });

  it('un ancien callback après un nouveau message n’a aucun effet', () => {
    const time = fakeClock();
    const dom = mockDom();
    resetActionStatusForTests(time.clock);
    try {
      publishActionStatus('Ancien succès');
      const stale = time.callbacks[0];
      publishActionStatus('Nouveau succès');
      announceLiveAction('Action annulée.');
      stale();
      expect(dom.nodes.sceneFileStatus.textContent).toBe('Nouveau succès');
      expect(dom.nodes.actionStatus.textContent).toBe('Action annulée.');
      time.fire();
      expect(dom.nodes.sceneFileStatus.textContent).toBe('');
      expect(dom.nodes.actionStatus.textContent).toBe('Action annulée.');
    } finally { dom.restore(); }
  });

  it('l’effacement n’invente pas une phrase d’action', () => {
    const dom = mockDom();
    try {
      publishActionStatus('Scène importée.');
      publishActionStatus('', 'clear');
      expect(dom.nodes.sceneFileStatus.textContent).toBe('');
      expect(dom.nodes.actionStatus.textContent).toBe('');
    } finally { dom.restore(); }
  });

  it('classe import/export et bibliothèque', () => {
    expect(sceneStatusKind('saved')).toBe('success');
    expect(sceneStatusKind('mode-mismatch')).toBe('error');
    expect(libraryMessageKind('saved')).toBe('success');
    expect(libraryMessageKind('quota')).toBe('error');
    expect(ACTION_SUCCESS_MS).toBe(4000);
  });
});
