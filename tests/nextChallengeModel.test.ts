import { describe, expect, it } from 'vitest';
import {
  bestOf,
  challengesFor,
  formatValue,
  keepUntil,
  loadChallenges,
  progressOf,
  starsFor,
} from '../src/next/play/challenges';
import { loadExperiences } from '../src/next/play/model';

describe('P13 challenge rules', () => {
  const all = loadChallenges();
  it('loads the measured catalogue and finds each challenge from its experience', () => {
    expect(all.length).toBeGreaterThanOrEqual(18);
    const experiences = new Set(loadExperiences().map((item) => item.id));
    for (const challenge of all) {
      expect(experiences.has(challenge.scene)).toBe(true);
      expect(challengesFor(challenge.scene)).toContain(challenge);
    }
    expect(new Set(all.map((challenge) => challenge.scene)).size).toBeGreaterThanOrEqual(15);
  });
  it('keeps the best value of the attempt and forgets the future on rewind', () => {
    const samples = [
      { tick: 10, value: 0.18 },
      { tick: 20, value: 0.22 },
      { tick: 30, value: null },
      { tick: 40, value: 0.2 },
    ];
    expect(bestOf(samples, 'at-least')).toBe(0.22);
    expect(bestOf(samples, 'at-most')).toBe(0.18);
    expect(bestOf(keepUntil(samples, 15), 'at-least')).toBe(0.18);
    expect(bestOf([{ tick: 1, value: null }], 'at-least')).toBeNull();
  });
  it('gives stars by threshold, and a presence all three at once', () => {
    const height = {
      ...all.find((challenge) => challenge.id === 'calme-crete')!,
      stars: [0.2, 0.21, 0.23] as const,
    };
    const presence = {
      ...height,
      objective: {
        kind: 'body-in-region' as const,
        parameters: { bodyId: 'body-0', regionMetres: { min: [0, 0, 0] as const, max: [1, 1, 1] as const } },
      },
      stars: [0.25, 0.5, 1] as const,
    };
    expect([null, 0.19, 0.2, 0.215, 0.3].map((value) => starsFor(height, value))).toEqual([0, 0, 1, 2, 3]);
    expect([0, 0.5, 1].map((value) => starsFor(presence, value))).toEqual([0, 0, 3]);
    expect(progressOf(height, 0.23, 0.18)).toBeCloseTo(1);
    expect(progressOf(height, 0.18, 0.18)).toBe(0);
    expect(progressOf(presence, 1, 0)).toBe(1);
  });
  it('reads values in centimetres, millilitres or litres', () => {
    expect(formatValue('max-height', 0.2361, 'fr')).toBe('23,6 cm');
    expect(formatValue('max-spill', 0.1206, 'fr')).toBe('121 mL');
    expect(formatValue('volume-in-region', 10.457, 'en')).toBe('10.46 L');
    expect(formatValue('body-in-region', 1, 'fr')).toBe('oui');
    expect(formatValue('max-height', null, 'fr')).toBe('—');
  });
});
