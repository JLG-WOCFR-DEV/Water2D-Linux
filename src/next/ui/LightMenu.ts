import { h } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { LIQUID_LIMITS, type LightSpec } from '../liquid/api';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy as c } from './copy';
import { Icon } from './primitives';
import { say } from './state';

const text = (copy: I18n) => say(copy.fr, copy.en);
type Sun = LightSpec['sun'];

/** Presets of the light menu; « Midi » is the default light (DEFAULT_LIGHT), « Fenêtre » the panorama alone. */
export const LIGHT_PRESETS = [
  { id: 'room', sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 0 } },
  { id: 'morning', sun: { azimuthDeg: 110, elevationDeg: 22, colorTemperatureK: 4300, intensity: 1 } },
  { id: 'noon', sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 } },
  { id: 'evening', sun: { azimuthDeg: 250, elevationDeg: 14, colorTemperatureK: 3200, intensity: 1 } },
] as const satisfies readonly { id: string; sun: Sun }[];
export type LightPresetId = typeof LIGHT_PRESETS[number]['id'];
const PRESET_COPY: Record<LightPresetId, I18n> = { room: c.lightRoom, morning: c.lightMorning, noon: c.lightNoon, evening: c.lightEvening };

/** The preset a sun matches exactly, else null (moved by hand). */
export function presetOf(sun: Sun): LightPresetId | null {
  return LIGHT_PRESETS.find(preset => (preset.sun.intensity === 0 && sun.intensity === 0)
    || (['azimuthDeg', 'elevationDeg', 'colorTemperatureK', 'intensity'] as const).every(key => preset.sun[key] === sun[key]))?.id ?? null;
}
/** Label of the current light for the screen-reader summary. */
export function lightLabel(sun: Sun): string {
  const preset = presetOf(sun);
  return preset ? text(PRESET_COPY[preset]) : text(c.lightCustom);
}

const { elevationDeg, colorTemperatureK, intensity } = LIQUID_LIMITS.light;
/** The four sliders, applied as they move (the light is presentation: no simulated state changes). */
const SLIDERS = [
  { key: 'azimuthDeg', label: c.lightDirection, min: 0, max: 359, step: 1, format: (v: number) => `${Math.round(v)}°` },
  { key: 'elevationDeg', label: c.lightHeight, min: elevationDeg.min, max: elevationDeg.max, step: 1, format: (v: number) => `${Math.round(v)}°` },
  { key: 'intensity', label: c.lightIntensity, min: intensity.min, max: intensity.max, step: 0.05, format: (v: number) => `${Math.round(v * 100)} %` },
  { key: 'colorTemperatureK', label: c.lightColour, min: colorTemperatureK.min, max: colorTemperatureK.max, step: 100, format: (v: number) => `${Math.round(v)} K` },
] as const;

export interface LightMenuProps {
  readonly sun: Sun;
  readonly disabled: boolean;
  /** Applies a light; false when the runtime refused it. */
  readonly apply: (sun: Sun) => boolean;
}

/** « Lumière »: presets, then direction, height, strength and colour of the sun, live. */
export function LightMenu({ sun, disabled, apply }: LightMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null), id = useId(), current = presetOf(sun);
  // The sliders stay open while one plays with them; a press elsewhere closes the menu.
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const element = menu.current;
      if (element?.open && event.target instanceof Node && !element.contains(event.target)) element.removeAttribute('open');
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);
  return h('details', { ref: menu, class: 'liquid-menu liquid-light-menu' },
    h('summary', { class: 'liquid-menu-trigger', 'aria-label': text(c.light), title: text(c.lightHint) }, h(Icon, { name: 'light' }), h('span', { class: 'ui-tool-label' }, text(c.light))),
    h('div', { class: 'liquid-menu-options liquid-light-panel', role: 'group', 'aria-label': text(c.light) },
      h('div', { class: 'liquid-light-presets', role: 'radiogroup', 'aria-label': text(c.lightPresets) }, LIGHT_PRESETS.map(preset => h('button', {
        key: preset.id, type: 'button', role: 'radio', 'aria-checked': preset.id === current, disabled,
        onClick: () => { apply({ ...preset.sun }); },
      }, text(PRESET_COPY[preset.id])))),
      SLIDERS.map(slider => {
        const value = sun[slider.key], off = disabled || (slider.key !== 'intensity' && sun.intensity === 0);
        return h('div', { key: slider.key, class: 'liquid-light-slider' },
          h('label', { for: `${id}-${slider.key}` }, text(slider.label)), h('output', { for: `${id}-${slider.key}` }, slider.format(value)),
          h('input', { id: `${id}-${slider.key}`, type: 'range', min: slider.min, max: slider.max, step: slider.step, value, disabled: off,
            'aria-valuetext': slider.format(value),
            onInput: (event: Event) => { apply({ ...sun, [slider.key]: Number((event.currentTarget as HTMLInputElement).value) }); } }));
      })));
}
