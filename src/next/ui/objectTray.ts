import type { Vec3 } from '../contracts/common';
import type { I18n } from '../params/types';
import solidsDocument from '../content/solids.json';
import canardScene from '../content/scenes/canard.json';
import type { SolidDef } from '../content/schema';

/** Objects offered by the Add tray (phase 3). The drawn shape follows `materialId` (render/core/bodies/visuals.ts). */
export interface TrayObject {
  readonly id: 'ball' | 'duck' | 'cube' | 'pebble' | 'stone';
  readonly label: I18n;
  /** Catalogue or scene material; null keeps a plain sphere. */
  readonly materialId: string | null;
  readonly densityKgPerM3: number;
  /** Radius of the solver's sphere proxy, which has the drawn shape's volume. */
  readonly sizeMetres: number;
  readonly colourLinear: Vec3;
}

const solids = solidsDocument.solids as readonly SolidDef[];
const solid = (id: string) => {
  const found = solids.find(item => item.id === id);
  if (!found) throw new Error(`Missing solid ${id}`);
  return found;
};
const linear = (channel: number) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
/** `#rrggbb` sRGB to linear RGB. */
export function srgbToLinear(hex: string): Vec3 {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`Invalid colour ${hex}`);
  return [1, 2, 3].map(i => linear(parseInt(match[i], 16) / 255)) as unknown as Vec3;
}

const duckBody = canardScene.bodies[0], duckMaterial = canardScene.pbrMaterials[0];
const duckRadius = duckBody.shape.radiusMetres;

export const TRAY_OBJECTS: readonly TrayObject[] = Object.freeze([
  { id: 'ball', label: { fr: 'Balle', en: 'Ball' }, materialId: null, densityKgPerM3: solid('pin').densityKgPerM3.value,
    sizeMetres: 0.025, colourLinear: srgbToLinear(solid('pin').colorSrgb) },
  // The duck keeps the authored scene's mass and colour: a hollow rubber toy, not solid rubber.
  { id: 'duck', label: { fr: 'Canard', en: 'Duck' }, materialId: 'canard', densityKgPerM3: duckBody.massKg / (4 / 3 * Math.PI * duckRadius ** 3),
    sizeMetres: duckRadius, colourLinear: duckMaterial.baseColorLinear.slice(0, 3) as unknown as Vec3 },
  { id: 'cube', label: { fr: 'Cube de chêne', en: 'Oak cube' }, materialId: 'chene', densityKgPerM3: solid('chene').densityKgPerM3.value,
    sizeMetres: 0.03, colourLinear: srgbToLinear(solid('chene').colorSrgb) },
  { id: 'pebble', label: { fr: 'Galet', en: 'Pebble' }, materialId: 'granite', densityKgPerM3: solid('granite').densityKgPerM3.value,
    sizeMetres: 0.03, colourLinear: srgbToLinear(solid('granite').colorSrgb) },
  // P7 Eurêka: a granite sphere of known volume (no material id, so the solver and the renderer keep the sphere).
  { id: 'stone', label: { fr: 'Bille de granit', en: 'Granite ball' }, materialId: null, densityKgPerM3: solid('granite').densityKgPerM3.value,
    sizeMetres: 0.03, colourLinear: srgbToLinear(solid('granite').colorSrgb) },
]);
