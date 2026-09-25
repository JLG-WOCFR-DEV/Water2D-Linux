/** Quart de vitesse murale. Le pas physique reste 1/60 s. */
export const PLAYBACK_SLOW_SCALE = 0.25;

export function playbackScale(slow: boolean): number {
  return slow ? PLAYBACK_SLOW_SCALE : 1;
}

export type PlaybackRate = {
  scale(): number;
  pullStep(canRun: boolean): boolean;
  sync(paused: boolean): void;
};

const SLOW_OFF = 'Jouer au quart de la vitesse';
const SLOW_ON = 'Revenir à la vitesse normale';
const STEP_HELP = 'En pause, avancer d’une image';

/** Ralenti et pas, sur les boutons déjà présents. L’écoute suit le signal du mode. */
export function installPlaybackRate(signal?: AbortSignal): PlaybackRate {
  let slow = false;
  let queued = false;
  const slowBtn = document.getElementById('o_slow') as HTMLButtonElement | null;
  const stepBtn = document.getElementById('o_step') as HTMLButtonElement | null;
  if (slowBtn) {
    slowBtn.setAttribute('aria-pressed', 'false');
    slowBtn.title = SLOW_OFF;
    slowBtn.disabled = false;
  }
  if (stepBtn) {
    stepBtn.disabled = true;
    stepBtn.title = STEP_HELP;
  }
  slowBtn?.addEventListener('click', () => {
    slow = !slow;
    if (!slowBtn) return;
    slowBtn.setAttribute('aria-pressed', slow ? 'true' : 'false');
    slowBtn.title = slow ? SLOW_ON : SLOW_OFF;
  }, signal ? { signal } : undefined);
  stepBtn?.addEventListener('click', () => {
    if (stepBtn.disabled) return;
    queued = true;
  }, signal ? { signal } : undefined);
  return {
    scale: () => playbackScale(slow),
    pullStep(canRun: boolean) {
      if (!queued || !canRun) return false;
      queued = false;
      return true;
    },
    sync(paused: boolean) {
      if (stepBtn) stepBtn.disabled = !paused;
      if (!paused) queued = false;
    },
  };
}
