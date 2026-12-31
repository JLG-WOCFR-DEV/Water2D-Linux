import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  DEFAULT_LIGHT,
  MAX_WATER_LIGHTS,
  type LightSpec,
  type RoomAmbiance,
  type WaterLightSpec,
} from '../liquid/api';
import type { Vec3 } from '../contracts/common';
import type { I18n } from '../params/types';
import type { SceneDoc4 } from '../scene-v2/types';
import { liquidWorkshopCopy as c } from './copy';
import { Icon } from './primitives';
import { MenuCloseButton } from './menuClose';
import { say } from './state';
import { deferred } from './deferred';
import type { LightPanelProps } from './LightPanel';
import type { AtmosphereId } from './atmosphere';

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
    id: 'lowsun',
    ambiance: 'day' as RoomAmbiance,
    roomLamp: false,
    // Through the panorama's window: water and glass on the desk shine towards the camera.
    sun: { azimuthDeg: 345, elevationDeg: 24, colorTemperatureK: 4300, intensity: 0.7 },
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
  lowsun: c.lightLowSun,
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

/** The inside of a desk aquarium's glass (`world.glassColliderIds`), whose tank bounds are the whole tray; else the tank's. */
export function litWaterBounds(scene: Pick<SceneDoc4, 'tank' | 'world' | 'colliders'>): {
  readonly min: Vec3;
  readonly max: Vec3;
} {
  const ids = new Set(scene.world.glassColliderIds ?? []),
    min = [...scene.tank.bounds.min],
    max = [...scene.tank.bounds.max];
  for (const { id, shape, transform } of scene.colliders) {
    if (!ids.has(id) || shape.kind !== 'box') continue;
    // A wall is thin along the axis it closes.
    const axis = shape.halfExtentMetres[0] < shape.halfExtentMetres[2] ? 0 : 2,
      centre = transform.position[axis],
      half = shape.halfExtentMetres[axis];
    if (centre < 0) min[axis] = Math.max(min[axis], centre + half);
    else max[axis] = Math.min(max[axis], centre - half);
    max[1] = Math.min(max[1], transform.position[1] + shape.halfExtentMetres[1]);
  }
  return { min: min as unknown as Vec3, max: max as unknown as Vec3 };
}

const NEON_BLUE: Vec3 = [0, 0.24, 1];
/** The tubes of a desk aquarium are as thin as straws (m). */
export const STRAW_RADIUS = 0.0025;

/**
 * Night in a desk aquarium: electric blue neons thin as straws along the foot and the corners of the back pane, whose
 * light the glass carries to its edges.
 */
export function aquariumNightLightSpec(water: { readonly min: Vec3; readonly max: Vec3 }): LightSpec {
  const { min, max } = water,
    night = LIGHT_PRESETS.find((item) => item.id === 'night')!,
    fromGlass = 0.006;
  const tube = (id: string, from: Vec3, to: Vec3, intensity: number): WaterLightSpec => {
    const across = to.map((v, i) => v - from[i]),
      length = Math.hypot(...across);
    return {
      id: `aquarium-${id}`,
      kind: 'neon',
      positionMetres: from.map((v, i) => 0.5 * (v + to[i])) as unknown as Vec3,
      axisMetres: across.map((v) => v / length) as unknown as Vec3,
      sizeMetres: 0.5 * length,
      radiusMetres: STRAW_RADIUS,
      colorLinear: NEON_BLUE,
      intensity,
    };
  };
  const left = min[0] + fromGlass,
    right = max[0] - fromGlass,
    foot = min[1] + fromGlass,
    top = max[1] - fromGlass,
    z = min[2] + fromGlass;
  return {
    sun: { ...night.sun },
    spot: null,
    ambiance: 'night',
    roomLamp: false,
    waterLights: [
      tube('foot', [left + 0.004, foot, z], [right - 0.004, foot, z], 0.6),
      tube('left', [left, foot + 0.004, z], [left, top, z], 0.35),
      tube('right', [right, foot + 0.004, z], [right, top, z], 0.35),
    ],
  };
}

/** A preset over the light as it is. Night in a desk aquarium comes with its lamps, day puts them out; lamps chosen by hand
 * stay. `aquarium`: the water's box in one, else null. */
export function presetLight(
  preset: (typeof LIGHT_PRESETS)[number],
  light: LightSpec,
  aquarium: { readonly min: Vec3; readonly max: Vec3 } | null,
): LightSpec {
  const lamps = light.waterLights ?? [],
    own = lamps.some((item) => !item.id.startsWith('aquarium-'));
  if (aquarium && !own && preset.id === 'night') return aquariumNightLightSpec(aquarium);
  return {
    ...light,
    waterLights: own ? lamps : [],
    sun: { ...preset.sun },
    ambiance: preset.ambiance,
    roomLamp: preset.roomLamp,
  };
}

/** The light a scene opens with: its lamps in the night pool, the low sun a desk aquarium's glass and puddles shine in. */
export function openingLight(scene: Pick<SceneDoc4, 'id' | 'tank' | 'world' | 'colliders'>): LightSpec {
  if (scene.id === 'piscine-nuit') return nightPoolLightSpec(scene.tank.bounds);
  // K7: glowing water opens in the dark, not even a lamp in the room.
  if (scene.world.glow) {
    const { sun } = LIGHT_PRESETS.find((item) => item.id === 'night')!;
    return { sun: { ...sun }, spot: null, ambiance: 'night', roomLamp: false, waterLights: [] };
  }
  const sun = scene.world.glassColliderIds?.length
    ? LIGHT_PRESETS.find((item) => item.id === 'lowsun')!.sun
    : DEFAULT_LIGHT.sun;
  return { sun: { ...sun }, spot: null, ambiance: 'day', roomLamp: false, waterLights: [] };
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
  /** Where the lamps go: the water's box (`litWaterBounds`). */
  readonly tankBounds?: { readonly min: Vec3; readonly max: Vec3 };
  /** A desk aquarium: night lights its lamps, which its panes carry to their edges. */
  readonly aquarium?: boolean;
  /** The tank a lamp can hang over; omitted where the light in the water is not drawn (round bowl, desk). */
  readonly lampTank?: { readonly min: Vec3; readonly max: Vec3 };
  readonly disabled: boolean;
  /** The menu is open and the experience ready, where a laser can be lit: it may soon be asked for. */
  readonly onOpened?: () => void;
  /** Applies a full LightSpec (sun + day/night ambiance + underwater neons/LEDs); false when refused. */
  readonly apply: (light: LightSpec) => boolean;
  /** The sun walks across the sky by itself; the visitor's hand on it stops it. */
  readonly dayCycle?: boolean;
  readonly onDayCycle?: (on: boolean) => void;
  /** Lot 5: light, rain and sounds chosen together; null: the experience as it opens. */
  readonly atmosphere?: AtmosphereId | null;
  readonly onAtmosphere?: (id: AtmosphereId | null) => void;
}

const LightPanel = deferred<LightPanelProps>(() => import('./LightPanel').then((module) => module.default));

/** « Lumière »: day/night room presets, underwater neons & coloured LEDs, and live sun sliders. */
export function LightMenu(props: LightMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null),
    [opened, setOpened] = useState(false);
  useEffect(() => {
    if (opened && !props.disabled && props.lampTank) props.onOpened?.();
  }, [opened, props.disabled]);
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
      h(LightPanel, { ...props, active: !props.disabled || opened }),
      h(MenuCloseButton, null),
    ),
  );
}
