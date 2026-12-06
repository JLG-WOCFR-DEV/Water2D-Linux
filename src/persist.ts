import { FLY_BOUNDS } from './camera3d';
import { clampViewDist3, clampViewTarget3 } from './cameraInput3d';

const KEY_2D = 'water2d.settings';
const KEY_3D = 'water2d.settings3d';
const KEY_FLEX = 'water2d.settingsFlex';

type Settings = Record<string, string | boolean>;

export interface SceneBody {
  type: number;
  r: number;
  x: number;
  y: number;
  z?: number;
  ratio: number;
}
export interface SceneRock {
  x: number;
  y: number;
  z?: number;
  r: number;
}
export interface SceneLight {
  x: number;
  y: number;
  z?: number;
  kind: 'spot' | 'point' | 'neon' | 'led';
  intensity: number;
  ax: number;
  ay: number;
  az?: number;
  cone: number;
  r: number;
  g: number;
  b: number;
}
export interface SceneState {
  bodies: SceneBody[];
  rocks: SceneRock[];
  lights?: SceneLight[];
}

export function sceneStorageKey(mode: string): string {
  return settingsStorageKey(mode) + '.scene';
}

function finite(n: unknown, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

export function clampScene(
  raw: unknown,
  maxBodies: number,
  maxRocks: number,
  maxLights = 8
): SceneState {
  const s = (raw && typeof raw === 'object') ? raw as Partial<SceneState> : {};
  const bodiesIn = Array.isArray(s.bodies) ? s.bodies : [];
  const rocksIn = Array.isArray(s.rocks) ? s.rocks : [];
  const lightsIn = Array.isArray(s.lights) ? s.lights : [];
  const bodies: SceneBody[] = [];
  for (const b of bodiesIn.slice(0, Math.max(0, maxBodies))){
    if (!b || typeof b !== 'object') continue;
    bodies.push({
      type: finite(b.type) >= 0.5 ? 1 : 0,
      r: Math.min(80, Math.max(8, finite(b.r, 22))),
      x: finite(b.x),
      y: finite(b.y),
      z: b.z === undefined ? undefined : finite(b.z),
      ratio: Math.min(1.15, Math.max(0.35, finite(b.ratio, 0.75)))
    });
  }
  const rocks: SceneRock[] = [];
  for (const r of rocksIn.slice(0, Math.max(0, maxRocks))){
    if (!r || typeof r !== 'object') continue;
    rocks.push({
      x: finite(r.x),
      y: finite(r.y),
      z: r.z === undefined ? undefined : finite(r.z),
      r: Math.min(80, Math.max(6, finite(r.r, 20)))
    });
  }
  const lights: SceneLight[] = [];
  for (const L of lightsIn.slice(0, Math.max(0, maxLights))){
    if (!L || typeof L !== 'object') continue;
    lights.push({
      x: finite(L.x),
      y: finite(L.y),
      z: L.z === undefined ? undefined : finite(L.z),
      kind: L.kind === 'point' || L.kind === 'neon' || L.kind === 'led' ? L.kind : 'spot',
      intensity: Math.min(3, Math.max(0, finite(L.intensity, 1))),
      ax: finite(L.ax),
      ay: finite(L.ay, 1),
      az: L.az === undefined ? undefined : finite(L.az),
      cone: Math.min(75, Math.max(10, finite(L.cone, 32))),
      r: Math.min(1, Math.max(0, finite(L.r, 1))),
      g: Math.min(1, Math.max(0, finite(L.g, 0.96))),
      b: Math.min(1, Math.max(0, finite(L.b, 0.82)))
    });
  }
  return { bodies, rocks, lights };
}

export function loadScene(mode: string): SceneState | null {
  try {
    const raw = localStorage.getItem(sceneStorageKey(mode));
    return raw ? JSON.parse(raw) as SceneState : null;
  } catch { return null; }
}

export function saveScene(mode: string, scene: SceneState): void {
  try { localStorage.setItem(sceneStorageKey(mode), JSON.stringify(scene)); } catch {}
}

/** Restaure une scène puis renvoie `schedule()` pour sauvegarder après un changement. */
export function attachScenePersist(
  mode: string,
  capture: () => SceneState,
  restore: (s: SceneState) => void,
  limits: { bodies: number; rocks: number; lights?: number },
  signal?: AbortSignal
): () => void {
  const saved = loadScene(mode);
  if (saved) restore(clampScene(saved, limits.bodies, limits.rocks, limits.lights ?? 8));
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = () => {
    saveScene(mode, clampScene(capture(), limits.bodies, limits.rocks, limits.lights ?? 8));
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, 280);
  };
  signal?.addEventListener('abort', () => {
    if (timer) clearTimeout(timer);
    write();
  });
  return schedule;
}

const KEY_2D_VIEW = 'water2d.view2d';

export interface View2D {
  zoom: number;
  cx: number;
  cy: number;
  panX: number;
  panY: number;
}

function clampView2(raw: unknown): View2D {
  const v = (raw && typeof raw === 'object') ? raw as Partial<View2D> : {};
  const zoom = Math.min(4, Math.max(0.5, finite(v.zoom, 1)));
  return {
    zoom,
    cx: finite(v.cx),
    cy: finite(v.cy),
    panX: finite(v.panX),
    panY: finite(v.panY)
  };
}

export function loadView2D(): View2D | null {
  try {
    const raw = localStorage.getItem(KEY_2D_VIEW);
    return raw ? clampView2(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function saveView2D(view: View2D): void {
  try { localStorage.setItem(KEY_2D_VIEW, JSON.stringify(clampView2(view))); } catch {}
}

/** Restaure le zoom / pan 2D puis renvoie `schedule()` pour sauvegarder. */
export function attachView2Persist(
  capture: () => View2D,
  restore: (v: View2D) => void,
  signal?: AbortSignal
): () => void {
  const saved = loadView2D();
  if (saved) restore(saved);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = () => { saveView2D(capture()); };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, 280);
  };
  signal?.addEventListener('abort', () => {
    if (timer) clearTimeout(timer);
    write();
  });
  return schedule;
}

export interface View3D {
  yaw: number;
  pitch: number;
  dist: number;
  tx: number;
  ty: number;
  tz: number;
  fly: boolean;
  fx: number;
  fy: number;
  fz: number;
}

function view3Key(mode: string): string {
  return settingsStorageKey(mode) + '.cam';
}

function clampView3(raw: unknown): View3D {
  const v = (raw && typeof raw === 'object') ? raw as Partial<View3D> : {};
  const eye = [
    finite(v.fx),
    finite(v.fy, 48),
    finite(v.fz, 90),
  ].map((value, axis) => Math.min(FLY_BOUNDS.max[axis], Math.max(FLY_BOUNDS.min[axis], value)));
  return {
    yaw: finite(v.yaw, 0.62),
    pitch: Math.min(1.32, Math.max(-1.45, finite(v.pitch, -0.36))),
    dist: clampViewDist3(finite(v.dist, 820), 820),
    tx: clampViewTarget3(0, finite(v.tx), 0),
    ty: clampViewTarget3(1, finite(v.ty, 118), 118),
    tz: clampViewTarget3(2, finite(v.tz), 0),
    fly: !!v.fly,
    fx: eye[0],
    fy: eye[1],
    fz: eye[2],
  };
}

export function loadView3D(mode: string): View3D | null {
  try {
    const raw = localStorage.getItem(view3Key(mode));
    return raw ? clampView3(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function saveView3D(mode: string, view: View3D): void {
  try { localStorage.setItem(view3Key(mode), JSON.stringify(clampView3(view))); } catch {}
}

export function attachView3Persist(
  mode: string,
  capture: () => View3D,
  restore: (v: View3D) => void,
  signal?: AbortSignal
): () => void {
  const saved = loadView3D(mode);
  if (saved) restore(saved);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = () => { saveView3D(mode, capture()); };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, 280);
  };
  signal?.addEventListener('abort', () => {
    if (timer) clearTimeout(timer);
    write();
  });
  return schedule;
}

export function settingsStorageKey(mode: string): string {
  if (mode === 'flex') return KEY_FLEX;
  if (mode === '3d' || mode === 'pbf') return KEY_3D;
  return KEY_2D;
}

export function loadSettings(mode: string): Settings | null {
  try {
    const raw = localStorage.getItem(settingsStorageKey(mode));
    if (!raw) return null;
    const settings = JSON.parse(raw) as Settings;
    for (const id of TRANSIENT_CONTROL_IDS) delete settings[id];
    return migrateSurfaceSettings(mode, settings);
  } catch { return null; }
}

/** Migrate the former default once; retain custom radii and all other settings. */
export function migrateSurfaceSettings(mode: string, settings: Settings): Settings {
  if (mode !== '2d' || settings.surfaceContourVersion === '1') return settings;
  return {
    ...settings,
    ...(settings.o_ptR === '27' ? { o_ptR: '18' } : {}),
    surfaceContourVersion: '1',
  };
}

const TRANSIENT_CONTROL_IDS = new Set(['o_tapOn', 'o_audioVol', 'panelSearch']);

/** Les actions momentanées ne doivent pas devenir l'état du prochain démarrage. */
export function isPersistedControlId(id: string): boolean {
  return id.length > 0 && !TRANSIENT_CONTROL_IDS.has(id);
}

export function shouldRestorePersistedControl(id: string, excludedControlIds: ReadonlySet<string>): boolean {
  return isPersistedControlId(id) && !excludedControlIds.has(id);
}

export function attachPersist(
  rootId: string,
  mode: string,
  onApply?: (s: Settings) => void,
  signal?: AbortSignal,
  excludedControlIds: ReadonlySet<string> = new Set(),
): void {
  const root = document.getElementById(rootId);
  if (!root) return;
  const controls = (): (HTMLInputElement | HTMLSelectElement)[] =>
    [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input:not([type=button]), select')]
      .filter(el => isPersistedControlId(el.id) && !('type' in el && el.type === 'file'));
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = () => {
    // URL-owned and future-version keys belong to the user's saved profile;
    // visiting a reproducible scene must not erase those preferences.
    const s: Settings = { ...migrateSurfaceSettings(mode, loadSettings(mode) ?? {}) };
    for (const el of controls()){
      // Un paramètre porté par l'URL appartient à la scène reproductible en
      // cours, pas aux préférences locales de la prochaine session.
      if (!shouldRestorePersistedControl(el.id, excludedControlIds)) continue;
      s[el.id] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
    }
    try { localStorage.setItem(settingsStorageKey(mode), JSON.stringify(s)); } catch {}
  };
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, 250);
  };
  const st = loadSettings(mode);
  if (st){
    // Restore and apply each value in DOM order. The preset comes first; any
    // individually saved controls that follow therefore win over its defaults.
    for (const el of controls()){
      if (!shouldRestorePersistedControl(el.id, excludedControlIds)) continue;
      if (!(el.id in st)) continue;
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!st[el.id];
      else el.value = String(st[el.id]);
      const eventName = el instanceof HTMLSelectElement
        || (el instanceof HTMLInputElement && el.type === 'checkbox')
        ? 'change'
        : 'input';
      el.dispatchEvent(new Event(eventName));
    }
    onApply?.(st);
  }
  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  for (const el of controls()){
    el.addEventListener('change', save, opts);
    el.addEventListener('input', save, opts);
  }
  signal?.addEventListener('abort', () => {
    if (timer) clearTimeout(timer);
    write();
  });
}
