import type { SceneDoc4 } from '../../scene-v2/types';
import { debordementScene } from './debordementScene';

// E1b (roadmap-environnements-2026-12.md): the overflowing aquarium's glass and water, without the tap, under more air,
// on a tray of one of three widths. The wide one is « Le galet et l'aquarium », the experience the app opens on; the
// two others are bench trials (dev builds only).
//
// Kept from `debordement`: fresh water, vertical gravity, the horizontal desk, the four glass walls (two cells, 1.44 cm
// thick, rim at 10.82 cm) around a 21.6 x 14.4 cm opening, and its 9.9 cm of water, 9.4 mm under the rim (about 290 mL
// to the brim). The water volume is unchanged, so is the cell (7.2 mm at 65 k): every variant compares at the same
// grid spacing, particle count and gesture.
// Changed: no tap (a drop is the gesture); the domain is 40 cells high, 28.8 cm instead of 21.6, so that a pebble can be
// let go about 10 cm above the water (in `debordement` its shape envelope, 1.8 radii, reached the closed top above
// 16 cm) and splashes have room to fall back; the tray's four rims (2.9 cm high, two cells thick) stand at the domain's
// sides, which sit `band` cells beyond the glass: the domain's walls above the rims are the artificial limits the bench
// watches (realism-bench --flux, `limits`).
// Every box face lies 0.2 mm beyond a grid plane towards the open side (fontaineScene.ts): a cut cell is almost empty.
const DX = 0.0072,
  BEYOND = 0.0002,
  RIM_CELLS = 2, // tray rim thickness
  RIM_HALF_HEIGHT = 0.0145,
  HEIGHT = 40 * DX;
/** Cells from the glass's outer face (17 cells from the centre along x, 12 along z) to the tray rim's inner face. */
export const AQUARIUM_TABLE_BANDS = { large: 10, moyen: 6, etroit: 3 } as const;
export type AquariumTableBand = keyof typeof AQUARIUM_TABLE_BANDS;
export const AQUARIUM_TABLE_IDS = {
  large: 'aquarium-table',
  moyen: 'aquarium-table-moyen',
  etroit: 'aquarium-table-etroit',
} as const satisfies Record<AquariumTableBand, string>;
type TrialBand = Exclude<AquariumTableBand, 'large'>;
/** The widths kept for the benches. */
export const AQUARIUM_TABLE_TRIALS: readonly (readonly [TrialBand, string])[] = [
  ['moyen', AQUARIUM_TABLE_IDS.moyen],
  ['etroit', AQUARIUM_TABLE_IDS.etroit],
];
const GLASS_OUTER_CELLS = { x: 17, z: 12 };
/**
 * E1b point 4: the pebble, held 20 cm above the desk (10 cm above the water) until a recorded release: grabbed and let
 * go, or « Lâcher le galet » (`play/held.ts`); it never falls by itself at load. Granite, radius 35 mm (about 180 mL
 * once under water), off centre as in the bench's first drop.
 */
export const AQUARIUM_TABLE_PEBBLE = {
  id: 'galet',
  positionMetres: [0.05, 0.2, 0.02],
  radiusMetres: 0.035,
  densityKgPerM3: 2700,
} as const;
const GRANITE = {
  id: 'granite',
  baseColorLinear: [0.1946178304415758, 0.18116424424986022, 0.16826940018969075, 1],
  roughness: 0.82,
  metalness: 0,
  ior: 1.5,
  transmission: 0,
};

const box = (id: string, centre: number[], half: number[]) => ({
  id,
  shape: { kind: 'box', halfExtentMetres: half },
  transform: { position: centre, orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
  friction: 0,
});

export function aquariumTableScene(band: AquariumTableBand): SceneDoc4 {
  const cells = AQUARIUM_TABLE_BANDS[band];
  const hx = (GLASS_OUTER_CELLS.x + cells + RIM_CELLS) * DX,
    hz = (GLASS_OUTER_CELLS.z + cells + RIM_CELLS) * DX;
  const bounds = { min: [-hx, 0, -hz], max: [hx, HEIGHT, hz] };
  const rimHalf = (RIM_CELLS * DX + BEYOND) / 2; // from the domain wall to 0.2 mm inside the grid plane two cells in
  const across = hx - RIM_CELLS * DX + BEYOND; // the front and back rims reach into the side ones, as in `debordement`
  const base = structuredClone(debordementScene);
  const glass = new Set(base.world.glassColliderIds ?? []);
  return {
    ...base,
    id: AQUARIUM_TABLE_IDS[band],
    title: band === 'large' ? 'Le galet et l’aquarium' : `Aquarium sur la table, pilote (${band})`,
    tank: { ...base.tank, bounds },
    world: { ...base.world, bounds },
    colliders: [
      ...base.colliders.filter((c) => glass.has(c.id)),
      box('plateau-gauche', [-hx + rimHalf, RIM_HALF_HEIGHT, 0], [rimHalf, RIM_HALF_HEIGHT, hz]),
      box('plateau-droit', [hx - rimHalf, RIM_HALF_HEIGHT, 0], [rimHalf, RIM_HALF_HEIGHT, hz]),
      box('plateau-arriere', [0, RIM_HALF_HEIGHT, -hz + rimHalf], [across, RIM_HALF_HEIGHT, rimHalf]),
      box('plateau-avant', [0, RIM_HALF_HEIGHT, hz - rimHalf], [across, RIM_HALF_HEIGHT, rimHalf]),
    ],
    bodies: [
      {
        id: AQUARIUM_TABLE_PEBBLE.id,
        shape: { kind: 'sphere', radiusMetres: AQUARIUM_TABLE_PEBBLE.radiusMetres },
        transform: {
          position: [...AQUARIUM_TABLE_PEBBLE.positionMetres],
          orientation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        friction: 0.5,
        massKg:
          (AQUARIUM_TABLE_PEBBLE.densityKgPerM3 * 4 * Math.PI * AQUARIUM_TABLE_PEBBLE.radiusMetres ** 3) / 3,
        pbrMaterialId: GRANITE.id,
        velocityMPerSecond: [0, 0, 0],
        angularVelocityRadPerSecond: [0, 0, 0],
      },
    ],
    pbrMaterials: [...base.pbrMaterials.filter((material) => material.id !== GRANITE.id), GRANITE],
    emitters: [],
  } as unknown as SceneDoc4;
}
