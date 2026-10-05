/** Native controls handle Tab; composite controls own arrows/Home/End only. */
export function navigationIndex(key: string, current: number, count: number): number | null {
  if (!Number.isSafeInteger(count) || count < 1) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1 + count) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count;
  return null;
}
export function parseNumberDraft(draft: string, locale: 'fr' | 'en'): number | null {
  const text = draft.trim();
  // No partial parse, blank-to-zero, infinity, hex or locale grouping guesses.
  const canonical = locale === 'fr' ? text.replace(',', '.') : text;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(canonical)) return null;
  const number = Number(canonical); return Number.isFinite(number) ? number : null;
}
export function useNextRoute(search: string, hash: string): boolean {
  return new URLSearchParams(search).get('engine') === 'next' || hash === '#/styleguide';
}
