/** Miroir CPU de `confineBox` 3D : bac fermé hors robinet/verseau. */

export const CONFINE_MARGIN_3 = 4;
export const TAP_APERTURE_LIP_3 = 12;
export const TAP_APERTURE_RADIUS2_3 = 400;

export interface ConfineBox3 {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

export interface ConfineParticle3Options {
  floorOn: boolean;
  tapAperture: boolean;
  tapX: number;
  tapZ: number;
}

export function confineParticle3(
  position: readonly [number, number, number],
  box: ConfineBox3,
  options: ConfineParticle3Options,
): [number, number, number] {
  let x = position[0];
  let y = position[1];
  let z = position[2];
  x = Math.min(Math.max(x, box.min[0] + CONFINE_MARGIN_3), box.max[0] - CONFINE_MARGIN_3);
  z = Math.min(Math.max(z, box.min[2] + CONFINE_MARGIN_3), box.max[2] - CONFINE_MARGIN_3);
  if (options.floorOn && y < box.min[1] + CONFINE_MARGIN_3) y = box.min[1] + CONFINE_MARGIN_3;
  const dx = x - options.tapX;
  const dz = z - options.tapZ;
  const overTap = options.tapAperture
    && y > box.max[1] - TAP_APERTURE_LIP_3
    && (dx * dx + dz * dz) < TAP_APERTURE_RADIUS2_3;
  if (!overTap && y > box.max[1] - CONFINE_MARGIN_3) y = box.max[1] - CONFINE_MARGIN_3;
  return [x, y, z];
}
