/** U5: where the object callout sits next to its object, in canvas CSS pixels. Pure, so it is tested without a browser. */
export interface CalloutAnchor {
  readonly centre: readonly [number, number];
  readonly top: readonly [number, number];
  readonly bottom: readonly [number, number];
}
export interface CalloutPlacement {
  readonly x: number;
  readonly y: number;
  readonly side: 'above' | 'below' | 'right' | 'left';
  /** Along the top or bottom edge for `above`/`below`, from the box's left. */
  readonly tailX: number;
  /** Along the side edge for `right`/`left`, from the box's top. */
  readonly tailY: number;
}
export interface CalloutReserve {
  readonly top: number;
  readonly bottom: number;
}
export interface CalloutRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const GAP = 14,
  EDGE = 12,
  TAIL_INSET = 18,
  AVOID_GAP = 8,
  SIDE_GAP = 30,
  MIN_RADIUS = 32;

/**
 * Beside the object first (right, then left), level with it and clear of it, its tail pointing at it: the object and
 * the water around it stay in view (the user's choice of 8 December 2026; above, the box hid the tank's top). A panel to
 * `avoid` (the challenge card) rules a side out. Without room on either side (a phone), above the object when it fits
 * under the reserved top band (header), otherwise below it, never over the reserved bottom band (dock).
 */
export function calloutPlacement(
  anchor: CalloutAnchor,
  size: { readonly width: number; readonly height: number },
  canvas: { readonly width: number; readonly height: number },
  reserve: CalloutReserve,
  avoid?: CalloutRect | null,
): CalloutPlacement {
  const above = Math.min(anchor.top[1], anchor.bottom[1]) - GAP - size.height;
  const below = Math.max(anchor.top[1], anchor.bottom[1]) + GAP;
  const lowest = canvas.height - reserve.bottom - size.height;
  let side: CalloutPlacement['side'] = 'above',
    y = above;
  if (above < reserve.top) {
    side = 'below';
    y = below;
    // Neither fits: take the side with more room, clamped into the free band.
    if (below > lowest && reserve.top - above < below - lowest) {
      side = 'above';
      y = above;
    }
    y = Math.min(Math.max(y, reserve.top), Math.max(reserve.top, lowest));
  }
  const hits = (left: number, top: number) =>
    !!avoid &&
    left < avoid.right + AVOID_GAP &&
    left + size.width > avoid.left - AVOID_GAP &&
    top < avoid.bottom + AVOID_GAP &&
    top + size.height > avoid.top - AVOID_GAP;
  // Beside the object, never on it, so that it can still be seen and grabbed.
  {
    const radius = Math.max(Math.abs(anchor.bottom[1] - anchor.top[1]) / 2, MIN_RADIUS),
      middle = Math.min(
        Math.max(anchor.centre[1] - size.height / 2, reserve.top),
        Math.max(reserve.top, lowest),
      );
    const sides: [number, 'right' | 'left'][] = [
      [anchor.centre[0] + radius + SIDE_GAP, 'right'],
      [anchor.centre[0] - radius - SIDE_GAP - size.width, 'left'],
    ];
    const free = sides.filter(
      ([left]) => left >= EDGE && left + size.width <= canvas.width - EDGE && !hits(left, middle),
    );
    if (free.length) {
      const tailY = Math.min(Math.max(anchor.centre[1] - middle, TAIL_INSET), size.height - TAIL_INSET);
      return { x: free[0][0], y: middle, side: free[0][1], tailX: 0, tailY };
    }
  }
  let x = Math.min(
    Math.max(anchor.centre[0] - size.width / 2, EDGE),
    Math.max(EDGE, canvas.width - size.width - EDGE),
  );
  if (avoid && hits(x, y)) {
    const sides = [avoid.left - AVOID_GAP - size.width, avoid.right + AVOID_GAP].filter(
      (left) => left >= EDGE && left + size.width <= canvas.width - EDGE,
    );
    if (sides.length)
      x = sides.reduce((best, left) => (Math.abs(left - x) < Math.abs(best - x) ? left : best));
  }
  const tailX = Math.min(Math.max(anchor.centre[0] - x, TAIL_INSET), size.width - TAIL_INSET);
  return { x, y, side, tailX, tailY: 0 };
}

/** How far a panel that opens over its button slides sideways to stay inside the screen, `edge` pixels from each side
 * (the left side wins on a screen narrower than the panel). */
export function menuShift(left: number, right: number, viewportWidth: number, edge = 8): number {
  const shift = Math.min(0, viewportWidth - edge - right);
  return left + shift < edge ? edge - left : shift;
}

/** Frame-rate independent easing towards a target that only moves every body read-back (presentation only). */
export function easeToward(current: number, target: number, elapsedMs: number, timeConstantMs = 70): number {
  if (!Number.isFinite(current)) return target;
  return target + (current - target) * Math.exp(-Math.max(0, elapsedMs) / timeConstantMs);
}

/** Smooth presentation lag for floating object callouts (longer than raw anchor read-back smoothing). */
export const CALLOUT_EASE_MS = 185;

export interface CalloutPose {
  readonly x: number;
  readonly y: number;
  readonly tailX: number;
  readonly tailY: number;
}

/**
 * Eases the floating object callout smoothly behind a bobbing body (e.g. a ball on waves).
 * Snaps on first placement or reduced motion, and pauses while the pointer hovers or focuses a control inside.
 */
export function easeCalloutPose(
  current: CalloutPose | null,
  target: CalloutPose,
  elapsedMs: number,
  options?: { readonly freeze?: boolean; readonly reducedMotion?: boolean; readonly timeConstantMs?: number },
): CalloutPose {
  if (!current || options?.reducedMotion) return target;
  if (options?.freeze) return current;
  const tau = options?.timeConstantMs ?? CALLOUT_EASE_MS;
  const step = (from: number, to: number) => {
    const next = easeToward(from, to, elapsedMs, tau);
    return Math.abs(to - next) < 0.25 ? to : next;
  };
  return {
    x: step(current.x, target.x),
    y: step(current.y, target.y),
    tailX: step(current.tailX, target.tailX),
    tailY: step(current.tailY, target.tailY),
  };
}
