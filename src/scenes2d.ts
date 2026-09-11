import {
  DEFAULT_SCENE_SEED,
  MAX_SCENE_TITLE,
  SCENE_SCHEMA,
  SCENE_UNITS,
  SCENE_VERSION,
  defaultTank,
  type SceneDocument,
  type SceneObject,
} from './sceneDocument';
import { GUIDED_FLOAT_RATIO, GUIDED_GAP_WIDTH } from './guidedExperience';

/** Identifiants d’atelier 2D. Distincts de `experience=` (G10) et de `ambiance=` (3D). */
export const SCENE2D_IDS = ['calm', 'flow'] as const;
export type Scene2dId = (typeof SCENE2D_IDS)[number];

export const SCENE2D_SEED = DEFAULT_SCENE_SEED;
/** Balle encore flottable : défaut sim 0,82, pas le dense C5 2,8. */
export const SCENE2D_BALL_RATIO = 0.82;
export const SCENE2D_FLOW_FILL = 0.7;
/** Même passage que le coach Barrage : l’eau s’écoule. */
export const SCENE2D_FLOW_GAP = GUIDED_GAP_WIDTH;
/** Calme : le robinet coule en continu ; un drain au fond évite le débordement (CPU : ~2 200–3 000 particules stables). */
export const SCENE2D_CALM_FILL = 0.6;
export const SCENE2D_CALM_DRAIN = 80;

export type Tank2D = { L: number; R: number; top: number; floor: number };

/** Look 2D : curseurs déjà exposés, valeurs sur leur pas. Distinct du soleil 3D (azimut, clé, fill). */
export type Look2D = {
  skyDay: number;
  skyWarmth: number;
  sun: number;
  spec: number;
  scatter: number;
  depthAbs: number;
  glitter: number;
  lightAz: number;
  lightEl: number;
};

export type Scene2dRuntime = {
  holeW: number;
  holeX: number;
  tapOn: boolean;
};

export type Scene2dSpec = {
  id: Scene2dId;
  documentId: string;
  title: string;
  runtime: Scene2dRuntime;
  look: Look2D;
};

/**
 * Coupe de jour froide (calme) vs coupe plus basse et chaude (écoulement).
 * Ce n’est pas midi/nuit 3D : pas d’azimut solaire 3D ni d’intensités clé/fill.
 */
const LOOKS: Record<Scene2dId, Look2D> = {
  calm: {
    skyDay: 0.9,
    skyWarmth: -0.2,
    sun: 0.5,
    spec: 0.55,
    scatter: 0.55,
    depthAbs: 0.018,
    glitter: 0.1,
    lightAz: 40,
    lightEl: 58,
  },
  flow: {
    skyDay: 0.6,
    skyWarmth: 0.2,
    sun: 0.3,
    spec: 0.7,
    scatter: 0.85,
    depthAbs: 0.022,
    glitter: 0.1,
    lightAz: 130,
    lightEl: 32,
  },
};

const SPECS: Record<Scene2dId, Scene2dSpec> = {
  calm: {
    id: 'calm',
    documentId: 'atelier-calm',
    title: 'Calme',
    runtime: { holeW: SCENE2D_CALM_DRAIN, holeX: 0.5, tapOn: true },
    look: LOOKS.calm,
  },
  flow: {
    id: 'flow',
    documentId: 'atelier-flow',
    title: 'Écoulement',
    runtime: { holeW: SCENE2D_FLOW_GAP, holeX: 0.5, tapOn: true },
    look: LOOKS.flow,
  },
};

export function isScene2dId(value: string | null | undefined): value is Scene2dId {
  return value === 'calm' || value === 'flow';
}

export function parseScene2dId(search: string): Scene2dId | null {
  const q = search.startsWith('?') ? search.slice(1) : search;
  const raw = new URLSearchParams(q).get('scene');
  return isScene2dId(raw) ? raw : null;
}

/** `experience=` G10 gagne : ce n’est plus un atelier 2D nommé. */
export function resolveWorkshopScene2d(search: string): Scene2dId | null {
  const q = search.startsWith('?') ? search.slice(1) : search;
  if (new URLSearchParams(q).get('experience')) return null;
  return parseScene2dId(q);
}

export function scene2d(id: Scene2dId): Scene2dSpec {
  return SPECS[id];
}

export function scene2dLook(id: Scene2dId): Look2D {
  return LOOKS[id];
}

export function inferScene2dId(doc: { id?: string } | null | undefined): Scene2dId | null {
  if (doc?.id === 'atelier-calm') return 'calm';
  if (doc?.id === 'atelier-flow') return 'flow';
  return null;
}

export function scene2dUrl(id: Scene2dId): string {
  return `?mode=2d&scene=${id}`;
}

export function replaceScene2dUrl(id: Scene2dId): void {
  if (typeof location === 'undefined' || typeof history === 'undefined') return;
  const url = new URL(location.href);
  url.searchParams.delete('experience');
  url.searchParams.set('mode', '2d');
  url.searchParams.set('scene', id);
  history.replaceState({}, '', url.pathname + url.search);
}

function tankX(tank: Tank2D, u: number): number {
  return tank.L + (tank.R - tank.L) * u;
}

function floorY(tank: Tank2D, radius: number): number {
  return tank.floor - radius - 2;
}

function nearTop(tank: Tank2D, radius: number): number {
  return tank.top + radius + 4;
}

export function buildScene2dDocument(id: Scene2dId, tank: Tank2D): SceneDocument {
  const spec = SPECS[id];
  const objects: SceneObject[] = [];
  if (id === 'calm') {
    objects.push({
      kind: 'duck',
      id: 'body-float',
      asset: 'duck',
      position: [tankX(tank, 0.32), nearTop(tank, 26)],
      radius: 26,
      ratio: GUIDED_FLOAT_RATIO,
      angle: 0,
    });
    objects.push({
      kind: 'ball',
      id: 'body-ball',
      position: [tankX(tank, 0.68), nearTop(tank, 26)],
      radius: 26,
      ratio: SCENE2D_BALL_RATIO,
      angle: 0,
    });
    objects.push({
      kind: 'light',
      id: 'light-1',
      position: [tankX(tank, 0.5), tank.top - 18],
      lightKind: 'spot',
      intensity: 1.05,
      aim: [0, 1],
      cone: 42,
      color: [1, 0.94, 0.82],
    });
  } else {
    const r = 42;
    const y = floorY(tank, r);
    objects.push(
      { kind: 'rock', id: 'rock-1', position: [tankX(tank, 0.4), y], radius: r },
      { kind: 'rock', id: 'rock-2', position: [tankX(tank, 0.5), y], radius: r },
      { kind: 'rock', id: 'rock-3', position: [tankX(tank, 0.6), y], radius: r },
    );
    objects.push({
      kind: 'light',
      id: 'light-1',
      position: [tank.L + 36, tank.top + 52],
      lightKind: 'spot',
      intensity: 1.35,
      aim: [1, 0.35],
      cone: 48,
      color: [0.42, 0.86, 1],
    });
  }
  return {
    schema: SCENE_SCHEMA,
    version: SCENE_VERSION,
    units: SCENE_UNITS,
    mode: '2d',
    id: spec.documentId,
    title: spec.title.slice(0, MAX_SCENE_TITLE),
    seed: SCENE2D_SEED,
    tank: defaultTank('2d'),
    objects,
    simulation: { waterFill: id === 'flow' ? SCENE2D_FLOW_FILL : SCENE2D_CALM_FILL },
  };
}
