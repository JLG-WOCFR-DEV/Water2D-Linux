import { Fragment, h } from 'preact';
import type { WaterLookId } from '../liquid/api';
import {
  DEFAULT_WATER_STYLE,
  WATER_STYLE_LIMITS,
  isDefaultStyle,
  type WaterStyleAmount,
} from '../liquid/waterStyle';
import type { AspectMenuProps } from './AspectMenu';
import { say } from './state';

const LOOKS: readonly { readonly id: WaterLookId; readonly fr: string; readonly en: string }[] = [
  { id: 'clear', fr: 'Claire', en: 'Clear' },
  { id: 'aquarium', fr: 'Aquarium', en: 'Aquarium' },
  { id: 'pool', fr: 'Piscine', en: 'Pool' },
  { id: 'sea', fr: 'Mer', en: 'Sea' },
];
const COLOURS: readonly { readonly hex: string; readonly fr: string; readonly en: string }[] = [
  { hex: '#2aa7b8', fr: 'Lagon', en: 'Lagoon' },
  { hex: '#1f5fbf', fr: 'Grand large', en: 'Open sea' },
  { hex: '#2f8f5b', fr: 'Émeraude', en: 'Emerald' },
  { hex: '#8a6a3a', fr: 'Rivière en crue', en: 'River in flood' },
  { hex: '#c2477f', fr: 'Grenadine', en: 'Grenadine' },
];
/** The colour the picker opens on while the water keeps its own. */
const FIRST_COLOUR = COLOURS[0].hex;

interface Amount {
  readonly key: WaterStyleAmount;
  readonly fr: string;
  readonly en: string;
}
const WATER: readonly Amount[] = [
  { key: 'clarity', fr: 'Transparence', en: 'Clarity' },
  { key: 'reflections', fr: 'Reflets', en: 'Reflections' },
  { key: 'ripples', fr: 'Rides fines', en: 'Fine ripples' },
];
const FOAM: readonly Amount[] = [
  { key: 'foam', fr: 'Quantité d’écume', en: 'Amount of foam' },
  { key: 'foamOpacity', fr: 'Épaisseur', en: 'Thickness' },
  { key: 'foamSize', fr: 'Taille des flocons', en: 'Size of the flecks' },
  { key: 'foamLife', fr: 'Durée', en: 'Lifetime' },
  { key: 'foamGathering', fr: 'Rassemblement', en: 'Gathering' },
];
const AIR: readonly Amount[] = [
  { key: 'bubbles', fr: 'Quantité de bulles', en: 'Amount of bubbles' },
  { key: 'bubbleRise', fr: 'Vitesse de montée', en: 'Rising speed' },
  { key: 'spray', fr: 'Gouttes projetées', en: 'Drops thrown' },
  { key: 'dropSize', fr: 'Taille des gouttes', en: 'Size of the drops' },
];

/** The sliders show 100 % for the water as the experience has it; a changed value is a button that goes back there. */
export default function AspectPanel({
  style,
  graphics,
  tankShape,
  disabled,
  onLook,
  onStyle,
}: AspectMenuProps) {
  const slider = ({ key, fr, en }: Amount, off = false) => {
    const label = say(fr, en),
      { min, max } = WATER_STYLE_LIMITS[key],
      shown = `${Math.round(style[key] * 100)} %`,
      changed = style[key] !== 1;
    return h(
      'div',
      { key, class: 'liquid-box-slider liquid-sim-slider', 'data-changed': changed },
      h(
        'span',
        null,
        label,
        changed
          ? h(
              'button',
              {
                type: 'button',
                class: 'liquid-aspect-back',
                disabled,
                'aria-label': `${label} : ${say('revenir à 100 %', 'back to 100%')}`,
                title: say('Revenir à 100 %', 'Back to 100%'),
                onClick: () => onStyle({ [key]: 1 }),
              },
              shown,
            )
          : h('strong', null, shown),
      ),
      h('input', {
        type: 'range',
        min: min * 100,
        max: max * 100,
        step: 5,
        value: Math.round(style[key] * 100),
        disabled: disabled || off,
        'aria-label': label,
        'aria-valuetext': shown,
        onInput: (event: Event) =>
          onStyle({ [key]: Number((event.currentTarget as HTMLInputElement).value) / 100 }),
      }),
    );
  };
  const title = (fr: string, en: string) => h('div', { class: 'liquid-view-section-title' }, say(fr, en)),
    noAir = tankShape !== undefined || !graphics.splashes;
  return h(
    Fragment,
    null,
    title('Eau', 'Water'),
    h(
      'div',
      {
        class: 'liquid-perf-pills',
        role: 'radiogroup',
        'aria-label': say('Aspect de l’eau', 'Water look'),
      },
      LOOKS.map((look) =>
        h(
          'button',
          {
            key: look.id,
            type: 'button',
            role: 'radio',
            'aria-checked': style.colour === null && graphics.waterLook === look.id,
            disabled,
            onClick: () => {
              onLook(look.id);
              if (style.colour !== null) onStyle({ colour: null });
            },
          },
          say(look.fr, look.en),
        ),
      ),
    ),
    h(
      'div',
      {
        class: 'liquid-light-swatches liquid-aspect-colours',
        role: 'group',
        'aria-label': say('Couleur de l’eau', 'Colour of the water'),
      },
      COLOURS.map(({ hex, fr, en }) =>
        h('button', {
          key: hex,
          type: 'button',
          class: `liquid-light-swatch${style.colour === hex ? ' is-selected' : ''}`,
          style: `--swatch:${hex}`,
          title: say(fr, en),
          'aria-label': say(fr, en),
          'aria-pressed': style.colour === hex,
          disabled,
          onClick: () => onStyle({ colour: style.colour === hex ? null : hex }),
        }),
      ),
      h('input', {
        type: 'color',
        class: 'liquid-aspect-picker',
        value: style.colour ?? FIRST_COLOUR,
        disabled,
        title: say('Autre couleur', 'Another colour'),
        'aria-label': say('Autre couleur', 'Another colour'),
        onInput: (event: Event) => onStyle({ colour: (event.currentTarget as HTMLInputElement).value }),
      }),
    ),
    WATER.map((amount) =>
      slider(amount, amount.key === 'ripples' && (tankShape === 'sphere' || !graphics.ripples)),
    ),
    title('Écume', 'Foam'),
    noAir &&
      h(
        'p',
        { class: 'ui-help' },
        tankShape
          ? say(
              'Pas d’écume ni de gouttes dessinées dans un bac rond.',
              'No foam or drops are drawn in a round tank.',
            )
          : say(
              '« Mousse & bulles » est coupé dans le panneau de performance.',
              '“Foam & bubbles” is off in the performance panel.',
            ),
      ),
    FOAM.map((amount) => slider(amount, noAir)),
    title('Bulles et gouttes', 'Bubbles and drops'),
    AIR.map((amount) => slider(amount, noAir)),
    !isDefaultStyle(style) &&
      h(
        'button',
        {
          type: 'button',
          class: 'liquid-box-reset',
          disabled,
          onClick: () => onStyle(DEFAULT_WATER_STYLE),
        },
        say('Tout remettre à 100 %', 'Everything back to 100%'),
      ),
  );
}
