import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  OBSTACLE_MATERIALS,
  RAIN_MODES,
  SLICE_MODES,
  type BoxBoundsSpec,
  type ForceArrow,
  type InspectMode,
  type LiquidRuntimeHandle,
  type ObstacleMaterialId,
  type PhysicsVizMode,
  type RainMode,
  type ViewSpec,
} from '../liquid/api';

const RAIN_LABELS: Readonly<Record<RainMode, { readonly fr: string; readonly en: string }>> = {
  off: { fr: 'Aucune', en: 'Off' },
  light: { fr: 'Bruine', en: 'Drizzle' },
  shower: { fr: 'Averse', en: 'Shower' },
  storm: { fr: 'Orage', en: 'Storm' },
};

const OBSTACLE_MATERIAL_LABELS: Readonly<
  Record<ObstacleMaterialId, { readonly fr: string; readonly en: string }>
> = {
  sand: { fr: 'Sable', en: 'Sand' },
  slate: { fr: 'Ardoise', en: 'Slate' },
  ceramic: { fr: 'Céramique', en: 'Ceramic' },
  'frosted-glass': { fr: 'Verre dépoli', en: 'Frosted glass' },
  brass: { fr: 'Laiton', en: 'Brass' },
};
import { Icon, Switch } from './primitives';
import { ui } from './state';
import { MenuCloseButton } from './menuClose';
import { liquidWorkshopCopy as c } from './copy';

const say = (fr: string, en: string) => (ui.params.locale.value === 'en' ? en : fr);

const VIZ_MODES: readonly {
  readonly id: PhysicsVizMode;
  readonly fr: string;
  readonly en: string;
  readonly minFr: string;
  readonly maxFr: string;
  readonly minEn: string;
  readonly maxEn: string;
}[] = [
  { id: 'water', fr: 'Eau', en: 'Water', minFr: '', maxFr: '', minEn: '', maxEn: '' },
  {
    id: 'pressure',
    fr: 'Pression',
    en: 'Pressure',
    minFr: '0 Pa',
    maxFr: 'Pression haute',
    minEn: '0 Pa',
    maxEn: 'High pressure',
  },
  {
    id: 'velocity',
    fr: 'Vitesse',
    en: 'Velocity',
    minFr: '0 m/s',
    maxFr: '1,4 m/s',
    minEn: '0 m/s',
    maxEn: '1.4 m/s',
  },
  {
    id: 'forces',
    fr: 'Forces',
    en: 'Forces',
    minFr: 'Faible',
    maxFr: 'Forte',
    minEn: 'Low',
    maxEn: 'High',
  },
  {
    id: 'vorticity',
    fr: 'Tourbillons',
    en: 'Vorticity',
    minFr: '0 s⁻¹',
    maxFr: '26 s⁻¹',
    minEn: '0 s⁻¹',
    maxEn: '26 s⁻¹',
  },
  {
    id: 'phases',
    fr: 'Fluides & phases',
    en: 'Fluids & phases',
    minFr: '',
    maxFr: '',
    minEn: '',
    maxEn: '',
  },
];

/** The views of the simulation itself, and what their colours say (water/17-inspect.wgsl). */
const INSPECT_VIEWS: readonly {
  readonly id: InspectMode | 'history';
  readonly fr: string;
  readonly en: string;
  readonly keys: readonly (readonly [colour: string, fr: string, en: string])[];
}[] = [
  {
    id: 'clay',
    fr: 'Argile',
    en: 'Clay',
    keys: [
      ['#c9c6c0', 'Eau', 'Water'],
      ['#85827c', 'Solides', 'Solids'],
    ],
  },
  {
    id: 'particles',
    fr: 'Particules',
    en: 'Particles',
    keys: [
      ['#2f6fd0', 'Eau, claire si rapide', 'Water, bright when fast'],
      ['#4cb85a', 'Hors de la surface', 'Outside the surface'],
      ['#d9f5ec', 'Écume', 'Foam'],
      ['#f08a3c', 'Embruns', 'Spray'],
      ['#b06cf0', 'Bulles', 'Bubbles'],
    ],
  },
  {
    id: 'mesh',
    fr: 'Maillage',
    en: 'Mesh',
    keys: [
      ['#5cc4cf', 'Une case du calcul par carreau', 'One solver cell per square'],
      ['#9a866c', 'Roche et parois', 'Rock and walls'],
    ],
  },
  {
    id: 'wetness',
    fr: 'Mouillage',
    en: 'Wetness',
    keys: [
      ['#e8902f', 'Mouillé il y a peu', 'Wet a moment ago'],
      ['#6b6360', 'Sec', 'Dry'],
      ['#a9d8bd', 'Eau mince', 'Thin water'],
      ['#2a6aa8', 'Eau profonde', 'Deep water'],
    ],
  },
  {
    id: 'cells',
    fr: 'Cases actives',
    en: 'Active cells',
    keys: [
      ['#2a6fd0', 'Pleine d’eau', 'Full of water'],
      ['#4cc8cf', 'Au contact de l’air', 'Next to air'],
      ['#8a7f76', 'Solide', 'Solid'],
    ],
  },
  {
    id: 'divergence',
    fr: 'Divergence',
    en: 'Divergence',
    keys: [
      ['#4a86f0', 'L’eau se resserre, −5 s⁻¹', 'Water closing in, −5 s⁻¹'],
      ['#8f9294', 'Nulle : le but du calcul', 'None: what the solver aims at'],
      ['#f08a3c', 'L’eau s’écarte, +5 s⁻¹', 'Water spreading, +5 s⁻¹'],
    ],
  },
  {
    id: 'packing',
    fr: 'Erreur de densité',
    en: 'Density error',
    keys: [
      ['#4a86f0', 'Trop peu de particules, −30 %', 'Too few particles, −30 %'],
      ['#8f9294', 'Juste', 'Right'],
      ['#f08a3c', 'Trop de particules, +30 %', 'Too many particles, +30 %'],
    ],
  },
  {
    id: 'flow',
    fr: 'Flèches de vitesse',
    en: 'Velocity arrows',
    keys: [
      ['#8cc4f0', 'Lent', 'Slow'],
      ['#f0c04c', 'Rapide, 1,2 m/s et plus', 'Fast, 1.2 m/s and more'],
    ],
  },
  {
    id: 'history',
    fr: 'Historique de l’image',
    en: 'Picture history',
    keys: [
      ['#5b8fd8', 'Images passées gardées', 'Past pictures kept'],
      ['#e0a83c', 'Peu gardées', 'Little kept'],
      ['#f0503c', 'Rejetées', 'Thrown away'],
    ],
  },
];

/** What the keys 1 to 9 show: the water, then the debug views in their order. */
export const VIEW_KEYS: readonly PhysicsVizMode[] = [
  'water',
  ...INSPECT_VIEWS.map(({ id }) => id).filter((id) => id !== 'history'),
];
/** By the place of the key: on a French keyboard the digits need Shift. */
export const viewOfKey = (code: string): PhysicsVizMode | null =>
  VIEW_KEYS[Number(/^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1] ?? 0) - 1] ?? null;

export interface ViewMenuProps {
  readonly view: Required<ViewSpec>;
  readonly box?: Required<BoxBoundsSpec>;
  readonly canResizeBox?: boolean;
  /** O3: flat front and back panes to put graduations on. */
  readonly canShowLevelMarks?: boolean;
  readonly canStyleObstacles?: boolean;
  readonly canRain?: boolean;
  /** The temporal antialiasing is on: there is a history to show. */
  readonly canShowHistory?: boolean;
  readonly canOpenTop?: boolean;
  readonly overflowOpen?: boolean;
  readonly disabled: boolean;
  readonly onChange: (next: Required<ViewSpec>) => void;
  readonly onBoxChange?: (next: Required<BoxBoundsSpec>) => void;
  readonly onOverflowChange?: (open: boolean) => void;
  readonly probeOn?: boolean;
  readonly onProbeChange?: (on: boolean) => void;
  /** Lot 3: the water alone on the screen. */
  readonly onHideInterface?: () => void;
  /** Contemplative mode: hidden interface with gentle panoramic camera drift. */
  readonly onContemplative?: () => void;
  /** Lot 7: the previous try beside the present one. */
  readonly comparing?: boolean;
  readonly onCompareChange?: (on: boolean) => void;
  /** Simulation-driven water sound (bubbles, plunges, pouring/overflow), available in any scene. */
  readonly soundOn?: boolean;
  readonly onSoundChange?: (on: boolean) => void;
}

export function ViewMenu({
  view,
  box,
  canResizeBox = false,
  canShowLevelMarks = false,
  canStyleObstacles = false,
  canRain = false,
  canShowHistory = true,
  canOpenTop = false,
  overflowOpen = false,
  disabled,
  onChange,
  onBoxChange,
  onOverflowChange,
  probeOn = false,
  onProbeChange,
  onHideInterface,
  onContemplative,
  comparing = false,
  onCompareChange,
  soundOn = false,
  onSoundChange,
}: ViewMenuProps) {
  const details = useRef<HTMLDetailsElement>(null);
  const boxResized =
    canResizeBox && box !== undefined && (box.widthFraction < 0.995 || box.depthFraction < 0.995);
  const active =
    view.diorama ||
    view.noclip ||
    view.viz !== 'water' ||
    boxResized ||
    overflowOpen ||
    probeOn ||
    comparing ||
    soundOn ||
    (canRain && view.rain !== 'off') ||
    (canStyleObstacles && view.obstacleMaterial !== 'sand');

  return h(
    'details',
    {
      ref: details,
      class: 'liquid-menu liquid-view-menu',
      'data-active': active ? 'true' : undefined,
    },
    h(
      'summary',
      {
        class: 'liquid-menu-trigger',
        title: say('Affichage physique et mode diorama', 'Physics display & diorama mode'),
        'aria-disabled': disabled || undefined,
      },
      h(Icon, { name: 'view' }),
      h('span', { class: 'ui-tool-label' }, say('Vue', 'View')),
    ),
    h(
      'div',
      {
        class: 'liquid-menu-options liquid-view-panel',
        role: 'group',
        'aria-label': say('Affichage', 'Display'),
      },
      onHideInterface &&
        h(
          'button',
          {
            type: 'button',
            class: 'liquid-view-bare',
            disabled,
            'aria-keyshortcuts': 'H',
            onClick: () => {
              if (details.current) details.current.open = false;
              onHideInterface();
            },
          },
          h(Icon, { name: 'hide' }),
          say('Masquer l’interface', 'Hide the interface'),
          h('kbd', { 'aria-hidden': true }, 'H'),
        ),
      onContemplative &&
        h(
          'button',
          {
            type: 'button',
            class: 'liquid-view-bare',
            disabled,
            onClick: () => {
              if (details.current) details.current.open = false;
              onContemplative();
            },
          },
          h(Icon, { name: 'view' }),
          say('Mode contemplatif', 'Contemplative mode'),
        ),
      onCompareChange &&
        h(
          'div',
          { class: 'liquid-view-row' },
          h(Switch, {
            label: say(c.compare.fr, c.compare.en),
            help: say(c.compareHint.fr, c.compareHint.en),
            checked: comparing,
            disabled,
            onChange: onCompareChange,
          }),
        ),
      onSoundChange &&
        h(
          'div',
          { class: 'liquid-view-row' },
          h(Switch, {
            label: say('Son de l’eau', 'Water sound'),
            help: say(
              'Synthèse en direct des bulles, éclaboussures et écoulements depuis la simulation.',
              'Live synthesis of bubbles, splashes, and water streams driven by the simulation.',
            ),
            checked: soundOn,
            disabled,
            onChange: onSoundChange,
          }),
        ),
      h('div', { class: 'liquid-view-section-title' }, say('Aquarium', 'Tank')),
      h(
        'div',
        { class: 'liquid-view-row' },
        h(Switch, {
          label: say('Mode diorama (sans vitres)', 'Diorama mode (no glass)'),
          checked: view.diorama,
          disabled,
          onChange: (checked) => onChange({ ...view, diorama: checked }),
        }),
      ),
      canOpenTop &&
        onOverflowChange &&
        h(
          'div',
          { class: 'liquid-view-row' },
          h(Switch, {
            label: say('Aquarium ouvert (sans couvercle)', 'Open-top tank (overflow)'),
            help: say(
              'Retire le plafond invisible : les vagues et l’eau comprimée peuvent déborder par-dessus le bord.',
              'Removes the invisible lid: waves and squeezed water can splash and spill over the rim.',
            ),
            checked: overflowOpen,
            disabled,
            onChange: onOverflowChange,
          }),
        ),
      canShowLevelMarks &&
        h(
          'div',
          { class: 'liquid-view-row' },
          h(Switch, {
            label: say('Graduations', 'Level marks'),
            help: say(
              'Un trait par centimètre sur la vitre, numéroté tous les 5 cm depuis le fond.',
              'A tick per centimetre on the glass, numbered every 5 cm from the floor.',
            ),
            checked: view.levelMarks,
            disabled,
            onChange: (checked) => onChange({ ...view, levelMarks: checked }),
          }),
        ),
      h(
        'div',
        { class: 'liquid-view-row' },
        h(Switch, {
          label: say('Traverser les vitres (no clip)', 'No clip (through the glass)'),
          help: say(
            'Zoomez pour avancer : la vue passe à travers le verre et entre dans l’eau.',
            'Zoom in to move forward: the view goes through the glass and into the water.',
          ),
          checked: view.noclip,
          disabled,
          onChange: (checked) => onChange({ ...view, noclip: checked }),
        }),
      ),
      canResizeBox &&
        box &&
        onBoxChange &&
        h(
          'div',
          { class: 'liquid-box-controls' },
          h('div', { class: 'liquid-view-section-title' }, say('Boîte réglable', 'Resizable box')),
          h(
            'label',
            { class: 'liquid-box-slider' },
            h(
              'span',
              null,
              say('Largeur (piston)', 'Box width (piston)'),
              h('strong', null, `${Math.round(box.widthFraction * 100)} %`),
            ),
            h('input', {
              type: 'range',
              min: 42,
              max: 100,
              step: 1,
              value: Math.round(box.widthFraction * 100),
              disabled,
              'aria-label': say('Largeur du bac (piston)', 'Box width (piston)'),
              onInput: (event: Event) => {
                const value = Number((event.currentTarget as HTMLInputElement).value) / 100;
                onBoxChange({ ...box, widthFraction: value });
              },
            }),
          ),
          h(
            'label',
            { class: 'liquid-box-slider' },
            h(
              'span',
              null,
              say('Profondeur', 'Box depth'),
              h('strong', null, `${Math.round(box.depthFraction * 100)} %`),
            ),
            h('input', {
              type: 'range',
              min: 42,
              max: 100,
              step: 1,
              value: Math.round(box.depthFraction * 100),
              disabled,
              'aria-label': say('Profondeur du bac', 'Box depth'),
              onInput: (event: Event) => {
                const value = Number((event.currentTarget as HTMLInputElement).value) / 100;
                onBoxChange({ ...box, depthFraction: value });
              },
            }),
          ),
          boxResized &&
            h(
              'button',
              {
                type: 'button',
                class: 'liquid-box-reset',
                disabled,
                onClick: () => onBoxChange({ widthFraction: 1, depthFraction: 1 }),
              },
              say('Taille d’origine', 'Reset box size'),
            ),
        ),
      canRain &&
        h(
          'div',
          { class: 'liquid-view-rain' },
          h('div', { class: 'liquid-view-section-title' }, say('Pluie sur l’eau', 'Rain on water')),
          h(
            'div',
            {
              class: 'liquid-view-modes',
              role: 'radiogroup',
              'aria-label': say('Pluie sur l’eau', 'Rain on water'),
            },
            RAIN_MODES.map((mode) =>
              h(
                'button',
                {
                  key: mode,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': view.rain === mode,
                  disabled,
                  onClick: () => onChange({ ...view, rain: mode }),
                },
                h('span', { 'aria-hidden': true }, view.rain === mode ? '✓' : ''),
                say(RAIN_LABELS[mode].fr, RAIN_LABELS[mode].en),
              ),
            ),
          ),
        ),
      canStyleObstacles &&
        h(
          'div',
          { class: 'liquid-view-obstacles' },
          h(
            'div',
            { class: 'liquid-view-section-title' },
            say('Matériau des obstacles', 'Obstacle material'),
          ),
          h(
            'div',
            {
              class: 'liquid-view-modes',
              role: 'radiogroup',
              'aria-label': say('Matériau des obstacles', 'Obstacle material'),
            },
            OBSTACLE_MATERIALS.map((mat) =>
              h(
                'button',
                {
                  key: mat,
                  type: 'button',
                  role: 'radio',
                  'aria-checked': view.obstacleMaterial === mat,
                  disabled,
                  onClick: () => onChange({ ...view, obstacleMaterial: mat }),
                },
                h('span', { 'aria-hidden': true }, view.obstacleMaterial === mat ? '✓' : ''),
                say(OBSTACLE_MATERIAL_LABELS[mat].fr, OBSTACLE_MATERIAL_LABELS[mat].en),
              ),
            ),
          ),
        ),
      h('div', { class: 'liquid-view-section-title' }, say('Champs physiques', 'Physics fields')),
      onProbeChange &&
        h(
          'div',
          { class: 'liquid-view-row' },
          h(Switch, {
            label: say('Sonde de pression', 'Pressure probe'),
            help: say(
              'Une sonde à glisser dans l’eau : la pression du solveur, à comparer à ρgh.',
              'A probe to drag through the water: the solver’s pressure, next to ρgh.',
            ),
            checked: probeOn,
            disabled,
            onChange: onProbeChange,
          }),
        ),
      h(
        'div',
        {
          class: 'liquid-view-modes',
          role: 'radiogroup',
          'aria-label': say('Champs physiques', 'Physics fields'),
        },
        VIZ_MODES.map((mode) =>
          h(
            'button',
            {
              key: mode.id,
              type: 'button',
              role: 'radio',
              'aria-checked': view.viz === mode.id,
              disabled,
              onClick: () => onChange({ ...view, viz: mode.id }),
            },
            h('span', { 'aria-hidden': true }, view.viz === mode.id ? '✓' : ''),
            say(mode.fr, mode.en),
          ),
        ),
      ),
      h('div', { class: 'liquid-view-section-title' }, say('Vues de débogage', 'Debug views')),
      h(
        'div',
        {
          class: 'liquid-view-modes',
          role: 'group',
          'aria-label': say('Vues de débogage', 'Debug views'),
        },
        INSPECT_VIEWS.filter(({ id }) => id !== 'history' || canShowHistory).map((mode) =>
          h(
            'button',
            {
              key: mode.id,
              type: 'button',
              'aria-pressed': view.viz === mode.id,
              'aria-keyshortcuts': VIEW_KEYS.includes(mode.id)
                ? String(VIEW_KEYS.indexOf(mode.id) + 1)
                : undefined,
              disabled,
              // The same button takes the plain water back.
              onClick: () => onChange({ ...view, viz: view.viz === mode.id ? 'water' : mode.id }),
            },
            h('span', { 'aria-hidden': true }, view.viz === mode.id ? '✓' : ''),
            say(mode.fr, mode.en),
            VIEW_KEYS.includes(mode.id) &&
              h('kbd', { 'aria-hidden': true }, String(VIEW_KEYS.indexOf(mode.id) + 1)),
          ),
        ),
      ),
      SLICE_MODES.includes(view.viz) &&
        h(
          'label',
          { class: 'liquid-box-slider' },
          h(
            'span',
            null,
            say('Position de la coupe', 'Place of the cut'),
            h('strong', null, `${Math.round(view.slice * 100)} %`),
          ),
          h('input', {
            type: 'range',
            min: 0,
            max: 100,
            step: 1,
            value: Math.round(view.slice * 100),
            disabled,
            'aria-label': say('Position de la coupe', 'Place of the cut'),
            onInput: (event: Event) =>
              onChange({ ...view, slice: Number((event.currentTarget as HTMLInputElement).value) / 100 }),
          }),
        ),
      h(
        'div',
        { class: 'liquid-view-row' },
        h(Switch, {
          label: say('Comparer avec l’eau', 'Compare with the water'),
          help: say(
            'Un curseur sur l’image : l’eau à gauche, la vue choisie à droite, au même instant.',
            'A slider over the picture: the water on the left, the chosen view on the right, at the same instant.',
          ),
          checked: view.viz !== 'water' && view.split > 0,
          disabled: disabled || view.viz === 'water',
          onChange: (checked) => onChange({ ...view, split: checked ? 0.5 : 0 }),
        }),
      ),
      h(MenuCloseButton, {
        onClose: () => {
          if (details.current) details.current.open = false;
        },
      }),
    ),
  );
}

const ARROW_COLOURS: Record<ForceArrow['kind'], string> = {
  weight: '#fb7185',
  buoyancy: '#38bdf8',
  velocity: '#fbbf24',
  gravity: '#c084fc',
};

/** A legend's entry: the colour is on the mark alone, the word stays readable on the light glass. */
const legendKey = (colour: string, label: string) =>
  h('span', null, h('i', { 'aria-hidden': true, style: `color:${colour}` }, '●'), ' ', label);
export function PhysicsOverlay({
  runtime,
  viz,
}: {
  readonly runtime: LiquidRuntimeHandle | null;
  readonly viz: PhysicsVizMode;
}) {
  const [arrows, setArrows] = useState<readonly ForceArrow[]>([]);

  useEffect(() => {
    if (!runtime || viz !== 'forces' || !runtime.forceVectors) {
      setArrows([]);
      return;
    }
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      if (now - last >= 33) {
        last = now;
        setArrows(runtime.forceVectors!());
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [runtime, viz]);

  if (viz === 'water') return null;
  const inspect = INSPECT_VIEWS.find((m) => m.id === viz);
  if (inspect)
    return h(
      'div',
      { class: 'liquid-physics-overlay', 'aria-hidden': true },
      h(
        'div',
        { class: 'liquid-viz-legend' },
        h('div', { class: 'liquid-viz-legend-title' }, say(inspect.fr, inspect.en)),
        h(
          'div',
          { class: 'liquid-viz-force-keys liquid-viz-keys-column' },
          inspect.keys.map(([colour, fr, en]) => legendKey(colour, say(fr, en))),
        ),
      ),
    );
  const meta = VIZ_MODES.find((m) => m.id === viz)!;

  return h(
    'div',
    { class: 'liquid-physics-overlay', 'aria-hidden': true },
    viz === 'forces' &&
      arrows.length > 0 &&
      h(
        'svg',
        { class: 'liquid-forces-svg' },
        h(
          'defs',
          null,
          (Object.keys(ARROW_COLOURS) as ForceArrow['kind'][]).map((kind) =>
            h(
              'marker',
              {
                key: kind,
                id: `force-head-${kind}`,
                viewBox: '0 0 10 10',
                refX: '7',
                refY: '5',
                markerWidth: '6',
                markerHeight: '6',
                orient: 'auto-start-reverse',
              },
              h('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', fill: ARROW_COLOURS[kind] }),
            ),
          ),
        ),
        arrows.map((arrow) => {
          const colour = ARROW_COLOURS[arrow.kind];
          const dx = arrow.to[0] - arrow.from[0];
          const dy = arrow.to[1] - arrow.from[1];
          const len = Math.hypot(dx, dy);
          if (len < 4) return null;
          const lx = arrow.to[0] + (dx / len) * 10;
          const ly = arrow.to[1] + (dy / len) * 10;
          return h(
            'g',
            { key: arrow.id },
            h('line', {
              x1: arrow.from[0],
              y1: arrow.from[1],
              x2: arrow.to[0],
              y2: arrow.to[1],
              stroke: 'rgba(10,16,28,0.55)',
              'stroke-width': 4.5,
              'stroke-linecap': 'round',
            }),
            h('line', {
              x1: arrow.from[0],
              y1: arrow.from[1],
              x2: arrow.to[0],
              y2: arrow.to[1],
              stroke: colour,
              'stroke-width': 2.5,
              'stroke-linecap': 'round',
              'marker-end': `url(#force-head-${arrow.kind})`,
            }),
            h(
              'text',
              {
                x: lx,
                y: ly,
                fill: colour,
                class: 'liquid-force-label',
                'text-anchor': 'middle',
                'dominant-baseline': 'central',
              },
              arrow.label,
            ),
          );
        }),
      ),
    h(
      'div',
      { class: 'liquid-viz-legend' },
      h('div', { class: 'liquid-viz-legend-title' }, say(meta.fr, meta.en)),
      viz !== 'phases' && h('div', { class: 'liquid-viz-ramp' }),
      viz !== 'phases' &&
        h(
          'div',
          { class: 'liquid-viz-ticks' },
          h('span', null, say(meta.minFr, meta.minEn)),
          h('span', null, say(meta.maxFr, meta.maxEn)),
        ),
      viz === 'phases' &&
        h(
          'div',
          { class: 'liquid-viz-force-keys' },
          legendKey('#38bdf8', say('Eau', 'Water')),
          legendKey('#818cf8', say('Salée', 'Salt')),
          legendKey('#facc15', say('Huile', 'Oil')),
          legendKey('#fb923c', say('Miel', 'Honey')),
        ),
      viz === 'pressure' &&
        h(
          'div',
          { class: 'liquid-viz-force-keys' },
          legendKey('#a855f7', say('Succion (sous 0 Pa)', 'Suction (below 0 Pa)')),
        ),
      viz === 'forces' &&
        h(
          'div',
          { class: 'liquid-viz-force-keys' },
          legendKey('#fb7185', say('P Poids', 'P Weight')),
          legendKey('#38bdf8', say('Π Archimède', 'Π Buoyancy')),
          legendKey('#fbbf24', say('v Vitesse', 'v Velocity')),
          legendKey('#c084fc', 'g'),
        ),
    ),
  );
}
