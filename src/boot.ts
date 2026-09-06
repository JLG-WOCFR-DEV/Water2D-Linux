import { replaceCanvas, setModeBarBusy, setPanelMode, wirePanelChrome } from './panel';

export type Dbg = (t: string) => void;
/** 2D PBF · 3D PBF · 3D PBF + solides à clusters (route historique `flex`). */
export type BootMode = '2d' | 'pbf' | 'flex';

export function isVolumeMode(mode: BootMode): boolean {
  return mode !== '2d';
}

let __log = '';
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
  const mode = qs.get('mode');
  if (mode === 'flex') return 'flex';
  if (mode === 'pbf' || mode === '3d') return 'pbf';
  if (mode === '2d') return '2d';
  if (qs.has('bisect')) return 'pbf';
  if (qs.has('selftest') || qs.has('cpu')) return '2d';
  return null;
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
    if (current?.mode === mode) return;
    void startMode(mode);
  };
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
  const box = document.getElementById('loadStatus');
  if (box) box.hidden = message === null;
  const text = document.getElementById('loadMessage');
  if (text) text.textContent = message ?? '';
  const button = document.getElementById('retryLoad') as HTMLButtonElement | null;
  if (button) button.hidden = !retry;
}

export async function startMode(mode: BootMode): Promise<void> {
  const my = ++bootGen;
  if (current) stopCurrent();
  const ac = new AbortController();
  current = { mode, abort: ac };
  window.__bootState = { mode, phase: 'loading', startedAt: performance.now(), error: null };
  // Other modes remain available to cancel an in-flight load.
  setModeBarBusy(false);
  loadStatus('Chargement de la scène… Vous pouvez choisir un autre mode.');

  const status = document.getElementById('boot-status');
  const row = document.getElementById('boot-row');
  const labels: Record<BootMode, string> = {
    '2d': '2D',
    pbf: '3D PBF',
    flex: '3D PBF + solides'
  };
  if (status){
    status.hidden = false;
    status.textContent = 'Chargement du mode ' + labels[mode] + '…';
  }
  row?.querySelectorAll('button').forEach(b => { b.disabled = true; });
  const hud = document.getElementById('hud');
  if (hud) hud.textContent = 'Chargement ' + labels[mode] + '…';

  try {
    revealApp();
    setPanelMode(mode);
    const pause = document.getElementById('o_pause');
    if (pause) pause.textContent = 'Pause';
    if (isVolumeMode(mode)){
      const { boot3D } = await import('./main3d');
      if (my !== bootGen || ac.signal.aborted) return;
      await boot3D(dbg, ac.signal, mode === 'flex' ? 'flex' : 'pbf');
    } else {
      const { boot2D } = await import('./main');
      if (my !== bootGen || ac.signal.aborted) return;
      await boot2D(dbg, ac.signal);
    }
    if (my === bootGen && !ac.signal.aborted) {
      window.__bootState.phase = 'running';
      loadStatus(null);
      setModeBarBusy(false);
    }
  } catch (e){
    if (my !== bootGen || ac.signal.aborted) return;
    const error = e instanceof Error ? e.message : String(e);
    revealApp();
    dbg('BOOT_REJECT: ' + error);
    stopCurrent();
    window.__bootState = { mode, phase: 'error', startedAt: window.__bootState?.startedAt ?? performance.now(), error };
    loadStatus(error, true);
    if (hud) hud.textContent = 'Erreur arrêtée : ' + error;
    setModeBarBusy(false);
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('selftest')){
      window.__result = { ok: false, error };
      window.__done = true;
    }
  }
}

function bindMenu(): void {
  document.getElementById('boot2d')?.addEventListener('click', () => { void startMode('2d'); });
  document.getElementById('boot3d')?.addEventListener('click', () => { void startMode('pbf'); });
  document.getElementById('bootflex')?.addEventListener('click', () => { void startMode('flex'); });
}

function bindModeKeys(): void {
  addEventListener('keydown', e => {
    if (e.repeat) return;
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
  document.getElementById('retryLoad')?.addEventListener('click', () => {
    const mode = window.__bootState?.mode;
    if (mode) void startMode(mode);
  });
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
