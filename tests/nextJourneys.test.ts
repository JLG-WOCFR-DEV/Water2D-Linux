import { describe, expect, it } from 'vitest';
import {
  freeExperienceHref,
  GUIDED_JOURNEYS,
  journeyRouteOf,
  journeyStepHref,
  validateJourneys,
} from '../src/next/play/journeys';
import { loadExperiences, pageTitle } from '../src/next/play/model';

describe('fiche 6 guided journeys', () => {
  it('ships one validated journey whose steps all reference playable experiences with required tools', () => {
    const experiences = loadExperiences();
    expect(GUIDED_JOURNEYS).toHaveLength(1);
    expect(validateJourneys(GUIDED_JOURNEYS, experiences)).toEqual([]);
    const [journey] = GUIDED_JOURNEYS;
    expect(journey.id).toBe('volume-rocher');
    expect(journey.steps.map((step) => step.experienceId)).toEqual(['calme', 'eureka', 'debordement']);
    // Step 1 asks to add the boulder in "Le bac au repos": ball/grab tools must be offered there.
    const calme = experiences.find((item) => item.id === 'calme')!;
    expect(calme.tools).toContain('ball');
    expect(calme.tools).toContain('grab');
    expect(journey.steps[0].initialView).toEqual({ levelMarks: true });
    expect(journey.steps[1].suggestChallenge).toBe(true);
  });

  it('parses valid journey routes, defaults bare journey links to step 1, and rejects invalid ones', () => {
    expect(journeyRouteOf('#/parcours/volume-rocher')).toMatchObject({
      journey: { id: 'volume-rocher' },
      stepIndex: 0,
    });
    expect(journeyRouteOf('#/parcours/volume-rocher/1')).toMatchObject({ stepIndex: 0 });
    expect(journeyRouteOf('#/parcours/volume-rocher/3')).toMatchObject({ stepIndex: 2 });
    expect(journeyRouteOf('#/parcours/volume-rocher/0')).toBeNull();
    expect(journeyRouteOf('#/parcours/volume-rocher/4')).toBeNull();
    expect(journeyRouteOf('#/parcours/inconnu/1')).toBeNull();
    expect(journeyRouteOf('#/play/calme')).toBeNull();
  });

  it('builds step links, direct free-play exit links, and localized browser tab titles', () => {
    expect(journeyStepHref('volume-rocher', 0)).toBe('#/parcours/volume-rocher/1');
    expect(journeyStepHref('volume-rocher', 2)).toBe('#/parcours/volume-rocher/3');
    expect(freeExperienceHref('eureka')).toBe('#/play/eureka');
    expect(pageTitle('#/parcours/volume-rocher/1', 'fr', 'Atelier libre')).toBe(
      'Étape 1/3 · Le bac au repos · Water2D',
    );
    expect(pageTitle('#/parcours/volume-rocher/2', 'en', 'Free workshop')).toBe(
      "Step 2/3 · Archimedes' eureka · Water2D",
    );
  });
});
