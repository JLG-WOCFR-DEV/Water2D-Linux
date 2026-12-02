import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  applyUiDepth, copyCanvasIdentity, graphicResetSkipIds, isGraphicResetId, isPlaceTool,
  loadUiDepth, parseUiDepth, resetControls, resetPanelControls, saveUiDepth, sectionResetLabel,
  addMenuReturnsFocusOnKey, cycleMenuIndex, isCompactModebarNow, setInspectorSelection, setModeBarBusy, setModebarMoreOpen, setPanelMode,
  setRendererSummaryTitle, shouldDockSheetBottom, shouldShareOneSheet, syncChromeOffset, toolChromeLabel,
  UI_DEPTH_KEY, VIEW_OPTIONS_2D,
} from '../src/panel';
import { SSFR_VIEW_OPTIONS } from '../src/ssfr';

const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('../src/styles/workspace.css', import.meta.url), 'utf8');

describe('reset du panneau', () => {
  it('ignore les ids exclus et rétablit defaultValue', () => {
    const preset = { id: 'o_preset', value: 'ultra', dispatchEvent() { /* skip */ } };
    const spec = {
      id: 'o_spec',
      value: '2',
      defaultValue: '0',
      last: '',
      dispatchEvent(ev: Event) { this.last = ev.type; }
    };
    const root = {
      querySelectorAll() { return [preset, spec]; }
    } as unknown as ParentNode;

    resetControls(root);
    expect(preset.value).toBe('ultra');
    expect(spec.value).toBe('0');
    expect(spec.last).toBe('change');
  });

  it('réapplique le preset moyen après une réinitialisation globale', () => {
    const spec = {
      id: 'o_spec',
      value: '2',
      defaultValue: '0',
      dispatchEvent() { /* reset */ }
    };
    const root = {
      querySelectorAll() { return [spec]; }
    } as unknown as ParentNode;
    let presetValue = 'low';
    const preset = {
      get value() { return presetValue; },
      set value(value: string) { presetValue = value; },
      dispatchEvent(ev: Event) {
        if (ev.type === 'change' && presetValue === 'med') spec.value = '1';
      }
    } as unknown as HTMLSelectElement;

    resetPanelControls(root, preset);

    expect(preset.value).toBe('med');
    expect(spec.value).toBe('1');
  });

  it('un reset graphique ignore population, gravité et robinet', () => {
    const control = (id: string, value: string, defaultValue = '0') => ({
      id,
      value,
      defaultValue,
      last: '',
      dispatchEvent(ev: Event) { this.last = ev.type; }
    });
    const spec = control('o_spec', '2', '0');
    const grav = control('o_grav', '900', '1500');
    const count = control('o_pcount', '8000', '6000');
    const tap = {
      id: 'o_tapOn',
      type: 'checkbox',
      checked: true,
      defaultChecked: false,
      dispatchEvent() { tap.checked = tap.defaultChecked; }
    };
    const root = {
      querySelectorAll() { return [spec, grav, count, tap]; }
    } as unknown as ParentNode;
    let presetValue = 'low';
    const preset = {
      get value() { return presetValue; },
      set value(value: string) { presetValue = value; },
      dispatchEvent(ev: Event) {
        if (ev.type === 'change' && presetValue === 'med') spec.value = '1';
      }
    } as unknown as HTMLSelectElement;

    resetPanelControls(root, preset);

    expect(preset.value).toBe('med');
    expect(spec.value).toBe('1');
    expect(grav.value).toBe('900');
    expect(count.value).toBe('8000');
    expect(tap.checked).toBe(true);
    expect(isGraphicResetId('o_spec')).toBe(true);
    expect(isGraphicResetId('o_grav')).toBe(false);
    expect(isGraphicResetId('o_audioVol')).toBe(false);
    expect(graphicResetSkipIds(['o_spec', 'o_grav', 'o_pcount', 'o_tapOn', 'o_audioVol'])).toEqual([
      'o_grav', 'o_pcount', 'o_tapOn', 'o_audioVol'
    ]);
  });

  it('met à jour le titre du renderer sans détruire le bouton RàZ', () => {
    const title = { id: 'renderer3d_title', textContent: 'Rendu 3D — hybride nappe+volume' };
    const reset = { className: 'reset-btn', textContent: 'RàZ' };
    const summary = {
      querySelector(sel: string) {
        if (sel === '#renderer3d_title') return title;
        if (sel === '.reset-btn') return reset;
        return null;
      }
    };
    expect(setRendererSummaryTitle(summary, 'Rendu 3D — SSFR')).toBe(true);
    expect(title.textContent).toBe('Rendu 3D — SSFR');
    expect(summary.querySelector('.reset-btn')).toBe(reset);
    expect(setRendererSummaryTitle({ querySelector() { return null; } }, 'x')).toBe(false);
  });

  it('donne un nom unique à chaque reset de section', () => {
    const details = { dataset: { resetGroup: 'Rendu 3D' } };
    const summary = {
      closest() { return details; },
      getAttribute() { return null; },
      querySelector() { return null; },
      childNodes: [{ textContent: 'Rendu 3D — hybride nappe+volume' }],
    } as unknown as Element;
    expect(sectionResetLabel(summary)).toBe('Réinitialiser Rendu 3D');
    const tap = {
      closest() { return { dataset: { resetGroup: 'Robinet' } }; },
      getAttribute() { return null; },
      querySelector() { return null; },
      childNodes: [{ textContent: 'Robinet ' }],
    } as unknown as Element;
    expect(sectionResetLabel(tap)).toBe('Réinitialiser Robinet');
    expect(sectionResetLabel({
      closest() { return { dataset: { resetGroup: 'Performance' } }; },
      getAttribute() { return null; },
      querySelector() { return null; },
      childNodes: [{ textContent: 'Performance' }],
    } as unknown as Element)).toBe('Réinitialiser Performance');
  });

  it('conserve le nom accessible du canvas au remplacement', () => {
    const nextAttrs: Record<string, string> = {};
    copyCanvasIdentity(
      {
        getAttribute(name: string) {
          if (name === 'aria-label') return 'Bassin aquatique interactif';
          if (name === 'tabindex') return '0';
          if (name === 'aria-describedby') return 'sceneSummary';
          return null;
        },
      },
      { setAttribute(name: string, value: string) { nextAttrs[name] = value; } },
    );
    expect(nextAttrs['aria-label']).toBe('Bassin aquatique interactif');
    expect(nextAttrs.tabindex).toBe('0');
    expect(nextAttrs['aria-describedby']).toBe('sceneSummary');
    const unnamed: Record<string, string> = {};
    copyCanvasIdentity(null, { setAttribute(name: string, value: string) { unnamed[name] = value; } });
    expect(unnamed['aria-label']).toBe('Bassin aquatique interactif');
    expect(unnamed['aria-describedby']).toBe('sceneSummary');
  });

  it('bascule 2D/3D : no-op sans document (Node)', () => {
    if (typeof document === 'undefined'){
      expect(() => setPanelMode('3d')).not.toThrow();
      expect(() => setPanelMode('pbf')).not.toThrow();
      expect(() => setPanelMode('flex')).not.toThrow();
      expect(() => setPanelMode('2d')).not.toThrow();
      expect(() => setModeBarBusy(true)).not.toThrow();
    }
  });

  it('Simple est le niveau par défaut, expert est explicite', () => {
    expect(parseUiDepth(null)).toBe('simple');
    expect(parseUiDepth('expert')).toBe('expert');
    expect(parseUiDepth('nope')).toBe('simple');
    expect(UI_DEPTH_KEY).toBe('water2d.uiDepth');
    expect(() => applyUiDepth('simple')).not.toThrow();
    expect(() => setInspectorSelection(false)).not.toThrow();
    expect(() => syncChromeOffset()).not.toThrow();
  });

  it('round-trip le niveau d’interface dans localStorage', () => {
    const store: Record<string, string> = {};
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => (k in store ? store[k] : null),
        setItem: (k: string, v: string) => { store[k] = String(v); },
      }
    });
    try {
      expect(loadUiDepth()).toBe('simple');
      saveUiDepth('expert');
      expect(loadUiDepth()).toBe('expert');
      saveUiDepth('simple');
      expect(loadUiDepth()).toBe('simple');
    } finally {
      if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it('vues 2D et SSFR 3D ne partagent pas les mêmes identifiants', () => {
    const two = new Set(VIEW_OPTIONS_2D.map(o => o.value));
    const three = new Set(SSFR_VIEW_OPTIONS.map(o => o.value));
    expect(two.has('liq')).toBe(true);
    expect(three.has('final')).toBe(true);
    expect(three.has('normals')).toBe(true);
    expect([...two].some(v => three.has(v))).toBe(false);
  });
});

describe('hiérarchie Simple G2', () => {
  it('classe les outils de pose sans toucher Agiter', () => {
    expect(isPlaceTool('ball')).toBe(true);
    expect(isPlaceTool('duck')).toBe(true);
    expect(isPlaceTool('interact')).toBe(false);
    expect(isPlaceTool('select')).toBe(false);
    expect(toolChromeLabel('ball')).toBe('Balle');
    expect(toolChromeLabel('interact')).toBe('Agiter');
  });
});

describe('barre compacte G16', () => {
  it('place les actions principales dans la barre et Scène en secondaire', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('<link rel="stylesheet" href="src/styles/tokens.css">');
    expect(html).toContain('<link rel="stylesheet" href="src/styles/workspace.css">');
    const primary = html.slice(html.indexOf('id="modebarPrimary"'), html.indexOf('id="modebarSecondary"'));
    const secondary = html.slice(html.indexOf('id="modebarSecondary"'), html.indexOf('id="sceneFile"'));
    expect(primary).toContain('data-tool="interact"');
    expect(primary).toContain('id="addBtn"');
    expect(primary).toContain('id="o_pause"');
    expect(primary).toContain('id="o_slow"');
    expect(primary).toContain('id="o_step"');
    expect(primary).toContain('id="camRecenter"');
    expect(html).toContain('id="insp_float"');
    expect(primary).toContain('id="modebarMore"');
    expect(primary).toContain('aria-controls="modebarSecondary o_slow camRecenter fluidBar waterBallStudio"');
    expect(primary).not.toContain('id="o_library"');
    expect(primary).not.toContain('id="bootHome"');
    expect(secondary).toContain('id="bootHome"');
    expect(secondary).toContain('id="o_library"');
    expect(secondary).toContain('id="o_resetWater"');
    expect(secondary).toContain('id="mode2d"');
    expect(tokens).toContain('--ui-hit:44px');
    expect(workspace).toContain('#sceneFileStatus:empty');
    expect(workspace).toContain('#modebar:not(.more-open) #modebarSecondary{display:none}');
    expect(workspace).toContain('#insp:not([hidden]):not(.closed) ~ #hud');
    expect(workspace).toContain('#insp:not([hidden]):not(.closed) ~ #swimPad');
    expect(workspace).toContain('body.sheet-insp #swimPad');
    expect(workspace).toContain('left:calc(12px + var(--ui-hit) + var(--ui-hud-gap))');
  });

  it('ne jette pas sans document', () => {
    expect(() => setModebarMoreOpen(true)).not.toThrow();
    expect(() => setModebarMoreOpen(false)).not.toThrow();
    expect(typeof isCompactModebarNow()).toBe('boolean');
  });
});

describe('dialogues et menu G17', () => {
  it('déclare Aide et Bibliothèque comme dialogues natifs', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<dialog id="helpDialog"/);
    expect(html).toMatch(/<dialog id="libraryDialog"/);
    expect(html).toContain('id="helpTitle" tabindex="-1"');
    expect(workspace).toContain('#addMenu');
    expect(html).toContain('role="menu"');
  });

  it('propose les conseils facultatifs dans le dialogue Aide', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const help = html.match(/<dialog id="helpDialog"[\s\S]*?<\/dialog>/)?.[0];
    expect(help).toMatch(/<input type="checkbox" id="contextHints">/);
    expect(help).toContain('2 ouvre la coupe, 3 le bassin et 4 l’eau et les objets.');
    expect(workspace).toContain('body:not(.context-hints) [data-context-hint]{display:none}');
    expect(html).toMatch(/id="insp_hint" data-context-hint hidden/);
    expect(html).toMatch(/id="guidedCoach" hidden/);
    expect(html).toMatch(/id="actionStatus" class="sr-only" role="status"/);
    expect(html).toMatch(/id="qualityEffective" class="hint" hidden/);
  });

  it('cycle les items du menu Ajouter', () => {
    expect(cycleMenuIndex(0, 1, 4)).toBe(1);
    expect(cycleMenuIndex(3, 1, 4)).toBe(0);
    expect(cycleMenuIndex(0, -1, 4)).toBe(3);
    expect(cycleMenuIndex(0, 1, 0)).toBe(0);
  });

  it('Tab et Échap rendent le focus au bouton Ajouter', () => {
    expect(addMenuReturnsFocusOnKey('Tab')).toBe(true);
    expect(addMenuReturnsFocusOnKey('Escape')).toBe(true);
    expect(addMenuReturnsFocusOnKey('Enter')).toBe(false);
    expect(addMenuReturnsFocusOnKey('ArrowDown')).toBe(false);
  });

  it('le menu Ajouter garde des libellés visibles, sans grille 44 px', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(workspace).toContain('#addMenu:not([hidden]){display:flex;flex-direction:column}');
    expect(workspace).toContain('#addMenu button.tool{width:100%');
    expect(workspace).not.toContain('#addMenu{min-width:168px;grid-template-columns:repeat(3,44px)');
    expect(html).toContain('id="fluidWater"');
    expect(html).toContain('id="fluidParticles"');
    expect(html).toContain('id="fluidSplash"');
    const fluid = html.slice(html.indexOf('id="fluidBar"'), html.indexOf('id="modebarSecondary"'));
    expect(fluid).toContain('id="fluidWater"');
    expect(fluid.indexOf('id="fluidWater"')).toBeLessThan(fluid.indexOf('id="fluidParticles"'));
    expect(fluid.indexOf('id="fluidParticles"')).toBeLessThan(fluid.indexOf('id="fluidSplash"'));
  });
});

describe('commandes du rejeu de la planche', () => {
  it('ouvre une scène dédiée depuis l’accueil et expose les trois inclinaisons', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const home = html.match(/<a id="bootBoardReplay"[^>]+>/)?.[0];
    expect(home).toContain('boardReplay=25');
    expect(html).toMatch(/id="boardReplayControls"[^>]* hidden/);
    for (const angle of [-25, 0, 25]) {
      expect(html).toContain(`data-board-angle="${angle}" href="?mode=3d&amp;boardReplay=${angle}"`);
    }
    expect(html).toMatch(/id="boardReplayAgain"[^>]+>Rejouer<\/a>/);
  });
});

describe('parcours U1', () => {
  it('sépare image, son et laboratoire sans renommer les IDs persistés', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const qualityStart = html.indexOf('class="quality-controls"');
    const sonStart = html.indexOf('data-reset-group="Son"');
    const volStart = html.indexOf('id="o_audioVol"');
    expect(qualityStart).toBeGreaterThan(0);
    expect(sonStart).toBeGreaterThan(qualityStart);
    expect(volStart).toBeGreaterThan(sonStart);
    expect(html.slice(qualityStart, sonStart)).not.toContain('id="o_audioVol"');
    expect(html).toContain('id="panelTitle">Réglages');
    expect(html).not.toMatch(/id="panelTitle">Options graphiques/);
    expect(html).toContain('id="o_preset"');
    expect(html).toContain('id="o_tapOn"');
    expect(html).toContain('id="o_ambiance3"');
    expect(html).toContain('id="scene2dCalm"');
    expect(html).toContain('id="sceneIo"');
    expect(html).toContain('id="insp_empty"');
    expect(html).toContain('id="uiSimple"');
    expect(html).toMatch(/id="uiExpert"[^>]*>Laboratoire/);
    expect(tokens).toContain('--ui-hit:44px');
    expect(workspace).toContain('.piston-options');
  });
});

describe('feuille unique G5', () => {
  it('partage une feuille sous 1200 px et ancre en bas sous 720 px', () => {
    expect(shouldShareOneSheet(360, 800)).toBe(true);
    expect(shouldShareOneSheet(768, 1024)).toBe(true);
    expect(shouldShareOneSheet(1280, 720)).toBe(false);
    expect(shouldShareOneSheet(1440, 900)).toBe(false);
    expect(shouldShareOneSheet(1280, 500)).toBe(true);
    expect(shouldDockSheetBottom(360, 800)).toBe(true);
    expect(shouldDockSheetBottom(390, 844)).toBe(true);
    expect(shouldDockSheetBottom(768, 1024)).toBe(false);
    expect(shouldDockSheetBottom(640, 360)).toBe(true);
    expect(shouldDockSheetBottom(1280, 720)).toBe(false);
  });
});
