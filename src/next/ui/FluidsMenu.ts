import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import liquidsCatalog from '../content/liquids.json';
import type { DyePigment, PhysicsVizMode } from '../liquid/api';
import type { PourMaterial } from './LiquidWorkshop';
import { Icon } from './primitives';
import { ui } from './state';
import { MenuCloseButton } from './menuClose';

const say = (fr: string, en: string) => (ui.params.locale.value === 'en' ? en : fr);

const CATALOG_DENSITY_KG_M3: ReadonlyMap<string, number> = new Map(
  (
    liquidsCatalog.liquids as readonly {
      readonly id: string;
      readonly densityKgPerM3: { readonly value: number };
    }[]
  ).map((entry) => [entry.id, entry.densityKgPerM3.value]),
);

function formatDensityGcm3(id: PourMaterial, decimals: number, locale: 'fr' | 'en'): string {
  const kgM3 = CATALOG_DENSITY_KG_M3.get(id) ?? 1000;
  const formatted = (kgM3 / 1000).toFixed(decimals);
  return locale === 'fr' ? formatted.replace('.', ',') : formatted;
}

export const FLUID_CARDS: readonly {
  readonly id: PourMaterial;
  readonly fr: string;
  readonly en: string;
  readonly hintFr: string;
  readonly hintEn: string;
  readonly swatch: string;
}[] = [
  {
    id: 'eau',
    fr: 'Eau',
    en: 'Water',
    hintFr: `${formatDensityGcm3('eau', 2, 'fr')} g/cm³`,
    hintEn: `${formatDensityGcm3('eau', 2, 'en')} g/cm³`,
    swatch: '#38bdf8',
  },
  {
    id: 'eau-salee',
    fr: 'Eau salée',
    en: 'Salt water',
    hintFr: `${formatDensityGcm3('eau-salee', 3, 'fr')} · coule`,
    hintEn: `${formatDensityGcm3('eau-salee', 3, 'en')} · sinks`,
    swatch: '#6366f1',
  },
  {
    id: 'huile-tournesol',
    fr: 'Huile',
    en: 'Oil',
    hintFr: `${formatDensityGcm3('huile-tournesol', 2, 'fr')} · flotte`,
    hintEn: `${formatDensityGcm3('huile-tournesol', 2, 'en')} · floats`,
    swatch: '#facc15',
  },
  {
    id: 'miel',
    fr: 'Miel',
    en: 'Honey',
    hintFr: `${formatDensityGcm3('miel', 2, 'fr')} · visqueux`,
    hintEn: `${formatDensityGcm3('miel', 2, 'en')} · viscous`,
    swatch: '#f97316',
  },
];

const TAP_POSITIONS: readonly { readonly id: number; readonly fr: string; readonly en: string }[] = [
  { id: 0.22, fr: 'Gauche', en: 'Left' },
  { id: 0.5, fr: 'Centre', en: 'Center' },
  { id: 0.78, fr: 'Droite', en: 'Right' },
];

const DYE_OPTIONS: readonly {
  readonly id: DyePigment;
  readonly fr: string;
  readonly en: string;
  readonly color: string;
}[] = [
  { id: 'cyan', fr: 'Cyan', en: 'Cyan', color: '#06b6d4' },
  { id: 'magenta', fr: 'Magenta', en: 'Magenta', color: '#ec4899' },
  { id: 'yellow', fr: 'Jaune', en: 'Yellow', color: '#eab308' },
];

export interface FluidsMenuProps {
  readonly material: PourMaterial;
  readonly rateLps: number;
  readonly doseMl: number;
  readonly tapFraction: number;
  readonly pouring: boolean;
  readonly empty: boolean;
  readonly remainingMl: number | null;
  readonly canPour: boolean;
  readonly canDye: boolean;
  readonly pigment: DyePigment;
  readonly viz: PhysicsVizMode;
  readonly disabled: boolean;
  readonly onMaterialChange: (m: PourMaterial) => void;
  readonly onRateChange: (rateLps: number) => void;
  readonly onDoseChange: (doseMl: number) => void;
  readonly onTapFractionChange: (fraction: number) => void;
  readonly onPourDose: () => void;
  readonly onTogglePour: () => void;
  readonly onPigmentChange: (p: DyePigment) => void;
  readonly onDropInk: (p: DyePigment) => void;
  readonly onTogglePhaseViz: () => void;
}

export function FluidsMenu({
  material,
  rateLps,
  doseMl,
  tapFraction,
  pouring,
  empty,
  remainingMl,
  canPour,
  canDye,
  pigment,
  viz,
  disabled,
  onMaterialChange,
  onRateChange,
  onDoseChange,
  onTapFractionChange,
  onPourDose,
  onTogglePour,
  onPigmentChange,
  onDropInk,
  onTogglePhaseViz,
}: FluidsMenuProps) {
  const details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && details.current) {
        details.current.open = false;
        setOpen(false);
        details.current.querySelector<HTMLElement>('summary')?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const active = pouring || viz === 'phases';
  const rateMlps = Math.round(rateLps * 1000);

  return h(
    'details',
    {
      ref: details,
      class: 'liquid-menu liquid-fluids-menu',
      'data-active': active ? 'true' : undefined,
      onToggle: (event: Event) => setOpen((event.currentTarget as HTMLDetailsElement).open),
    },
    h(
      'summary',
      {
        class: 'liquid-menu-trigger',
        title: say(
          'Verser d’autres fluides, régler le débit, la quantité et visualiser les phases',
          'Pour extra fluids, tune flow rate, quantity, and visualize phases',
        ),
        'aria-disabled': disabled || undefined,
      },
      h(Icon, { name: 'pour' }),
      h('span', { class: 'ui-tool-label' }, say('Fluides', 'Fluids')),
    ),
    h(
      'div',
      {
        class: 'liquid-menu-options liquid-fluids-panel',
        role: 'group',
        'aria-label': say('Fluides supplémentaires', 'Extra fluids'),
      },
      canPour &&
        h(
          'div',
          { class: 'liquid-fluids-section' },
          h(
            'div',
            { class: 'liquid-fluids-header' },
            h('span', { class: 'liquid-view-section-title' }, say('Fluide à verser', 'Fluid to pour')),
            remainingMl !== null &&
              h(
                'span',
                { class: 'liquid-fluids-reserve' },
                empty
                  ? say('Réservoir vide', 'Reservoir empty')
                  : `${say('Reste', 'Left')} ~${Math.round(remainingMl)} mL`,
              ),
          ),
          h(
            'div',
            {
              class: 'liquid-fluids-grid',
              role: 'radiogroup',
              'aria-label': say('Choix du fluide', 'Choose fluid'),
            },
            FLUID_CARDS.map((card) =>
              h(
                'button',
                {
                  key: card.id,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': material === card.id,
                  disabled,
                  onClick: () => onMaterialChange(card.id),
                },
                h('span', {
                  class: 'liquid-fluid-dot',
                  style: `background:${card.swatch}`,
                  'aria-hidden': true,
                }),
                h(
                  'span',
                  { class: 'liquid-fluid-text' },
                  h('strong', null, say(card.fr, card.en)),
                  h('small', null, say(card.hintFr, card.hintEn)),
                ),
              ),
            ),
          ),
          h(
            'label',
            { class: 'liquid-fluid-slider' },
            h('span', null, `${say('Débit', 'Flow rate')} · ${rateMlps} mL/s`),
            h('input', {
              type: 'range',
              min: 0.05,
              max: 0.4,
              step: 0.025,
              value: rateLps,
              disabled,
              onInput: (e: Event) => onRateChange(Number((e.currentTarget as HTMLInputElement).value)),
            }),
          ),
          h(
            'label',
            { class: 'liquid-fluid-slider' },
            h('span', null, `${say('Quantité (dose)', 'Quantity (dose)')} · ${doseMl} mL`),
            h('input', {
              type: 'range',
              min: 50,
              max: 600,
              step: 25,
              value: doseMl,
              disabled,
              onInput: (e: Event) => onDoseChange(Number((e.currentTarget as HTMLInputElement).value)),
            }),
          ),
          h(
            'div',
            {
              class: 'liquid-perf-pills',
              role: 'radiogroup',
              'aria-label': say('Position du robinet', 'Tap position'),
            },
            TAP_POSITIONS.map((pos) =>
              h(
                'button',
                {
                  key: String(pos.id),
                  type: 'button',
                  role: 'radio',
                  'aria-checked': Math.abs(tapFraction - pos.id) < 0.05,
                  disabled,
                  onClick: () => onTapFractionChange(pos.id),
                },
                say(pos.fr, pos.en),
              ),
            ),
          ),
          h(
            'div',
            { class: 'liquid-fluids-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'liquid-fluid-primary',
                disabled: disabled || empty || pouring,
                onClick: onPourDose,
              },
              `${say('Verser', 'Pour')} ${doseMl} mL`,
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'liquid-fluid-secondary',
                'aria-pressed': pouring,
                disabled: disabled || (!pouring && empty),
                onClick: onTogglePour,
              },
              pouring ? say('Couper', 'Stop') : say('Jet continu', 'Continuous'),
            ),
          ),
        ),
      canDye &&
        h(
          'div',
          { class: 'liquid-fluids-section' },
          h('div', { class: 'liquid-view-section-title' }, say('Colorant / Encre', 'Ink / Dye')),
          h(
            'div',
            { class: 'liquid-dye-row' },
            DYE_OPTIONS.map((d) =>
              h('button', {
                key: d.id,
                type: 'button',
                class: 'liquid-dye-swatch',
                'data-selected': pigment === d.id ? 'true' : undefined,
                'aria-label': say(d.fr, d.en),
                'aria-pressed': pigment === d.id,
                title: say(d.fr, d.en),
                style: `background:${d.color}`,
                disabled,
                onClick: () => {
                  onPigmentChange(d.id);
                  onDropInk(d.id);
                },
              }),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'liquid-fluid-secondary',
                disabled,
                onClick: () => onDropInk(pigment),
              },
              say('+ Goutte', '+ Drop'),
            ),
          ),
        ),
      h(
        'button',
        {
          type: 'button',
          class: 'liquid-fluid-viz-btn',
          'aria-pressed': viz === 'phases',
          disabled,
          onClick: onTogglePhaseViz,
        },
        viz === 'phases'
          ? say('✓ Visualisation phases active', '✓ Phase view active')
          : say('Visualiser les phases 3D', 'Visualize 3D phases'),
      ),
      h(MenuCloseButton, {
        onClose: () => {
          if (details.current) details.current.open = false;
          setOpen(false);
        },
      }),
    ),
  );
}
