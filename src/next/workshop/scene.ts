import { params } from '../params';
import { normalizeValue } from '../params/validation';
import type { ParamValues } from '../params/types';
import type { Vec3 } from '../contracts';

export type ObjectKind = 'duck' | 'box' | 'ball';
export type ObjectMaterial = 'wood' | 'steel' | 'rubber';
export interface MockObject { readonly id: string; readonly kind: ObjectKind; readonly material: ObjectMaterial; readonly positionMetres: Vec3 }
/** A UI composition, deliberately separate from SceneDoc3 and exact solver snapshots (RF-14/44). */
export interface MockScene {
  readonly schema: 'water2d.ui-composition'; readonly version: 1; readonly id: string; readonly title: string;
  readonly seed: number; readonly parameters: ParamValues; readonly objects: readonly MockObject[];
}
export const WORKSHOP_PARAMETER_IDS = ['tank.water', 'quality.preset', 'prototype.brushRadius', 'prototype.impulse'] as const;
export const MAX_OBJECTS = 32;
export const boundedPosition = (x: number, y: number): Vec3 => [Math.max(0.15, Math.min(3.85, x)), Math.max(0.15, Math.min(1.85, y)), 0];
export const waterHeight = (scene: MockScene) => 1.3 * (scene.parameters['tank.water'] as number) / 100;
export function freezeScene(scene: MockScene): MockScene {
  return Object.freeze({ ...scene, parameters: Object.freeze({ ...scene.parameters }),
    objects: Object.freeze(scene.objects.map(object => Object.freeze({ ...object, positionMetres: Object.freeze([...object.positionMetres]) as Vec3 }))) });
}
export function createScene(id: string, title = 'Mon bassin'): MockScene {
  return freezeScene({ schema: 'water2d.ui-composition', version: 1, id, title, seed: 41,
    parameters: { ...Object.fromEntries(WORKSHOP_PARAMETER_IDS.map(key => [key, params.defaults[key]])), 'tank.water': 70 },
    objects: [{ id: `${id}-duck`, kind: 'duck', material: 'rubber', positionMetres: [2.5, 0.98, 0] }] });
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export function parseScene(value: unknown): MockScene {
  if (!record(value) || value.schema !== 'water2d.ui-composition' || value.version !== 1
    || typeof value.id !== 'string' || !/^[\w-]{1,96}$/.test(value.id) || typeof value.title !== 'string' || !value.title.trim() || value.title.length > 64
    || !Number.isSafeInteger(value.seed) || Number(value.seed) < 0 || Number(value.seed) > 0xffffffff || !record(value.parameters)
    || Object.keys(value.parameters).length !== WORKSHOP_PARAMETER_IDS.length || !Array.isArray(value.objects) || value.objects.length > MAX_OBJECTS) throw Error('Invalid prototype composition');
  const sourceParameters = value.parameters;
  const parameters = Object.fromEntries(WORKSHOP_PARAMETER_IDS.map(id => {
    const applied = normalizeValue(params.get(id), sourceParameters[id]);
    if (applied !== sourceParameters[id]) throw Error(`Noncanonical parameter ${id}`);
    return [id, applied];
  }));
  const objects: MockObject[] = Array.from(value.objects).map(object => {
    if (!record(object) || typeof object.id !== 'string' || !/^[\w-]{1,96}$/.test(object.id)
      || typeof object.kind !== 'string' || !['duck', 'box', 'ball'].includes(object.kind) || typeof object.material !== 'string' || !['wood', 'steel', 'rubber'].includes(object.material)
      || !Array.isArray(object.positionMetres) || object.positionMetres.length !== 3
      || !Array.from(object.positionMetres).every(component => typeof component === 'number' && Number.isFinite(component))
      || object.positionMetres[0] < 0.15 || object.positionMetres[0] > 3.85 || object.positionMetres[1] < 0.15 || object.positionMetres[1] > 1.85
      || object.positionMetres[2] !== 0) throw Error('Invalid prototype object');
    return { id: object.id, kind: object.kind as ObjectKind, material: object.material as ObjectMaterial, positionMetres: object.positionMetres as unknown as Vec3 };
  });
  if (new Set(objects.map(object => object.id)).size !== objects.length) throw Error('Duplicate prototype object IDs');
  return freezeScene({ schema: 'water2d.ui-composition', version: 1, id: value.id, title: value.title.trim(), seed: Number(value.seed), parameters, objects });
}
