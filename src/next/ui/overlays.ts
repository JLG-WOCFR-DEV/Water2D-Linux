import { h, type ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button } from './primitives';
import { say, ui } from './state';

export function Dialog({
  open,
  onClose,
  title,
  children,
  sheet = false,
  className,
  returnFocus,
}: {
  open: boolean;
  onClose(): void;
  title: string;
  children?: ComponentChildren;
  sheet?: boolean;
  /** Extra class on the dialog element, for a surface of its own. */
  className?: string;
  returnFocus?(): HTMLElement | null;
}) {
  const id = useId(),
    element = useRef<HTMLDialogElement>(null),
    previous = useRef<HTMLElement | null>(null),
    closing = useRef(onClose);
  const focusTarget = useRef(returnFocus);
  focusTarget.current = returnFocus;
  closing.current = onClose;
  useLayoutEffect(() => {
    const dialog = element.current!;
    if (open && !dialog.open) {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const popover = active?.closest<HTMLElement>('[popover]');
      // A menu action is hidden before the dialog opens; restore its visible invoker instead.
      previous.current = popover
        ? (Array.from(document.querySelectorAll<HTMLElement>('[popovertarget]')).find(
            (trigger) => trigger.getAttribute('popovertarget') === popover.id,
          ) ?? active)
        : active;
      dialog.showModal();
      dialog
        .querySelector<HTMLElement>('[data-initial-focus], button, input, select, [tabindex="0"]')
        ?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    const dialog = element.current!;
    const close = () => {
      // A queued close event from the previous panel must not close a newly opened modal.
      if (dialog.open) return;
      closing.current();
      const target = focusTarget.current?.() ?? previous.current;
      if (target?.isConnected) target.focus();
    };
    dialog.addEventListener('close', close);
    return () => {
      dialog.removeEventListener('close', close);
      if (dialog.open) dialog.close();
    };
  }, []);
  return h(
    'dialog',
    {
      ref: element,
      class: `ui-dialog${sheet ? ' ui-sheet' : ''}${className ? ` ${className}` : ''}`,
      'aria-labelledby': `${id}-title`,
      onCancel: (event: Event) => {
        event.preventDefault();
        onClose();
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== 'Tab') return;
        const dialog = element.current!;
        const stops = Array.from(
          dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'),
        ).filter(
          (node) =>
            !node.matches(':disabled, [tabindex="-1"], input[type="hidden"]') &&
            node.getClientRects().length > 0,
        );
        if (!stops.length) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const current = document.activeElement,
          first = stops[0],
          last = stops[stops.length - 1];
        if (
          event.shiftKey
            ? current === first || !dialog.contains(current)
            : current === last || !dialog.contains(current)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      },
    },
    sheet && h('div', { class: 'ui-sheet-handle', 'aria-hidden': true }),
    h(
      'header',
      { class: 'ui-panel-heading' },
      h('h2', { id: `${id}-title` }, title),
      h(Button, { icon: 'close', label: say('Fermer', 'Close'), variant: 'quiet', onClick: onClose }),
    ),
    h('div', { class: 'ui-panel-content' }, children),
  );
}
/** Native auto popover: Escape/light dismissal, focusable actions with standard Tab navigation. */
export function Popover({ label, children }: { label: string; children?: ComponentChildren }) {
  const id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null),
    [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const element = panel.current!;
    const position = () => {
      if (!element.matches(':popover-open')) return;
      const box = trigger.current!.getBoundingClientRect();
      element.style.left = `${Math.max(8, Math.min(box.left, innerWidth - element.offsetWidth - 8))}px`;
      element.style.top = `${Math.max(8, Math.min(box.bottom + 8, innerHeight - element.offsetHeight - 8))}px`;
    };
    const toggle = () => {
      setExpanded(element.matches(':popover-open'));
      position();
    };
    element.addEventListener('toggle', toggle);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      element.removeEventListener('toggle', toggle);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, []);
  return h(
    'div',
    { class: 'ui-popover-anchor' },
    h(
      'button',
      {
        type: 'button',
        ref: trigger,
        class: 'ui-button ui-secondary',
        popoverTarget: id,
        'aria-expanded': expanded,
        'aria-controls': id,
      },
      label,
    ),
    h(
      'div',
      {
        id,
        ref: panel,
        popover: 'auto',
        class: 'ui-popover',
        onClick: (event: MouseEvent) => {
          if ((event.target as Element).closest('[data-close-popover]')) panel.current!.hidePopover();
        },
      },
      children,
    ),
  );
}
export function Inspector({
  title,
  children,
  onClose,
}: {
  title: string;
  children?: ComponentChildren;
  onClose(): void;
}) {
  return h(
    'aside',
    { class: 'ui-inspector', 'aria-label': title },
    h(
      'header',
      { class: 'ui-panel-heading' },
      h('h2', null, title),
      h(Button, {
        icon: 'close',
        variant: 'quiet',
        label: say('Fermer l’inspecteur', 'Close inspector'),
        onClick: onClose,
      }),
    ),
    h('div', { class: 'ui-panel-content' }, children),
  );
}
/** How long a message stays: time to read it (4 s for a short one, 50 ms more per character past 40, 9 s at most). */
export function toastDuration(text: string): number {
  return Math.min(9000, 4000 + Math.max(0, text.length - 40) * 50);
}

/** A message that offers an action stays longer: it is read, then decided on. */
const ACTION_MS = 5000;
/** One message at a time; it leaves by itself, and waits while the pointer or the focus is on it. */
export function Toast() {
  const message = ui.message.value,
    [held, setHeld] = useState(false);
  useEffect(() => {
    if (!message || held) return;
    const timer = window.setTimeout(
      () => {
        if (ui.message.value?.id === message.id) ui.message.value = null;
      },
      toastDuration(message.text) + (message.action ? ACTION_MS : 0),
    );
    return () => window.clearTimeout(timer);
  }, [message?.id, held]);
  useEffect(() => {
    if (!message) setHeld(false);
  }, [message === null]);
  return h(
    'div',
    {
      class: `ui-toast${message ? ' ui-toast-visible' : ''}`,
      onPointerEnter: () => setHeld(true),
      onPointerLeave: () => setHeld(false),
      onFocusIn: () => setHeld(true),
      onFocusOut: () => setHeld(false),
    },
    h(
      'div',
      { role: 'status', 'aria-live': 'polite', 'aria-atomic': true },
      message && h('span', { key: message.id }, message.text),
    ),
    message?.action &&
      h(
        Button,
        {
          variant: 'quiet',
          onClick: () => {
            const { run } = message.action!;
            ui.message.value = null;
            run();
          },
        },
        message.action.label,
      ),
    message &&
      h(Button, {
        icon: 'close',
        variant: 'quiet',
        label: say('Masquer le message', 'Dismiss message'),
        onClick: () => {
          ui.message.value = null;
        },
      }),
  );
}
