/** Réduction spatiale du niveau libre : 16² colonnes, un maximum de hauteur
 * par colonne. La médiane pondère les aires, pas le nombre de particules ;
 * quelques jets, flotteurs ou trous ne déplacent donc pas toute la nappe. */
export const WATER_LEVEL_GRID_3D = 16;
export const WATER_LEVEL_CELLS_3D = WATER_LEVEL_GRID_3D ** 2;
export const WATER_LEVEL_SCALE_3D = 256;

export function measuredWaterLevel3D(
  columnHeights: Uint32Array,
  floorY: number,
  ceilingY: number,
  spacing = 16,
): number | null {
  const heights = Array.from(columnHeights)
    .filter(value => value > 0)
    .map(value => (value - 1) / WATER_LEVEL_SCALE_3D)
    .sort((a, b) => a - b);
  // Un guide horizontal n'est défendable que si une majorité de la surface
  // du bassin est occupée. Sinon garder le repli volumique du renderer.
  if (heights.length < WATER_LEVEL_CELLS_3D / 2) return null;
  const middle = Math.floor(heights.length / 2);
  const median = (heights[middle] + heights[Math.floor((heights.length - 1) / 2)]) * 0.5;
  // Les positions sont les centres des particules, la surface est au bord
  // de leur cellule de volume (une demi-distance au repos plus haut).
  return Math.min(ceilingY, Math.max(floorY, floorY + median + spacing * 0.5));
}
