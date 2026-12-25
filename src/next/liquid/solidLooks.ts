import solidsDocument from '../content/solids.json';
import { SOLID_PATTERNS, type SolidAppearance, type SolidDef } from '../content/schema';
import type { Vec3 } from '../contracts/common';
import type { PbrMaterial } from '../contracts/scene';

const SOLIDS = solidsDocument.solids as readonly SolidDef[];
export const solidById = (id: string | null | undefined): SolidDef | null =>
  SOLIDS.find((solid) => solid.id === id) ?? null;

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
/** `#rrggbb` sRGB to linear RGB. */
export function srgbToLinear(hex: string): Vec3 {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`Invalid colour ${hex}`);
  return [1, 2, 3].map((i) => linear(parseInt(match[i], 16) / 255)) as unknown as Vec3;
}

/** What the renderer needs of an object's material (M1): water/*.wgsl reads it as two vec4 per object slot. */
export type BodyLook = Omit<SolidAppearance, 'source'>;
/** A plastic: what an object of no known material looks like. */
export const PLAIN_LOOK: BodyLook = {
  roughness: 0.5,
  metallic: 0,
  ior: 1.5,
  transmission: 0,
  pattern: 'plain',
  porosity: 0,
};
// The rubber duck is a scene material, not a catalogue solid: its look is the catalogue's rubber;
// the maritime buoy uses glossy polyethylene hull look; a scene's paddle wheel is oak.
const ALIASES: Readonly<Record<string, string>> = {
  canard: 'caoutchouc',
  bouee: 'polyethylene',
  roue: 'chene',
};

/**
 * Look of an object of material `id`: the catalogue's (solids.json), else the scene's PBR material of that id, else a
 * plain plastic.
 */
export function bodyLook(
  id: string | null | undefined,
  sceneMaterials: readonly PbrMaterial[] = [],
): BodyLook {
  const solid = solidById(id && Object.hasOwn(ALIASES, id) ? ALIASES[id] : id);
  if (solid) {
    const { source: _source, ...look } = solid.appearance;
    return look;
  }
  const scene = sceneMaterials.find((material) => material.id === id);
  if (scene)
    return {
      ...PLAIN_LOOK,
      roughness: scene.roughness,
      metallic: scene.metalness,
      ior: scene.ior,
      transmission: scene.transmission,
    };
  return PLAIN_LOOK;
}

export const LOOK_FLOATS = 8;
/** Two vec4 per slot: (roughness, metallic, transmission, pattern), (ior, porosity, 0, 0); empty slots plain. */
export function packBodyLooks(looks: readonly (BodyLook | null | undefined)[], slots: number): Float32Array {
  const data = new Float32Array(slots * LOOK_FLOATS);
  for (let slot = 0; slot < slots; slot++) {
    const look = looks[slot] ?? PLAIN_LOOK;
    data.set(
      [
        look.roughness,
        look.metallic,
        look.transmission,
        SOLID_PATTERNS.indexOf(look.pattern),
        look.ior,
        look.porosity,
        0,
        0,
      ],
      slot * LOOK_FLOATS,
    );
  }
  return data;
}
