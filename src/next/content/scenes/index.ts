import { params } from '../../params';
import { validateSceneDoc4 } from '../../scene-v2/codec';
import type { SceneDoc4 } from '../../scene-v2/types';
import boisPierreJson from './bois-pierre.json';
import calmeJson from './calme.json';
import canardJson from './canard.json';
import grandSplashJson from './grand-splash.json';
import lacherBalleJson from './lacher-balle.json';
import vaguesJson from './vagues.json';

export const GATE_SCENE_IDS = [
  'calme',
  'lacher-balle',
  'bois-pierre',
  'vagues',
  'grand-splash',
  'canard',
] as const;

export type GateSceneId = typeof GATE_SCENE_IDS[number];

function validatedScene(id: GateSceneId, value: unknown): SceneDoc4 {
  const result = validateSceneDoc4(value, params);
  if (!result.ok) throw new Error(`Invalid T1 scene "${id}": ${result.detail}`);
  if (result.value.id !== id) throw new Error(`Invalid T1 scene "${id}": document id is "${result.value.id}"`);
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
