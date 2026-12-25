import { effect, signal } from '@preact/signals';
import { createParamStore } from '../params/store';
import { params } from '../params';
import type { Locale } from '../params/types';

/** What a message offers to do about what it says. */
export interface MessageAction {
  readonly label: string;
  run(): void;
}
export const ui = {
  params: createParamStore(params),
  theme: signal<'auto' | 'light' | 'dark'>('auto'),
  message: signal<{ id: number; text: string; action?: MessageAction } | null>(null),
};
let messageId = 0;
export const say = (fr: string, en: string) => (ui.params.locale.value === 'fr' ? fr : en);
export const notify = (text: string, action?: MessageAction) => {
  ui.message.value = { id: ++messageId, text, ...(action ? { action } : {}) };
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
export function initializeUi(): () => void {
  const query = new URLSearchParams(location.search),
    theme = query.get('theme'),
    stored = readStoredTheme();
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
