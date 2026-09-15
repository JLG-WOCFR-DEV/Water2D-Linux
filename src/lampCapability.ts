import type { FluidRendererKind3D } from './fluidRenderer3d';

/** Keep this in sync with each renderer's actual setLights implementation. */
export const LAMP_CAPABILITY_3D: Readonly<Record<FluidRendererKind3D, boolean>> = Object.freeze({
  hybrid: true, ssfr: true, heightfield: true, billboard: false,
});

export function lampCapabilityMessage(kind: FluidRendererKind3D | '2d'): string | null {
  if (kind === '2d' || LAMP_CAPABILITY_3D[kind]) return null;
  const name = kind === 'heightfield' ? 'Le rendu Eau calme' : 'Le rendu Particules';
  return `${name} ne prend pas en charge l’éclairage par lampes. Elles restent enregistrées dans la scène. Passez au rendu Hybride pour les utiliser.`;
}

export function paintLampCapability(kind: FluidRendererKind3D | '2d'): void {
  if (typeof document === 'undefined') return;
  const message = lampCapabilityMessage(kind);
  for (const notice of document.querySelectorAll<HTMLElement>('[data-lamp-capability]')) {
    notice.hidden = !message;
    const copy = notice.querySelector('[data-lamp-capability-copy]');
    if (copy) copy.textContent = message;
  }
  for (const control of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('#insp_lamp input, #insp_lamp select')) {
    control.disabled = !!message;
  }
  const add = document.querySelector<HTMLButtonElement>('#addMenu [data-tool="light"]');
  if (add) {
    add.disabled = !!message;
    add.title = message ? 'Lampes indisponibles avec ce rendu' : 'Placer une lumière';
    if (message) add.setAttribute('aria-describedby', 'addLampCapability');
    else add.removeAttribute('aria-describedby');
  }
}
