import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BALL_DISPLACEMENT_RATIO_3D,
  DEFAULT_DUCK_DISPLACEMENT_RATIO_3D,
} from '../src/buoyancy';
import {
  applyBodyInspectorField,
  commitRatioEdit,
  commitSizeEdit,
  configureRatioControl,
  formatRatioLabel,
  modifyPayloadChanged,
  parseFiniteNumber,
  beginInspectorField,
  clearInspectorField,
  commitInspectorField,
  startInspectorModify,
  ratioEditModeOf,
  ratioEditRange,
  ratioRepresentable,
  syncRatioControl,
  type RatioRangeElement,
} from '../src/inspectorRatio';

/** Assainissement type=range : clamp min/max puis cran, comme le navigateur. */
function sanitizeRange(el: { min: string; max: string; step: string; value: string }): void {
  const min = Number(el.min);
  const max = Number(el.max);
  const step = Number(el.step);
  let value = Number(el.value);
  if (!Number.isFinite(value)) value = min;
  value = Math.min(max, Math.max(min, value));
  const n = Math.round((value - min) / step);
  const maxSteps = Math.max(0, Math.floor((max - min) / step + 1e-9));
  el.value = (min + Math.min(maxSteps, Math.max(0, n)) * step).toFixed(2);
}

function mockRange(init?: { min?: string; max?: string; step?: string; value?: string }): RatioRangeElement & {
  attrs: Record<string, string>;
  classes: Set<string>;
} {
  const state = {
    min: init?.min ?? '0.35',
    max: init?.max ?? '1.15',
    step: init?.step ?? '0.01',
    value: init?.value ?? '0.68',
    attrs: {} as Record<string, string>,
    classes: new Set<string>(),
  };
  sanitizeRange(state);
  const el: RatioRangeElement & { attrs: Record<string, string>; classes: Set<string> } = {
    attrs: state.attrs,
    classes: state.classes,
    get min() { return state.min; },
    set min(v: string) { state.min = v; sanitizeRange(state); },
    get max() { return state.max; },
    set max(v: string) { state.max = v; sanitizeRange(state); },
    get step() { return state.step; },
    set step(v: string) { state.step = v; sanitizeRange(state); },
    get value() { return state.value; },
    set value(v: string) { state.value = v; sanitizeRange(state); },
    classList: {
      add(name: string) { state.classes.add(name); },
      remove(name: string) { state.classes.delete(name); },
    },
    setAttribute(name: string, value: string) { state.attrs[name] = value; },
    removeAttribute(name: string) { delete state.attrs[name]; },
  };
  return el;
}

describe('repro A17-1a : 0,34 modèle vs 0,35 range', () => {
  it('le HTML 2D clippe le canard 3D à 0,35', () => {
    expect(DEFAULT_DUCK_DISPLACEMENT_RATIO_3D).toBe(0.34);
    const el = mockRange({ min: '0.35', max: '1.15', step: '0.01', value: '0.68' });
    el.value = String(DEFAULT_DUCK_DISPLACEMENT_RATIO_3D);
    expect(el.value).toBe('0.35');
    expect(Number(el.value)).toBe(0.35);
  });

  it('l’ancien apply qui relit densité et taille mute le ratio', () => {
    const body = { ratio: DEFAULT_DUCK_DISPLACEMENT_RATIO_3D, r: 30 };
    const el = mockRange({ min: '0.35', max: '1.15', step: '0.01' });
    el.value = String(body.ratio);
    body.ratio = Math.min(1.15, Math.max(0.35, parseFloat(el.value) || body.ratio));
    body.r = Math.min(56, Math.max(10, 35));
    expect(body.r).toBe(35);
    expect(body.ratio).toBe(0.35);
  });
});

describe('plage d’édition par mode', () => {
  it('3D commence à 0,10, 2D reste à 0,35, flex suit la 3D', () => {
    expect(ratioEditModeOf('2d')).toBe('2d');
    expect(ratioEditModeOf('3d')).toBe('3d');
    expect(ratioEditModeOf('flex')).toBe('3d');
    expect(ratioEditModeOf('pbf')).toBe('3d');
    expect(ratioEditRange('3d')).toEqual({ min: 0.10, max: 1.15, step: 0.01 });
    expect(ratioEditRange('2d')).toEqual({ min: 0.35, max: 1.15, step: 0.01 });
  });

  it('le HTML reste au défaut 2D ; la 3D ne s’obtient pas par un min global', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/id="insp_ratio"[^>]*min="0\.35"/);
    expect(html).not.toMatch(/id="insp_ratio"[^>]*min="0\.34"/);
  });

  it('configure le contrôle puis rétablit la plage 2D', () => {
    const el = mockRange();
    configureRatioControl(el, '3d');
    expect(el.min).toBe('0.1');
    expect(el.max).toBe('1.15');
    expect(el.step).toBe('0.01');
    configureRatioControl(el, '2d');
    expect(el.min).toBe('0.35');
  });
});

describe('modèle → UI sans écrire la scène', () => {
  it('canard 3D : texte et range concordent à 0,34', () => {
    const el = mockRange();
    const label = { textContent: '' };
    const body = { ratio: DEFAULT_DUCK_DISPLACEMENT_RATIO_3D, r: 30 };
    const preserved = syncRatioControl(el, label, body.ratio, '3d');
    expect(preserved).toBe(false);
    expect(label.textContent).toBe('0.34');
    expect(el.min).toBe('0.1');
    expect(el.value).toBe('0.34');
    expect(Number(el.value)).toBe(0.34);
    expect(body.ratio).toBe(0.34);
    expect(el.classes.has('ratio-preserved')).toBe(false);
  });

  it('ballon 3D 0,10 et canard 2D 0,68 restent propres au mode', () => {
    const el = mockRange();
    const label = { textContent: '' };
    syncRatioControl(el, label, DEFAULT_BALL_DISPLACEMENT_RATIO_3D, '3d');
    expect(label.textContent).toBe('0.10');
    expect(Number(el.value)).toBe(0.10);
    syncRatioControl(el, label, 0.68, '2d');
    expect(el.min).toBe('0.35');
    expect(label.textContent).toBe('0.68');
    expect(el.value).toBe('0.68');
    syncRatioControl(el, label, 0.82, '2d');
    expect(el.value).toBe('0.82');
  });

  it('0,3437 reste affiché comme conservé, le pouce n’est pas la valeur', () => {
    const el = mockRange();
    const label = { textContent: '' };
    const hint = { textContent: '' };
    const body = { ratio: 0.3437, r: 30 };
    const preserved = syncRatioControl(el, label, body.ratio, '3d', hint);
    expect(preserved).toBe(true);
    expect(label.textContent).toBe('0.3437');
    expect(formatRatioLabel(0.3437)).toBe('0.3437');
    expect(el.classes.has('ratio-preserved')).toBe(true);
    expect(el.attrs['aria-invalid']).toBe('true');
    expect(el.attrs['aria-valuetext']).toMatch(/0\.3437/);
    expect(el.value).toBe('0.34');
    expect(hint.textContent).toMatch(/conservée/i);
    expect(body.ratio).toBe(0.3437);
    expect(ratioRepresentable(0.3437, '3d')).toBe(false);
  });
});

describe('édition d’un seul champ', () => {
  it('taille 30 → 35 ne touche pas 0,34 ni 0,3437', () => {
    const duck = { ratio: 0.34, r: 30 };
    expect(applyBodyInspectorField(duck, 'size', '35', '3d')).toEqual({ wrote: 'size' });
    expect(duck).toEqual({ ratio: 0.34, r: 35 });
    const odd = { ratio: 0.3437, r: 30 };
    applyBodyInspectorField(odd, 'size', '35', '3d');
    expect(odd.ratio).toBe(0.3437);
    expect(odd.r).toBe(35);
  });

  it('densité volontaire n’écrit que le ratio', () => {
    const body = { ratio: 0.34, r: 30 };
    expect(applyBodyInspectorField(body, 'ratio', '0.50', '3d')).toEqual({ wrote: 'ratio' });
    expect(body).toEqual({ ratio: 0.5, r: 30 });
  });

  it('entrée invalide : pas de NaN, pas d’autre champ, pas d’écriture', () => {
    const body = { ratio: 0.34, r: 30 };
    expect(parseFiniteNumber('')).toBeNull();
    expect(parseFiniteNumber('abc')).toBeNull();
    expect(parseFiniteNumber('0')).toBe(0);
    expect(applyBodyInspectorField(body, 'ratio', '', '3d')).toEqual({ wrote: null });
    expect(applyBodyInspectorField(body, 'ratio', 'nope', '3d')).toEqual({ wrote: null });
    expect(applyBodyInspectorField(body, 'size', 'NaN', '3d')).toEqual({ wrote: null });
    expect(body.ratio).toBe(0.34);
    expect(body.r).toBe(30);
    expect(Number.isFinite(body.ratio)).toBe(true);
    expect(commitRatioEdit('0.02', 0.34, '3d')).toBeNull();
    expect(commitRatioEdit('9', 0.34, '2d')).toBeNull();
    expect(commitSizeEdit('not-a-number', 30)).toBeNull();
  });

  it('une taille lue depuis un range clippé ne doit plus passer par commitRatio', () => {
    const body = { ratio: 0.34, r: 30 };
    const el = mockRange({ min: '0.35' });
    el.value = String(body.ratio);
    expect(Number(el.value)).toBe(0.35);
    applyBodyInspectorField(body, 'size', '35', '3d');
    expect(body.ratio).toBe(0.34);
    expect(body.r).toBe(35);
  });
});

describe('historique', () => {
  it('ne signale un modify que si from et to diffèrent', () => {
    expect(modifyPayloadChanged({ ratio: 0.34, radius: 30 }, { ratio: 0.34, radius: 30 })).toBe(false);
    expect(modifyPayloadChanged({ ratio: 0.34, radius: 30 }, { ratio: 0.34, radius: 35 })).toBe(true);
    expect(modifyPayloadChanged({ ratio: 0.34, radius: 30 }, { ratio: 0.5, radius: 30 })).toBe(true);
  });

  it('taille puis densité redémarrent le geste, sans réutiliser le from de taille', () => {
    const size = startInspectorModify(null, 'body-1', 'size', { ratio: 0.34, radius: 30 });
    expect(size.restart).toBe(true);
    const same = startInspectorModify(size.gesture, 'body-1', 'size', { ratio: 0.34, radius: 32 });
    expect(same.restart).toBe(false);
    expect(same.gesture.from).toEqual({ ratio: 0.34, radius: 30 });
    const ratio = startInspectorModify(same.gesture, 'body-1', 'ratio', { ratio: 0.34, radius: 35 });
    expect(ratio.restart).toBe(true);
    expect(ratio.gesture.from).toEqual({ ratio: 0.34, radius: 35 });
  });

  it('pousse puis coalesce ; un nouveau champ termine d’abord le geste précédent', () => {
    const order: string[] = [];
    type Snap = { ratio: number; r: number };
    const history = {
      endCoalesce: () => { order.push('end'); },
      beginCoalesce: (key: string) => { order.push(`begin:${key}`); },
      pushModify: (id: string, from: Snap, to: Snap) => {
        order.push(`push:${id}:${from.r}/${from.ratio}->${to.r}/${to.ratio}`);
      },
    };
    const size = beginInspectorField(null, 'body-1', 'size', { ratio: 0.34, r: 30 }, history);
    commitInspectorField(size.gesture, { ratio: 0.34, r: 35 }, size.restart, history);
    const ratio = beginInspectorField(size.gesture, 'body-1', 'ratio', { ratio: 0.34, r: 35 }, history);
    commitInspectorField(ratio.gesture, { ratio: 0.5, r: 35 }, ratio.restart, history);
    expect(order).toEqual([
      'end',
      'push:body-1:30/0.34->35/0.34',
      'begin:modify:body-1',
      'end',
      'push:body-1:35/0.34->35/0.5',
      'begin:modify:body-1',
    ]);
    expect(clearInspectorField(history)).toBeNull();
    expect(order.at(-1)).toBe('end');
  });

  it('sans changement de payload, pas de push ni de nouveau coalesce', () => {
    const order: string[] = [];
    const history = {
      endCoalesce: () => { order.push('end'); },
      beginCoalesce: (key: string) => { order.push(`begin:${key}`); },
      pushModify: () => { order.push('push'); },
    };
    const size = beginInspectorField(null, 'body-1', 'size', { r: 30 }, history);
    commitInspectorField(size.gesture, { r: 30 }, size.restart, history);
    expect(order).toEqual(['end']);
  });
});
