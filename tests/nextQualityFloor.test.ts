import { describe, expect, it } from 'vitest';
import { raiseToMinimum } from '../src/next/liquid/tier';
import { FULL_QUALITY_EXPERIENCES, minimumTierFor } from '../src/next/play/quality';
import { experienceById, loadExperiences } from '../src/next/play/model';

describe('P15 normal quality kept where the light tier is not qualified', () => {
  it('raises a light preference to the experience minimum, unless the URL or the hardware decides', () => {
    expect(raiseToMinimum('low', 'default', null, 'default')).toBe('default'); // « Légère » chosen, experience held
    expect(raiseToMinimum('low', 'default', 'low', 'default')).toBe('low'); // explicit ?tier=low wins
    expect(raiseToMinimum('low', 'default', null, 'low')).toBe('low'); // the hardware cannot hold 65 k
    expect(raiseToMinimum('low', null, null, 'default')).toBe('low'); // no minimum: the preference stands
    expect(raiseToMinimum('high', 'default', null, 'default')).toBe('high'); // never lowered
    expect(raiseToMinimum('default', 'default', 'garbage', 'default')).toBe('default');
  });
  it("lists only real experiences, the nine outside tolerances at 32 k, the fountain, the round bowl, the desk aquarium, the pebble's aquarium, the duck under the jet, the communicating vessels, the Torricelli jets, the sluice gate, the watermill, the lock, the siphon, the cove, the blowhole and the wave flume", () => {
    // The catalogue's experiences, and the two E1b trials (dev builds only, out of the catalogue).
    const ids = new Set(loadExperiences().map((item) => item.id));
    for (const id of FULL_QUALITY_EXPERIENCES)
      expect(ids.has(id) || experienceById(id) !== undefined).toBe(true);
    expect([...FULL_QUALITY_EXPERIENCES].filter((id) => ids.has(id))).toHaveLength(23);
    expect(FULL_QUALITY_EXPERIENCES.size).toBe(25); // two aquarium pilots out of the catalogue
    expect(minimumTierFor('vague-solitaire')).toBeNull(); // held for its challenge only
    expect(minimumTierFor('doigts-rayleigh')).toBe('default');
    expect(minimumTierFor('calme')).toBeNull();
    expect(minimumTierFor('satellite')).toBeNull();
  });
});
