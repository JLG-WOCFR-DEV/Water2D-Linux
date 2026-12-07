import { h } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { MAX_WATER_LIGHTS, type LightSpec, type RoomAmbiance, type WaterLightSpec } from '../liquid/api';
import type { Vec3 } from '../contracts/common';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy as c } from './copy';
import { Icon } from './primitives';
import { MenuCloseButton } from './menuClose';
import { say } from './state';
import { deferred } from './deferred';
import type { LightPanelProps } from './LightPanel';

export const text = (copy: I18n) => say(copy.fr, copy.en);
export type Sun = LightSpec['sun'];

/** Presets of the light menu; « Midi » is the default light (DEFAULT_LIGHT), « Fenêtre » the panorama alone. */
export const LIGHT_PRESETS = [
  {
    id: 'room',
    ambiance: 'day' as RoomAmbiance,
    roomLamp: false,
    sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 0 },
  },
  {
    id: 'morning',
    ambiance: 'day' as RoomAmbiance,
    roomLamp: false,
    sun: { azimuthDeg: 110, elevationDeg: 22, colorTemperatureK: 4300, intensity: 1 },
  },
  {
    id: 'noon',
    ambiance: 'day' as RoomAmbiance,
    roomLamp: false,
    sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 },
  },
  {
    id: 'evening',
    ambiance: 'day' as RoomAmbiance,
    roomLamp: false,
    sun: { azimuthDeg: 250, elevationDeg: 14, colorTemperatureK: 3200, intensity: 1 },
  },
  {
    id: 'night',
    ambiance: 'night' as RoomAmbiance,
    roomLamp: true,
    sun: { azimuthDeg: 210, elevationDeg: 16, colorTemperatureK: 6500, intensity: 0 },
  },
] as const satisfies readonly { id: string; ambiance: RoomAmbiance; roomLamp: boolean; sun: Sun }[];
export type LightPresetId = (typeof LIGHT_PRESETS)[number]['id'];
export const PRESET_COPY: Record<LightPresetId, I18n> = {
  room: c.lightRoom,
  morning: c.lightMorning,
  noon: c.lightNoon,
  evening: c.lightEvening,
  night: c.lightNight,
};

export interface WaterLightSwatch {
  readonly id: string;
  readonly hex: string;
  readonly colorLinear: Vec3;
  readonly label: I18n;
}

export const WATER_LIGHT_SWATCHES: readonly WaterLightSwatch[] = [
  {
    id: 'cyan',
    hex: '#00e5ff',
    colorLinear: [0.02, 0.78, 1.0],
    label: { fr: 'Cyan piscine', en: 'Pool cyan' },
  },
  {
    id: 'blue',
    hex: '#247bff',
    colorLinear: [0.06, 0.24, 1.0],
    label: { fr: 'Bleu électrique', en: 'Electric blue' },
  },
  {
    id: 'emerald',
    hex: '#00ffa8',
    colorLinear: [0.02, 0.95, 0.44],
    label: { fr: 'Émeraude', en: 'Emerald' },
  },
  {
    id: 'magenta',
    hex: '#ff2bd6',
    colorLinear: [0.98, 0.05, 0.68],
    label: { fr: 'Magenta néon', en: 'Neon magenta' },
  },
  { id: 'violet', hex: '#a855f7', colorLinear: [0.46, 0.12, 0.98], label: { fr: 'Violet', en: 'Violet' } },
  { id: 'amber', hex: '#ff7b29', colorLinear: [1.0, 0.24, 0.04], label: { fr: 'Ambre', en: 'Amber' } },
  {
    id: 'warm',
    hex: '#fff0cc',
    colorLinear: [1.0, 0.86, 0.56],
    label: { fr: 'Blanc chaud', en: 'Warm white' },
  },
];

/** Default underwater LED + neon rig for the Night LED Pool experience and the 1-click preset. */
export function buildNightPoolWaterLights(bounds?: {
  readonly min: Vec3;
  readonly max: Vec3;
}): readonly WaterLightSpec[] {
  const min = bounds?.min ?? [-0.3, 0, -0.2];
  const max = bounds?.max ?? [0.3, 0.4, 0.2];
  const cx = 0.5 * (min[0] + max[0]);
  const cz = 0.5 * (min[2] + max[2]);
  const sx = 0.37 * (max[0] - min[0]);
  const sz = 0.36 * (max[2] - min[2]);
  const ledY = min[1] + 0.032;
  const neonY = min[1] + 0.062;
  const halfLen = Math.min(0.11, 0.28 * (max[2] - min[2]));
  const lights: readonly WaterLightSpec[] = [
    {
      id: 'pool-led-1',
      kind: 'led',
      positionMetres: [cx - sx, ledY, cz - sz],
      sizeMetres: 0.015,
      colorLinear: [0.02, 0.78, 1.0],
      intensity: 1.9,
    },
    {
      id: 'pool-led-2',
      kind: 'led',
      positionMetres: [cx + sx, ledY, cz - sz],
      sizeMetres: 0.015,
      colorLinear: [0.06, 0.28, 1.0],
      intensity: 1.8,
    },
    {
      id: 'pool-led-3',
      kind: 'led',
      positionMetres: [cx - sx, ledY, cz + sz],
      sizeMetres: 0.015,
      colorLinear: [0.02, 0.95, 0.48],
      intensity: 1.8,
    },
    {
      id: 'pool-led-4',
      kind: 'led',
      positionMetres: [cx + sx, ledY, cz + sz],
      sizeMetres: 0.015,
      colorLinear: [0.98, 0.06, 0.68],
      intensity: 1.85,
    },
    {
      id: 'pool-neon-1',
      kind: 'neon',
      positionMetres: [cx - sx * 0.92, neonY, cz],
      axisMetres: [0, 0, 1],
      sizeMetres: halfLen,
      colorLinear: [0.04, 0.88, 1.0],
      intensity: 2.0,
    },
    {
      id: 'pool-neon-2',
      kind: 'neon',
      positionMetres: [cx + sx * 0.92, neonY, cz],
      axisMetres: [0, 0, 1],
      sizeMetres: halfLen,
      colorLinear: [0.56, 0.14, 1.0],
      intensity: 1.85,
    },
  ];
  return lights.slice(0, MAX_WATER_LIGHTS);
}

export function nightPoolLightSpec(bounds?: { readonly min: Vec3; readonly max: Vec3 }): LightSpec {
  const night = LIGHT_PRESETS.find((item) => item.id === 'night')!;
  return {
    sun: { ...night.sun },
    spot: null,
    ambiance: 'night',
    roomLamp: true,
    waterLights: buildNightPoolWaterLights(bounds),
  };
}

/** The preset a sun/ambiance matches exactly, else null (moved by hand). */
export function presetOf(sun: Sun, ambiance: RoomAmbiance = 'day'): LightPresetId | null {
  if (ambiance === 'night') return 'night';
  return (
    LIGHT_PRESETS.find(
      (preset) =>
        preset.ambiance === 'day' &&
        ((preset.sun.intensity === 0 && sun.intensity === 0) ||
          (['azimuthDeg', 'elevationDeg', 'colorTemperatureK', 'intensity'] as const).every(
            (key) => preset.sun[key] === sun[key],
          )),
    )?.id ?? null
  );
}
/** Label of the current light for the screen-reader summary. */
export function lightLabel(sun: Sun, ambiance: RoomAmbiance = 'day'): string {
  const preset = presetOf(sun, ambiance);
  return preset ? text(PRESET_COPY[preset]) : text(c.lightCustom);
}

export interface LightMenuProps {
  readonly light: LightSpec;
  readonly tankBounds?: { readonly min: Vec3; readonly max: Vec3 };
  readonly disabled: boolean;
  /** Applies a full LightSpec (sun + day/night ambiance + underwater neons/LEDs); false when refused. */
  readonly apply: (light: LightSpec) => boolean;
}

const LightPanel = deferred<LightPanelProps>(() => import('./LightPanel').then((module) => module.default));

/** « Lumière »: day/night room presets, underwater neons & coloured LEDs, and live sun sliders. */
export function LightMenu({ light, tankBounds, disabled, apply }: LightMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null),
    [opened, setOpened] = useState(false);
  // The presets and sliders stay open while one plays with the water; « Fermer » closes the menu.
  return h(
    'details',
    {
      ref: menu,
      class: 'liquid-menu liquid-light-menu',
      onToggle: () => {
        if (menu.current?.open) setOpened(true);
      },
    },
    h(
      'summary',
      { class: 'liquid-menu-trigger', 'aria-label': text(c.light), title: text(c.lightHint) },
      h(Icon, { name: 'light' }),
      h('span', { class: 'ui-tool-label' }, text(c.light)),
    ),
    h(
      'div',
      { class: 'liquid-menu-options liquid-light-panel', role: 'group', 'aria-label': text(c.light) },
      h(LightPanel, { light, tankBounds, disabled, apply, active: !disabled || opened }),
      h(MenuCloseButton, null),
    ),
  );
}
