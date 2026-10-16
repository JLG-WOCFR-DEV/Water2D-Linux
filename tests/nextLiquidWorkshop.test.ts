import { describe, expect, it } from 'vitest';
import { cycleSelection, GRAVITY_PRESETS, nextRate, pendingSelectionActive, pointerToolFor, selectionView, shortcutFor, toPointerEvent, visibleTools, workshopHint } from '../src/next/ui/LiquidWorkshop';

describe('liquid workshop pure model', () => {
  it('has authored help for every tool, including the differently named wave and speed hints', () => {
    for (const tool of visibleTools(['bodies', 'waves', 'gravity-vector'], ['stir', 'grab', 'ball', 'waves', 'gravity'])) {
      expect(workshopHint(tool).fr).toBeTruthy();
      expect(workshopHint(tool).en).toBeTruthy();
    }
    expect(workshopHint('rate').fr).toBe('Ralentissez le temps de l’expérience.');
    expect(workshopHint('waves').en).toBe('Send a wave from the left edge.');
  });

  it('shows pending only for the requested new body, until it arrives or one UI second expires', () => {
    const pending = { id: 'new', expiresAt: 1100 };
    expect(selectionView('new', [], pendingSelectionActive(pending, 'new', 100))).toBe('pending');
    expect(selectionView('new', [], pendingSelectionActive(pending, 'new', 1099))).toBe('pending');
    expect(selectionView('new', [], pendingSelectionActive(pending, 'new', 1100))).toBe('empty');
    expect(selectionView('new', [{ id: 'new' }], true)).toBe('body');
    expect(selectionView('other', [], pendingSelectionActive(pending, 'other', 500))).toBe('empty');
    expect(selectionView(null, [], true)).toBe('empty');
    expect(selectionView('new', [], pendingSelectionActive(null, 'new', 100))).toBe('empty');
  });

  it('cycles bodies in status order, wrapping in both directions and handling missing ids', () => {
    const ids = ['first', 'middle', 'last'];
    expect(cycleSelection(ids, 'first', 1)).toBe('middle');
    expect(cycleSelection(ids, 'middle', -1)).toBe('first');
    expect(cycleSelection(ids, 'last', 1)).toBe('first');
    expect(cycleSelection(ids, 'first', -1)).toBe('last');
    expect(cycleSelection(ids, 'unknown', 1)).toBe('first');
    expect(cycleSelection(ids, null, -1)).toBe('last');
    expect(cycleSelection(['only'], 'only', 1)).toBe('only');
    expect(cycleSelection([], 'unknown', 1)).toBeNull();
  });

  it('maps object shortcuts without consuming editing, browser modifiers or unknown keys', () => {
    const cases = [['b', 'add-ball'], ['B', 'add-ball'], ['[', 'previous-body'], [']', 'next-body'],
      ['o', 'inspect-body'], ['O', 'inspect-body'], ['Delete', 'remove-body'], ['Backspace', 'remove-body'], ['Escape', 'deselect']] as const;
    for (const [key, action] of cases) {
      expect(shortcutFor(key, false)).toBe(action);
      expect(shortcutFor(key, true)).toBeNull();
      expect(shortcutFor(key, false, true)).toBeNull();
    }
    expect(shortcutFor('ArrowRight', false)).toBeNull();
    expect(shortcutFor('[', false, { altKey: true })).toBe('previous-body');
    expect(shortcutFor(']', false, { ctrlKey: true, altKey: true, altGraph: true })).toBe('next-body');
    expect(shortcutFor('[', false, { ctrlKey: true, altKey: true })).toBeNull();
    expect(shortcutFor('[', false, { metaKey: true, altKey: true })).toBeNull();
    expect(shortcutFor('[', true, { altKey: true })).toBeNull();
  });

  it('exposes the four specified gravity presets', () => {
    expect(GRAVITY_PRESETS.map(({ id, gravity }) => [id, gravity])).toEqual([
      ['earth', [0, -9.81, 0]], ['moon', [0, -1.62, 0]], ['weightless', [0, 0, 0]], ['inverted', [0, 9.81, 0]],
    ]);
  });

  it('cycles all playback rates and returns to full speed', () => {
    expect([nextRate(1), nextRate(0.5), nextRate(0.25), nextRate(0.1)]).toEqual([0.5, 0.25, 0.1, 1]);
  });

  it('shows only authored, supported actions while keeping view and time controls', () => {
    expect(visibleTools(['bodies', 'waves', 'gravity-vector'], ['stir', 'grab', 'ball', 'waves', 'gravity']))
      .toEqual(['stir', 'grab', 'orbit', 'ball', 'waves', 'gravity', 'pause', 'rate']);
    expect(visibleTools(['waves', 'gravity-vector'], ['stir', 'grab', 'ball', 'waves'])).toEqual(['stir', 'orbit', 'waves', 'pause', 'rate']);
    expect(visibleTools(['waves'], ['gravity'])).toEqual(['orbit', 'pause', 'rate']);
    expect(visibleTools(['gravity-vector'], ['gravity', 'grab'])).toEqual(['orbit', 'gravity', 'pause', 'rate']);
  });

  it('maps right click and pointer tools while refusing an empty grab', () => {
    expect(pointerToolFor(2, 'grab', false)).toBe('orbit');
    expect(pointerToolFor(0, 'grab', true)).toBe('grab');
    expect(pointerToolFor(0, 'grab', false)).toBeNull();
    expect(pointerToolFor(0, 'stir', false)).toBe('stir');
  });

  it('converts pointer coordinates, tilt and event time without making a simulation step', () => {
    expect(toPointerEvent({ clientX: 125, clientY: 80, pointerId: 7, pointerType: 'pen', pressure: 0.75,
      tiltX: 45, tiltY: -30, buttons: 1, timeStamp: 2500 }, { left: 25, top: 20 }, 'move')).toEqual({
      device: 'pen', pointerId: 7, phase: 'move', canvasCssPixels: [100, 60], worldMetres: null, pressure: 0.75,
      tiltRadians: [Math.PI / 4, -Math.PI / 6], buttons: 1, timestampSeconds: 2.5,
    });
  });

  it('leaves time shortcuts to TimeBar and maps waves without consuming focused fields', () => {
    for (const key of [' ', 'Spacebar', '.', ',', '-', '+', '=']) expect(shortcutFor(key, false)).toBeNull();
    expect(shortcutFor('W', false)).toBe('wave');
    expect(shortcutFor('w', true)).toBeNull();
    expect(shortcutFor('x', false)).toBeNull();
  });
});
