import { describe, expect, it } from 'vitest';
import {
  checkTape,
  GestureLoop,
  GestureRecorder,
  tapePeriodSeconds,
  type GestureTape,
} from '../src/next/liquid/apic/gestureLoop';
import { heldBrush } from '../src/next/liquid/apic/brush';
import {
  columnHeights,
  glassRing,
  ImpactWatch,
  MomentLog,
  OutsideWatch,
  OverflowWatch,
} from '../src/next/liquid/moments';
import { markRoom, momentTarget, timeMarks } from '../src/next/tools/time/timeModel';
import { TryFilm } from '../src/next/tools/time/tryFilm';

const brush = (x: number) => heldBrush('swirl', 0.05, { surface: [x, 0.18, 0], centre: null, depth: 0.18 });
const kick = { center: [0, 0.1, 0], radius: 0.05, delta: [1, 0, 0] } as const;
function tape(): GestureTape {
  const recorder = new GestureRecorder(2);
  recorder.add(2, { kind: 'brush', value: brush(0) });
  recorder.add(2, { kind: 'brush', value: brush(0.01) }); // the same instant: only the last place counts
  recorder.add(2.5, { kind: 'brush', value: brush(0.1) });
  recorder.add(2.5, { kind: 'impulse', value: kick });
  return recorder.finish(3)!;
}

describe('lot 7: a repeated gesture', () => {
  it('keeps what touched the water, on the simulated clock', () => {
    expect(new GestureRecorder(1).finish(2)).toBeNull();
    const kept = tape();
    expect(kept.seconds).toBe(1);
    expect(kept.acts.map((act) => act.at)).toEqual([0, 0.5, 0.5]);
    expect(checkTape(kept).ok).toBe(true);
    expect(checkTape({ ...kept, seconds: 0.2 }).ok).toBe(false);
    expect(checkTape({ seconds: 1, acts: [] }).ok).toBe(false);
  });
  it('comes back every period, the hand lifted in between, at either quantum', () => {
    for (const rate of [60, 120]) {
      const loop = new GestureLoop(1 / rate),
        period = Math.round(tapePeriodSeconds(tape()) * rate);
      loop.set(tape(), 100);
      const steps = Array.from({ length: 2 * period }, (_, i) => loop.advance(100 + i));
      expect(steps[0].brush?.centerMetres[0]).toBeCloseTo(0.01);
      expect(steps[rate / 2].brush?.centerMetres[0]).toBeCloseTo(0.1);
      expect(steps[rate / 2].impulses).toEqual([kick]);
      expect(steps[rate - 1].brush).not.toBeNull();
      expect(steps[rate].brush).toBeNull();
      expect(steps.slice(period)).toEqual(steps.slice(0, period));
    }
  });
  it('goes on from a checkpoint taken in its middle', () => {
    const one = new GestureLoop(1 / 60),
      two = new GestureLoop(1 / 60);
    one.set(tape(), 0);
    for (let tick = 0; tick < 95; tick++) one.advance(tick);
    two.restore(structuredClone(one.save()));
    for (let tick = 95; tick < 300; tick++) expect(two.advance(tick)).toEqual(one.advance(tick));
    two.restore(null);
    expect(two.active).toBe(false);
  });
});

describe('lot 7: the marks of the time bar', () => {
  it('finds the instant an object strikes the water between two readings', () => {
    const watch = new ImpactWatch(),
      body = (y: number, vy: number, held = false) => ({
        slot: 0,
        centerMetres: [0, y, 0] as const,
        velocityMPerSecond: [0, vy, 0] as const,
        radiusMetres: 0.03,
        held,
      });
    expect(watch.see([body(0.43, 0, true)], 0.2, -9.81, 0)).toEqual([]);
    expect(watch.see([body(0.43, 0)], 0.2, -9.81, 1)).toEqual([]);
    const [at] = watch.see([body(0.15, -0.6)], 0.2, -9.81, 1.4);
    expect(at).toBeCloseTo(1 + Math.sqrt((2 * 0.2) / 9.81), 3);
    expect(watch.see([body(0.1, -0.2)], 0.2, -9.81, 1.5)).toEqual([]); // under water already
  });
  it('tells an overflow once, from its first water, and forgets a few drops', () => {
    const watch = new OverflowWatch();
    expect([0, 0.001, 0.001].map((litres, i) => watch.see(litres, i / 10))).toEqual([null, null, null]);
    expect(watch.see(0.001, 5)).toBeNull();
    expect(watch.see(0.003, 5.2)).toBeNull();
    expect(watch.see(0.02, 5.4)).toBeCloseTo(5.1);
    expect(watch.see(0.5, 5.6)).toBeNull();
    watch.reset();
    expect(watch.see(3, 9)).toBeNull(); // what had gone over before a rewind is not new
  });
  it('sees the water gone over a glass that stands on a table', () => {
    const wall = (id: string, x: number, z: number, hx: number, hz: number) => ({
      id,
      shape: { kind: 'box', halfExtentMetres: [hx, 0.05, hz] },
      transform: { position: [x, 0.05, z], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
    });
    const ring = glassRing({
      world: { glassColliderIds: ['a', 'b'] },
      colliders: [
        wall('a', -0.1, 0, 0.01, 0.1),
        wall('b', 0.1, 0, 0.01, 0.1),
        wall('tray', 0.3, 0, 0.01, 0.3),
      ],
    } as unknown as Parameters<typeof glassRing>[0])!;
    ring.forEach((side, i) => expect(side).toBeCloseTo([-0.11, -0.1, 0.11, 0.1][i]));
    const surface = (inside: number, outside: number) => ({
      dims: [4, 1] as const,
      originMetres: [-0.2, 0, -0.05] as const,
      dxMetres: 0.1,
      heights: new Float32Array([outside, inside, inside, -1]),
    });
    expect(columnHeights(surface(0.09, 0.01), ring, true)).toHaveLength(2);
    const watch = new OutsideWatch();
    expect(watch.see(surface(0.09, -1), ring)).toBe(0);
    expect(watch.see(surface(0.09, 0.08), ring)).toBeCloseTo(0.2); // a falling sheet counts for a layer
    expect(watch.see(surface(0.09, 0.005), ring)).toBeCloseTo(0.2);
    expect(glassRing({ world: {}, colliders: [] } as unknown as Parameters<typeof glassRing>[0])).toBeNull();
  });
  it('forgets what no longer happened, and counts one moment once', () => {
    const log = new MomentLog();
    expect([log.add('release', 1), log.add('impact', 1.2), log.add('impact', 1.3)]).toEqual([
      true,
      true,
      false,
    ]);
    log.add('release', 4);
    log.branch(4);
    expect(log.between(0, 10).map((item) => item.kind)).toEqual(['release', 'impact']);
    expect(log.between(1.1, 10)).toHaveLength(1);
  });
  it('places the marks on the bar without covering one with another, and lands just before them', () => {
    const marks = timeMarks(
      [
        { kind: 'overflow', seconds: 1 },
        { kind: 'release', seconds: 8 },
        { kind: 'impact', seconds: 8.2 },
      ],
      12,
      10,
      markRoom(124),
    );
    expect(marks.map(({ moment }) => moment.kind)).toEqual(['impact', 'release']);
    expect(marks[0].place).toBeCloseTo(0.62);
    expect(marks[0].place - marks[1].place).toBeGreaterThan(0.2);
    expect(momentTarget({ kind: 'impact', seconds: 8.2 }, 12, 10, 1 / 60)).toBeCloseTo(3.95);
    expect(momentTarget({ kind: 'impact', seconds: 2 }, 12, 10, 1 / 60)).toBeCloseTo(10);
  });
  it('keeps the marks a full width apart however narrow the bar, and leaves out the oldest', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ kind: 'impact', seconds: 9 + i * 0.3 }) as const);
    for (const [strip, held] of [
      [96, 4],
      [150, 6],
      [400, 9],
    ]) {
      const places = timeMarks(many, 11.4, 10, markRoom(strip)).map(({ place }) => place * (strip - 24));
      expect(places).toHaveLength(held);
      expect(places.at(-1)).toBeGreaterThanOrEqual(0);
      for (let i = 1; i < places.length; i++) expect(places[i - 1] - places[i]).toBeGreaterThan(23.99);
    }
    expect(timeMarks(many, 11.4, 10, markRoom(0))).toHaveLength(1);
  });
});

describe('lot 7: the film of the previous try', () => {
  const play = (film: TryFilm<string>, from: number, to: number, name: string) => {
    for (let s = from; s <= to + 1e-9; s += 1 / 60) {
      const frame = film.record(s);
      if (frame) frame.image = name;
    }
  };
  it('is the try made before time went back', () => {
    const film = new TryFilm<string>();
    play(film, 0, 4, 'a');
    expect(film.previousAt(1)).toBeNull();
    film.record(2); // the time bar, then a little hesitation
    film.record(1.5);
    play(film, 1.5, 3, 'b');
    expect(film.previousAt(3)?.frame.image).toBe('a');
    expect(film.previousAt(3)?.place).toBe('during');
    expect(film.previousAt(9)?.place).toBe('after');
    play(film, 0, 1, 'c'); // « Recommencer »
    expect(film.previousAt(1)?.frame.image).toBe('a');
    expect(film.previousAt(2.5)?.frame.image).toBe('b');
  });
  it('says when the previous try starts later', () => {
    const film = new TryFilm<string>();
    play(film, 5, 8, 'a');
    film.record(0);
    expect(film.previousAt(0)?.place).toBe('before');
  });
});
