/** Messages d'état C1 / G6 : français utile, détail technique à part. */

export type RuntimeErrorKind = 'timeout' | 'asset' | 'gpu' | 'cancel' | 'generic';

export const RUNTIME_STOPPED_TITLE = "La simulation s'est arrêtée.";

export function classifyRuntimeError(raw: string): RuntimeErrorKind {
  const text = raw.toLowerCase();
  if (/\babort\b|annul/.test(text)) return 'cancel';
  if (/gpu|webgpu|device lost|wgsl|shader|getcompilationinfo/.test(text)) return 'gpu';
  if (/\bglb\b|\b404\b|failed to fetch|asset|objet de la scène/.test(text)) return 'asset';
  if (/timeout|timed out|trop de temps/.test(text)) return 'timeout';
  return 'generic';
}

export function runtimeUserMessage(kind: RuntimeErrorKind): string {
  switch (kind) {
    case 'timeout':
      return 'Le chargement a pris trop de temps. Réessayez ou choisissez une autre expérience.';
    case 'asset':
      return "Un objet de la scène n'a pas pu être chargé. Réessayez ou choisissez une autre expérience.";
    case 'gpu':
      return "L'affichage s'est interrompu. Réessayer recrée le rendu ; ce n'est pas une simple reprise.";
    case 'cancel':
      return 'Le lancement a été annulé. Choisissez une expérience pour recommencer.';
    default:
      return "La simulation ne peut plus continuer. Réessayez ou choisissez une autre expérience.";
  }
}

export function isResumeMislabel(label: string): boolean {
  return /^\s*reprendre\s*$/i.test(label);
}
