import type { EditHistory } from './editHistory';
import { type EditCommand, type SceneVec } from './sceneCommands';
import type { SceneDocument, SceneObject } from './sceneDocument';

export { DUPLICATE_SHIFT_2D, DUPLICATE_SHIFT_3D, shiftedDuplicateObject } from './sceneCommands';

export type EditHistorySnapshot = {
  undo: number;
  redo: number;
  selectedId: string | null;
};

export function posesEqual(a: SceneVec, b: SceneVec, eps = 1e-4): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs((a[i] ?? 0) - (b[i] ?? 0)) > eps) return false;
  }
  return true;
}

export function copyPose(position: SceneVec): SceneVec {
  return position.length >= 3
    ? [position[0], position[1], position[2] ?? 0]
    : [position[0], position[1]];
}

export function modifySnapshot(object: SceneObject): Partial<SceneObject> {
  if (object.kind === 'rock') return { radius: object.radius };
  if (object.kind === 'light') {
    return {
      intensity: object.intensity,
      cone: object.cone,
      lightKind: object.lightKind,
      color: object.color,
      aim: object.aim,
    };
  }
  return { ratio: object.ratio, radius: object.radius };
}

export function objectById(doc: SceneDocument, id: string): SceneObject | undefined {
  return doc.objects.find(object => object.id === id);
}

export function selectionAfterUndo(cmd: EditCommand, _selectedId: string | null): string | null {
  switch (cmd.type) {
    case 'add': return null;
    case 'remove': return cmd.object.id;
    case 'duplicate': return cmd.sourceId;
    case 'import': return null;
    case 'move':
    case 'rotate':
    case 'modify':
      return cmd.id;
  }
}

export function selectionAfterRedo(cmd: EditCommand, _selectedId: string | null): string | null {
  switch (cmd.type) {
    case 'add': return cmd.object.id;
    case 'remove': return null;
    case 'duplicate': return cmd.object.id;
    case 'import': return null;
    case 'move':
    case 'rotate':
    case 'modify':
      return cmd.id;
  }
}

export function syncEditChrome(
  history: Pick<EditHistory, 'canUndo' | 'canRedo'>,
  canDuplicate: boolean,
): void {
  if (typeof document === 'undefined') return;
  const undo = document.getElementById('o_undo') as HTMLButtonElement | null;
  const redo = document.getElementById('o_redo') as HTMLButtonElement | null;
  const dup = document.getElementById('insp_dup') as HTMLButtonElement | null;
  if (undo) undo.disabled = !history.canUndo;
  if (redo) redo.disabled = !history.canRedo;
  if (dup) dup.disabled = !canDuplicate;
}

export function bindEditControls(
  handlers: { undo: () => void; redo: () => void; duplicate: () => void },
  signal?: AbortSignal,
): void {
  if (typeof document === 'undefined') return;
  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  document.getElementById('o_undo')?.addEventListener('click', handlers.undo, opts);
  document.getElementById('o_redo')?.addEventListener('click', handlers.redo, opts);
  document.getElementById('insp_dup')?.addEventListener('click', handlers.duplicate, opts);
}

export function historySnapshot(history: Pick<EditHistory, 'undoCount' | 'redoCount'>, selectedId: string | null): EditHistorySnapshot {
  return { undo: history.undoCount, redo: history.redoCount, selectedId };
}
