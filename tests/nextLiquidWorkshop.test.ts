import { describe, expect, it } from 'vitest';
import {
  cycleSelection,
  dropPoint,
  GRAVITY_PRESETS,
  nextRate,
  pendingSelectionActive,
  sceneNozzle,
  selectionView,
  shortcutFor,
  toPointerEvent,
  visibleTools,
  workshopHint,
} from '../src/next/ui/LiquidWorkshop';
import { fountainScene, dropScene } from '../src/next/content/scenes/timeScenes';
import { productBaseScene } from '../src/next/liquid/productTank';
import { gestureFor, pinchStep } from '../src/next/ui/workshopGestures';
import { srgbToLinear, TRAY_OBJECTS, trayKind } from '../src/next/ui/objectTray';

describe('liquid workshop pure model', () => {
  it('has authored help for every tool, including the differently named wave and speed hints', () => {
    for (const tool of visibleTools(
      ['bodies', 'waves', 'gravity-vector'],
      ['stir', 'grab', 'ball', 'waves', 'gravity'],
    )) {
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
    const cases = [
      ['b', 'add-ball'],
      ['B', 'add-ball'],
      ['[', 'previous-body'],
      [']', 'next-body'],
      ['o', 'inspect-body'],
      ['O', 'inspect-body'],
      ['l', 'release-body'],
      ['L', 'release-body'],
      ['h', 'toggle-interface'],
      ['H', 'toggle-interface'],
      ['Delete', 'remove-body'],
      ['Backspace', 'remove-body'],
      ['Escape', 'deselect'],
    ] as const;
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
      ['earth', [0, -9.81, 0]],
      ['moon', [0, -1.62, 0]],
      ['weightless', [0, 0, 0]],
      ['inverted', [0, 9.81, 0]],
    ]);
  });

  it('cycles all playback rates and returns to full speed', () => {
    expect([nextRate(1), nextRate(0.5), nextRate(0.25), nextRate(0.1)]).toEqual([0.5, 0.25, 0.1, 1]);
  });

  it('shows only authored, supported actions while keeping view and time controls', () => {
    expect(
      visibleTools(['bodies', 'waves', 'gravity-vector'], ['stir', 'grab', 'ball', 'waves', 'gravity']),
    ).toEqual(['stir', 'grab', 'orbit', 'ball', 'waves', 'gravity', 'pause', 'rate']);
    expect(visibleTools(['waves', 'gravity-vector'], ['stir', 'grab', 'ball', 'waves'])).toEqual([
      'stir',
      'orbit',
      'waves',
      'pause',
      'rate',
    ]);
    // The light is in every experience where the runtime draws a sun, whether or not the experience is about it.
    expect(visibleTools(['waves', 'caustics'], ['stir', 'waves'])).toEqual([
      'stir',
      'orbit',
      'waves',
      'light',
      'pause',
      'rate',
    ]);
    expect(visibleTools(['waves'], ['gravity'])).toEqual(['orbit', 'pause', 'rate']);
    expect(visibleTools(['gravity-vector'], ['gravity', 'grab'])).toEqual([
      'orbit',
      'gravity',
      'pause',
      'rate',
    ]);
  });

  it('chooses the gesture from where the pointer starts, with no tool to pick', () => {
    const at = (overrides: Partial<Parameters<typeof gestureFor>[0]>) =>
      gestureFor({ button: 0, shiftKey: false, overBody: false, overTank: false, ...overrides });
    expect(at({ overBody: true, overTank: true })).toBe('grab');
    expect(at({ overTank: true })).toBe('stir');
    expect(at({})).toBe('orbit');
    expect(at({ button: 2, overBody: true, overTank: true })).toBe('orbit');
    expect(at({ shiftKey: true, overTank: true })).toBe('orbit');
  });

  it('turns two fingers into a bounded zoom and a midpoint pan', () => {
    const spread = pinchStep(
      [
        [100, 100],
        [200, 100],
      ],
      [
        [50, 100],
        [250, 100],
      ],
    );
    expect(spread.zoom).toBeCloseTo(0.67, 6);
    expect(spread.pan).toEqual([0, 0]);
    expect(
      pinchStep(
        [
          [100, 100],
          [200, 100],
        ],
        [
          [125, 100],
          [175, 100],
        ],
      ).zoom,
    ).toBeCloseTo(1.5, 6);
    expect(
      pinchStep(
        [
          [0, 0],
          [100, 0],
        ],
        [
          [10, 20],
          [110, 20],
        ],
      ),
    ).toEqual({ zoom: 1, pan: [10, 20] });
    expect(
      pinchStep(
        [
          [0, 0],
          [1, 0],
        ],
        [
          [0, 0],
          [200, 0],
        ],
      ).zoom,
    ).toBe(1);
  });

  it('offers a ball, a duck, an oak cube, a pebble and a granite ball with sourced densities and sphere-proxy sizes', () => {
    expect(TRAY_OBJECTS.map((object) => object.id)).toEqual([
      'ball',
      'duck',
      'cube',
      'pebble',
      'stone',
      'steel-cylinder',
      'aluminium-cube',
      'boulder',
      'ice-cube',
      'glass-ball',
      'glass-prism',
      'buoy',
      'paddlewheel',
    ]);
    expect(TRAY_OBJECTS.map((object) => object.materialId)).toEqual([
      'pin',
      'canard',
      'chene',
      'granite',
      'granite',
      'acier',
      'aluminium',
      'granite',
      'glace',
      'verre',
      'verre',
      'bouee',
      'chene',
    ]);
    expect(TRAY_OBJECTS.map(trayKind)).toEqual([
      'ball',
      'duck',
      'cube',
      'pebble',
      'ball',
      'cylinder',
      'cube',
      'pebble',
      'cube',
      'ball',
      'prism',
      'buoy',
      'wheel',
    ]);
    expect(TRAY_OBJECTS[4].densityKgPerM3).toBe(2700);
    expect(TRAY_OBJECTS[4].sizeMetres).toBe(0.03); // Eurêka's sphere
    const byId = Object.fromEntries(TRAY_OBJECTS.map((object) => [object.id, object]));
    expect(byId.ball.densityKgPerM3).toBe(510);
    expect(byId.cube.densityKgPerM3).toBe(720);
    expect(byId.pebble.densityKgPerM3).toBe(2700);
    expect(byId.duck.densityKgPerM3).toBeCloseTo(350, 0);
    expect(byId.duck.sizeMetres).toBe(0.04);
    for (const object of TRAY_OBJECTS) {
      expect(object.label.fr.length).toBeGreaterThan(0);
      expect(object.label.en.length).toBeGreaterThan(0);
      expect(object.colourLinear.every((value) => value >= 0 && value <= 1)).toBe(true);
    }
    expect(srgbToLinear('#ffffff')).toEqual([1, 1, 1]);
    expect(srgbToLinear('#000000')).toEqual([0, 0, 0]);
    expect(srgbToLinear('#808080')[0]).toBeCloseTo(0.2159, 4);
    expect(() => srgbToLinear('red')).toThrow();
  });

  it('converts pointer coordinates, tilt and event time without making a simulation step', () => {
    expect(
      toPointerEvent(
        {
          clientX: 125,
          clientY: 80,
          pointerId: 7,
          pointerType: 'pen',
          pressure: 0.75,
          tiltX: 45,
          tiltY: -30,
          buttons: 1,
          timeStamp: 2500,
        },
        { left: 25, top: 20 },
        'move',
      ),
    ).toEqual({
      device: 'pen',
      pointerId: 7,
      phase: 'move',
      canvasCssPixels: [100, 60],
      worldMetres: null,
      pressure: 0.75,
      tiltRadians: [Math.PI / 4, -Math.PI / 6],
      buttons: 1,
      timestampSeconds: 2.5,
    });
  });

  it('leaves time shortcuts to TimeBar and maps waves without consuming focused fields', () => {
    for (const key of [' ', 'Spacebar', '.', ',', '-', '+', '=']) expect(shortcutFor(key, false)).toBeNull();
    expect(shortcutFor('W', false)).toBe('wave');
    expect(shortcutFor('w', true)).toBeNull();
    expect(shortcutFor('x', false)).toBeNull();
  });
});

it('drops successive objects at distinct points inside the tank, under its rim', () => {
  const tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] };
  const points = Array.from({ length: 8 }, (_, index) => dropPoint(tank, 0.03, index));
  expect(new Set(points.map((point) => point.join())).size).toBe(8);
  for (const [x, y, z] of points) {
    expect(x).toBeGreaterThan(-0.3);
    expect(x).toBeLessThan(0.3);
    expect(z).toBeGreaterThan(-0.2);
    expect(z).toBeLessThan(0.2);
    expect(y).toBeCloseTo(0.355, 6);
  }
});

describe('P8 directed nozzle', () => {
  it('reads the Fontaine nozzle from its emitter (centre, 0.05 L/s, horizontal jet) and finds none elsewhere', () => {
    const nozzle = sceneNozzle(fountainScene)!;
    expect(nozzle.materialId).toBe('eau');
    expect(nozzle.positionMetres[0]).toBeCloseTo(-0.112612, 6);
    expect(nozzle.positionMetres[1]).toBeCloseTo(0.12, 6);
    expect(nozzle.rateLitresPerSecond).toBeCloseTo(0.05, 3);
    expect(nozzle.velocityMPerSecond[0]).toBeGreaterThan(0.6);
    expect(nozzle.velocityMPerSecond[1]).toBe(0);
    expect(sceneNozzle(dropScene)).toBeNull();
    expect(sceneNozzle(productBaseScene())).toBeNull();
  });
});
