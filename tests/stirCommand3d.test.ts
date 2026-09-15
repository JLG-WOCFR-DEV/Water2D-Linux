import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PHYSICS_TICK_SECONDS as DT } from '../src/fixedStepClock';
import {
  STIR_IMPULSE_TOLERANCE, STIR_PIXEL_GAIN_3D, STIR_POSITION_TOLERANCE, STIR_SHADER_GAIN_PBF,
  StirCommand3D, applyStirCommand3D, bunchedStirEvents3D, driveStirCommand3D,
  heightfieldStirFromTick3D, linearStirEvents3D, stirWorldDelta3D, finishStirGesture3D,
} from '../src/stirCommand3d';

const RIGHT = [1, 0, 0], UP = [0, 1, 0];
const DURATION = 0.5, PIXELS = 120;
const AXIS = PIXELS * STIR_PIXEL_GAIN_3D;

function closeRatio(value: number, expected: number, tol: number) {
  expect(Math.abs(value - expected)).toBeLessThanOrEqual(Math.max(Math.abs(expected) * tol, 1e-9));
}

describe('accumulateur d’agitation 3D', () => {
  it('annule le reliquat si le système annule ou perd le geste tactile', () => {
    for (const reason of ['pointercancel', 'lostpointercapture', 'blur', 'hidden'] as const) {
      const stir = new StirCommand3D();
      stir.begin(); stir.addPixelDelta(20, 0, RIGHT, UP);
      finishStirGesture3D(stir, reason);
      expect(stir.consume(DT, 0).impulse, reason).toEqual([0, 0, 0]);
      expect(stir.isLive).toBe(false);
    }
    const stir = new StirCommand3D();
    stir.begin(); stir.addPixelDelta(20, 0, RIGHT, UP);
    finishStirGesture3D(stir, 'pointerup');
    expect(stir.consume(DT, 0).impulse[0]).toBe(160);
    expect(stir.consume(DT, 1).impulse[0]).toBe(0);
  });
  it('convertit le delta écran comme l’ancien gain ×8', () => {
    expect(stirWorldDelta3D(10, -4, RIGHT, UP)).toEqual([80, 32, 0]);
  });

  it('consomme une seule fois par tick malgré les sous-pas', () => {
    const stir = new StirCommand3D();
    stir.begin();
    stir.addPixelDelta(10, 0, RIGHT, UP);
    const a = stir.consume(DT, 3);
    const b = stir.consume(DT, 3);
    expect(b).toEqual(a);
    expect(a.impulse[0]).toBeCloseTo(80, 12);
    expect(stir.consume(DT, 4).impulse[0]).toBe(0);
  });

  it('applique le reliquat au plus tard au tick suivant la fin du geste', () => {
    const stir = new StirCommand3D();
    stir.begin();
    stir.addPixelDelta(5, 0, RIGHT, UP);
    stir.release();
    const next = stir.consume(DT, 0);
    expect(next.impulse[0]).toBeCloseTo(40, 12);
    expect(next.active).toBe(true);
    const after = stir.consume(DT, 1);
    expect(after.impulse).toEqual([0, 0, 0]);
    expect(after.force).toBe(0);
    expect(after.active).toBe(false);
  });

  it('jette le reliquat à l’abort (focus, masquage, pause)', () => {
    const stir = new StirCommand3D();
    stir.begin();
    stir.addPixelDelta(20, 0, RIGHT, UP);
    stir.abort();
    const sample = stir.consume(DT, 0);
    expect(sample.impulse).toEqual([0, 0, 0]);
    expect(sample.force).toBe(0);
    expect(stir.integratedImpulse).toEqual([0, 0, 0]);
  });

  it('ignore les deltas hors geste et refuse les pas invalides', () => {
    const stir = new StirCommand3D();
    stir.addPixelDelta(10, 0, RIGHT, UP);
    expect(stir.consume(DT, 0).impulse).toEqual([0, 0, 0]);
    stir.begin();
    expect(() => stir.consume(0, 1)).toThrow(/invalide/);
    expect(() => stir.consume(DT, 1.5)).toThrow(/invalide/);
    expect(() => stir.addWorldDelta([NaN, 0, 0], 1)).toThrow(/invalide/);
  });

  it('recopie la commande sur la souris GPU sans laisser un mv d’événement', () => {
    const mouse = { on: false, force: 0, ro: [0, 0, 0] as [number, number, number], rd: [0, 1, 0] as [number, number, number], mv: [9, 9, 9] as [number, number, number] };
    const stir = new StirCommand3D();
    stir.setPose({ ro: [1, 2, 3], rd: [0, -1, 0], force: 0.55 });
    applyStirCommand3D(mouse, stir.consume(DT, 0));
    expect(mouse.mv).toEqual([0, 0, 0]);
    expect(mouse.force).toBe(0.55);
    expect(mouse.on).toBe(true);
    expect(heightfieldStirFromTick3D(stir.consume(DT, 0))).toBeNull();
    stir.begin();
    stir.addPixelDelta(10, 0, RIGHT, UP);
    const wave = heightfieldStirFromTick3D(stir.consume(DT, 1));
    expect(wave).toEqual({ radius: 19, strength: 18 });
    applyStirCommand3D(mouse, stir.consume(DT, 1), 0.5);
    expect(mouse.force).toBe(0.5);
    expect(heightfieldStirFromTick3D(stir.consume(DT, 1), 0.5, 90)).toEqual({ radius: 90, strength: 9 });
    applyStirCommand3D(mouse, stir.consume(DT, 1), 0);
    expect(mouse.on).toBe(false);
    expect(mouse.force).toBe(0);
  });
});

describe('même trajet 30/60/120 événements/s', () => {
  for (const hz of [30, 60, 120]) {
    for (const [label, events] of [
      ['uniforme', linearStirEvents3D(DURATION, PIXELS, hz)],
      ['regroupé', bunchedStirEvents3D(DURATION, PIXELS, hz)],
    ] as const) {
      it(`conserve l’impulsion à ±2 % à ${hz} Hz (${label})`, () => {
        const run = driveStirCommand3D(events);
        closeRatio(run.impulse[0], AXIS, STIR_IMPULSE_TOLERANCE);
        expect(Math.abs(run.impulse[1])).toBeLessThan(1e-9);
        closeRatio(run.pixels, PIXELS, STIR_IMPULSE_TOLERANCE);
        closeRatio(run.particle.vel[0], AXIS * STIR_SHADER_GAIN_PBF, STIR_IMPULSE_TOLERANCE);
      });
    }
  }

  it('aligne la particule libre 30/120 Hz sur la référence 60 Hz', () => {
    const ref = driveStirCommand3D(linearStirEvents3D(DURATION, PIXELS, 60));
    for (const hz of [30, 120]) {
      const run = driveStirCommand3D(linearStirEvents3D(DURATION, PIXELS, hz));
      closeRatio(run.impulse[0], ref.impulse[0], STIR_IMPULSE_TOLERANCE);
      closeRatio(run.particle.vel[0], ref.particle.vel[0], STIR_IMPULSE_TOLERANCE);
      closeRatio(run.particle.pos[0], ref.particle.pos[0], STIR_POSITION_TOLERANCE);
    }
  });

  it('n’intègre rien pendant une pause et ne dump pas à la reprise', () => {
    const events = [
      ...linearStirEvents3D(0.2, 40, 60).filter(e => e.type !== 'release'),
      { timeMs: 210, dx: 0, dy: 0, type: 'abort' as const },
      { timeMs: 250, dx: 80, dy: 0, type: 'move' as const },
      { timeMs: 400, dx: 0, dy: 0, type: 'begin' as const },
      { timeMs: 450, dx: 20, dy: 0, type: 'move' as const },
      { timeMs: 500, dx: 0, dy: 0, type: 'release' as const },
    ];
    const run = driveStirCommand3D(events, { paused: t => t >= 210 && t < 400 });
    closeRatio(run.impulse[0], (40 + 20) * STIR_PIXEL_GAIN_3D, STIR_IMPULSE_TOLERANCE);
  });
});

describe('branchement main3d', () => {
  it('consomme l’accumulateur aux ticks et n’écrit plus le delta d’événement', () => {
    const src = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    expect(src).toContain('new StirCommand3D');
    expect(src).toContain('stirCommand.consume');
    expect(src).toContain('applyStirCommand3D');
    expect(src).not.toContain('(e.clientX - (lastMX ?? 0)) * k');
    expect(src).not.toContain('motion * 1.8');
  });
});
