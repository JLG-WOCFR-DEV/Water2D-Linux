import { applyCommand, invertCommand, type EditCommand, type MoveCommand } from './sceneCommands';
import { utf8Bytes, type SceneDocument } from './sceneDocument';

export const MAX_HISTORY_ENTRIES = 100;
export const MAX_HISTORY_BYTES = 1_500_000;

export type EditHistoryLimits = {
  maxEntries: number;
  maxBytes: number;
};

type HistoryEntry = {
  command: EditCommand;
  bytes: number;
};

/**
 * Journal d’édition borné. Le temps physique, Pause et le robinet n’appellent pas `push`.
 * Un glisser : `beginCoalesce('move:'+id)` … `push(move)` … `endCoalesce()`.
 */
export class EditHistory {
  readonly limits: EditHistoryLimits;
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private coalesceKey: string | null = null;
  private bytes = 0;

  constructor(limits: Partial<EditHistoryLimits> = {}) {
    this.limits = {
      maxEntries: limits.maxEntries ?? MAX_HISTORY_ENTRIES,
      maxBytes: limits.maxBytes ?? MAX_HISTORY_BYTES,
    };
  }

  get undoCount(): number { return this.undoStack.length; }
  get redoCount(): number { return this.redoStack.length; }
  get byteSize(): number { return this.bytes; }
  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }

  beginCoalesce(key: string): void {
    this.coalesceKey = key;
  }

  endCoalesce(): void {
    this.coalesceKey = null;
  }

  push(command: EditCommand): void {
    this.redoStack = [];
    const coalesced = this.tryCoalesce(command);
    if (coalesced) return;
    const entry = wrap(command);
    this.undoStack.push(entry);
    this.bytes += entry.bytes;
    this.evict();
  }

  undo(doc: SceneDocument): SceneDocument | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.bytes -= entry.bytes;
    const inverted = invertCommand(entry.command);
    this.redoStack.push(entry);
    this.coalesceKey = null;
    return applyCommand(doc, inverted);
  }

  redo(doc: SceneDocument): SceneDocument | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    this.bytes += entry.bytes;
    this.coalesceKey = null;
    this.evict();
    return applyCommand(doc, entry.command);
  }

  private tryCoalesce(command: EditCommand): boolean {
    if (!this.coalesceKey || this.undoStack.length === 0) return false;
    const last = this.undoStack[this.undoStack.length - 1];
    if (!last || command.type !== 'move' || last.command.type !== 'move') return false;
    if (this.coalesceKey !== `move:${command.id}` || last.command.id !== command.id) return false;
    const merged: MoveCommand = { type: 'move', id: command.id, from: last.command.from, to: command.to };
    const next = wrap(merged);
    this.bytes += next.bytes - last.bytes;
    this.undoStack[this.undoStack.length - 1] = next;
    this.evict();
    return true;
  }

  private evict(): void {
    while (
      this.undoStack.length > this.limits.maxEntries
      || (this.bytes > this.limits.maxBytes && this.undoStack.length > 1)
    ) {
      const dropped = this.undoStack.shift();
      if (!dropped) break;
      this.bytes -= dropped.bytes;
    }
    if (this.bytes > this.limits.maxBytes && this.undoStack.length === 1) {
      // une commande plus grosse que le plafond reste seule
    }
  }
}

function wrap(command: EditCommand): HistoryEntry {
  return { command, bytes: utf8Bytes(JSON.stringify(command)) };
}
