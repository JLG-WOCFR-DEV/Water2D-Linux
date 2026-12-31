import { Fragment, h } from 'preact';
import { useId, useState } from 'preact/hooks';
import { LIQUID_LIMITS, MAX_WATER_LIGHTS, lampLightSpec, laserLightSpec, type LightSpec, type WaterLightKind, type WaterLightSpec } from '../liquid/api';
import { liquidWorkshopCopy as c } from './copy';
import { say } from './state';
import { ATMOSPHERES } from './atmosphere';
import {
  LIGHT_PRESETS,
  PRESET_COPY,
  STRAW_RADIUS,
  WATER_LIGHT_SWATCHES,
  aquariumNightLightSpec,
  nightPoolLightSpec,
  presetLight,
  presetOf,
  text,
  type LightMenuProps,
} from './LightMenu';

export type LightPanelProps = LightMenuProps;

const { elevationDeg, colorTemperatureK, intensity, milk, laserFanDeg } = LIQUID_LIMITS.light;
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

let nextWaterLightSeq = 1;
/** One decimal, written the French and the English way. */
const decimal = (value: number): [string, string] => [value.toFixed(1).replace('.', ','), value.toFixed(1)];

/** The presets, underwater neon/LED controls, and the four sun sliders inside « Lumière ». */
export default function LightPanel({
  light,
  tankBounds,
  aquarium = false,
  lampTank,
  disabled,
  apply,
  dayCycle = false,
  onDayCycle,
  atmosphere = null,
  onAtmosphere,
}: LightPanelProps) {
  const id = useId();
  const [swatchIndex, setSwatchIndex] = useState(0);
  const ambiance = light.ambiance ?? 'day';
  const roomLamp = light.roomLamp ?? ambiance === 'night';
  const waterLights = light.waterLights ?? [];
  const sun = light.sun;
  const current = presetOf(sun, ambiance);

  const { spot } = light;
  /** One of the lamp's sliders, or the milk's: same markup as the sun's. */
  const slider = (
    key: string,
    label: string,
    range: { readonly min: number; readonly max: number; readonly step: number },
    value: number,
    shown: string,
    change: (value: number) => LightSpec,
  ) =>
    h(
      'div',
      { key, class: 'liquid-light-slider' },
      h('label', { for: `${id}-${key}` }, label),
      h('output', { for: `${id}-${key}` }, shown),
      h('input', {
        id: `${id}-${key}`,
        type: 'range',
        ...range,
        value,
        disabled,
        'aria-valuetext': shown,
        onInput: (event: Event) => {
          apply(change(Number((event.currentTarget as HTMLInputElement).value)));
        },
      }),
    );
  const lampSliders = (tank: NonNullable<LightPanelProps['lampTank']>) => {
    if (!spot) return null;
    const middle = 0.5 * (tank.min[0] + tank.max[0]),
      reach = 0.4 * (tank.max[0] - tank.min[0]);
    const place = Math.round(((spot.positionMetres[0] - middle) / reach) * 100);
    return [
      slider('lamp-place', text(c.lightLampPlace), { min: -100, max: 100, step: 1 }, place, `${String(place).replace('-', '−')} %`, (v) => {
        const x = middle + (v / 100) * reach;
        const at = (p: typeof spot.positionMetres) => [x, p[1], p[2]] as const;
        return { ...light, spot: { ...spot, positionMetres: at(spot.positionMetres), targetMetres: at(spot.targetMetres) } };
      }),
      slider(
        'lamp-width',
        text(c.lightLampWidth),
        { min: 8, max: 70, step: 1 },
        spot.coneDeg,
        `${Math.round(spot.coneDeg)}°`,
        (coneDeg) => ({ ...light, spot: { ...spot, coneDeg } }),
      ),
      slider(
        'lamp-power',
        text(c.lightLampPower),
        { min: 0.1, max: intensity.max, step: 0.05 },
        spot.intensity,
        `${Math.round(spot.intensity * 100)} %`,
        (power) => ({ ...light, spot: { ...spot, intensity: power } }),
      ),
    ];
  };

  const { laser } = light;
  const laserSliders = (tank: NonNullable<LightPanelProps['lampTank']>) => {
    if (!laser) return null;
    const middle = 0.5 * (tank.min[0] + tank.max[0]),
      reach = 0.45 * (tank.max[0] - tank.min[0]);
    /** Where one end of the beam is along the tank. */
    const along = (key: string, label: string, end: 'positionMetres' | 'targetMetres') => {
      const share = Math.round(((laser[end][0] - middle) / reach) * 100);
      return slider(key, label, { min: -100, max: 100, step: 1 }, share, `${String(share).replace('-', '−')} %`, (v) => ({
        ...light,
        laser: { ...laser, [end]: [middle + (v / 100) * reach, laser[end][1], laser[end][2]] },
      }));
    };
    return [
      along('laser-place', text(c.lightLaserPlace), 'positionMetres'),
      along('laser-aim', text(c.lightLaserAim), 'targetMetres'),
      slider('laser-fan', text(c.lightLaserFan), { ...laserFanDeg, step: 1 }, laser.fanDeg, `${laser.fanDeg}°`, (fanDeg) => ({
        ...light,
        laser: { ...laser, fanDeg },
      })),
      slider(
        'laser-power',
        text(c.lightLaserPower),
        { min: 0.1, max: intensity.max, step: 0.05 },
        laser.intensity,
        `${Math.round(laser.intensity * 100)} %`,
        (power) => ({ ...light, laser: { ...laser, intensity: power } }),
      ),
    ];
  };

  const addWaterLight = (kind: WaterLightKind) => {
    const min = tankBounds?.min ?? [-0.3, 0, -0.2];
    const max = tankBounds?.max ?? [0.3, 0.4, 0.2];
    const cx = 0.5 * (min[0] + max[0]);
    const cz = 0.5 * (min[2] + max[2]);
    const spanX = 0.34 * (max[0] - min[0]);
    const spanZ = 0.32 * (max[2] - min[2]);
    const idx = waterLights.length;
    const angle = idx * 1.15 + (kind === 'neon' ? 0.4 : 0);
    const swatch = WATER_LIGHT_SWATCHES[swatchIndex % WATER_LIGHT_SWATCHES.length];
    const nextItem: WaterLightSpec =
      kind === 'neon'
        ? {
            id: `neon-${nextWaterLightSeq++}`,
            kind: 'neon',
            positionMetres: [
              cx + Math.cos(angle) * spanX * 0.72,
              min[1] + 0.058,
              cz + Math.sin(angle) * spanZ * 0.72,
            ],
            axisMetres: idx % 2 === 0 ? [1, 0, 0] : [0, 0, 1],
            sizeMetres: Math.min(0.11, 0.28 * Math.min(max[0] - min[0], max[2] - min[2])),
            ...(aquarium && { radiusMetres: STRAW_RADIUS }),
            colorLinear: swatch.colorLinear,
            intensity: aquarium ? 0.6 : 1.95,
          }
        : {
            id: `led-${nextWaterLightSeq++}`,
            kind: 'led',
            positionMetres: [cx + Math.cos(angle) * spanX, min[1] + 0.032, cz + Math.sin(angle) * spanZ],
            sizeMetres: aquarium ? 0.01 : 0.015,
            colorLinear: swatch.colorLinear,
            intensity: aquarium ? 0.6 : 1.85,
          };
    const nextList = [...waterLights.slice(-(MAX_WATER_LIGHTS - 1)), nextItem];
    setSwatchIndex((value) => (value + 1) % WATER_LIGHT_SWATCHES.length);
    apply({ ...light, waterLights: nextList });
  };

  const tintLastOrSelect = (index: number) => {
    setSwatchIndex(index);
    if (waterLights.length === 0) return;
    const swatch = WATER_LIGHT_SWATCHES[index];
    const updated = waterLights.map((item, i) =>
      i === waterLights.length - 1 ? { ...item, colorLinear: swatch.colorLinear } : item,
    );
    apply({ ...light, waterLights: updated });
  };

  const removeWaterLight = (emitterId: string) => {
    apply({ ...light, waterLights: waterLights.filter((item) => item.id !== emitterId) });
  };

  const swatchHexFor = (rgb: readonly [number, number, number]) => {
    const match = WATER_LIGHT_SWATCHES.find(
      (s) =>
        Math.abs(s.colorLinear[0] - rgb[0]) < 0.08 &&
        Math.abs(s.colorLinear[1] - rgb[1]) < 0.08 &&
        Math.abs(s.colorLinear[2] - rgb[2]) < 0.08,
    );
    if (match) return match.hex;
    const toHex = (v: number) =>
      Math.round(Math.min(1, Math.max(0, v)) ** (1 / 2.2) * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
  };

  return h(
    Fragment,
    null,
    onAtmosphere &&
      h(
        'div',
        { class: 'liquid-atmospheres' },
        h('p', { class: 'liquid-water-lights-title' }, text(c.atmosphere)),
        h(
          'div',
          { class: 'liquid-light-presets', role: 'radiogroup', 'aria-label': text(c.atmosphere) },
          [null, ...ATMOSPHERES].map((item) =>
            h(
              'button',
              {
                key: item?.id ?? 'none',
                type: 'button',
                role: 'radio',
                'aria-checked': atmosphere === (item?.id ?? null),
                title: text(item?.hint ?? c.atmosphereNoneHint),
                disabled,
                onClick: () => onAtmosphere(item?.id ?? null),
              },
              text(item?.name ?? c.atmosphereNone),
            ),
          ),
        ),
        h('p', { class: 'liquid-water-lights-title' }, text(c.light)),
      ),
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
            onClick: () => apply(presetLight(preset, light, aquarium && tankBounds ? tankBounds : null)),
          },
          text(PRESET_COPY[preset.id]),
        ),
      ),
    ),
    onDayCycle &&
      h(
        'label',
        { class: 'liquid-light-toggle', title: text(c.lightDayCycleHint) },
        h('span', null, text(c.lightDayCycle)),
        h('input', {
          type: 'checkbox',
          checked: dayCycle,
          disabled,
          onChange: (event: Event) => onDayCycle((event.currentTarget as HTMLInputElement).checked),
        }),
      ),
    ambiance === 'night' &&
      h(
        'label',
        { class: 'liquid-light-toggle' },
        h('span', null, text(c.lightRoomLamp)),
        h('input', {
          type: 'checkbox',
          checked: roomLamp,
          disabled,
          onChange: (event: Event) => {
            apply({ ...light, roomLamp: (event.currentTarget as HTMLInputElement).checked });
          },
        }),
      ),
    lampTank &&
      h(
        'div',
        { class: 'liquid-water-lights liquid-lamp' },
        h('p', { class: 'liquid-water-lights-title' }, text(c.lightLampSection)),
        h(
          'label',
          { class: 'liquid-light-toggle' },
          h('span', null, text(c.lightLamp)),
          h('input', {
            type: 'checkbox',
            checked: spot !== null,
            disabled,
            onChange: (event: Event) => {
              const on = (event.currentTarget as HTMLInputElement).checked;
              // Turned on, it darkens the room, where its beam is seen; turned off, the room lamp takes over at night.
              apply(on ? lampLightSpec(light, lampTank) : { ...light, spot: null, roomLamp: ambiance === 'night' && !laser });
            },
          }),
        ),
        lampSliders(lampTank),
        h(
          'label',
          { class: 'liquid-light-toggle' },
          h('span', null, text(c.lightLaser)),
          h('input', {
            type: 'checkbox',
            checked: Boolean(laser),
            disabled,
            onChange: (event: Event) => {
              const on = (event.currentTarget as HTMLInputElement).checked;
              apply(on ? laserLightSpec(light, lampTank) : { ...light, laser: null, roomLamp: ambiance === 'night' && !spot });
            },
          }),
        ),
        laserSliders(lampTank),
        slider(
          'milk',
          text(c.lightMilk),
          { ...milk, step: 0.1 },
          light.milk ?? 0,
          `${say(...decimal(light.milk ?? 0))} ${text(c.lightMilkUnit)}`,
          (amount) => ({ ...light, milk: amount }),
        ),
      ),
    h(
      'div',
      { class: 'liquid-water-lights' },
      h('p', { class: 'liquid-water-lights-title' }, text(c.lightWaterSection)),
      h(
        'div',
        { class: 'liquid-light-swatches', role: 'group', 'aria-label': text(c.lightColour) },
        WATER_LIGHT_SWATCHES.map((swatch, index) =>
          h('button', {
            key: swatch.id,
            type: 'button',
            class: `liquid-light-swatch${index === swatchIndex ? ' is-selected' : ''}`,
            style: `--swatch:${swatch.hex}`,
            title: text(swatch.label),
            'aria-label': text(swatch.label),
            'aria-pressed': index === swatchIndex,
            disabled,
            onClick: () => tintLastOrSelect(index),
          }),
        ),
      ),
      h(
        'div',
        { class: 'liquid-water-lights-actions' },
        h('button', { type: 'button', disabled, onClick: () => addWaterLight('neon') }, text(c.lightAddNeon)),
        h('button', { type: 'button', disabled, onClick: () => addWaterLight('led') }, text(c.lightAddLed)),
        h(
          'button',
          {
            type: 'button',
            disabled,
            onClick: () =>
              apply(
                aquarium && tankBounds ? aquariumNightLightSpec(tankBounds) : nightPoolLightSpec(tankBounds),
              ),
          },
          text(c.lightPoolPreset),
        ),
        waterLights.length > 0 &&
          h(
            'button',
            {
              type: 'button',
              disabled,
              onClick: () => apply({ ...light, waterLights: [] }),
            },
            text(c.lightClearWater),
          ),
      ),
      waterLights.length > 0 &&
        h(
          'div',
          { class: 'liquid-water-lights-list' },
          waterLights.map((item, idx) =>
            h(
              'button',
              {
                key: item.id,
                type: 'button',
                class: 'liquid-water-light-chip',
                disabled,
                title: text(c.lightClearWater),
                onClick: () => removeWaterLight(item.id),
              },
              h('span', {
                class: 'liquid-water-light-dot',
                style: `background:${swatchHexFor(item.colorLinear)}`,
                'aria-hidden': true,
              }),
              h('span', null, `${item.kind === 'neon' ? 'Néon' : 'LED'} ${idx + 1} ×`),
            ),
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
            apply({
              ...light,
              sun: { ...sun, [slider.key]: Number((event.currentTarget as HTMLInputElement).value) },
            });
          },
        }),
      );
    }),
  );
}
