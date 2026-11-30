import { MAX_BODIES, MAX_LIGHTS, MAX_ROCKS } from './renderSafety';
import { MAX_SOLID } from './shapeMatch';

/**
 * Uniforme Env 3D — une source de vérité TypeScript ↔ WGSL.
 *
 * Layout (32-bit words, 7× vec4 = 28 floats utiles, buffer 32 floats / 128 octets) :
 *   tap    0–3   robinet xyz + présence du mesh
 *   bmin   4–7   coin min + floorOn
 *   bmax   8–11  coin max + temps
 *   sun   12–15  azimut, élévation, cutawayOff, sélection
 *   light 16–19  key, fill, sprites cluster, bloom
 *   counts 20–23 corps, rochers, lampes, solides
 *   hf    24–27  résolution heightfield, niveau, hybride, niveau d'eau estimé (PBF)
 */
export const ENV3_FLOATS = 32;
export const ENV3_BYTES = ENV3_FLOATS * 4;
export const ENV3_USED_FLOATS = 28;

export const ENV3_SLOT = {
  tapX: 0,
  tapY: 1,
  tapZ: 2,
  tapOn: 3,
  minX: 4,
  minY: 5,
  minZ: 6,
  floorOn: 7,
  maxX: 8,
  maxY: 9,
  maxZ: 10,
  time: 11,
  sunAz: 12,
  sunEl: 13,
  cutawayOff: 14,
  sel: 15,
  keyI: 16,
  fillI: 17,
  solidPts: 18,
  bloom: 19,
  bodies: 20,
  rocks: 21,
  lights: 22,
  solids: 23,
  hfRes: 24,
  hfWater: 25,
  hfHybrid: 26,
  /** Surface libre estimée (y monde) pour le test « caméra immergée » du shade. */
  waterY: 27,
} as const;

export const ENV3_EXTRA_SLOT = {
  /** 0 = aquarium verre, 1 = aquarium invisible (studio pur), 2 = sphère d'eau. */
  containerMode: 28,
  /** 1 = carte caustique forward-projected active (texCaustic). */
  causticMapOn: 29,
  /** 0 = Terre ↓, 1 = Zéro-G, 2 = Inversée ↑, 3 = Sphère centrale, 4 = Inclinée. */
  gravityMode: 30,
  reserved: 31,
} as const;

export type Env3Slot = (typeof ENV3_SLOT)[keyof typeof ENV3_SLOT];

/** Struct WGSL alignée sur ENV3_SLOT + 4 floats d'extension dans les 128 octets. */
export const ENV3_WGSL = `struct Env {
  tap    : vec4f,
  bmin   : vec4f,
  bmax   : vec4f,
  sun    : vec4f,
  light  : vec4f,
  counts : vec4f,
  hf     : vec4f,
  extra  : vec4f,
};`;

export interface Env3Fields {
  tap: readonly [number, number, number];
  tapOn: number;
  bmin: readonly [number, number, number];
  floorOn: number;
  bmax: readonly [number, number, number];
  time: number;
  sunAz: number;
  sunEl: number;
  cutawayOff: number;
  sel: number;
  keyI: number;
  fillI: number;
  solidPts: number;
  bloom: number;
  bodies: number;
  rocks: number;
  lights: number;
  solids: number;
  hfRes?: number;
  hfWater?: number;
  hfHybrid?: number;
  /** Niveau d'eau estimé (y monde). Absent ou 0 = inconnu, le shade se replie sur le haut du bac. */
  waterY?: number;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function createEnv3(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(ENV3_FLOATS);
  out[ENV3_SLOT.keyI] = 1;
  out[ENV3_SLOT.fillI] = 0.42;
  return out;
}

export function writeRenderSceneCounts(
  out: Float32Array,
  bodies: number,
  rocks: number,
  lights: number,
  solids: number
): void {
  if (out.length < ENV3_USED_FLOATS) throw new RangeError('Env buffer too small');
  out[ENV3_SLOT.bodies] = Math.min(MAX_BODIES, Math.max(0, Math.trunc(finite(bodies))));
  out[ENV3_SLOT.rocks] = Math.min(MAX_ROCKS, Math.max(0, Math.trunc(finite(rocks))));
  out[ENV3_SLOT.lights] = Math.min(MAX_LIGHTS, Math.max(0, Math.trunc(finite(lights))));
  out[ENV3_SLOT.solids] = Math.min(MAX_SOLID, Math.max(0, Math.trunc(finite(solids))));
}

export function writeEnv3Heightfield(
  out: Float32Array,
  resolution: number,
  waterLevel: number,
  hybrid: boolean
): void {
  if (out.length < ENV3_USED_FLOATS) throw new RangeError('Env buffer too small');
  out[ENV3_SLOT.hfRes] = finite(resolution);
  out[ENV3_SLOT.hfWater] = finite(waterLevel);
  out[ENV3_SLOT.hfHybrid] = hybrid ? 1 : 0;
}

/**
 * Surface libre au repos d'un volume de particules PBF : conservation du volume
 * (N · S³) sur l'emprise horizontale du bac, bornée à la hauteur du bac.
 */
export function estimateWaterLevel3(
  particleCount: number,
  spacing: number,
  bmin: readonly [number, number, number],
  bmax: readonly [number, number, number]
): number {
  const area = Math.max((bmax[0] - bmin[0]) * (bmax[2] - bmin[2]), 1);
  const n = Math.max(0, finite(particleCount));
  const s = Math.max(finite(spacing, 1), 1e-3);
  const h = n * s * s * s / area;
  return Math.min(bmax[1], bmin[1] + h);
}

export function writeEnv3(out: Float32Array, fields: Env3Fields): void {
  if (out.length < ENV3_USED_FLOATS) throw new RangeError('Env buffer too small');
  out[ENV3_SLOT.tapX] = finite(fields.tap[0]);
  out[ENV3_SLOT.tapY] = finite(fields.tap[1]);
  out[ENV3_SLOT.tapZ] = finite(fields.tap[2]);
  out[ENV3_SLOT.tapOn] = finite(fields.tapOn);
  out[ENV3_SLOT.minX] = finite(fields.bmin[0]);
  out[ENV3_SLOT.minY] = finite(fields.bmin[1]);
  out[ENV3_SLOT.minZ] = finite(fields.bmin[2]);
  out[ENV3_SLOT.floorOn] = finite(fields.floorOn);
  out[ENV3_SLOT.maxX] = finite(fields.bmax[0]);
  out[ENV3_SLOT.maxY] = finite(fields.bmax[1]);
  out[ENV3_SLOT.maxZ] = finite(fields.bmax[2]);
  out[ENV3_SLOT.time] = finite(fields.time);
  out[ENV3_SLOT.sunAz] = finite(fields.sunAz);
  out[ENV3_SLOT.sunEl] = finite(fields.sunEl);
  out[ENV3_SLOT.cutawayOff] = finite(fields.cutawayOff);
  out[ENV3_SLOT.sel] = finite(fields.sel);
  out[ENV3_SLOT.keyI] = finite(fields.keyI);
  out[ENV3_SLOT.fillI] = finite(fields.fillI);
  out[ENV3_SLOT.solidPts] = finite(fields.solidPts);
  out[ENV3_SLOT.bloom] = finite(fields.bloom);
  writeRenderSceneCounts(out, fields.bodies, fields.rocks, fields.lights, fields.solids);
  out[ENV3_SLOT.waterY] = finite(fields.waterY ?? 0);
  if (fields.hfRes !== undefined || fields.hfWater !== undefined || fields.hfHybrid !== undefined) {
    writeEnv3Heightfield(
      out,
      fields.hfRes ?? 0,
      fields.hfWater ?? 0,
      (fields.hfHybrid ?? 0) > 0.5
    );
  }
}

export function env3WgslFieldOrder(): string[] {
  return ['tap', 'bmin', 'bmax', 'sun', 'light', 'counts', 'hf', 'extra'];
}
