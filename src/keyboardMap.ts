/**
 * Carte clavier G7. Les menus/aide/Échap de panneau restent dans panel.ts
 * (stopImmediatePropagation). Ici : scène, une fois les champs libres.
 */
export type KeyboardMode = '2d' | '3d';

export type KeyboardContext = {
  mode: KeyboardMode;
  swim: boolean;
  hasSelection: boolean;
  paused: boolean;
};

export type KeyboardAction =
  | { type: 'ignore' }
  | { type: 'stir'; dx: number; dy: number }
  | { type: 'place'; object: 'duck' | 'ball' | 'rock' | 'light' | 'pour' }
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'rotate'; delta: number }
  | { type: 'pan-view'; dx: number; dy: number }
  | { type: 'recenter' }
  | { type: 'focus' }
  | { type: 'hand' }
  | { type: 'clear-rocks' }
  | { type: 'drain' }
  | { type: 'delete' }
  | { type: 'escape' }
  | { type: 'swim-keys' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'duplicate' };

export const KEYBOARD_NUDGE = 12;
export const KEYBOARD_STIR_DELTA = 48;
export const KEYBOARD_ROTATE = 0.12;

export function resolveKeyboardAction(
  event: { code: string; repeat: boolean; shiftKey: boolean; metaKey?: boolean; ctrlKey?: boolean },
  ctx: KeyboardContext,
): KeyboardAction {
  const { code } = event;
  if (code === 'Escape') return { type: 'escape' };
  if (event.metaKey || event.ctrlKey) {
    if (code === 'KeyZ') return event.shiftKey ? { type: 'redo' } : { type: 'undo' };
    if (code === 'KeyY') return { type: 'redo' };
    if (code === 'KeyD') return ctx.hasSelection ? { type: 'duplicate' } : { type: 'ignore' };
    return { type: 'ignore' };
  }
  if (ctx.swim && code === 'KeyB') return { type: 'ignore' };
  if (ctx.swim && isSwimMoveCode(code)) return { type: 'swim-keys' };

  if (code === 'KeyG') return { type: 'stir', dx: KEYBOARD_STIR_DELTA, dy: 0 };
  if (code === 'KeyZ') return { type: 'recenter' };
  if (code === 'KeyT' && ctx.hasSelection) return { type: 'focus' };
  if (code === 'KeyH' && !event.repeat) return { type: 'hand' };
  if (code === 'KeyC') return { type: 'clear-rocks' };
  if (code === 'KeyV' && ctx.mode === '3d') return { type: 'drain' };
  if (code === 'Delete' || code === 'Backspace') return { type: 'delete' };

  if (code === 'KeyD') return { type: 'place', object: 'duck' };
  if (code === 'KeyB') return { type: 'place', object: 'ball' };
  if (code === 'KeyO') return { type: 'place', object: 'rock' };
  if (code === 'KeyL') return { type: 'place', object: 'light' };
  if (code === 'KeyP' && ctx.mode === '3d') return { type: 'place', object: 'pour' };

  const arrow = arrowDelta(code);
  if (arrow) {
    if (ctx.hasSelection && !ctx.swim) {
      if (event.shiftKey) return { type: 'rotate', delta: code === 'ArrowLeft' || code === 'ArrowUp' ? -KEYBOARD_ROTATE : KEYBOARD_ROTATE };
      return { type: 'nudge', dx: arrow.dx * KEYBOARD_NUDGE, dy: arrow.dy * KEYBOARD_NUDGE };
    }
    if (!ctx.swim) return { type: 'pan-view', dx: arrow.dx * 48, dy: arrow.dy * 48 };
  }
  return { type: 'ignore' };
}

export function isSwimMoveCode(code: string): boolean {
  return code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD'
    || code === 'KeyQ' || code === 'KeyE'
    || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight'
    || code === 'ShiftLeft' || code === 'ShiftRight';
}

function arrowDelta(code: string): { dx: number; dy: number } | null {
  if (code === 'ArrowLeft') return { dx: -1, dy: 0 };
  if (code === 'ArrowRight') return { dx: 1, dy: 0 };
  if (code === 'ArrowUp') return { dx: 0, dy: -1 };
  if (code === 'ArrowDown') return { dx: 0, dy: 1 };
  return null;
}
