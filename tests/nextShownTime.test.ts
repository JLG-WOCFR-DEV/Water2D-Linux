import { describe, expect, test } from 'vitest';
import { ShownTime } from '../src/next/liquid/shownTime';

const Q = 1 / 60;
/** Plays `pictures` at a steady rate, as the runtime's loop does; returns the instant each one shows. */
function play(time: ShownTime, pictures: number, perPicture: number, start = { computed: 0, owed: 0 }) {
  const shown: number[] = [];
  let steps = 0;
  let states = 0;
  for (let i = 0; i < pictures; i++) {
    start.owed += perPicture * Q;
    const quanta = Math.floor(start.owed / Q + 1e-9);
    start.owed -= quanta * Q;
    start.computed += quanta * Q;
    states += quanta;
    const picture = time.picture(quanta, Q, start.owed);
    steps += picture.step;
    shown.push(start.computed - picture.behind);
  }
  return { shown, steps, states };
}

describe('pictures between two states of the water', () => {
  test('at a tenth of the speed every picture moves, by the same amount, and never back', () => {
    const { shown } = play(new ShownTime(), 60, 0.1);
    const moves = shown.slice(1).map((v, i) => v - shown[i]);
    expect(Math.min(...moves)).toBeGreaterThanOrEqual(0);
    for (const move of moves.slice(20)) expect(move).toBeCloseTo(0.1 * Q, 9);
  });
  test('spray and foam advance as much as the pictures, when a state arrives', () => {
    const { shown, steps, states } = play(new ShownTime(), 100, 0.25);
    expect(states).toBe(25);
    expect(steps).toBeGreaterThan(shown.at(-1)! - Q);
    expect(steps).toBeLessThanOrEqual(shown.at(-1)! + 1e-9);
  });
  test('at the usual speed nothing changes: the state itself, one whole quantum at a time', () => {
    const time = new ShownTime();
    expect(time.glides(1)).toBe(false);
    for (let i = 0; i < 3; i++)
      expect(time.picture(2, Q, null)).toEqual({ behind: 0, elapsed: 2 * Q, step: 2 * Q, ahead: 0 });
    expect(time.picture(0, Q, null)).toEqual({ behind: 0, elapsed: 0, step: 0, ahead: 0 });
  });
  test('a pause keeps the picture where it is; a state stepped by hand moves it by as much', () => {
    const time = new ShownTime();
    play(time, 33, 0.1);
    const { behind } = time.picture(0, Q, null, true);
    expect(behind).toBeGreaterThan(0);
    expect(time.picture(0, Q, null, true)).toMatchObject({ behind, elapsed: 0, step: 0 });
    const stepped = time.picture(1, Q, null, true);
    expect(stepped.behind).toBeCloseTo(behind, 12);
    expect(stepped.elapsed).toBeCloseTo(Q, 12);
  });
  test('back at the usual speed the picture meets the state, forwards', () => {
    const time = new ShownTime();
    play(time, 33, 0.1);
    const next = time.picture(1, Q, null);
    expect(next.behind).toBe(0);
    expect(next.elapsed).toBeGreaterThan(Q);
  });
  test('a display between the two limits does not switch back and forth', () => {
    const time = new ShownTime();
    expect(time.glides(0.9)).toBe(false);
    expect(time.glides(0.5)).toBe(true);
    expect(time.glides(0.9)).toBe(true);
    expect(time.glides(0.95)).toBe(false);
  });
});
