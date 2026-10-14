import { expect, it } from 'vitest';
import { PREVIEW_CAPABILITIES } from '../src/next/liquid/capabilities';
import { experienceState, loadExperiences, orderedSections, routeOf } from '../src/next/play/model';

it('validates the complete authored catalogue before exposing its 22 experiences', () => {
  const experiences = loadExperiences();
  expect(experiences).toHaveLength(22);
  expect(experiences.map(experience => experience.id)).toContain('encre');
});

it('recognizes preview capabilities and routes only known play experiences', () => {
  const experiences = loadExperiences();
  const byId = (id: string) => experiences.find(experience => experience.id === id)!;
  expect(experienceState(byId('lacher-balle'), PREVIEW_CAPABILITIES)).toBe('playable');
  expect(experienceState(byId('vagues'), PREVIEW_CAPABILITIES)).toBe('playable');
  expect(experienceState(byId('planete-eau'), PREVIEW_CAPABILITIES)).toBe('playable');
  expect(experienceState(byId('encre'), PREVIEW_CAPABILITIES)).toBe('soon');
  expect(routeOf('#/play')).toEqual({ kind: 'home' });
  expect(routeOf('#/play/vagues')).toEqual({ kind: 'experience', id: 'vagues' });
  expect(routeOf('#/play/not-real')).toEqual({ kind: 'home' });
  expect(routeOf('#/water')).toEqual({ kind: 'other' });
});

it('keeps authored order for playable cards and orders upcoming cards by tranche', () => {
  const experiences = loadExperiences();
  const sections = orderedSections(experiences, PREVIEW_CAPABILITIES);
  expect(sections.playable.map(experience => experience.id)).toEqual(experiences
    .filter(experience => experienceState(experience, PREVIEW_CAPABILITIES) === 'playable').map(experience => experience.id));
  expect(sections.soon.map(experience => experience.tranche)).toEqual([...sections.soon.map(experience => experience.tranche)].sort());
});
