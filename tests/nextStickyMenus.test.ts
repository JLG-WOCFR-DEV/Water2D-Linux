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
});
