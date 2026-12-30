import { checkWaveMakerPulse } from '../src/next/liquid/api';
import { describe, expect, it } from 'vitest';
import experiences from '../src/next/content/experiences.json';
import {
  OPENINGS,
  STILL_ON_PURPOSE,
  openingEnd,
  openingFor,
  planBatch,
  type OpeningAction,
} from '../src/next/play/openings';
import { EXPERIENCE_VIEWS } from '../src/next/play/views';

const ids = new Set((experiences as { experiences: { id: string }[] }).experiences.map((e) => e.id));

describe('A1 openings', () => {
  it('belong to an experience or to the free workshop, and none to an experience kept still on purpose', () => {
    for (const key of Object.keys(OPENINGS)) expect(key === 'atelier' || ids.has(key), key).toBe(true);
    for (const key of Object.keys(STILL_ON_PURPOSE)) {
      expect(ids.has(key), key).toBe(true);
      expect(OPENINGS[key], key).toBeUndefined();
    }
  });

  it('are solver ticks, aligned on six-tick batches, and over within two seconds', () => {
    for (const [key, actions] of Object.entries(OPENINGS)) {
      expect(actions.length, key).toBeGreaterThan(0);
      for (const action of actions) {
        expect(
          Number.isInteger(action.tick) && action.tick > 0 && action.tick % 6 === 0,
          `${key} ${action.tick}`,
        ).toBe(true);
        if (action.kind === 'piston') {
          expect(checkWaveMakerPulse(action.pulse).ok, key).toBe(true);
          expect(action.pulse.holdSeconds, key).toBeDefined(); // nobody has to bring the piston back
          continue;
        }
        expect(action.radiusMetres, key).toBeGreaterThan(0);
        expect([...action.centerMetres, ...action.deltaVelocityMPerSecond].every(Number.isFinite), key).toBe(
          true,
        );
      }
      expect(openingEnd(actions), key).toBeLessThanOrEqual(240);
    }
  });

  it('are switched off by ?opening=0, reduced motion and a shared link', () => {
    expect(openingFor('vagues').length).toBeGreaterThan(0);
    expect(openingFor('vagues', { disabled: true })).toEqual([]);
    expect(openingFor('vagues', { reducedMotion: true })).toEqual([]);
    expect(openingFor('vagues', { shared: true })).toEqual([]);
    expect(openingFor('calme')).toEqual([]);
  });

  it('shows Faraday from low down (O1 review)', () => {
    expect(EXPERIENCE_VIEWS['ondes-faraday'].pitch).toBeLessThan(0.25);
  });
});

describe('A1 opening batches', () => {
  const at = (tick: number): OpeningAction => ({
    tick,
    kind: 'impulse',
    centerMetres: [0, 0.1, 0],
    radiusMetres: 0.05,
    deltaVelocityMPerSecond: [0, 0, 0],
  });
  const replay = (completed: number, quanta: number, pending: readonly OpeningAction[]) => {
    const applied: { action: number; at: number }[] = [];
    let tick = completed;
    const plan = planBatch(completed, quanta, pending);
    for (const part of plan.parts) {
      tick += part.quanta;
      for (const action of part.actions) applied.push({ action: action.tick, at: tick });
    }
    return { applied, total: tick - completed, rest: plan.rest };
  };

  it('applies each action at its own tick whatever the batch size', () => {
    for (const batch of [1, 2, 3, 7, 50, 200]) {
      let completed = 0,
        pending = [at(24), at(24), at(60), at(96)];
      const applied: { action: number; at: number }[] = [];
      while (completed < 120) {
        const quanta = Math.min(batch, 120 - completed),
          run = replay(completed, quanta, pending);
        expect(run.total).toBe(quanta);
        applied.push(...run.applied);
        completed += quanta;
        pending = [...run.rest];
      }
      expect(applied, `batch ${batch}`).toEqual([
        { action: 24, at: 24 },
        { action: 24, at: 24 },
        { action: 60, at: 60 },
        { action: 96, at: 96 },
      ]);
    }
  });

  it('applies at once an action whose tick has passed, and leaves later ones for the next frame', () => {
    const late = replay(30, 4, [at(24), at(40)]);
    expect(late.applied).toEqual([{ action: 24, at: 30 }]);
    expect(late.total).toBe(4);
    expect(late.rest.map((a) => a.tick)).toEqual([40]);
    const early = replay(30, 10, [at(40)]);
    expect(early.applied).toEqual([]);
    expect(early.total).toBe(10);
    expect(early.rest.map((a) => a.tick)).toEqual([40]);
  });
});
