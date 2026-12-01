import { h } from 'preact';
import { Select } from './primitives';
import { changeLocale, say, ui } from './state';

export function Preferences() {
  return h(
    'div',
    { class: 'ui-preferences' },
    h(Select, {
      label: say('Thème de l’interface', 'Interface theme'),
      value: ui.theme.value,
      options: [
        { value: 'auto', label: say('Système', 'System') },
        { value: 'light', label: say('Clair', 'Light') },
        { value: 'dark', label: say('Sombre', 'Dark') },
      ],
      onChange: (value: string) => {
        if (value === 'auto' || value === 'light' || value === 'dark') ui.theme.value = value;
      },
    }),
    h(Select, {
      label: say('Langue', 'Language'),
      value: ui.params.locale.value,
      options: [
        { value: 'fr', label: 'Français' },
        { value: 'en', label: 'English' },
      ],
      onChange: changeLocale,
    }),
  );
}
