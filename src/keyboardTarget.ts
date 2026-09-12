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

export function isWorkshopDialogElement(el: Element | null): boolean {
  if (!el || typeof HTMLDialogElement === 'undefined') return false;
  const dialog = el.closest('dialog');
  return dialog instanceof HTMLDialogElement && dialog.open;
}

/** Raccourcis de scène : ignorés dans un champ, une modale, ou un menu Ajouter. */
export function isSceneShortcutSuppressed(target: EventTarget | null): boolean {
  if (isEditableKeyboardTarget(target)) return true;
  if (typeof document === 'undefined') return false;
  if (typeof Element !== 'undefined' && target instanceof Element && isWorkshopDialogElement(target)) return true;
  for (const id of ['helpDialog', 'libraryDialog']) {
    const el = document.getElementById(id);
    if (el instanceof HTMLDialogElement && el.open) return true;
  }
  const menu = document.getElementById('addMenu');
  if (menu && !menu.hidden) return true;
  return false;
}
