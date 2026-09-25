export type ActionStatusKind = 'success' | 'error' | 'progress' | 'clear';

export const ACTION_SUCCESS_MS = 4000;

export type ActionStatusClock = {
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
};

export type ActionStatusSnapshot = {
  revision: number;
  toast: string;
  live: string;
  library: string;
  kind: ActionStatusKind | null;
};

const defaultClock: ActionStatusClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id),
};

let clock: ActionStatusClock = defaultClock;
let revision = 0;
let visibleRevision = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastKind: ActionStatusKind | null = null;
let toastText = '';
let liveText = '';
let libraryText = '';

export function resetActionStatusForTests(nextClock?: ActionStatusClock): void {
  if (timer !== null) clock.clearTimeout(timer);
  timer = null;
  revision = 0;
  visibleRevision = 0;
  lastKind = null;
  toastText = '';
  liveText = '';
  libraryText = '';
  clock = nextClock ?? defaultClock;
}

export function actionStatusSnapshot(): ActionStatusSnapshot {
  return { revision, toast: toastText, live: liveText, library: libraryText, kind: lastKind };
}

export function currentActionRevision(): number {
  return revision;
}

function writeSurfaces(toast: string, live: string, library: string | null): void {
  toastText = toast;
  liveText = live;
  if (library !== null) libraryText = library;
  if (typeof document === 'undefined') return;
  const scene = document.getElementById('sceneFileStatus');
  if (scene) scene.textContent = toast;
  const action = document.getElementById('actionStatus');
  if (action) action.textContent = live;
  if (library !== null) {
    const lib = document.getElementById('libraryStatus');
    if (lib) lib.textContent = library;
  }
}

function cancelTimer(): void {
  if (timer === null) return;
  clock.clearTimeout(timer);
  timer = null;
}

export function publishActionStatus(
  message: string,
  kind: ActionStatusKind = 'success',
  opts: { library?: boolean } = {},
): number {
  const my = ++revision;
  visibleRevision = my;
  cancelTimer();
  lastKind = kind;
  if (kind === 'clear' || message === '') {
    writeSurfaces('', '', opts.library === false ? null : '');
    return my;
  }
  writeSurfaces(message, message, opts.library === false ? null : message);
  if (kind === 'success') {
    timer = clock.setTimeout(() => {
      if (my !== visibleRevision) return;
      // A later live-only announcement must survive the visible toast expiry.
      writeSurfaces('', my === revision ? '' : liveText, opts.library === false ? null : '');
      lastKind = 'clear';
      timer = null;
    }, ACTION_SUCCESS_MS);
  }
  return my;
}

export function invalidateModeActionStatus(): number {
  return publishActionStatus('', 'clear');
}

export function announceLiveAction(message: string): number {
  const my = ++revision;
  liveText = message;
  if (typeof document !== 'undefined') {
    const action = document.getElementById('actionStatus');
    if (action) action.textContent = message;
  }
  return my;
}

export function sceneStatusKind(kind: string): ActionStatusKind {
  if (kind === 'saved' || kind === 'exported' || kind === 'imported') return 'success';
  return 'error';
}

export function libraryMessageKind(code: string): ActionStatusKind {
  if (
    code === 'saved' || code === 'opened' || code === 'removed' || code === 'restored'
    || code === 'renamed' || code === 'copied' || code === 'captured'
  ) return 'success';
  return 'error';
}
