import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  closeAllWorkshopDialogs, closeWorkshopDialog, isWorkshopDialogOpen, openWorkshopDialog,
  restoreWorkshopOpener, trapWorkshopDialogTab, wireWorkshopDialogs,
} from '../src/workshopDialog';
import { cycleMenuIndex } from '../src/panel';

describe('workshopDialog sans document', () => {
  it('reste inerte hors navigateur', () => {
    expect(isWorkshopDialogOpen()).toBe(false);
    expect(() => openWorkshopDialog('helpDialog', null, 'helpTitle')).not.toThrow();
    expect(() => closeWorkshopDialog('libraryDialog')).not.toThrow();
    expect(() => closeAllWorkshopDialogs()).not.toThrow();
    expect(() => restoreWorkshopOpener('helpDialog')).not.toThrow();
    expect(() => wireWorkshopDialogs()).not.toThrow();
    expect(trapWorkshopDialogTab({ key: 'Tab', shiftKey: false, preventDefault() { /* node */ } })).toBe(false);
  });

  it('garde le cycle du menu borné', () => {
    expect(cycleMenuIndex(2, 1, 3)).toBe(0);
    expect(cycleMenuIndex(2, -1, 3)).toBe(1);
  });
});

describe('HTML G17', () => {
  it('reporte la restauration du focus après la fermeture native', () => {
    const src = readFileSync(new URL('../src/workshopDialog.ts', import.meta.url), 'utf8');
    expect(src).toContain('queueMicrotask(() => restoreWorkshopOpener(id))');
  });

  it('n’utilise plus hidden+aria-modal seuls pour Aide et Bibliothèque', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).not.toMatch(/<div id="helpDialog"[^>]*aria-modal/);
    expect(html).not.toMatch(/<div id="libraryDialog"[^>]*aria-modal/);
    expect(html).toContain('<dialog id="helpDialog"');
    expect(html).toContain('<dialog id="libraryDialog"');
  });
});
