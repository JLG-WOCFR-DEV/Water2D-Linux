import { expect, it } from 'vitest';
import catalog from '../src/next/content/challenges.json';
import experiences from '../src/next/content/experiences.json';
import { validateChallenges, validateExperiences, TEXT_LIMITS } from '../src/next/content/schema';
import { sceneById } from '../src/next/content/scenes';
import { CHALLENGE_PROTOCOLS } from '../src/next/dev/challengeCheck';

it('ships a validated v2 catalogue for at least fifteen playable experiences and scripts every challenge', () => {
  const parsed = validateChallenges(catalog), known = validateExperiences(experiences);
  expect(parsed.ok).toBe(true); expect(known.ok).toBe(true); if (!parsed.ok || !known.ok) return;
  const scenes = new Set(parsed.value.map(c => c.scene)); expect(scenes.size).toBeGreaterThanOrEqual(15);
  expect(parsed.value.length).toBeGreaterThan(scenes.size);
  for (const c of parsed.value) {
    expect(known.value.some(e => e.scene === c.scene)).toBe(true);
    expect(sceneById(c.scene)).toBeDefined(); expect(CHALLENGE_PROTOCOLS[c.scene].ticks).toBeGreaterThan(0);
    expect(c.stars).toHaveLength(3);
    expect(c.comparison === 'at-least' ? c.stars[0] < c.stars[1] && c.stars[1] < c.stars[2] : c.stars[0] > c.stars[1] && c.stars[1] > c.stars[2]).toBe(true);
    for (const locale of ['fr', 'en'] as const) { expect([...c.title[locale]].length).toBeLessThanOrEqual(TEXT_LIMITS.title); expect([...c.brief[locale]].length).toBeLessThanOrEqual(TEXT_LIMITS.summary); }
    if (c.objective.kind === 'max-spill') expect(c.objective.parameters.tankBoundsMetres).toEqual(sceneById(c.scene)!.tank.bounds);
  }
});
it('rejects unordered stars, unknown fields and untyped objective parameters', () => {
  const mutate = (patch: object) => ({ ...catalog, challenges: [{ ...catalog.challenges[0], ...patch }] });
  expect(validateChallenges(mutate({ stars: [1, 1, 2] }))).toMatchObject({ code: 'invalid-input' });
  expect(validateChallenges(mutate({ stars: [3, 2, 1] }))).toMatchObject({ code: 'invalid-input' });
  expect(validateChallenges(mutate({ score: 1 }))).toMatchObject({ code: 'invalid-input' });
  expect(validateChallenges(mutate({ objective: { kind: 'max-height', parameters: { height: 1 } } }))).toMatchObject({ code: 'invalid-input' });
});
