import { AQUARIUM_TABLE_IDS } from '../../content/scenes/aquariumTableScene';
import type { SpillMode } from './types';

/**
 * The scenes (by id) whose overflow reaches their surfaces: particles landing on the tray or going past its rim are
 * retired, conservatively, into integer surface units, and drawn as a puddle. Any other scene is off for good, with no
 * buffer allocated and no kernel changed.
 */
export const SPILL_MODES: Readonly<Record<string, SpillMode>> = { [AQUARIUM_TABLE_IDS.large]: 'transfer' };
/**
 * For the benches: `?spill=off` turns a scene off, `?spill=observe` watches its impacts and moves no water, so that the
 * solver's bits compare with and without the observer.
 */
export const spillModeOf = (sceneId: string, search = globalThis.location?.search ?? ''): SpillMode => {
  if (!Object.hasOwn(SPILL_MODES, sceneId)) return 'off';
  const param = new URLSearchParams(search).get('spill');
  if (param === 'off') return 'off';
  if (param === 'observe') return 'observe';
  return SPILL_MODES[sceneId];
};
