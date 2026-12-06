/** Textes d'aide contextuelle C1 : courts, sans jargon de solveur. */

import {
  announceLiveAction,
  publishActionStatus,
  type ActionStatusKind,
} from './actionStatus';

export const HUD_STIR = "Glissez sur l'eau pour l'agiter.";
export const HUD_SWIM = 'Nager : WASD. Q/E : monter/descendre ; F revient en orbite.';
export const HUD_HAND = 'Main : glissez pour déplacer la vue. H pour revenir.';
export const HUD_SCENE_CALM = 'Bac au repos : glissez pour agiter. Le robinet est fermé.';
export const HUD_SCENE_FLOW = 'Écoulement : l’eau passe. Glissez pour agiter.';

export function interactHudForScene(sceneId: string | null | undefined): string {
  if (sceneId === 'calm') return HUD_SCENE_CALM;
  if (sceneId === 'flow') return HUD_SCENE_FLOW;
  return HUD_STIR;
}

const PLACE: Record<string, string> = {
  select: 'Sélectionnez un objet dans le bassin ou dans la liste.',
  interact: HUD_STIR,
  duck: 'Cliquez dans le bassin pour poser un canard.',
  ball: 'Cliquez dans le bassin pour poser une balle.',
  surfboard: 'Cliquez dans le bassin pour poser une planche.',
  rock: 'Cliquez pour poser un rocher.',
  light: 'Cliquez dans le bassin pour placer une lumière.',
  neon: 'Cliquez dans l’eau pour poser un néon immersible.',
  led: 'Cliquez dans le bassin pour poser une LED de piscine.',
  pour: 'Maintenez le clic pour verser.',
  erase: 'Cliquez un objet pour l’effacer.',
};

export function toolHudMessage(tool: string): string {
  return PLACE[tool] ?? HUD_STIR;
}

/** Nage recouvre l’agitation (O3), pas un outil de pose (L4b). */
export function contextHud3D(input: { swim: boolean; tool: string }): string {
  if (input.tool === 'ball') return 'Cliquez dans le bassin pour poser un ballon.';
  if (input.tool !== 'interact') return toolHudMessage(input.tool);
  return input.swim ? HUD_SWIM : HUD_STIR;
}

export function selectionHud(name: string): string {
  return name + ' sélectionné. Déplacez-le dans le bac.';
}

export function tapHud(): string {
  return 'Robinet sélectionné. Déplacez-le dans le bac.';
}

/** Annonce ponctuelle (reset, erreur), jamais les fps. */
export function announceAction(message: string): void {
  announceLiveAction(message);
}

/** État visible d’export / import, plus l’annonce lecteurs d’écran. */
export function publishSceneFileStatus(message: string, kind: ActionStatusKind = 'success'): void {
  publishActionStatus(message, kind);
}

/** Description courte pour lecteurs d’écran. Pas les particules, pas chaque frame. */
export function sceneDescription(input: {
  mode: '2d' | '3d' | 'flex';
  objectCount: number;
  selected: string | null;
  tool: string;
  paused: boolean;
}): string {
  const basin = input.mode === '2d' ? 'Bac 2D' : input.mode === 'flex' ? 'Eau + objets' : 'Bassin 3D';
  const count = input.objectCount === 0
    ? 'aucun objet'
    : input.objectCount === 1 ? '1 objet' : `${input.objectCount} objets`;
  const sel = input.selected ? `, ${input.selected} sélectionné` : '';
  const pause = input.paused ? ', en pause' : '';
  return `${basin}, ${count}${sel}${pause}.`;
}

export function publishSceneDescription(text: string): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('sceneSummary');
  if (el) el.textContent = text;
}
