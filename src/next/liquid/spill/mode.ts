import { AQUARIUM_TABLE_IDS } from '../../content/scenes/aquariumTableScene';
import type { SpillMode } from './types';

/**
 * The scenes (by id) whose overflow may reach their surfaces, development builds only: the wide pilot observes its
 * impacts, and moves no water. Any other scene is off for good, with no buffer allocated and no kernel changed.
 */
export const SPILL_MODES: Readonly<Record<string, SpillMode>> = import.meta.env.DEV
  ? { [AQUARIUM_TABLE_IDS.large]: 'observe' }
  : {};
/** `?spill=off` turns a scene off, so that the bench can compare the solver's bits with and without the observer. */
export const spillModeOf = (sceneId: string, search = globalThis.location?.search ?? ''): SpillMode =>
  Object.hasOwn(SPILL_MODES, sceneId) && new URLSearchParams(search).get('spill') !== 'off'
    ? SPILL_MODES[sceneId]
    : 'off';
