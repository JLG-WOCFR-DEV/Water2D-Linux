import { expect, it } from 'vitest';
import { navigationIndex, parseNumberDraft, useNextRoute } from '../src/next/ui/navigation';

it('keeps the historical route by default and recognizes only the next opt-in/styleguide', () => {
  expect(useNextRoute('', '')).toBe(false); expect(useNextRoute('?engine=pbf', '')).toBe(false);
  expect(useNextRoute('?engine=next', '')).toBe(true); expect(useNextRoute('', '#/styleguide')).toBe(true);
  expect(useNextRoute('', '#/other')).toBe(false);
});
it('wraps composite navigation and leaves Tab/typing to native controls', () => {
  expect(navigationIndex('ArrowRight', 5, 6)).toBe(0); expect(navigationIndex('ArrowLeft', 0, 6)).toBe(5);
  expect(navigationIndex('Home', 4, 6)).toBe(0); expect(navigationIndex('End', 0, 6)).toBe(5);
  for (const key of ['Tab', 'Enter', ' ', 'x']) expect(navigationIndex(key, 0, 6)).toBe(null);
  expect(navigationIndex('Home', 0, 0)).toBe(null);
});
it('accepts a French decimal comma without silently truncating or converting an empty request to zero', () => {
  expect(parseNumberDraft(' 1,33 ', 'fr')).toBe(1.33); expect(parseNumberDraft('1.33', 'fr')).toBe(1.33);
  expect(parseNumberDraft('2e-3', 'en')).toBe(0.002);
  for (const value of ['', ' ', 'NaN', 'Infinity', '1e999', '0xff', '1.3abc', '1,2,3']) expect(parseNumberDraft(value, 'fr')).toBe(null);
  expect(parseNumberDraft('1,33', 'en')).toBe(null);
});
