import type { Aabb } from '../../../contracts/common';
import { OrbitCamera, projectToCss, type V3 } from '../math';

/** A rectangle of the canvas in CSS pixels, y down. */
export interface CssRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** A1: share of the free area left around the framed box on each side (the box fills 88 % of its limiting side). */
export const FRAME_PADDING = 0.06;
/** Distances the fit stays inside, those of the orbit (`OrbitCamera.zoom`). A2: not closer than 35 cm — framed closer, the
 * 7.5 cm Eurêka cuvette showed rendering defects (inner panes, water hardly visible) that the old distance hid; it
 * stays an exception to the fill (43 %), to look at with the O1 verdict. */
const DISTANCE_LIMITS = [0.35, 3] as const;
/** A drinking glass is looked at from nearer than a tank. */
export const GLASS_NEAREST_METRES = 0.2;

const corners = (box: Aabb): V3[] =>
  Array.from(
    { length: 8 },
    (_, i) =>
      [
        i & 1 ? box.max[0] : box.min[0],
        i & 2 ? box.max[1] : box.min[1],
        i & 4 ? box.max[2] : box.min[2],
      ] as V3,
  );

/** Screen box of `box` seen by `camera` on a `width`×`height` canvas, or null when a corner is behind the eye. */
export function projectedBox(camera: OrbitCamera, box: Aabb, width: number, height: number): CssRect | null {
  const { viewProj } = camera.matrices(width / height);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const corner of corners(box)) {
    const p = projectToCss(viewProj, corner, width, height);
    if (!p) return null;
    left = Math.min(left, p[0]);
    right = Math.max(right, p[0]);
    top = Math.min(top, p[1]);
    bottom = Math.max(bottom, p[1]);
  }
  return { left, top, right, bottom };
}

/**
 * A1: the orbit distance and target that make `box` fill the free area of the canvas (padded by `FRAME_PADDING`),
 * centred in it, keeping the camera's yaw and pitch. The target moves only across the view, so the angle the
 * experience chose is the one seen. Presentation only: no simulation input depends on the camera.
 */
export function fitOrbit(
  camera: OrbitCamera,
  box: Aabb,
  width: number,
  height: number,
  free: CssRect,
  nearest: number = DISTANCE_LIMITS[0],
): { distance: number; target: V3 } {
  const probe = new OrbitCamera(
    [...camera.target] as unknown as V3,
    camera.distance,
    camera.yaw,
    camera.pitch,
    camera.fovY,
  );
  const padX = (free.right - free.left) * FRAME_PADDING,
    padY = (free.bottom - free.top) * FRAME_PADDING;
  const goal = {
    left: free.left + padX,
    top: free.top + padY,
    right: free.right - padX,
    bottom: free.bottom - padY,
  };
  const goalWidth = Math.max(1, goal.right - goal.left),
    goalHeight = Math.max(1, goal.bottom - goal.top);
  const aspect = width / height,
    tanY = Math.tan(probe.fovFor(aspect) / 2),
    tanX = tanY * aspect;
  for (let i = 0; i < 40; i++) {
    const seen = projectedBox(probe, box, width, height);
    if (!seen) {
      probe.distance = Math.min(DISTANCE_LIMITS[1], probe.distance * 1.5);
      continue;
    }
    const scale = Math.max((seen.right - seen.left) / goalWidth, (seen.bottom - seen.top) / goalHeight);
    // Offset of the box centre from the goal centre, in normalised device units (y up).
    const dx = (seen.left + seen.right - (goal.left + goal.right)) / width,
      dy = -(seen.top + seen.bottom - (goal.top + goal.bottom)) / height;
    const eye = probe.eye,
      forward = unit(sub(probe.target, eye)),
      right = unit(cross(forward, [0, 1, 0])),
      up = cross(right, forward);
    const along = probe.distance;
    probe.target = probe.target.map(
      (v, a) => v + right[a] * dx * along * tanX + up[a] * dy * along * tanY,
    ) as unknown as V3;
    probe.distance = Math.min(DISTANCE_LIMITS[1], Math.max(nearest, probe.distance * scale));
    if (Math.abs(scale - 1) < 1e-4 && Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) break;
  }
  return { distance: probe.distance, target: probe.target };
}

/** The free area of a canvas once the overlays that run across it are taken out: a band wider than half the canvas
 * covers the top or the bottom (by its centre); narrower ones (a corner card on a wide screen) leave the frame alone. */
export function freeArea(width: number, height: number, overlays: readonly CssRect[]): CssRect {
  let top = 0,
    bottom = height;
  for (const o of overlays) {
    const left = Math.max(0, o.left),
      right = Math.min(width, o.right),
      oTop = Math.max(0, o.top),
      oBottom = Math.min(height, o.bottom);
    if (right - left < width * 0.5 || oBottom <= oTop) continue;
    if ((oTop + oBottom) / 2 < height / 2) top = Math.max(top, oBottom);
    else bottom = Math.min(bottom, oTop);
  }
  // Never squeeze the water below a third of the canvas: overlapping panels then simply overlap.
  if (bottom - top < height / 3) {
    const centre = (top + bottom) / 2;
    top = Math.max(0, centre - height / 6);
    bottom = Math.min(height, top + height / 3);
  }
  return { left: 0, top, right: width, bottom };
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
