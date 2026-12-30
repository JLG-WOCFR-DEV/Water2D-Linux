import type { PassTiming } from './api';

/** Sorted copy's value at `share` of the way (nearest rank); null without values. */
export function quantile(values: readonly number[], share: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))];
}

export const PASS_FAMILIES = [
  'pressure',
  'transfer',
  'density',
  'solver',
  'surface',
  'picture',
  'spray',
  'light',
  'finish',
] as const;
export type PassFamily = (typeof PASS_FAMILIES)[number];

/** Which part of the work a timed pass belongs to, from its label (ApicSim3d.ts, WaterRenderer.ts). */
export function passFamily(label: string): PassFamily {
  if (label.startsWith('render.')) {
    if (/composite|views|tap/.test(label)) return 'picture';
    if (/density volume/.test(label)) return 'surface';
    if (/jet|foam|bubble|splash|beads/.test(label)) return 'spray';
    if (/caustic|sun|light/.test(label)) return 'light';
    return 'finish';
  }
  if (/^mg\.|^cg|pcg|pressure|project/i.test(label)) return 'pressure';
  if (/density|shift/i.test(label)) return 'density';
  if (/p2g|g2p|^bin|^scan|^scatter/i.test(label)) return 'transfer';
  return 'solver';
}
/** Milliseconds of each family, the longest first. */
export function byFamily(passes: readonly PassTiming[]): readonly { family: PassFamily; ms: number }[] {
  const sums = new Map<PassFamily, number>();
  for (const { name, ms } of passes) sums.set(passFamily(name), (sums.get(passFamily(name)) ?? 0) + ms);
  return [...sums].map(([family, ms]) => ({ family, ms })).sort((a, b) => b.ms - a.ms);
}
