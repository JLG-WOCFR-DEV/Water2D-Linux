import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './primitives';
import { say } from './state';

/** The way back stays on screen this long after the last move (ms), as a video player's controls do. */
const AWAKE_MS = 2500;

/**
 * Lot 3: the water alone on the screen. While it is there, the root element carries `data-bare-view` and the styles hide
 * every panel; they keep their place, so the view does not move. A small button brings them back: it fades when nothing
 * moves, so a picture or a film shows only the water.
 */
export function BareView({
  focusButton,
  contemplative = false,
  onShow,
}: {
  /** Hidden from a menu: the focus was on what has just gone, it moves to the way back. */
  readonly focusButton: boolean;
  /** True when entered via contemplative mode (slow camera drift + hidden UI). */
  readonly contemplative?: boolean;
  onShow(): void;
}) {
  const [awake, setAwake] = useState(true);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.bareView = '';
    if (focusButton) button.current?.focus({ preventScroll: true });
    let timer = 0;
    const wake = () => {
      setAwake(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), AWAKE_MS);
    };
    wake();
    addEventListener('pointermove', wake);
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
    return () => {
      delete root.dataset.bareView;
      clearTimeout(timer);
      removeEventListener('pointermove', wake);
      removeEventListener('pointerdown', wake);
      removeEventListener('keydown', wake);
    };
  }, []);
  return h(
    'button',
    {
      ref: button,
      type: 'button',
      class: 'liquid-bare-exit',
      'data-awake': awake,
      'aria-keyshortcuts': 'H',
      title: contemplative
        ? say('Quitter le mode contemplatif (H ou Échap)', 'Leave contemplative mode (H or Esc)')
        : say('Afficher l’interface (H)', 'Show the interface (H)'),
      onClick: onShow,
    },
    h(Icon, { name: 'dive' }),
    h(
      'span',
      null,
      contemplative
        ? say('Quitter le mode contemplatif', 'Leave contemplative mode')
        : say('Afficher l’interface', 'Show the interface'),
    ),
  );
}
