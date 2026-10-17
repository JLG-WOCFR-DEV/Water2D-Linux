import type { Vec3 } from '../../../contracts/common';

export interface SceneEnvironment {
  readonly glass: { readonly ior: number; readonly thicknessMetres: number; readonly bevelMetres: number };
  readonly frame: { readonly widthMetres: number; readonly colorLinear: Vec3; readonly specular: number };
  readonly floor: { readonly tileSizeMetres: number; readonly groutFraction: number; readonly groutContrast: number };
}

/**
 * Tank geometry and IOR are prescribed by M5; colours are uncalibrated visual choices. Lighting comes from the
 * atelier HDR panorama since phase 2 (render/core/environment), so the analytic sky, window and ceiling are gone.
 */
export const DEFAULT_SCENE = {
  glass: { ior: 1.5, thicknessMetres: 0.008, bevelMetres: 0.001 }, // M5: 8 mm product pane, 1 mm bevel.
  frame: { widthMetres: 0.006, colorLinear: [0.56, 0.57, 0.6], specular: 0.25 }, // M5 6 mm profile; brushed aluminium since phase 2 (matte anthracite read as black lines).
  floor: { tileSizeMetres: 0.05, groutFraction: 0.025, groutContrast: 0.12 }, // 5 cm tiles, subdued grout.
} as const satisfies SceneEnvironment;
