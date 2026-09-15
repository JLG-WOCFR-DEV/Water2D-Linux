import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PHYSICS_TICK_SECONDS as DT } from '../src/fixedStepClock';
import {
  STIR_IMPULSE_TOLERANCE, STIR_POSITION_TOLERANCE, STIR_SHADER_GAIN_2D,
  StirCommand2D, applyStirCommand2D, bunchedStirEvents2D, driveStirCommand2D,
  linearStirEvents2D,
} from '../src/stirCommand2d';
import { applyAimedStirIntent2D } from '../src/aimedCommands2d';

const DURATION = 0.5, WORLD = 120;

function closeRatio(value: number, expected: number, tol: number) {
  expect(Math.abs(value - expected)).toBeLessThanOrEqual(Math.max(Math.abs(expected) * tol, 1e-9));
}

describe('accumulateur d’agitation 2D', () => {
  it('consomme une seule fois par tick malgré les sous-pas', () => {
    const stir = new StirCommand2D();
    stir.begin();
    stir.addWorldDelta([10, 0]);
    const a = stir.consume(DT, 3);
    const b = stir.consume(DT, 3);
    expect(b).toEqual(a);
    expect(a.impulse[0]).toBeCloseTo(10, 12);
    expect(a.vx).toBeCloseTo(10 / DT, 12);
    expect(stir.consume(DT, 4).impulse[0]).toBe(0);
  });

  it('applique le reliquat au plus tard au tick suivant la fin du geste', () => {
    const stir = new StirCommand2D();
    stir.begin();
    stir.addWorldDelta([5, -2]);
    stir.release();
    const next = stir.consume(DT, 0);
    expect(next.impulse).toEqual([5, -2]);
    expect(next.active).toBe(true);
    const after = stir.consume(DT, 1);
    expect(after.impulse).toEqual([0, 0]);
    expect(after.force).toBe(0);
    expect(after.active).toBe(false);
  });

  it('jette le reliquat à l’abort (focus, masquage, pause)', () => {
    const stir = new StirCommand2D();
    stir.begin();
    stir.addWorldDelta([20, 4]);
    stir.abort();
    const sample = stir.consume(DT, 0);
    expect(sample.impulse).toEqual([0, 0]);
    expect(sample.force).toBe(0);
    expect(stir.integratedImpulse).toEqual([0, 0]);
  });

  it('ignore les deltas hors geste et refuse les pas invalides', () => {
    const stir = new StirCommand2D();
    stir.addWorldDelta([10, 0]);
    expect(stir.consume(DT, 0).impulse).toEqual([0, 0]);
    stir.begin();
    expect(() => stir.consume(0, 1)).toThrow(/invalide/);
    expect(() => stir.consume(DT, 1.5)).toThrow(/invalide/);
    expect(() => stir.addWorldDelta([NaN, 0])).toThrow(/invalide/);
  });

  it('recopie la commande sur la souris solveur sans laisser un vx d’événement', () => {
    const mouse = { x: 0, y: 0, vx: 9, vy: 9, active: false };
    const stir = new StirCommand2D();
    stir.setPose({ x: 40, y: 80, radius: 62, force: 0 });
    applyStirCommand2D(mouse, stir.consume(DT, 0));
    expect(mouse.vx).toBe(0);
    expect(mouse.vy).toBe(0);
    expect(mouse.active).toBe(false);
    expect(mouse.x).toBe(40);
    stir.begin();
    stir.addWorldDelta([12, -3]);
    applyStirCommand2D(mouse, stir.consume(DT, 1));
    expect(mouse.vx).toBeCloseTo(12 / DT, 12);
    expect(mouse.active).toBe(true);
    applyStirCommand2D(mouse, stir.consume(DT, 1), 0.5);
    expect(mouse.vx).toBeCloseTo(6 / DT, 12);
    expect(mouse.vy).toBeCloseTo(-1.5 / DT, 12);
    applyStirCommand2D(mouse, stir.consume(DT, 1), 0);
    expect(mouse.active).toBe(false);
    expect(mouse.vx).toBe(0);
  });

  it('alimente le même accumulateur depuis une commande clavier au point visé', () => {
    const stir = new StirCommand2D();
    applyAimedStirIntent2D(stir, { kind: 'stir', x: 100, y: 50, dx: 8, dy: -2, radius: 40 });
    const sample = stir.consume(DT, 0);
    expect(sample.pose.x).toBe(100);
    expect(sample.pose.y).toBe(50);
    expect(sample.impulse).toEqual([8, -2]);
    expect(() => applyAimedStirIntent2D(stir, { kind: 'stir', x: 1, y: 1, dx: 1, dy: 0, radius: 0 }))
      .toThrow(/invalide/);
  });
});

describe('même trajet 2D 30/60/120 événements/s', () => {
  for (const hz of [30, 60, 120]) {
    for (const [label, events] of [
      ['uniforme', linearStirEvents2D(DURATION, WORLD, hz)],
      ['regroupé', bunchedStirEvents2D(DURATION, WORLD, hz)],
    ] as const) {
      it(`conserve l’impulsion à ±2 % à ${hz} Hz (${label})`, () => {
        const run = driveStirCommand2D(events);
        closeRatio(run.impulse[0], WORLD, STIR_IMPULSE_TOLERANCE);
        expect(Math.abs(run.impulse[1])).toBeLessThan(1e-9);
        closeRatio(run.path, WORLD, STIR_IMPULSE_TOLERANCE);
        closeRatio(run.particle.vel[0], WORLD * STIR_SHADER_GAIN_2D, STIR_IMPULSE_TOLERANCE);
      });
    }
  }

  it('aligne la particule libre 30/120 Hz sur la référence 60 Hz', () => {
    const ref = driveStirCommand2D(linearStirEvents2D(DURATION, WORLD, 60));
    for (const hz of [30, 120]) {
      const run = driveStirCommand2D(linearStirEvents2D(DURATION, WORLD, hz));
      closeRatio(run.impulse[0], ref.impulse[0], STIR_IMPULSE_TOLERANCE);
      closeRatio(run.particle.vel[0], ref.particle.vel[0], STIR_IMPULSE_TOLERANCE);
      closeRatio(run.particle.pos[0], ref.particle.pos[0], STIR_POSITION_TOLERANCE);
    }
  });

  it('n’intègre rien pendant une pause et ne dump pas à la reprise', () => {
    const events = [
      ...linearStirEvents2D(0.2, 40, 60).filter(e => e.type !== 'release'),
      { timeMs: 210, dx: 0, dy: 0, type: 'abort' as const },
      { timeMs: 250, dx: 80, dy: 0, type: 'move' as const },
      { timeMs: 400, dx: 0, dy: 0, type: 'begin' as const },
      { timeMs: 450, dx: 20, dy: 0, type: 'move' as const },
      { timeMs: 500, dx: 0, dy: 0, type: 'release' as const },
    ];
    const run = driveStirCommand2D(events, { paused: t => t >= 210 && t < 400 });
    closeRatio(run.impulse[0], 40 + 20, STIR_IMPULSE_TOLERANCE);
  });
});

describe('branchement main 2D', () => {
  it('consomme l’accumulateur aux ticks et n’écrit plus le delta d’événement', () => {
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(src).toContain('new StirCommand2D');
    expect(src).toContain('stirCommand.consume');
    expect(src).toContain('applyStirCommand2D');
    expect(src).toContain('new FixedStepClock');
    expect(src).not.toContain('(nx - lastMX) / FRAME_DT');
    expect(src).not.toContain('vx *= 0.82');
  });
});
