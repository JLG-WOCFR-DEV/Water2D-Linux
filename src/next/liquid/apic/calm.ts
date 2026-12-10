// O3 (10 December): water left alone settles. The solver has no viscosity in water and FLIP keeps the particles' own
// velocity history; the once-per-quantum density projection then feeds the slosh a little energy, so a tank stirred once
// could still wobble a minute later (journal/lobovsky.md: 0.059 J after 40 s on one stir in four). The user asked for
// water that comes to rest after a while without interaction, "even if it cheats a little": once nothing has acted on
// the water for CALM_AFTER_SECONDS (no gesture, pour, jet, wave-maker, shake, rotation, held object or moving wall), the
// FLIP share fades to pure APIC and a velocity damping ramps in over CALM_RAMP_SECONDS. The water still flows where
// gravity drives it (two branches still level out, at a few centimetres per second), it only stops sloshing. Any
// interaction resets the clock and the water is fully live again at once.
//
// The clock is counted in solver ticks from the last action, journaled with the rewind checkpoints, and the factors
// are evaluated per quantum, so that a rewind replays the same bits whatever the batch sizes.

/** Seconds without any action before the water starts to calm. */
export const CALM_AFTER_SECONDS = 12;
/** Seconds over which the damping grows from nothing to its full rate. */
export const CALM_RAMP_SECONDS = 8;
/** Full velocity damping rate (1/s): velocities fall by e in half a second once fully calm. */
export const CALM_RATE_PER_SECOND = 2;

/** O3 expert mode: the calm's three constants, and whether it runs at all. */
export interface CalmSettings {
  readonly enabled: boolean;
  readonly afterSeconds: number;
  readonly rampSeconds: number;
  readonly ratePerSecond: number;
}

export interface CalmFactors {
  /** Share of the velocity kept per substep (1: no damping). */
  readonly keep: number;
  /** Scale on the FLIP ratios (1: untouched, 0: pure APIC). */
  readonly flipScale: number;
  /** Calm amount in [0, 1]: 0 live, 1 fully calm. */
  readonly amount: number;
}

export const LIVE: CalmFactors = Object.freeze({ keep: 1, flipScale: 1, amount: 0 });

/** The calm of a quantum, from the ticks elapsed since the last action. */
export function calmFactors(
  idleTicks: number,
  quantumSeconds: number,
  substepSeconds: number,
  settings: Omit<CalmSettings, 'enabled'> = {
    afterSeconds: CALM_AFTER_SECONDS,
    rampSeconds: CALM_RAMP_SECONDS,
    ratePerSecond: CALM_RATE_PER_SECOND,
  },
): CalmFactors {
  const idle = idleTicks * quantumSeconds;
  const amount = Math.min(1, Math.max(0, (idle - settings.afterSeconds) / settings.rampSeconds));
  if (amount === 0) return LIVE;
  // Smoothstep: no kink in the water's motion where the damping starts or reaches its rate.
  const eased = amount * amount * (3 - 2 * amount);
  return {
    keep: Math.exp(-settings.ratePerSecond * eased * substepSeconds),
    flipScale: 1 - eased,
    amount: eased,
  };
}
