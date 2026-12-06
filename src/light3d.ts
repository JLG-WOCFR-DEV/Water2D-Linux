/** Packing d'une lampe 3D : 3× vec4 (pos+kind, intensité+visée, cône+rgb). */

export const LIGHT3_STRIDE = 12;
export const LIGHT3_BYTES = LIGHT3_STRIDE * 4;

export const LIGHT3_SLOT = {
  x: 0,
  y: 1,
  z: 2,
  kind: 3,
  intensity: 4,
  ax: 5,
  ay: 6,
  az: 7,
  cone: 8,
  r: 9,
  g: 10,
  b: 11
} as const;

export type Light3Kind = 'spot' | 'point' | 'neon' | 'led';

export function light3Offset(i: number): number {
  return i * LIGHT3_STRIDE;
}

export function encodeLight3Kind(kind?: Light3Kind | number): number {
  if (kind === 'led' || kind === 4) return 4;
  if (kind === 'neon' || kind === 3) return 3;
  if (kind === 'point' || kind === 2) return 2;
  return 1;
}

export function writeLight3(
  buf: Float32Array,
  i: number,
  p: {
    x: number; y: number; z: number;
    kind?: Light3Kind | number;
    intensity?: number;
    ax?: number; ay?: number; az?: number;
    cone?: number;
    r?: number; g?: number; b?: number;
  }
): void {
  const o = light3Offset(i);
  if (o + LIGHT3_STRIDE > buf.length) return;
  buf[o + LIGHT3_SLOT.x] = p.x;
  buf[o + LIGHT3_SLOT.y] = p.y;
  buf[o + LIGHT3_SLOT.z] = p.z;
  buf[o + LIGHT3_SLOT.kind] = encodeLight3Kind(p.kind);
  buf[o + LIGHT3_SLOT.intensity] = Number.isFinite(p.intensity) ? Math.max(0, p.intensity as number) : 1;
  const ax = p.ax ?? 0, ay = p.ay ?? -1, az = p.az ?? 0;
  const l = Math.hypot(ax, ay, az);
  buf[o + LIGHT3_SLOT.ax] = l > 1e-6 ? ax / l : 0;
  buf[o + LIGHT3_SLOT.ay] = l > 1e-6 ? ay / l : -1;
  buf[o + LIGHT3_SLOT.az] = l > 1e-6 ? az / l : 0;
  buf[o + LIGHT3_SLOT.cone] = Number.isFinite(p.cone) ? Math.min(80, Math.max(8, p.cone as number)) : 32;
  buf[o + LIGHT3_SLOT.r] = Number.isFinite(p.r) ? Math.min(1, Math.max(0, p.r as number)) : 1;
  buf[o + LIGHT3_SLOT.g] = Number.isFinite(p.g) ? Math.min(1, Math.max(0, p.g as number)) : 0.96;
  buf[o + LIGHT3_SLOT.b] = Number.isFinite(p.b) ? Math.min(1, Math.max(0, p.b as number)) : 0.82;
}

export function light3KindOf(buf: Float32Array, i: number): Light3Kind {
  const k = buf[light3Offset(i) + LIGHT3_SLOT.kind];
  if (k > 3.5) return 'led';
  if (k > 2.5) return 'neon';
  return k > 1.5 ? 'point' : 'spot';
}

export function light3AimOf(buf: Float32Array, i: number): [number, number, number] {
  const o = light3Offset(i);
  const ax = buf[o + LIGHT3_SLOT.ax], ay = buf[o + LIGHT3_SLOT.ay], az = buf[o + LIGHT3_SLOT.az];
  const l = Math.hypot(ax, ay, az);
  return l > 1e-6 ? [ax / l, ay / l, az / l] : [0, -1, 0];
}

/** Azimut XZ en degrés (0° = +X, 90° = +Z). */
export function light3DirDeg(buf: Float32Array, i: number): number {
  const [ax, , az] = light3AimOf(buf, i);
  const d = Math.atan2(az, ax) * (180 / Math.PI);
  return (d + 360) % 360;
}

export function setLight3DirDeg(buf: Float32Array, i: number, deg: number): void {
  const o = light3Offset(i);
  const kind = buf[o + LIGHT3_SLOT.kind];
  const [ax, ay, az] = light3AimOf(buf, i);
  const el = kind > 2.5 && kind < 3.5 ? 0 : Math.atan2(ay, Math.hypot(ax, az) || 1e-6);
  const a = (deg * Math.PI) / 180;
  const ce = Math.cos(el);
  buf[o + LIGHT3_SLOT.ax] = ce * Math.cos(a);
  buf[o + LIGHT3_SLOT.ay] = Math.sin(el);
  buf[o + LIGHT3_SLOT.az] = ce * Math.sin(a);
  if (kind > 1.5 && kind < 2.5) buf[o + LIGHT3_SLOT.kind] = 1;
}
