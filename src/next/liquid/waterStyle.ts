import type { Vec3 } from '../contracts/common';

/**
 * Three waters, three foams (29 December; sources in docs/refonte-2026-10/journal/mousses-2026-12.md).
 * - tap: bubbles merge on touching, so they are few and large, and the foam is soon gone.
 * - sea: salt keeps them from merging (from 0.175 mol/L; the sea holds 0.5): many fine ones, a whiter foam, half as long again.
 * - bath: a surfactant holds the films. Nothing bursts by itself: the foam piles up, drains, and its bubbles grow.
 */
export type FoamKind = 'tap' | 'sea' | 'bath';
export const FOAM_KINDS: readonly FoamKind[] = ['tap', 'sea', 'bath']; // the shaders' numbers (water/08-splashes.wgsl)
/**
 * tap, sea: decay time of the foam a breaking wave leaves (Monahan & Zietlow 1969, laboratory). bath: the clock of its
 * ageing, not a decay time; the height left after t is (1 + t / 60 s)^-0.115, `bathFoamLeft`.
 */
export const FOAM_SECONDS: Readonly<Record<FoamKind, number>> = { tap: 2.54, sea: 3.85, bath: 60 };
/**
 * Height left of a bath foam after so many seconds. Fitted on patent US 5,336,446, table I, 4e-4 of active matter, mean of the
 * six compositions measured throughout: 88.7, 79.2, 68.8 and 64.5 mm after 1, 5, 15 and 30 minutes.
 */
export const bathFoamLeft = (seconds: number): number => (1 + seconds / FOAM_SECONDS.bath) ** -0.115;
/** Experiences set at sea; the others are filled at the tap. */
const SEA_SCENES: ReadonlySet<string> = new Set(['crique', 'souffleur', 'plage', 'ile', 'marees', 'mer-lumineuse']);
/** The foam of an experience when the visitor has not picked one: that of the sea there, and in water given the sea's look. */
export const foamKindOf = (sceneId: string, look: string): FoamKind =>
  look === 'sea' || SEA_SCENES.has(sceneId) ? 'sea' : 'tap';

/**
 * What the visitor changes in the look of the water, its foam, its bubbles and its drops (28 December, after the control
 * panel of Intertidal by jeantimex, MIT: the same ideas, written anew for this renderer). Drawing only: the solver never
 * reads it. 1 everywhere is the water of the experience, bit for bit.
 */
export interface WaterStyle {
  /** Colour of the water in the mass, `#rrggbb`; null: that of the chosen look. */
  readonly colour: string | null;
  /** Which water foams; null: that of the experience (`foamKindOf`). */
  readonly foamKind: FoamKind | null;
  /** 0 cloudy, 1 as the look has it, 2 as clear as glass. */
  readonly clarity: number;
  readonly reflections: number;
  readonly ripples: number;
  readonly foam: number;
  readonly foamOpacity: number;
  readonly foamSize: number;
  readonly foamLife: number;
  readonly foamGathering: number;
  readonly bubbles: number;
  readonly bubbleRise: number;
  readonly spray: number;
  readonly dropSize: number;
}
export type WaterStyleAmount = Exclude<keyof WaterStyle, 'colour' | 'foamKind'>;

export const DEFAULT_WATER_STYLE: WaterStyle = {
  colour: null,
  foamKind: null,
  clarity: 1,
  reflections: 1,
  ripples: 1,
  foam: 1,
  foamOpacity: 1,
  foamSize: 1,
  foamLife: 1,
  foamGathering: 1,
  bubbles: 1,
  bubbleRise: 1,
  spray: 1,
  dropSize: 1,
};
export const WATER_STYLE_LIMITS: Readonly<
  Record<WaterStyleAmount, { readonly min: number; readonly max: number }>
> = {
  clarity: { min: 0, max: 2 },
  reflections: { min: 0, max: 2 },
  ripples: { min: 0, max: 3 },
  foam: { min: 0, max: 3 },
  foamOpacity: { min: 0, max: 3 },
  foamSize: { min: 0.4, max: 2 },
  foamLife: { min: 0.2, max: 4 },
  foamGathering: { min: 0, max: 4 },
  bubbles: { min: 0, max: 3 },
  bubbleRise: { min: 0.2, max: 3 },
  spray: { min: 0, max: 4 },
  dropSize: { min: 0.4, max: 2.5 },
};
const AMOUNTS = Object.keys(WATER_STYLE_LIMITS) as WaterStyleAmount[];

/** The style with a change applied; a number out of its range is brought back into it, anything unreadable is ignored. */
export function styledWater(style: WaterStyle, patch: Partial<WaterStyle>): WaterStyle {
  const next: { -readonly [K in keyof WaterStyle]: WaterStyle[K] } = { ...style };
  if (patch.colour === null) next.colour = null;
  else if (patch.colour !== undefined && /^#[0-9a-f]{6}$/i.test(patch.colour)) next.colour = patch.colour;
  if (patch.foamKind === null || (patch.foamKind && FOAM_KINDS.includes(patch.foamKind)))
    next.foamKind = patch.foamKind;
  for (const key of AMOUNTS) {
    const value = patch[key],
      { min, max } = WATER_STYLE_LIMITS[key];
    if (value !== undefined && Number.isFinite(value)) next[key] = Math.min(max, Math.max(min, value));
  }
  return next;
}
export const isDefaultStyle = (style: WaterStyle): boolean =>
  style.colour === null && style.foamKind === null && AMOUNTS.every((key) => style[key] === 1);

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
export const linearColour = (hex: string): Vec3 =>
  [1, 3, 5].map((at) => linear(parseInt(hex.slice(at, at + 2), 16) / 255)) as unknown as Vec3;

export interface WaterOptics {
  /** Absorption per metre. */
  readonly absorb: readonly number[];
  /** Colour the suspended matter sends back, and its strength. */
  readonly scatter: readonly number[];
}
/** White light takes the picked colour after this much water (m): about the depth of the tanks. */
const COLOUR_DEPTH = 0.22;
/** The darkest channel still lets this share through, or a pure red would turn everything behind the water black. */
const COLOUR_FLOOR = 0.03;
/** What clouds a water whose look has no colour of its own to send back. */
const CLOUD: Vec3 = [0.05, 0.2, 0.22];
const CLOUDED = 0.75;

/**
 * Absorption and scattering of a look once styled. A picked colour is what is left of white light after COLOUR_DEPTH of
 * water (Beer-Lambert), so a thin sheet stays clear and the mass takes the colour. Clarity divides or multiplies the
 * way light gets by ten at most.
 */
export function styledOptics(look: WaterOptics, style: WaterStyle): WaterOptics {
  if (style.colour === null && style.clarity === 1) return look;
  let { absorb, scatter } = look;
  if (style.colour !== null) {
    const picked = linearColour(style.colour);
    absorb = picked.map((share) => -Math.log(COLOUR_FLOOR + (1 - COLOUR_FLOOR) * share) / COLOUR_DEPTH);
    scatter = [...picked.map((share) => 0.45 * share), Math.max(look.scatter[3], 0.35)];
  }
  const thinning = 10 ** (1 - style.clarity),
    cloudy = Math.max(0, 1 - style.clarity),
    clear = Math.max(0, style.clarity - 1),
    own = scatter[3] > 0,
    strength = own ? scatter[3] : 0;
  return {
    absorb: absorb.map((value) => value * thinning + 3 * cloudy),
    scatter: [
      ...(own ? scatter.slice(0, 3) : CLOUD),
      (strength + (CLOUDED - strength) * cloudy) * (1 - 0.85 * clear),
    ],
  };
}
