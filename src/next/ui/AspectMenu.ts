import { h } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { GraphicsSpec, WaterLookId } from '../liquid/api';
import { isDefaultStyle, type FoamKind, type WaterStyle } from '../liquid/waterStyle';
import { deferred } from './deferred';
import { MenuCloseButton } from './menuClose';
import { Icon } from './primitives';
import { say } from './state';

export interface AspectMenuProps {
  readonly style: WaterStyle;
  readonly graphics: Pick<Required<GraphicsSpec>, 'waterLook' | 'splashes' | 'ripples'>;
  /** A round bowl: neither foam nor drops nor ripples are drawn there. */
  readonly tankShape?: 'sphere' | 'cylinder';
  /** The foam of the experience, when none is picked. */
  readonly ownFoam: FoamKind;
  readonly disabled: boolean;
  readonly onLook: (look: WaterLookId) => void;
  readonly onStyle: (patch: Partial<WaterStyle>) => void;
}

const AspectPanel = deferred<AspectMenuProps>(() => import('./AspectPanel').then((module) => module.default));

/** « Aspect »: what the water, its foam and its drops look like. Drawing only: the water moves the same. */
export function AspectMenu(props: AspectMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null),
    [opened, setOpened] = useState(false),
    label = say('Aspect', 'Look');
  return h(
    'details',
    {
      ref: menu,
      class: 'liquid-menu liquid-aspect-menu',
      'data-active': isDefaultStyle(props.style) ? undefined : 'true',
      onToggle: () => {
        if (menu.current?.open) setOpened(true);
      },
    },
    h(
      'summary',
      {
        class: 'liquid-menu-trigger',
        'aria-label': label,
        title: say(
          'Couleur et transparence de l’eau, écume, bulles et gouttes',
          'Colour and clarity of the water, foam, bubbles and drops',
        ),
      },
      h(Icon, { name: 'aspect' }),
      h('span', { class: 'ui-tool-label' }, label),
    ),
    h(
      'div',
      {
        class: 'liquid-menu-options liquid-view-panel liquid-aspect-panel',
        role: 'group',
        'aria-label': label,
      },
      h(AspectPanel, { ...props, active: !props.disabled || opened }),
      h(MenuCloseButton, null),
    ),
  );
}
