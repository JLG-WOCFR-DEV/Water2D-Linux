import { StirCommand2D } from './stirCommand2d';

/**
 * Commandes C4 destinées à G7. L’agitation passe toujours par StirCommand2D ;
 * placement et caméra ne l’alimentent pas. Un tap clavier appelle `release()`
 * après le delta pour ne pas rester `isLive`.
 */
export type AimedStirIntent2D = {
  kind: 'stir';
  x: number;
  y: number;
  dx: number;
  dy: number;
  radius: number;
};

export type NumericPlaceIntent2D = {
  kind: 'place';
  object: 'duck' | 'ball' | 'rock' | 'light';
  x: number;
  y: number;
};

export type CameraNavIntent2D = {
  kind: 'camera';
  panX?: number;
  panY?: number;
  zoomFactor?: number;
  recenter?: boolean;
};

export type AimedCommand2D = AimedStirIntent2D | NumericPlaceIntent2D | CameraNavIntent2D;

export function applyAimedStirIntent2D(stir: StirCommand2D, intent: AimedStirIntent2D): void {
  if (intent.kind !== 'stir') throw new Error('commande d’agitation visée invalide');
  if (![intent.x, intent.y, intent.dx, intent.dy, intent.radius].every(Number.isFinite) || intent.radius <= 0) {
    throw new Error('commande d’agitation visée invalide');
  }
  stir.setPose({ x: intent.x, y: intent.y, radius: intent.radius, force: 1 });
  if (!stir.isLive) stir.begin();
  stir.addWorldDelta([intent.dx, intent.dy]);
}

/** Impulsion clavier : un delta, puis relâchement (reliquat au tick suivant). */
export function pulseAimedStirIntent2D(stir: StirCommand2D, intent: AimedStirIntent2D): void {
  applyAimedStirIntent2D(stir, intent);
  stir.release();
}

export function isStirIntent(intent: AimedCommand2D): intent is AimedStirIntent2D {
  return intent.kind === 'stir';
}

export function isNumericPlaceIntent(intent: AimedCommand2D): intent is NumericPlaceIntent2D {
  return intent.kind === 'place';
}

export function isCameraNavIntent(intent: AimedCommand2D): intent is CameraNavIntent2D {
  return intent.kind === 'camera';
}

export function applyNumericPlaceIntent2D(
  intent: NumericPlaceIntent2D,
  drop: (object: NumericPlaceIntent2D['object'], x: number, y: number) => void,
): void {
  if (intent.kind !== 'place') throw new Error('commande de placement invalide');
  if (![intent.x, intent.y].every(Number.isFinite)) throw new Error('commande de placement invalide');
  drop(intent.object, intent.x, intent.y);
}

export function applyCameraNavIntent2D(
  view: { panX: number; panY: number; zoom: number },
  intent: CameraNavIntent2D,
): { panX: number; panY: number; zoom: number; recenter: boolean } {
  if (intent.kind !== 'camera') throw new Error('commande caméra invalide');
  const panX = view.panX + (Number.isFinite(intent.panX) ? intent.panX! : 0);
  const panY = view.panY + (Number.isFinite(intent.panY) ? intent.panY! : 0);
  const zoom = Number.isFinite(intent.zoomFactor) && intent.zoomFactor
    ? Math.min(4, Math.max(0.5, view.zoom * intent.zoomFactor))
    : view.zoom;
  return { panX, panY, zoom, recenter: !!intent.recenter };
}
