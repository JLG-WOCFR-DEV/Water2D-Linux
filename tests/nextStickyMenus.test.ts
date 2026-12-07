import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(`src/next/ui/${file}`, 'utf8');

describe('settings menus stay open until « Fermer »', () => {
  it('no settings menu closes on a press elsewhere', () => {
    for (const file of ['LightMenu.ts', 'ForcesMenu.ts', 'ViewMenu.ts', 'FluidsMenu.ts', 'PerformanceHud.ts'])
      expect(read(file)).not.toContain('pointerdown');
  });
  it('every settings menu and preset menu ends with the close button', () => {
    for (const file of ['LightMenu.ts', 'ForcesMenu.ts', 'ViewMenu.ts', 'FluidsMenu.ts', 'PerformanceHud.ts'])
      expect(read(file)).toContain('h(MenuCloseButton');
    const workshop = read('LiquidWorkshop.ts');
    expect(workshop.match(/h\(MenuCloseButton, null\)/g)).toHaveLength(2); // preset radio menus and gravity
    expect(workshop).toContain('onClick: () => choose(id),');
    expect(workshop).toContain("document.addEventListener('toggle', closeOtherMenus, true);");
    expect(read('menuClose.ts')).toContain("say('Fermer', 'Close')");
  });
  it('« Fermer » carries a cross', () => {
    expect(read('menuClose.ts')).toContain("h(Icon, { name: 'close' })");
  });
});

describe('no dead or useless buttons', () => {
  it('« Recentrer » and « Ramener le batteur » appear only when they have something to do', () => {
    const panel = read('ForcesPanel.ts');
    expect(panel).toContain('state.attractor &&');
    expect(panel).toContain('forces.pulseReturnable &&');
    expect(panel).toContain('forces.wavesRunning &&');
  });
  it('the toolbar has no « Partager » any more', () => {
    expect(read('LiquidWorkshop.ts')).not.toContain('ShareMenu');
  });
});

describe('one neutral glass for every menu', () => {
  const tokens = readFileSync('src/next/ui/tokens.css', 'utf8');
  it('the surface, text and accent tokens carry no hue', () => {
    for (const name of ['bg', 'surface', 'text', 'muted', 'accent', 'line'])
      expect(tokens).toMatch(
        new RegExp(`--ui-${name}: light-dark\\(oklch\\([0-9.]+ 0 0\\), oklch\\([0-9.]+ 0 0\\)\\);`),
      );
  });
  it('panels use the shared glass instead of their own mixes', () => {
    const css = readFileSync('src/next/ui/liquidWorkshop.css', 'utf8');
    expect(css).not.toMatch(/var\(--ui-surface\) \d+%, transparent\),\s*color-mix/);
    expect(css).toContain('background: var(--ui-glass);');
  });
});
