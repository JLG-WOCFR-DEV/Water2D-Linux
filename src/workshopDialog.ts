/** Dialogues natifs Aide / Bibliothèque : une modale, focus contenu, retour à l’ouvreur. */

export const WORKSHOP_DIALOG_IDS = ['helpDialog', 'libraryDialog'] as const;
export type WorkshopDialogId = (typeof WORKSHOP_DIALOG_IDS)[number];

const openers = new Map<string, HTMLElement | null>();
let switching = false;

function dialogEl(id: string): HTMLDialogElement | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(id);
  return el instanceof HTMLDialogElement ? el : null;
}

export function isWorkshopDialogOpen(): boolean {
  return WORKSHOP_DIALOG_IDS.some(id => dialogEl(id)?.open);
}

export function closeWorkshopDialog(id: WorkshopDialogId): void {
  const el = dialogEl(id);
  if (el?.open) el.close();
}

export function closeAllWorkshopDialogs(): void {
  for (const id of WORKSHOP_DIALOG_IDS) closeWorkshopDialog(id);
}

function focusIfVisible(el: HTMLElement | null): boolean {
  if (!el?.isConnected) return false;
  if (el.hidden) return false;
  if (el.getClientRects().length === 0) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

export function restoreWorkshopOpener(id: WorkshopDialogId): void {
  if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') return;
  const opener = openers.get(id) ?? null;
  openers.delete(id);
  const dialog = dialogEl(id);
  const openerId = dialog?.dataset.openerId;
  const named = openerId ? document.getElementById(openerId) : null;
  if (focusIfVisible(opener)) return;
  if (named instanceof HTMLElement && focusIfVisible(named)) return;
  const more = document.getElementById('modebarMore');
  if (more instanceof HTMLElement && focusIfVisible(more)) return;
  const canvas = document.getElementById('c');
  if (canvas instanceof HTMLElement) canvas.focus({ preventScroll: true });
}

export function openWorkshopDialog(
  id: WorkshopDialogId,
  opener: HTMLElement | null,
  initialFocusId?: string,
): void {
  if (typeof document === 'undefined') return;
  switching = true;
  try {
    for (const other of WORKSHOP_DIALOG_IDS) {
      if (other !== id) closeWorkshopDialog(other);
    }
  } finally {
    switching = false;
  }
  const el = dialogEl(id);
  if (!el) return;
  openers.set(id, opener);
  if (opener?.id) el.dataset.openerId = opener.id;
  opener?.setAttribute('aria-expanded', 'true');
  if (!el.open) el.showModal();
  const initial = initialFocusId ? document.getElementById(initialFocusId) : null;
  if (initial instanceof HTMLElement) initial.focus({ preventScroll: true });
}

export function focusableInDialog(dialog: ParentNode): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter(node => !node.hidden && node.getClientRects().length > 0);
}

export function trapWorkshopDialogTab(event: { key: string; shiftKey: boolean; preventDefault(): void }): boolean {
  if (event.key !== 'Tab' || typeof document === 'undefined') return false;
  const dialog = WORKSHOP_DIALOG_IDS.map(dialogEl).find(el => el?.open);
  if (!dialog) return false;
  const items = focusableInDialog(dialog);
  event.preventDefault();
  if (!items.length) {
    dialog.focus();
    return true;
  }
  const current = items.indexOf(document.activeElement as HTMLElement);
  const len = items.length;
  const from = current < 0 ? (event.shiftKey ? 0 : len - 1) : current;
  const next = event.shiftKey ? (from - 1 + len) % len : (from + 1) % len;
  items[next]?.focus({ preventScroll: true });
  return true;
}

export function wireWorkshopDialogs(): void {
  if (typeof document === 'undefined') return;
  for (const id of WORKSHOP_DIALOG_IDS) {
    const el = dialogEl(id);
    if (!el || el.dataset.dialogWired === '1') continue;
    el.dataset.dialogWired = '1';
    el.addEventListener('close', () => {
      const openerId = el.dataset.openerId;
      if (openerId) document.getElementById(openerId)?.setAttribute('aria-expanded', 'false');
      if (switching) {
        openers.delete(id);
        return;
      }
      queueMicrotask(() => restoreWorkshopOpener(id));
    });
  }
}
