import { expect, it } from 'vitest';
import { profileCrest } from '../src/next/dev/solitaryCheck';

it('locates a translated analytic solitary crest without a celerity reference, with sub-cell accuracy', () => {
  // Independent smooth elevation eta=H sech²(k(x-xc)); probe must work between grid columns.
  for (const x of [0.323, 0.507, 0.671])
    for (const height of [0.005, 0.012]) {
      const profile = Array.from({ length: 201 }, (_, i) => ({
        xMetres: i * 0.005,
        heightMetres: 0.035 + height / Math.cosh(12 * (i * 0.005 - x)) ** 2,
      }));
      const crest = profileCrest(profile);
      expect(Math.abs(crest.xMetres - x)).toBeLessThan(0.0001);
      expect(Math.abs((crest.heightMetres - 0.035) / height - 1)).toBeLessThan(0.005);
      expect(crest.boundaryPeak).toBe(false);
    }
});
