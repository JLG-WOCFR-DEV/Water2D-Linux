import { h, type ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { Icon, type IconId } from './primitives';
import { navigationIndex } from './navigation';
import { say } from './state';

export const toolItems = [
  { id: 'stir', icon: 'waves', fr: 'Agiter', en: 'Stir' },
  { id: 'pour', icon: 'pour', fr: 'Verser', en: 'Pour' },
  { id: 'add', icon: 'plus', fr: 'Ajouter', en: 'Add' },
  { id: 'grab', icon: 'hand', fr: 'Saisir', en: 'Grab' },
  { id: 'select', icon: 'select', fr: 'Sélectionner', en: 'Select' },
  { id: 'material', icon: 'material', fr: 'Matière', en: 'Material' },
] as const;
export type ToolId = (typeof toolItems)[number]['id'];
export function Toolbar({
  value,
  onChange,
  onActivate,
}: {
  value: ToolId;
  onChange(value: ToolId): void;
  onActivate?(value: ToolId): void;
}) {
  return h(
    'div',
    {
      class: 'ui-toolbar',
      role: 'toolbar',
      'aria-label': say('Outils de l’atelier', 'Workshop tools'),
      onKeyDown: (event: KeyboardEvent) => {
        const buttons = Array.from(
          (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
        );
        const index = buttons.indexOf(event.target as HTMLButtonElement),
          next = navigationIndex(event.key, index, buttons.length);
        if (next === null || index < 0) return;
        event.preventDefault();
        onChange(toolItems[next].id);
        buttons[next].focus();
      },
    },
    toolItems.map((item) =>
      h(
        'button',
        {
          type: 'button',
          key: item.id,
          'aria-label': say(item.fr, item.en),
          title: say(item.fr, item.en),
          'aria-pressed': value === item.id,
          tabIndex: value === item.id ? 0 : -1,
          onClick: () => {
            onChange(item.id);
            onActivate?.(item.id);
          },
        },
        h(Icon, { name: item.icon as IconId }),
        h('span', { class: 'ui-tool-label' }, say(item.fr, item.en)),
      ),
    ),
  );
}
export function Tabs({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly { id: string; label: string; content: ComponentChildren }[];
  value: string;
  onChange(value: string): void;
}) {
  const id = useId();
  return h(
    'div',
    { class: 'ui-tabs' },
    h(
      'div',
      {
        role: 'tablist',
        'aria-label': label,
        onKeyDown: (event: KeyboardEvent) => {
          const buttons = Array.from(
            (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]'),
          );
          const index = buttons.indexOf(event.target as HTMLButtonElement),
            next = navigationIndex(event.key, index, buttons.length);
          if (next === null || index < 0) return;
          event.preventDefault();
          onChange(items[next].id);
          buttons[next].focus();
        },
      },
      items.map((item) =>
        h(
          'button',
          {
            key: item.id,
            id: `${id}-${item.id}`,
            role: 'tab',
            type: 'button',
            'aria-controls': `${id}-${item.id}-panel`,
            'aria-selected': item.id === value,
            tabIndex: item.id === value ? 0 : -1,
            onClick: () => onChange(item.id),
          },
          item.label,
        ),
      ),
    ),
    items.map((item) =>
      h(
        'div',
        {
          key: item.id,
          id: `${id}-${item.id}-panel`,
          role: 'tabpanel',
          'aria-labelledby': `${id}-${item.id}`,
          tabIndex: 0,
          hidden: item.id !== value,
        },
        item.content,
      ),
    ),
  );
}
