/** Foyer coloré d’une lampe sur le plan du hit. Jamais du bruit. */

export const LAMP_CAUSTIC_MIN_3D = 0.55;
export const LAMP_CAUSTIC_MAX_3D = 3.2;
export const LAMP_CAUSTIC_GAIN_3D = 1.15;

export type LampCausticInput3D = {
  x: number;
  y: number;
  z: number;
  intensity: number;
  r: number;
  g: number;
  b: number;
  ax: number;
  ay: number;
  az: number;
  cone: number;
  kind: 'spot' | 'point';
};

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(LAMP_CAUSTIC_MAX_3D, Math.max(LAMP_CAUSTIC_MIN_3D, value));
}

function spotWeight(toHit: [number, number, number], aim: [number, number, number], cone: number): number {
  const tl = Math.hypot(toHit[0], toHit[1], toHit[2]) || 1;
  const al = Math.hypot(aim[0], aim[1], aim[2]) || 1;
  const dot = (toHit[0] / tl) * (aim[0] / al) + (toHit[1] / tl) * (aim[1] / al) + (toHit[2] / tl) * (aim[2] / al);
  const ang = Math.acos(Math.min(1, Math.max(-1, dot))) * (180 / Math.PI);
  const inner = cone * 0.55;
  if (ang <= inner) return 1;
  if (ang >= cone) return 0;
  const t = (ang - inner) / Math.max(cone - inner, 1e-6);
  return 1 - t * t * (3 - 2 * t);
}

/** Identité sans lampe ; foyer RGB le long de la visée. */
export function lampCausticRgb3D(
  hp: readonly [number, number, number],
  lamps: readonly LampCausticInput3D[],
): [number, number, number] {
  let r = 1, g = 1, b = 1;
  for (const lamp of lamps) {
    if (!Number.isFinite(lamp.intensity) || lamp.intensity < 0.04) continue;
    const height = lamp.y - hp[1];
    if (!(height > 4)) continue;
    let ax = lamp.ax, ay = lamp.ay, az = lamp.az;
    const al = Math.hypot(ax, ay, az);
    if (al < 1e-6) {
      ax = 0;
      ay = -1;
      az = 0;
    } else {
      ax /= al;
      ay /= al;
      az /= al;
    }
    if (ay > -0.04) continue;
    const t = height / Math.max(-ay, 0.04);
    const landX = lamp.x + ax * t;
    const landZ = lamp.z + az * t;
    const dx = landX - hp[0];
    const dz = landZ - hp[2];
    const d2 = dx * dx + dz * dz;
    const radius = Math.max(height * 0.42, 18);
    const pool = Math.exp(-d2 / Math.max(radius * radius, 1));
    const dist = Math.hypot(lamp.x - hp[0], lamp.y - hp[1], lamp.z - hp[2]);
    const att = lamp.intensity / (1 + (dist / 140) * (dist / 140));
    const spot = lamp.kind === 'spot'
      ? spotWeight([hp[0] - lamp.x, hp[1] - lamp.y, hp[2] - lamp.z], [ax, ay, az], lamp.cone)
      : 1;
    const w = att * spot * pool * LAMP_CAUSTIC_GAIN_3D;
    r += lamp.r * w;
    g += lamp.g * w;
    b += lamp.b * w;
  }
  return [clampChannel(r), clampChannel(g), clampChannel(b)];
}
