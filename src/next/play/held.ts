import { AQUARIUM_TABLE_IDS, AQUARIUM_TABLE_PEBBLE } from '../content/scenes/aquariumTableScene';

/**
 * E1b point 4: scene bodies (by scene id) that start held where they stand, a hand above the water. They fall only on a
 * recorded command: carried and let go, or « Lâcher le galet » (button, key L); never by themselves at load.
 */
export const HELD_AT_START: Readonly<Record<string, readonly string[]>> = import.meta.env.DEV
  ? Object.fromEntries(Object.values(AQUARIUM_TABLE_IDS).map((id) => [id, [AQUARIUM_TABLE_PEBBLE.id]]))
  : {};
