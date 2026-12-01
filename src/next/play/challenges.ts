import catalog from '../content/challenges.json';
import { validateChallenges, type ChallengeDef } from '../content/schema';
import type { ObjectiveReading } from '../liquid/api';

/**
 * P13 « Défis »: the authored catalogue (`challenges.json`, measured by Codex) and the pure rules of an attempt. The
 * engine gives instantaneous readings (`evaluate` / `subscribeObjective`); the attempt keeps the best of them, by
 * simulated tick, so that a rewind forgets what came after the instant it returns to.
 */
let loaded: readonly ChallengeDef[] | null = null;
export function loadChallenges(): readonly ChallengeDef[] {
  if (loaded) return loaded;
  const result = validateChallenges(catalog);
  if (!result.ok) throw new Error(`Invalid challenges content: ${result.detail}`);
  return (loaded = result.value);
}
export const challengesFor = (sceneId: string, all: readonly ChallengeDef[] = loadChallenges()) =>
  all.filter((challenge) => challenge.scene === sceneId);

/** One reading of the attempt: its tick and value (null: nothing measured, e.g. an empty region for a height). */
export interface Sample {
  readonly tick: number;
  readonly value: number | null;
}
/** Keeps the samples up to the current tick: a rewind drops the future, the replay measures it again. */
export function keepUntil(samples: readonly Sample[], tick: number): Sample[] {
  return samples.filter((sample) => sample.tick <= tick);
}
/** The best value of the attempt for its comparison; null before any measured value. */
export function bestOf(samples: readonly Sample[], comparison: ChallengeDef['comparison']): number | null {
  let best: number | null = null;
  for (const { value } of samples) {
    if (value === null || !Number.isFinite(value)) continue;
    if (best === null || (comparison === 'at-least' ? value > best : value < best)) best = value;
  }
  return best;
}
/** Stars earned by a value: 0 to 3. A presence objective is one success: all three stars at once. */
export function starsFor(challenge: ChallengeDef, value: number | null): 0 | 1 | 2 | 3 {
  if (value === null) return 0;
  if (challenge.objective.kind === 'body-in-region') return value >= 1 ? 3 : 0;
  const reached = challenge.stars.filter((threshold) =>
    challenge.comparison === 'at-least' ? value >= threshold : value <= threshold,
  ).length;
  return reached as 0 | 1 | 2 | 3;
}
/** Gauge fill, 0 to 1: how far the value is from nothing to the third star (presence: all or nothing). */
export function progressOf(challenge: ChallengeDef, value: number | null, start: number | null): number {
  if (value === null) return 0;
  if (challenge.objective.kind === 'body-in-region') return value >= 1 ? 1 : 0;
  const goal = challenge.stars[2],
    from = start ?? (challenge.comparison === 'at-least' ? Math.min(0, value) : Math.max(goal * 2, value));
  const span = goal - from;
  return Math.abs(span) < 1e-12 ? 1 : Math.max(0, Math.min(1, (value - from) / span));
}
/** A reading as a child reads it: centimetres for heights, millilitres or litres for volumes. */
export function formatValue(
  kind: ObjectiveReading['kind'],
  value: number | null,
  locale: 'fr' | 'en',
): string {
  if (value === null) return '—';
  const number = (n: number, digits: number) =>
    n.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    });
  if (kind === 'max-height') return `${number(value * 100, 1)} cm`;
  if (kind === 'body-in-region')
    return value >= 1 ? (locale === 'fr' ? 'oui' : 'yes') : locale === 'fr' ? 'pas encore' : 'not yet';
  return value < 1 ? `${number(value * 1000, 0)} mL` : `${number(value, 2)} L`;
}
