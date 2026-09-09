/** Cible clavier C1/G7 : les raccourcis ne s’appliquent pas pendant une saisie. */

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (target == null || typeof Element === 'undefined') return false;
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  if (typeof HTMLElement !== 'undefined' && el instanceof HTMLElement && el.isContentEditable) return true;
  return !!el.closest('input, select, textarea, [contenteditable="true"]');
}

export function isButtonLikeKeyboardTarget(target: EventTarget | null): boolean {
  if (target == null || typeof Element === 'undefined') return false;
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  return !!el.closest('button, summary, a[href], [role="button"]');
}
