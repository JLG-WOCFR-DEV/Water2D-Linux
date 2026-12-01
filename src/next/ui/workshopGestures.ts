import type { Vec2 } from '../contracts/common';

/** One gesture per pointer, chosen from where it starts: no tool to pick first (phase 3). */
export type Gesture = 'stir' | 'grab' | 'orbit';

export interface GestureInput {
  /** Mouse button of the pointer down (2 = secondary). */
  readonly button: number;
  readonly shiftKey: boolean;
  /** An object lies under the pointer. */
  readonly overBody: boolean;
  /** The pointer ray enters the tank. */
  readonly overTank: boolean;
}

/** Secondary button or Shift turns the view; an object is grabbed; the tank is stirred; anything else turns the view. */
export function gestureFor(input: GestureInput): Gesture {
  if (input.button === 2 || input.shiftKey) return 'orbit';
  if (input.overBody) return 'grab';
  return input.overTank ? 'stir' : 'orbit';
}

/**
 * Two fingers: the change of their spacing zooms (factor applied to the camera distance, below 1 when spreading),
 * the move of their midpoint turns the view. Degenerate spacings leave the zoom unchanged.
 */
export function pinchStep(
  previous: readonly [Vec2, Vec2],
  next: readonly [Vec2, Vec2],
): { readonly zoom: number; readonly pan: Vec2 } {
  const spacing = (pair: readonly [Vec2, Vec2]) =>
    Math.hypot(pair[0][0] - pair[1][0], pair[0][1] - pair[1][1]);
  const middle = (pair: readonly [Vec2, Vec2]): Vec2 => [
    (pair[0][0] + pair[1][0]) / 2,
    (pair[0][1] + pair[1][1]) / 2,
  ];
  const before = spacing(previous),
    after = spacing(next);
  const zoom = before > 4 && after > 4 ? Math.min(1.5, Math.max(0.67, before / after)) : 1;
  const [x0, y0] = middle(previous),
    [x1, y1] = middle(next);
  return { zoom, pan: [x1 - x0, y1 - y0] };
}
