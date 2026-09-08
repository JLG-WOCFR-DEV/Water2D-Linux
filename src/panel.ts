import { SSFR_VIEW_OPTIONS } from './ssfr';
import {
  Bird, Circle, Eraser, GlassWater, Lightbulb, Mountain, MousePointer2,
  PanelLeftClose, SlidersHorizontal, Waves, createIcons
} from 'lucide';

/** DialKit-style chrome: accordion already in HTML, reset per folder and global. */

export function resetControls(root: ParentNode, skipIds: string[] = ['o_preset']): void {
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
    if (!el.id || skipIds.includes(el.id)) continue;
    const type = 'type' in el ? el.type : '';
    if (type === 'button' || type === 'submit') continue;
    if (type === 'checkbox') {
      const box = el as HTMLInputElement;
      if (box.checked === box.defaultChecked) continue;
      box.checked = box.defaultChecked;
      box.dispatchEvent(new Event('change'));
      continue;
    }
    const opts = 'options' in el ? [...(el as HTMLSelectElement).options] : null;
    const def = opts
      ? (opts.find(o => o.defaultSelected)?.value ?? el.value)
      : (el as HTMLInputElement).defaultValue;
    if (el.value === def) continue;
    el.value = def;
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  }
}

export function resetPanelControls(body: ParentNode, preset: HTMLSelectElement | null): void {
  resetControls(body);
  if (!preset) return;
  preset.value = 'med';
  preset.dispatchEvent(new Event('change'));
}

const HIDE_IN_3D = ['Trou', 'Lumière'];
const HIDE_IDS_3D = [
  'o_liquidSurface', 'o_caustics', 'o_refr', 'o_foamT', 'o_foamG', 'o_foamD', 'o_scatt',
  'o_iso', 'o_ptR', 'o_smth',
];
const SHOW_ONLY_3D = ['o_cf', 'o_box3', 'o_sunAz3', 'o_sunEl3', 'o_keyI3', 'o_fillI3', 'o_cutaway', 'o_tapZ', 'o_ambiance3'];
const SHOW_SHAPE = ['o_shapeK', 'o_solidPts'];

export const VIEW_OPTIONS_2D: { value: string; label: string }[] = [
  { value: 'liq', label: 'Liquide (rendu final)' },
  { value: 'part', label: 'Particules (boules)' },
  { value: 'spd', label: 'Vitesse' },
  { value: 'press', label: 'Pression λ' },
  { value: 'vort', label: 'Vorticité' },
  { value: 'nbr', label: 'Voisins / particule' }
];

export type PanelMode = '2d' | 'pbf' | 'flex' | '3d';
export type UiDepth = 'simple' | 'expert';
export const UI_DEPTH_KEY = 'water2d.uiDepth';

export function parseUiDepth(raw: unknown): UiDepth {
  return raw === 'expert' ? 'expert' : 'simple';
}

export function loadUiDepth(): UiDepth {
  try {
    return parseUiDepth(globalThis.localStorage?.getItem(UI_DEPTH_KEY));
  } catch {
    return 'simple';
  }
}

export function saveUiDepth(depth: UiDepth): void {
  try { globalThis.localStorage?.setItem(UI_DEPTH_KEY, depth); } catch { /* quota / privé */ }
}

export function applyUiDepth(depth: UiDepth): void {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('ui-simple', depth === 'simple');
  document.body.classList.toggle('ui-expert', depth === 'expert');
  const simple = document.getElementById('uiSimple');
  const expert = document.getElementById('uiExpert');
  simple?.setAttribute('aria-pressed', depth === 'simple' ? 'true' : 'false');
  expert?.setAttribute('aria-pressed', depth === 'expert' ? 'true' : 'false');
  syncChromeOffset();
}

export function syncChromeOffset(): void {
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('modebar');
  if (!bar) return;
  document.documentElement.style.setProperty('--chrome-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
}

function watchChromeOffset(): void {
  if (typeof document === 'undefined') return;
  const sync = () => syncChromeOffset();
  sync();
  addEventListener('resize', sync);
  visualViewport?.addEventListener('resize', sync);
  matchMedia('(max-width: 720px)').addEventListener('change', sync);
  matchMedia('(max-height: 500px)').addEventListener('change', sync);
  const bar = document.getElementById('modebar');
  if (bar && typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(bar);
  requestAnimationFrame(sync);
}

export function setInspectorSelection(hasSelection: boolean): void {
  if (typeof document === 'undefined') return;
  const inspector = document.getElementById('insp');
  const toggle = document.getElementById('inspToggle') as HTMLButtonElement | null;
  if (!inspector) return;
  inspector.classList.toggle('idle', !hasSelection);
  if (hasSelection) inspector.classList.remove('closed');
  else inspector.classList.add('closed');
  const closed = inspector.classList.contains('closed');
  toggle?.setAttribute('aria-expanded', closed ? 'false' : 'true');
  const label = closed ? 'Ouvrir le menu Objets' : 'Replier le menu Objets';
  if (toggle) {
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
  }
}

export function isVolumePanel(mode: PanelMode): boolean {
  return mode !== '2d';
}

export function fillViewSelect(sel: HTMLSelectElement, mode: PanelMode): void {
  const vol = isVolumePanel(mode);
  const opts = vol ? SSFR_VIEW_OPTIONS : VIEW_OPTIONS_2D;
  const prev = sel.value;
  const fallback = vol ? 'final' : 'liq';
  sel.replaceChildren();
  for (const o of opts) {
    const el = document.createElement('option');
    el.value = o.value;
    el.textContent = o.label;
    if (o.value === fallback) el.defaultSelected = true;
    sel.appendChild(el);
  }
  sel.value = opts.some(o => o.value === prev) ? prev : fallback;
}

function summaryTitle(det: Element): string {
  const s = det.querySelector('summary');
  return (s?.childNodes[0]?.textContent ?? s?.textContent ?? '').trim();
}

/** Affiche/masque les sections du panneau selon le mode, sans recharger la page. */
export function setPanelMode(mode: PanelMode): void {
  if (typeof document === 'undefined') return;
  const is3 = isVolumePanel(mode);
  document.body.classList.toggle('mode3d', is3);
  document.body.classList.toggle('modeflex', mode === 'flex');
  const tools = document.getElementById('tools');
  if (tools) tools.hidden = false;
  const insp = document.getElementById('insp');
  if (insp) insp.hidden = false;
  const camSwitch = document.getElementById('camSwitch');
  if (camSwitch) camSwitch.hidden = !is3;
  if (!is3) {
    const swimPad = document.getElementById('swimPad');
    if (swimPad) swimPad.hidden = true;
    document.body.classList.remove('cam-swim');
  }
  const lightsw = document.getElementById('lightsw');
  if (lightsw) lightsw.hidden = is3;
  for (const det of document.querySelectorAll('#pbody details')){
    if ((det as HTMLElement).id === 'sec_ssfr') continue;
    const title = summaryTitle(det);
    const hide = is3 && HIDE_IN_3D.some(t => title.startsWith(t));
    (det as HTMLElement).style.display = hide ? 'none' : '';
  }
  for (const id of ['o_tankW', 'o_tankH', 'o_tankX', ...HIDE_IDS_3D]){
    const lbl = document.getElementById(id)?.closest('label') as HTMLElement | null;
    if (lbl) lbl.style.display = is3 ? 'none' : '';
  }
  for (const id of SHOW_ONLY_3D){
    const lbl = document.getElementById(id)?.closest('label') as HTMLElement | null;
    if (lbl) lbl.style.display = is3 ? '' : 'none';
  }
  for (const id of SHOW_SHAPE){
    const lbl = document.getElementById(id)?.closest('label') as HTMLElement | null;
    if (lbl) lbl.style.display = (mode === 'flex' || mode === '2d') ? '' : 'none';
  }
  const ssfr = document.getElementById('sec_ssfr') as HTMLElement | null;
  if (ssfr) ssfr.style.display = is3 ? '' : 'none';
  const viewSel = document.getElementById('o_view') as HTMLSelectElement | null;
  if (viewSel) fillViewSelect(viewSel, mode);
  const view = viewSel?.closest('label') as HTMLElement | null;
  if (view) view.style.display = '';
  const pauseBtn = document.getElementById('o_pause');
  if (pauseBtn) pauseBtn.textContent = 'Pause';
  const det = [...document.querySelectorAll('#pbody details')]
    .find(d => summaryTitle(d).startsWith('Robinet'));
  const posLabel = det?.querySelectorAll('.grp label')[1];
  const sp = posLabel?.querySelector('span');
  if (sp) sp.textContent = is3 ? 'Position X ' : 'Position ';
  syncModeBar(mode);
  applyUiDepth(loadUiDepth());
  syncChromeOffset();
}

export function syncModeBar(mode: PanelMode): void {
  if (typeof document === 'undefined') return;
  const resolved = mode === '3d' ? 'pbf' : mode;
  const b2 = document.getElementById('mode2d');
  const b3 = document.getElementById('mode3d');
  const bf = document.getElementById('modeflex');
  b2?.setAttribute('aria-pressed', resolved === '2d' ? 'true' : 'false');
  b3?.setAttribute('aria-pressed', resolved === 'pbf' ? 'true' : 'false');
  bf?.setAttribute('aria-pressed', resolved === 'flex' ? 'true' : 'false');
}

export function setModeBarBusy(busy: boolean): void {
  if (typeof document === 'undefined') return;
  for (const id of ['mode2d', 'mode3d', 'modeflex']) {
    const el = document.getElementById(id) as HTMLButtonElement | null;
    if (el) el.disabled = busy;
  }
}

/** Un contexte WebGPU ne peut pas changer de device : on remplace le canvas. */
export function replaceCanvas(id = 'c'): HTMLCanvasElement {
  if (typeof document === 'undefined') throw new Error('replaceCanvas requires document');
  const old = document.getElementById(id);
  const next = document.createElement('canvas');
  next.id = id;
  if (old) old.replaceWith(next);
  else document.body.prepend(next);
  return next;
}

function wireLightRocker(): void {
  const on = document.getElementById('lightOn');
  const off = document.getElementById('lightOff');
  if (!on || !off) return;
  const set = (v: boolean) => {
    on.setAttribute('aria-pressed', v ? 'true' : 'false');
    off.setAttribute('aria-pressed', v ? 'false' : 'true');
  };
  on.addEventListener('click', () => set(true));
  off.addEventListener('click', () => set(false));
}

export function wirePanelChrome(): void {
  createIcons({
    icons: {
      Bird, Circle, Eraser, GlassWater, Lightbulb, Mountain, MousePointer2,
      PanelLeftClose, SlidersHorizontal, Waves
    },
    attrs: { 'stroke-width': 1.8 }
  });
  wireLightRocker();
  const panel = document.getElementById('panel');
  const toggle = document.getElementById('panelToggle') as HTMLButtonElement | null;
  const toggleLabel = document.getElementById('panelToggleLabel');
  const setPanelClosed = (closed: boolean) => {
    panel?.classList.toggle('closed', closed);
    toggle?.setAttribute('aria-expanded', closed ? 'false' : 'true');
    toggle?.setAttribute('aria-label', closed ? 'Afficher les options graphiques' : 'Options graphiques');
    if (toggleLabel) toggleLabel.textContent = closed ? 'Afficher' : 'Masquer';
  };
  setPanelClosed(typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches);
  toggle?.addEventListener('click', () => setPanelClosed(!panel?.classList.contains('closed')));

  const inspector = document.getElementById('insp');
  const inspectorToggle = document.getElementById('inspToggle') as HTMLButtonElement | null;
  const setInspectorClosed = (closed: boolean) => {
    inspector?.classList.toggle('closed', closed);
    inspectorToggle?.setAttribute('aria-expanded', closed ? 'false' : 'true');
    const label = closed ? 'Ouvrir le menu Objets' : 'Replier le menu Objets';
    if (inspectorToggle) {
      inspectorToggle.setAttribute('aria-label', label);
      inspectorToggle.title = label;
    }
  };
  setInspectorClosed(true);
  inspectorToggle?.addEventListener('click', () => {
    setInspectorClosed(!inspector?.classList.contains('closed'));
  });

  const setDepth = (depth: UiDepth) => {
    saveUiDepth(depth);
    applyUiDepth(depth);
  };
  document.getElementById('uiSimple')?.addEventListener('click', () => setDepth('simple'));
  document.getElementById('uiExpert')?.addEventListener('click', () => setDepth('expert'));
  applyUiDepth(loadUiDepth());
  watchChromeOffset();

  document.getElementById('o_resetAll')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    const body = document.getElementById('pbody');
    if (!body) return;
    const preset = document.getElementById('o_preset') as HTMLSelectElement | null;
    resetPanelControls(body, preset);
  });

  for (const det of document.querySelectorAll('#pbody details')) {
    const sum = det.querySelector('summary');
    if (!sum || sum.querySelector('.reset-btn')) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reset-btn';
    btn.title = 'Réinitialiser cette section';
    btn.setAttribute('aria-label', 'Réinitialiser cette section');
    btn.textContent = 'RàZ';
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      resetControls(sum);
      const grp = det.querySelector('.grp');
      if (grp) resetControls(grp);
    });
    sum.appendChild(btn);
  }
}
