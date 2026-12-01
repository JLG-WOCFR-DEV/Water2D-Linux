import type { Aabb, Vec3 } from '../contracts/common';
import type { SceneDoc4 } from '../scene-v2/types';

/**
 * P17 « Marées »: the moon of the scene under the finger. It is the scene's own field `lune` (never the planet's
 * attractor, never the « Au centre » preset); each move is `moveField('lune', p)` then the uniform compensation
 * `setGravity(balancedMoonGravity(p))` on the same tick, so that the planet stays in its accelerating frame.
 */
export const MOON_FIELD_ID = 'lune';
/** The moon keeps this far inside the scene's world (the solver admits any centre in the world). */
export const MOON_WORLD_MARGIN_METRES = 0.03;
/** Nearest moon–planet distance: the closest position of Codex's measured course (40 cm high, 20 cm from the centre). */
export const MOON_MIN_SEPARATION_METRES = 0.2;
/** One arrow key moves the moon this far. */
export const MOON_KEY_STEP_METRES = 0.01;

export interface TidesFields {
  readonly moon: Vec3;
  readonly planet: Vec3;
  readonly planetId: string;
}
/** The authored moon and planet centres, or null when the scene has no moon (every other experience). */
export function tidesOf(scene: SceneDoc4): TidesFields | null {
  const moon = scene.gravityFields.find(
    (field) => field.id === MOON_FIELD_ID && field.enabled && field.kind === 'attractor',
  );
  const planet = scene.gravityFields.find(
    (field) => field.id !== MOON_FIELD_ID && field.enabled && field.kind === 'attractor',
  );
  return moon && planet
    ? {
        moon: [...moon.centerMetres] as unknown as Vec3,
        planet: [...planet.centerMetres] as unknown as Vec3,
        planetId: planet.id,
      }
    : null;
}

/**
 * Where the moon may go: inside the world by the margin, and never nearer the planet than the minimum (pushed upward,
 * the side the challenge measures, which the world always leaves room for).
 */
export function clampMoon(point: Vec3, planet: Vec3, world: Aabb): Vec3 {
  const p = point.map((v, a) =>
    Math.min(world.max[a] - MOON_WORLD_MARGIN_METRES, Math.max(world.min[a] + MOON_WORLD_MARGIN_METRES, v)),
  );
  const dx = p[0] - planet[0],
    dz = p[2] - planet[2];
  if (Math.hypot(dx, p[1] - planet[1], dz) < MOON_MIN_SEPARATION_METRES) {
    const lateral = Math.min(MOON_MIN_SEPARATION_METRES, Math.hypot(dx, dz));
    p[1] = planet[1] + Math.sqrt(MOON_MIN_SEPARATION_METRES ** 2 - lateral ** 2);
  }
  return p as unknown as Vec3;
}

/** An arrow key in the screen's plane: left/right along the screen's right, up/down along the vertical. */
export function moonKeyStep(key: string, right: Vec3): Vec3 | null {
  const s = MOON_KEY_STEP_METRES,
    flat = Math.hypot(right[0], right[2]) || 1,
    r = [right[0] / flat, 0, right[2] / flat];
  if (key === 'ArrowRight') return r.map((v) => v * s) as unknown as Vec3;
  if (key === 'ArrowLeft') return r.map((v) => -v * s) as unknown as Vec3;
  if (key === 'ArrowUp') return [0, s, 0];
  if (key === 'ArrowDown') return [0, -s, 0];
  return null;
}
