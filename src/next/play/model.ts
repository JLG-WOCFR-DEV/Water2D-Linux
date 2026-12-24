import experiencesDocument from '../content/experiences.json';
import { TRANCHES, validateExperiences, type ExperienceDef, type Tranche } from '../content/schema';
import type { LiquidCapability } from '../liquid/api';
import { runtimeFor } from '../liquid/capabilities';
import { productBaseScene } from '../liquid/productTank';
import { sceneById } from '../content/scenes';
import { AQUARIUM_TABLE_IDS, AQUARIUM_TABLE_TRIALS } from '../content/scenes/aquariumTableScene';
import { CUVE_ID } from '../content/scenes/cuveScene';
import type { SceneDoc4 } from '../scene-v2/types';
import { journeyRouteOf } from './journeys';

export type PlayRoute =
  | { readonly kind: 'home' }
  | { readonly kind: 'experience'; readonly id: string }
  | { readonly kind: 'other' };
export interface ExperienceSections {
  readonly playable: readonly ExperienceDef[];
  readonly soon: readonly ExperienceDef[];
}

/** Reads the authored document through its strict content validator before it reaches the UI. */
export function loadExperiences(): readonly ExperienceDef[] {
  const result = validateExperiences(experiencesDocument);
  if (!result.ok) throw new Error(`Invalid experiences content: ${result.detail}`);
  return result.value;
}

/** The experience the app opens on: the pebble held above the aquarium (decision of the user, 23 December 2026). */
export const HOME_EXPERIENCE = AQUARIUM_TABLE_IDS.large;
/** An address that names nothing. The free workshop has its own, `#/atelier`. */
export const isHomeHash = (hash: string): boolean => hash === '' || hash === '#' || hash === '#/';

/**
 * E1b: the same aquarium on two narrower trays (aquariumTableScene.ts). Dev builds only: a bench opens them by their
 * route; no list, card or journey shows them, and the published build does not know them. K4: the round vessel by day
 * too; « La mer qui s'allume » (K7) is the same one in the dark.
 */
const BENCH_EXPERIENCES: readonly ExperienceDef[] = import.meta.env.DEV
  ? [
      ...AQUARIUM_TABLE_TRIALS.map(([band, id]): ExperienceDef => ({
        id,
        tranche: 'T6',
        title: {
          fr: `Aquarium sur la table, pilote (${band})`,
          en: `Aquarium on the table, pilot (${band})`,
        },
        summary: {
          fr: 'Banc E1b : le galet et le débordement.',
          en: 'E1b bench: the pebble and the overflow.',
        },
        scene: id,
        tools: ['stir', 'grab', 'time', 'orbit'],
        requires: ['rewind'],
        science: null,
      })),
      {
        id: CUVE_ID,
        tranche: 'T6',
        title: { fr: 'Cuve ronde, pilote', en: 'Round vessel, pilot' },
        summary: {
          fr: 'Banc K4 : une cuve ronde ouverte.',
          en: 'K4 bench: a round open vessel.',
        },
        scene: CUVE_ID,
        tools: ['stir', 'light', 'forces', 'time', 'orbit'],
        requires: ['rewind'],
        science: null,
      },
    ]
  : [];

/** The experience a route names: one of the catalogue, or a bench pilot in a dev build. */
export function experienceById(id: string): ExperienceDef | undefined {
  return (
    loadExperiences().find((definition) => definition.id === id) ??
    BENCH_EXPERIENCES.find((definition) => definition.id === id)
  );
}

export function experienceRuntime(definition: ExperienceDef): 'apic' | null {
  // A capability alone must not expose Colladon's unimplemented jet as a fallback calm tank.
  if (!definition.scene || !sceneById(definition.scene)) return null;
  return runtimeFor(definition.requires);
}

export function experienceState(
  definition: ExperienceDef,
  _available?: readonly LiquidCapability[],
): 'playable' | 'soon' {
  return experienceRuntime(definition) === null ? 'soon' : 'playable';
}

export function experienceScene(definition: ExperienceDef): SceneDoc4 {
  const sceneId = definition.scene;
  return (sceneId && sceneById(sceneId)) || productBaseScene();
}

const experienceIds = new Set(
  [...loadExperiences(), ...BENCH_EXPERIENCES].map((definition) => definition.id),
);
const playExperience = /^#\/play\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function routeOf(hash: string): PlayRoute {
  if (hash === '#/play' || hash === '#/play/') return { kind: 'home' };
  const match = playExperience.exec(hash);
  if (match) return experienceIds.has(match[1]) ? { kind: 'experience', id: match[1] } : { kind: 'home' };
  return { kind: 'other' };
}

export function orderedSections(
  definitions: readonly ExperienceDef[],
  available: readonly LiquidCapability[],
): ExperienceSections {
  const playable = definitions.filter((definition) => experienceState(definition, available) === 'playable');
  const trancheIndex = (tranche: Tranche) => TRANCHES.indexOf(tranche);
  const soon = definitions
    .map((definition, index) => ({ definition, index }))
    .filter(({ definition }) => experienceState(definition, available) === 'soon')
    .sort(
      (left, right) =>
        trancheIndex(left.definition.tranche) - trancheIndex(right.definition.tranche) ||
        left.index - right.index,
    )
    .map(({ definition }) => definition);
  return { playable, soon };
}

/** A2: experiences grouped by tranche, in the tranches' order and the authored order inside each; empty groups left out. */
export function byTranche(
  definitions: readonly ExperienceDef[],
): readonly { readonly tranche: Tranche; readonly definitions: readonly ExperienceDef[] }[] {
  return TRANCHES.map((tranche) => ({
    tranche,
    definitions: definitions.filter((definition) => definition.tranche === tranche),
  })).filter((group) => group.definitions.length > 0);
}

/** A2: the browser tab's title for a route (the experience's name first, so tabs and history tell them apart). */
export function pageTitle(hash: string, locale: 'fr' | 'en', workshop: string): string {
  const journey = journeyRouteOf(hash);
  if (journey) {
    const step = journey.journey.steps[journey.stepIndex];
    const definition = loadExperiences().find((item) => item.id === step.experienceId);
    const label = locale === 'en' ? 'Step' : 'Étape';
    const expName = definition ? definition.title[locale] : journey.journey.title[locale];
    return `${label} ${journey.stepIndex + 1}/${journey.journey.steps.length} · ${expName} · Water2D`;
  }
  const route = routeOf(isHomeHash(hash) ? `#/play/${HOME_EXPERIENCE}` : hash);
  if (route.kind === 'experience') {
    const definition = experienceById(route.id);
    if (definition) return `${definition.title[locale]} · Water2D`;
  }
  if (hash === '#/styleguide') return locale === 'en' ? 'Components · Water2D' : 'Composants · Water2D';
  if (route.kind === 'home') return locale === 'en' ? 'Experiments · Water2D' : 'Expériences · Water2D';
  return `${workshop} · Water2D`;
}
