import { describe, expect, it } from 'vitest';
import { LIQUID_LIMITS, PLAYBACK_RATES, SIM_QUANTUM_SECONDS } from '../src/next/liquid/api';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import {
  formatSimTime,
  rateAccessibleName,
  rateLabel,
  rewindTarget,
  timeAnnouncement,
  timeControls,
  timeShortcut,
  type TimeSnapshot,
} from '../src/next/tools/time/timeModel';

const snapshot = (patch: Partial<TimeSnapshot> = {}): TimeSnapshot => ({
  paused: false,
  rate: 1,
  rewindAvailableSeconds: 3,
  simSeconds: 3,
  ...patch,
});
function readyFake() {
  const queue: (() => void)[] = [];
  const fake = createLiquidRuntimeFake({ schedule: (task) => queue.push(task) });
  while (queue.length) queue.shift()!();
  return fake;
}

describe('time bar pure model (A5 / V2-27)', () => {
  it('formats tenths in FR/EN and whole seconds in minutes with stable carries', () => {
    expect(formatSimTime(12.34, 'fr')).toBe('12,3 s');
    expect(formatSimTime(12.34, 'en')).toBe('12.3 s');
    for (const locale of ['fr', 'en'] as const) {
      expect(formatSimTime(65, locale)).toBe('1 min 05 s');
      expect(formatSimTime(60, locale)).toBe('1 min 00 s');
      expect(formatSimTime(59.99, locale)).toBe('1 min 00 s');
      expect(formatSimTime(119.8, locale)).toBe('2 min 00 s');
      expect(formatSimTime(3605, locale)).toBe('60 min 05 s');
    }
    for (const value of [-1, NaN, Infinity]) expect(formatSimTime(value, 'fr')).toBe('0,0 s');
  });

  it('names every published speed in both languages and uses the prescribed fractional labels', () => {
    expect(PLAYBACK_RATES.map(rateLabel)).toEqual(['×1', '×½', '×¼', '×⅒']);
    expect(PLAYBACK_RATES.map((value) => rateAccessibleName(value, 'fr'))).toEqual([
      'vitesse normale',
      'moitié de la vitesse',
      'quart de la vitesse',
      'dixième de la vitesse',
    ]);
    expect(PLAYBACK_RATES.map((value) => rateAccessibleName(value, 'en'))).toEqual([
      'normal speed',
      'half speed',
      'quarter speed',
      'one tenth speed',
    ]);
  });

  it('maps the time keys only outside fields', () => {
    const cases = [
      [' ', 'toggle'],
      ['Spacebar', 'toggle'],
      ['.', 'step'],
      [',', 'step-back'],
      ['-', 'rate-down'],
      ['+', 'rate-up'],
      ['=', 'rate-up'],
    ] as const;
    for (const [key, action] of cases) {
      expect(timeShortcut(key, false)).toBe(action);
      expect(timeShortcut(key, true)).toBeNull();
    }
    for (const key of ['w', 'ArrowLeft', 'Escape', 'Subtract', 'x'])
      expect(timeShortcut(key, false)).toBeNull();
  });

  it('rounds negative offsets to available whole quanta without crossing either bound', () => {
    expect(rewindTarget(5, -2.001)).toBe(2);
    expect(rewindTarget(5, -20)).toBe(5);
    expect(rewindTarget(20, -20)).toBe(LIQUID_LIMITS.rewindMaxSeconds);
    expect(rewindTarget(2.001, -5)).toBe(2);
    expect(rewindTarget(SIM_QUANTUM_SECONDS / 2, -5)).toBe(0);
    expect(rewindTarget(3, 2)).toBe(0);
    expect(rewindTarget(3, 0)).toBe(0);
    for (const [available, value] of [
      [-1, -2],
      [NaN, -2],
      [Infinity, -2],
      [2, NaN],
      [2, Infinity],
    ])
      expect(rewindTarget(available, value)).toBe(0);
    for (const available of [0, 0.12, 1.234, 10])
      for (const value of [-20, -0.093, 0, 1]) {
        const target = rewindTarget(available, value);
        expect(target).toBeGreaterThanOrEqual(0);
        expect(target).toBeLessThanOrEqual(available);
        expect(target / SIM_QUANTUM_SECONDS).toBeCloseTo(Math.round(target / SIM_QUANTUM_SECONDS), 10);
      }
  });

  it.each([60, 120, 240])('rewinds and announces exactly one solver step at %i Hz', (hz) => {
    const quantum = 1 / hz;
    const time = snapshot({ quantumSeconds: quantum, rewindAvailableSeconds: quantum });
    const controls = timeControls(['rewind'], time);
    expect(controls.stepBackEnabled).toBe(true);
    expect(controls.quantum).toBe(quantum);
    expect(rewindTarget(controls.available, -1, controls.quantum)).toBe(quantum);
    expect(rewindTarget(1, -0.4 * quantum, controls.quantum)).toBe(0);
    const message = timeAnnouncement(time, { ...time, simSeconds: time.simSeconds - quantum }, 'fr');
    expect(message).toBe(
      timeAnnouncement(snapshot(), snapshot({ simSeconds: 3 - SIM_QUANTUM_SECONDS }), 'fr'),
    );
    expect(message).toBeTruthy();
  });

  it('hides all rewind controls without the capability and disables forward stepping while playing', () => {
    expect(timeControls(['bodies', 'waves', 'gravity-vector'], snapshot())).toMatchObject({
      rewindVisible: false,
      stepEnabled: false,
      stepBackEnabled: false,
      scrubEnabled: false,
    });
    expect(timeControls(['rewind'], snapshot({ paused: true }))).toMatchObject({
      rewindVisible: true,
      available: 3,
      stepEnabled: true,
      stepBackEnabled: true,
      scrubEnabled: true,
    });
    expect(timeControls(['rewind'], snapshot({ rewindAvailableSeconds: 0 }))).toMatchObject({
      rewindVisible: true,
      stepBackEnabled: false,
      scrubEnabled: false,
    });
    expect(timeControls(['rewind'], snapshot({ paused: true }), false)).toMatchObject({
      stepEnabled: false,
      stepBackEnabled: false,
      scrubEnabled: false,
    });
  });

  it('announces state changes once rather than clock or history growth', () => {
    const previous = snapshot();
    expect(
      timeAnnouncement(previous, snapshot({ simSeconds: 4, rewindAvailableSeconds: 4 }), 'fr'),
    ).toBeNull();
    expect(timeAnnouncement(previous, snapshot({ paused: true }), 'fr')).toBe('En pause.');
    expect(timeAnnouncement(snapshot({ paused: true }), previous, 'en')).toBe('Playing.');
    expect(timeAnnouncement(previous, snapshot({ rate: 0.25 }), 'fr')).toBe('Vitesse : ×¼.');
    expect(timeAnnouncement(previous, snapshot({ simSeconds: 1 }), 'fr')).toBe('Retour de 2,0 s.');
    expect(timeAnnouncement(previous, snapshot({ simSeconds: 3 - SIM_QUANTUM_SECONDS }), 'fr')).toBe(
      'Un pas en arrière.',
    );
    expect(timeAnnouncement(previous, snapshot({ paused: true, rate: 0.5, simSeconds: 1 }), 'en')).toBe(
      'Paused. Speed: ×½. Rewound 2.0 s.',
    );
  });

  it('pauses the fake before previewing offsets and commits one rounded two-second rewind', () => {
    const fake = readyFake();
    fake.advance(5);
    expect(fake.setTime({ paused: true }).ok).toBe(true);
    const available = fake.time().rewindAvailableSeconds,
      before = fake.status().simSeconds;
    for (const offset of [-0.3, -1, -2.001]) {
      expect(rewindTarget(available, offset)).toBeGreaterThanOrEqual(0);
      fake.advance(0.1);
      expect(fake.status().simSeconds).toBe(before);
    }
    const seconds = rewindTarget(available, -2.001);
    expect(seconds).toBe(2);
    expect(fake.rewind(seconds).ok).toBe(true);
    expect(fake.status().simSeconds).toBe(3);
    expect(fake.time().paused).toBe(true);
    expect(fake.step().ok).toBe(true);
    expect(fake.status().simSeconds).toBeCloseTo(3 + SIM_QUANTUM_SECONDS, 12);
    fake.dispose();
  });
});
