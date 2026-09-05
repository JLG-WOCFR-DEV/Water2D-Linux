/** Packing d'une lampe 2D : 3× vec4 (pos+kind+int, aim+cône, rgb). */

export const LIGHT_STRIDE = 12;
export const LIGHT_BYTES = LIGHT_STRIDE * 4;
export const AIM_LEN = 78;

export const LIGHT_SLOT = {
  x: 0,
  y: 1,
  kind: 2,
  intensity: 3,
  ax: 4,
  ay: 5,
  cone: 6,
  r: 8,
  g: 9,
  b: 10
} as const;

export type LightKind = 'spot' | 'point';

export const LIGHT_DEFAULTS = {
  kind: 'spot' as LightKind,
  intensity: 1,
  cone: 32,
  color: [1, 0.96, 0.82] as [number, number, number],
  aim: [0, 1] as [number, number]
};

/** Le rocker est un interrupteur maître : il coupe le soleil et les lampes locales. */
export function resolveLightLevels(
  enabled: boolean,
  globalIntensity: number,
  localIntensity: number
): [number, number] {
  if (!enabled) return [0, 0];
  const safe = (v: number) => Number.isFinite(v) ? Math.max(0, v) : 0;
  return [safe(globalIntensity), safe(localIntensity)];
}

export function lightOffset(i: number): number {
  return i * LIGHT_STRIDE;
}

export function writeLight(
  buf: Float32Array,
  i: number,
  p: {
    x: number; y: number;
    kind?: LightKind | number;
    intensity?: number;
    ax?: number; ay?: number;
    cone?: number;
    r?: number; g?: number; b?: number;
  }
): void {
  const o = lightOffset(i);
  if (o + LIGHT_STRIDE > buf.length) return;
  buf[o + LIGHT_SLOT.x] = p.x;
  buf[o + LIGHT_SLOT.y] = p.y;
  const kind = p.kind === 'point' || p.kind === 2 ? 2 : 1;
  buf[o + LIGHT_SLOT.kind] = kind;
  buf[o + LIGHT_SLOT.intensity] = Number.isFinite(p.intensity) ? Math.max(0, p.intensity as number) : LIGHT_DEFAULTS.intensity;
  const ax = p.ax ?? LIGHT_DEFAULTS.aim[0];
  const ay = p.ay ?? LIGHT_DEFAULTS.aim[1];
  const l = Math.hypot(ax, ay);
  buf[o + LIGHT_SLOT.ax] = l > 1e-6 ? ax / l : LIGHT_DEFAULTS.aim[0];
  buf[o + LIGHT_SLOT.ay] = l > 1e-6 ? ay / l : LIGHT_DEFAULTS.aim[1];
  buf[o + LIGHT_SLOT.cone] = Number.isFinite(p.cone) ? Math.min(80, Math.max(8, p.cone as number)) : LIGHT_DEFAULTS.cone;
  buf[o + 7] = 0;
  buf[o + LIGHT_SLOT.r] = Number.isFinite(p.r) ? Math.min(1, Math.max(0, p.r as number)) : LIGHT_DEFAULTS.color[0];
  buf[o + LIGHT_SLOT.g] = Number.isFinite(p.g) ? Math.min(1, Math.max(0, p.g as number)) : LIGHT_DEFAULTS.color[1];
  buf[o + LIGHT_SLOT.b] = Number.isFinite(p.b) ? Math.min(1, Math.max(0, p.b as number)) : LIGHT_DEFAULTS.color[2];
  buf[o + 11] = 0;
}

export function lightKindOf(buf: Float32Array, i: number): LightKind {
  return buf[lightOffset(i) + LIGHT_SLOT.kind] > 1.5 ? 'point' : 'spot';
}

export function lightAimOf(buf: Float32Array, i: number): [number, number] {
  const o = lightOffset(i);
  const ax = buf[o + LIGHT_SLOT.ax], ay = buf[o + LIGHT_SLOT.ay];
  const l = Math.hypot(ax, ay);
  return l > 1e-6 ? [ax / l, ay / l] : [...LIGHT_DEFAULTS.aim];
}

export function lightDirDeg(buf: Float32Array, i: number): number {
  const [ax, ay] = lightAimOf(buf, i);
  const d = Math.atan2(ay, ax) * (180 / Math.PI);
  return (d + 360) % 360;
}

export function setLightDirDeg(buf: Float32Array, i: number, deg: number): void {
  const o = lightOffset(i);
  const a = (deg * Math.PI) / 180;
  buf[o + LIGHT_SLOT.ax] = Math.cos(a);
  buf[o + LIGHT_SLOT.ay] = Math.sin(a);
  if (buf[o + LIGHT_SLOT.kind] > 1.5) buf[o + LIGHT_SLOT.kind] = 1;
}

export function aimHandlePos(buf: Float32Array, i: number, len = AIM_LEN): [number, number] {
  const o = lightOffset(i);
  const [ax, ay] = lightAimOf(buf, i);
  return [buf[o] + ax * len, buf[o + 1] + ay * len];
}

export function coneWings(
  ax: number, ay: number, coneDeg: number, len: number
): [[number, number], [number, number]] {
  const half = (Math.min(80, Math.max(8, coneDeg)) * Math.PI) / 360;
  const c = Math.cos(half), s = Math.sin(half);
  const r1x = ax * c - ay * s, r1y = ax * s + ay * c;
  const r2x = ax * c + ay * s, r2y = -ax * s + ay * c;
  return [[r1x * len, r1y * len], [r2x * len, r2y * len]];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const u = (v: number) => Math.min(255, Math.max(0, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${u(r)}${u(g)}${u(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '').trim();
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16) / 255,
      parseInt(h[1] + h[1], 16) / 255,
      parseInt(h[2] + h[2], 16) / 255
    ];
  }
  if (h.length >= 6) {
    return [
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255
    ];
  }
  return [...LIGHT_DEFAULTS.color];
}
