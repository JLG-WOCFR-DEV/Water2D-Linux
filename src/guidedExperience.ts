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

/** Densités C5 : flotteur 0,45 vs dense 2,8. Pas une mesure SI. */
export const GUIDED_FLOAT_RATIO = 0.45;
export const GUIDED_SINK_RATIO = 2.8;
export const GUIDED_SEED = DEFAULT_SCENE_SEED;
export const GUIDED_GAP_WIDTH = 120;

export type GuidedExperienceId = 'float' | 'dam' | 'waves';
export type GuidedActionId =
  | 'invert-density'
  | 'reset-water'
  | 'restart'
  | 'open-gap'
  | 'open-tap'
  | 'pulse-stir';

export type Tank2D = { L: number; R: number; top: number; floor: number };

export type GuidedAction = {
  id: GuidedActionId;
  label: string;
};

export type GuidedRuntimeState = {
  holeW: number;
  holeX: number;
  tapOn: boolean;
};

export type GuidedExperience = {
  id: GuidedExperienceId;
  mode: '2d';
  title: string;
  homeBlurb: string;
  cta: string;
  objective: string;
  actions: readonly GuidedAction[];
  runtime: GuidedRuntimeState;
};

const EXPERIENCES: Record<GuidedExperienceId, GuidedExperience> = {
  float: {
    id: 'float',
    mode: '2d',
    title: 'Flotte ou coule',
    homeBlurb: 'Deux objets, deux densités. Voyez lequel reste plus haut.',
    cta: 'Ouvrir Flotte ou coule',
    objective: 'Voyez lequel reste plus haut : le plus léger ou le plus dense.',
    actions: [
      { id: 'invert-density', label: 'Inverser les densités' },
      { id: 'reset-water', label: 'Réinitialiser l’eau' },
      { id: 'restart', label: 'Recommencer' },
    ],
    runtime: { holeW: 0, holeX: 0.5, tapOn: false },
  },
  dam: {
    id: 'dam',
    mode: '2d',
    title: 'Barrage et écoulement',
    homeBlurb: 'Retenez l’eau, puis ouvrez un passage.',
    cta: 'Ouvrir Barrage et écoulement',
    objective: 'Retenez l’eau, puis ouvrez un passage.',
    actions: [
      { id: 'open-gap', label: 'Ouvrir un passage' },
      { id: 'open-tap', label: 'Ouvrir le robinet' },
      { id: 'restart', label: 'Recommencer' },
    ],
    runtime: { holeW: 0, holeX: 0.5, tapOn: false },
  },
  waves: {
    id: 'waves',
    mode: '2d',
    title: 'Vagues et obstacle',
    homeBlurb: 'Agitez l’eau et voyez comment un obstacle la dévie.',
    cta: 'Ouvrir Vagues et obstacle',
    objective: 'Agitez l’eau et voyez comment un obstacle la dévie.',
    actions: [
      { id: 'pulse-stir', label: 'Agiter une fois' },
      { id: 'reset-water', label: 'Réinitialiser l’eau' },
      { id: 'restart', label: 'Recommencer' },
    ],
    runtime: { holeW: 0, holeX: 0.5, tapOn: false },
  },
};

const GUIDED_IDS: readonly GuidedExperienceId[] = ['float', 'dam', 'waves'];

export function isGuidedExperienceId(value: string | null | undefined): value is GuidedExperienceId {
  return value === 'float' || value === 'dam' || value === 'waves';
}

export function parseGuidedExperienceId(search: string): GuidedExperienceId | null {
  const q = search.startsWith('?') ? search.slice(1) : search;
  const raw = new URLSearchParams(q).get('experience');
  return isGuidedExperienceId(raw) ? raw : null;
}

export function guidedExperience(id: GuidedExperienceId): GuidedExperience {
  return EXPERIENCES[id];
}

export function allGuidedExperiences(): GuidedExperience[] {
  return GUIDED_IDS.map(id => EXPERIENCES[id]);
}

export function guidedExperienceUrl(id: GuidedExperienceId): string {
  return `?experience=${id}`;
}

export function workshopUrlFromGuided(): string {
  return '?mode=2d';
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

export function buildGuidedSceneDocument(id: GuidedExperienceId, tank: Tank2D): SceneDocument {
  const spec = EXPERIENCES[id];
  const objects: SceneObject[] = [];
  if (id === 'float') {
    objects.push({
      kind: 'duck',
      id: 'body-light',
      asset: 'duck',
      position: [tankX(tank, 0.34), nearTop(tank, 26)],
      radius: 26,
      ratio: GUIDED_FLOAT_RATIO,
      angle: 0,
    });
    objects.push({
      kind: 'ball',
      id: 'body-heavy',
      position: [tankX(tank, 0.66), nearTop(tank, 26)],
      radius: 26,
      ratio: GUIDED_SINK_RATIO,
      angle: 0,
    });
  } else if (id === 'dam') {
    const r = 42;
    const y = floorY(tank, r);
    objects.push(
      { kind: 'rock', id: 'rock-1', position: [tankX(tank, 0.40), y], radius: r },
      { kind: 'rock', id: 'rock-2', position: [tankX(tank, 0.50), y], radius: r },
      { kind: 'rock', id: 'rock-3', position: [tankX(tank, 0.60), y], radius: r },
    );
  } else {
    const r = 48;
    objects.push({
      kind: 'rock',
      id: 'rock-1',
      position: [tankX(tank, 0.62), floorY(tank, r)],
      radius: r,
    });
  }
  const title = spec.title.slice(0, MAX_SCENE_TITLE);
  return {
    schema: SCENE_SCHEMA,
    version: SCENE_VERSION,
    units: SCENE_UNITS,
    mode: '2d',
    id: `guided-${id}`,
    title,
    seed: GUIDED_SEED,
    tank: defaultTank('2d'),
    objects,
    ...(id === 'dam' ? { simulation: { waterFill: 0.68 } } : {}),
  };
}

const OVERCLAIM = /newton|archim[eè]de|scientifique|mesure exacte|kg\/m|pascal/i;

export function guidedCopyIsHonest(text: string): boolean {
  return !OVERCLAIM.test(text);
}
