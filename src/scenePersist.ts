import {
  isSceneBody,
  sceneBodyKind,
  sceneBodyType,
  MAX_SCENE_BYTES,
  MAX_SCENE_TITLE,
  SCENE_SCHEMA,
  SCENE_UNITS,
  SCENE_VERSION,
  canonicalizeQuaternion,
  defaultTank,
  emptySceneDocument,
  isValidObjectId,
  parseSceneDocument,
  serializeSceneDocument,
  tryImportSceneDocument,
  utf8Bytes,
  type SceneCamera,
  type SceneDocument,
  type SceneErrorCode,
  type SceneMode,
  type SceneObject,
  type SceneParseFailure,
  type SceneSimulation,
} from './sceneDocument';
import { loadView2D, loadView3D, sceneStorageKey } from './persist';

export type LiveBodyCapture = {
  id?: string;
  type: number;
  r: number;
  x: number;
  y: number;
  z?: number;
  ratio: number;
  angle?: number;
  quaternion?: readonly [number, number, number, number];
};

export type LiveRockCapture = {
  id?: string;
  x: number;
  y: number;
  z?: number;
  r: number;
};

export type LiveLightCapture = {
  id?: string;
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
};

export type LiveSceneCapture = {
  mode: SceneMode;
  id?: string;
  title?: string;
  seed?: number;
  tank?: SceneDocument['tank'];
  bodies: LiveBodyCapture[];
  rocks: LiveRockCapture[];
  lights: LiveLightCapture[];
  camera?: SceneCamera;
  simulation?: SceneSimulation;
  ambiance?: 'midi' | 'nuit';
};

export type SceneWriteSuccess = { ok: true; bytes: number };
export type SceneWriteResult = SceneWriteSuccess | SceneParseFailure;

export type SceneStatusKind = SceneErrorCode | 'saved' | 'exported' | 'imported';

export type LocalSceneRead =
  | { ok: true; document: SceneDocument | null; migrated: boolean }
  | (SceneParseFailure & { document: null });

const WRITE_DEBOUNCE_MS = 280;

export function persistModeToSceneMode(mode: string): SceneMode {
  if (mode === '2d') return '2d';
  if (mode === 'flex') return 'flex';
  return '3d';
}

export function defaultSceneDocumentId(mode: SceneMode): string {
  return `atelier-${mode}`;
}

export function nextObjectId(prefix: string, used: Iterable<string>): string {
  const set = used instanceof Set ? used : new Set(used);
  let n = 1;
  let id = `${prefix}-${n}`;
  while (set.has(id)) {
    n += 1;
    id = `${prefix}-${n}`;
  }
  return id;
}

export function syncPackedIds(
  ids: string[],
  count: number,
  prefix: 'rock' | 'light',
  used: Set<string>,
): string[] {
  if (ids.length > count) ids.length = count;
  for (const id of ids) used.add(id);
  while (ids.length < count) {
    const id = nextObjectId(prefix, used);
    ids.push(id);
    used.add(id);
  }
  return ids;
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { name?: string; code?: number; message?: string };
  if (record.name === 'QuotaExceededError' || record.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (record.code === 22 || record.code === 1014) return true;
  return typeof record.message === 'string' && /quota/i.test(record.message);
}

export function sceneStatusMessage(kind: SceneStatusKind): string {
  switch (kind) {
    case 'saved':
      return 'Scène enregistrée.';
    case 'exported':
      return 'Scène exportée — objets et caméra, pas l’eau.';
    case 'imported':
      return 'Scène importée.';
    case 'too-large':
      return 'Fichier trop volumineux. La scène actuelle n’a pas changé.';
    case 'truncated':
      return 'Fichier de scène incomplet. La scène actuelle n’a pas changé.';
    case 'invalid-json':
      return 'Fichier de scène illisible. La scène actuelle n’a pas changé.';
    case 'unknown-schema':
      return 'Ce fichier n’est pas une scène Water2D. La scène actuelle n’a pas changé.';
    case 'future-version':
      return 'Ce fichier est trop récent pour cette version. La scène actuelle n’a pas changé.';
    case 'mode-mismatch':
      return 'Cette scène appartient à une autre expérience. La scène actuelle n’a pas changé.';
    case 'non-finite':
      return 'Fichier de scène invalide. La scène actuelle n’a pas changé.';
    case 'too-many-objects':
      return 'Trop d’objets dans le fichier. La scène actuelle n’a pas changé.';
    case 'duplicate-id':
    case 'invalid-id':
      return 'Identifiants de scène invalides. La scène actuelle n’a pas changé.';
    case 'invalid-quaternion':
      return 'Orientation invalide. La scène actuelle n’a pas changé.';
    case 'missing-asset':
      return 'Objet inconnu dans le fichier. La scène actuelle n’a pas changé.';
    case 'quota':
      return 'Stockage local plein. La scène actuelle n’a pas changé.';
  }
}

export function sceneExportFilename(doc: SceneDocument): string {
  const source = doc.title?.trim() || doc.id || 'scene';
  const slug = source
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'scene'}.json`;
}

export function joinStoredCamera(doc: SceneDocument, persistMode: string): SceneDocument {
  if (doc.camera) return doc;
  if (doc.mode === '2d') {
    const view = loadView2D();
    if (!view) return doc;
    return {
      ...doc,
      camera: {
        kind: '2d',
        zoom: view.zoom,
        cx: view.cx,
        cy: view.cy,
        panX: view.panX,
        panY: view.panY,
      },
    };
  }
  const view = loadView3D(persistMode);
  if (!view) return doc;
  return {
    ...doc,
    camera: {
      kind: '3d',
      yaw: view.yaw,
      pitch: view.pitch,
      dist: view.dist,
      tx: view.tx,
      ty: view.ty,
      tz: view.tz,
      fly: view.fly,
      fx: view.fx,
      fy: view.fy,
      fz: view.fz,
    },
  };
}

export function localSceneKeyPresent(persistMode: string): boolean {
  try {
    return localStorage.getItem(sceneStorageKey(persistMode)) != null;
  } catch {
    return false;
  }
}

export function readLocalSceneDocument(persistMode: string): LocalSceneRead {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(sceneStorageKey(persistMode));
  } catch {
    return { ok: false, code: 'invalid-json', message: 'stockage illisible', document: null };
  }
  if (raw == null) return { ok: true, document: null, migrated: false };
  const parsed = parseSceneDocument(raw, { expectedMode: persistModeToSceneMode(persistMode) });
  if (!parsed.ok) return { ...parsed, document: null };
  return { ...parsed, document: joinStoredCamera(parsed.document, persistMode) };
}

export function writeLocalSceneText(persistMode: string, text: string): SceneWriteResult {
  const bytes = utf8Bytes(text);
  if (bytes > MAX_SCENE_BYTES) {
    return { ok: false, code: 'too-large', message: `document ${bytes} octets, plafond ${MAX_SCENE_BYTES}` };
  }
  try {
    localStorage.setItem(sceneStorageKey(persistMode), text);
    return { ok: true, bytes };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      return { ok: false, code: 'quota', message: 'stockage local plein' };
    }
    return { ok: false, code: 'invalid-json', message: 'écriture locale refusée' };
  }
}

export function writeLocalSceneDocument(persistMode: string, doc: SceneDocument): SceneWriteResult {
  return writeLocalSceneText(persistMode, serializeSceneDocument(doc));
}

export function buildSceneDocument(live: LiveSceneCapture): SceneDocument {
  const used = new Set<string>();
  const objects: SceneObject[] = [];
  const dim = live.mode === '2d' ? 2 : 3;
  for (const body of live.bodies) {
    const kind = sceneBodyKind(body.type, live.mode);
    const id = takeId('body', body.id, used);
    body.id = id;
    const object: SceneObject = {
      kind,
      id,
      ...(kind !== 'ball' ? { asset: kind } : {}),
      position: dim === 2 ? [body.x, body.y] : [body.x, body.y, body.z ?? 0],
      radius: body.r,
      ratio: body.ratio,
      ...(live.mode === '2d'
        ? { angle: body.angle ?? 0 }
        : { quaternion: canonicalizeQuaternion(body.quaternion ?? [0, 0, 0, 1]) }),
    };
    objects.push(object);
  }
  for (const rock of live.rocks) {
    const id = takeId('rock', rock.id, used);
    rock.id = id;
    objects.push({
      kind: 'rock',
      id,
      position: dim === 2 ? [rock.x, rock.y] : [rock.x, rock.y, rock.z ?? 0],
      radius: rock.r,
    });
  }
  for (const light of live.lights) {
    const id = takeId('light', light.id, used);
    light.id = id;
    objects.push({
      kind: 'light',
      id,
      position: dim === 2 ? [light.x, light.y] : [light.x, light.y, light.z ?? 0],
      lightKind: light.kind,
      intensity: light.intensity,
      aim: dim === 2 ? [light.ax, light.ay] : [light.ax, light.ay, light.az ?? -1],
      cone: light.cone,
      color: [light.r, light.g, light.b],
    });
  }
  const title = live.title?.trim().slice(0, MAX_SCENE_TITLE);
  const id = live.id && isValidObjectId(live.id) ? live.id : defaultSceneDocumentId(live.mode);
  return {
    schema: SCENE_SCHEMA,
    version: SCENE_VERSION,
    units: SCENE_UNITS,
    mode: live.mode,
    id,
    ...(title ? { title } : {}),
    seed: Number.isInteger(live.seed) && (live.seed ?? 0) >= 0 ? live.seed ?? 0 : 0,
    tank: live.tank ?? defaultTank(live.mode),
    objects,
    ...(live.camera ? { camera: live.camera } : {}),
    ...(live.simulation ? { simulation: live.simulation } : {}),
    ...(live.ambiance ? { ambiance: live.ambiance } : {}),
  };
}

export function documentToLiveCapture(doc: SceneDocument): LiveSceneCapture {
  const bodies: LiveBodyCapture[] = [];
  const rocks: LiveRockCapture[] = [];
  const lights: LiveLightCapture[] = [];
  for (const object of doc.objects) {
    if (isSceneBody(object)) {
      const [x, y, z] = pad3(object.position);
      bodies.push({
        id: object.id,
        type: sceneBodyType(object.kind),
        r: object.radius,
        x,
        y,
        ...(doc.mode === '2d' ? {} : { z }),
        ratio: object.ratio,
        ...(doc.mode === '2d' ? { angle: object.angle ?? 0 } : { quaternion: object.quaternion ?? [0, 0, 0, 1] }),
      });
    } else if (object.kind === 'rock') {
      const [x, y, z] = pad3(object.position);
      rocks.push({ id: object.id, x, y, r: object.radius, ...(doc.mode === '2d' ? {} : { z }) });
    } else if (object.kind === 'light') {
      const [x, y, z] = pad3(object.position);
      const [ax, ay, az] = pad3(object.aim);
      lights.push({
        id: object.id,
        x,
        y,
        ...(doc.mode === '2d' ? {} : { z }),
        kind: object.lightKind,
        intensity: object.intensity,
        ax,
        ay,
        ...(doc.mode === '2d' ? {} : { az }),
        cone: object.cone,
        r: object.color[0],
        g: object.color[1],
        b: object.color[2],
      });
    }
  }
  return {
    mode: doc.mode,
    id: doc.id,
    title: doc.title,
    seed: doc.seed,
    tank: doc.tank,
    bodies,
    rocks,
    lights,
    camera: doc.camera,
    simulation: doc.simulation,
    ambiance: doc.ambiance,
  };
}

export type ScenePersistAttachOptions = {
  restore?: boolean;
  write?: boolean;
};

export function attachSceneDocumentPersist(
  persistMode: string,
  capture: () => SceneDocument,
  restore: (doc: SceneDocument) => void,
  signal?: AbortSignal,
  onWriteError?: (code: SceneErrorCode) => void,
  options?: ScenePersistAttachOptions,
): { schedule: () => void; flush: () => void; restored: SceneDocument | null } {
  const allowRestore = options?.restore !== false;
  const allowWrite = options?.write !== false;
  const loaded = readLocalSceneDocument(persistMode);
  if (allowRestore && loaded.ok && loaded.document) restore(loaded.document);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = () => {
    if (!allowWrite) return;
    const result = writeLocalSceneDocument(persistMode, capture());
    if (!result.ok) onWriteError?.(result.code);
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(write, WRITE_DEBOUNCE_MS);
  };
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    write();
  };
  signal?.addEventListener('abort', flush);
  return { schedule, flush, restored: loaded.ok ? loaded.document : null };
}

export function downloadSceneFile(filename: string, text: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function bindSceneFileControls(options: {
  persistMode: string;
  capture: () => SceneDocument;
  applyImported: (doc: SceneDocument) => void;
  write: (doc: SceneDocument) => SceneWriteResult;
  onStatus: (kind: SceneStatusKind) => void;
  signal?: AbortSignal;
}): void {
  if (typeof document === 'undefined') return;
  const exportBtn = document.getElementById('o_exportScene');
  const importBtn = document.getElementById('o_importScene');
  const fileInput = document.getElementById('sceneFile') as HTMLInputElement | null;
  const opts: AddEventListenerOptions | undefined = options.signal ? { signal: options.signal } : undefined;
  exportBtn?.addEventListener('click', () => {
    const doc = options.capture();
    const text = serializeSceneDocument(doc);
    const written = options.write(doc);
    downloadSceneFile(sceneExportFilename(doc), text);
    options.onStatus(written.ok ? 'exported' : written.code);
  }, opts);
  importBtn?.addEventListener('click', () => {
    fileInput?.click();
  }, opts);
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    void file.text().then(text => {
      const current = options.capture();
      const result = tryImportSceneDocument(current, text, {
        expectedMode: persistModeToSceneMode(options.persistMode),
      });
      if (!result.ok) {
        options.onStatus(result.code);
        return;
      }
      options.applyImported(result.document);
      const written = options.write(result.document);
      options.onStatus(written.ok ? 'imported' : written.code);
    }).catch(() => {
      options.onStatus('invalid-json');
    });
  }, opts);
}

export function emptyLiveDocument(mode: SceneMode): SceneDocument {
  return emptySceneDocument(mode, 0, defaultSceneDocumentId(mode));
}

function takeId(prefix: 'body' | 'rock' | 'light', current: string | undefined, used: Set<string>): string {
  if (current && isValidObjectId(current) && !used.has(current)) {
    used.add(current);
    return current;
  }
  const id = nextObjectId(prefix, used);
  used.add(id);
  return id;
}

function pad3(position: readonly number[]): [number, number, number] {
  return [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
}
