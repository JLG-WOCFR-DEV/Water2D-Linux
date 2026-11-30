import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { actionHasVisibleLabel } from '../src/actionIcons';

describe('libellé d’action A17-2a', () => {
  it('ne rend visible que les actions marquées, pas tous les sr-only', () => {
    expect(actionHasVisibleLabel({ dataset: { actionLabel: 'visible' } })).toBe(true);
    expect(actionHasVisibleLabel({ dataset: {} })).toBe(false);
    expect(actionHasVisibleLabel({ dataset: { actionLabel: 'sr' } })).toBe(false);
  });

  it('ne masque pas les libellés du menu Ajouter dans le helper', () => {
    const src = readFileSync(new URL('../src/actionIcons.ts', import.meta.url), 'utf8');
    expect(src).toContain("button.closest('#addMenu')");
  });

  it('marque Ajouter une copie dans le HTML, pas les autres actions compactes', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const workspaceCss = readFileSync(new URL('../src/styles/workspace.css', import.meta.url), 'utf8');
    expect(html).toMatch(/id="librarySave"[^>]*data-action-label="visible"/);
    expect(html).toMatch(/id="libraryOpen"[^>]*data-action-icon="folder"/);
    expect(html).not.toMatch(/id="libraryOpen"[^>]*data-action-label="visible"/);
    expect(workspaceCss).toContain('#libraryActions .icon-action-labeled');
  });
});
