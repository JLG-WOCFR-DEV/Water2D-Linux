import { expect, it } from 'vitest';
import { PREVIEW_CAPABILITIES } from '../src/next/liquid/capabilities';
import {
  experienceRuntime,
  experienceScene,
  experienceState,
  loadExperiences,
  orderedSections,
  routeOf,
} from '../src/next/play/model';

it('validates the complete authored catalogue before exposing its 50 experiences', () => {
  const experiences = loadExperiences();
  expect(experiences).toHaveLength(50);
  expect(experiences.map((experience) => experience.id)).toContain('piscine-nuit');
  expect(experiences.map((experience) => experience.id)).toContain('mer-lumineuse');
  expect(experiences.map((experience) => experience.id)).toEqual(expect.arrayContaining(['moulin', 'ecluse', 'siphon', 'crique', 'souffleur', 'canal-essai', 'verre-eau']));
  expect(experiences.map((experience) => experience.id)).toContain('encre');
});

it('chooses the runtime from each experience requirements and routes only known experiences', () => {
  const experiences = loadExperiences();
  const byId = (id: string) => experiences.find((experience) => experience.id === id)!;
  expect(experienceRuntime(byId('calme'))).toBe('apic');
  expect(experienceRuntime(byId('vagues'))).toBe('apic');
  expect(experienceRuntime(byId('gravite-inversee'))).toBe('apic');
  expect(experienceRuntime(byId('lacher-balle'))).toBe('apic'); // bodies on APIC since V2-12
  expect(experienceRuntime(byId('gravite-lunaire'))).toBe('apic');
  expect(experienceRuntime(byId('planete-eau'))).toBe('apic');
  expect(experienceState(byId('planete-eau'))).toBe('playable');
  for (const id of ['ondes-faraday', 'seau-newton']) {
    expect(experienceRuntime(byId(id))).toBe('apic');
    expect(experienceState(byId(id))).toBe('playable');
    expect(experienceScene(byId(id)).id).toBe(id);
  }
  for (const id of ['encre', 'doigts-rayleigh', 'miel', 'vinaigrette', 'tour-densite', 'eureka']) {
    expect(experienceState(byId(id))).toBe('playable');
    expect(experienceScene(byId(id)).id).toBe(id);
  }
  for (const id of ['fontaine-colladon', 'goutte-apesanteur']) {
    expect(experienceState(byId(id))).toBe('playable');
    expect(experienceScene(byId(id)).id).toBe(id);
  }
  expect(experienceRuntime({ ...byId('calme'), scene: null })).toBeNull();
  expect(routeOf('#/play')).toEqual({ kind: 'home' });
  expect(routeOf('#/play/vagues')).toEqual({ kind: 'experience', id: 'vagues' });
  expect(routeOf('#/play/not-real')).toEqual({ kind: 'home' });
  expect(routeOf('#/water')).toEqual({ kind: 'other' });
});

it('uses each authored T1/T2 scene and preserves the product fallback for unknown or absent scenes', () => {
  const experiences = loadExperiences();
  const byId = (id: string) => experiences.find((experience) => experience.id === id)!;
  expect(experienceScene(byId('vagues')).id).toBe('vagues');
  for (const id of ['gravite-lunaire', 'gravite-inversee', 'planete-eau'])
    expect(experienceScene(byId(id)).id).toBe(id);
  expect(experienceScene({ ...byId('vagues'), scene: null }).id).toBe('calme');
  expect(experienceScene({ ...byId('vagues'), scene: 'absente' }).id).toBe('calme');
  expect(experienceScene({ ...byId('vagues'), scene: '__proto__' }).id).toBe('calme');
});

it('keeps authored order for playable cards and orders upcoming cards by tranche', () => {
  const experiences = loadExperiences();
  const sections = orderedSections(experiences, PREVIEW_CAPABILITIES);
  expect(sections.playable.map((experience) => experience.id)).toEqual(
    experiences
      .filter((experience) => experienceState(experience, PREVIEW_CAPABILITIES) === 'playable')
      .map((experience) => experience.id),
  );
  expect(sections.soon.map((experience) => experience.tranche)).toEqual(
    [...sections.soon.map((experience) => experience.tranche)].sort(),
  );
});

it('A2: groups the catalogue in the six tranches, in order, and names the browser tab after the place', async () => {
  const { byTranche, pageTitle } = await import('../src/next/play/model');
  const { playCopy } = await import('../src/next/ui/copy');
  const groups = byTranche(loadExperiences());
  expect(groups.map((group) => group.tranche)).toEqual(['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
  expect(groups.flatMap((group) => group.definitions)).toHaveLength(50);
  expect(groups[0].definitions[0].id).toBe('calme');
  for (const group of groups)
    for (const locale of ['fr', 'en'] as const)
      expect(playCopy[`tranche${group.tranche}`][locale].length).toBeGreaterThan(0);
  expect(pageTitle('#/play/vague-solitaire', 'fr', 'Atelier libre')).toBe('Vague solitaire · Water2D');
  expect(pageTitle('#/play/vague-solitaire', 'en', 'Free workshop')).toBe('Solitary wave · Water2D');
  expect(pageTitle('#/play', 'fr', 'Atelier libre')).toBe('Expériences · Water2D');
  expect(pageTitle('#/atelier', 'fr', 'Atelier libre')).toBe('Atelier libre · Water2D');
  for (const home of ['', '#', '#/'])
    expect(pageTitle(home, 'fr', 'Atelier libre')).toBe('Le galet et l’aquarium · Water2D');
});

it('opens on the pebble held above the aquarium, an experience of the catalogue', async () => {
  const { HOME_EXPERIENCE, isHomeHash } = await import('../src/next/play/model');
  const { HELD_AT_START } = await import('../src/next/play/held');
  const home = loadExperiences().find((experience) => experience.id === HOME_EXPERIENCE)!;
  expect(experienceState(home)).toBe('playable');
  expect(experienceScene(home).bodies.map((body) => body.id)).toEqual(HELD_AT_START[experienceScene(home).id]);
  expect(['', '#', '#/'].every(isHomeHash)).toBe(true);
  expect(isHomeHash('#/atelier')).toBe(false);
});
