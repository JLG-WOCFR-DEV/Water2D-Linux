import type { Vec3 } from '../../../contracts/common';

export interface SceneEnvironment {
  readonly glass: { readonly ior: number; readonly thicknessMetres: number; readonly bevelMetres: number };
  readonly frame: { readonly widthMetres: number; readonly colorLinear: Vec3; readonly roughness: number; readonly specular: number };
  readonly table: { readonly colorLinear: Vec3; readonly shadowStrength: number; readonly shadowBiasMetres: number; readonly fogPerMetre: number };
  readonly floor: { readonly colorLinear: Vec3; readonly tileSizeMetres: number; readonly groutFraction: number; readonly groutContrast: number };
  readonly sky: { readonly lowLinear: Vec3; readonly highLinear: Vec3; readonly gradientPower: number; readonly ambientFill: number };
  readonly window: AreaSource;
  readonly ceiling: AreaSource;
  readonly sourceEdgeSoftness: number;
  readonly legacySunDirection: Vec3;
  readonly directSunIntensity: number;
}
interface AreaSource { readonly direction: Vec3; readonly colorLinear: Vec3; readonly intensity: number; readonly halfWidth: number; readonly aspect: number }

/** Geometry/IOR are prescribed by M5; colours, radiance and source extents below are uncalibrated visual choices. */
export const DEFAULT_SCENE = {
  glass: { ior: 1.5, thicknessMetres: 0.008, bevelMetres: 0.001 }, // M5: 8 mm product pane, 1 mm bevel.
  frame: { widthMetres: 0.006, colorLinear: [0.045, 0.05, 0.055], roughness: 0.85, specular: 0.02 }, // M5: 6 mm matte anthracite profile.
  table: { colorLinear: [0.72, 0.72, 0.72], shadowStrength: 0.28, shadowBiasMetres: 0.0001, fogPerMetre: 0.25 }, // Neutral grey; contact bias is one tenth of the bevel.
  floor: { colorLinear: [0.68, 0.68, 0.68], tileSizeMetres: 0.05, groutFraction: 0.025, groutContrast: 0.12 }, // Retain the existing 5 cm visual scale, with neutral subdued grout.
  sky: { lowLinear: [0.83, 0.855, 0.88], highLinear: [0.72, 0.78, 0.84], gradientPower: 0.6, ambientFill: 0.55 }, // Soft studio daylight, independent of the shell theme.
  window: { direction: [-0.5, 0.7, 0.5], colorLinear: [1, 0.98, 0.94], intensity: 1.25, halfWidth: 0.32, aspect: 0.65 }, // Tall broad window in angular tangent coordinates.
  ceiling: { direction: [0, 1, 0], colorLinear: [0.94, 0.97, 1], intensity: 0.5, halfWidth: 0.55, aspect: 1.4 }, // Wide overhead source.
  sourceEdgeSoftness: 0.12, // Relative feathering of the two rectangular environment sources.
  legacySunDirection: [0.45, 0.8, 0.35], directSunIntensity: 0, // Preserve its API direction; the old point highlight is disabled for this soft environment.
} as const satisfies SceneEnvironment;

export const SCENE_UNIFORM_FLOATS = 12 * 4;
const normalized = (value: Vec3): Vec3 => {
  const length = Math.hypot(...value);
  if (!Number.isFinite(length) || length === 0) throw new Error('A finite nonzero source direction is required');
  return [value[0] / length, value[1] / length, value[2] / length];
};

/** Twelve vec4s, in the exact order of the scene fields appended to the water Frame uniform. No GPU allocation. */
export function packSceneUniforms(scene: SceneEnvironment = DEFAULT_SCENE): Float32Array {
  const { glass, frame, table, floor, sky, window, ceiling } = scene;
  return new Float32Array([
    glass.ior, glass.bevelMetres, frame.widthMetres, sky.ambientFill,
    ...frame.colorLinear, frame.roughness,
    ...table.colorLinear, table.shadowStrength,
    ...floor.colorLinear, floor.groutContrast,
    ...sky.lowLinear, sky.gradientPower,
    ...sky.highLinear, scene.directSunIntensity,
    ...normalized(window.direction), window.halfWidth,
    ...window.colorLinear, window.intensity,
    ...normalized(ceiling.direction), ceiling.halfWidth,
    ...ceiling.colorLinear, ceiling.intensity,
    floor.tileSizeMetres, floor.groutFraction, table.shadowBiasMetres, table.fogPerMetre,
    window.aspect, ceiling.aspect, scene.sourceEdgeSoftness, frame.specular,
  ]);
}
