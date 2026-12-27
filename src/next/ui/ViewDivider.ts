import { h } from 'preact';
import { useRef } from 'preact/hooks';
import { Icon } from './primitives';
import { say } from './state';

/** The divider never leaves the picture: a hand's width stays on each side. */
const EDGE = 0.04;
export const splitAt = (x: number, width: number): number =>
  Math.min(1 - EDGE, Math.max(EDGE, width > 0 ? x / width : 0.5));

/** The plain water on the left of it, the chosen view on the right, at the same instant. Arrow keys: 2 %, shift: 10 %. */
export function ViewDivider({
  split,
  onChange,
}: {
  readonly split: number;
  readonly onChange: (split: number) => void;
}) {
  const held = useRef(false);
  const move = (event: PointerEvent) => {
    const box = (event.currentTarget as Element).closest('main')?.querySelector('canvas')?.getBoundingClientRect();
    if (held.current && box) onChange(splitAt(event.clientX - box.left, box.width));
  };
  return h(
    'button',
    {
      type: 'button',
      class: 'liquid-view-divider',
      role: 'slider',
      style: `left:${split * 100}%`,
      'aria-label': say('Eau à gauche, vue à droite', 'Water on the left, view on the right'),
      'aria-orientation': 'horizontal',
      'aria-valuemin': EDGE * 100,
      'aria-valuemax': (1 - EDGE) * 100,
      'aria-valuenow': Math.round(split * 100),
      'aria-valuetext': `${Math.round(split * 100)} %`,
      onPointerDown: (event: PointerEvent) => {
        event.stopPropagation();
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        held.current = true;
      },
      onPointerMove: move,
      onPointerUp: () => (held.current = false),
      onPointerCancel: () => (held.current = false),
      onKeyDown: (event: KeyboardEvent) => {
        const step = event.shiftKey ? 0.1 : 0.02,
          to = {
            ArrowLeft: split - step,
            ArrowRight: split + step,
            Home: 0,
            End: 1,
          }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        onChange(splitAt(to, 1));
      },
    },
    h('span', { 'aria-hidden': true }, h(Icon, { name: 'divider' })),
  );
}
