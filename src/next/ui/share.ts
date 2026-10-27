import type { Vec3 } from '../contracts/common';
import { checkLight, type BodyKind, type LightSpec } from '../liquid/api';
import {
  GRAVITY_STRENGTHS, JET_RATES, MAX_NOZZLES, SCENE_RHYTHMS, WAVE_HEIGHTS, WAVE_RHYTHMS,
  type GravityForce, type JetRate, type Nozzle, type WaveMachine,
} from './forces';
import { TRAY_OBJECTS, type TrayObject } from './objectTray';
import { solidById } from '../liquid/solidLooks';

/**
 * P14 « Partager »: a link reopens an experience with the settings one played with (light, forces, objects), replayed
 * through the same commands as by hand once the water is ready. The settings ride in the query (`?r=`), so the hash
 * route is untouched; they are compact JSON in base64url, rounded to the millimetre, and strictly validated on read: a
 * malformed or hostile link drops what it cannot read, never more.
 */
export const SHARE_PARAM = 'r';
export const SHARE_VERSION = 1;
/** A clip lasts this long at most (seconds of wall time); one stops it sooner. */
export const CLIP_SECONDS = 10;
/** At most the solver's eight bodies. */
export const MAX_SHARED_OBJECTS = 8;

export interface SharedJet { readonly nozzle: Nozzle; readonly rate: JetRate }
export interface SharedForces {
  readonly gravity: GravityForce | null;
  readonly waves: WaveMachine | null;
  readonly jets: readonly SharedJet[];
  readonly attractor: Vec3 | null;
}
/** `materialId`: a catalogue material other than the tray object's own, chosen in the inspector (M1). */
export interface SharedObject { readonly id: TrayObject['id']; readonly position: Vec3; readonly materialId?: string }
export interface SharedSettings {
  /** A light preset id of the workshop (checked against its list by the caller). */
  readonly light: string | null;
  /** A sun set by hand with the light sliders, when it matches no preset. */
  readonly sun?: LightSpec['sun'] | null;
  readonly forces: SharedForces | null;
  readonly objects: readonly SharedObject[];
}

const mm = (v: number) => Math.round(v * 1000) / 1000;
const vec = (v: readonly number[]) => v.map(mm);
function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(code: string): string | null {
  if (!/^[A-Za-z0-9_-]{1,4000}$/.test(code)) return null;
  try {
    const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - code.length % 4) % 4));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
  } catch { return null; }
}

/** The settings as a link code: short keys, millimetres, nothing that is at its default. */
export function encodeShare(settings: SharedSettings): string {
  const f = settings.forces, compact: Record<string, unknown> = { v: SHARE_VERSION };
  if (settings.light) compact.l = settings.light;
  if (settings.sun) compact.s = [Math.round(settings.sun.azimuthDeg), Math.round(settings.sun.elevationDeg), Math.round(settings.sun.colorTemperatureK), Math.round(settings.sun.intensity * 100) / 100];
  if (f && (f.gravity || f.waves || f.jets.length || f.attractor)) {
    compact.f = {
      ...(f.gravity ? { g: [f.gravity.strength, Math.round(f.gravity.angleDeg)] } : {}),
      ...(f.waves ? { w: [f.waves.rhythm, f.waves.height] } : {}),
      ...(f.jets.length ? { j: f.jets.map(jet => [vec(jet.nozzle.baseMetres), vec(jet.nozzle.wallNormal), vec(jet.nozzle.direction), jet.rate]) } : {}),
      ...(f.attractor ? { a: vec(f.attractor) } : {}),
    };
  }
  if (settings.objects.length) compact.o = settings.objects.slice(0, MAX_SHARED_OBJECTS).map(object => [object.id, vec(object.position), ...(object.materialId ? [object.materialId] : [])]);
  return toBase64Url(JSON.stringify(compact));
}

const isVec3 = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100);
const unit = (v: Vec3): Vec3 | null => { const l = Math.hypot(...v); return l > 1e-6 ? v.map(x => x / l) as unknown as Vec3 : null; };
const member = <T extends string>(list: readonly T[], value: unknown): T | null => typeof value === 'string' && (list as readonly string[]).includes(value) ? value as T : null;

/** Reads a link code; null when it is not a link of this version at all. Each part that is malformed is dropped alone. */
export function decodeShare(code: string): SharedSettings | null {
  const text = fromBase64Url(code);
  if (text === null) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (raw as { v?: unknown }).v !== SHARE_VERSION) return null;
  const r = raw as { l?: unknown; s?: unknown; f?: unknown; o?: unknown };
  const light = typeof r.l === 'string' && /^[a-z]{1,24}$/.test(r.l) ? r.l : null;
  const s = Array.isArray(r.s) && r.s.length === 4 && r.s.every(v => typeof v === 'number' && Number.isFinite(v)) ? r.s as number[] : null;
  const candidate = s ? { azimuthDeg: ((s[0] % 360) + 360) % 360, elevationDeg: s[1], colorTemperatureK: s[2], intensity: s[3] } : null;
  const sun = candidate && checkLight({ sun: candidate, spot: null }).ok ? candidate : null;
  let forces: SharedForces | null = null;
  if (r.f && typeof r.f === 'object' && !Array.isArray(r.f)) {
    const f = r.f as { g?: unknown; w?: unknown; j?: unknown; a?: unknown };
    const strengths = GRAVITY_STRENGTHS.map(item => item.id), rhythms = [...WAVE_RHYTHMS.map(item => item.id), ...SCENE_RHYTHMS];
    const strength = Array.isArray(f.g) ? member(strengths, f.g[0]) : null, angle = Array.isArray(f.g) ? f.g[1] : null;
    const gravity = strength && typeof angle === 'number' && Number.isFinite(angle) ? { strength, angleDeg: Math.max(-180, Math.min(180, Math.round(angle))) } : null;
    const rhythm = Array.isArray(f.w) ? member(rhythms, f.w[0]) : null, height = Array.isArray(f.w) ? member(WAVE_HEIGHTS.map(item => item.id), f.w[1]) : null;
    const jets: SharedJet[] = [];
    if (Array.isArray(f.j)) for (const item of f.j.slice(0, MAX_NOZZLES)) {
      if (!Array.isArray(item) || item.length !== 4 || !isVec3(item[0]) || !isVec3(item[1]) || !isVec3(item[2])) continue;
      const wallNormal = unit(item[1]), direction = unit(item[2]), rate = member(JET_RATES.map(entry => entry.id), item[3]);
      if (wallNormal && direction && rate) jets.push({ nozzle: { baseMetres: item[0], wallNormal, direction }, rate });
    }
    forces = { gravity, waves: rhythm && height ? { rhythm, height } : null, jets, attractor: isVec3(f.a) ? f.a : null };
  }
  const objects: SharedObject[] = [];
  if (Array.isArray(r.o)) for (const item of r.o.slice(0, MAX_SHARED_OBJECTS)) {
    const id = Array.isArray(item) ? member(TRAY_OBJECTS.map(object => object.id), item[0]) : null;
    const materialId = Array.isArray(item) && typeof item[2] === 'string' && solidById(item[2]) ? item[2] : null;
    if (id && isVec3(item[1])) objects.push({ id, position: item[1], ...(materialId ? { materialId } : {}) });
  }
  return { light, ...(sun ? { sun } : {}), forces, objects };
}

/** The tray object a solver body came from: same drawn kind, nearest density (the granite stone and the pine ball are both balls). */
export function trayObjectOf(kind: BodyKind, densityKgPerM3: number): TrayObject['id'] {
  const sameKind = TRAY_OBJECTS.filter(object => (object.id === 'stone' ? 'ball' : object.id) === kind);
  const candidates = sameKind.length ? sameKind : TRAY_OBJECTS;
  return candidates.reduce((best, object) => Math.abs(object.densityKgPerM3 - densityKgPerM3) < Math.abs(best.densityKgPerM3 - densityKgPerM3) ? object : best).id;
}

/** The link of the page as it is, with the settings code in the query and the route in the hash. */
export function shareUrl(href: string, code: string): string {
  const url = new URL(href);
  url.searchParams.set(SHARE_PARAM, code);
  return url.toString();
}

/** File names: water2d-<experience>-<simulated seconds>s, safe on every system. */
export function fileStem(experienceId: string, simSeconds: number): string {
  const id = experienceId.replace(/[^a-z0-9-]/g, '') || 'atelier';
  return `water2d-${id}-${Math.max(0, simSeconds).toFixed(1).replace('.', '-')}s`;
}

/**
 * The first video format the browser records: WebM first (Chrome, Firefox), MP4 only where WebM is missing (Safari).
 * Chromium 153 claims `video/mp4;codecs=avc1` but delivered empty data from a WebGPU canvas (checked 2026-10-21).
 */
export const CLIP_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'] as const;
export function pickClipType(supported: (type: string) => boolean): { mimeType: string; extension: 'mp4' | 'webm' } | null {
  const type = CLIP_TYPES.find(candidate => supported(candidate));
  return type ? { mimeType: type, extension: type.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
}
