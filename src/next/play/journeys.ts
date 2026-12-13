import type { I18n } from '../params/types';
import type { ViewSpec } from '../liquid/api';
import type { ExperienceDef } from '../content/schema';

/**
 * Plan 2026-12, fiche 6: guided journeys built from existing playable experiences.
 * Each step asks a short prediction, names a gesture already available in that scene, and invites the visitor to read
 * a visible result (glass graduations in mm, spilled volume in mL, overflow on the desk), with a direct exit to free
 * play at any time. Start with one journey in the catalogue before extending to the other two.
 */
export interface GuidedStep {
  readonly experienceId: string;
  readonly prediction: I18n;
  readonly gesture: I18n;
  readonly observe: I18n;
  /** View flags enabled automatically when entering the scene through the journey. */
  readonly initialView?: Partial<ViewSpec>;
  /** Suggest switching to the Challenge tab when an existing challenge already measures this step's quantity. */
  readonly suggestChallenge?: boolean;
}

export interface GuidedJourney {
  readonly id: string;
  readonly title: I18n;
  readonly summary: I18n;
  readonly steps: readonly GuidedStep[];
}

export interface JourneyRoute {
  readonly journey: GuidedJourney;
  readonly stepIndex: number;
}

export const GUIDED_JOURNEYS: readonly GuidedJourney[] = Object.freeze([
  {
    id: 'volume-rocher',
    title: {
      fr: 'Où va le volume du rocher ?',
      en: "Where does the boulder's volume go?",
    },
    summary: {
      fr: 'Trois expériences pour voir l’eau monter, céder sa place et déborder.',
      en: 'Three experiments to see water rise, make room for a solid, and overflow.',
    },
    steps: [
      {
        experienceId: 'calme',
        prediction: {
          fr: 'Si vous plongez le gros rocher (2,1 L), de combien le niveau monte-t-il ?',
          en: 'If you drop the boulder (2.1 L), how much does the water level rise?',
        },
        gesture: {
          fr: 'Ouvrez Ajouter → Gros rocher, puis laissez l’eau se calmer.',
          en: 'Open Add → Boulder, then let the water settle.',
        },
        observe: {
          fr: 'Lisez les graduations sur la vitre : environ +9 mm (2,1 L répartis sur 60 × 40 cm).',
          en: 'Read the scale on the glass: about +9 mm (2.1 L spread across 60 × 40 cm).',
        },
        initialView: { levelMarks: true },
      },
      {
        experienceId: 'eureka',
        prediction: {
          fr: 'Dans un bac déjà plein à ras bord, où passe le volume de la balle ?',
          en: 'In a tank already full to the brim, where does the ball’s volume go?',
        },
        gesture: {
          fr: 'Saisissez la balle et enfoncez-la doucement sous la surface.',
          en: 'Grab the ball and push it gently under the surface.',
        },
        observe: {
          fr: 'L’eau chassée déborde : son volume égale celui de la balle immergée (~113 mL ; lisible en mode Défi).',
          en: 'Displaced water spills over: its volume matches the submerged ball (~113 mL; readable in Challenge mode).',
        },
        suggestChallenge: true,
      },
      {
        experienceId: 'debordement',
        prediction: {
          fr: 'Une fois l’aquarium plein, que devient chaque goutte versée en plus ?',
          en: 'Once the aquarium is full, where does every extra drop from the tap go?',
        },
        gesture: {
          fr: 'Regardez le robinet remplir le bac, puis ralentissez ou rembobinez dans la barre de temps.',
          en: 'Watch the tap fill the tank, then slow down or rewind with the time bar.',
        },
        observe: {
          fr: 'Les 9 mm sous le bord se comblent vite, puis le trop-plein (~1,2 L) coule sur le bureau.',
          en: 'The last 9 mm fill quickly, then the excess (~1.2 L) spills over the rim onto the desk.',
        },
      },
    ],
  },
]);

const JOURNEY_HASH = /^#\/parcours\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/([1-9][0-9]*))?\/?$/;

export function journeyById(id: string): GuidedJourney | null {
  return GUIDED_JOURNEYS.find((journey) => journey.id === id) ?? null;
}

/** Parses `#/parcours/<id>` or `#/parcours/<id>/<1..N>`; returns null when unknown or out of range. */
export function journeyRouteOf(hash: string): JourneyRoute | null {
  const match = JOURNEY_HASH.exec(hash);
  if (!match) return null;
  const journey = journeyById(match[1]);
  if (!journey) return null;
  const stepNumber = match[2] ? Number(match[2]) : 1;
  if (!Number.isInteger(stepNumber) || stepNumber < 1 || stepNumber > journey.steps.length) return null;
  return { journey, stepIndex: stepNumber - 1 };
}

export function journeyStepHref(journeyId: string, stepIndex: number): string {
  return `#/parcours/${journeyId}/${stepIndex + 1}`;
}

export function freeExperienceHref(experienceId: string): string {
  return `#/play/${experienceId}`;
}

/** Validates every journey against the authored catalogue (all steps reference playable experiences). */
export function validateJourneys(
  journeys: readonly GuidedJourney[],
  experiences: readonly ExperienceDef[],
): string[] {
  const byId = new Map(experiences.map((item) => [item.id, item]));
  const problems: string[] = [];
  for (const journey of journeys) {
    if (!journey.steps.length) problems.push(`${journey.id}: empty steps`);
    for (const locale of ['fr', 'en'] as const) {
      if (!journey.title[locale].trim()) problems.push(`${journey.id}: empty title.${locale}`);
      if (!journey.summary[locale].trim()) problems.push(`${journey.id}: empty summary.${locale}`);
    }
    for (const [index, step] of journey.steps.entries()) {
      const exp = byId.get(step.experienceId);
      if (!exp || !exp.scene) problems.push(`${journey.id}[${index}]: unknown experience ${step.experienceId}`);
      for (const locale of ['fr', 'en'] as const) {
        if (!step.prediction[locale].trim()) problems.push(`${journey.id}[${index}]: empty prediction.${locale}`);
        if (!step.gesture[locale].trim()) problems.push(`${journey.id}[${index}]: empty gesture.${locale}`);
        if (!step.observe[locale].trim()) problems.push(`${journey.id}[${index}]: empty observe.${locale}`);
      }
    }
  }
  return problems;
}
