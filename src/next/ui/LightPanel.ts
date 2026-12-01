import { Fragment, h } from 'preact';
import { useId } from 'preact/hooks';
import { LIQUID_LIMITS } from '../liquid/api';
import { liquidWorkshopCopy as c } from './copy';
import { LIGHT_PRESETS, PRESET_COPY, presetOf, text, type LightMenuProps } from './LightMenu';

export type LightPanelProps = LightMenuProps;

const { elevationDeg, colorTemperatureK, intensity } = LIQUID_LIMITS.light;
/** The four sliders, applied as they move (the light is presentation: no simulated state changes). */
const SLIDERS = [
  {
    key: 'azimuthDeg',
    label: c.lightDirection,
    min: 0,
    max: 359,
    step: 1,
    format: (v: number) => `${Math.round(v)}°`,
  },
  {
    key: 'elevationDeg',
    label: c.lightHeight,
    min: elevationDeg.min,
    max: elevationDeg.max,
    step: 1,
    format: (v: number) => `${Math.round(v)}°`,
  },
  {
    key: 'intensity',
    label: c.lightIntensity,
    min: intensity.min,
    max: intensity.max,
    step: 0.05,
    format: (v: number) => `${Math.round(v * 100)} %`,
  },
  {
    key: 'colorTemperatureK',
    label: c.lightColour,
    min: colorTemperatureK.min,
    max: colorTemperatureK.max,
    step: 100,
    format: (v: number) => `${Math.round(v)} K`,
  },
] as const;

/** The presets and the four sliders inside « Lumière ». */
export default function LightPanel({ sun, disabled, apply }: LightPanelProps) {
  const id = useId(),
    current = presetOf(sun);
  return h(
    Fragment,
    null,
    h(
      'div',
      { class: 'liquid-light-presets', role: 'radiogroup', 'aria-label': text(c.lightPresets) },
      LIGHT_PRESETS.map((preset) =>
        h(
          'button',
          {
            key: preset.id,
            type: 'button',
            role: 'radio',
            'aria-checked': preset.id === current,
            disabled,
            onClick: () => {
              apply({ ...preset.sun });
            },
          },
          text(PRESET_COPY[preset.id]),
        ),
      ),
    ),
    SLIDERS.map((slider) => {
      const value = sun[slider.key],
        off = disabled || (slider.key !== 'intensity' && sun.intensity === 0);
      return h(
        'div',
        { key: slider.key, class: 'liquid-light-slider' },
        h('label', { for: `${id}-${slider.key}` }, text(slider.label)),
        h('output', { for: `${id}-${slider.key}` }, slider.format(value)),
        h('input', {
          id: `${id}-${slider.key}`,
          type: 'range',
          min: slider.min,
          max: slider.max,
          step: slider.step,
          value,
          disabled: off,
          'aria-valuetext': slider.format(value),
          onInput: (event: Event) => {
            apply({ ...sun, [slider.key]: Number((event.currentTarget as HTMLInputElement).value) });
          },
        }),
      );
    }),
  );
}
