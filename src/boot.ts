import { setPlaybackAction } from './actionIcons';
import { replaceCanvas, setModeBarBusy, setPanelMode, wirePanelChrome } from './panel';
import { isSceneShortcutSuppressed } from './keyboardTarget';
import { announceAction } from './hudCopy';
import { invalidateModeActionStatus } from './actionStatus';
import {
  RUNTIME_STOPPED_TITLE, classifyRuntimeError, runtimeUserMessage,
} from './runtimeCopy';
import {
  guidedExperience,
  guidedExperienceUrl,
  parseGuidedExperienceId,
  type GuidedExperienceId,
} from './guidedExperience';
import { parseScene2dId } from './scenes2d';

export type Dbg = (t: string) => void;
/** 2D PBF · 3D PBF · 3D PBF + solides à clusters (route historique `flex`). */
export type BootMode = '2d' | 'pbf' | 'flex';
export type BootFocusPhase = 'loading' | 'running' | 'error';
export type BootFocusId = 'boot-status' | 'loadMessage' | 'retryLoad' | 'c';

export function isVolumeMode(mode: BootMode): boolean {
  return mode !== '2d';
}

/** Libellés d'expérience C1, distincts des routes techniques 2d/pbf/flex. */
export function experienceLabel(mode: BootMode): string {
  if (mode === '2d') return 'Eau 2D';
  if (mode === 'flex') return 'Eau + objets';
  return 'Bassin 3D';
}

/** Cible de focus unique par transition : jamais à chaque frame. */
export function bootFocusTarget(opts: {
  phase: BootFocusPhase;
  bootPresent: boolean;
  retryVisible?: boolean;
}): BootFocusId {
  if (opts.phase === 'running') return 'c';
  if (opts.phase === 'error') return opts.retryVisible === false ? 'loadMessage' : 'retryLoad';
  return opts.bootPresent ? 'boot-status' : 'loadMessage';
}

let __log = '';
export function shouldShowDebugOverlay(search: string): boolean {
  const q = search.startsWith('?') ? search.slice(1) : search;
  const qs = new URLSearchParams(q);
  return qs.has('debug') || qs.has('selftest') || qs.has('bisect');
}

function syncDebugOverlay(): void {
  if (typeof document === 'undefined' || typeof location === 'undefined') return;
  const show = shouldShowDebugOverlay(location.search);
  document.body.classList.toggle('show-debug', show);
  const el = document.getElementById('debug') as HTMLElement | null;
  if (el) el.hidden = !show;
}

export const dbg: Dbg = (t: string) => {
  __log += t + '\n';
  const el = document.getElementById('debug') as HTMLElement | null;
  if (el) el.textContent = __log.slice(-4000);
};
if (typeof window !== 'undefined'){
  window.__getLog = () => __log;
  window.onerror = (m, s, l, c) => { dbg('ERR ' + m + ' @' + (l || '?') + ':' + (c || '?')); return false; };
  window.onunhandledrejection = (e) => { dbg('REJ ' + (e.reason && e.reason.message || e.reason)); };
}

/** URL explicite : on saute le menu pour les selftests et les liens. */
export function shouldSkipBootMenu(search: string): BootMode | null {
  const q = search.startsWith('?') ? search.slice(1) : search;
  const qs = new URLSearchParams(q);
  const guided = parseGuidedExperienceId(q);
  if (guided) return guidedExperience(guided).mode;
  if (parseScene2dId(q)) return '2d';
  const mode = qs.get('mode');
  if (mode === 'flex') return 'flex';
  if (mode === 'pbf' || mode === '3d') return 'pbf';
  if (mode === '2d') return '2d';
  if (qs.has('bisect')) return 'pbf';
  if (qs.has('selftest') || qs.has('cpu')) return '2d';
  return null;
}

function stripDeepLinksIfModeDiffers(nextMode: BootMode): void {
  if (typeof location === 'undefined') return;
  const url = new URL(location.href);
  let changed = false;
  const guided = parseGuidedExperienceId(location.search);
  if (guided && guidedExperience(guided).mode !== nextMode) {
    url.searchParams.delete('experience');
    changed = true;
  }
  if (parseScene2dId(location.search) && nextMode !== '2d') {
    url.searchParams.delete('scene');
    changed = true;
  }
  if (!changed) return;
  url.searchParams.set('mode', nextMode === 'pbf' ? '3d' : nextMode);
  history.replaceState({}, '', url.pathname + url.search);
}

function openGuided(id: GuidedExperienceId): void {
  if (typeof location === 'undefined') return;
  history.replaceState({}, '', `${location.pathname}${guidedExperienceUrl(id)}`);
  void startMode(guidedExperience(id).mode);
}

let panelWired = false;
let bootGen = 0;
let current: { mode: BootMode; abort: AbortController } | null = null;

function revealApp(): void {
  document.body.classList.remove('menu');
  document.getElementById('boot')?.remove();
  if (panelWired) return;
  panelWired = true;
  wirePanelChrome();
  const go = (mode: BootMode) => {
    if (new URLSearchParams(location.search).get('scene') === 'waterball') {
      location.assign(location.pathname + '?mode=' + mode);
      return;
    }
    if (current?.mode === mode && !new URLSearchParams(location.search).has('boardReplay')) return;
    void startMode(mode);
  };
  document.getElementById('bootHome')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    location.assign(location.pathname);
  });
  document.getElementById('mode2d')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    go('2d');
  });
  document.getElementById('mode3d')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    go('pbf');
  });
  document.getElementById('modeflex')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    go('flex');
  });
}

function stopCurrent(): void {
  if (!current) return;
  current.abort.abort();
  current = null;
  window.__gpuHealth = undefined;
  window.__simRef = undefined;
  replaceCanvas();
}

function loadStatus(message: string | null, retry = false): void {
  presentLoad(message, retry ? 'error' : 'loading');
}

function presentLoad(message: string | null, phase: 'loading' | 'error' | 'clear'): void {
  const box = document.getElementById('loadStatus');
  const text = document.getElementById('loadMessage');
  const title = document.getElementById('loadTitle');
  const actions = document.getElementById('loadActions');
  const retry = document.getElementById('retryLoad') as HTMLButtonElement | null;
  const choose = document.getElementById('chooseExperience') as HTMLButtonElement | null;
  const tech = document.getElementById('loadTech') as HTMLDetailsElement | null;
  if (!box) return;
  if (phase === 'clear' || message === null) {
    box.hidden = true;
    box.removeAttribute('role');
    box.removeAttribute('aria-live');
    if (title) title.hidden = true;
    if (actions) actions.hidden = true;
    if (retry) retry.hidden = true;
    if (choose) choose.hidden = true;
    if (tech) tech.hidden = true;
    if (text) text.textContent = '';
    return;
  }
  box.hidden = false;
  if (phase === 'error') {
    box.setAttribute('role', 'alert');
    box.setAttribute('aria-live', 'assertive');
    if (title) {
      title.hidden = false;
      title.textContent = RUNTIME_STOPPED_TITLE;
    }
    if (actions) actions.hidden = false;
    if (retry) retry.hidden = false;
    if (choose) choose.hidden = false;
    if (tech) tech.hidden = false;
  } else {
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    if (title) title.hidden = true;
    if (actions) actions.hidden = true;
    if (retry) retry.hidden = true;
    if (choose) choose.hidden = true;
    if (tech) tech.hidden = true;
  }
  if (text) text.textContent = message;
}

export function presentRuntimeFailure(raw: string): void {
  document.querySelectorAll<HTMLButtonElement | HTMLSelectElement | HTMLInputElement>('#fluidBar button, #fluidBar select, #fluidBar input')
    .forEach(control => { control.disabled = true; });
  const kind = classifyRuntimeError(raw);
  const user = runtimeUserMessage(kind);
  presentLoad(user, 'error');
  const techText = document.getElementById('loadTechText');
  if (techText) techText.textContent = raw;
  announceAction(RUNTIME_STOPPED_TITLE + ' ' + user);
  const hud = document.getElementById('hud');
  if (hud) hud.textContent = user;
  const pause = document.getElementById('o_pause') as HTMLButtonElement | null;
  if (pause) {
    setPlaybackAction(pause, 'Simulation arrêtée');
    pause.disabled = true;
  }
  for (const id of ['o_step', 'o_slow']) {
    const button = document.getElementById(id) as HTMLButtonElement | null;
    if (button) button.disabled = true;
  }
}

function copyDiagnostic(): void {
  const tech = document.getElementById('loadTechText')?.textContent ?? '';
  const log = typeof window.__getLog === 'function' ? window.__getLog() : '';
  const mode = window.__bootState?.mode ?? '';
  const blob = [
    `mode=${mode}`,
    `error=${tech}`,
    typeof navigator !== 'undefined' ? navigator.userAgent : '',
    log.slice(-4000),
  ].filter(Boolean).join('\n');
  void navigator.clipboard?.writeText(blob);
}

function focusById(id: BootFocusId): void {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLElement)) return;
  if (!el.hasAttribute('tabindex') && el.tabIndex < 0) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

function applyBootFocus(phase: BootFocusPhase, retryVisible = false): void {
  focusById(bootFocusTarget({
    phase,
    bootPresent: !!document.getElementById('boot'),
    retryVisible,
  }));
}

export async function startMode(mode: BootMode): Promise<void> {
  if (current && new URLSearchParams(location.search).has('boardReplay')) {
    location.assign(location.pathname + '?mode=' + (mode === 'pbf' ? '3d' : mode));
    return;
  }
  stripDeepLinksIfModeDiffers(mode);
  const my = ++bootGen;
  if (current) stopCurrent();
  invalidateModeActionStatus();
  const ac = new AbortController();
  current = { mode, abort: ac };
  window.__bootState = { mode, phase: 'loading', startedAt: performance.now(), error: null };
  // Other modes remain available to cancel an in-flight load.
  setModeBarBusy(false);
  loadStatus('Chargement de la scène… Vous pouvez choisir un autre mode.');

  const status = document.getElementById('boot-status');
  const row = document.getElementById('boot-row');
  const guided = typeof location !== 'undefined' ? parseGuidedExperienceId(location.search) : null;
  const label = guided ? guidedExperience(guided).title : experienceLabel(mode);
  if (status){
    status.hidden = false;
    status.textContent = 'Chargement — ' + label + '…';
    applyBootFocus('loading');
  }
  row?.querySelectorAll('button').forEach(b => { (b as HTMLButtonElement).disabled = true; });
  document.getElementById('boot-guided-row')?.querySelectorAll('button').forEach(b => {
    (b as HTMLButtonElement).disabled = true;
  });
  const hud = document.getElementById('hud');
  if (hud) hud.textContent = 'Chargement — ' + label + '…';

  const fail = (e: unknown) => {
    // A completion from an outgoing device must never fail its replacement.
    if (my !== bootGen || ac.signal.aborted) return;
    const error = e instanceof Error ? e.message : String(e);
    revealApp();
    dbg('BOOT_REJECT: ' + error);
    stopCurrent();
    window.__bootState = { mode, phase: 'error', startedAt: window.__bootState?.startedAt ?? performance.now(), error };
    presentRuntimeFailure(error);
    applyBootFocus('error', true);
    setModeBarBusy(false);
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('selftest')) {
      window.__result = { ok: false, error };
      window.__done = true;
    }
  };

  try {
    revealApp();
    applyBootFocus('loading');
    setPanelMode(mode);
    const pause = document.getElementById('o_pause') as HTMLButtonElement | null;
    if (pause) { setPlaybackAction(pause, 'Pause'); pause.disabled = false; }
    if (isVolumeMode(mode)){
      const { boot3D } = await import('./main3d');
      if (my !== bootGen || ac.signal.aborted) return;
      await boot3D(dbg, ac.signal, mode === 'flex' ? 'flex' : 'pbf', fail);
    } else {
      const { boot2D } = await import('./main');
      if (my !== bootGen || ac.signal.aborted) return;
      await boot2D(dbg, ac.signal, fail);
    }
    if (my === bootGen && !ac.signal.aborted) {
      window.__bootState.phase = 'running';
      loadStatus(null);
      setModeBarBusy(false);
      applyBootFocus('running');
    }
  } catch (e){
    fail(e);
  }
}

function bindMenu(): void {
  document.getElementById('boot2d')?.addEventListener('click', () => { void startMode('2d'); });
  document.getElementById('boot3d')?.addEventListener('click', () => { void startMode('pbf'); });
  document.getElementById('bootflex')?.addEventListener('click', () => { void startMode('flex'); });
  document.getElementById('bootFloat')?.addEventListener('click', () => { openGuided('float'); });
  document.getElementById('bootDam')?.addEventListener('click', () => { openGuided('dam'); });
  document.getElementById('bootWaves')?.addEventListener('click', () => { openGuided('waves'); });
  const preview = document.getElementById('bootPreviewImg') as HTMLImageElement | null;
  const retry = document.getElementById('bootPreviewRetry') as HTMLButtonElement | null;
  const src = preview?.getAttribute('src') || 'assets/boot/bassin-preview.jpg';
  preview?.addEventListener('error', () => {
    if (preview) preview.hidden = true;
    if (retry) retry.hidden = false;
  });
  retry?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    if (!preview) return;
    preview.hidden = false;
    retry.hidden = true;
    preview.src = `${src}?retry=${Date.now()}`;
  });
}

function bindModeKeys(): void {
  addEventListener('keydown', e => {
    if (e.repeat) return;
    if (isSceneShortcutSuppressed(e.target)) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const inMenu = document.body.classList.contains('menu');
    if (e.code === 'Digit2' || e.code === 'Numpad2' || e.key === '2'){
      e.preventDefault();
      if (inMenu || current?.mode !== '2d') void startMode('2d');
    }
    if (e.code === 'Digit3' || e.code === 'Numpad3' || e.key === '3'){
      e.preventDefault();
      if (inMenu || current?.mode !== 'pbf') void startMode('pbf');
    }
    if (e.code === 'Digit4' || e.code === 'Numpad4' || e.key === '4'){
      e.preventDefault();
      if (inMenu || current?.mode !== 'flex') void startMode('flex');
    }
  });
}

if (typeof document !== 'undefined' && typeof location !== 'undefined'){
  syncDebugOverlay();
  document.getElementById('retryLoad')?.addEventListener('click', () => {
    const mode = window.__bootState?.mode;
    if (mode) void startMode(mode);
  });
  document.getElementById('chooseExperience')?.addEventListener('click', () => {
    const url = new URL(location.href);
    location.assign(url.pathname);
  });
  document.getElementById('copyDiag')?.addEventListener('click', () => { copyDiagnostic(); });
  window.__presentRuntimeFailure = presentRuntimeFailure;
  bindModeKeys();
  const skipped = shouldSkipBootMenu(location.search);
  if (skipped){
    document.body.classList.remove('menu');
    document.getElementById('boot')?.remove();
    void startMode(skipped);
  } else {
    bindMenu();
  }
}
