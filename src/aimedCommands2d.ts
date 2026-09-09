import { StirCommand2D } from './stirCommand2d';

/**
 * Commandes C4 destinées à G7. L’UI clavier n’est pas branchée ici.
 * L’agitation passe toujours par StirCommand2D ; placement et caméra ne l’alimentent pas.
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
  object: 'duck' | 'ball' | 'rock';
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

export function isStirIntent(intent: AimedCommand2D): intent is AimedStirIntent2D {
  return intent.kind === 'stir';
}

export function isCameraNavIntent(intent: AimedCommand2D): intent is CameraNavIntent2D {
  return intent.kind === 'camera';
}

export function isNumericPlaceIntent(intent: AimedCommand2D): intent is NumericPlaceIntent2D {
  return intent.kind === 'place';
}
