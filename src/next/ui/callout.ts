/** U5: where the object callout sits next to its object, in canvas CSS pixels. Pure, so it is tested without a browser. */
export interface CalloutAnchor { readonly centre: readonly [number, number]; readonly top: readonly [number, number]; readonly bottom: readonly [number, number] }
export interface CalloutPlacement { readonly x: number; readonly y: number; readonly side: 'above' | 'below'; readonly tailX: number }
export interface CalloutReserve { readonly top: number; readonly bottom: number }

const GAP = 14, EDGE = 12, TAIL_INSET = 18;

/**
 * Above the object when it fits under the reserved top band (header), otherwise below it, never over the reserved
 * bottom band (dock); horizontally centred on the object and kept inside the canvas, the tail still pointing at it.
 */
export function calloutPlacement(anchor: CalloutAnchor, size: { readonly width: number; readonly height: number },
  canvas: { readonly width: number; readonly height: number }, reserve: CalloutReserve): CalloutPlacement {
  const above = Math.min(anchor.top[1], anchor.bottom[1]) - GAP - size.height;
  const below = Math.max(anchor.top[1], anchor.bottom[1]) + GAP;
  const lowest = canvas.height - reserve.bottom - size.height;
  let side: CalloutPlacement['side'] = 'above', y = above;
  if (above < reserve.top) {
    side = 'below';
    y = below;
    // Neither fits: take the side with more room, clamped into the free band.
    if (below > lowest && reserve.top - above < below - lowest) { side = 'above'; y = above; }
    y = Math.min(Math.max(y, reserve.top), Math.max(reserve.top, lowest));
  }
  const x = Math.min(Math.max(anchor.centre[0] - size.width / 2, EDGE), Math.max(EDGE, canvas.width - size.width - EDGE));
  const tailX = Math.min(Math.max(anchor.centre[0] - x, TAIL_INSET), size.width - TAIL_INSET);
  return { x, y, side, tailX };
}

/** Frame-rate independent easing towards a target that only moves every body read-back (presentation only). */
export function easeToward(current: number, target: number, elapsedMs: number, timeConstantMs = 70): number {
  if (!Number.isFinite(current)) return target;
  return target + (current - target) * Math.exp(-Math.max(0, elapsedMs) / timeConstantMs);
}
