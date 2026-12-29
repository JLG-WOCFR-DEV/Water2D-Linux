import {
  LIQUID_LIMITS,
  SIM_QUANTUM_SECONDS,
  type LiquidCapability,
  type PlaybackRate,
  type TimeControl,
} from '../../liquid/api';
import type { Locale } from '../../params/types';
import type { Moment } from '../../liquid/moments';
import { timeCopy } from '../../ui/copy';

export function formatSimTime(seconds: number, locale: Locale): string {
  const value = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const tenths = Math.round(value * 10);
  if (tenths < 600) return `${(tenths / 10).toFixed(1).replace('.', locale === 'fr' ? ',' : '.')} s`;
  const whole = Math.round(value);
  return `${Math.floor(whole / 60)} min ${String(whole % 60).padStart(2, '0')} s`;
}

const rateNames = { 1: 'normalSpeed', 0.5: 'halfSpeed', 0.25: 'quarterSpeed', 0.1: 'tenthSpeed' } as const;
export function rateLabel(rate: PlaybackRate): string {
  return { 1: '×1', 0.5: '×½', 0.25: '×¼', 0.1: '×⅒' }[rate];
}
export function rateAccessibleName(rate: PlaybackRate, locale: Locale): string {
  return timeCopy[rateNames[rate]][locale];
}

export type TimeShortcut = 'toggle' | 'step' | 'step-back' | 'rate-down' | 'rate-up';
export function timeShortcut(key: string, focusInField: boolean): TimeShortcut | null {
  if (focusInField) return null;
  if (key === ' ' || key === 'Spacebar') return 'toggle';
  if (key === '.') return 'step';
  if (key === ',') return 'step-back';
  if (key === '-') return 'rate-down';
  return key === '+' || key === '=' ? 'rate-up' : null;
}

/** The range runs from -available to 0. Never request a partial or unavailable quantum. */
export function rewindTarget(available: number, sliderValue: number, quantum = SIM_QUANTUM_SECONDS): number {
  if (!Number.isFinite(available) || !Number.isFinite(sliderValue)) return 0;
  const maximumTicks = Math.floor(
    Math.min(LIQUID_LIMITS.rewindMaxSeconds, Math.max(0, available)) / quantum + 1e-9,
  );
  const ticks = Math.min(maximumTicks, Math.max(0, Math.round(-sliderValue / quantum)));
  return ticks * quantum;
}

/** A return to a mark lands this long before it: the object still in the air, the water still under the rim. */
const MARK_LEAD_SECONDS = 0.15;
export function momentTarget(moment: Moment, now: number, available: number, quantum: number): number {
  return rewindTarget(available, moment.seconds - MARK_LEAD_SECONDS - now, quantum);
}
/** Side of a mark, in pixels: `.time-bar-mark` in timeBar.css. */
const MARK_PIXELS = 24;
/** Room a mark takes, as a share of what it runs over on a strip this wide: the strip less the mark itself. More than 1: only one fits. */
export function markRoom(stripPixels: number): number {
  return stripPixels > 2 * MARK_PIXELS ? MARK_PIXELS / (stripPixels - MARK_PIXELS) : 2;
}
/**
 * Where the marks stand on the bar, 0 (the oldest instant) to 1 (now), newest first. An object let go and its impact are
 * a fraction of a second apart: the older one is moved back just enough for both to be seen and touched. The oldest are
 * left out when the strip is full.
 */
export function timeMarks(
  moments: readonly Moment[],
  now: number,
  available: number,
  room: number,
): { readonly moment: Moment; readonly place: number }[] {
  const out: { moment: Moment; place: number }[] = [];
  if (available <= 0) return out;
  let limit = 1;
  for (const moment of [...moments].reverse()) {
    const ago = now - moment.seconds;
    if (ago < 0 || ago > available) continue;
    const place = Math.min(limit, 1 - ago / available);
    if (place < -1e-6) break;
    out.push({ moment, place: Math.max(0, place) });
    limit = place - room;
  }
  return out;
}

export function timeControls(capabilities: readonly LiquidCapability[], time: TimeControl, ready = true) {
  const rewindVisible = capabilities.includes('rewind');
  const quantum = time.quantumSeconds ?? SIM_QUANTUM_SECONDS;
  const available = rewindTarget(time.rewindAvailableSeconds, -LIQUID_LIMITS.rewindMaxSeconds, quantum);
  return {
    quantum,
    rewindVisible,
    available,
    stepEnabled: ready && time.paused,
    stepBackEnabled: ready && rewindVisible && available >= quantum,
    scrubEnabled: ready && rewindVisible && available > 0,
  };
}

export interface TimeSnapshot extends TimeControl {
  readonly simSeconds: number;
}
export function timeAnnouncement(previous: TimeSnapshot, next: TimeSnapshot, locale: Locale): string | null {
  const parts: string[] = [];
  if (previous.paused !== next.paused) parts.push(timeCopy[next.paused ? 'paused' : 'playing'][locale]);
  if (previous.rate !== next.rate)
    parts.push(timeCopy.rateAnnouncement[locale].replace('{rate}', rateLabel(next.rate)));
  const quantum = next.quantumSeconds ?? SIM_QUANTUM_SECONDS;
  if (next.simSeconds < previous.simSeconds - quantum / 2) {
    const seconds = previous.simSeconds - next.simSeconds;
    parts.push(
      seconds < quantum * 1.5
        ? `${timeCopy.stepBack[locale]}.`
        : timeCopy.rewindAnnouncement[locale].replace('{time}', formatSimTime(seconds, locale)),
    );
  }
  return parts.length ? parts.join(' ') : null;
}
