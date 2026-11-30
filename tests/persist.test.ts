import { afterEach, describe, expect, it } from 'vitest';
import {
  attachScenePersist,
  attachView2Persist,
  attachView3Persist,
  clampScene,
  loadScene,
  loadSettings,
  loadView2D,
  loadView3D,
  migrateSurfaceSettings,
  isPersistedControlId,
  saveScene,
  saveView2D,
  saveView3D,
  sceneStorageKey,
  shouldRestorePersistedControl,
  settingsStorageKey,
  type View2D,
  type View3D
} from '../src/persist';

it('migrates only the legacy 2D contour default and permits choosing it again', () => {
  const legacy = { o_ptR: '27', o_iso: '1.05', o_gravity: '900' };
  expect(migrateSurfaceSettings('2d', legacy)).toEqual({
    ...legacy, o_ptR: '18', surfaceContourVersion: '1',
  });
  expect(legacy.o_ptR).toBe('27');
  expect(migrateSurfaceSettings('2d', { o_ptR: '22' }).o_ptR).toBe('22');
  expect(migrateSurfaceSettings('2d', { o_ptR: '27', surfaceContourVersion: '1' }).o_ptR).toBe('27');
  expect(migrateSurfaceSettings('3d', legacy)).toBe(legacy);
  expect(migrateSurfaceSettings('flex', legacy)).toBe(legacy);
});

function withStorage<T>(fn: () => T): T {
  const store: Record<string, string> = {};
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => { store[k] = String(v); },
      removeItem: (k: string) => { delete store[k]; }
    }
  });
  try { return fn(); }
  finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
}

describe('clampScene', () => {
  it('tronque corps, rochers et lampes aux plafonds', () => {
    const bodies = Array.from({ length: 12 }, (_, i) => ({ type: 1, r: 22, x: i, y: 10, ratio: 0.7 }));
    const rocks = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 2, r: 18 }));
    const lights = Array.from({ length: 10 }, (_, i) => ({
      x: i, y: 4, kind: 'spot', intensity: 1, ax: 0, ay: 1, cone: 32, r: 1, g: 1, b: 1
    }));
    const s = clampScene({ bodies, rocks, lights }, 8, 24, 8);
    expect(s.bodies).toHaveLength(8);
    expect(s.rocks).toHaveLength(24);
    expect(s.lights).toHaveLength(8);
  });

  it('assainit NaN, types et bornes', () => {
    const s = clampScene({
      bodies: [{ type: 0.2, r: 999, x: Number.NaN, y: 4, ratio: 9 }, null, 3],
      rocks: [{ x: 1, y: Number.POSITIVE_INFINITY, r: 1 }],
      lights: [{ x: 2, y: 3, kind: 'disco', intensity: 99, ax: 0, ay: 0, cone: 1, r: 2, g: -1, b: 0.5 }]
    }, 8, 24, 8);
    expect(s.bodies).toHaveLength(1);
    expect(s.bodies[0].type).toBe(0);
    expect(s.bodies[0].r).toBe(80);
    expect(s.bodies[0].x).toBe(0);
    expect(s.bodies[0].ratio).toBe(1.15);
    expect(s.rocks[0].y).toBe(0);
    expect(s.rocks[0].r).toBe(6);
    expect(s.lights?.[0].kind).toBe('spot');
    expect(s.lights?.[0].intensity).toBe(3);
    expect(s.lights?.[0].cone).toBe(10);
    expect(s.lights?.[0].r).toBe(1);
    expect(s.lights?.[0].g).toBe(0);
  });

  it('accepte une entrée vide ou invalide', () => {
    expect(clampScene(null, 8, 24).bodies).toEqual([]);
    expect(clampScene('nope', 8, 24).rocks).toEqual([]);
    expect(clampScene({}, 0, 0, 0).lights).toEqual([]);
  });

  it('conserve z 3D quand il est fourni', () => {
    const s = clampScene({
      bodies: [{ type: 1, r: 30, x: 1, y: 2, z: 3, ratio: 0.68 }],
      rocks: [{ x: 4, y: 5, z: 6, r: 18 }],
      lights: [{ x: 7, y: 80, z: 9, kind: 'point', intensity: 1, ax: 0, ay: -1, az: 0.2, cone: 32, r: 1, g: 1, b: 1 }]
    }, 8, 24);
    expect(s.bodies[0].z).toBe(3);
    expect(s.rocks[0].z).toBe(6);
    expect(s.lights?.[0].z).toBe(9);
    expect(s.lights?.[0].az).toBeCloseTo(0.2);
  });
});

describe('cles de scene', () => {
  it('separe scene et sliders par mode', () => {
    expect(sceneStorageKey('2d')).toBe(settingsStorageKey('2d') + '.scene');
    expect(sceneStorageKey('pbf')).toBe(settingsStorageKey('3d') + '.scene');
    expect(sceneStorageKey('flex')).toBe(settingsStorageKey('flex') + '.scene');
    expect(sceneStorageKey('2d')).not.toBe(settingsStorageKey('2d'));
  });
});

describe('réglages persistés', () => {
  it('laisse le robinet fermé au prochain démarrage', () => {
    expect(isPersistedControlId('o_tapOn')).toBe(false);
    expect(isPersistedControlId('o_audioVol')).toBe(false);
    expect(isPersistedControlId('panelSearch')).toBe(false);
    withStorage(() => {
      localStorage.setItem(settingsStorageKey('3d'), JSON.stringify({ panelSearch: 'gravité', o_skyI: '2' }));
      expect(loadSettings('3d')).toEqual({ o_skyI: '2' });
    });
    expect(isPersistedControlId('o_lightI')).toBe(true);
    expect(isPersistedControlId('o_skyI')).toBe(true);
    expect(isPersistedControlId('o_skyDay')).toBe(true);
    expect(isPersistedControlId('o_skyWarm')).toBe(true);
  });

  it('laisse les paramètres explicites de l URL hors de la persistance locale', () => {
    const explicit = new Set(['o_renderer3d', 'o_preset', 'o_view']);
    expect(shouldRestorePersistedControl('o_renderer3d', explicit)).toBe(false);
    expect(shouldRestorePersistedControl('o_preset', explicit)).toBe(false);
    expect(shouldRestorePersistedControl('o_view', explicit)).toBe(false);
    expect(shouldRestorePersistedControl('o_taa3', explicit)).toBe(true);
  });
});

describe('save / load / attach', () => {
  afterEach(() => {
    // no-op : withStorage restaure localStorage
  });

  it('round-trip une scene 2D avec lampes', () => {
    withStorage(() => {
      const scene = clampScene({
        bodies: [{ type: 1, r: 26, x: 100, y: 80, ratio: 0.68 }],
        rocks: [{ x: 40, y: 50, r: 18 }],
        lights: [{ x: 10, y: 20, kind: 'point', intensity: 1.2, ax: 0, ay: 1, cone: 32, r: 1, g: 0.9, b: 0.8 }]
      }, 8, 24, 8);
      saveScene('2d', scene);
      const loaded = loadScene('2d');
      expect(loaded?.bodies[0].x).toBe(100);
      expect(loaded?.rocks[0].r).toBe(18);
      expect(loaded?.lights?.[0].kind).toBe('point');
    });
  });

  it('restaure puis debounce une nouvelle capture', () => {
    withStorage(() => {
      saveScene('pbf', {
        bodies: [{ type: 1, r: 30, x: 1, y: 2, z: 3, ratio: 0.68 }],
        rocks: [{ x: 4, y: 5, z: 6, r: 20 }]
      });
      let restored = 0;
      let captured = 0;
      const schedule = attachScenePersist(
        'pbf',
        () => {
          captured++;
          return { bodies: [{ type: 0, r: 22, x: 9, y: 8, z: 7, ratio: 0.82 }], rocks: [] };
        },
        () => { restored++; },
        { bodies: 8, rocks: 24 }
      );
      expect(restored).toBe(1);
      schedule();
      schedule();
      expect(captured).toBe(0);
    });
  });
});

describe('vue 2D persistée', () => {
  it('borne zoom et assainit NaN', () => {
    withStorage(() => {
      saveView2D({ zoom: 99, cx: Number.NaN, cy: 12, panX: 3, panY: Number.POSITIVE_INFINITY });
      const v = loadView2D();
      expect(v?.zoom).toBe(4);
      expect(v?.cx).toBe(0);
      expect(v?.cy).toBe(12);
      expect(v?.panX).toBe(3);
      expect(v?.panY).toBe(0);
    });
  });

  it('restaure puis debounce', () => {
    withStorage(() => {
      saveView2D({ zoom: 2, cx: 10, cy: 20, panX: 1, panY: 2 });
      const box: { v: View2D | null } = { v: null };
      const schedule = attachView2Persist(
        () => ({ zoom: 1.5, cx: 0, cy: 0, panX: 0, panY: 0 }),
        v => { box.v = v; }
      );
      expect(box.v?.zoom).toBe(2);
      schedule();
    });
  });
});

describe('vue 3D persistée', () => {
  it('borne pitch / distance et sépare PBF de Flex', () => {
    withStorage(() => {
      saveView3D('pbf', { yaw: 1, pitch: 9, dist: 9, tx: 0, ty: 110, tz: 0, fly: false, fx: 0, fy: 48, fz: 90 });
      saveView3D('flex', { yaw: 2, pitch: -0.2, dist: 400, tx: 10, ty: 80, tz: -10, fly: true, fx: 5, fy: 40, fz: 20 });
      const p = loadView3D('pbf');
      const f = loadView3D('flex');
      expect(p?.pitch).toBe(1.32);
      expect(p?.dist).toBe(36);
      expect(f?.yaw).toBe(2);
      expect(f?.fly).toBe(true);
      expect(loadView3D('pbf')?.yaw).not.toBe(loadView3D('flex')?.yaw);
    });
  });

  it('restaure puis debounce', () => {
    withStorage(() => {
      saveView3D('pbf', { yaw: 0.5, pitch: -0.3, dist: 700, tx: 1, ty: 90, tz: 2, fly: false, fx: 0, fy: 48, fz: 90 });
      const box: { v: View3D | null } = { v: null };
      const schedule = attachView3Persist(
        'pbf',
        () => ({ yaw: 0, pitch: 0, dist: 900, tx: 0, ty: 110, tz: 0, fly: false, fx: 0, fy: 48, fz: 90 }),
        v => { box.v = v; }
      );
      expect(box.v?.dist).toBe(700);
      schedule();
    });
  });

  it('conserve une pose mondiale et relit une ancienne sauvegarde étroite', () => {
    withStorage(() => {
      saveView3D('pbf', {
        yaw: 1.1, pitch: -0.2, dist: 4200, tx: 900, ty: 240, tz: -1100,
        fly: true, fx: 1500, fy: 400, fz: -2000,
      });
      const wide = loadView3D('pbf');
      expect(wide).toMatchObject({
        dist: 4200, tx: 900, ty: 240, tz: -1100, fly: true, fx: 1500, fy: 400, fz: -2000,
      });
      const key = 'water2d.settings3d.cam';
      localStorage.setItem(key, JSON.stringify({
        yaw: 0.5, pitch: -0.3, dist: 700, tx: 1, ty: 90, tz: 2, fly: false, fx: 0, fy: 48, fz: 90,
      }));
      const legacy = loadView3D('pbf');
      expect(legacy?.dist).toBe(700);
      expect(legacy?.tx).toBe(1);
      expect(legacy?.fly).toBe(false);
      expect(legacy?.fz).toBe(90);
    });
  });
});
