/** Native controls handle Tab; composite controls own arrows/Home/End only. */
export function navigationIndex(key: string, current: number, count: number): number | null {
  if (!Number.isSafeInteger(count) || count < 1) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1 + count) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count;
  return null;
}
/**
 * The arrows, Home and End move the focus inside a `radiogroup` or a `menu`, which announce them; Enter or Space then
 * chooses, as some choices restart the experience. One listener on the workshop serves every group.
 */
export function moveInGroup(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const item = (event.target as Element | null)?.closest?.<HTMLElement>(
    '[role=radio], [role=menuitem], [role=menuitemradio]',
  );
  const group = item?.closest('[role=radiogroup], [role=menu]');
  if (!item || !group) return;
  const items = [
    ...group.querySelectorAll<HTMLElement>('[role=radio], [role=menuitem], [role=menuitemradio]'),
  ].filter((other) => !(other as HTMLButtonElement).disabled);
  const next = navigationIndex(event.key, items.indexOf(item), items.length);
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  items[next].focus();
}
export function parseNumberDraft(draft: string, locale: 'fr' | 'en'): number | null {
  const text = draft.trim();
  // No partial parse, blank-to-zero, infinity, hex or locale grouping guesses.
  const canonical = locale === 'fr' ? text.replace(',', '.') : text;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(canonical)) return null;
  const number = Number(canonical);
  return Number.isFinite(number) ? number : null;
}
