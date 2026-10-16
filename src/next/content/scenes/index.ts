import { params } from '../../params';
import { validateSceneDoc4 } from '../../scene-v2/codec';
import type { SceneDoc4 } from '../../scene-v2/types';
import boisPierreJson from './bois-pierre.json';
import calmeJson from './calme.json';
import canardJson from './canard.json';
import grandSplashJson from './grand-splash.json';
import lacherBalleJson from './lacher-balle.json';
import vaguesJson from './vagues.json';
import graviteLunaireJson from './gravite-lunaire.json';
import graviteInverseeJson from './gravite-inversee.json';
import planeteEauJson from './planete-eau.json';

export const GATE_SCENE_IDS = [
  'calme',
  'lacher-balle',
  'bois-pierre',
  'vagues',
  'grand-splash',
  'canard',
] as const;

export type GateSceneId = typeof GATE_SCENE_IDS[number];

function validatedScene(id: string, value: unknown, tranche: 'T1' | 'T2' = 'T1'): SceneDoc4 {
  const result = validateSceneDoc4(value, params);
  if (!result.ok) throw new Error(`Invalid ${tranche} scene "${id}": ${result.detail}`);
  if (result.value.id !== id) throw new Error(`Invalid ${tranche} scene "${id}": document id is "${result.value.id}"`);
  return result.value;
}

// The duck's 350 kg/m³ density is an approximate gameplay parameter; no reliable hollow-duck source is available.
export const T1_SCENES: Readonly<Record<GateSceneId, SceneDoc4>> = Object.freeze({
  calme: validatedScene('calme', calmeJson),
  'lacher-balle': validatedScene('lacher-balle', lacherBalleJson),
  'bois-pierre': validatedScene('bois-pierre', boisPierreJson),
  vagues: validatedScene('vagues', vaguesJson),
  'grand-splash': validatedScene('grand-splash', grandSplashJson),
  canard: validatedScene('canard', canardJson),
});

export const T2_SCENE_IDS = ['gravite-lunaire', 'gravite-inversee', 'planete-eau'] as const;
export type T2SceneId = typeof T2_SCENE_IDS[number];
export const T2_SCENES: Readonly<Record<T2SceneId, SceneDoc4>> = Object.freeze({
  'gravite-lunaire': validatedScene('gravite-lunaire', graviteLunaireJson, 'T2'),
  'gravite-inversee': validatedScene('gravite-inversee', graviteInverseeJson, 'T2'),
  'planete-eau': validatedScene('planete-eau', planeteEauJson, 'T2'),
});

/** Authored scene lookup only; the caller owns the fallback for unknown experience scenes. */
export function sceneById(id: string): SceneDoc4 | undefined {
  if (Object.hasOwn(T1_SCENES, id)) return T1_SCENES[id as GateSceneId];
  return Object.hasOwn(T2_SCENES, id) ? T2_SCENES[id as T2SceneId] : undefined;
}
