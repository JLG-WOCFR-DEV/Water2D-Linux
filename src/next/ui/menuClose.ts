import { h } from 'preact';
import { Icon } from './primitives';
import { say } from './state';

/**
 * Settings menus of the workshop (light, forces, view, fluids, gravity, presets) stay open while one plays with the
 * water, so every change can be tried on the fly; only this button (or Escape, or the menu's own button) closes them.
 */
export function MenuCloseButton({ onClose }: { readonly onClose?: () => void }) {
  return h(
    'button',
    {
      type: 'button',
      class: 'liquid-menu-close',
      onClick: (event: MouseEvent) => {
        const details = (event.currentTarget as HTMLElement).closest('details');
        if (onClose) onClose();
        else details?.removeAttribute('open');
        details?.querySelector<HTMLElement>('summary')?.focus();
      },
    },
    h(Icon, { name: 'close' }),
    h('span', null, say('Fermer', 'Close')),
  );
}

/** One settings menu at a time: opening one closes the others, since they share the toolbar's space. */
export function closeOtherMenus(event: Event): void {
  const opened = event.target;
  if (!(opened instanceof HTMLDetailsElement) || !opened.open || !opened.classList.contains('liquid-menu'))
    return;
  document.querySelectorAll<HTMLDetailsElement>('details.liquid-menu[open]').forEach((menu) => {
    if (menu !== opened) menu.removeAttribute('open');
  });
}
