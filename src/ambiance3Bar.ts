import type { LightingAmbiance3D } from './lightingAmbiance3d';

export function paintAmbiance3Switch(id: LightingAmbiance3D): void {
  document.getElementById('ambiance3Midi')?.setAttribute('aria-pressed', id === 'midi' ? 'true' : 'false');
  document.getElementById('ambiance3Nuit')?.setAttribute('aria-pressed', id === 'nuit' ? 'true' : 'false');
}

export function installAmbiance3Bar(
  apply: (id: LightingAmbiance3D) => void,
  signal?: AbortSignal,
): void {
  const root = document.getElementById('ambiance3Switch');
  const opts: AddEventListenerOptions | undefined = signal ? { signal } : undefined;
  root?.addEventListener('click', event => {
    const btn = (event.target as HTMLElement | null)?.closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    if (btn.id === 'ambiance3Midi') apply('midi');
    if (btn.id === 'ambiance3Nuit') apply('nuit');
  }, opts);
}
