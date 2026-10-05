import { effect, signal } from '@preact/signals';
import { createParamStore } from '../params/store';
import { params } from '../params';
import type { Locale } from '../params/types';

export const ui = {
  params: createParamStore(params), theme: signal<'auto' | 'light' | 'dark'>('auto'),
  message: signal<{ id: number; text: string } | null>(null),
};
let messageId = 0;
export const say = (fr: string, en: string) => ui.params.locale.value === 'fr' ? fr : en;
export const notify = (text: string) => { ui.message.value = { id: ++messageId, text }; };
export function initializeUi(): () => void {
  const query = new URLSearchParams(location.search), theme = query.get('theme');
  if (theme === 'light' || theme === 'dark') ui.theme.value = theme;
  ui.params.locale.value = query.get('lang') === 'en' ? 'en' : 'fr';
  return effect(() => {
    document.documentElement.dataset.theme = ui.theme.value;
    document.documentElement.lang = ui.params.locale.value;
  });
}
export const changeLocale = (locale: string) => { if (locale === 'fr' || locale === 'en') ui.params.locale.value = locale as Locale; };
