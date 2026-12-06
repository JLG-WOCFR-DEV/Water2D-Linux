import { wireVisualPresets } from './presetsVisual';
import { paintLampCapability } from './lampCapability';
import { setPlaybackAction, setActionIcon, wireActionIcons } from './actionIcons';
import { SSFR_VIEW_OPTIONS } from './ssfr';
import { alignNumeric, formatNumeric, numericBounds, parseNumericCommit } from './numericField';
import {
  closeAllWorkshopDialogs, closeWorkshopDialog, isWorkshopDialogOpen, openWorkshopDialog,
  trapWorkshopDialogTab, wireWorkshopDialogs,
} from './workshopDialog';
import {
  Bird, Circle, Eraser, GlassWater, Layers, Lightbulb, Mountain, MousePointer2, Plus,
  PanelLeftClose, RectangleHorizontal, SlidersHorizontal, Sparkles, Sun, Waves, createIcons
} from 'lucide';

/** DialKit-style chrome: accordion already in HTML, reset per folder and global. */

/** RenderSettings + QualityIntent. A graphic reset must not touch simulation. */
export const GRAPHIC_RESET_IDS: readonly string[] = Object.freeze([
  'o_auto', 'o_fps', 'o_blur', 'o_cf', 'o_res', 'o_qual', 'o_taa3', 'o_giQual',
  'o_liquidSurface', 'o_caustics', 'o_bloom', 'o_refr', 'o_foamT', 'o_foamG', 'o_foamD',
  'o_scatt', 'o_depthAbs',
  'o_renderer3d', 'o_ambiance3',
  'o_ssfrF', 'o_ssfrBeer', 'o_ssfrSpec', 'o_ssfrRefr', 'o_ssfrAbs', 'o_ssfrFoam', 'o_ssfrTh',
  'o_ssfrSigR', 'o_ssfrSigG', 'o_ssfrSigB', 'o_ssfrIor', 'o_ssfrRadius', 'o_ssfrRange', 'o_ssfrWall',
  'o_depthRadiusScale', 'o_depthMaxRadiusPx', 'o_thicknessBlur',
  'o_sunAz3', 'o_sunEl3', 'o_keyI3', 'o_fillI3', 'o_cutaway',
  'o_lightModel', 'o_spec', 'o_sun', 'o_glitter', 'o_lightI', 'o_skyI', 'o_skyDay', 'o_skyWarm',
  'o_spotI', 'o_lightAz', 'o_lightEl', 'o_lightKind', 'o_lightSolo', 'o_spotCone',
  'o_iso', 'o_ptR', 'o_smth', 'o_solidPts', 'o_view',
]);

const GRAPHIC_RESET_ID_SET = new Set(GRAPHIC_RESET_IDS);

export function isGraphicResetId(id: string): boolean {
  return id === 'o_preset' || GRAPHIC_RESET_ID_SET.has(id);
}

export function graphicResetSkipIds(allIds: readonly string[]): string[] {
  return allIds.filter(id => !isGraphicResetId(id));
}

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
  const ids: string[] = [];
  for (const el of body.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
    if (el.id) ids.push(el.id);
  }
  resetControls(body, ['o_preset', ...graphicResetSkipIds(ids)]);
  if (!preset) return;
  preset.value = 'med';
  preset.dispatchEvent(new Event('change'));
}

const CANVAS_NAME = 'Bassin aquatique interactif';

export function copyCanvasIdentity(
  from: { getAttribute(name: string): string | null } | null,
  to: { setAttribute(name: string, value: string): void },
): void {
  to.setAttribute('aria-label', from?.getAttribute('aria-label') || CANVAS_NAME);
  to.setAttribute('tabindex', from?.getAttribute('tabindex') || '0');
  to.setAttribute('aria-describedby', from?.getAttribute('aria-describedby') || 'sceneSummary');
}

export function setRendererSummaryTitle(
  summary: { querySelector(selector: string): { textContent: string | null } | null },
  text: string,
): boolean {
  const title = summary.querySelector('#renderer3d_title');
  if (!title) return false;
  title.textContent = text;
  return true;
}

export function sectionResetLabel(summary: Element): string {
  const details = summary.closest('details') as { dataset?: DOMStringMap | { resetGroup?: string } } | null;
  const group = details?.dataset?.resetGroup
    ?? (typeof (summary as HTMLElement).dataset?.resetGroup === 'string'
      ? (summary as HTMLElement).dataset.resetGroup
      : null)
    ?? summary.getAttribute('data-reset-group');
  if (group) return 'Réinitialiser ' + group;
  const titled = summary.querySelector('#renderer3d_title')?.textContent
    ?? summary.childNodes[0]?.textContent
    ?? '';
  const name = titled.trim();
  return name ? 'Réinitialiser ' + name : 'Réinitialiser cette section';
}

const HIDE_IN_3D = ['Trou', 'Éclairage'];
const HIDE_IDS_3D = [
  'o_liquidSurface', 'o_refr', 'o_foamT', 'o_foamG', 'o_foamD', 'o_scatt',
  'o_iso', 'o_ptR', 'o_smth',
];
const SHOW_ONLY_3D = ['o_cf', 'o_box3', 'o_sunAz3', 'o_sunEl3', 'o_keyI3', 'o_fillI3', 'o_cutaway', 'o_tapZ', 'o_ambiance3', 'o_container3', 'o_gravMode3'];
const SHOW_SHAPE = ['o_shapeK', 'o_solidPts'];

export const VIEW_OPTIONS_2D: { value: string; label: string }[] = [
  { value: 'liq', label: 'Liquide (rendu final)' },
  { value: 'part', label: 'Particules (boules)' },
  { value: 'fieldNormals', label: 'Normales du champ 2D' },
  { value: 'surfaceDepth2', label: 'Profondeur sous surface (coupe 2D)' },
  { value: 'fieldDensity', label: 'Densité du champ 2D' },
  { value: 'spd', label: 'Vitesse' },
  { value: 'press', label: 'Pression λ' },
  { value: 'vort', label: 'Vorticité' },
  { value: 'nbr', label: 'Voisins / particule' }
];

export type PanelMode = '2d' | 'pbf' | 'flex' | '3d';
export type UiDepth = 'simple' | 'expert';
export const UI_DEPTH_KEY = 'water2d.uiDepth';
const CONTEXT_HINTS_KEY = 'water2d.contextHints';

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
  const leavingExpert = document.body.classList.contains('ui-expert') && depth === 'simple';
  document.body.classList.toggle('ui-simple', depth === 'simple');
  document.body.classList.toggle('ui-expert', depth === 'expert');
  const simple = document.getElementById('uiSimple');
  const expert = document.getElementById('uiExpert');
  simple?.setAttribute('aria-pressed', depth === 'simple' ? 'true' : 'false');
  expert?.setAttribute('aria-pressed', depth === 'expert' ? 'true' : 'false');
  if (leavingExpert) {
    clearPanelSearch();
    setPanelSheetOpen(false, { exclusive: false });
  }
  syncChromeOffset();
}

export function shouldShareOneSheet(width: number, height: number): boolean {
  return width < 1200 || height <= 500;
}

export function shouldDockSheetBottom(width: number, height: number): boolean {
  return width <= 720 || height <= 500;
}

export function isCompactChromeNow(): boolean {
  return typeof matchMedia === 'function'
    && matchMedia('(max-width: 1199px), (max-height: 500px)').matches;
}

export function isCompactModebarNow(): boolean {
  return typeof matchMedia === 'function'
    && matchMedia('(max-width: 1100px), (max-height: 500px)').matches;
}

export function setModebarMoreOpen(open: boolean): void {
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('modebar');
  const btn = document.getElementById('modebarMore') as HTMLButtonElement | null;
  bar?.classList.toggle('more-open', open);
  btn?.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    setAddMenuOpen(false);
    if (isCompactChromeNow()) {
      setPanelSheetOpen(false, { exclusive: false });
      setInspectorSheetOpen(false, { exclusive: false });
    }
  }
  syncChromeOffset();
}

export function setPanelSheetOpen(open: boolean, opts: { exclusive?: boolean } = {}): void {
  if (typeof document === 'undefined') return;
  const panel = document.getElementById('panel');
  const toggle = document.getElementById('panelToggle') as HTMLButtonElement | null;
  const toggleLabel = document.getElementById('panelToggleLabel');
  panel?.classList.toggle('closed', !open);
  toggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
  toggle?.setAttribute('aria-label', open ? 'Réglages' : 'Afficher les réglages');
  if (toggleLabel) toggleLabel.textContent = open ? 'Masquer' : 'Afficher';
  document.body.classList.toggle('sheet-panel', open);
  if (open && opts.exclusive !== false && isCompactChromeNow()) {
    setInspectorSheetOpen(false, { exclusive: false });
    setAddMenuOpen(false);
  }
  if (open && isCompactModebarNow()) setModebarMoreOpen(false);
}

export function setInspectorSheetOpen(open: boolean, opts: { exclusive?: boolean } = {}): void {
  if (typeof document === 'undefined') return;
  const inspector = document.getElementById('insp');
  const inspectorToggle = document.getElementById('inspToggle') as HTMLButtonElement | null;
  inspector?.classList.toggle('closed', !open);
  inspectorToggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
  const label = open ? 'Replier le menu Objets' : 'Ouvrir le menu Objets';
  if (inspectorToggle) {
    inspectorToggle.setAttribute('aria-label', label);
    inspectorToggle.title = label;
  }
  document.body.classList.toggle('sheet-insp', open);
  if (open && opts.exclusive !== false && isCompactChromeNow()) {
    setPanelSheetOpen(false, { exclusive: false });
    setAddMenuOpen(false);
  }
  if (open && isCompactModebarNow()) setModebarMoreOpen(false);
}

export function syncChromeOffset(): void {
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('modebar');
  if (!bar) return;
  document.documentElement.style.setProperty('--chrome-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
}

function watchChromeOffset(): void {
  if (typeof document === 'undefined') return;
  const sync = () => {
    syncChromeOffset();
    requestAnimationFrame(syncChromeOffset);
  };
  sync();
  addEventListener('resize', sync);
  visualViewport?.addEventListener('resize', sync);
  matchMedia('(max-width: 720px)').addEventListener('change', sync);
  matchMedia('(max-height: 500px)').addEventListener('change', sync);
  matchMedia('(max-width: 1199px)').addEventListener('change', sync);
  matchMedia('(max-width: 1100px), (max-height: 500px)').addEventListener('change', ev => {
    if (!ev.matches) setModebarMoreOpen(false);
    sync();
  });
  const bar = document.getElementById('modebar');
  if (bar && typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(bar);
  requestAnimationFrame(sync);
}

export function setInspectorSelection(hasSelection: boolean): void {
  if (typeof document === 'undefined') return;
  const inspector = document.getElementById('insp');
  if (!inspector) return;
  inspector.classList.toggle('idle', !hasSelection);
  setInspectorSheetOpen(hasSelection);
}

export function isVolumePanel(mode: PanelMode): boolean {
  return mode !== '2d';
}

const PLACE_TOOLS = ['duck', 'ball', 'surfboard', 'rock', 'light', 'neon', 'led', 'pour'] as const;

export function isPlaceTool(tool: string | null | undefined): boolean {
  return !!tool && (PLACE_TOOLS as readonly string[]).includes(tool);
}

export function toolChromeLabel(tool: string): string {
  switch (tool) {
    case 'select': return 'Sélectionner';
    case 'interact': return 'Agiter';
    case 'duck': return 'Canard';
    case 'ball': return typeof document !== 'undefined' && document.body.classList.contains('mode3d') ? 'Ballon' : 'Balle';
    case 'surfboard': return 'Planche';
    case 'rock': return 'Rocher';
    case 'light': return 'Lumière';
    case 'neon': return 'Néon eau';
    case 'led': return 'LED couleur';
    case 'pour': return 'Verser';
    case 'erase': return 'Effacer';
    default: return 'Agiter';
  }
}

export function visibleAddMenuButtons(root: ParentNode | Document | null = typeof document === 'undefined' ? null : document): HTMLButtonElement[] {
  if (!root) return [];
  const three = typeof document !== 'undefined' && document.body.classList.contains('mode3d');
  return [...root.querySelectorAll('#addMenu button')].filter((el): el is HTMLButtonElement => {
    if (!(el instanceof HTMLButtonElement) || el.closest('[hidden]') || el.disabled) return false;
    if (el.getAttribute('data-dim') === '3d' && !three) return false;
    return true;
  });
}

export function cycleMenuIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return ((current + delta) % length + length) % length;
}

/** Tab et Échap ferment le menu Ajouter et rendent le focus au bouton. */
export function addMenuReturnsFocusOnKey(key: string): boolean {
  return key === 'Tab' || key === 'Escape';
}

export function setAddMenuOpen(open: boolean): void {
  if (typeof document === 'undefined') return;
  const menu = document.getElementById('addMenu');
  const btn = document.getElementById('addBtn');
  if (menu) menu.hidden = !open;
  btn?.setAttribute('aria-expanded', open ? 'true' : 'false');
  document.getElementById('tools')?.classList.toggle('add-open', open);
  document.body.classList.toggle('sheet-add', open);
  if (open && isCompactChromeNow()) {
    setPanelSheetOpen(false, { exclusive: false });
    setInspectorSheetOpen(false, { exclusive: false });
  }
  if (open) closeAllWorkshopDialogs();
  if (open && isCompactModebarNow()) {
    const bar = document.getElementById('modebar');
    const more = document.getElementById('modebarMore');
    bar?.classList.remove('more-open');
    more?.setAttribute('aria-expanded', 'false');
    syncChromeOffset();
  }
}

export function syncToolChrome(tool: string): void {
  if (typeof document === 'undefined') return;
  const placing = isPlaceTool(tool);
  const addBtn = document.getElementById('addBtn');
  addBtn?.classList.toggle('active', placing);
  addBtn?.setAttribute('aria-pressed', placing ? 'true' : 'false');
  const status = document.getElementById('toolStatus');
  if (status) status.textContent = 'Outil : ' + toolChromeLabel(tool);
  if (placing || tool === 'interact' || tool === 'select' || tool === 'erase') {
    setAddMenuOpen(false);
  }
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
  if (!s) return '';
  const titled = s.querySelector('#renderer3d_title')?.textContent;
  if (titled) return titled.trim();
  return (s.childNodes[0]?.textContent ?? s.textContent ?? '').trim();
}

/** Affiche/masque les sections du panneau selon le mode, sans recharger la page. */
export function setPanelMode(mode: PanelMode): void {
  if (typeof document === 'undefined') return;
  clearPanelSearch();
  const is3 = isVolumePanel(mode);
  if (!is3) paintLampCapability('2d');
  document.body.classList.toggle('mode3d', is3);
  document.body.classList.toggle('modeflex', mode === 'flex');
  const replayControls = document.getElementById('boardReplayControls');
  if (replayControls) {
    const url = new URLSearchParams(location.search);
    const angle = url.get('boardReplay');
    const currentAngle = [...replayControls.querySelectorAll<HTMLAnchorElement>('[data-board-angle]')]
      .find(link => link.dataset.boardAngle === angle);
    replayControls.hidden = !is3 || mode === 'flex' || !currentAngle;
    for (const link of replayControls.querySelectorAll('[aria-current]')) link.removeAttribute('aria-current');
    if (!replayControls.hidden && currentAngle) {
      currentAngle.setAttribute('aria-current', 'true');
      document.getElementById('boardReplayAgain')?.setAttribute('href', currentAngle.href);
    }
  }
  const tools = document.getElementById('tools');
  if (tools) tools.hidden = false;
  const ball = tools?.querySelector<HTMLButtonElement>('button[data-tool="ball"]');
  if (ball) {
    const name = is3 ? 'Ballon' : 'Balle';
    ball.title = is3 ? 'Poser un ballon' : 'Poser une balle';
    ball.setAttribute('aria-label', ball.title);
    const label = ball.querySelector('.tool-lab');
    if (label) label.textContent = name;
  }
  const insp = document.getElementById('insp');
  if (insp) insp.hidden = false;
  const camSwitch = document.getElementById('camSwitch');
  if (camSwitch) camSwitch.hidden = !is3;
  const scene2dSwitch = document.getElementById('scene2dSwitch');
  if (scene2dSwitch) scene2dSwitch.hidden = is3;
  const ambiance3Switch = document.getElementById('ambiance3Switch');
  if (ambiance3Switch) ambiance3Switch.hidden = !is3;
  const wallInvisibleBtn = document.getElementById('wallInvisibleBtn');
  if (wallInvisibleBtn) wallInvisibleBtn.hidden = !is3;
  const scenePoolBtn = document.getElementById('scenePoolBtn');
  if (scenePoolBtn) scenePoolBtn.hidden = !is3;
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
  if (pauseBtn) setPlaybackAction(pauseBtn, 'Pause');
  const det = document.getElementById('sec_tap')
    ?? [...document.querySelectorAll('#pbody details')].find(d => summaryTitle(d).startsWith('Robinet'));
  const posLabel = det?.querySelectorAll('.grp label')[1];
  const sp = posLabel?.querySelector('span');
  if (sp) sp.textContent = is3 ? 'Position X ' : 'Position ';
  syncModeBar(mode);
  applyUiDepth(loadUiDepth());
  closeAllWorkshopDialogs();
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
  copyCanvasIdentity(old, next);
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

function wireNumericCompanions(root: ParentNode): void {
  for (const range of root.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
    if (!range.id || range.dataset.numericWired === '1') continue;
    const host = range.closest('label') ?? range.parentElement;
    if (!host) continue;
    range.dataset.numericWired = '1';
    const num = document.createElement('input');
    num.type = 'number';
    num.className = 'num-field';
    num.inputMode = 'decimal';
    const { min, max, step } = numericBounds(range.min, range.max, range.step);
    num.min = String(min);
    num.max = String(max);
    num.step = String(step);
    num.value = formatNumeric(Number(range.value), step);
    num.setAttribute('aria-label', (host.querySelector('span')?.childNodes[0]?.textContent || range.id).trim() + ' — valeur');
    const err = document.createElement('p');
    err.className = 'num-err';
    err.id = `${range.id}-num-err`;
    err.hidden = true;
    num.setAttribute('aria-describedby', [range.getAttribute('aria-describedby'), err.id].filter(Boolean).join(' '));
    num.setAttribute('aria-invalid', 'false');
    let last = num.value;
    const syncFromRange = () => {
      const b = numericBounds(range.min, range.max, range.step);
      num.min = String(b.min);
      num.max = String(b.max);
      num.step = String(b.step);
      if (document.activeElement === num) return;
      num.value = formatNumeric(Number(range.value), b.step);
      last = num.value;
      num.setAttribute('aria-invalid', 'false');
      err.hidden = true;
      err.textContent = '';
    };
    const commit = () => {
      const b = numericBounds(range.min, range.max, range.step);
      const parsed = parseNumericCommit(num.value, b.min, b.max);
      if (parsed.status === 'empty' || parsed.status === 'invalid') {
        num.value = last;
        num.setAttribute('aria-invalid', 'true');
        err.hidden = false;
        err.textContent = parsed.status === 'empty'
          ? `Saisissez une valeur entre ${b.min} et ${b.max}`
          : parsed.message;
        return;
      }
      const aligned = alignNumeric(parsed.value, b.min, b.max, b.step);
      num.setAttribute('aria-invalid', 'false');
      err.hidden = true;
      err.textContent = '';
      const next = formatNumeric(aligned, b.step);
      num.value = next;
      last = next;
      if (Number(range.value) === aligned) return;
      range.value = next;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    };
    range.addEventListener('input', syncFromRange);
    range.addEventListener('change', syncFromRange);
    num.addEventListener('focus', syncFromRange);
    num.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        num.value = last;
        num.setAttribute('aria-invalid', 'false');
        err.hidden = true;
        err.textContent = '';
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      }
    });
    num.addEventListener('blur', commit);
    host.appendChild(num);
    host.appendChild(err);
  }
}

function clearPanelSearch(): void {
  const field = document.getElementById('panelSearch') as HTMLInputElement | null;
  if (!field?.value) return;
  field.value = '';
  field.dispatchEvent(new Event('input'));
}

function wirePanelSearch(): void {
  const body = document.getElementById('pbody');
  const field = document.querySelector<HTMLInputElement>('#panelSearch');
  const status = document.getElementById('panelSearchStatus');
  if (!field || !body || !status) return;
  const previous = new Map<HTMLDetailsElement, boolean>();
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  field.addEventListener('input', () => {
    const query = normalize(field.value);
    body.classList.toggle('searching', !!query);
    if (!query) {
      for (const el of body.querySelectorAll('.search-excluded')) el.classList.remove('search-excluded');
      for (const [section, open] of previous) section.open = open;
      previous.clear();
      status.textContent = '';
      return;
    }
    let found = false;
    for (const section of body.querySelectorAll('details')) {
      if (!previous.has(section)) previous.set(section, section.open);
      const titleMatches = normalize(summaryTitle(section) + ' ' + (section.dataset.resetGroup ?? '')).includes(query);
      let sectionMatches = titleMatches;
      for (const label of section.querySelectorAll('label')) {
        const matches = titleMatches || normalize(label.textContent ?? '').includes(query);
        label.classList.toggle('search-excluded', !matches);
        if (matches && !label.hidden && label.style.display !== 'none') sectionMatches = true;
      }
      section.classList.toggle('search-excluded', !sectionMatches);
      section.open = sectionMatches;
      if (sectionMatches && !section.hidden && section.style.display !== 'none') found = true;
    }
    for (const group of body.querySelectorAll('.quality-controls')) {
      // Sections already applied both their title and their individual labels.
      if (group.closest('details')) continue;
      const titleMatches = normalize(group.getAttribute('aria-label') ?? '').includes(query);
      for (const label of group.querySelectorAll('label')) {
        const matches = titleMatches || normalize(label.textContent ?? '').includes(query);
        label.classList.toggle('search-excluded', !matches);
        if (matches && !label.hidden && label.style.display !== 'none') found = true;
      }
    }
    status.textContent = found ? '' : 'Aucun réglage trouvé.';
  });
}

export function wirePanelChrome(): void {
  wireVisualPresets(document);
  wirePanelSearch();
  createIcons({
    icons: {
      Bird, Circle, Eraser, GlassWater, Layers, Lightbulb, Mountain, MousePointer2, Plus,
      PanelLeftClose, RectangleHorizontal, SlidersHorizontal, Sparkles, Sun, Waves
    },
    attrs: { 'stroke-width': 1.8, 'aria-hidden': 'true', focusable: 'false' }
  });
  wireActionIcons();
  wireLightRocker();
  const panel = document.getElementById('panel');
  const toggle = document.getElementById('panelToggle') as HTMLButtonElement | null;
  const startSimple = loadUiDepth() === 'simple';
  const startNarrow = typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches;
  setPanelSheetOpen(!startSimple && !startNarrow, { exclusive: false });
  toggle?.addEventListener('click', () => {
    const open = !!panel?.classList.contains('closed');
    setPanelSheetOpen(open);
    if (!open) toggle.focus();
  });

  const inspector = document.getElementById('insp');
  const inspectorToggle = document.getElementById('inspToggle') as HTMLButtonElement | null;
  setInspectorSheetOpen(false, { exclusive: false });
  inspectorToggle?.addEventListener('click', () => {
    const open = !!inspector?.classList.contains('closed');
    setInspectorSheetOpen(open);
    if (!open) inspectorToggle.focus();
  });

  const setDepth = (depth: UiDepth) => {
    saveUiDepth(depth);
    applyUiDepth(depth);
  };
  document.getElementById('uiSimple')?.addEventListener('click', () => setDepth('simple'));
  document.getElementById('uiExpert')?.addEventListener('click', () => setDepth('expert'));
  applyUiDepth(loadUiDepth());
  wireWorkshopDialogs();
  const moreBtn = document.getElementById('modebarMore');
  moreBtn?.addEventListener('click', () => {
    const open = moreBtn.getAttribute('aria-expanded') !== 'true';
    setModebarMoreOpen(open);
  });
  watchChromeOffset();
  const pbody = document.getElementById('pbody');
  if (pbody) wireNumericCompanions(pbody);

  const addBtn = document.getElementById('addBtn');
  const helpBtn = document.getElementById('helpBtn');
  const contextHints = document.querySelector<HTMLInputElement>('#contextHints');
  if (contextHints) {
    let enabled = false;
    try { enabled = localStorage.getItem(CONTEXT_HINTS_KEY) === 'true'; } catch { /* stockage indisponible */ }
    contextHints.checked = enabled;
    document.body.classList.toggle('context-hints', enabled);
    contextHints.addEventListener('change', () => {
      document.body.classList.toggle('context-hints', contextHints.checked);
      try { localStorage.setItem(CONTEXT_HINTS_KEY, String(contextHints.checked)); } catch { /* stockage indisponible */ }
    });
  }
  const setHelpOpen = (open: boolean) => {
    if (open) {
      setAddMenuOpen(false);
      openWorkshopDialog('helpDialog', helpBtn, 'helpTitle');
    } else {
      closeWorkshopDialog('helpDialog');
    }
  };
  helpBtn?.addEventListener('click', () => {
    const dlg = document.getElementById('helpDialog');
    setHelpOpen(!(dlg instanceof HTMLDialogElement && dlg.open));
  });
  document.getElementById('helpClose')?.addEventListener('click', () => setHelpOpen(false));
  addBtn?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    const open = addBtn.getAttribute('aria-expanded') !== 'true';
    setAddMenuOpen(open);
    if (open) visibleAddMenuButtons()[0]?.focus();
  });
  document.getElementById('tools')?.addEventListener('click', e => {
    const btn = (e.target as HTMLElement | null)?.closest('button[data-tool]') as HTMLButtonElement | null;
    if (!btn?.dataset.tool) return;
    if (isPlaceTool(btn.dataset.tool) || btn.dataset.tool === 'erase') {
      setAddMenuOpen(false);
      const canvas = document.getElementById('c');
      if (canvas instanceof HTMLElement) canvas.focus({ preventScroll: true });
    }
  });
  addEventListener('keydown', e => {
    if (trapWorkshopDialogTab(e)) {
      e.stopImmediatePropagation();
      return;
    }
    const menu = document.getElementById('addMenu');
    if (menu && !menu.hidden) {
      const items = visibleAddMenuButtons();
      const current = items.findIndex(btn => btn === document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!items.length) return;
        let next = 0;
        if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = items.length - 1;
        else next = cycleMenuIndex(current < 0 ? 0 : current, (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1, items.length);
        items[next]?.focus();
        return;
      }
      if (addMenuReturnsFocusOnKey(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setAddMenuOpen(false);
        addBtn?.focus();
        return;
      }
    }
    if (e.key !== 'Escape' || e.repeat) return;
    if (isWorkshopDialogOpen()) return;
    const field = (e.target as HTMLElement | null)?.closest('input, select, textarea, [contenteditable]');
    if (field) return;
    const bar = document.getElementById('modebar');
    if (bar?.classList.contains('more-open')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setModebarMoreOpen(false);
      moreBtn?.focus();
      return;
    }
    if (isCompactChromeNow() && panel && !panel.classList.contains('closed')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setPanelSheetOpen(false);
      toggle?.focus();
      return;
    }
    if (isCompactChromeNow() && inspector && !inspector.classList.contains('closed') && !inspector.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setInspectorSheetOpen(false);
      inspectorToggle?.focus();
      return;
    }
    const active = document.querySelector('#tools [data-tool].active') as HTMLElement | null;
    if (isPlaceTool(active?.dataset.tool)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const stir = document.querySelector('#tools [data-tool="interact"]') as HTMLButtonElement | null;
      stir?.click();
      const canvas = document.getElementById('c');
      if (canvas instanceof HTMLElement) canvas.focus({ preventScroll: true });
    }
  }, true);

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
    const label = sectionResetLabel(sum);
    btn.title = label;
    btn.setAttribute('aria-label', label);
    setActionIcon(btn, label, 'reset');
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const ids: string[] = [];
      for (const el of det.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')) {
        if (el.id) ids.push(el.id);
      }
      const group = (det as HTMLElement).dataset.resetGroup;
      const renderGroup = group === 'Rendu 3D' || group === 'Rendu eau' || group === 'Lumière'
        || group === 'Champ / sprites' || group === 'Surface' || group === 'Éclairage'
        || group === 'Reconstruction';
      const skip = renderGroup ? ['o_preset', ...graphicResetSkipIds(ids)] : ['o_preset'];
      resetControls(sum, skip);
      const grp = det.querySelector('.grp');
      if (grp) resetControls(grp, skip);
    });
    sum.appendChild(btn);
  }
}
