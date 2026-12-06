import { SURFBOARD_TYPE } from './floatingBodies3d';
import catalog from './sceneAssets.json' with { type: 'json' };
import { CAP2D_MAX, CAP3D_MAX, MAX_BODIES, MAX_LIGHTS, MAX_ROCKS } from './renderSafety';
import { normalizeQuaternion } from './shapeMatch';
import type { SceneState } from './persist';

export const SCENE_SCHEMA = 'water2d.scene';
export const SCENE_VERSION = 1;
export const SCENE_UNITS = 'world';
export const MAX_SCENE_BYTES = 256 * 1024;
export const MAX_SCENE_TITLE = 80;
export const OBJECT_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;
export const DEFAULT_SCENE_SEED = 0x20260904;

export const SCENE_EXPORT_RESTORES = {
  editableScene: true,
  camera: true,
  experienceSimulationParams: true,
  userPreferences: false,
  dynamicSnapshot: false,
  replay: false,
} as const;

export type SceneMode = '2d' | '3d' | 'flex';
export type SceneBodyKind = 'ball' | 'duck' | 'surfboard';

export function isSceneBodyKind(kind: unknown): kind is SceneBodyKind {
  return kind === 'ball' || kind === 'duck' || kind === 'surfboard';
}

export function sceneBodyType(kind: SceneBodyKind): number {
  return kind === 'surfboard' ? SURFBOARD_TYPE : kind === 'duck' ? 1 : 0;
}

export function sceneBodyKind(type: number, mode: SceneMode): SceneBodyKind {
  return mode !== '2d' && type === SURFBOARD_TYPE ? 'surfboard' : type >= 0.5 ? 'duck' : 'ball';
}
export type SceneObjectKind = SceneBodyKind | 'rock' | 'light';
export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
export type Quat = readonly [number, number, number, number];

export type SceneErrorCode =
  | 'too-large'
  | 'truncated'
  | 'invalid-json'
  | 'unknown-schema'
  | 'future-version'
  | 'mode-mismatch'
  | 'non-finite'
  | 'too-many-objects'
  | 'duplicate-id'
  | 'invalid-id'
  | 'invalid-quaternion'
  | 'missing-asset'
  | 'quota';

export type SceneTank =
  | { kind: '2d'; width: number; height: number; centerX: number }
  | { kind: '3d'; min: Vec3; max: Vec3 };

export type SceneCamera =
  | { kind: '2d'; zoom: number; cx: number; cy: number; panX: number; panY: number }
  | {
    kind: '3d';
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
  };

export type SceneSimulation = {
  particleCount?: number;
  gravity?: number;
  waterFill?: number;
};

export type SceneBodyObject = {
  kind: SceneBodyKind;
  id: string;
  asset?: 'duck' | 'surfboard';
  position: Vec2 | Vec3;
  radius: number;
  ratio: number;
  angle?: number;
  quaternion?: Quat;
};

export type SceneRockObject = {
  kind: 'rock';
  id: string;
  position: Vec2 | Vec3;
  radius: number;
};

export type SceneLightObject = {
  kind: 'light';
  id: string;
  position: Vec2 | Vec3;
  lightKind: 'spot' | 'point' | 'neon' | 'led';
  intensity: number;
  aim: Vec2 | Vec3;
  cone: number;
  color: readonly [number, number, number];
};

export type SceneObject = SceneBodyObject | SceneRockObject | SceneLightObject;

export function isSceneBody(object: SceneObject): object is SceneBodyObject {
  return isSceneBodyKind(object.kind);
}

export type SceneDocument = {
  schema: typeof SCENE_SCHEMA;
  version: typeof SCENE_VERSION;
  units: typeof SCENE_UNITS;
  mode: SceneMode;
  id: string;
  title?: string;
  seed: number;
  visualSeed?: number;
  tank: SceneTank;
  objects: SceneObject[];
  camera?: SceneCamera;
  simulation?: SceneSimulation;
  ambiance?: 'midi' | 'nuit';
};

export type SceneParseFailure = {
  ok: false;
  code: SceneErrorCode;
  message: string;
};

export type SceneParseSuccess = {
  ok: true;
  document: SceneDocument;
  migrated: boolean;
};

export type SceneParseResult = SceneParseSuccess | SceneParseFailure;

export type ParseSceneOptions = {
  expectedMode?: SceneMode;
  knownAssets?: ReadonlySet<string> | readonly string[];
};

const CATALOG_IDS = new Set(catalog.map(asset => asset.id));

export function catalogAssetIds(): ReadonlySet<string> {
  return CATALOG_IDS;
}

export function defaultTank(mode: SceneMode): SceneTank {
  if (mode === '2d') return { kind: '2d', width: 0.94, height: 0.62, centerX: 0.5 };
  return { kind: '3d', min: [-220, 0, -220], max: [220, 300, 220] };
}

export function positionDimension(mode: SceneMode): 2 | 3 {
  return mode === '2d' ? 2 : 3;
}

export function emptySceneDocument(mode: SceneMode, seed = 0, id = 'untitled'): SceneDocument {
  return {
    schema: SCENE_SCHEMA,
    version: SCENE_VERSION,
    units: SCENE_UNITS,
    mode,
    id,
    seed,
    tank: defaultTank(mode),
    objects: [],
  };
}

export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function canonicalizeQuaternion(q: readonly number[]): Quat {
  const n = normalizeQuaternion([q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 0]);
  if (n[3] > 0) return n;
  if (n[3] < 0) return [-n[0], -n[1], -n[2], -n[3]];
  if (n[0] < 0 || (n[0] === 0 && (n[1] < 0 || (n[1] === 0 && n[2] < 0)))) {
    return [-n[0], -n[1], -n[2], -n[3]];
  }
  return n;
}

export function quaternionNorm(q: readonly number[]): number {
  return Math.hypot(q[0] ?? 0, q[1] ?? 0, q[2] ?? 0, q[3] ?? 0);
}

export function isValidObjectId(id: unknown): id is string {
  return typeof id === 'string' && OBJECT_ID_PATTERN.test(id);
}

export function objectIds(doc: SceneDocument): Set<string> {
  return new Set(doc.objects.map(object => object.id));
}

export function reconcileSelection(selectedId: string | null | undefined, doc: SceneDocument): string | null {
  if (!selectedId) return null;
  return doc.objects.some(object => object.id === selectedId) ? selectedId : null;
}

export function documentToLegacyScene(doc: SceneDocument): SceneState {
  const bodies = [];
  const rocks = [];
  const lights = [];
  for (const object of doc.objects) {
    if (isSceneBody(object)) {
      const [x, y, z] = paddedPosition(object.position);
      bodies.push({
        type: sceneBodyType(object.kind),
        r: object.radius,
        x,
        y,
        ...(doc.mode === '2d' ? {} : { z }),
        ratio: object.ratio,
      });
    } else if (object.kind === 'rock') {
      const [x, y, z] = paddedPosition(object.position);
      rocks.push({ x, y, r: object.radius, ...(doc.mode === '2d' ? {} : { z }) });
    } else if (object.kind === 'light') {
      const [x, y, z] = paddedPosition(object.position);
      const [ax, ay, az] = paddedPosition(object.aim);
      lights.push({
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
  return { bodies, rocks, lights };
}

export function serializeSceneDocument(doc: SceneDocument): string {
  return JSON.stringify(canonicalizeDocument(doc));
}

export function parseSceneDocument(raw: string | unknown, options: ParseSceneOptions = {}): SceneParseResult {
  if (typeof raw === 'string') {
    const bytes = utf8Bytes(raw);
    if (bytes > MAX_SCENE_BYTES) return fail('too-large', `document ${bytes} octets, plafond ${MAX_SCENE_BYTES}`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return fail(classifyJsonFailure(raw), 'JSON illisible');
    }
    return parseParsed(parsed, options, false);
  }
  return parseParsed(raw, options, false);
}

export function tryImportSceneDocument(
  current: SceneDocument,
  raw: string | unknown,
  options: ParseSceneOptions = {},
): SceneParseResult & { document: SceneDocument } {
  const parsed = parseSceneDocument(raw, { ...options, expectedMode: options.expectedMode ?? current.mode });
  if (!parsed.ok) return { ...parsed, document: current };
  return { ...parsed, document: parsed.document };
}

function parseParsed(raw: unknown, options: ParseSceneOptions, migrated: boolean): SceneParseResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('invalid-json', 'la racine n’est pas un objet');
  }
  const record = raw as Record<string, unknown>;
  if (!('schema' in record) && looksLikeLegacyScene(record)) {
    const mode = options.expectedMode;
    if (!mode) return fail('mode-mismatch', 'migration v0 : mode du bac requis');
    return parseParsed(migrateLegacyRecord(record, mode), options, true);
  }
  if (record.schema !== SCENE_SCHEMA) {
    return fail('unknown-schema', `schema ${String(record.schema)}`);
  }
  const version = record.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return fail('invalid-json', 'version v1 attendue');
  }
  if (version > SCENE_VERSION) return fail('future-version', `version ${version}`);
  if (record.units !== undefined && record.units !== SCENE_UNITS) {
    return fail('invalid-json', 'unités world attendues');
  }
  const mode = parseMode(record.mode);
  if (!mode) return fail('invalid-json', 'mode 2d, 3d ou flex attendu');
  if (options.expectedMode && options.expectedMode !== mode) {
    return fail('mode-mismatch', `document ${mode}, bac ${options.expectedMode}`);
  }
  if (!isValidObjectId(record.id)) return fail('invalid-id', 'identifiant de document');
  const seed = parseSeed(record.seed);
  if (seed === null) return fail('non-finite', 'seed');
  let visualSeed: number | undefined;
  if (record.visualSeed !== undefined) {
    const parsedSeed = parseSeed(record.visualSeed);
    if (parsedSeed === null) return fail('non-finite', 'visualSeed');
    visualSeed = parsedSeed;
  }
  const title = parseTitle(record.title);
  if (record.title !== undefined && title === null) return fail('invalid-json', 'titre');
  const tank = parseTank(record.tank, mode);
  if (!tank.ok) return tank;
  const camera = record.camera === undefined ? undefined : parseCamera(record.camera, mode);
  if (camera && !camera.ok) return camera;
  const simulation = record.simulation === undefined ? undefined : parseSimulation(record.simulation, mode);
  if (simulation && !simulation.ok) return simulation;
  const ambiance = parseAmbiance(record.ambiance);
  if (record.ambiance !== undefined && ambiance === undefined) return fail('invalid-json', 'ambiance');
  const objects = parseObjects(record.objects, mode, options.knownAssets);
  if (!objects.ok) return objects;
  const document = canonicalizeDocument({
    schema: SCENE_SCHEMA,
    version: SCENE_VERSION,
    units: SCENE_UNITS,
    mode,
    id: record.id,
    ...(title ? { title } : {}),
    seed,
    ...(visualSeed !== undefined ? { visualSeed } : {}),
    tank: tank.tank,
    objects: objects.objects,
    ...(camera && camera.ok ? { camera: camera.camera } : {}),
    ...(simulation && simulation.ok ? { simulation: simulation.simulation } : {}),
    ...(ambiance ? { ambiance } : {}),
  });
  return { ok: true, document, migrated };
}

export function migrateLegacyScene(raw: SceneState | Record<string, unknown>, mode: SceneMode): SceneParseResult {
  return parseParsed(migrateLegacyRecord(raw as Record<string, unknown>, mode), { expectedMode: mode }, true);
}

function migrateLegacyRecord(raw: Record<string, unknown>, mode: SceneMode): Record<string, unknown> {
  const dim = positionDimension(mode);
  const bodiesIn = Array.isArray(raw.bodies) ? raw.bodies.slice(0, MAX_BODIES) : [];
  const rocksIn = Array.isArray(raw.rocks) ? raw.rocks.slice(0, MAX_ROCKS) : [];
  const lightsIn = Array.isArray(raw.lights) ? raw.lights.slice(0, MAX_LIGHTS) : [];
  const objects: unknown[] = [];
  let bodyN = 0;
  let rockN = 0;
  let lightN = 0;
  for (const body of bodiesIn) {
    if (!body || typeof body !== 'object') continue;
    bodyN++;
    const b = body as Record<string, unknown>;
    const kind: SceneBodyKind = sceneBodyKind(finiteNumber(b.type), mode);
    objects.push({
      kind,
      id: `body-${bodyN}`,
      ...(kind !== 'ball' ? { asset: kind } : {}),
      position: vecFromLegacy(b, dim),
      radius: finiteNumber(b.r, 22),
      ratio: finiteNumber(b.ratio, 0.75),
      ...(mode === '2d' ? { angle: 0 } : { quaternion: [0, 0, 0, 1] }),
    });
  }
  for (const rock of rocksIn) {
    if (!rock || typeof rock !== 'object') continue;
    rockN++;
    const r = rock as Record<string, unknown>;
    objects.push({
      kind: 'rock',
      id: `rock-${rockN}`,
      position: vecFromLegacy(r, dim),
      radius: finiteNumber(r.r, 20),
    });
  }
  for (const light of lightsIn) {
    if (!light || typeof light !== 'object') continue;
    lightN++;
    const L = light as Record<string, unknown>;
    objects.push({
      kind: 'light',
      id: `light-${lightN}`,
      position: vecFromLegacy(L, dim),
      lightKind: L.kind === 'point' || L.kind === 'neon' || L.kind === 'led' ? L.kind : 'spot',
      intensity: finiteNumber(L.intensity, 1),
      aim: dim === 2
        ? [finiteNumber(L.ax), finiteNumber(L.ay, 1)]
        : [finiteNumber(L.ax), finiteNumber(L.ay, 1), finiteNumber(L.az, -1)],
      cone: finiteNumber(L.cone, 32),
      color: [finiteNumber(L.r, 1), finiteNumber(L.g, 0.96), finiteNumber(L.b, 0.82)],
    });
  }
  return {
    schema: SCENE_SCHEMA,
    version: SCENE_VERSION,
    units: SCENE_UNITS,
    mode,
    id: `legacy-${mode}`,
    seed: 0,
    tank: defaultTank(mode),
    objects,
  };
}

function parseObjects(
  raw: unknown,
  mode: SceneMode,
  knownAssets: ParseSceneOptions['knownAssets'],
): SceneParseFailure | { ok: true; objects: SceneObject[] } {
  if (raw === undefined) return { ok: true, objects: [] };
  if (!Array.isArray(raw)) return fail('invalid-json', 'objects');
  const known = toAssetSet(knownAssets);
  const dim = positionDimension(mode);
  const objects: SceneObject[] = [];
  const ids = new Set<string>();
  let bodies = 0;
  let rocks = 0;
  let lights = 0;
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return fail('invalid-json', 'objet');
    if (!isValidObjectId((item as { id?: unknown }).id)) {
      return fail('invalid-id', String((item as { id?: unknown }).id));
    }
    const record = item as Record<string, unknown> & { id: string };
    if (ids.has(record.id)) return fail('duplicate-id', record.id);
    ids.add(record.id);
    const kind = record.kind;
    if (isSceneBodyKind(kind)) {
      bodies++;
      if (bodies > MAX_BODIES) return fail('too-many-objects', 'corps');
      const parsed = parseBody(record, kind, mode, dim, known);
      if (!parsed.ok) return parsed;
      objects.push(parsed.object);
    } else if (kind === 'rock') {
      rocks++;
      if (rocks > MAX_ROCKS) return fail('too-many-objects', 'rochers');
      const position = parseVec(record.position, dim, 'position');
      if (!position.ok) return position;
      const radius = parseFinite(record.radius, 'radius');
      if (!radius.ok) return radius;
      objects.push({ kind: 'rock', id: record.id, position: position.vec, radius: radius.value });
    } else if (kind === 'light') {
      lights++;
      if (lights > MAX_LIGHTS) return fail('too-many-objects', 'lampes');
      const parsed = parseLight(record, dim);
      if (!parsed.ok) return parsed;
      objects.push(parsed.object);
    } else {
      return fail('invalid-json', `kind ${String(kind)}`);
    }
  }
  return { ok: true, objects };
}

function parseBody(
  record: Record<string, unknown> & { id: string },
  kind: SceneBodyKind,
  mode: SceneMode,
  dim: 2 | 3,
  known: ReadonlySet<string>,
): SceneParseFailure | { ok: true; object: SceneBodyObject } {
  const position = parseVec(record.position, dim, 'position');
  if (!position.ok) return position;
  const radius = parseFinite(record.radius, 'radius');
  if (!radius.ok) return radius;
  const ratio = parseFinite(record.ratio, 'ratio');
  if (!ratio.ok) return ratio;
  if (kind === 'surfboard') {
    if (mode === '2d') return fail('invalid-json', 'planche 3D uniquement');
    if (radius.value <= 0) return fail('invalid-json', 'rayon de planche positif attendu');
  }
  const asset = kind === 'ball' ? undefined : kind;
  if (record.asset !== undefined && record.asset !== asset) return fail('missing-asset', String(record.asset));
  if (asset && !known.has(asset)) return fail('missing-asset', asset);
  const object: SceneBodyObject = {
    kind,
    id: record.id,
    ...(asset ? { asset } : {}),
    position: position.vec,
    radius: radius.value,
    ratio: ratio.value,
  };
  if (mode === '2d') {
    const angle = parseFinite(record.angle ?? 0, 'angle');
    if (!angle.ok) return angle;
    object.angle = angle.value;
  } else {
    const quat = parseQuaternion(record.quaternion);
    if (!quat.ok) return quat;
    object.quaternion = quat.quat;
  }
  return { ok: true, object };
}

function parseLight(
  record: Record<string, unknown> & { id: string },
  dim: 2 | 3,
): SceneParseFailure | { ok: true; object: SceneLightObject } {
  const position = parseVec(record.position, dim, 'position');
  if (!position.ok) return position;
  const aim = parseVec(record.aim, dim, 'aim');
  if (!aim.ok) return aim;
  const intensity = parseFinite(record.intensity, 'intensity');
  if (!intensity.ok) return intensity;
  const cone = parseFinite(record.cone, 'cone');
  if (!cone.ok) return cone;
  const color = parseVec(record.color, 3, 'color');
  if (!color.ok) return color;
  const lightKind =
    record.lightKind === 'point' || record.lightKind === 'spot' || record.lightKind === 'neon' || record.lightKind === 'led'
      ? record.lightKind
      : null;
  if (!lightKind) return fail('invalid-json', 'lightKind');
  return {
    ok: true,
    object: {
      kind: 'light',
      id: record.id,
      position: position.vec,
      lightKind,
      intensity: intensity.value,
      aim: aim.vec,
      cone: cone.value,
      color: color.vec as readonly [number, number, number],
    },
  };
}

function parseTank(raw: unknown, mode: SceneMode): SceneParseFailure | { ok: true; tank: SceneTank } {
  if (raw === undefined) return { ok: true, tank: defaultTank(mode) };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('invalid-json', 'tank');
  const record = raw as Record<string, unknown>;
  if (mode === '2d') {
    if (record.kind !== undefined && record.kind !== '2d') return fail('mode-mismatch', 'tank');
    const width = parseFinite(record.width, 'tank.width');
    if (!width.ok) return width;
    const height = parseFinite(record.height, 'tank.height');
    if (!height.ok) return height;
    const centerX = parseFinite(record.centerX, 'tank.centerX');
    if (!centerX.ok) return centerX;
    return { ok: true, tank: { kind: '2d', width: width.value, height: height.value, centerX: centerX.value } };
  }
  if (record.kind !== undefined && record.kind !== '3d') return fail('mode-mismatch', 'tank');
  const min = parseVec(record.min, 3, 'tank.min');
  if (!min.ok) return min;
  const max = parseVec(record.max, 3, 'tank.max');
  if (!max.ok) return max;
  return { ok: true, tank: { kind: '3d', min: min.vec as Vec3, max: max.vec as Vec3 } };
}

function parseCamera(raw: unknown, mode: SceneMode): SceneParseFailure | { ok: true; camera: SceneCamera } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('invalid-json', 'camera');
  const record = raw as Record<string, unknown>;
  if (mode === '2d') {
    const zoom = parseFinite(record.zoom, 'camera.zoom');
    if (!zoom.ok) return zoom;
    const cx = parseFinite(record.cx, 'camera.cx');
    if (!cx.ok) return cx;
    const cy = parseFinite(record.cy, 'camera.cy');
    if (!cy.ok) return cy;
    const panX = parseFinite(record.panX, 'camera.panX');
    if (!panX.ok) return panX;
    const panY = parseFinite(record.panY, 'camera.panY');
    if (!panY.ok) return panY;
    return {
      ok: true,
      camera: { kind: '2d', zoom: zoom.value, cx: cx.value, cy: cy.value, panX: panX.value, panY: panY.value },
    };
  }
  const fields = ['yaw', 'pitch', 'dist', 'tx', 'ty', 'tz', 'fx', 'fy', 'fz'] as const;
  const nums: Record<string, number> = {};
  for (const field of fields) {
    const parsed = parseFinite(record[field], `camera.${field}`);
    if (!parsed.ok) return parsed;
    nums[field] = parsed.value;
  }
  return {
    ok: true,
    camera: {
      kind: '3d',
      yaw: nums.yaw,
      pitch: nums.pitch,
      dist: nums.dist,
      tx: nums.tx,
      ty: nums.ty,
      tz: nums.tz,
      fly: !!record.fly,
      fx: nums.fx,
      fy: nums.fy,
      fz: nums.fz,
    },
  };
}

function parseSimulation(raw: unknown, mode: SceneMode): SceneParseFailure | { ok: true; simulation: SceneSimulation } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('invalid-json', 'simulation');
  const record = raw as Record<string, unknown>;
  const simulation: SceneSimulation = {};
  if (record.particleCount !== undefined) {
    const cap = mode === '2d' ? CAP2D_MAX : CAP3D_MAX;
    const parsed = parseFinite(record.particleCount, 'particleCount');
    if (!parsed.ok) return parsed;
    if (!Number.isInteger(parsed.value) || parsed.value < 1 || parsed.value > cap) {
      return fail('non-finite', 'particleCount hors bornes');
    }
    simulation.particleCount = parsed.value;
  }
  if (record.gravity !== undefined) {
    const parsed = parseFinite(record.gravity, 'gravity');
    if (!parsed.ok) return parsed;
    simulation.gravity = parsed.value;
  }
  if (record.waterFill !== undefined) {
    const parsed = parseFinite(record.waterFill, 'waterFill');
    if (!parsed.ok) return parsed;
    simulation.waterFill = parsed.value;
  }
  return { ok: true, simulation };
}

function parseQuaternion(raw: unknown): SceneParseFailure | { ok: true; quat: Quat } {
  if (!Array.isArray(raw) || raw.length !== 4) return fail('invalid-quaternion', 'quaternion');
  if (!raw.every(value => typeof value === 'number' && Number.isFinite(value))) {
    return fail('non-finite', 'quaternion');
  }
  if (!(quaternionNorm(raw) > 1e-12)) return fail('invalid-quaternion', 'norme nulle');
  return { ok: true, quat: canonicalizeQuaternion(raw as number[]) };
}

function parseVec(raw: unknown, dim: 2 | 3, label: string): SceneParseFailure | { ok: true; vec: Vec2 | Vec3 } {
  if (!Array.isArray(raw) || raw.length !== dim) return fail('invalid-json', label);
  if (!raw.every(value => typeof value === 'number')) return fail('invalid-json', label);
  if (!raw.every(Number.isFinite)) return fail('non-finite', label);
  return { ok: true, vec: (dim === 2 ? [raw[0], raw[1]] : [raw[0], raw[1], raw[2]]) as Vec2 | Vec3 };
}

function parseFinite(raw: unknown, label: string): SceneParseFailure | { ok: true; value: number } {
  if (typeof raw !== 'number') return fail('invalid-json', label);
  if (!Number.isFinite(raw)) return fail('non-finite', label);
  return { ok: true, value: raw };
}

function parseSeed(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 0xffffffff) return null;
  return raw;
}

function parseTitle(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.length > MAX_SCENE_TITLE) return null;
  return raw;
}

function parseAmbiance(raw: unknown): 'midi' | 'nuit' | undefined {
  if (raw === 'midi' || raw === 'nuit') return raw;
  return undefined;
}

function parseMode(raw: unknown): SceneMode | null {
  if (raw === '2d' || raw === '3d' || raw === 'flex') return raw;
  return null;
}

function looksLikeLegacyScene(record: Record<string, unknown>): boolean {
  return Array.isArray(record.bodies) || Array.isArray(record.rocks) || Array.isArray(record.lights);
}

function classifyJsonFailure(raw: string): SceneErrorCode {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'truncated';
  return 'invalid-json';
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function vecFromLegacy(record: Record<string, unknown>, dim: 2 | 3): number[] {
  const x = finiteNumber(record.x);
  const y = finiteNumber(record.y);
  if (dim === 2) return [x, y];
  return [x, y, finiteNumber(record.z)];
}

function paddedPosition(position: readonly number[]): [number, number, number] {
  return [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
}

function toAssetSet(known: ParseSceneOptions['knownAssets']): ReadonlySet<string> {
  if (!known) return CATALOG_IDS;
  return known instanceof Set ? known : new Set(known);
}

function canonicalizeDocument(doc: SceneDocument): SceneDocument {
  return {
    ...doc,
    objects: doc.objects.map(object => {
      if (isSceneBody(object) && object.quaternion) {
        return { ...object, quaternion: canonicalizeQuaternion(object.quaternion) };
      }
      return object;
    }),
  };
}

function fail(code: SceneErrorCode, message: string): SceneParseFailure {
  return { ok: false, code, message };
}
