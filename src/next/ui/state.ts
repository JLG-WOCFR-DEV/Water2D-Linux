import { effect, signal } from '@preact/signals';
import { createParamStore } from '../params/store';
import { params } from '../params';
import type { Locale } from '../params/types';

export type PlayMode = 'free' | 'challenge';
export const ui = {
  params: createParamStore(params),
  theme: signal<'auto' | 'light' | 'dark'>('auto'),
  message: signal<{ id: number; text: string } | null>(null),
  /** The workshop's two modes, kept apart by the banner's tabs: free play (no objective, no score, no praise) or
   * the experience's challenge (its card, its measure, its stars). */
  mode: signal<PlayMode>('free'),
};
let messageId = 0;
export const say = (fr: string, en: string) => (ui.params.locale.value === 'fr' ? fr : en);
export const notify = (text: string) => {
  ui.message.value = { id: ++messageId, text };
};
const THEME_STORAGE_KEY = 'water2d.theme';
const readStoredTheme = (): 'auto' | 'light' | 'dark' | null => {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === 'light' || v === 'dark' || v === 'auto' ? v : null;
  } catch {
    return null;
  }
};
/** U6: the theme is the user's (drawer control), remembered locally when the browser allows; `?theme=` wins for a visit. */
export function chooseTheme(theme: 'auto' | 'light' | 'dark'): void {
  ui.theme.value = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* private mode: the choice lasts the visit */
  }
}
const MODE_STORAGE_KEY = 'water2d.mode';
const readStoredMode = (): PlayMode => {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === 'challenge' ? 'challenge' : 'free';
  } catch {
    return 'free';
  }
};
/** The mode is the visitor's (banner tabs), remembered locally; free play on a first visit; `?mode=defi|libre` wins for a visit. */
export function chooseMode(mode: PlayMode): void {
  ui.mode.value = mode;
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    /* private mode: the choice lasts the visit */
  }
}
export function initializeUi(): () => void {
  const query = new URLSearchParams(location.search),
    theme = query.get('theme'),
    stored = readStoredTheme(),
    mode = query.get('mode');
  ui.mode.value = mode === 'defi' ? 'challenge' : mode === 'libre' ? 'free' : readStoredMode();
  if (stored) ui.theme.value = stored;
  if (theme === 'light' || theme === 'dark') ui.theme.value = theme;
  ui.params.locale.value = query.get('lang') === 'en' ? 'en' : 'fr';
  return effect(() => {
    document.documentElement.dataset.theme = ui.theme.value;
    document.documentElement.lang = ui.params.locale.value;
  });
}
export const changeLocale = (locale: string) => {
  if (locale === 'fr' || locale === 'en') ui.params.locale.value = locale as Locale;
};
