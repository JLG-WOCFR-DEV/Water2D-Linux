/** Échelle monde du carrelage PBR 3D et occupant au froid. */

/** Dalles dans le scan 1K Tiles036. */
export const SCENE_TILE_COUNT_3D = 10;
/** Une dalle céramique, en unités monde. */
export const SCENE_TILE_WORLD_3D = 16;
/** Période du scan 1K (10 dalles). */
export const SCENE_TILE_MAP_WORLD_3D = SCENE_TILE_WORLD_3D * SCENE_TILE_COUNT_3D;

/** Rayon du canard posé par `Sim3D.dropBody(1)`. */
export const DEFAULT_DUCK_RADIUS_3D = 30;

export function sceneTileMapUv3D(x: number, z: number): [number, number] {
  const period = SCENE_TILE_MAP_WORLD_3D;
  return [x / period, z / period];
}

/** Nombre de dalles céramiques le long d’une longueur monde. */
export function ceramicTilesAlong3D(worldSpan: number): number {
  return worldSpan / SCENE_TILE_WORLD_3D;
}

/** Dalles couvertes par le diamètre d’un corps (canard par défaut). */
export function tilesCoveredByRadius3D(radius = DEFAULT_DUCK_RADIUS_3D): number {
  return (2 * radius) / SCENE_TILE_WORLD_3D;
}

export function defaultDuckPose3D(
  boxMin: readonly [number, number, number],
  boxMax: readonly [number, number, number],
): { x: number; y: number; z: number } {
  return {
    x: 0,
    y: boxMin[1] + (boxMax[1] - boxMin[1]) * 0.58,
    z: 0,
  };
}

/** Canard au froid : pas d’URL scène, pas de JSON persisté. */
export function shouldSeedDefaultDuck3D(input: {
  explicitScene: boolean;
  savedScene: unknown | null;
}): boolean {
  return !input.explicitScene && input.savedScene == null;
}
