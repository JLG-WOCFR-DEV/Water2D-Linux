import type { Vec3 } from '../contracts/common';
import {
  BODY_KINDS,
  checkDensity,
  checkLight,
  LIQUID_LIMITS,
  type AddBodyRequest,
  type BodyKind,
  type LightSpec,
} from '../liquid/api';
import {
  GRAVITY_STRENGTHS,
  JET_RATES,
  MAX_NOZZLES,
  COVE_RHYTHMS,
  SCENE_RHYTHMS,
  WAVE_HEIGHTS,
  WAVE_RHYTHMS,
  type GravityForce,
  type JetRate,
  type Nozzle,
  type WaveMachine,
} from './forces';
import { TRAY_OBJECTS, trayKind } from './objectTray';
import { solidById, srgbToLinear } from '../liquid/solidLooks';

/**
 * P14 « Partager »: a link reopens an experience with the settings one played with (light, forces, objects), replayed
 * through the same commands as by hand once the water is ready. The settings ride in the query (`?r=`), so the hash
 * route is untouched; they are compact JSON in base64url, rounded to the millimetre, and strictly validated on read: a
 * malformed or hostile link drops what it cannot read, never more.
 *
 * Version 2 (28 October): the objects are the tank's complete list, each as it is (drawn shape, size, density,
 * material), so the experience reopens without its own objects and adds these. Version 1 named a tray object and an
 * optional material; it still reads, with the tray's size and the material's density.
 */
export const SHARE_PARAM = 'r';
export const SHARE_VERSION = 2;
/** A clip lasts this long at most (seconds of wall time); one stops it sooner. */
export const CLIP_SECONDS = 10;
/** At most the solver's eight bodies. */
export const MAX_SHARED_OBJECTS = 8;

export interface SharedJet {
  readonly nozzle: Nozzle;
  readonly rate: JetRate;
}
export interface SharedForces {
  readonly gravity: GravityForce | null;
  readonly waves: WaveMachine | null;
  readonly jets: readonly SharedJet[];
  readonly attractor: Vec3 | null;
}
/** An object as it is in the tank: `sizeMetres` is the solver sphere's radius, `materialId` its look (M1). */
export interface SharedObject {
  readonly kind: BodyKind;
  readonly position: Vec3;
  readonly sizeMetres: number;
  readonly densityKgPerM3: number;
  readonly materialId?: string;
}
export interface SharedSettings {
  /** A light preset id of the workshop (checked against its list by the caller). */
  readonly light: string | null;
  /** A sun set by hand with the light sliders, when it matches no preset. */
  readonly sun?: LightSpec['sun'] | null;
  readonly forces: SharedForces | null;
  /** The tank's complete list: an empty list reopens the experience without objects. */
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
    const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (code.length % 4)) % 4));
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(binary, (char) => char.charCodeAt(0)),
    );
  } catch {
    return null;
  }
}

/** The settings as a link code: short keys, millimetres, nothing that is at its default. */
export function encodeShare(settings: SharedSettings): string {
  const f = settings.forces,
    compact: Record<string, unknown> = { v: SHARE_VERSION };
  if (settings.light) compact.l = settings.light;
  if (settings.sun)
    compact.s = [
      Math.round(settings.sun.azimuthDeg),
      Math.round(settings.sun.elevationDeg),
      Math.round(settings.sun.colorTemperatureK),
      Math.round(settings.sun.intensity * 100) / 100,
    ];
  if (f && (f.gravity || f.waves || f.jets.length || f.attractor)) {
    compact.f = {
      ...(f.gravity ? { g: [f.gravity.strength, Math.round(f.gravity.angleDeg)] } : {}),
      ...(f.waves ? { w: [f.waves.rhythm, f.waves.height] } : {}),
      ...(f.jets.length
        ? {
            j: f.jets.map((jet) => [
              vec(jet.nozzle.baseMetres),
              vec(jet.nozzle.wallNormal),
              vec(jet.nozzle.direction),
              jet.rate,
            ]),
          }
        : {}),
      ...(f.attractor ? { a: vec(f.attractor) } : {}),
    };
  }
  if (settings.objects.length)
    compact.o = settings.objects
      .slice(0, MAX_SHARED_OBJECTS)
      .map((object) => [
        object.kind,
        vec(object.position),
        Math.round(object.sizeMetres * 1e5) / 1e5,
        Math.round(object.densityKgPerM3 * 1000) / 1000,
        ...(object.materialId ? [object.materialId] : []),
      ]);
  return toBase64Url(JSON.stringify(compact));
}

const isVec3 = (value: unknown): value is Vec3 =>
  Array.isArray(value) &&
  value.length === 3 &&
  value.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100);
const unit = (v: Vec3): Vec3 | null => {
  const l = Math.hypot(...v);
  return l > 1e-6 ? (v.map((x) => x / l) as unknown as Vec3) : null;
};
const member = <T extends string>(list: readonly T[], value: unknown): T | null =>
  typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : null;
/** A catalogue material, or a scene's own that a tray object wears (the duck's rubber). */
const knownMaterial = (value: unknown): string | null =>
  typeof value === 'string' &&
  (solidById(value) || TRAY_OBJECTS.some((object) => object.materialId === value))
    ? value
    : null;
const bodySize = (value: unknown): number | null =>
  typeof value === 'number' &&
  value >= LIQUID_LIMITS.bodySizeMetres.min &&
  value <= LIQUID_LIMITS.bodySizeMetres.max
    ? value
    : null;
const bodyDensity = (value: unknown): number | null => {
  if (typeof value !== 'number') return null;
  const checked = checkDensity(value);
  return checked.ok ? checked.value : null;
};

function objectV2(item: unknown): SharedObject | null {
  if (!Array.isArray(item)) return null;
  const kind = member(BODY_KINDS, item[0]),
    sizeMetres = bodySize(item[2]),
    densityKgPerM3 = bodyDensity(item[3]),
    materialId = knownMaterial(item[4]);
  return kind && isVec3(item[1]) && sizeMetres !== null && densityKgPerM3 !== null
    ? { kind, position: item[1], sizeMetres, densityKgPerM3, ...(materialId ? { materialId } : {}) }
    : null;
}
/** Version 1: a tray object, with the density of the material chosen in the inspector (what `setBody` gave it). */
function objectV1(item: unknown): SharedObject | null {
  if (!Array.isArray(item) || !isVec3(item[1])) return null;
  const tray = TRAY_OBJECTS.find((object) => object.id === item[0]),
    solid = solidById(typeof item[2] === 'string' ? item[2] : null);
  if (!tray) return null;
  const materialId = solid?.id ?? tray.materialId;
  return {
    kind: trayKind(tray),
    position: item[1],
    sizeMetres: tray.sizeMetres,
    densityKgPerM3: solid?.densityKgPerM3.value ?? tray.densityKgPerM3,
    ...(materialId ? { materialId } : {}),
  };
}

/** Reads a link code; null when it is not a link of this version at all. Each part that is malformed is dropped alone. */
export function decodeShare(code: string): SharedSettings | null {
  const text = fromBase64Url(code);
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const version = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { v?: unknown }).v : null;
  if (version !== 1 && version !== SHARE_VERSION) return null;
  const r = raw as { l?: unknown; s?: unknown; f?: unknown; o?: unknown };
  const light = typeof r.l === 'string' && /^[a-z]{1,24}$/.test(r.l) ? r.l : null;
  const s =
    Array.isArray(r.s) && r.s.length === 4 && r.s.every((v) => typeof v === 'number' && Number.isFinite(v))
      ? (r.s as number[])
      : null;
  const candidate = s
    ? { azimuthDeg: ((s[0] % 360) + 360) % 360, elevationDeg: s[1], colorTemperatureK: s[2], intensity: s[3] }
    : null;
  const sun = candidate && checkLight({ sun: candidate, spot: null }).ok ? candidate : null;
  let forces: SharedForces | null = null;
  if (r.f && typeof r.f === 'object' && !Array.isArray(r.f)) {
    const f = r.f as { g?: unknown; w?: unknown; j?: unknown; a?: unknown };
    const strengths = GRAVITY_STRENGTHS.map((item) => item.id),
      rhythms = [...WAVE_RHYTHMS.map((item) => item.id), ...SCENE_RHYTHMS, ...COVE_RHYTHMS];
    const strength = Array.isArray(f.g) ? member(strengths, f.g[0]) : null,
      angle = Array.isArray(f.g) ? f.g[1] : null;
    const gravity =
      strength && typeof angle === 'number' && Number.isFinite(angle)
        ? { strength, angleDeg: Math.max(-180, Math.min(180, Math.round(angle))) }
        : null;
    const rhythm = Array.isArray(f.w) ? member(rhythms, f.w[0]) : null,
      height = Array.isArray(f.w)
        ? member(
            WAVE_HEIGHTS.map((item) => item.id),
            f.w[1],
          )
        : null;
    const jets: SharedJet[] = [];
    if (Array.isArray(f.j))
      for (const item of f.j.slice(0, MAX_NOZZLES)) {
        if (
          !Array.isArray(item) ||
          item.length !== 4 ||
          !isVec3(item[0]) ||
          !isVec3(item[1]) ||
          !isVec3(item[2])
        )
          continue;
        const wallNormal = unit(item[1]),
          direction = unit(item[2]),
          rate = member(
            JET_RATES.map((entry) => entry.id),
            item[3],
          );
        if (wallNormal && direction && rate)
          jets.push({ nozzle: { baseMetres: item[0], wallNormal, direction }, rate });
      }
    forces = {
      gravity,
      waves: rhythm && height ? { rhythm, height } : null,
      jets,
      attractor: isVec3(f.a) ? f.a : null,
    };
  }
  const objects: SharedObject[] = [];
  if (Array.isArray(r.o))
    for (const item of r.o.slice(0, MAX_SHARED_OBJECTS)) {
      const object = version === 1 ? objectV1(item) : objectV2(item);
      if (object) objects.push(object);
    }
  return { light, ...(sun ? { sun } : {}), forces, objects };
}

/** The colour a material gives an object: the catalogue's, or the tray object's that wears it (the duck). */
function colourOf(materialId: string | undefined): Vec3 | undefined {
  const solid = solidById(materialId);
  return solid
    ? srgbToLinear(solid.colorSrgb)
    : TRAY_OBJECTS.find((object) => object.materialId === materialId)?.colourLinear;
}
/** The tray's boulder shares `kind: 'pebble'` with the smaller pebble (3 cm); its larger radius restores its name. */
const BOULDER_TRAY = TRAY_OBJECTS.find((object) => object.id === 'boulder');
const BOULDER_MIN_RADIUS_METRES = 0.05;

/** The commands that recreate the shared objects, each whole in one `addBody` (drawn shape, size, density, material). */
export function sharedBodyRequests(objects: readonly SharedObject[]): AddBodyRequest[] {
  return objects.map((object) => {
    const colourLinear = colourOf(object.materialId);
    const label =
      BOULDER_TRAY && object.kind === 'pebble' && object.sizeMetres >= BOULDER_MIN_RADIUS_METRES
        ? BOULDER_TRAY.label
        : undefined;
    return {
      shape: 'sphere',
      sizeMetres: object.sizeMetres,
      densityKgPerM3: object.densityKgPerM3,
      positionMetres: object.position,
      drawnAs: object.kind,
      ...(label ? { label } : {}),
      ...(object.materialId ? { materialId: object.materialId } : {}),
      ...(colourLinear ? { colourLinear } : {}),
    };
  });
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
export const CLIP_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4;codecs=avc1',
  'video/mp4',
] as const;
export function pickClipType(
  supported: (type: string) => boolean,
): { mimeType: string; extension: 'mp4' | 'webm' } | null {
  const type = CLIP_TYPES.find((candidate) => supported(candidate));
  return type ? { mimeType: type, extension: type.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
}
