import { say } from './state';
import type { MockObject, ObjectKind, ObjectMaterial } from '../workshop/scene';

export const actions = {
  save: ['Enregistrer', 'Save'], library: ['Retrouver une composition', 'Find a composition'], fresh: ['Nouveau bassin', 'New tank'],
  undo: ['Annuler', 'Undo'], redo: ['Rétablir', 'Redo'], palette: ['Commandes', 'Commands'], preferences: ['Préférences', 'Preferences'],
} as const;
export type ActionId = keyof typeof actions;
export const actionKeywords: Record<ActionId, string> = {
  save: 'sauvegarder enregistrer save', library: 'bibliothèque library retrouver find', fresh: 'nouveau new',
  undo: 'annuler undo', redo: 'rétablir redo', palette: 'commandes commands', preferences: 'réglages settings préférences preferences',
};
export const actionLabel = (id: ActionId) => say(actions[id][0], actions[id][1]);
export const objectName = (kind: ObjectKind) => say({ duck: 'Canard', box: 'Cube', ball: 'Balle' }[kind], { duck: 'Duck', box: 'Cube', ball: 'Ball' }[kind]);
export const materialName = (material: ObjectMaterial) => say({ wood: 'Bois', steel: 'Acier', rubber: 'Caoutchouc' }[material], { wood: 'Wood', steel: 'Steel', rubber: 'Rubber' }[material]);
export const objectLabel = (object: MockObject, index: number) => `${objectName(object.kind)} ${index + 1}`;
