import type { ChallengeDef } from '../src/next/content/schema';
export function scoreRun(
  goal: ChallengeDef,
  raw: unknown,
  options: { counts: number; mode: string },
): {
  best: { tick: number; value: number | null };
  stars: number;
  reachedAtTick: (number | null)[];
  passed: boolean;
  thresholdsRescored: boolean;
  measuredThresholds: readonly number[];
  protocol: { ticks: number; action: string };
};
