import { MAX_BODIES, MAX_LIGHTS, MAX_ROCKS } from './renderSafety';
import {
  canonicalizeQuaternion,
  isValidObjectId,
  objectIds,
  type Quat,
  type SceneBodyObject,
  type SceneDocument,
  type SceneObject,
  type SceneObjectKind,
  type Vec2,
  type Vec3,
} from './sceneDocument';

export type SceneVec = Vec2 | Vec3;

export const DUPLICATE_SHIFT_2D = 24;
export const DUPLICATE_SHIFT_3D = 36;

export function shiftedDuplicateObject(source: SceneObject, newId: string, mode: SceneDocument['mode']): SceneObject {
  const shift = mode === '2d' ? DUPLICATE_SHIFT_2D : DUPLICATE_SHIFT_3D;
  const p = source.position;
  const position: SceneVec = p.length >= 3
    ? [p[0] + shift, p[1], (p[2] ?? 0) + shift]
    : [p[0] + shift, p[1]];
  return { ...source, id: newId, position };
}

export type AddCommand = { type: 'add'; object: SceneObject };
export type RemoveCommand = { type: 'remove'; object: SceneObject };
export type MoveCommand = { type: 'move'; id: string; from: SceneVec; to: SceneVec };
export type RotateCommand =
  | { type: 'rotate'; id: string; from: number; to: number }
  | { type: 'rotate'; id: string; from: Quat; to: Quat };
export type DuplicateCommand = { type: 'duplicate'; sourceId: string; object: SceneObject };
export type ModifyCommand = { type: 'modify'; id: string; from: Partial<SceneObject>; to: Partial<SceneObject> };
export type ImportCommand = { type: 'import'; from: SceneDocument; to: SceneDocument; restoreCamera?: boolean };

export type EditCommand =
  | AddCommand
  | RemoveCommand
  | MoveCommand
  | RotateCommand
  | DuplicateCommand
  | ModifyCommand
  | ImportCommand;

export class SceneCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneCommandError';
  }
}

export function idPrefix(kind: SceneObjectKind): 'body' | 'rock' | 'light' {
  if (kind === 'ball' || kind === 'duck') return 'body';
  return kind;
}

export function allocateObjectId(kind: SceneObjectKind, used: Iterable<string>): string {
  const taken = used instanceof Set ? used : new Set(used);
  const prefix = idPrefix(kind);
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

export function invertCommand(cmd: EditCommand): EditCommand {
  switch (cmd.type) {
    case 'add': return { type: 'remove', object: cmd.object };
    case 'remove': return { type: 'add', object: cmd.object };
    case 'move': return { type: 'move', id: cmd.id, from: cmd.to, to: cmd.from };
    case 'rotate': return { type: 'rotate', id: cmd.id, from: cmd.to, to: cmd.from } as RotateCommand;
    case 'duplicate': return { type: 'remove', object: cmd.object };
    case 'modify': return { type: 'modify', id: cmd.id, from: cmd.to, to: cmd.from };
    case 'import': return { type: 'import', from: cmd.to, to: cmd.from, restoreCamera: cmd.restoreCamera };
  }
}

export function applyCommand(doc: SceneDocument, cmd: EditCommand): SceneDocument {
  switch (cmd.type) {
    case 'add':
      return insertObject(doc, cmd.object);
    case 'remove':
      return removeObject(doc, cmd.object.id);
    case 'move':
      return patchObject(doc, cmd.id, object => ({ ...object, position: cmd.to }));
    case 'rotate':
      return patchObject(doc, cmd.id, object => rotateObject(object, cmd.to));
    case 'duplicate':
      return insertObject(doc, cmd.object);
    case 'modify':
      return patchObject(doc, cmd.id, object => modifyObject(object, cmd.to));
    case 'import':
      if (cmd.to.mode !== doc.mode) throw new SceneCommandError('mode-mismatch');
      return cmd.to;
  }
}

export function duplicateObjectInScene(doc: SceneDocument, sourceId: string): { document: SceneDocument; command: DuplicateCommand } {
  const source = findObject(doc, sourceId);
  if (!source) throw new SceneCommandError(`objet ${sourceId} introuvable`);
  const id = allocateObjectId(source.kind, objectIds(doc));
  const object = shiftedDuplicateObject(source, id, doc.mode);
  const command: DuplicateCommand = { type: 'duplicate', sourceId, object };
  return { document: applyCommand(doc, command), command };
}

function insertObject(doc: SceneDocument, object: SceneObject): SceneDocument {
  if (!isValidObjectId(object.id)) throw new SceneCommandError('invalid-id');
  if (objectIds(doc).has(object.id)) throw new SceneCommandError('duplicate-id');
  if (countKind(doc, object.kind) >= kindCap(object.kind)) throw new SceneCommandError('too-many-objects');
  if ((object.kind === 'ball' || object.kind === 'duck') && object.quaternion) {
    return { ...doc, objects: [...doc.objects, { ...object, quaternion: canonicalizeQuaternion(object.quaternion) }] };
  }
  return { ...doc, objects: [...doc.objects, object] };
}

function removeObject(doc: SceneDocument, id: string): SceneDocument {
  if (!doc.objects.some(object => object.id === id)) throw new SceneCommandError(`objet ${id} introuvable`);
  return { ...doc, objects: doc.objects.filter(object => object.id !== id) };
}

function patchObject(doc: SceneDocument, id: string, fn: (object: SceneObject) => SceneObject): SceneDocument {
  let found = false;
  const objects = doc.objects.map(object => {
    if (object.id !== id) return object;
    found = true;
    return fn(object);
  });
  if (!found) throw new SceneCommandError(`objet ${id} introuvable`);
  return { ...doc, objects };
}

function modifyObject(object: SceneObject, patch: Partial<SceneObject>): SceneObject {
  const next = { ...object, ...patch, id: object.id, kind: object.kind } as SceneObject;
  if ((next.kind === 'ball' || next.kind === 'duck') && next.quaternion) {
    return { ...next, quaternion: canonicalizeQuaternion(next.quaternion) };
  }
  return next;
}

function rotateObject(object: SceneObject, to: number | Quat): SceneObject {
  if (object.kind !== 'ball' && object.kind !== 'duck') throw new SceneCommandError('rotation hors corps');
  if (typeof to === 'number') return { ...object, angle: to };
  return { ...object, quaternion: canonicalizeQuaternion(to) };
}

function findObject(doc: SceneDocument, id: string): SceneObject | undefined {
  return doc.objects.find(object => object.id === id);
}

function kindCap(kind: SceneObjectKind): number {
  if (kind === 'rock') return MAX_ROCKS;
  if (kind === 'light') return MAX_LIGHTS;
  return MAX_BODIES;
}

function countKind(doc: SceneDocument, kind: SceneObjectKind): number {
  if (kind === 'rock' || kind === 'light') return doc.objects.filter(object => object.kind === kind).length;
  return doc.objects.filter(object => object.kind === 'ball' || object.kind === 'duck').length;
}

export function sampleBody(kind: 'ball' | 'duck', mode: SceneDocument['mode'], id: string): SceneBodyObject {
  const position = mode === '2d' ? [120, 80] as const : [0, 140, 0] as const;
  return {
    kind,
    id,
    ...(kind === 'duck' ? { asset: 'duck' as const } : {}),
    position,
    radius: kind === 'duck' ? 30 : 22,
    ratio: kind === 'duck' ? 0.68 : 0.82,
    ...(mode === '2d' ? { angle: 0 } : { quaternion: [0, 0, 0, 1] as const }),
  };
}
