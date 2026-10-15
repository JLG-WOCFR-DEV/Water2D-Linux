import { describe, expect, it } from 'vitest';
import { GRAVITY_PRESETS, nextRate, pointerToolFor, shortcutFor, toPointerEvent, visibleTools } from '../src/next/ui/LiquidWorkshop';

describe('liquid workshop pure model', () => {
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

  it('maps pause, step and wave shortcuts but ignores focused fields', () => {
    expect(shortcutFor(' ', false)).toBe('toggle-pause');
    expect(shortcutFor('.', false)).toBe('step');
    expect(shortcutFor('W', false)).toBe('wave');
    expect(shortcutFor('w', true)).toBeNull();
    expect(shortcutFor('x', false)).toBeNull();
  });
});
