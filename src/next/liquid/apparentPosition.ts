import { projectToCss, transformPoint, type Mat4, type V3 } from '../render/core/math';

/**
 * Where an immersed point appears on screen. The renderer shows a submerged object through the water (bent at the side
 * glass or at the surface), so its true projection is visibly off; the interface anchors on the apparent position.
 * The water is modelled as its resting box with flat faces (refraction only, no glass slab): the screen point is moved
 * until its camera ray, refracted where it enters that box, passes through the point. Presentation only.
 */
export interface WaterBox {
  readonly min: V3;
  readonly max: V3;
  readonly ior: number;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const normalize = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));

const inside = (p: V3, box: WaterBox) => p.every((v, i) => v > box.min[i] && v < box.max[i]);

/** Camera ray through a canvas CSS pixel. */
export function cssRay(
  invViewProj: Mat4,
  eye: V3,
  css: readonly [number, number],
  width: number,
  height: number,
): V3 {
  const far = transformPoint(invViewProj, [(css[0] / width) * 2 - 1, 1 - (css[1] / height) * 2, 1]);
  return normalize(sub(far, eye));
}

/** The ray refracted into the box where it first enters it, or null if it misses (or starts inside). */
export function refractIntoBox(
  origin: V3,
  direction: V3,
  box: WaterBox,
): { point: V3; direction: V3 } | null {
  let near = -Infinity,
    far = Infinity,
    axis = -1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(direction[a]) < 1e-12) {
      if (origin[a] <= box.min[a] || origin[a] >= box.max[a]) return null;
      continue;
    }
    const t0 = (box.min[a] - origin[a]) / direction[a],
      t1 = (box.max[a] - origin[a]) / direction[a];
    if (Math.min(t0, t1) > near) {
      near = Math.min(t0, t1);
      axis = a;
    }
    far = Math.min(far, Math.max(t0, t1));
  }
  if (axis < 0 || near <= 0 || near > far) return null;
  const facing = direction[axis] > 0 ? -1 : 1,
    normal: V3 = [axis === 0 ? facing : 0, axis === 1 ? facing : 0, axis === 2 ? facing : 0]; // facing the incoming ray
  const eta = 1 / box.ior,
    cosI = -dot(normal, direction),
    k = 1 - eta * eta * (1 - cosI * cosI);
  if (k < 0) return null;
  return {
    point: add(origin, scale(direction, near)),
    direction: normalize(add(scale(direction, eta), scale(normal, eta * cosI - Math.sqrt(k)))),
  };
}

export function apparentCss(
  point: V3,
  eye: V3,
  viewProj: Mat4,
  invViewProj: Mat4,
  width: number,
  height: number,
  box: WaterBox | null,
): [number, number] | null {
  const direct = projectToCss(viewProj, point, width, height);
  if (!direct || !box || !inside(point, box) || inside(eye, box)) return direct;
  let css: [number, number] = direct;
  for (let iteration = 0; iteration < 8; iteration++) {
    const bent = refractIntoBox(eye, cssRay(invViewProj, eye, css, width, height), box);
    if (!bent) return direct;
    // Point of the refracted ray nearest to the target; move the pixel by the screen offset between the two.
    const along = Math.max(0, dot(sub(point, bent.point), bent.direction));
    const reached = projectToCss(viewProj, add(bent.point, scale(bent.direction, along)), width, height);
    if (!reached) return direct;
    const step: [number, number] = [direct[0] - reached[0], direct[1] - reached[1]];
    css = [css[0] + step[0], css[1] + step[1]];
    if (Math.hypot(...step) < 0.25) break;
  }
  return css;
}
