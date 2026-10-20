import { expect, it } from 'vitest';
import { PREVIEW_CAPABILITIES } from '../src/next/liquid/capabilities';
import { experienceRuntime, experienceScene, experienceState, loadExperiences, orderedSections, routeOf } from '../src/next/play/model';

it('validates the complete authored catalogue before exposing its 25 experiences', () => {
  const experiences = loadExperiences();
  expect(experiences).toHaveLength(25);
  expect(experiences.map(experience => experience.id)).toContain('encre');
});

it('chooses the runtime from each experience requirements and routes only known experiences', () => {
  const experiences = loadExperiences();
  const byId = (id: string) => experiences.find(experience => experience.id === id)!;
  expect(experienceRuntime(byId('calme'))).toBe('apic');
  expect(experienceRuntime(byId('vagues'))).toBe('apic');
  expect(experienceRuntime(byId('gravite-inversee'))).toBe('apic');
  expect(experienceRuntime(byId('lacher-balle'))).toBe('apic'); // bodies on APIC since V2-12
  expect(experienceRuntime(byId('gravite-lunaire'))).toBe('apic');
  expect(experienceRuntime(byId('planete-eau'))).toBe('apic');
  expect(experienceState(byId('planete-eau'))).toBe('playable');
  for (const id of ['ondes-faraday', 'seau-newton']) {
    expect(experienceRuntime(byId(id))).toBe('apic'); expect(experienceState(byId(id))).toBe('playable');
    expect(experienceScene(byId(id)).id).toBe(id);
  }
  for (const id of ['encre', 'doigts-rayleigh', 'miel', 'vinaigrette', 'tour-densite', 'eureka']) {
    expect(experienceState(byId(id))).toBe('playable');
    expect(experienceScene(byId(id)).id).toBe(id);
  }
  for (const id of ['fontaine-colladon', 'goutte-apesanteur']) {
    expect(experienceState(byId(id))).toBe('playable'); expect(experienceScene(byId(id)).id).toBe(id);
  }
  expect(experienceRuntime({ ...byId('calme'), scene: null })).toBeNull();
  expect(routeOf('#/play')).toEqual({ kind: 'home' });
  expect(routeOf('#/play/vagues')).toEqual({ kind: 'experience', id: 'vagues' });
  expect(routeOf('#/play/not-real')).toEqual({ kind: 'home' });
  expect(routeOf('#/water')).toEqual({ kind: 'other' });
});

it('uses each authored T1/T2 scene and preserves the product fallback for unknown or absent scenes', () => {
  const experiences = loadExperiences();
  const byId = (id: string) => experiences.find(experience => experience.id === id)!;
  expect(experienceScene(byId('vagues')).id).toBe('vagues');
  for (const id of ['gravite-lunaire', 'gravite-inversee', 'planete-eau']) expect(experienceScene(byId(id)).id).toBe(id);
  expect(experienceScene({ ...byId('vagues'), scene: null }).id).toBe('calme');
  expect(experienceScene({ ...byId('vagues'), scene: 'absente' }).id).toBe('calme');
  expect(experienceScene({ ...byId('vagues'), scene: '__proto__' }).id).toBe('calme');
});

it('keeps authored order for playable cards and orders upcoming cards by tranche', () => {
  const experiences = loadExperiences();
  const sections = orderedSections(experiences, PREVIEW_CAPABILITIES);
  expect(sections.playable.map(experience => experience.id)).toEqual(experiences
    .filter(experience => experienceState(experience, PREVIEW_CAPABILITIES) === 'playable').map(experience => experience.id));
  expect(sections.soon.map(experience => experience.tranche)).toEqual([...sections.soon.map(experience => experience.tranche)].sort());
});
