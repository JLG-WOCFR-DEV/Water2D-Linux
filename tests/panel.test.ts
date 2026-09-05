import { describe, expect, it } from 'vitest';
import {
  applyUiDepth, loadUiDepth, parseUiDepth, resetControls, resetPanelControls,
  saveUiDepth, setInspectorSelection, setModeBarBusy, setPanelMode, syncChromeOffset,
  UI_DEPTH_KEY, VIEW_OPTIONS_2D,
} from '../src/panel';
import { SSFR_VIEW_OPTIONS } from '../src/ssfr';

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

  it('bascule 2D/3D : no-op sans document (Node)', () => {
    if (typeof document === 'undefined'){
      expect(() => setPanelMode('3d')).not.toThrow();
      expect(() => setPanelMode('pbf')).not.toThrow();
      expect(() => setPanelMode('flex')).not.toThrow();
      expect(() => setPanelMode('2d')).not.toThrow();
      expect(() => setModeBarBusy(true)).not.toThrow();
    }
  });

  it('Simple est le niveau par défaut, Expert est explicite', () => {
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
