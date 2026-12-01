import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { LightSpec } from '../liquid/api';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy as c } from './copy';
import { Icon } from './primitives';
import { say } from './state';
import { deferred } from './deferred';
import type { LightPanelProps } from './LightPanel';

export const text = (copy: I18n) => say(copy.fr, copy.en);
export type Sun = LightSpec['sun'];

/** Presets of the light menu; « Midi » is the default light (DEFAULT_LIGHT), « Fenêtre » the panorama alone. */
export const LIGHT_PRESETS = [
  { id: 'room', sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 0 } },
  { id: 'morning', sun: { azimuthDeg: 110, elevationDeg: 22, colorTemperatureK: 4300, intensity: 1 } },
  { id: 'noon', sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 } },
  { id: 'evening', sun: { azimuthDeg: 250, elevationDeg: 14, colorTemperatureK: 3200, intensity: 1 } },
] as const satisfies readonly { id: string; sun: Sun }[];
export type LightPresetId = (typeof LIGHT_PRESETS)[number]['id'];
export const PRESET_COPY: Record<LightPresetId, I18n> = {
  room: c.lightRoom,
  morning: c.lightMorning,
  noon: c.lightNoon,
  evening: c.lightEvening,
};

/** The preset a sun matches exactly, else null (moved by hand). */
export function presetOf(sun: Sun): LightPresetId | null {
  return (
    LIGHT_PRESETS.find(
      (preset) =>
        (preset.sun.intensity === 0 && sun.intensity === 0) ||
        (['azimuthDeg', 'elevationDeg', 'colorTemperatureK', 'intensity'] as const).every(
          (key) => preset.sun[key] === sun[key],
        ),
    )?.id ?? null
  );
}
/** Label of the current light for the screen-reader summary. */
export function lightLabel(sun: Sun): string {
  const preset = presetOf(sun);
  return preset ? text(PRESET_COPY[preset]) : text(c.lightCustom);
}

export interface LightMenuProps {
  readonly sun: Sun;
  readonly disabled: boolean;
  /** Applies a light; false when the runtime refused it. */
  readonly apply: (sun: Sun) => boolean;
}

const LightPanel = deferred<LightPanelProps>(() => import('./LightPanel').then((module) => module.default));

/** « Lumière »: presets, then direction, height, strength and colour of the sun, live (A4: panel fetched after the first image). */
export function LightMenu({ sun, disabled, apply }: LightMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null),
    [opened, setOpened] = useState(false);
  // The sliders stay open while one plays with them; a press elsewhere closes the menu.
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const element = menu.current;
      if (element?.open && event.target instanceof Node && !element.contains(event.target))
        element.removeAttribute('open');
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);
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
      h(LightPanel, { sun, disabled, apply, active: !disabled || opened }),
    ),
  );
}
