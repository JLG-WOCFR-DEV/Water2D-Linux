import {
  Camera, CircleHelp, Copy, Download, Focus, FolderOpen, House, Library, Lightbulb,
  LightbulbOff, Moon, Orbit, Pause, Pencil, Play, Plus, RotateCcw, Save, Square,
  Sun, Trash2, Undo2, Redo2, Upload, Volume2, VolumeX, WavesLadder, X, Droplets, ScatterChart, Waves, PanelRightClose, createElement,
} from 'lucide';

const icons = {
  camera: Camera, help: CircleHelp, copy: Copy, download: Download, focus: Focus,
  folder: FolderOpen, home: House, library: Library, light: Lightbulb,
  'light-off': LightbulbOff, moon: Moon, orbit: Orbit, pause: Pause, pencil: Pencil,
  play: Play, plus: Plus, reset: RotateCcw, save: Save, stop: Square, sun: Sun,
  trash: Trash2, undo: Undo2, redo: Redo2, upload: Upload, volume: Volume2,
  mute: VolumeX, swim: WavesLadder, close: X, water: Droplets, particles: ScatterChart, splash: Waves, piston: PanelRightClose,
};
type ActionIcon = keyof typeof icons;

export function actionHasVisibleLabel(button: { dataset: { actionLabel?: string } }): boolean {
  return button.dataset.actionLabel === 'visible';
}

/** Keep the action's name, help and glyph together, including asynchronous states. */
export function setActionIcon(button: HTMLElement, label: string, icon: ActionIcon, help = label): void {
  button.dataset.actionIcon = icon;
  button.classList.add('icon-action');
  const visible = actionHasVisibleLabel(button);
  button.classList.toggle('icon-action-labeled', visible);
  button.setAttribute('aria-label', label);
  button.title = help;
  const svg = createElement(icons[icon], { width: 20, height: 20, 'stroke-width': 1.8,
    'aria-hidden': 'true', focusable: 'false' });
  const text = document.createElement('span');
  text.className = visible ? 'action-label' : 'sr-only';
  text.textContent = label;
  button.replaceChildren(svg, text);
}

export function setPlaybackAction(button: HTMLElement, label: 'Pause' | 'Reprendre' | 'Simulation arrêtée'): void {
  setActionIcon(button, label, label === 'Pause' ? 'pause' : label === 'Reprendre' ? 'play' : 'stop');
}

export function wireActionIcons(): void {
  for (const button of document.querySelectorAll<HTMLElement>('[data-action-icon]')) {
    const icon = button.dataset.actionIcon as ActionIcon;
    if (!(icon in icons)) continue;
    const label = button.getAttribute('aria-label') || button.textContent?.trim() || button.title;
    setActionIcon(button, label, icon, button.title || label);
  }
  for (const button of document.querySelectorAll<HTMLElement>('#tools button, #modebarMore, #inspToggle')) {
    if (button.closest('#addMenu')) continue;
    button.classList.add('icon-action');
    if (!button.hasAttribute('aria-label')) button.setAttribute('aria-label', button.title);
    button.querySelector('.tool-lab')?.classList.add('sr-only');
  }
  wireIconHelp();
}

/** Native titles remain the fallback. This also exposes help on keyboard focus. */
function wireIconHelp(): void {
  const tooltip = document.createElement('div');
  tooltip.className = 'icon-help';
  tooltip.popover = 'manual';
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'tooltip');
  document.body.append(tooltip);
  let anchor: HTMLElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => { tooltip.hidePopover(); tooltip.hidden = true; anchor = null; };
  const later = () => { clearTimeout(hideTimer); hideTimer = setTimeout(hide, 150); };
  const show = (target: EventTarget | null) => {
    const button = target instanceof Element ? target.closest<HTMLElement>('.icon-action') : null;
    if (!button || button.matches(':disabled')) return;
    clearTimeout(hideTimer);
    anchor = button;
    // Keep modal semantics; the popover escapes transformed/clipped dialog bounds.
    tooltip.hidePopover();
    (button.closest('dialog') || document.body).append(tooltip);
    tooltip.textContent = button.title || button.getAttribute('aria-label');
    tooltip.hidden = false;
    tooltip.showPopover();
    const rect = button.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    tooltip.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2))}px`;
    tooltip.style.top = `${rect.bottom + height + 8 < innerHeight ? rect.bottom + 6 : Math.max(8, rect.top - height - 6)}px`;
  };
  document.addEventListener('pointerover', event => {
    if (event.target === tooltip) clearTimeout(hideTimer);
    else if (event.pointerType !== 'touch') show(event.target);
  });
  document.addEventListener('pointerout', event => {
    if (event.target === tooltip || (event.target instanceof Node && anchor?.contains(event.target))) later();
  });
  document.addEventListener('focusin', event => {
    if (event.target instanceof Element && event.target.matches(':focus-visible')) show(event.target);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
  document.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
}
