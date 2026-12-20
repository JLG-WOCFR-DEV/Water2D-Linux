import { AQUARIUM_TABLE_IDS } from '../../content/scenes/aquariumTableScene';
import type { SpillMode } from './types';

/**
 * The scenes (by id) whose overflow may reach their surfaces, development builds only. All still off: lot 2 turns the
 * wide pilot to `observe`. Any other scene is off for good, with no buffer allocated and no kernel changed.
 */
export const SPILL_MODES: Readonly<Record<string, SpillMode>> = import.meta.env.DEV
  ? { [AQUARIUM_TABLE_IDS.large]: 'off' }
  : {};
export const spillModeOf = (sceneId: string): SpillMode =>
  Object.hasOwn(SPILL_MODES, sceneId) ? SPILL_MODES[sceneId] : 'off';
