import { FLUME_PULSES } from '../content/scenes/flumeScene';
import type { Vec3 } from '../contracts/common';
import type { PlaybackRate, WaveMakerPulseSpec } from '../liquid/api';

const OPENING_TICK_SECONDS = 1 / 120;

/**
 * A1: what an experience does by itself in its first seconds, so that it shows its phenomenon before any gesture.
 * Each action is a solver command at a fixed simulation time (`tick` counts 1/120 s), never at a wall-clock time: the
 * opening is the same on every machine and at every frame rate, and the rewind journal replays it like a gesture.
 * Presentation choices, checked on the captures of A1.
 */
export interface OpeningImpulse {
  readonly tick: number;
  readonly kind: 'impulse';
  readonly centerMetres: Vec3;
  readonly radiusMetres: number;
  readonly deltaVelocityMPerSecond: Vec3;
}
/** One stroke of the piston, which goes back to the wall by itself (`holdSeconds`). */
export interface OpeningStroke {
  readonly tick: number;
  readonly kind: 'piston';
  readonly pulse: WaveMakerPulseSpec;
}
export type OpeningAction = OpeningImpulse | OpeningStroke;

/** A wave pushed from the left wall of the product tank (water 18 cm deep), like the « Vagues » button, gentler. */
const wave = (tick: number, speed: number): OpeningImpulse[] =>
  [-0.12, 0, 0.12].map((z) => ({
    tick,
    kind: 'impulse',
    centerMetres: [-0.26, 0.108, z],
    radiusMetres: 0.108,
    deltaVelocityMPerSecond: [speed, 0, 0],
  }));
/** A drop falling on the surface at (x, z): a ring of ripples, and caustics that move on the floor. */
const drop = (tick: number, x: number, z: number): OpeningImpulse => ({
  tick,
  kind: 'impulse',
  centerMetres: [x, 0.17, z],
  radiusMetres: 0.035,
  deltaVelocityMPerSecond: [0, -0.9, 0],
});

export const OPENINGS: Readonly<Record<string, readonly OpeningAction[]>> = {
  // The free workshop: one wave crosses the tank and comes back.
  atelier: wave(36, 0.7),
  vagues: wave(36, 0.7),
  // The duck rides a small wave.
  canard: wave(36, 0.5),
  // Three drops: rings on the surface, light dancing on the floor (caustics), the disc of the outside wobbling (Snell).
  // Drops until two seconds, so that rings still cross the tank at three.
  'soleil-caustiques': [
    drop(24, -0.12, -0.05),
    drop(96, 0.1, 0.06),
    drop(168, 0, -0.02),
    drop(240, -0.06, 0.08),
  ],
  'fenetre-snell': [drop(24, -0.08, 0.04), drop(120, 0.09, -0.05), drop(216, -0.02, -0.06)],
  // Two opposite currents under the inks: the colours stretch and begin to curl.
  encre: [
    {
      tick: 30,
      kind: 'impulse',
      centerMetres: [-0.06, 0.14, -0.03],
      radiusMetres: 0.06,
      deltaVelocityMPerSecond: [0, 0, 0.7],
    },
    {
      tick: 30,
      kind: 'impulse',
      centerMetres: [0.06, 0.14, 0.03],
      radiusMetres: 0.06,
      deltaVelocityMPerSecond: [0, 0, -0.7],
    },
  ],
  // A push up from below breaks the oil layer into drops, which then rise and gather again.
  vinaigrette: [
    {
      tick: 24,
      kind: 'impulse',
      centerMetres: [0, 0.07, 0],
      radiusMetres: 0.09,
      deltaVelocityMPerSecond: [0, 0.9, 0],
    },
  ],
  // A splash: foam on the surface and bubbles under it.
  'ecume-bulles': [
    {
      tick: 24,
      kind: 'impulse',
      centerMetres: [-0.05, 0.16, 0],
      radiusMetres: 0.06,
      deltaVelocityMPerSecond: [0.4, -1.2, 0],
    },
    {
      tick: 48,
      kind: 'impulse',
      centerMetres: [0.08, 0.16, 0.04],
      radiusMetres: 0.05,
      deltaVelocityMPerSecond: [-0.4, -1.1, 0],
    },
  ],
  // A small hump leaves the piston end of the canal; the big one is the visitor's (« Un coup »).
  'vague-solitaire': [
    {
      tick: 120,
      kind: 'impulse',
      centerMetres: [0.05, 0.03, 0],
      radiusMetres: 0.04,
      deltaVelocityMPerSecond: [1.4, 0, 0],
    },
  ],
  // The same small hump on the beach canal: it runs up the slope, far below the top of the beach.
  plage: [
    {
      tick: 60,
      kind: 'impulse',
      centerMetres: [0.06, 0.04, 0],
      radiusMetres: 0.04,
      deltaVelocityMPerSecond: [1, 0, 0],
    },
  ],
  // The first wave breaks on the bar; the visitor sends the next ones.
  'canal-essai': [{ tick: 60, kind: 'piston', pulse: FLUME_PULSES.medium }],
  // A wave from one side of the island's 32 cm tank (5.5 cm of water): it wraps round the island.
  ile: [-0.08, 0, 0.08].map((z) => ({
    tick: 36,
    kind: 'impulse',
    centerMetres: [-0.135, 0.03, z],
    radiusMetres: 0.035,
    deltaVelocityMPerSecond: [0.7, 0, 0],
  })),
  // Night LED pool: a gentle ripple makes the coloured submerged LEDs & neons shimmer right away.
  'piscine-nuit': [
    {
      tick: 24,
      kind: 'impulse',
      centerMetres: [0, 0.16, 0],
      radiusMetres: 0.06,
      deltaVelocityMPerSecond: [0.22, -0.55, 0.14],
    },
  ],
};

/**
 * Experiences left still on purpose, and why (the A1 bench reports them as exceptions, not failures).
 * The others either move by themselves (jets, rotation, fields, piston, dam, salt) or have an opening above.
 */
export const STILL_ON_PURPOSE: Readonly<Record<string, string>> = {
  calme: 'Le bac au repos : le titre promet une eau immobile.',
  'bocal-rond': 'Bocal rond : pencher le bocal est le geste du visiteur.',
  'mer-lumineuse':
    'La mer qui s’allume : elle ouvre sur l’eau noire, la lumière naît sous le doigt du visiteur (play/invitations.ts).',
  'lacher-balle': 'Lâcher une balle : le lâcher est le geste du visiteur.',
  'bois-pierre': 'Bois et pierre : « Devinez avant d’essayer », une ouverture répondrait à sa place.',
  'grand-splash': 'Grand splash : l’impact est le geste du visiteur.',
  eureka: 'Eurêka : l’eau déborde sous la main du visiteur ; une ouverture la ferait déborder avant lui.',
  'tour-densite':
    'Tour de densité : les trois couches au repos sont le phénomène ; un remous les mélangerait.',
};

/** The opening of an experience (`atelier` for the free workshop), or none: switched off by `?opening=0`, by reduced
 * motion, and on a shared link (the link restores a composition; nothing is added to it). */
export function openingFor(
  key: string,
  options: { readonly disabled?: boolean; readonly reducedMotion?: boolean; readonly shared?: boolean } = {},
): readonly OpeningAction[] {
  if (options.disabled || options.reducedMotion || options.shared) return [];
  return OPENINGS[key] ?? [];
}

/** Le verre d'eau: how fast time runs when the experience opens; the others open at life's speed. */
export const OPENING_RATES: Readonly<Record<string, PlaybackRate>> = { 'verre-eau': 0.25 };

/** Last tick of an opening (0 without one). */
export const openingEnd = (actions: readonly OpeningAction[]): number =>
  actions.reduce((last, action) => Math.max(last, action.tick), 0);

/**
 * How a frame's `quanta`, starting at `completedTicks`, are cut so that each pending action (sorted by tick) reaches
 * the solver at its tick: run `quanta`, then apply `actions` (they apply at the start of the next quantum), and so on.
 * Actions whose tick has already passed apply at once. The parts add up to `quanta`.
 */
export function planBatch(
  completedTicks: number,
  quanta: number,
  pending: readonly OpeningAction[],
  /** The actions count in 1/120 s; at 1/60 s they used to come twice as late (High, Ultra). */
  quantumSeconds = OPENING_TICK_SECONDS,
): {
  readonly parts: readonly { readonly quanta: number; readonly actions: readonly OpeningAction[] }[];
  readonly rest: readonly OpeningAction[];
} {
  const parts: { quanta: number; actions: OpeningAction[] }[] = [];
  const due = (action: OpeningAction) => Math.round((action.tick * OPENING_TICK_SECONDS) / quantumSeconds);
  let tick = completedTicks,
    left = quanta,
    index = 0;
  while (index < pending.length && due(pending[index]) < tick + left) {
    const head = Math.max(0, due(pending[index]) - tick),
      actions: OpeningAction[] = [];
    tick += head;
    left -= head;
    while (index < pending.length && due(pending[index]) <= tick) actions.push(pending[index++]);
    parts.push({ quanta: head, actions });
  }
  if (left > 0) parts.push({ quanta: left, actions: [] });
  return { parts, rest: pending.slice(index) };
}
