import type { Vec3 } from '../../../contracts/common';

export interface SceneEnvironment {
  readonly glass: { readonly ior: number; readonly thicknessMetres: number; readonly bevelMetres: number };
  readonly frame: { readonly widthMetres: number; readonly colorLinear: Vec3; readonly specular: number };
  readonly floor: {
    readonly tileSizeMetres: number;
    readonly groutFraction: number;
    readonly groutContrast: number;
  };
}

/**
 * Tank geometry and IOR are prescribed by M5; colours are uncalibrated visual choices. Lighting comes from the
 * atelier HDR panorama since phase 2 (render/core/environment), so the analytic sky, window and ceiling are gone.
 */
export const DEFAULT_SCENE = {
  glass: { ior: 1.5, thicknessMetres: 0.008, bevelMetres: 0.001 }, // M5: 8 mm product pane, 1 mm bevel.
  frame: { widthMetres: 0.006, colorLinear: [0.56, 0.57, 0.6], specular: 0.25 }, // 6 mm band along the edges, drawn as glass seen edge-on since M3 (colour and specular unused).
  floor: { tileSizeMetres: 0.05, groutFraction: 0.025, groutContrast: 0.12 }, // 5 cm tiles, subdued grout.
} as const satisfies SceneEnvironment;

/**
 * R3 floor styles (visual choices): the atelier's pale tiles, and the pool's small dark tiles with light grout (after
 * WebGL Water, Evan Wallace 2011), on which caustics show best.
 */
export const FLOOR_STYLES = {
  atelier: {
    tileSizeMetres: DEFAULT_SCENE.floor.tileSizeMetres,
    groutFraction: DEFAULT_SCENE.floor.groutFraction,
    groutContrast: DEFAULT_SCENE.floor.groutContrast,
    tileLinear: [0.82, 0.84, 0.85],
    groutLinear: null,
  },
  pool: {
    tileSizeMetres: 0.025,
    groutFraction: 0.05,
    groutContrast: 0,
    tileLinear: [0.06, 0.25, 0.36],
    groutLinear: 0.62,
  },
  /** Coarse sand between the rocks of the cove: one plain colour, no joints. Authored. */
  sand: {
    tileSizeMetres: 1,
    groutFraction: 0,
    groutContrast: 0,
    tileLinear: [0.36, 0.3, 0.2],
    groutLinear: null,
  },
} as const satisfies Record<
  string,
  {
    tileSizeMetres: number;
    groutFraction: number;
    groutContrast: number;
    tileLinear: Vec3;
    groutLinear: number | null;
  }
>;
export type FloorStyle = keyof typeof FLOOR_STYLES;
/** Scenes laid on the pool floor; every other scene keeps the atelier's. */
export const POOL_FLOOR_SCENES: ReadonlySet<string> = new Set(['piscine', 'piscine-nuit']);
/** Coarse sand under the rocks of the coast. */
export const SAND_SCENES: ReadonlySet<string> = new Set(['crique', 'souffleur']);
export const floorStyleOf = (sceneId: string): FloorStyle =>
  POOL_FLOOR_SCENES.has(sceneId) ? 'pool' : SAND_SCENES.has(sceneId) ? 'sand' : 'atelier';
