import type { Vec3 } from '../contracts/common';
import { BODY_KINDS, type BodyKind } from '../liquid/api';
import { visualForMaterial } from '../render/core/bodies/visuals';
import type { I18n } from '../params/types';
import solidsDocument from '../content/solids.json';
import canardScene from '../content/scenes/canard.json';
import type { SolidDef } from '../content/schema';
import { srgbToLinear } from '../liquid/solidLooks';

/**
 * Objects offered by the Add tray (phase 3). The drawn shape follows `materialId` (render/core/bodies/visuals.ts)
 * unless `drawnAs` names it; the look follows the material (M1).
 */
export interface TrayObject {
  readonly id:
    | 'ball'
    | 'duck'
    | 'cube'
    | 'pebble'
    | 'stone'
    | 'steel-cylinder'
    | 'aluminium-cube'
    | 'boulder'
    | 'ice-cube'
    | 'glass-ball'
    | 'glass-prism'
    | 'buoy'
    | 'paddlewheel';
  readonly label: I18n;
  /** Catalogue or scene material; null keeps a plain sphere. */
  readonly materialId: string | null;
  readonly drawnAs?: BodyKind;
  readonly densityKgPerM3: number;
  /** Radius of the solver's sphere proxy, which has the drawn shape's volume. */
  readonly sizeMetres: number;
  /** At most this share of the tank's narrower side (width or depth): the radius shrinks to fit a small tank. */
  readonly tankFraction?: number;
  readonly colourLinear: Vec3;
}

const solids = solidsDocument.solids as readonly SolidDef[];
const solid = (id: string) => {
  const found = solids.find((item) => item.id === id);
  if (!found) throw new Error(`Missing solid ${id}`);
  return found;
};
export { srgbToLinear };

const duckBody = canardScene.bodies[0],
  duckMaterial = canardScene.pbrMaterials[0];
const duckRadius = duckBody.shape.radiusMetres;

/** The shape a tray object is drawn as: `drawnAs`, else the one its material names (bodies/visuals.ts). */
export const trayKind = (object: TrayObject): BodyKind =>
  object.drawnAs ?? BODY_KINDS[visualForMaterial(object.materialId)];

/** The radius a tray object takes in this tank. */
export function traySize(
  object: TrayObject,
  tank: { readonly min: readonly number[]; readonly max: readonly number[] },
): number {
  if (object.tankFraction === undefined) return object.sizeMetres;
  const narrower = Math.min(tank.max[0] - tank.min[0], tank.max[2] - tank.min[2]);
  return Math.max(0.01, Math.min(object.sizeMetres, object.tankFraction * narrower));
}

export const TRAY_OBJECTS: readonly TrayObject[] = Object.freeze([
  {
    id: 'ball',
    label: { fr: 'Balle', en: 'Ball' },
    materialId: 'pin',
    densityKgPerM3: solid('pin').densityKgPerM3.value,
    sizeMetres: 0.025,
    colourLinear: srgbToLinear(solid('pin').colorSrgb),
  },
  // The duck keeps the authored scene's mass and colour: a hollow rubber toy, not solid rubber.
  {
    id: 'duck',
    label: { fr: 'Canard', en: 'Duck' },
    materialId: 'canard',
    densityKgPerM3: duckBody.massKg / ((4 / 3) * Math.PI * duckRadius ** 3),
    sizeMetres: duckRadius,
    colourLinear: duckMaterial.baseColorLinear.slice(0, 3) as unknown as Vec3,
  },
  {
    id: 'cube',
    label: { fr: 'Cube de chêne', en: 'Oak cube' },
    materialId: 'chene',
    densityKgPerM3: solid('chene').densityKgPerM3.value,
    sizeMetres: 0.03,
    colourLinear: srgbToLinear(solid('chene').colorSrgb),
  },
  {
    id: 'pebble',
    label: { fr: 'Galet', en: 'Pebble' },
    materialId: 'granite',
    densityKgPerM3: solid('granite').densityKgPerM3.value,
    sizeMetres: 0.03,
    colourLinear: srgbToLinear(solid('granite').colorSrgb),
  },
  // P7 Eurêka: a granite sphere of known volume (drawn as a ball, so the solver keeps the sphere).
  {
    id: 'stone',
    label: { fr: 'Bille de granit', en: 'Granite ball' },
    materialId: 'granite',
    drawnAs: 'ball',
    densityKgPerM3: solid('granite').densityKgPerM3.value,
    sizeMetres: 0.03,
    colourLinear: srgbToLinear(solid('granite').colorSrgb),
  },
  // M4: objects of metal, recognisable as such: a steel can that sinks, an aluminium cube (the oak cube's shape).
  {
    id: 'steel-cylinder',
    label: { fr: 'Cylindre d’acier', en: 'Steel cylinder' },
    materialId: 'acier',
    drawnAs: 'cylinder',
    densityKgPerM3: solid('acier').densityKgPerM3.value,
    sizeMetres: 0.025,
    colourLinear: srgbToLinear(solid('acier').colorSrgb),
  },
  {
    id: 'aluminium-cube',
    label: { fr: 'Cube d’aluminium', en: 'Aluminium cube' },
    materialId: 'aluminium',
    drawnAs: 'cube',
    densityKgPerM3: solid('aluminium').densityKgPerM3.value,
    sizeMetres: 0.025,
    colourLinear: srgbToLinear(solid('aluminium').colorSrgb),
  },
  // O3: a stone big enough for its volume to show. The tray's others (3 cm at most) raise the large tank's water by half
  // a millimetre; this one, 8 cm across in radius there (2.1 L), by 9 mm, which the level marks read.
  {
    id: 'boulder',
    label: { fr: 'Gros rocher', en: 'Boulder' },
    materialId: 'granite',
    densityKgPerM3: solid('granite').densityKgPerM3.value,
    sizeMetres: 0.08,
    tankFraction: 0.2,
    colourLinear: srgbToLinear(solid('granite').colorSrgb),
  },
  {
    id: 'ice-cube',
    label: { fr: 'Glaçon', en: 'Ice cube' },
    materialId: 'glace',
    drawnAs: 'cube',
    densityKgPerM3: solid('glace').densityKgPerM3.value,
    sizeMetres: 0.028,
    colourLinear: srgbToLinear(solid('glace').colorSrgb),
  },
  {
    id: 'glass-ball',
    label: { fr: 'Bille de verre', en: 'Glass marble' },
    materialId: 'verre',
    drawnAs: 'ball',
    densityKgPerM3: solid('verre').densityKgPerM3.value,
    sizeMetres: 0.025,
    colourLinear: srgbToLinear(solid('verre').colorSrgb),
  },
  {
    id: 'glass-prism',
    label: { fr: 'Prisme en verre', en: 'Glass prism' },
    materialId: 'verre',
    drawnAs: 'prism',
    densityKgPerM3: solid('verre').densityKgPerM3.value,
    sizeMetres: 0.032,
    colourLinear: srgbToLinear(solid('verre').colorSrgb),
  },
  {
    id: 'buoy',
    label: { fr: 'Bouée lestée', en: 'Weighted buoy' },
    materialId: 'bouee',
    drawnAs: 'buoy',
    densityKgPerM3: 460,
    sizeMetres: 0.036,
    colourLinear: srgbToLinear('#f4f2ec'),
  },
  {
    id: 'paddlewheel',
    label: { fr: 'Roue à aubes', en: 'Paddlewheel' },
    materialId: 'chene',
    drawnAs: 'wheel',
    densityKgPerM3: solid('chene').densityKgPerM3.value,
    sizeMetres: 0.045,
    tankFraction: 0.16,
    colourLinear: srgbToLinear(solid('chene').colorSrgb),
  },
]);
