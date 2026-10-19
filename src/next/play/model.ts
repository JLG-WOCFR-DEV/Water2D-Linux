import experiencesDocument from '../content/experiences.json';
import { TRANCHES, validateExperiences, type ExperienceDef, type Tranche } from '../content/schema';
import type { LiquidCapability } from '../liquid/api';
import { runtimeFor } from '../liquid/capabilities';
import { productBaseScene } from '../liquid/productTank';
import { sceneById } from '../content/scenes';
import type { SceneDoc4 } from '../scene-v2/types';

export type PlayRoute = { readonly kind: 'home' } | { readonly kind: 'experience'; readonly id: string } | { readonly kind: 'other' };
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

export function experienceRuntime(definition: ExperienceDef): 'apic' | null {
  // A capability alone must not expose Colladon's unimplemented jet as a fallback calm tank.
  if (!definition.scene || !sceneById(definition.scene)) return null;
  return runtimeFor(definition.requires);
}

export function experienceState(definition: ExperienceDef, _available?: readonly LiquidCapability[]): 'playable' | 'soon' {
  return experienceRuntime(definition) === null ? 'soon' : 'playable';
}

export function experienceScene(definition: ExperienceDef): SceneDoc4 {
  const sceneId = definition.scene;
  return (sceneId && sceneById(sceneId)) || productBaseScene();
}

const experienceIds = new Set(loadExperiences().map(definition => definition.id));
const playExperience = /^#\/play\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function routeOf(hash: string): PlayRoute {
  if (hash === '#/play' || hash === '#/play/') return { kind: 'home' };
  const match = playExperience.exec(hash);
  if (match) return experienceIds.has(match[1]) ? { kind: 'experience', id: match[1] } : { kind: 'home' };
  return { kind: 'other' };
}

export function orderedSections(definitions: readonly ExperienceDef[], available: readonly LiquidCapability[]): ExperienceSections {
  const playable = definitions.filter(definition => experienceState(definition, available) === 'playable');
  const trancheIndex = (tranche: Tranche) => TRANCHES.indexOf(tranche);
  const soon = definitions
    .map((definition, index) => ({ definition, index }))
    .filter(({ definition }) => experienceState(definition, available) === 'soon')
    .sort((left, right) => trancheIndex(left.definition.tranche) - trancheIndex(right.definition.tranche) || left.index - right.index)
    .map(({ definition }) => definition);
  return { playable, soon };
}
